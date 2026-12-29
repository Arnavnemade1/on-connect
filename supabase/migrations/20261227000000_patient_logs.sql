-- Physician-side durable summaries of linked patient conversations.
create table if not exists public.patient_logs (
  physician_id uuid not null references auth.users(id) on delete cascade,
  patient_id uuid not null references auth.users(id) on delete cascade,
  conversation_id text not null check (char_length(conversation_id) between 4 and 40),
  conversation_title text not null default 'Conversation' check (char_length(conversation_title) <= 120),
  summary text not null check (char_length(summary) between 1 and 180),
  signals jsonb not null default '[]'::jsonb check (jsonb_typeof(signals) = 'array'),
  analysis_status text not null check (analysis_status in ('complete', 'unavailable')),
  message_count integer not null default 0 check (message_count >= 0),
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (physician_id, patient_id, conversation_id)
);
create index if not exists patient_logs_patient_recent_idx on public.patient_logs (patient_id, last_message_at desc);
alter table public.patient_logs enable row level security;

create policy patient_logs_physician_read on public.patient_logs for select to authenticated
  using (physician_id = (select auth.uid()) and public.is_physician()
    and exists (select 1 from public.physician_links k where k.physician_id = (select auth.uid()) and k.patient_id = patient_logs.patient_id));
create policy patient_logs_physician_insert on public.patient_logs for insert to authenticated
  with check (physician_id = (select auth.uid()) and public.is_physician()
    and exists (select 1 from public.physician_links k where k.physician_id = (select auth.uid()) and k.patient_id = patient_logs.patient_id));
create policy patient_logs_physician_update on public.patient_logs for update to authenticated
  using (physician_id = (select auth.uid()) and public.is_physician()
    and exists (select 1 from public.physician_links k where k.physician_id = (select auth.uid()) and k.patient_id = patient_logs.patient_id))
  with check (physician_id = (select auth.uid()) and public.is_physician()
    and exists (select 1 from public.physician_links k where k.physician_id = (select auth.uid()) and k.patient_id = patient_logs.patient_id));

-- A patient can ask the server to save an AI analysis, but cannot read or delete the physician's copy.
create or replace function public.save_patient_log(
  p_physician_id uuid,
  p_conversation_id text,
  p_conversation_title text,
  p_summary text,
  p_signals jsonb,
  p_analysis_status text,
  p_message_count integer,
  p_last_message_at timestamptz
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null
    or coalesce(p_analysis_status, '') not in ('complete', 'unavailable')
    or p_signals is null
    or jsonb_typeof(p_signals) <> 'array'
    or char_length(coalesce(p_conversation_id, '')) not between 4 and 40
    or char_length(coalesce(p_summary, '')) not between 1 and 180
    or char_length(coalesce(p_conversation_title, '')) > 120
    or coalesce(p_message_count, -1) < 0
  then raise exception 'patient log cannot be saved'; end if;
  if jsonb_array_length(p_signals) > 3 or octet_length(p_signals::text) > 2000
    or exists (
      select 1 from jsonb_array_elements(p_signals) as items(value)
      where jsonb_typeof(value) <> 'object'
        or coalesce(value ->> 'type', '') <> 'possible_severe_symptom'
        or coalesce(value ->> 'label', '') <> 'Possible severe symptom mentioned'
        or char_length(coalesce(value ->> 'evidence', '')) not between 4 and 180
        or not exists (
          select 1 from public.messages m
          where m.user_id = auth.uid() and m.conversation_id = p_conversation_id and m.role = 'user'
            and strpos(lower(m.content), lower(value ->> 'evidence')) > 0
        )
    )
    or not exists (select 1 from public.physician_links k where k.physician_id = p_physician_id and k.patient_id = auth.uid())
    or not exists (select 1 from public.conversations c where c.user_id = auth.uid() and c.id = p_conversation_id)
  then raise exception 'patient log cannot be saved'; end if;

  insert into public.patient_logs (physician_id, patient_id, conversation_id, conversation_title, summary, signals, analysis_status, message_count, last_message_at, updated_at)
  values (p_physician_id, auth.uid(), p_conversation_id, left(p_conversation_title, 120), p_summary, p_signals, p_analysis_status, p_message_count, coalesce(p_last_message_at, now()), now())
  on conflict (physician_id, patient_id, conversation_id) do update set
    conversation_title = excluded.conversation_title,
    summary = excluded.summary,
    signals = excluded.signals,
    analysis_status = excluded.analysis_status,
    message_count = excluded.message_count,
    last_message_at = excluded.last_message_at,
    updated_at = now();
end $$;
revoke all on function public.save_patient_log(uuid, text, text, text, jsonb, text, integer, timestamptz) from public, anon;
grant execute on function public.save_patient_log(uuid, text, text, text, jsonb, text, integer, timestamptz) to authenticated;
