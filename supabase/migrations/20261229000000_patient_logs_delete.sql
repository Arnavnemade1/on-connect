-- When a patient's conversation is deleted ("Clear all chats", "Erase cloud data"), delete the physician-side summaries of it.
-- A trigger with definer rights, because patients have no delete access to patient_logs.
create or replace function public.delete_patient_logs_for_conversation() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.patient_logs where patient_id = old.user_id and conversation_id = old.id;
  return old;
end $$;
revoke all on function public.delete_patient_logs_for_conversation() from public, anon, authenticated;
drop trigger if exists conversations_delete_patient_logs on public.conversations;
create trigger conversations_delete_patient_logs after delete on public.conversations
  for each row execute function public.delete_patient_logs_for_conversation();
