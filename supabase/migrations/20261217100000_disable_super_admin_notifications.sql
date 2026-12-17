-- Disable all notifications (in-app, realtime, push, and email) for SUPER_ADMIN.
-- Only HR and STAFF receive notifications.

-- 1. Helper to check whether a notification recipient is a SUPER_ADMIN
create or replace function public.is_super_admin_recipient(
  p_uid uuid,
  p_email text
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    exists (
      select 1
      from public.profiles p
      where p.id = p_uid
        and p.role = 'SUPER_ADMIN'
    )
    or coalesce(public.role_for_email(p_email), '') = 'SUPER_ADMIN';
$$;

revoke all on function public.is_super_admin_recipient(uuid, text) from public, anon;
grant execute on function public.is_super_admin_recipient(uuid, text) to authenticated;

-- 2. BEFORE INSERT trigger on public.notifications: silently skip any SUPER_ADMIN recipient
create or replace function public.skip_super_admin_notifications()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_super_admin_recipient(new.recipient_uid, new.recipient_email) then
    return null;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_skip_super_admin_notifications on public.notifications;
create trigger trg_skip_super_admin_notifications
  before insert on public.notifications
  for each row
  execute function public.skip_super_admin_notifications();

-- 3. Update notify_all_active_users so broadcasts only target HR and STAFF (and return accurate count)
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
      and not public.is_super_admin_recipient(id, email)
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

-- 4. Update get_notification_emails_for_entity to exclude SUPER_ADMIN recipients
create or replace function public.get_notification_emails_for_entity(
  p_entity_type text,
  p_entity_id text default null,
  p_since_seconds integer default 120
)
returns table (
  id text,
  recipient_uid uuid,
  recipient_email text,
  recipient_name text,
  recipient_role text,
  type text,
  entity_type text,
  entity_id text,
  title text,
  message text,
  created_at timestamptz
)
language sql
security definer
set search_path = public
as $$
  select
    n.id,
    n.recipient_uid,
    coalesce(nullif(trim(n.recipient_email), ''), p.email) as recipient_email,
    coalesce(
      s.full_name,
      p.display_name,
      case
        when p.role = 'SUPER_ADMIN' then 'CEO'
        when p.role = 'HR' then 'HR Team'
        else 'Team Member'
      end
    ) as recipient_name,
    coalesce(p.role, 'STAFF') as recipient_role,
    n.type,
    n.entity_type,
    n.entity_id,
    n.title,
    n.message,
    n.created_at
  from public.notifications n
  left join public.profiles p on p.id = n.recipient_uid
  left join public.staff s on lower(s.google_email) = lower(coalesce(nullif(trim(n.recipient_email), ''), p.email))
  where auth.uid() is not null
    and n.entity_type = p_entity_type
    and (p_entity_id is null or n.entity_id = p_entity_id)
    and n.created_at >= now() - make_interval(secs => greatest(10, least(coalesce(p_since_seconds, 120), 3600)))
    and not public.is_super_admin_recipient(
      n.recipient_uid,
      coalesce(nullif(trim(n.recipient_email), ''), p.email)
    )
    and (
      n.actor_uid = auth.uid()
      or n.recipient_uid = auth.uid()
      or public.is_management()
    )
  order by n.created_at desc;
$$;

revoke all on function public.get_notification_emails_for_entity(text, text, integer) from public, anon;
grant execute on function public.get_notification_emails_for_entity(text, text, integer) to authenticated;
