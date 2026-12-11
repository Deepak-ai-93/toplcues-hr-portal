-- RPC to fetch recently created notifications for a given entity so the webapp's
-- /api/send-email endpoint can dispatch real-time Brevo SMTP emails without
-- requiring Supabase Edge Functions or Service Role keys on the web server.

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
    and (
      n.actor_uid = auth.uid()
      or n.recipient_uid = auth.uid()
      or public.is_management()
    )
  order by n.created_at desc;
$$;

revoke all on function public.get_notification_emails_for_entity(text, text, integer) from public, anon;
grant execute on function public.get_notification_emails_for_entity(text, text, integer) to authenticated;
