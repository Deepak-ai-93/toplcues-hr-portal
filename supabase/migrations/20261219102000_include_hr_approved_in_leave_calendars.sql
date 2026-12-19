-- Include HR_APPROVED leaves in team & personal leave calendar RPCs
-- (introduced by two-step leave approval in 20261207121500_two_step_leave_approval.sql)
-- Also return `id` and `department` in calendar entries to match LeaveCalendarEntry.

drop function if exists public.get_team_leave_calendar_month(text);

create or replace function public.get_team_leave_calendar_month(
  p_month text -- format: YYYY-MM
)
returns table (
  id text,
  staff_id text,
  full_name text,
  employee_code text,
  department text,
  leave_type text,
  start_date date,
  end_date date,
  days numeric,
  status text,
  leave_request_id text
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_management() then
    raise exception 'Only HR or Super Admin can view team leave calendar.';
  end if;

  return query
  select
    lr.id,
    lr.staff_id,
    s.full_name,
    s.employee_code,
    coalesce(s.department, '') as department,
    lr.leave_type,
    lr.start_date,
    lr.end_date,
    lr.days,
    lr.status,
    lr.id as leave_request_id
  from public.leave_requests lr
  join public.staff s on s.id = lr.staff_id
  where lr.leave_month = p_month
    and lr.status in ('PENDING', 'HR_APPROVED', 'APPROVED')
    and s.status = 'Active'
  order by lr.start_date, s.full_name;
end;
$$;

revoke all on function public.get_team_leave_calendar_month(text) from public, anon;
grant execute on function public.get_team_leave_calendar_month(text) to authenticated;

drop function if exists public.get_my_leave_calendar_month(text);

create or replace function public.get_my_leave_calendar_month(
  p_month text
)
returns table (
  id text,
  staff_id text,
  full_name text,
  employee_code text,
  department text,
  leave_type text,
  start_date date,
  end_date date,
  days numeric,
  status text,
  reason text,
  leave_request_id text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff_id text := public.my_staff_id();
begin
  if v_staff_id is null then
    raise exception 'No active staff profile found.';
  end if;

  return query
  select
    lr.id,
    lr.staff_id,
    s.full_name,
    s.employee_code,
    coalesce(s.department, '') as department,
    lr.leave_type,
    lr.start_date,
    lr.end_date,
    lr.days,
    lr.status,
    lr.reason,
    lr.id as leave_request_id
  from public.leave_requests lr
  join public.staff s on s.id = lr.staff_id
  where lr.staff_id = v_staff_id
    and lr.leave_month = p_month
    and lr.status in ('PENDING', 'HR_APPROVED', 'APPROVED')
  order by lr.start_date;
end;
$$;

revoke all on function public.get_my_leave_calendar_month(text) from public, anon;
grant execute on function public.get_my_leave_calendar_month(text) to authenticated;

create or replace function public.get_my_leaves_on_date(
  p_date date
)
returns table (
  leave_type text,
  leave_request_id text,
  start_date date,
  end_date date,
  reason text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff_id text := public.my_staff_id();
begin
  if v_staff_id is null then
    raise exception 'No active staff profile found.';
  end if;

  return query
  select
    lr.leave_type,
    lr.id,
    lr.start_date,
    lr.end_date,
    lr.reason
  from public.leave_requests lr
  where lr.staff_id = v_staff_id
    and lr.status in ('PENDING', 'HR_APPROVED', 'APPROVED')
    and p_date between lr.start_date and lr.end_date
  order by lr.start_date;
end;
$$;

revoke all on function public.get_my_leaves_on_date(date) from public, anon;
grant execute on function public.get_my_leaves_on_date(date) to authenticated;
