-- v0.9 accounts: username + password sign-up (email optional), a unique ID for every account, five account types
-- (child patient, adult patient, parent, physician, research team), parent- and physician-to-patient links by ID with
-- the patient (or their parent) accepting, physician context, assignments with reading tracking, questions sent to
-- physicians, and admin approval for physician and research accounts.
--
-- Security model
--   * Passwords are hashed with bcrypt (pgcrypto crypt/gen_salt('bf')), the same scheme Supabase Auth uses. They are
--     never stored or logged in plain text.
--   * Optional contact details (email / phone) are encrypted at rest with pgp_sym_encrypt; the key lives in Supabase
--     Vault and only administrators can decrypt them, through admin_contact().
--   * Privileges never come from a user-editable column. Physician and researcher access come from auth app_metadata
--     role, which only admin_decide_role() (admin only) can set. profiles.account_type is what the person asked for.
--   * Every link to a patient needs the patient, or for a child under 13 a linked parent, to accept it.

-- ---------------------------------------------------------------- profiles
alter table public.profiles drop constraint if exists profiles_account_type_check;
alter table public.profiles add constraint profiles_account_type_check check (account_type in ('child', 'adult', 'parent', 'physician', 'researcher'));
alter table public.profiles drop constraint if exists profiles_user_type_check;
alter table public.profiles add constraint profiles_user_type_check check (user_type in ('patient', 'caregiver', 'together', 'physician', 'researcher'));
alter table public.profiles add column if not exists username text;
alter table public.profiles add column if not exists public_id text;
create unique index if not exists profiles_username_key on public.profiles (username);
create unique index if not exists profiles_public_id_key on public.profiles (public_id);
alter table public.profiles drop constraint if exists profiles_username_check;
alter table public.profiles add constraint profiles_username_check check (username is null or username ~ '^[a-z0-9_.]{3,24}$');

create or replace function public.gen_public_id() returns text language plpgsql volatile set search_path = '' as $$
declare v text;
begin
  loop
    v := lpad((floor(random() * 90000000) + 10000000)::bigint::text, 8, '0');
    exit when not exists (select 1 from public.profiles where public_id = v);
  end loop;
  return v;
end $$;
revoke all on function public.gen_public_id() from public, anon, authenticated;

-- People can edit their own profile, but not their ID, username or account type (those change only through the functions below).
create or replace function public.profiles_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.public_id is null then new.public_id := public.gen_public_id(); end if;
    if current_setting('onc.trusted', true) is distinct from '1' then new.username := null; new.account_type := 'child'; end if;
  else
    if current_setting('onc.trusted', true) is distinct from '1' then
      new.public_id := old.public_id; new.username := old.username; new.account_type := old.account_type;
    end if;
  end if;
  return new;
end $$;
revoke all on function public.profiles_guard() from public, anon, authenticated;
drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before insert or update on public.profiles for each row execute function public.profiles_guard();
select set_config('onc.trusted', '1', true);
update public.profiles set public_id = public.gen_public_id() where public_id is null;
select set_config('onc.trusted', '0', true);

-- ---------------------------------------------------------------- roles
create or replace function public.app_role() returns text language sql stable set search_path = '' as $$ select coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') $$;
create or replace function public.is_physician() returns boolean language sql stable set search_path = '' as $$ select coalesce((auth.jwt() -> 'app_metadata' ->> 'role') in ('physician', 'admin'), false) $$;

create table if not exists public.role_requests (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  role       text not null check (role in ('physician', 'researcher')),
  note       text check (char_length(note) <= 300),
  status     text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  decided_at timestamptz, decided_by uuid references auth.users(id) on delete set null
);
alter table public.role_requests enable row level security;
create policy role_requests_own on public.role_requests for select to authenticated using (user_id = (select auth.uid()));
create policy role_requests_admin on public.role_requests for select to authenticated using (public.is_admin());

-- ---------------------------------------------------------------- encrypted contact details
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.contacts (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  email_enc  bytea, phone_enc bytea,
  created_at timestamptz not null default now()
);
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'onc_contact_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'onc_contact_key', 'Encrypts optional contact details');
  end if;
end $$;
create or replace function private.contact_key() returns text language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'onc_contact_key' $$;
revoke all on function private.contact_key() from public, anon, authenticated;

-- ---------------------------------------------------------------- account creation
create table if not exists private.signup_log (at timestamptz not null default now());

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
  if p_type in ('physician', 'researcher') then insert into public.role_requests (user_id, role) values (v_id, p_type); end if;
  return v_id;
end $$;
revoke all on function private.make_user(text, text, text, text) from public, anon, authenticated;

/** Sign-up with a username and password. Email and phone are optional, encrypted, and used only for account recovery. */
create or replace function public.create_account(p_username text, p_password text, p_type text, p_age text default null, p_email text default null, p_phone text default null, p_note text default null)
returns json language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_key text;
begin
  if auth.uid() is not null then raise exception 'sign out before creating a new account'; end if;
  if p_email is not null and p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'that email does not look right'; end if;
  if p_phone is not null and regexp_replace(p_phone, '[^0-9+]', '', 'g') !~ '^\+?[0-9]{7,15}$' then raise exception 'that phone number does not look right'; end if;
  v_id := private.make_user(p_username, p_password, p_type, p_age);
  if p_note is not null then update public.role_requests set note = left(p_note, 300) where user_id = v_id; end if;
  if coalesce(p_email, p_phone) is not null then
    v_key := private.contact_key();
    insert into private.contacts (user_id, email_enc, phone_enc) values (v_id,
      case when p_email is null then null else extensions.pgp_sym_encrypt(lower(trim(p_email)), v_key) end,
      case when p_phone is null then null else extensions.pgp_sym_encrypt(regexp_replace(p_phone, '[^0-9+]', '', 'g'), v_key) end);
  end if;
  return json_build_object('email', lower(trim(p_username)) || '@users.onconnect.invalid', 'public_id', (select public_id from public.profiles where user_id = v_id));
end $$;
revoke all on function public.create_account(text, text, text, text, text, text, text) from public;
grant execute on function public.create_account(text, text, text, text, text, text, text) to anon, authenticated;

/** A parent creates a child's account and is linked to it straight away. The child is told on first sign-in. */
create or replace function public.create_child_account(p_username text, p_password text, p_age text)
returns json language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if (select account_type from public.profiles where user_id = auth.uid()) is distinct from 'parent' then raise exception 'only parent accounts can add children'; end if;
  if (select count(*) from public.family_links where parent_id = auth.uid()) >= 10 then raise exception 'a parent account can have up to 10 children'; end if;
  if p_age not in ('3-5', '6-8', '9-12', '13-15', '16-18') then raise exception 'choose the child''s age range'; end if;
  v_id := private.make_user(p_username, p_password, 'child', p_age);
  insert into public.family_links (parent_id, child_id) values (auth.uid(), v_id);
  return json_build_object('user_id', v_id, 'public_id', (select public_id from public.profiles where user_id = v_id), 'username', lower(trim(p_username)));
end $$;
revoke all on function public.create_child_account(text, text, text) from public, anon;
grant execute on function public.create_child_account(text, text, text) to authenticated;

-- ---------------------------------------------------------------- links to patients
alter table public.family_links add column if not exists child_seen_at timestamptz;

create table if not exists public.physician_links (
  physician_id uuid not null references auth.users(id) on delete cascade,
  patient_id   uuid not null references auth.users(id) on delete cascade,
  created_at   timestamptz not null default now(),
  patient_seen_at timestamptz,
  primary key (physician_id, patient_id),
  check (physician_id <> patient_id)
);
create index if not exists physician_links_patient_idx on public.physician_links (patient_id);
alter table public.physician_links enable row level security;
create policy physician_links_read on public.physician_links for select to authenticated using (physician_id = (select auth.uid()) or patient_id = (select auth.uid()) or public.can_view_child(patient_id));
create policy physician_links_patient_update on public.physician_links for update to authenticated using (patient_id = (select auth.uid())) with check (patient_id = (select auth.uid()));
create policy physician_links_delete on public.physician_links for delete to authenticated using (physician_id = (select auth.uid()) or patient_id = (select auth.uid()));

create table if not exists public.link_requests (
  id         uuid primary key default gen_random_uuid(),
  from_id    uuid not null references auth.users(id) on delete cascade,
  patient_id uuid not null references auth.users(id) on delete cascade,
  kind       text not null check (kind in ('parent', 'physician')),
  status     text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  decided_at timestamptz, decided_by uuid references auth.users(id) on delete set null,
  unique (from_id, patient_id, kind)
);
create index if not exists link_requests_patient_idx on public.link_requests (patient_id, status);
alter table public.link_requests enable row level security;

/** Parents and physicians add patients by ID (one or many). Each becomes a request the patient, or their parent, accepts. */
create or replace function public.request_links(p_ids text[], p_kind text) returns json
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_type text; v_id text; v_pat uuid; v_req int := 0; v_missing text[] := '{}'; v_already int := 0; v_self int := 0;
begin
  if v_me is null then raise exception 'not signed in'; end if;
  select account_type into v_type from public.profiles where user_id = v_me;
  if p_kind = 'parent' and v_type is distinct from 'parent' then raise exception 'only parent accounts can add children'; end if;
  if p_kind = 'physician' and not public.is_physician() then raise exception 'physician accounts must be approved by an administrator first'; end if;
  if p_kind not in ('parent', 'physician') then raise exception 'unknown link type'; end if;
  if coalesce(array_length(p_ids, 1), 0) > 300 then raise exception 'add up to 300 IDs at a time'; end if;
  if (select count(*) from public.link_requests where from_id = v_me and created_at > now() - interval '1 hour') > 600 then raise exception 'too many requests, try again later'; end if;
  foreach v_id in array coalesce(p_ids, '{}') loop
    v_id := regexp_replace(v_id, '\D', '', 'g'); continue when v_id = '';
    v_pat := null;
    select user_id into v_pat from public.profiles where public_id = v_id and account_type in ('child', 'adult');
    if v_pat is null then v_missing := v_missing || v_id; continue; end if;
    if v_pat = v_me then v_self := v_self + 1; continue; end if;
    if (p_kind = 'parent' and exists (select 1 from public.family_links where parent_id = v_me and child_id = v_pat))
       or (p_kind = 'physician' and exists (select 1 from public.physician_links where physician_id = v_me and patient_id = v_pat)) then v_already := v_already + 1; continue; end if;
    insert into public.link_requests (from_id, patient_id, kind) values (v_me, v_pat, p_kind)
      on conflict (from_id, patient_id, kind) do update set status = 'pending', created_at = now(), decided_at = null, decided_by = null;
    v_req := v_req + 1;
  end loop;
  return json_build_object('requested', v_req, 'not_found', v_missing, 'already', v_already, 'self', v_self);
end $$;
revoke all on function public.request_links(text[], text) from public, anon;
grant execute on function public.request_links(text[], text) to authenticated;

/** Who may answer a request: the patient; for a physician request about a child, a linked parent may also answer. */
create or replace function public.can_answer_request(p_req uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.link_requests r where r.id = p_req and r.status = 'pending'
    and (r.patient_id = (select auth.uid())
      or (r.kind = 'physician' and exists (select 1 from public.family_links l where l.child_id = r.patient_id and l.parent_id = (select auth.uid())))))
$$;
create policy link_requests_read on public.link_requests for select to authenticated using (
  from_id = (select auth.uid()) or patient_id = (select auth.uid())
  or (kind = 'physician' and exists (select 1 from public.family_links l where l.child_id = link_requests.patient_id and l.parent_id = (select auth.uid()))));
create policy link_requests_cancel on public.link_requests for delete to authenticated using (from_id = (select auth.uid()));

create or replace function public.answer_link(p_req uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.link_requests;
begin
  if not public.can_answer_request(p_req) then raise exception 'request not found'; end if;
  select * into r from public.link_requests where id = p_req;
  update public.link_requests set status = case when p_accept then 'accepted' else 'declined' end, decided_at = now(), decided_by = auth.uid() where id = p_req;
  if p_accept then
    if r.kind = 'parent' then insert into public.family_links (parent_id, child_id, child_seen_at) values (r.from_id, r.patient_id, case when r.patient_id = auth.uid() then now() end) on conflict do nothing;
    else insert into public.physician_links (physician_id, patient_id, patient_seen_at) values (r.from_id, r.patient_id, case when r.patient_id = auth.uid() then now() end) on conflict do nothing; end if;
  end if;
end $$;
revoke all on function public.answer_link(uuid, boolean) from public, anon;
grant execute on function public.answer_link(uuid, boolean) to authenticated;

-- Viewing rules now cover approved physicians linked to the patient. Parent rules for chats are unchanged.
create or replace function public.can_view_child(p_child uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.family_links l where l.parent_id = (select auth.uid()) and l.child_id = p_child)
      or (public.is_physician() and exists (select 1 from public.physician_links k where k.physician_id = (select auth.uid()) and k.patient_id = p_child))
$$;
create or replace function public.can_view_child_chats(p_child uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.family_links l join public.profiles p on p.user_id = l.child_id
    where l.parent_id = (select auth.uid()) and l.child_id = p_child
      and (p.age_band in ('3-5', '6-8', '9-12') or p.age_band is null or l.teen_shares_chats))
      or (public.is_physician() and exists (select 1 from public.physician_links k where k.physician_id = (select auth.uid()) and k.patient_id = p_child))
$$;
-- Linked carers can see the other carers' names on a patient (parent sees the physician's username, and so on).
create or replace function public.shares_patient(p_other uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.family_links l where l.child_id = (select auth.uid()) and l.parent_id = p_other)
      or exists (select 1 from public.physician_links k where k.patient_id = (select auth.uid()) and k.physician_id = p_other)
      or exists (select 1 from public.link_requests r where r.patient_id = (select auth.uid()) and r.from_id = p_other)
      or exists (select 1 from public.link_requests r join public.family_links l on l.child_id = r.patient_id where l.parent_id = (select auth.uid()) and r.from_id = p_other)
      or exists (select 1 from public.physician_links k join public.family_links l on l.child_id = k.patient_id where l.parent_id = (select auth.uid()) and k.physician_id = p_other)
$$;
revoke all on function public.shares_patient(uuid) from public, anon;
grant execute on function public.shares_patient(uuid) to authenticated;
create policy profiles_linked on public.profiles for select to authenticated using (public.shares_patient(user_id));

-- ---------------------------------------------------------------- physician and parent context on a patient profile
create table if not exists public.patient_context (
  patient_id uuid not null references auth.users(id) on delete cascade,
  author_id  uuid not null references auth.users(id) on delete cascade,
  kind       text not null check (kind in ('physician', 'parent')),
  diagnosis  text check (char_length(diagnosis) <= 300),
  body       text not null default '' check (char_length(body) <= 4000),
  updated_at timestamptz not null default now(),
  primary key (patient_id, author_id)
);
alter table public.patient_context enable row level security;
create policy patient_context_patient on public.patient_context for select to authenticated using (patient_id = (select auth.uid()) or public.can_view_child(patient_id));
create policy patient_context_author on public.patient_context for insert to authenticated with check (author_id = (select auth.uid()) and public.can_view_child(patient_id)
  and kind = case when public.is_physician() then 'physician' else 'parent' end);
create policy patient_context_author_upd on public.patient_context for update to authenticated using (author_id = (select auth.uid()) and public.can_view_child(patient_id)) with check (author_id = (select auth.uid()));
create policy patient_context_author_del on public.patient_context for delete to authenticated using (author_id = (select auth.uid()));

-- ---------------------------------------------------------------- assignments with reading tracking
create table if not exists public.assignments (
  id          uuid primary key default gen_random_uuid(),
  patient_id  uuid not null references auth.users(id) on delete cascade,
  author_id   uuid not null references auth.users(id) on delete cascade,
  title       text not null check (char_length(title) between 1 and 120),
  body        text not null check (char_length(body) between 1 and 6000),
  topic_id    text,
  words       int not null default 0,
  created_at  timestamptz not null default now(),
  opened_at   timestamptz, finished_at timestamptz,
  active_seconds int not null default 0, scroll_pct int not null default 0,
  status      text not null default 'new' check (status in ('new', 'opened', 'skimmed', 'read')),
  understood  boolean
);
create index if not exists assignments_patient_idx on public.assignments (patient_id, created_at desc);
alter table public.assignments enable row level security;
create policy assignments_read on public.assignments for select to authenticated using (patient_id = (select auth.uid()) or author_id = (select auth.uid()) or public.can_view_child(patient_id));
create policy assignments_write on public.assignments for insert to authenticated with check (author_id = (select auth.uid()) and public.is_physician() and public.can_view_child(patient_id));
create policy assignments_delete on public.assignments for delete to authenticated using (author_id = (select auth.uid()));

/** The patient's device reports how long the assignment was actually on screen and how far it was scrolled. */
create or replace function public.track_assignment(p_id uuid, p_seconds int, p_scroll int, p_status text, p_understood boolean default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_status not in ('opened', 'skimmed', 'read') then raise exception 'bad status'; end if;
  update public.assignments set
    opened_at = coalesce(opened_at, now()),
    active_seconds = greatest(active_seconds, least(coalesce(p_seconds, 0), 7200)),
    scroll_pct = greatest(scroll_pct, least(greatest(coalesce(p_scroll, 0), 0), 100)),
    status = case when status = 'read' then 'read' when p_status = 'read' then 'read' when p_status = 'skimmed' or status = 'skimmed' then 'skimmed' else 'opened' end,
    finished_at = case when p_status in ('read', 'skimmed') then coalesce(finished_at, now()) else finished_at end,
    understood = coalesce(p_understood, understood)
  where id = p_id and patient_id = auth.uid();
end $$;
revoke all on function public.track_assignment(uuid, int, int, text, boolean) from public, anon;
grant execute on function public.track_assignment(uuid, int, int, text, boolean) to authenticated;

-- ---------------------------------------------------------------- questions sent to physicians
create table if not exists public.care_questions (
  id          uuid primary key default gen_random_uuid(),
  patient_id  uuid not null default auth.uid() references auth.users(id) on delete cascade,
  physician_id uuid references auth.users(id) on delete set null,   -- null: every linked physician
  question    text not null check (char_length(question) between 3 and 600),
  created_at  timestamptz not null default now(),
  answer      text check (char_length(answer) <= 3000),
  answered_by uuid references auth.users(id) on delete set null,
  answered_at timestamptz, seen_at timestamptz
);
create index if not exists care_questions_patient_idx on public.care_questions (patient_id, created_at desc);
alter table public.care_questions enable row level security;
create policy care_questions_own on public.care_questions for select to authenticated using (patient_id = (select auth.uid()) or public.can_view_child(patient_id));
create policy care_questions_send on public.care_questions for insert to authenticated with check (patient_id = (select auth.uid()) and exists (select 1 from public.physician_links k where k.patient_id = (select auth.uid()) and (care_questions.physician_id is null or k.physician_id = care_questions.physician_id)));
create policy care_questions_seen on public.care_questions for update to authenticated using (patient_id = (select auth.uid())) with check (patient_id = (select auth.uid()));
create policy care_questions_delete on public.care_questions for delete to authenticated using (patient_id = (select auth.uid()) and answer is null);

create or replace function public.answer_care_question(p_id uuid, p_answer text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_physician() then raise exception 'physicians only'; end if;
  update public.care_questions set answer = left(p_answer, 3000), answered_by = auth.uid(), answered_at = now(), seen_at = null
  where id = p_id and exists (select 1 from public.physician_links k where k.physician_id = auth.uid() and k.patient_id = care_questions.patient_id)
    and (physician_id is null or physician_id = auth.uid());
  if not found then raise exception 'question not found'; end if;
end $$;
revoke all on function public.answer_care_question(uuid, text) from public, anon;
grant execute on function public.answer_care_question(uuid, text) to authenticated;

-- ---------------------------------------------------------------- administrators
create or replace function public.admin_decide_role(p_user uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_role text;
begin
  if not public.is_admin() then raise exception 'administrators only'; end if;
  select role into v_role from public.role_requests where user_id = p_user;
  if v_role is null then raise exception 'no request for this account'; end if;
  update public.role_requests set status = case when p_approve then 'approved' else 'rejected' end, decided_at = now(), decided_by = auth.uid() where user_id = p_user;
  update auth.users set raw_app_meta_data = case when p_approve then coalesce(raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('role', v_role)
    else coalesce(raw_app_meta_data, '{}'::jsonb) - 'role' end, updated_at = now()
  where id = p_user and coalesce(raw_app_meta_data ->> 'role', '') <> 'admin';
end $$;
revoke all on function public.admin_decide_role(uuid, boolean) from public, anon;
grant execute on function public.admin_decide_role(uuid, boolean) to authenticated;

create or replace function public.admin_contact(p_user uuid) returns json
language plpgsql security definer set search_path = '' as $$
declare v_key text; c private.contacts;
begin
  if not public.is_admin() then raise exception 'administrators only'; end if;
  select * into c from private.contacts where user_id = p_user; if c.user_id is null then return null; end if;
  v_key := private.contact_key();
  return json_build_object('email', case when c.email_enc is null then null else extensions.pgp_sym_decrypt(c.email_enc, v_key) end,
                           'phone', case when c.phone_enc is null then null else extensions.pgp_sym_decrypt(c.phone_enc, v_key) end);
end $$;
revoke all on function public.admin_contact(uuid) from public, anon;
grant execute on function public.admin_contact(uuid) to authenticated;

-- ---------------------------------------------------------------- research: aggregate usage only, no specifics
create or replace function public.research_usage() returns json
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_researcher() then raise exception 'research team only'; end if;
  return (select json_agg(row_to_json(t)) from (
    select p.account_type as type, count(*) as accounts,
      count(*) filter (where exists (select 1 from public.messages m where m.user_id = p.user_id and m.created_at > now() - interval '7 days')) as active_7d,
      count(*) filter (where exists (select 1 from public.messages m where m.user_id = p.user_id and m.created_at > now() - interval '30 days')) as active_30d,
      (select count(*) from public.conversations c join public.profiles q on q.user_id = c.user_id where q.account_type = p.account_type) as conversations,
      (select count(*) from public.messages m join public.profiles q on q.user_id = m.user_id where q.account_type = p.account_type and m.role = 'user') as questions_asked,
      case when p.account_type = 'physician' then (select count(*) from public.physician_links) end as patient_links,
      case when p.account_type = 'physician' then (select count(*) from public.assignments) end as assignments_sent,
      case when p.account_type = 'physician' then (select count(*) from public.care_questions where answered_at is not null) end as questions_answered,
      case when p.account_type = 'parent' then (select count(*) from public.family_links) end as family_links
    from public.profiles p group by p.account_type order by p.account_type) t);
end $$;
revoke all on function public.research_usage() from public, anon;
grant execute on function public.research_usage() to authenticated;

/** Researchers add participants to a cohort by ID, many at once. Only research-consented accounts can be added. */
create or replace function public.cohort_add_ids(p_cohort uuid, p_ids text[]) returns json
language plpgsql security definer set search_path = '' as $$
declare v_id text; v_uid uuid; v_consent boolean; v_added int := 0; v_missing text[] := '{}'; v_noconsent text[] := '{}';
begin
  if not public.is_researcher() then raise exception 'research team only'; end if;
  if coalesce(array_length(p_ids, 1), 0) > 1000 then raise exception 'add up to 1000 IDs at a time'; end if;
  foreach v_id in array coalesce(p_ids, '{}') loop
    v_id := regexp_replace(v_id, '\D', '', 'g'); continue when v_id = '';
    v_uid := null; v_consent := null;
    select user_id, research_consent into v_uid, v_consent from public.profiles where public_id = v_id;
    if v_uid is null then v_missing := v_missing || v_id; continue; end if;
    if not v_consent then v_noconsent := v_noconsent || v_id; continue; end if;
    insert into public.cohort_members (cohort_id, user_id) values (p_cohort, v_uid) on conflict do nothing; v_added := v_added + 1;
  end loop;
  return json_build_object('added', v_added, 'not_found', v_missing, 'no_consent', v_noconsent);
end $$;
revoke all on function public.cohort_add_ids(uuid, text[]) from public, anon;
grant execute on function public.cohort_add_ids(uuid, text[]) to authenticated;

-- ---------------------------------------------------------------- clear all chats (patients)
create or replace function public.clear_my_chats() returns void language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.messages where user_id = auth.uid();
  delete from public.conversations where user_id = auth.uid();
end $$;
revoke all on function public.clear_my_chats() from public, anon;
grant execute on function public.clear_my_chats() to authenticated;

-- ---------------------------------------------------------------- deletion covers the new tables
create or replace function public.delete_my_data() returns void
language plpgsql security invoker set search_path = public as $$
begin
  delete from public.user_state           where user_id = auth.uid();
  delete from public.research_answers     where user_id = auth.uid();
  delete from public.study_responses      where user_id = auth.uid();
  delete from public.clinician_ratings    where user_id = auth.uid();
  delete from public.messages             where user_id = auth.uid();
  delete from public.conversations        where user_id = auth.uid();
  delete from public.adaptation_events    where user_id = auth.uid();
  delete from public.memory_records       where user_id = auth.uid();
  delete from public.comprehension_checks where user_id = auth.uid();
  delete from public.resource_matches     where user_id = auth.uid();
  delete from public.checkins             where user_id = auth.uid();
  delete from public.retention_checks     where user_id = auth.uid();
  delete from public.pair_codes           where child_id = auth.uid();
  delete from public.family_links         where parent_id = auth.uid() or child_id = auth.uid();
  delete from public.physician_links      where physician_id = auth.uid() or patient_id = auth.uid();
  delete from public.link_requests        where from_id = auth.uid() or patient_id = auth.uid();
  delete from public.care_questions       where patient_id = auth.uid() and answer is null;
end $$;
revoke all on function public.delete_my_data() from public, anon;
grant execute on function public.delete_my_data() to authenticated;

-- Pairing codes still work; the account-type change is now a trusted write.
create or replace function public.redeem_pair_code(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_child uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if (select count(*) from public.pair_attempts where user_id = auth.uid() and ts > now() - interval '1 hour') >= 10 then raise exception 'too many attempts'; end if;
  insert into public.pair_attempts (user_id) values (auth.uid());
  select child_id into v_child from public.pair_codes where code = p_code and expires_at > now();
  if v_child is null or v_child = auth.uid() then return null; end if;
  insert into public.family_links (parent_id, child_id) values (auth.uid(), v_child) on conflict do nothing;
  perform set_config('onc.trusted', '1', true);
  update public.profiles set account_type = 'parent' where user_id = auth.uid() and account_type = 'child';
  perform set_config('onc.trusted', '0', true);
  delete from public.pair_codes where code = p_code;
  return v_child;
end $$;

/** For accounts made before usernames existed (or with email): pick the account type. Physician and research need approval. */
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
  if p_type in ('physician', 'researcher') then
    insert into public.role_requests (user_id, role, note) values (auth.uid(), p_type, left(p_note, 300))
    on conflict (user_id) do update set role = excluded.role, note = excluded.note, status = 'pending', created_at = now(), decided_at = null, decided_by = null
    where public.role_requests.status <> 'approved' or public.role_requests.role <> excluded.role;
  end if;
end $$;
revoke all on function public.choose_account_type(text, text, text) from public, anon;
grant execute on function public.choose_account_type(text, text, text) to authenticated;

-- (applied separately as accounts_v2_grants) only signed-in users can check whether they may answer a request.
revoke all on function public.can_answer_request(uuid) from public, anon;
grant execute on function public.can_answer_request(uuid) to authenticated;
