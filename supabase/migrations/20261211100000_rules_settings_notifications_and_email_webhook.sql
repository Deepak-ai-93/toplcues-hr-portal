-- Real-time notifications for Rules/Terms & Company Settings changes
-- Every row inserted into public.notifications triggers:
--   1. Supabase Realtime (in-app bell/drawer)
--   2. Database Webhook -> send-push-notification (Web Push)
--   3. Database Webhook -> send-notification-email (Brevo SMTP real-time email)
--
-- To enable real-time Brevo SMTP emails in Supabase Dashboard:
--   Database -> Webhooks -> Create a new hook:
--     Name: send-notification-email
--     Table: public.notifications
--     Events: INSERT
--     Type: Supabase Edge Functions
--     Edge Function: send-notification-email

-- 1. Extend notifications constraints for Terms & Rules/Settings updates
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications
  add constraint notifications_type_check check (type in (
    'LEAVE_APPLIED', 'LEAVE_HR_APPROVED', 'LEAVE_CEO_APPROVED', 'LEAVE_APPROVED', 'LEAVE_REJECTED', 'LEAVE_CANCELLED',
    'RESIGNATION_SUBMITTED', 'RESIGNATION_HR_APPROVED', 'RESIGNATION_CEO_APPROVED', 'RESIGNATION_REJECTED',
    'SALARY_SLIP_SENT', 'SALARY_REVISED', 'OFFER_LETTER_UPLOADED',
    'POINT_ADJUSTED', 'SALARY_REVISION_CREATED', 'SALARY_REVISION_APPROVED', 'SALARY_REVISION_REJECTED',
    'EXPENSE_SUBMITTED', 'EXPENSE_APPROVED', 'EXPENSE_REJECTED',
    'BANK_CHANGE_SUBMITTED', 'BANK_CHANGE_APPROVED', 'BANK_CHANGE_REJECTED',
    'TERMS_PUBLISHED', 'RULES_UPDATED'
  ));

alter table public.notifications drop constraint if exists notifications_entity_type_check;
alter table public.notifications
  add constraint notifications_entity_type_check check (
    entity_type in ('LEAVE', 'RESIGNATION', 'PAYROLL', 'STAFF', 'SETTINGS', 'POINTS', 'EXPENSE', 'TERMS')
  );

-- 2. RPC: Notify all active users (CEO, HR, and Staff) for company-wide updates
create or replace function public.notify_all_active_users(
  p_type text,
  p_entity_type text,
  p_entity_id text,
  p_title text,
  p_message text,
  p_include_actor boolean default true
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_actor_email text;
  v_actor_role text;
  v_recipient record;
  v_count integer := 0;
begin
  if v_uid is null or not public.is_management() then
    raise exception 'Only management (CEO / HR) can broadcast notifications.';
  end if;

  if p_type is null or p_entity_type is null or p_entity_id is null or p_title is null or p_message is null then
    raise exception 'All notification fields are required.';
  end if;

  select email, role
    into v_actor_email, v_actor_role
  from public.profiles
  where id = v_uid;

  for v_recipient in
    select id as uid, email
    from public.profiles
    where is_active = true
      and email is not null
      and (p_include_actor or id <> v_uid)
  loop
    insert into public.notifications (
      recipient_uid,
      recipient_email,
      actor_uid,
      actor_email,
      actor_role,
      type,
      entity_type,
      entity_id,
      title,
      message
    ) values (
      v_recipient.uid,
      v_recipient.email,
      v_uid,
      coalesce(v_actor_email, 'system@topclues.in'),
      coalesce(v_actor_role, 'SUPER_ADMIN'),
      p_type,
      p_entity_type,
      p_entity_id,
      p_title,
      p_message
    );
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.notify_all_active_users(text, text, text, text, text, boolean) from public, anon;
grant execute on function public.notify_all_active_users(text, text, text, text, text, boolean) to authenticated;
