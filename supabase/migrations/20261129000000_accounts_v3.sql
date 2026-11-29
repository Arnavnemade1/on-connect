-- v0.9.1 accounts: physicians no longer wait for an administrator (patients approve each physician link themselves);
-- research team accounts still need administrator approval. Questions can be marked as resolved in person. Administrators
-- can delete entries from the approvals list.

create or replace function private.make_user(p_username text, p_password text, p_type text, p_age text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := gen_random_uuid(); v_email text; v_user text := lower(trim(p_username));
begin
  if v_user !~ '^[a-z0-9_.]{3,24}$' then raise exception 'username must be 3 to 24 letters, numbers, dots or underscores'; end if;
  if char_length(coalesce(p_password, '')) < 8 or char_length(p_password) > 72 then raise exception 'password must be 8 to 72 characters'; end if;
  if p_type not in ('child', 'adult', 'parent', 'physician', 'researcher') then raise exception 'unknown account type'; end if;
  if p_age is not null and p_age not in ('3-5', '6-8', '9-12', '13-15', '16-18', 'adult') then raise exception 'unknown age band'; end if;
  if exists (select 1 from public.profiles where username = v_user) then raise exception 'that username is taken'; end if;
  if (select count(*) from private.signup_log where at > now() - interval '1 minute') >= 30 then raise exception 'too many new accounts right now, try again in a minute'; end if;
  insert into private.signup_log default values;
  delete from private.signup_log where at < now() - interval '1 day';
  v_email := v_user || '@users.onconnect.invalid';
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at, confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email, extensions.crypt(p_password, extensions.gen_salt('bf', 10)), now(),
    jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email')), jsonb_build_object('username', v_user), now(), now(), '', '', '', '', '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_id, v_id::text, jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true), 'email', now(), now(), now());
  perform set_config('onc.trusted', '1', true);
  insert into public.profiles (user_id, username, account_type, age_band, user_type)
  values (v_id, v_user, p_type, case when p_age = 'adult' or p_type <> 'child' then null else p_age end,
          case when p_type in ('child', 'adult') then 'patient' when p_type = 'parent' then 'caregiver' else p_type end);
  perform set_config('onc.trusted', '0', true);
  -- Physicians start working straight away: no patient data is visible until the patient (or their parent) accepts the link.
  -- Research team accounts can see study data across patients, so they still wait for an administrator.
  if p_type = 'physician' then update auth.users set raw_app_meta_data = raw_app_meta_data || '{"role":"physician"}' where id = v_id; end if;
  if p_type = 'researcher' then insert into public.role_requests (user_id, role) values (v_id, p_type); end if;
  return v_id;
end $$;

create or replace function public.choose_account_type(p_type text, p_age text default null, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if p_type not in ('child', 'adult', 'parent', 'physician', 'researcher') then raise exception 'unknown account type'; end if;
  if p_age is not null and p_age not in ('3-5', '6-8', '9-12', '13-15', '16-18') then raise exception 'unknown age band'; end if;
  perform set_config('onc.trusted', '1', true);
  insert into public.profiles (user_id, account_type, age_band, user_type) values (auth.uid(), p_type, case when p_type = 'child' then p_age end,
    case when p_type in ('child', 'adult') then 'patient' when p_type = 'parent' then 'caregiver' else p_type end)
  on conflict (user_id) do update set account_type = excluded.account_type, age_band = coalesce(excluded.age_band, public.profiles.age_band), user_type = excluded.user_type, updated_at = now();
  perform set_config('onc.trusted', '0', true);
  if p_type = 'physician' then
    update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"physician"}'
    where id = auth.uid() and coalesce(raw_app_meta_data ->> 'role', '') not in ('admin', 'researcher');
  end if;
  if p_type = 'researcher' then
    insert into public.role_requests (user_id, role, note) values (auth.uid(), p_type, left(p_note, 300))
    on conflict (user_id) do update set role = excluded.role, note = excluded.note, status = 'pending', created_at = now(), decided_at = null, decided_by = null
    where public.role_requests.status <> 'approved' or public.role_requests.role <> excluded.role;
  end if;
end $$;

-- Physicians already waiting: approve them now.
update auth.users u set raw_app_meta_data = coalesce(u.raw_app_meta_data, '{}'::jsonb) || '{"role":"physician"}'
from public.role_requests r where r.user_id = u.id and r.role = 'physician' and r.status = 'pending' and coalesce(u.raw_app_meta_data ->> 'role', '') not in ('admin', 'researcher');
update public.role_requests set status = 'approved', decided_at = now() where role = 'physician' and status = 'pending';

-- Resolved in person: the physician marks a question as talked about at a visit. The patient and parent see
-- "Marked as resolved on <date>".
alter table public.care_questions add column if not exists resolved_at timestamptz;
create or replace function public.resolve_care_question(p_id uuid, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_physician() then raise exception 'physicians only'; end if;
  update public.care_questions set resolved_at = now(), answered_by = auth.uid(), answered_at = now(), seen_at = null,
    answer = coalesce(nullif(left(trim(p_note), 3000), ''), 'Marked as resolved on ' || to_char(now() at time zone 'UTC', 'FMMonth FMDD, YYYY') || '. We talked about this in person.')
  where id = p_id and exists (select 1 from public.physician_links k where k.physician_id = auth.uid() and k.patient_id = care_questions.patient_id)
    and (physician_id is null or physician_id = auth.uid());
  if not found then raise exception 'question not found'; end if;
end $$;
revoke all on function public.resolve_care_question(uuid, text) from public, anon;
grant execute on function public.resolve_care_question(uuid, text) to authenticated;

-- Approvals: delete an entry. Removes the request and any role it granted (never an administrator's own role).
create or replace function public.admin_delete_request(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'administrators only'; end if;
  delete from public.role_requests where user_id = p_user;
  update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) - 'role', updated_at = now()
  where id = p_user and coalesce(raw_app_meta_data ->> 'role', '') in ('researcher')
    and p_user <> auth.uid();
  insert into public.admin_access_log (admin_id, action, target, details) values (auth.uid(), 'delete_request', p_user::text, null);
end $$;
revoke all on function public.admin_delete_request(uuid) from public, anon;
grant execute on function public.admin_delete_request(uuid) to authenticated;

-- Access audit (v0.9.1):
-- 1. Research team accounts see profiles only of people who consented to research (they previously saw every profile).
--    Administrators also see the profiles of people asking for a research role, to approve them.
drop policy if exists profiles_research on public.profiles;
create policy profiles_research on public.profiles for select to authenticated using (public.is_researcher() and research_consent);
drop policy if exists profiles_admin_requests on public.profiles;
create policy profiles_admin_requests on public.profiles for select to authenticated using (public.is_admin() and exists (select 1 from public.role_requests r where r.user_id = profiles.user_id));
-- 2. Everyone around one patient can see each other's username and ID: the patient, their parents and their physicians
--    (a physician now also sees which parents are connected to their patient, and parents see the physicians).
create or replace function public.shares_patient(p_other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.family_links l where l.child_id = (select auth.uid()) and l.parent_id = p_other)
      or exists (select 1 from public.physician_links k where k.patient_id = (select auth.uid()) and k.physician_id = p_other)
      or exists (select 1 from public.link_requests r where r.patient_id = (select auth.uid()) and r.from_id = p_other)
      or exists (select 1 from public.link_requests r join public.family_links l on l.child_id = r.patient_id where l.parent_id = (select auth.uid()) and r.from_id = p_other)
      or exists (select 1 from public.physician_links k join public.family_links l on l.child_id = k.patient_id where l.parent_id = (select auth.uid()) and k.physician_id = p_other)
      or (public.is_physician() and exists (select 1 from public.physician_links k join public.family_links l on l.child_id = k.patient_id where k.physician_id = (select auth.uid()) and l.parent_id = p_other))
$$;
-- 3. A physician can see which parents are connected to their patient (not the other way round for strangers).
drop policy if exists family_links_physician on public.family_links;
create policy family_links_physician on public.family_links for select to authenticated using (public.is_physician() and exists (select 1 from public.physician_links k where k.physician_id = (select auth.uid()) and k.patient_id = family_links.child_id));
