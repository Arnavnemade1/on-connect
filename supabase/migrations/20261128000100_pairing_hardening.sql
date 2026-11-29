-- Trigger functions need no EXECUTE grant; pairing codes get a 10-failed-attempts-per-hour limit per account.
revoke all on function public.check_child_consent() from public, anon, authenticated;

create table if not exists public.pair_attempts (
  user_id uuid not null references auth.users(id) on delete cascade,
  ts      timestamptz not null default now()
);
create index if not exists pair_attempts_user_idx on public.pair_attempts (user_id, ts);
alter table public.pair_attempts enable row level security;
-- No policies: only the security-definer redeem function reads or writes this table.

-- Returns the child's id on success and null for a wrong or expired code. A failed attempt must not raise, or the
-- transaction would roll back the attempt record that enforces the 10-per-hour limit.
create or replace function public.redeem_pair_code(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_child uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if (select count(*) from public.pair_attempts where user_id = auth.uid() and ts > now() - interval '1 hour') >= 10 then
    raise exception 'too many attempts, try again later';
  end if;
  select child_id into v_child from public.pair_codes where code = p_code and expires_at > now();
  if v_child is null or v_child = auth.uid() then
    insert into public.pair_attempts (user_id) values (auth.uid());
    return null;
  end if;
  insert into public.family_links (parent_id, child_id) values (auth.uid(), v_child) on conflict do nothing;
  update public.profiles set account_type = 'parent' where user_id = auth.uid();
  delete from public.pair_codes where code = p_code;
  return v_child;
end $$;
revoke all on function public.redeem_pair_code(text) from public, anon;
grant execute on function public.redeem_pair_code(text) to authenticated;
