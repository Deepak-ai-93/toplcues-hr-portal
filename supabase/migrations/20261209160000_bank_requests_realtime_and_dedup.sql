-- Deduplicate pending bank_change_requests per staff + enable Realtime for bank_change_requests and staff
-- Generated: 2026-12-09

create or replace function public.submit_bank_change_request(
  p_account_holder_name text,
  p_bank_name text,
  p_account_number_masked text,
  p_ifsc text,
  p_branch_name text default 'Main Branch',
  p_account_type text default 'Savings',
  p_upi_id text default null
)
returns public.bank_change_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff_id text;
  v_staff_name text;
  v_staff_code text;
  v_uid uuid := auth.uid();
  v_email text := coalesce(nullif(public.jwt_email(), ''), 'staff@topclues.in');
  v_req_id text := 'bcr_' || (extract(epoch from clock_timestamp()) * 1000)::bigint::text;
  v_row public.bank_change_requests;
  v_mgr record;
begin
  v_staff_id := public.my_staff_id();
  if v_staff_id is null or v_uid is null then
    raise exception 'No active staff profile found for current user.';
  end if;

  -- Supersede any older Pending requests for this staff so only 1 Pending request exists at a time
  update public.bank_change_requests
  set status = 'Rejected',
      reviewed_by = 'SYSTEM',
      reviewed_at = now(),
      rejection_reason = 'Superseded by newer bank change request.'
  where staff_id = v_staff_id
    and status = 'Pending';

  select full_name, employee_code
    into v_staff_name, v_staff_code
  from public.staff
  where id = v_staff_id;

  insert into public.bank_change_requests (
    id, staff_id, requester_uid, account_holder_name, bank_name, account_number_masked,
    ifsc, branch_name, account_type, upi_id, status, submitted_at
  ) values (
    v_req_id, v_staff_id, v_uid, trim(p_account_holder_name), trim(p_bank_name), trim(p_account_number_masked),
    upper(trim(p_ifsc)), coalesce(nullif(trim(p_branch_name), ''), 'Main Branch'),
    case when p_account_type in ('Savings', 'Current') then p_account_type else 'Savings' end,
    nullif(trim(p_upi_id), ''), 'Pending', now()
  )
  returning * into v_row;

  -- Notify all active CEO (SUPER_ADMIN) and HR users
  for v_mgr in
    select id as uid, email
    from public.profiles
    where role in ('SUPER_ADMIN', 'HR')
      and is_active = true
  loop
    insert into public.notifications (
      recipient_uid, recipient_email, actor_uid, actor_email, actor_role,
      type, entity_type, entity_id, title, message
    ) values (
      v_mgr.uid, v_mgr.email, v_uid, v_email, 'STAFF',
      'BANK_CHANGE_SUBMITTED', 'STAFF', v_staff_id,
      'Bank Detail Change Request',
      coalesce(v_staff_name, v_email) || ' (' || coalesce(v_staff_code, v_staff_id) || ') requested bank update to ' || trim(p_bank_name) || ' (' || trim(p_account_number_masked) || ').'
    );
  end loop;

  return v_row;
end;
$$;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'bank_change_requests'
  ) then
    alter publication supabase_realtime add table public.bank_change_requests;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'staff'
  ) then
    alter publication supabase_realtime add table public.staff;
  end if;
end $$;
