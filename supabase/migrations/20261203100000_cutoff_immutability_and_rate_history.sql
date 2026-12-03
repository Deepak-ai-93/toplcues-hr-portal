-- 7 PM next-day EL-only cutoff, finalized payroll immutability, rate history,
-- leave correction RPC, and configurable company timezone / signature limits.

-- 1. Company settings extensions
alter table public.company_settings
  add column if not exists company_timezone text not null default 'Asia/Kolkata',
  add column if not exists next_day_leave_cutoff_time time not null default '19:00:00',
  add column if not exists next_day_el_only_enabled boolean not null default true,
  add column if not exists signature_max_bytes integer not null default 1048576;

-- 2. Leave requests cutoff audit metadata
alter table public.leave_requests
  add column if not exists submitted_at_utc timestamptz default now(),
  add column if not exists company_timezone text,
  add column if not exists cutoff_applied boolean not null default false,
  add column if not exists policy_outcome text;

-- 3. Payroll rate & configuration change history (append-only)
create table if not exists public.payroll_rate_history (
  id text primary key default gen_random_uuid()::text,
  setting_key text not null,
  previous_value text,
  new_value text,
  updated_by text not null,
  updated_at timestamptz not null default now(),
  effective_period_id text
);

create index if not exists payroll_rate_history_updated_at_idx
  on public.payroll_rate_history (updated_at desc);

alter table public.payroll_rate_history enable row level security;
revoke all on public.payroll_rate_history from anon;
grant select, insert on public.payroll_rate_history to authenticated;

drop policy if exists payroll_rate_history_select on public.payroll_rate_history;
create policy payroll_rate_history_select on public.payroll_rate_history
  for select to authenticated using (public.is_management());

drop policy if exists payroll_rate_history_insert on public.payroll_rate_history;
create policy payroll_rate_history_insert on public.payroll_rate_history
  for insert to authenticated with check (public.is_super_admin());

-- 4. Database-level immutability for Finalized / Closed payroll periods
create or replace function public.enforce_payroll_period_immutability()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_period_id text;
  v_status text;
begin
  if current_setting('app.allow_finalized_reopen', true) = 'on' then
    return coalesce(new, old);
  end if;

  v_period_id := coalesce(old.period_id, new.period_id);
  select p.status into v_status
  from public.payroll_periods p
  where p.id = v_period_id;

  if v_status in ('Finalized', 'Closed') then
    raise exception 'Payroll period % is % and cannot be modified. Reopen via authorized Super Admin action.', v_period_id, v_status;
  end if;

  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_payroll_records_immutability on public.payroll_records;
create trigger trg_payroll_records_immutability
  before update or delete on public.payroll_records
  for each row execute function public.enforce_payroll_period_immutability();

drop trigger if exists trg_salary_slips_immutability on public.salary_slips;
create trigger trg_salary_slips_immutability
  before update or delete on public.salary_slips
  for each row execute function public.enforce_payroll_period_immutability();

-- Authorized Super Admin reopen RPC (supersedes old slips and bumps version)
create or replace function public.reopen_payroll_period(
  p_period_id text,
  p_reason text
)
returns public.payroll_periods
language plpgsql
security definer
set search_path = public
as $$
declare
  v_period public.payroll_periods;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_actor text := coalesce(nullif(public.jwt_email(), ''), 'SUPER_ADMIN');
begin
  if not public.is_super_admin() then
    raise exception 'Only Super Admin can reopen a finalized payroll period.';
  end if;

  if v_reason = '' then
    raise exception 'A mandatory reason is required to reopen a finalized payroll period.';
  end if;

  select * into v_period from public.payroll_periods where id = p_period_id;
  if not found then
    raise exception 'Payroll period % not found.', p_period_id;
  end if;

  if v_period.status not in ('Finalized', 'Closed') then
    raise exception 'Payroll period % is in status % and does not require reopening.', p_period_id, v_period.status;
  end if;

  perform set_config('app.allow_finalized_reopen', 'on', true);

  update public.salary_slips
  set is_superseded = true
  where period_id = p_period_id and coalesce(is_superseded, false) = false;

  update public.payroll_records
  set
    slip_version = coalesce(slip_version, 1) + 1,
    slip_status = 'Superseded',
    updated_at = now()
  where period_id = p_period_id;

  update public.payroll_periods
  set
    status = 'Calculated',
    reopened_by = v_actor,
    reopened_at = now(),
    reopen_reason = v_reason
  where id = p_period_id
  returning * into v_period;

  insert into public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, entity_type, entity_id, timestamp, details
  ) values (
    gen_random_uuid()::text,
    coalesce(auth.uid()::text, v_actor),
    v_actor,
    'SUPER_ADMIN',
    'REOPEN_PAYROLL_PERIOD',
    'PAYROLL',
    p_period_id,
    now(),
    json_build_object('periodId', p_period_id, 'reason', v_reason)::text
  );

  return v_period;
end;
$$;

revoke all on function public.reopen_payroll_period(text, text) from public;
grant execute on function public.reopen_payroll_period(text, text) to authenticated;

-- 5. Update apply_leave RPC with server-side 7:00 PM next-day EL-only rule
create or replace function public.apply_leave(
  p_leave_type text,
  p_start_date date,
  p_end_date date,
  p_reason text,
  p_staff_id text default null
)
returns public.leave_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_type text := upper(btrim(coalesce(p_leave_type, '')));
  v_reason text := btrim(coalesce(p_reason, ''));
  v_is_mgmt boolean := public.is_management();
  v_caller_staff_id text := public.my_staff_id();
  v_target_staff_id text;
  v_staff public.staff;
  v_on_behalf boolean := false;
  v_month text;
  v_days numeric(5,2);
  v_cl_allow numeric(6,2) := 7;
  v_el_allow numeric(6,2) := 1;
  v_cl_used numeric(6,2) := 0;
  v_el_used numeric(6,2) := 0;
  v_overlap_count integer := 0;
  v_tz text := 'Asia/Kolkata';
  v_cutoff time := '19:00:00'::time;
  v_el_only_enabled boolean := true;
  v_local_now timestamp;
  v_is_next_day boolean := false;
  v_cutoff_hit boolean := false;
  v_policy_outcome text := 'STANDARD';
  v_row public.leave_requests;
begin
  if auth.uid() is null then
    raise exception 'Authentication required.';
  end if;
  if v_type not in ('CL', 'EL', 'LWP') then
    raise exception 'Invalid leave type. Choose CL, EL, or LWP.';
  end if;
  if p_start_date is null or p_end_date is null or p_end_date < p_start_date then
    raise exception 'Invalid leave date range.';
  end if;
  if to_char(p_start_date, 'YYYY-MM') <> to_char(p_end_date, 'YYYY-MM') then
    raise exception 'Leave requests must start and end within the same calendar month.';
  end if;
  if v_reason = '' then
    raise exception 'A leave reason is required.';
  end if;

  if p_staff_id is not null and length(btrim(p_staff_id)) > 0 then
    if not v_is_mgmt then
      raise exception 'Only HR or Super Admin can apply leave on behalf of another staff member.';
    end if;
    v_target_staff_id := p_staff_id;
    v_on_behalf := (v_caller_staff_id is null or v_caller_staff_id <> v_target_staff_id);
  else
    v_target_staff_id := v_caller_staff_id;
  end if;

  if v_target_staff_id is null then
    raise exception 'No active staff profile found for this account.';
  end if;

  select * into v_staff from public.staff where id = v_target_staff_id;
  if not found or v_staff.status <> 'Active' then
    raise exception 'Leave can only be applied for active staff members.';
  end if;

  -- Load timezone and 7 PM cutoff config from company_settings
  select
    coalesce(nullif(company_timezone, ''), 'Asia/Kolkata'),
    coalesce(next_day_leave_cutoff_time, '19:00:00'::time),
    coalesce(next_day_el_only_enabled, true)
  into v_tz, v_cutoff, v_el_only_enabled
  from public.company_settings
  where id = 'main'
  limit 1;

  v_local_now := now() at time zone v_tz;

  if not v_on_behalf and p_start_date < v_local_now::date then
    raise exception 'Employees cannot apply for past leave dates.';
  end if;

  v_is_next_day := (p_start_date = (v_local_now::date + 1));
  v_cutoff_hit := (v_el_only_enabled and v_is_next_day and v_local_now::time >= v_cutoff);

  if v_cutoff_hit and not v_on_behalf and v_type <> 'EL' then
    raise exception 'Since you are applying for next-day leave after the % cutoff (%), only Emergency Leave (EL) is available.', to_char(v_cutoff, 'HH24:MI'), v_tz;
  end if;

  if v_cutoff_hit then
    v_policy_outcome := 'EL_ONLY_AFTER_CUTOFF';
  end if;

  v_month := to_char(p_start_date, 'YYYY-MM');
  v_days := (p_end_date - p_start_date + 1)::numeric(5,2);

  perform pg_advisory_xact_lock(hashtext(v_target_staff_id || ':' || v_month));

  select count(*) into v_overlap_count
  from public.leave_requests
  where staff_id = v_target_staff_id
    and status in ('PENDING', 'APPROVED')
    and daterange(start_date, end_date, '[]') && daterange(p_start_date, p_end_date, '[]');

  if v_overlap_count > 0 then
    raise exception 'Leave dates overlap with an existing pending or approved leave request.';
  end if;

  select coalesce(cl_allowed_per_month, 7), coalesce(el_allowed_within_cl, 1)
  into v_cl_allow, v_el_allow
  from public.payroll_rule_versions
  where status = 'Active'
  order by updated_at desc
  limit 1;

  select
    coalesce(sum(case when leave_type = 'CL' then days else 0 end), 0),
    coalesce(sum(case when leave_type = 'EL' then days else 0 end), 0)
  into v_cl_used, v_el_used
  from public.leave_requests
  where staff_id = v_target_staff_id
    and leave_month = v_month
    and status in ('PENDING', 'APPROVED');

  if v_type = 'EL' and (v_el_used + v_days) > v_el_allow then
    raise exception 'EL limit exceeded: % of % day(s) already used/pending in %.', v_el_used, v_el_allow, v_month;
  end if;

  if v_type in ('CL', 'EL') then
    if (v_cl_used + case when v_type = 'CL' then v_days else 0 end)
       + least(v_el_used + case when v_type = 'EL' then v_days else 0 end, v_el_allow) > v_cl_allow then
      raise exception 'Monthly CL/EL allowance (%) exceeded for %.', v_cl_allow, v_month;
    end if;
  end if;

  insert into public.leave_requests (
    staff_id, leave_type, start_date, end_date, days, leave_month, reason,
    status, applied_by_uid, applied_by_email, applied_on_behalf,
    submitted_at_utc, company_timezone, cutoff_applied, policy_outcome
  ) values (
    v_target_staff_id, v_type, p_start_date, p_end_date, v_days, v_month, v_reason,
    'PENDING', auth.uid(), public.jwt_email(), v_on_behalf,
    now(), v_tz, v_cutoff_hit, v_policy_outcome
  )
  returning * into v_row;

  insert into public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, entity_type, entity_id, timestamp, details
  ) values (
    gen_random_uuid()::text,
    auth.uid()::text,
    public.jwt_email(),
    coalesce(public.my_role(), 'STAFF'),
    'APPLY_LEAVE',
    'LEAVE',
    v_row.id,
    now(),
    json_build_object(
      'staffId', v_target_staff_id,
      'leaveType', v_type,
      'startDate', p_start_date,
      'endDate', p_end_date,
      'days', v_days,
      'onBehalf', v_on_behalf,
      'cutoffApplied', v_cutoff_hit,
      'policyOutcome', v_policy_outcome
    )::text
  );

  return v_row;
end;
$$;

-- 6. HR / Super Admin leave record edit RPC with audit diff
create or replace function public.update_leave_record(
  p_request_id text,
  p_leave_type text,
  p_start_date date,
  p_end_date date,
  p_reason text,
  p_status text default null
)
returns public.leave_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old public.leave_requests;
  v_new public.leave_requests;
  v_type text := upper(btrim(coalesce(p_leave_type, '')));
  v_reason text := btrim(coalesce(p_reason, ''));
  v_status text;
  v_month text;
  v_days numeric(5,2);
begin
  if not public.is_management() then
    raise exception 'Only HR or Super Admin can edit leave records.';
  end if;

  select * into v_old from public.leave_requests where id = p_request_id;
  if not found then
    raise exception 'Leave request % not found.', p_request_id;
  end if;

  if v_type not in ('CL', 'EL', 'LWP') then
    raise exception 'Invalid leave type.';
  end if;
  if p_start_date is null or p_end_date is null or p_end_date < p_start_date then
    raise exception 'Invalid leave date range.';
  end if;
  if to_char(p_start_date, 'YYYY-MM') <> to_char(p_end_date, 'YYYY-MM') then
    raise exception 'Leave requests must start and end within the same calendar month.';
  end if;
  if v_reason = '' then
    raise exception 'A reason is required.';
  end if;

  v_status := coalesce(nullif(upper(btrim(coalesce(p_status, ''))), ''), v_old.status);
  if v_status not in ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED') then
    raise exception 'Invalid leave status.';
  end if;

  v_month := to_char(p_start_date, 'YYYY-MM');
  v_days := (p_end_date - p_start_date + 1)::numeric(5,2);

  update public.leave_requests
  set
    leave_type = v_type,
    start_date = p_start_date,
    end_date = p_end_date,
    days = v_days,
    leave_month = v_month,
    reason = v_reason,
    status = v_status,
    updated_at = now()
  where id = p_request_id
  returning * into v_new;

  insert into public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, entity_type, entity_id, timestamp, details
  ) values (
    gen_random_uuid()::text,
    coalesce(auth.uid()::text, public.jwt_email()),
    public.jwt_email(),
    coalesce(public.my_role(), 'HR'),
    'UPDATE_LEAVE_RECORD',
    'LEAVE',
    p_request_id,
    now(),
    json_build_object(
      'staffId', v_new.staff_id,
      'previous', json_build_object(
        'leaveType', v_old.leave_type,
        'startDate', v_old.start_date,
        'endDate', v_old.end_date,
        'days', v_old.days,
        'status', v_old.status,
        'reason', v_old.reason
      ),
      'next', json_build_object(
        'leaveType', v_new.leave_type,
        'startDate', v_new.start_date,
        'endDate', v_new.end_date,
        'days', v_new.days,
        'status', v_new.status,
        'reason', v_new.reason
      )
    )::text
  );

  return v_new;
end;
$$;

revoke all on function public.update_leave_record(text, text, date, date, text, text) from public;
grant execute on function public.update_leave_record(text, text, date, date, text, text) to authenticated;

notify pgrst, 'reload schema';
