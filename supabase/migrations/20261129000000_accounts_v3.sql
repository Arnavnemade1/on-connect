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
      or exists (select 1 from public.link_requests r where r.kind = 'by_patient' and r.from_id = (select auth.uid()) and r.patient_id = p_other)
$$;
-- 3. A physician can see which parents are connected to their patient (not the other way round for strangers).
drop policy if exists family_links_physician on public.family_links;
create policy family_links_physician on public.family_links for select to authenticated using (public.is_physician() and exists (select 1 from public.physician_links k where k.physician_id = (select auth.uid()) and k.patient_id = family_links.child_id));

-- 4. Patients (or a parent for their child) can ask a physician to connect by the physician's ID; the physician accepts.
--    Stored as link_requests kind 'by_patient', where from_id is the physician being asked and patient_id the patient.
alter table public.link_requests drop constraint if exists link_requests_kind_check;
alter table public.link_requests add constraint link_requests_kind_check check (kind in ('parent', 'physician', 'by_patient'));
create or replace function public.can_answer_request(p_req uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.link_requests r where r.id = p_req and r.status = 'pending'
    and ((r.kind in ('parent', 'physician') and r.patient_id = (select auth.uid()))
      or (r.kind = 'physician' and exists (select 1 from public.family_links l where l.child_id = r.patient_id and l.parent_id = (select auth.uid())))
      or (r.kind = 'by_patient' and r.from_id = (select auth.uid()) and public.is_physician())))
$$;
create or replace function public.answer_link(p_req uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.link_requests;
begin
  if not public.can_answer_request(p_req) then raise exception 'request not found'; end if;
  select * into r from public.link_requests where id = p_req;
  update public.link_requests set status = case when p_accept then 'accepted' else 'declined' end, decided_at = now(), decided_by = auth.uid() where id = p_req;
  if p_accept then
    if r.kind = 'parent' then insert into public.family_links (parent_id, child_id, child_seen_at) values (r.from_id, r.patient_id, case when r.patient_id = auth.uid() then now() end) on conflict do nothing;
    else insert into public.physician_links (physician_id, patient_id, patient_seen_at) values (r.from_id, r.patient_id, case when r.kind = 'by_patient' then now() when r.patient_id = auth.uid() then now() end) on conflict do nothing; end if;
  end if;
end $$;
drop policy if exists link_requests_read on public.link_requests;
create policy link_requests_read on public.link_requests for select to authenticated using (
  from_id = (select auth.uid()) or patient_id = (select auth.uid())
  or (kind in ('physician', 'by_patient') and exists (select 1 from public.family_links l where l.child_id = link_requests.patient_id and l.parent_id = (select auth.uid()))));
drop policy if exists link_requests_patient_cancel on public.link_requests;
create policy link_requests_patient_cancel on public.link_requests for delete to authenticated using (kind = 'by_patient' and status = 'pending'
  and (patient_id = (select auth.uid()) or exists (select 1 from public.family_links l where l.child_id = link_requests.patient_id and l.parent_id = (select auth.uid()))));
create or replace function public.request_physicians(p_ids text[], p_patient uuid default null) returns json
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_pat uuid := coalesce(p_patient, auth.uid()); v_id text; v_doc uuid; v_req int := 0; v_missing text[] := '{}'; v_already int := 0;
begin
  if v_me is null then raise exception 'not signed in'; end if;
  if v_pat = v_me then
    if not exists (select 1 from public.profiles where user_id = v_me and account_type in ('child', 'adult')) then raise exception 'only patient accounts can ask a physician to connect'; end if;
  elsif not exists (select 1 from public.family_links where parent_id = v_me and child_id = v_pat) then raise exception 'you can only do this for your own child';
  end if;
  if coalesce(array_length(p_ids, 1), 0) > 20 then raise exception 'add up to 20 IDs at a time'; end if;
  if (select count(*) from public.link_requests where patient_id = v_pat and kind = 'by_patient' and created_at > now() - interval '1 hour') > 40 then raise exception 'too many requests, try again later'; end if;
  foreach v_id in array coalesce(p_ids, '{}') loop
    v_id := regexp_replace(v_id, '\D', '', 'g'); continue when v_id = '';
    v_doc := null;
    select p.user_id into v_doc from public.profiles p join auth.users u on u.id = p.user_id
      where p.public_id = v_id and coalesce(u.raw_app_meta_data ->> 'role', '') in ('physician', 'admin');
    if v_doc is null or v_doc = v_pat then v_missing := v_missing || v_id; continue; end if;
    if exists (select 1 from public.physician_links where physician_id = v_doc and patient_id = v_pat) then v_already := v_already + 1; continue; end if;
    insert into public.link_requests (from_id, patient_id, kind) values (v_doc, v_pat, 'by_patient')
      on conflict (from_id, patient_id, kind) do update set status = 'pending', created_at = now(), decided_at = null, decided_by = null;
    v_req := v_req + 1;
  end loop;
  return json_build_object('requested', v_req, 'not_found', v_missing, 'already', v_already);
end $$;
revoke all on function public.request_physicians(text[], uuid) from public, anon;
grant execute on function public.request_physicians(text[], uuid) to authenticated;
revoke all on function public.can_answer_request(uuid) from public, anon;
grant execute on function public.can_answer_request(uuid) to authenticated;

-- 5. Private physician notes: only the physician who wrote them can ever read them (not the patient, parents or research).
create table if not exists public.physician_notes (
  physician_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  patient_id   uuid not null references auth.users(id) on delete cascade,
  body         text not null default '' check (char_length(body) <= 8000),
  updated_at   timestamptz not null default now(),
  primary key (physician_id, patient_id)
);
alter table public.physician_notes enable row level security;
drop policy if exists physician_notes_own on public.physician_notes;
create policy physician_notes_own on public.physician_notes for all to authenticated
  using (physician_id = (select auth.uid()))
  with check (physician_id = (select auth.uid()) and public.is_physician() and exists (select 1 from public.physician_links k where k.physician_id = (select auth.uid()) and k.patient_id = physician_notes.patient_id));

-- 6. Culture and background a parent (or physician) adds, used only when it is relevant to an explanation.
alter table public.patient_context add column if not exists culture text check (char_length(culture) <= 1500);
