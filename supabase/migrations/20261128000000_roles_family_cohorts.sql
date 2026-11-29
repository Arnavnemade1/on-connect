-- v0.8: account types (child / parent), parent–child pairing, researcher cohorts, and metrics-2.0 tables.
-- Researcher and admin roles stay in auth app_metadata (set only by a system administrator), never in user-editable tables.
--
-- What a paired parent can read about a child (age-based, matching adolescent-confidentiality norms):
--   child under 13 (age band 3-5, 6-8, 9-12): profile, conversations and messages, check-ins, quick checks, retention checks
--   child 13+ (13-15, 16-18): profile, check-ins, quick checks, retention checks; conversations and messages only when
--   the teen turns on sharing (family_links.teen_shares_chats).

-- ---------------------------------------------------------------- account type
alter table public.profiles add column if not exists account_type text not null default 'child' check (account_type in ('child', 'parent'));

-- ---------------------------------------------------------------- pairing
create table if not exists public.pair_codes (
  code       text primary key check (code ~ '^[0-9]{6}$'),
  child_id   uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '15 minutes'
);
create index if not exists pair_codes_child_idx on public.pair_codes (child_id);
alter table public.pair_codes enable row level security;
-- A child account can create and see its own codes; nobody can list other people's codes.
create policy pair_codes_own on public.pair_codes for all to authenticated using (child_id = (select auth.uid())) with check (child_id = (select auth.uid()));

create table if not exists public.family_links (
  parent_id         uuid not null references auth.users(id) on delete cascade,
  child_id          uuid not null references auth.users(id) on delete cascade,
  teen_shares_chats boolean not null default false,
  created_at        timestamptz not null default now(),
  primary key (parent_id, child_id),
  check (parent_id <> child_id)
);
create index if not exists family_links_child_idx on public.family_links (child_id);
alter table public.family_links enable row level security;
create policy family_links_read on public.family_links for select to authenticated using (parent_id = (select auth.uid()) or child_id = (select auth.uid()));
-- Only the child can change chat sharing; either side can end the link. Links are created only by redeem_pair_code().
create policy family_links_child_update on public.family_links for update to authenticated using (child_id = (select auth.uid())) with check (child_id = (select auth.uid()));
create policy family_links_delete on public.family_links for delete to authenticated using (parent_id = (select auth.uid()) or child_id = (select auth.uid()));

/** A parent redeems a child's 6-digit code. Codes are single-use and expire after 15 minutes. */
create or replace function public.redeem_pair_code(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_child uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select child_id into v_child from public.pair_codes where code = p_code and expires_at > now();
  if v_child is null then raise exception 'invalid or expired code'; end if;
  if v_child = auth.uid() then raise exception 'cannot pair with yourself'; end if;
  insert into public.family_links (parent_id, child_id) values (auth.uid(), v_child) on conflict do nothing;
  update public.profiles set account_type = 'parent' where user_id = auth.uid();
  delete from public.pair_codes where code = p_code;
  return v_child;
end $$;
revoke all on function public.redeem_pair_code(text) from public, anon;
grant execute on function public.redeem_pair_code(text) to authenticated;

create or replace function public.can_view_child(p_child uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.family_links l where l.parent_id = (select auth.uid()) and l.child_id = p_child)
$$;
create or replace function public.can_view_child_chats(p_child uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.family_links l join public.profiles p on p.user_id = l.child_id
    where l.parent_id = (select auth.uid()) and l.child_id = p_child
      and (p.age_band in ('3-5', '6-8', '9-12') or p.age_band is null or l.teen_shares_chats))
$$;
revoke all on function public.can_view_child(uuid) from public, anon;
revoke all on function public.can_view_child_chats(uuid) from public, anon;
grant execute on function public.can_view_child(uuid) to authenticated;
grant execute on function public.can_view_child_chats(uuid) to authenticated;

create policy profiles_parent on public.profiles for select to authenticated using (public.can_view_child(user_id));
create policy conversations_parent on public.conversations for select to authenticated using (public.can_view_child_chats(user_id));
create policy messages_parent on public.messages for select to authenticated using (public.can_view_child_chats(user_id));
create policy checks_parent on public.comprehension_checks for select to authenticated using (public.can_view_child(user_id));

-- ---------------------------------------------------------------- metrics-2.0
create table if not exists public.checkins (
  id              text primary key check (char_length(id) between 4 and 60),
  user_id         uuid not null default auth.uid() references auth.users(id) on delete cascade,
  conversation_id text, message_id text,
  phase           text not null check (phase in ('pre', 'turn', 'post')),
  who             text not null check (who in ('child', 'caregiver')),
  scale           int not null check (scale in (4, 10)),
  worry int, confusion int, confidence int, understanding int,
  ts              timestamptz not null default now(),
  check (coalesce(worry, 0) between 0 and scale and coalesce(confusion, 0) between 0 and scale and coalesce(confidence, 0) between 0 and scale and coalesce(understanding, 0) between 0 and scale)
);
create index if not exists checkins_user_idx on public.checkins (user_id, ts);
create table if not exists public.retention_checks (
  id               text primary key check (char_length(id) between 4 and 60),
  user_id          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  topic            text not null, question text not null,
  conversation_id  text, asked_conversation text,
  created_turn int, due_turn int, created_at timestamptz, asked_at timestamptz,
  choice int, correct boolean, gap_turns int, gap_minutes int
);
create index if not exists retention_user_idx on public.retention_checks (user_id);
do $$ declare t text; begin
  foreach t in array array['checkins','retention_checks'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t || '_own', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_researcher() and exists (select 1 from public.profiles p where p.user_id = %I.user_id and p.research_consent))', t || '_research', t, t);
    execute format('create policy %I on public.%I for select to authenticated using (public.can_view_child(user_id))', t || '_parent', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- researcher cohorts (groups of child accounts)
create table if not exists public.cohorts (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(name) between 1 and 80),
  note       text check (char_length(note) <= 500),
  created_by uuid not null default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists public.cohort_members (
  cohort_id uuid not null references public.cohorts(id) on delete cascade,
  user_id   uuid not null references auth.users(id) on delete cascade,
  added_at  timestamptz not null default now(),
  primary key (cohort_id, user_id)
);
create index if not exists cohort_members_user_idx on public.cohort_members (user_id);
alter table public.cohorts enable row level security;
alter table public.cohort_members enable row level security;
create policy cohorts_research on public.cohorts for all to authenticated using (public.is_researcher()) with check (public.is_researcher());
create policy cohort_members_research on public.cohort_members for all to authenticated using (public.is_researcher()) with check (public.is_researcher());

-- ---------------------------------------------------------------- consent rule for young children
-- A child under 13 can only give research consent once a parent account is paired (parental permission plus child assent).
create or replace function public.check_child_consent() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.research_consent and not coalesce(old.research_consent, false) and new.account_type = 'child'
     and new.age_band in ('3-5', '6-8', '9-12')
     and not exists (select 1 from public.family_links l where l.child_id = new.user_id) then
    raise exception 'a paired parent account is required before a child under 13 can join research';
  end if;
  return new;
end $$;
drop trigger if exists profiles_child_consent on public.profiles;
create trigger profiles_child_consent before insert or update of research_consent on public.profiles for each row execute function public.check_child_consent();

-- ---------------------------------------------------------------- deletion covers the new tables
create or replace function public.delete_my_data() returns void
language plpgsql security invoker set search_path = public as $$
begin
  delete from public.user_state           where user_id = auth.uid();
  delete from public.research_answers     where user_id = auth.uid();
  delete from public.study_responses      where user_id = auth.uid();
  delete from public.clinician_ratings    where user_id = auth.uid();
  delete from public.conversations        where user_id = auth.uid();
  delete from public.adaptation_events    where user_id = auth.uid();
  delete from public.memory_records       where user_id = auth.uid();
  delete from public.comprehension_checks where user_id = auth.uid();
  delete from public.resource_matches     where user_id = auth.uid();
  delete from public.checkins             where user_id = auth.uid();
  delete from public.retention_checks     where user_id = auth.uid();
  delete from public.pair_codes           where child_id = auth.uid();
  delete from public.family_links         where parent_id = auth.uid() or child_id = auth.uid();
end $$;
revoke all on function public.delete_my_data() from public, anon;
grant execute on function public.delete_my_data() to authenticated;
