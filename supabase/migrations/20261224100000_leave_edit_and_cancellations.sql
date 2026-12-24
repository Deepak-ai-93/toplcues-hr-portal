-- =============================================================================
-- 2026-12-24: Leave edit (HR + CEO two-way), Staff leave cancellation with
-- date-range selection and two-step (HR -> CEO) approval, audit trail, points
-- and hourly early-leave payroll sync, notifications.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Extend notifications type check so leave edit / cancellation notifications
--    (and the existing handover types) can be stored.
-- -----------------------------------------------------------------------------
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check check (type in (
  'LEAVE_APPLIED', 'LEAVE_HR_APPROVED', 'LEAVE_CEO_APPROVED', 'LEAVE_APPROVED', 'LEAVE_REJECTED', 'LEAVE_CANCELLED',
  'LEAVE_EDITED',
  'LEAVE_CANCELLATION_REQUESTED', 'LEAVE_CANCELLATION_HR_APPROVED', 'LEAVE_CANCELLATION_APPROVED',
  'LEAVE_CANCELLATION_REJECTED', 'LEAVE_CANCELLATION_WITHDRAWN',
  'LEAVE_HANDOVER_ASSIGNED', 'LEAVE_HANDOVER_REQUESTED', 'LEAVE_HANDOVER_ACCEPTED', 'LEAVE_HANDOVER_DECLINED',
  'LEAVE_HANDOVER_ACKNOWLEDGED', 'LEAVE_HANDOVER_COMPLETED', 'LEAVE_HANDOVER_REMINDER',
  'LEAVE_HANDOVER_FOLLOWUP', 'LEAVE_HANDOVER_CANCELLED', 'LEAVE_HANDOVER_CONFIRMED',
  'RESIGNATION_SUBMITTED', 'RESIGNATION_HR_APPROVED', 'RESIGNATION_CEO_APPROVED', 'RESIGNATION_REJECTED',
  'BANK_CHANGE_SUBMITTED', 'BANK_CHANGE_APPROVED', 'BANK_CHANGE_REJECTED',
  'RULES_UPDATED', 'TERMS_PUBLISHED',
  'SALARY_SLIP_SENT', 'SALARY_REVISED', 'OFFER_LETTER_UPLOADED', 'POINT_ADJUSTED',
  'SALARY_REVISION_CREATED', 'SALARY_REVISION_APPROVED', 'SALARY_REVISION_REJECTED',
  'EXPENSE_SUBMITTED', 'EXPENSE_HR_APPROVED', 'EXPENSE_CEO_APPROVED', 'EXPENSE_APPROVED', 'EXPENSE_REJECTED'
));

-- -----------------------------------------------------------------------------
-- 2. Leave cancellation requests table
-- -----------------------------------------------------------------------------
create table if not exists public.leave_cancellations (
  id text primary key default gen_random_uuid()::text,
  leave_request_id text not null references public.leave_requests (id) on delete cascade,
  staff_id text not null references public.staff (id) on delete cascade,
  leave_type text not null check (leave_type in ('CL', 'EL', 'LWP')),
  leave_duration text not null default 'FULL_DAY'
    check (leave_duration in ('FULL_DAY', 'FIRST_HALF', 'SECOND_HALF', 'HOURLY')),
  leave_hours numeric(5, 2),
  cancel_start_date date not null,
  cancel_end_date date not null,
  cancel_days numeric(5, 2) not null default 0,
  cancel_hours numeric(5, 2),
  reason text not null default '',
  status text not null default 'PENDING'
    check (status in ('PENDING', 'HR_APPROVED', 'APPROVED', 'REJECTED', 'WITHDRAWN')),
  requested_by_uid uuid,
  requested_by_email text not null default '',
  hr_reviewed_by text,
  hr_reviewed_at timestamptz,
  hr_review_note text,
  ceo_reviewed_by text,
  ceo_reviewed_at timestamptz,
  ceo_review_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint leave_cancellations_range_order check (cancel_end_date >= cancel_start_date)
);

create index if not exists leave_cancellations_staff_status_idx
  on public.leave_cancellations (staff_id, status);
create index if not exists leave_cancellations_leave_idx
  on public.leave_cancellations (leave_request_id, status);

alter table public.leave_cancellations enable row level security;

drop policy if exists leave_cancellations_select on public.leave_cancellations;
create policy leave_cancellations_select on public.leave_cancellations
  for select
  to authenticated
  using (
    staff_id = public.my_staff_id()
    or requested_by_uid = auth.uid()
    or public.is_management()
  );

-- All writes go through security-definer RPCs only.
revoke all on table public.leave_cancellations from anon, authenticated;
grant select on table public.leave_cancellations to authenticated;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'leave_cancellations'
  ) then
    alter publication supabase_realtime add table public.leave_cancellations;
  end if;
end
$$;

-- -----------------------------------------------------------------------------
-- 3. Staff: apply for leave cancellation (full or partial date range)
-- -----------------------------------------------------------------------------
create or replace function public.apply_leave_cancellation(
  p_leave_request_id text,
  p_cancel_start_date date,
  p_cancel_end_date date,
  p_reason text
)
returns public.leave_cancellations
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_email text := coalesce(nullif(public.jwt_email(), ''), 'SYSTEM');
  v_staff_id text := public.my_staff_id();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_leave public.leave_requests;
  v_row public.leave_cancellations;
  v_tz text := 'Asia/Kolkata';
  v_today date;
  v_days numeric(5, 2) := 0;
  v_hours numeric(5, 2) := null;
  v_duration text;
  v_overlap integer := 0;
  v_mgmt record;
  v_staff_profile record;
  v_staff public.staff;
begin
  if auth.uid() is null then
    raise exception 'Authentication required.';
  end if;
  if v_staff_id is null then
    raise exception 'No active staff profile found for this account.';
  end if;
  if v_reason = '' then
    raise exception 'A cancellation reason is required.';
  end if;
  if p_cancel_start_date is null or p_cancel_end_date is null or p_cancel_end_date < p_cancel_start_date then
    raise exception 'Invalid cancellation date range.';
  end if;

  select * into v_leave
  from public.leave_requests
  where id = p_leave_request_id
  for update;

  if not found then
    raise exception 'Leave request not found.';
  end if;
  if v_leave.staff_id <> v_staff_id then
    raise exception 'You can only request cancellation for your own leave.';
  end if;
  if v_leave.status <> 'APPROVED' then
    raise exception 'Only approved leave can be cancelled. Pending requests can be withdrawn directly.';
  end if;

  select coalesce(nullif(company_timezone, ''), 'Asia/Kolkata')
  into v_tz
  from public.company_settings
  where id = 'main'
  limit 1;
  v_tz := coalesce(v_tz, 'Asia/Kolkata');
  v_today := (now() at time zone v_tz)::date;

  if p_cancel_start_date < v_today then
    raise exception 'Cancellation cannot be requested for past leave dates. Please contact HR.';
  end if;
  if p_cancel_start_date < v_leave.start_date or p_cancel_end_date > v_leave.end_date then
    raise exception 'Cancellation dates must be within the original leave dates (% to %).', v_leave.start_date, v_leave.end_date;
  end if;
  if to_char(p_cancel_start_date, 'YYYY-MM') <> to_char(p_cancel_end_date, 'YYYY-MM') then
    raise exception 'Cancellation must start and end within the same calendar month.';
  end if;

  v_duration := coalesce(v_leave.leave_duration, 'FULL_DAY');
  if v_duration in ('FIRST_HALF', 'SECOND_HALF', 'HOURLY') then
    if p_cancel_start_date <> v_leave.start_date or p_cancel_end_date <> v_leave.end_date then
      raise exception 'Half-day and hourly leave can only be cancelled for the full booked date.';
    end if;
  end if;

  select count(*) into v_overlap
  from public.leave_cancellations lc
  where lc.leave_request_id = v_leave.id
    and lc.status in ('PENDING', 'HR_APPROVED', 'APPROVED')
    and daterange(lc.cancel_start_date, lc.cancel_end_date, '[]')
        && daterange(p_cancel_start_date, p_cancel_end_date, '[]');

  if v_overlap > 0 then
    raise exception 'A cancellation request for these dates already exists.';
  end if;

  if v_duration = 'HOURLY' then
    v_days := 0;
    v_hours := coalesce(v_leave.leave_hours, 0);
  elsif v_duration in ('FIRST_HALF', 'SECOND_HALF') then
    v_days := coalesce(v_leave.days, 0.5);
  else
    v_days := (p_cancel_end_date - p_cancel_start_date + 1)::numeric(5, 2);
  end if;

  insert into public.leave_cancellations (
    leave_request_id, staff_id, leave_type, leave_duration, leave_hours,
    cancel_start_date, cancel_end_date, cancel_days, cancel_hours, reason,
    status, requested_by_uid, requested_by_email
  ) values (
    v_leave.id, v_leave.staff_id, v_leave.leave_type, v_duration, v_leave.leave_hours,
    p_cancel_start_date, p_cancel_end_date, v_days, v_hours, v_reason,
    'PENDING', auth.uid(), v_actor_email
  )
  returning * into v_row;

  select * into v_staff from public.staff where id = v_leave.staff_id;

  for v_mgmt in
    select p.id, p.email
    from public.profiles p
    join public.user_roles ur on lower(ur.email) = lower(p.email)
    where ur.role in ('HR', 'SUPER_ADMIN')
      and p.is_active
      and p.id is distinct from auth.uid()
  loop
    perform public.create_notification(
      v_mgmt.id,
      v_mgmt.email,
      auth.uid(),
      v_actor_email,
      coalesce(public.my_role(), 'STAFF'),
      'LEAVE_CANCELLATION_REQUESTED',
      'LEAVE',
      v_leave.id,
      'Leave Cancellation Requested',
      v_staff.full_name || ' (' || v_staff.employee_code || ') requested cancellation of ' || v_leave.leave_type ||
      ' leave from ' || p_cancel_start_date || ' to ' || p_cancel_end_date ||
      ' (original leave ' || v_leave.start_date || ' to ' || v_leave.end_date ||
      case when v_duration = 'HOURLY' then ', ' || coalesce(v_hours, 0)::text || ' hr(s)' else ', ' || v_days::text || ' day(s)' end ||
      '). Reason: ' || v_reason
    );
  end loop;

  for v_staff_profile in
    select p.id, p.email
    from public.profiles p
    where p.is_active
      and (
        lower(p.email) = lower(v_staff.google_email)
        or (
          lower(v_staff.google_email) = 'dbagada910@gmail.com'
          and lower(p.email) = lower(coalesce(v_staff.personal_email, ''))
        )
      )
  loop
    perform public.create_notification(
      v_staff_profile.id,
      v_staff_profile.email,
      auth.uid(),
      v_actor_email,
      coalesce(public.my_role(), 'STAFF'),
      'LEAVE_CANCELLATION_REQUESTED',
      'LEAVE',
      v_leave.id,
      'Leave Cancellation Submitted',
      'Your cancellation request for ' || v_leave.leave_type || ' leave (' ||
      p_cancel_start_date || ' to ' || p_cancel_end_date ||
      ') has been submitted and sent to HR for approval.'
    );
  end loop;

  insert into public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, entity_type, entity_id, timestamp, details
  ) values (
    gen_random_uuid()::text,
    auth.uid()::text,
    v_actor_email,
    coalesce(public.my_role(), 'STAFF'),
    'REQUEST_LEAVE_CANCELLATION',
    'LEAVE',
    v_leave.id,
    now(),
    jsonb_build_object(
      'cancellationId', v_row.id,
      'staffId', v_leave.staff_id,
      'leaveType', v_leave.leave_type,
      'leaveDuration', v_duration,
      'cancelStartDate', p_cancel_start_date,
      'cancelEndDate', p_cancel_end_date,
      'cancelDays', v_days,
      'cancelHours', v_hours,
      'reason', v_reason
    )::text
  );

  return v_row;
end;
$$;

revoke all on function public.apply_leave_cancellation(text, date, date, text) from public, anon;
grant execute on function public.apply_leave_cancellation(text, date, date, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 4. HR / CEO: review leave cancellation (two-step: HR -> CEO final approval)
--    On final approval: trim or split the original approved leave, restore
--    CL/EL/LWP balance (trimmed days), refund EL/LWP points (trigger), reverse
--    hourly early_leave_hours from open payroll records, cancel handovers.
-- -----------------------------------------------------------------------------
create or replace function public.review_leave_cancellation(
  p_cancellation_id text,
  p_decision text,
  p_note text default null
)
returns public.leave_cancellations
language plpgsql
security definer
set search_path = public
as $$
declare
  v_decision text := upper(btrim(coalesce(p_decision, '')));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_actor_email text := coalesce(nullif(public.jwt_email(), ''), 'SYSTEM');
  v_row public.leave_cancellations;
  v_leave public.leave_requests;
  v_staff public.staff;
  v_stage text;
  v_new_end date;
  v_new_start date;
  v_left_days numeric(5, 2);
  v_right_days numeric(5, 2);
  v_period_status text;
  v_early_rate numeric(10, 2) := 50;
  v_pr public.payroll_records;
  v_new_early numeric(6, 2);
  v_new_ded numeric(12, 2);
  v_new_tot numeric(12, 2);
  v_new_net numeric(12, 2);
  v_staff_profile record;
  v_mgmt_profile record;
begin
  if not public.is_management() then
    raise exception 'Only HR or Super Admin can review leave cancellation requests.';
  end if;
  if v_decision not in ('APPROVE', 'REJECT') then
    raise exception 'Invalid review decision.';
  end if;

  select * into v_row
  from public.leave_cancellations
  where id = p_cancellation_id
  for update;

  if not found then
    raise exception 'Leave cancellation request not found.';
  end if;
  if v_row.status not in ('PENDING', 'HR_APPROVED') then
    raise exception 'This cancellation request is already %.', v_row.status;
  end if;

  select * into v_leave
  from public.leave_requests
  where id = v_row.leave_request_id
  for update;

  if not found then
    raise exception 'Original leave request not found.';
  end if;
  if v_leave.staff_id = public.my_staff_id() then
    raise exception 'You cannot review your own leave cancellation request.';
  end if;

  if v_row.status = 'PENDING' then
    if not public.is_hr() then
      raise exception 'The first approval step must be performed by HR.';
    end if;
    v_stage := 'HR';
  else
    if not public.is_super_admin() then
      raise exception 'Final approval must be performed by the CEO.';
    end if;
    v_stage := 'CEO';
  end if;

  select * into v_staff from public.staff where id = v_row.staff_id;

  -- REJECT branch
  if v_decision = 'REJECT' then
    if v_note is null then
      raise exception 'A rejection note is required.';
    end if;

    if v_stage = 'HR' then
      update public.leave_cancellations
      set status = 'REJECTED',
          hr_reviewed_by = v_actor_email,
          hr_reviewed_at = now(),
          hr_review_note = v_note,
          updated_at = now()
      where id = v_row.id
      returning * into v_row;
    else
      update public.leave_cancellations
      set status = 'REJECTED',
          ceo_reviewed_by = v_actor_email,
          ceo_reviewed_at = now(),
          ceo_review_note = v_note,
          updated_at = now()
      where id = v_row.id
      returning * into v_row;
    end if;

    for v_staff_profile in
      select p.id, p.email
      from public.profiles p
      where p.is_active
        and (
          lower(p.email) = lower(v_staff.google_email)
          or (
            lower(v_staff.google_email) = 'dbagada910@gmail.com'
            and lower(p.email) = lower(coalesce(v_staff.personal_email, ''))
          )
        )
    loop
      perform public.create_notification(
        v_staff_profile.id,
        v_staff_profile.email,
        auth.uid(),
        v_actor_email,
        coalesce(public.my_role(), v_stage),
        'LEAVE_CANCELLATION_REJECTED',
        'LEAVE',
        v_leave.id,
        'Leave Cancellation Rejected',
        'Your cancellation request for ' || v_leave.leave_type || ' leave (' ||
        v_row.cancel_start_date || ' to ' || v_row.cancel_end_date ||
        ') was rejected at ' || v_stage || ' stage. Reason: ' || v_note
      );
    end loop;

    for v_mgmt_profile in
      select p.id, p.email
      from public.profiles p
      join public.user_roles ur on lower(ur.email) = lower(p.email)
      where ur.role in ('HR', 'SUPER_ADMIN') and p.is_active
    loop
      perform public.create_notification(
        v_mgmt_profile.id,
        v_mgmt_profile.email,
        auth.uid(),
        v_actor_email,
        coalesce(public.my_role(), v_stage),
        'LEAVE_CANCELLATION_REJECTED',
        'LEAVE',
        v_leave.id,
        'Leave Cancellation Rejected by ' || v_stage,
        v_staff.full_name || ' (' || v_staff.employee_code || ') cancellation for ' ||
        v_leave.leave_type || ' leave (' || v_row.cancel_start_date || ' to ' || v_row.cancel_end_date ||
        ') was rejected by ' || v_stage || '. Reason: ' || v_note
      );
    end loop;

    insert into public.audit_logs (
      id, actor_uid, actor_email, actor_role, action, entity_type, entity_id, timestamp, details
    ) values (
      gen_random_uuid()::text, coalesce(auth.uid()::text, 'SYSTEM'), v_actor_email,
      coalesce(public.my_role(), v_stage), 'REJECT_LEAVE_CANCELLATION', 'LEAVE', v_leave.id, now(),
      jsonb_build_object('cancellationId', v_row.id, 'staffId', v_leave.staff_id, 'stage', v_stage,
        'cancelStartDate', v_row.cancel_start_date, 'cancelEndDate', v_row.cancel_end_date, 'note', v_note)::text
    );

    return v_row;
  end if;

  -- HR approval step (forward to CEO)
  if v_stage = 'HR' then
    update public.leave_cancellations
    set status = 'HR_APPROVED',
        hr_reviewed_by = v_actor_email,
        hr_reviewed_at = now(),
        hr_review_note = v_note,
        updated_at = now()
    where id = v_row.id
    returning * into v_row;

    for v_staff_profile in
      select p.id, p.email
      from public.profiles p
      where p.is_active
        and (
          lower(p.email) = lower(v_staff.google_email)
          or (
            lower(v_staff.google_email) = 'dbagada910@gmail.com'
            and lower(p.email) = lower(coalesce(v_staff.personal_email, ''))
          )
        )
    loop
      perform public.create_notification(
        v_staff_profile.id,
        v_staff_profile.email,
        auth.uid(),
        v_actor_email,
        'HR',
        'LEAVE_CANCELLATION_HR_APPROVED',
        'LEAVE',
        v_leave.id,
        'Leave Cancellation Approved by HR',
        'Your cancellation request for ' || v_leave.leave_type || ' leave (' ||
        v_row.cancel_start_date || ' to ' || v_row.cancel_end_date ||
        ') has been approved by HR and forwarded to CEO for final approval.'
      );
    end loop;

    for v_mgmt_profile in
      select p.id, p.email
      from public.profiles p
      join public.user_roles ur on lower(ur.email) = lower(p.email)
      where ur.role = 'SUPER_ADMIN' and p.is_active
    loop
      perform public.create_notification(
        v_mgmt_profile.id,
        v_mgmt_profile.email,
        auth.uid(),
        v_actor_email,
        'HR',
        'LEAVE_CANCELLATION_HR_APPROVED',
        'LEAVE',
        v_leave.id,
        'Leave Cancellation Awaiting Final Approval',
        v_staff.full_name || ' (' || v_staff.employee_code || ') cancellation for ' ||
        v_leave.leave_type || ' leave (' || v_row.cancel_start_date || ' to ' || v_row.cancel_end_date ||
        ') approved by HR. Awaiting your final approval.'
      );
    end loop;

    insert into public.audit_logs (
      id, actor_uid, actor_email, actor_role, action, entity_type, entity_id, timestamp, details
    ) values (
      gen_random_uuid()::text, auth.uid()::text, v_actor_email, 'HR',
      'HR_APPROVE_LEAVE_CANCELLATION', 'LEAVE', v_leave.id, now(),
      jsonb_build_object('cancellationId', v_row.id, 'staffId', v_leave.staff_id,
        'cancelStartDate', v_row.cancel_start_date, 'cancelEndDate', v_row.cancel_end_date,
        'cancelDays', v_row.cancel_days, 'cancelHours', v_row.cancel_hours)::text
    );

    return v_row;
  end if;

  -- CEO final approval: apply the cancellation
  if v_leave.status <> 'APPROVED' then
    raise exception 'Original leave can no longer be cancelled (status: %).', v_leave.status;
  end if;

  perform pg_advisory_xact_lock(hashtext(v_leave.staff_id || ':' || v_leave.leave_month)::bigint);

  if v_row.cancel_start_date = v_leave.start_date and v_row.cancel_end_date = v_leave.end_date then
    -- Whole leave cancelled
    update public.leave_requests
    set status = 'CANCELLED',
        cancelled_at = now(),
        updated_at = now()
    where id = v_leave.id;
  elsif v_leave.leave_duration in ('FIRST_HALF', 'SECOND_HALF', 'HOURLY') then
    raise exception 'Partial cancellation is not supported for half-day or hourly leave.';
  elsif v_row.cancel_start_date = v_leave.start_date then
    -- Prefix removed: keep tail
    v_new_start := v_row.cancel_end_date + 1;
    v_left_days := (v_leave.end_date - v_new_start + 1)::numeric(5, 2);
    update public.leave_requests
    set start_date = v_new_start,
        days = v_left_days,
        updated_at = now()
    where id = v_leave.id;
  elsif v_row.cancel_end_date = v_leave.end_date then
    -- Suffix removed: keep head
    v_new_end := v_row.cancel_start_date - 1;
    v_left_days := (v_new_end - v_leave.start_date + 1)::numeric(5, 2);
    update public.leave_requests
    set end_date = v_new_end,
        days = v_left_days,
        updated_at = now()
    where id = v_leave.id;
  else
    -- Middle range removed: split into two approved leave rows
    v_new_end := v_row.cancel_start_date - 1;
    v_left_days := (v_new_end - v_leave.start_date + 1)::numeric(5, 2);
    v_new_start := v_row.cancel_end_date + 1;
    v_right_days := (v_leave.end_date - v_new_start + 1)::numeric(5, 2);

    update public.leave_requests
    set end_date = v_new_end,
        days = v_left_days,
        updated_at = now()
    where id = v_leave.id;

    insert into public.leave_requests (
      staff_id, leave_type, leave_duration, leave_hours, start_date, end_date, days, leave_month, reason,
      status, applied_by_uid, applied_by_email, applied_on_behalf,
      submitted_at_utc, company_timezone, cutoff_applied, policy_outcome,
      reviewed_by, reviewed_at, review_note,
      hr_reviewed_by, hr_reviewed_at, hr_review_note,
      ceo_reviewed_by, ceo_reviewed_at, ceo_review_note
    ) values (
      v_leave.staff_id, v_leave.leave_type, coalesce(v_leave.leave_duration, 'FULL_DAY'), v_leave.leave_hours,
      v_new_start, v_leave.end_date, v_right_days, v_leave.leave_month, v_leave.reason,
      'APPROVED', v_leave.applied_by_uid, v_leave.applied_by_email, v_leave.applied_on_behalf,
      v_leave.submitted_at_utc, v_leave.company_timezone, v_leave.cutoff_applied, v_leave.policy_outcome,
      v_leave.reviewed_by, v_leave.reviewed_at, v_leave.review_note,
      v_leave.hr_reviewed_by, v_leave.hr_reviewed_at, v_leave.hr_review_note,
      v_leave.ceo_reviewed_by, v_leave.ceo_reviewed_at, v_leave.ceo_review_note
    );
  end if;

  -- Reverse hourly early-leave hours from open payroll records
  if coalesce(v_leave.leave_duration, 'FULL_DAY') = 'HOURLY' and coalesce(v_row.cancel_hours, 0) > 0 then
    select status into v_period_status
    from public.payroll_periods
    where id = v_leave.leave_month;

    if v_period_status is not null and v_period_status not in ('Finalized', 'Closed') then
      select coalesce(early_leave_rate_per_hour, 50)
      into v_early_rate
      from public.payroll_rule_versions
      where status = 'Active'
      order by updated_at desc
      limit 1;
      v_early_rate := coalesce(v_early_rate, 50);

      select * into v_pr
      from public.payroll_records
      where period_id = v_leave.leave_month
        and staff_id = v_leave.staff_id
      for update;

      if found then
        v_new_early := greatest(0, coalesce(v_pr.early_leave_hours, 0) - v_row.cancel_hours);
        v_new_ded := round(v_new_early * v_early_rate, 2);
        v_new_tot := round(
          coalesce(v_pr.lwp_deduction, 0) +
          coalesce(v_pr.excess_cl_deduction, 0) +
          coalesce(v_pr.extra_el_deduction, 0) +
          coalesce(v_pr.late_deduction, 0) +
          coalesce(v_pr.extra_break_deduction, 0) +
          v_new_ded,
          2
        );
        v_new_net := greatest(0, round(coalesce(v_pr.gross_earnings, 0) - v_new_tot, 2));

        update public.payroll_records
        set early_leave_hours = v_new_early,
            early_leave_deduction = v_new_ded,
            total_deductions = v_new_tot,
            net_salary = v_new_net,
            updated_at = now()
        where period_id = v_leave.leave_month
          and staff_id = v_leave.staff_id;
      end if;
    end if;
  end if;

  update public.leave_cancellations
  set status = 'APPROVED',
      ceo_reviewed_by = v_actor_email,
      ceo_reviewed_at = now(),
      ceo_review_note = v_note,
      updated_at = now()
  where id = v_row.id
  returning * into v_row;

  for v_staff_profile in
    select p.id, p.email
    from public.profiles p
    where p.is_active
      and (
        lower(p.email) = lower(v_staff.google_email)
        or (
          lower(v_staff.google_email) = 'dbagada910@gmail.com'
          and lower(p.email) = lower(coalesce(v_staff.personal_email, ''))
        )
      )
  loop
    perform public.create_notification(
      v_staff_profile.id,
      v_staff_profile.email,
      auth.uid(),
      v_actor_email,
      'SUPER_ADMIN',
      'LEAVE_CANCELLATION_APPROVED',
      'LEAVE',
      v_leave.id,
      'Leave Cancellation Final Approved',
      'Your cancellation request for ' || v_leave.leave_type || ' leave (' ||
      v_row.cancel_start_date || ' to ' || v_row.cancel_end_date ||
      ') has received final approval from CEO. Your leave balance and calendar have been updated.'
    );
  end loop;

  for v_mgmt_profile in
    select p.id, p.email
    from public.profiles p
    join public.user_roles ur on lower(ur.email) = lower(p.email)
    where ur.role in ('HR', 'SUPER_ADMIN') and p.is_active
  loop
    perform public.create_notification(
      v_mgmt_profile.id,
      v_mgmt_profile.email,
      auth.uid(),
      v_actor_email,
      'SUPER_ADMIN',
      'LEAVE_CANCELLATION_APPROVED',
      'LEAVE',
      v_leave.id,
      'Leave Cancellation Final Approved by CEO',
      v_staff.full_name || ' (' || v_staff.employee_code || ') ' || v_leave.leave_type ||
      ' leave cancellation (' || v_row.cancel_start_date || ' to ' || v_row.cancel_end_date ||
      ') has been final approved by CEO.'
    );
  end loop;

  insert into public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, entity_type, entity_id, timestamp, details
  ) values (
    gen_random_uuid()::text, auth.uid()::text, v_actor_email, 'SUPER_ADMIN',
    'APPROVE_LEAVE_CANCELLATION', 'LEAVE', v_leave.id, now(),
    jsonb_build_object(
      'cancellationId', v_row.id,
      'staffId', v_leave.staff_id,
      'leaveType', v_leave.leave_type,
      'originalStartDate', v_leave.start_date,
      'originalEndDate', v_leave.end_date,
      'cancelStartDate', v_row.cancel_start_date,
      'cancelEndDate', v_row.cancel_end_date,
      'cancelDays', v_row.cancel_days,
      'cancelHours', v_row.cancel_hours
    )::text
  );

  return v_row;
end;
$$;

revoke all on function public.review_leave_cancellation(text, text, text) from public, anon;
grant execute on function public.review_leave_cancellation(text, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 5. Staff: withdraw a pending cancellation request
-- -----------------------------------------------------------------------------
create or replace function public.withdraw_leave_cancellation(
  p_cancellation_id text
)
returns public.leave_cancellations
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff_id text := public.my_staff_id();
  v_actor_email text := coalesce(nullif(public.jwt_email(), ''), 'SYSTEM');
  v_row public.leave_cancellations;
  v_mgmt record;
begin
  if auth.uid() is null then
    raise exception 'Authentication required.';
  end if;

  select * into v_row
  from public.leave_cancellations
  where id = p_cancellation_id
  for update;

  if not found then
    raise exception 'Leave cancellation request not found.';
  end if;
  if v_staff_id is null or v_row.staff_id <> v_staff_id then
    raise exception 'You can only withdraw your own cancellation request.';
  end if;
  if v_row.status not in ('PENDING', 'HR_APPROVED') then
    raise exception 'This cancellation request cannot be withdrawn (status: %).', v_row.status;
  end if;

  update public.leave_cancellations
  set status = 'WITHDRAWN',
      updated_at = now()
  where id = v_row.id
  returning * into v_row;

  for v_mgmt in
    select p.id, p.email
    from public.profiles p
    join public.user_roles ur on lower(ur.email) = lower(p.email)
    where ur.role in ('HR', 'SUPER_ADMIN')
      and p.is_active
      and p.id is distinct from auth.uid()
  loop
    perform public.create_notification(
      v_mgmt.id,
      v_mgmt.email,
      auth.uid(),
      v_actor_email,
      coalesce(public.my_role(), 'STAFF'),
      'LEAVE_CANCELLATION_WITHDRAWN',
      'LEAVE',
      v_row.leave_request_id,
      'Leave Cancellation Withdrawn',
      v_actor_email || ' withdrew the leave cancellation request (' ||
      v_row.cancel_start_date || ' to ' || v_row.cancel_end_date || ').'
    );
  end loop;

  insert into public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, entity_type, entity_id, timestamp, details
  ) values (
    gen_random_uuid()::text, auth.uid()::text, v_actor_email, coalesce(public.my_role(), 'STAFF'),
    'WITHDRAW_LEAVE_CANCELLATION', 'LEAVE', v_row.leave_request_id, now(),
    jsonb_build_object('cancellationId', v_row.id, 'staffId', v_row.staff_id)::text
  );

  return v_row;
end;
$$;

revoke all on function public.withdraw_leave_cancellation(text) from public, anon;
grant execute on function public.withdraw_leave_cancellation(text) to authenticated;

-- -----------------------------------------------------------------------------
-- 6. Policy-aware HR / CEO leave edit (two-way)
--    HR: PENDING / HR_APPROVED only.  CEO (Super Admin): any stage.
--    Re-validates overlap, same-month, CL/EL monthly cap, hourly 0.5-4h & 4/mo.
--    Audit trail, points sync (trigger), hourly early-leave delta sync,
--    notifications to applicant + management.
-- -----------------------------------------------------------------------------
drop function if exists public.update_leave_record(text, text, date, date, text, text);

create or replace function public.update_leave_record(
  p_request_id text,
  p_leave_type text,
  p_start_date date,
  p_end_date date,
  p_reason text,
  p_status text default null,
  p_leave_duration text default null,
  p_leave_hours numeric default null,
  p_note text default null
)
returns public.leave_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_ceo boolean := public.is_super_admin();
  v_actor_email text := coalesce(nullif(public.jwt_email(), ''), 'SYSTEM');
  v_old public.leave_requests;
  v_new public.leave_requests;
  v_type text := upper(btrim(coalesce(p_leave_type, '')));
  v_duration text;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_status text;
  v_month text;
  v_days numeric(5, 2);
  v_hours numeric(5, 2) := null;
  v_cl_allow numeric := 1;
  v_el_allow numeric := 1;
  v_cl_used numeric := 0;
  v_el_used numeric := 0;
  v_hourly_used integer := 0;
  v_overlap integer := 0;
  v_staff public.staff;
  v_period_status text;
  v_early_rate numeric(10, 2) := 50;
  v_pr public.payroll_records;
  v_old_contrib numeric := 0;
  v_new_contrib numeric := 0;
  v_delta numeric := 0;
  v_early numeric(6, 2);
  v_ded numeric(12, 2);
  v_tot numeric(12, 2);
  v_net numeric(12, 2);
  v_profile record;
begin
  if not public.is_management() then
    raise exception 'Only HR or Super Admin can edit leave records.';
  end if;

  select * into v_old from public.leave_requests where id = p_request_id for update;
  if not found then
    raise exception 'Leave request not found.';
  end if;

  if v_old.staff_id = public.my_staff_id() then
    raise exception 'You cannot edit your own leave request.';
  end if;

  if not v_is_ceo and v_old.status not in ('PENDING', 'HR_APPROVED') then
    raise exception 'HR can only edit Pending or HR-Approved leave requests. Only the CEO can edit approved/rejected/cancelled leave.';
  end if;

  if v_type not in ('CL', 'EL', 'LWP') then
    raise exception 'Invalid leave type.';
  end if;

  v_duration := upper(btrim(coalesce(nullif(p_leave_duration, ''), v_old.leave_duration, 'FULL_DAY')));
  if v_duration not in ('FULL_DAY', 'FIRST_HALF', 'SECOND_HALF', 'HOURLY') then
    raise exception 'Invalid leave duration.';
  end if;

  if p_start_date is null or p_end_date is null or p_end_date < p_start_date then
    raise exception 'Invalid leave date range.';
  end if;
  if to_char(p_start_date, 'YYYY-MM') <> to_char(p_end_date, 'YYYY-MM') then
    raise exception 'Leave requests must start and end within the same calendar month.';
  end if;
  if v_duration <> 'FULL_DAY' and p_start_date <> p_end_date then
    raise exception 'Half-day or hourly leave must be for a single date.';
  end if;
  if v_reason = '' then
    raise exception 'A reason is required.';
  end if;

  v_status := upper(btrim(coalesce(nullif(p_status, ''), v_old.status)));
  if v_status not in ('PENDING', 'HR_APPROVED', 'APPROVED', 'REJECTED', 'CANCELLED') then
    raise exception 'Invalid leave status.';
  end if;
  if not v_is_ceo and v_status not in ('PENDING', 'HR_APPROVED') then
    raise exception 'Only the CEO can set this leave status. HR can only save as Pending or HR-Approved.';
  end if;

  v_month := to_char(p_start_date, 'YYYY-MM');

  if v_duration = 'HOURLY' then
    v_hours := round(coalesce(p_leave_hours, v_old.leave_hours, 0), 2);
    if v_hours < 0.5 or v_hours > 4.0 then
      raise exception 'Hourly leave must be between 0.5 and 4.0 hours.';
    end if;
    v_type := 'LWP';
    v_days := 0;
  elsif v_duration in ('FIRST_HALF', 'SECOND_HALF') then
    v_days := 0.5;
  else
    v_days := (p_end_date - p_start_date + 1)::numeric(5, 2);
  end if;

  -- Overlap check (exclude this request)
  select count(*) into v_overlap
  from public.leave_requests lr
  where lr.staff_id = v_old.staff_id
    and lr.id <> v_old.id
    and lr.status in ('PENDING', 'HR_APPROVED', 'APPROVED')
    and daterange(lr.start_date, lr.end_date, '[]') && daterange(p_start_date, p_end_date, '[]');

  if v_overlap > 0 then
    raise exception 'Leave dates overlap with an existing pending or approved leave request.';
  end if;

  -- Hourly monthly cap (max 4 per month) + CL/EL monthly allowance
  if v_status in ('PENDING', 'HR_APPROVED', 'APPROVED') then
    if v_duration = 'HOURLY' then
      select count(*) into v_hourly_used
      from public.leave_requests lr
      where lr.staff_id = v_old.staff_id
        and lr.leave_month = v_month
        and lr.leave_duration = 'HOURLY'
        and lr.status in ('PENDING', 'HR_APPROVED', 'APPROVED')
        and lr.id <> v_old.id;
      if v_hourly_used >= 4 then
        raise exception 'Monthly hourly leave limit (4 per month) exceeded for %.', v_month;
      end if;
    else
      select coalesce(cl_allowed_per_month, 1), coalesce(el_allowed_within_cl, 1)
      into v_cl_allow, v_el_allow
      from public.payroll_rule_versions
      where status = 'Active'
      order by updated_at desc
      limit 1;
      v_cl_allow := coalesce(v_cl_allow, 1);
      v_el_allow := coalesce(v_el_allow, 1);

      select
        coalesce(sum(case when lr.leave_type = 'CL' then lr.days else 0 end), 0),
        coalesce(sum(case when lr.leave_type = 'EL' then lr.days else 0 end), 0)
      into v_cl_used, v_el_used
      from public.leave_requests lr
      where lr.staff_id = v_old.staff_id
        and lr.leave_month = v_month
        and lr.status in ('PENDING', 'HR_APPROVED', 'APPROVED')
        and lr.id <> v_old.id;

      if v_type = 'EL' and (v_el_used + v_days) > v_el_allow then
        raise exception 'EL limit exceeded: % of % day(s) already used/pending in %.', v_el_used, v_el_allow, v_month;
      end if;
      if v_type in ('CL', 'EL') then
        if (v_cl_used + case when v_type = 'CL' then v_days else 0 end)
           + least(v_el_used + case when v_type = 'EL' then v_days else 0 end, v_el_allow) > v_cl_allow then
          raise exception 'Monthly CL/EL allowance (%) exceeded for %. Additional leave must be LWP.', v_cl_allow, v_month;
        end if;
      end if;
    end if;
  end if;

  if v_old.status = 'APPROVED' and coalesce(v_old.leave_duration, 'FULL_DAY') = 'HOURLY' then
    v_old_contrib := coalesce(v_old.leave_hours, 0);
  end if;
  if v_status = 'APPROVED' and v_duration = 'HOURLY' then
    v_new_contrib := coalesce(v_hours, 0);
  end if;

  update public.leave_requests
  set leave_type = v_type,
      leave_duration = v_duration,
      leave_hours = v_hours,
      start_date = p_start_date,
      end_date = p_end_date,
      days = v_days,
      leave_month = v_month,
      reason = v_reason,
      status = v_status,
      hr_reviewed_by = case when v_status = 'HR_APPROVED' and v_old.status = 'PENDING' then v_actor_email else hr_reviewed_by end,
      hr_reviewed_at = case when v_status = 'HR_APPROVED' and v_old.status = 'PENDING' then now() else hr_reviewed_at end,
      hr_review_note = case when v_status = 'HR_APPROVED' and v_old.status = 'PENDING' then coalesce(v_note, hr_review_note) else hr_review_note end,
      ceo_reviewed_by = case when v_status = 'APPROVED' and v_old.status <> 'APPROVED' then v_actor_email else ceo_reviewed_by end,
      ceo_reviewed_at = case when v_status = 'APPROVED' and v_old.status <> 'APPROVED' then now() else ceo_reviewed_at end,
      ceo_review_note = case when v_status = 'APPROVED' and v_old.status <> 'APPROVED' then coalesce(v_note, ceo_review_note) else ceo_review_note end,
      reviewed_by = case when v_status in ('APPROVED', 'REJECTED') and v_old.status <> v_status then v_actor_email else reviewed_by end,
      reviewed_at = case when v_status in ('APPROVED', 'REJECTED') and v_old.status <> v_status then now() else reviewed_at end,
      review_note = case when v_status in ('APPROVED', 'REJECTED') and v_old.status <> v_status then coalesce(v_note, review_note) else review_note end,
      cancelled_at = case when v_status = 'CANCELLED' and v_old.status <> 'CANCELLED' then now() else cancelled_at end,
      updated_at = now()
  where id = p_request_id
  returning * into v_new;

  -- Hourly early-leave hours delta sync on open payroll period
  v_delta := v_new_contrib - v_old_contrib;
  if v_delta <> 0 then
    select status into v_period_status
    from public.payroll_periods
    where id = v_month;
    if v_period_status is not null and v_period_status not in ('Finalized', 'Closed') then
      select coalesce(early_leave_rate_per_hour, 50)
      into v_early_rate
      from public.payroll_rule_versions
      where status = 'Active'
      order by updated_at desc
      limit 1;
      v_early_rate := coalesce(v_early_rate, 50);

      select * into v_pr
      from public.payroll_records
      where period_id = v_month
        and staff_id = v_old.staff_id
      for update;

      if found then
        v_early := greatest(0, coalesce(v_pr.early_leave_hours, 0) + v_delta);
        v_ded := round(v_early * v_early_rate, 2);
        v_tot := round(
          coalesce(v_pr.lwp_deduction, 0) +
          coalesce(v_pr.excess_cl_deduction, 0) +
          coalesce(v_pr.extra_el_deduction, 0) +
          coalesce(v_pr.late_deduction, 0) +
          coalesce(v_pr.extra_break_deduction, 0) +
          v_ded,
          2
        );
        v_net := greatest(0, round(coalesce(v_pr.gross_earnings, 0) - v_tot, 2));

        update public.payroll_records
        set early_leave_hours = v_early,
            early_leave_deduction = v_ded,
            total_deductions = v_tot,
            net_salary = v_net,
            updated_at = now()
        where period_id = v_month
          and staff_id = v_old.staff_id;
      end if;
    end if;
  end if;

  select * into v_staff from public.staff where id = v_old.staff_id;

  insert into public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, entity_type, entity_id, timestamp, details
  ) values (
    gen_random_uuid()::text,
    coalesce(auth.uid()::text, v_actor_email),
    v_actor_email,
    coalesce(public.my_role(), 'HR'),
    'UPDATE_LEAVE_RECORD',
    'LEAVE',
    p_request_id,
    now(),
    jsonb_build_object(
      'staffId', v_new.staff_id,
      'note', v_note,
      'previous', jsonb_build_object(
        'leaveType', v_old.leave_type,
        'leaveDuration', v_old.leave_duration,
        'leaveHours', v_old.leave_hours,
        'startDate', v_old.start_date,
        'endDate', v_old.end_date,
        'days', v_old.days,
        'status', v_old.status,
        'reason', v_old.reason
      ),
      'next', jsonb_build_object(
        'leaveType', v_new.leave_type,
        'leaveDuration', v_new.leave_duration,
        'leaveHours', v_new.leave_hours,
        'startDate', v_new.start_date,
        'endDate', v_new.end_date,
        'days', v_new.days,
        'status', v_new.status,
        'reason', v_new.reason
      )
    )::text
  );

  -- Notify applicant
  for v_profile in
    select p.id, p.email
    from public.profiles p
    where p.is_active
      and (
        lower(p.email) = lower(v_staff.google_email)
        or (
          lower(v_staff.google_email) = 'dbagada910@gmail.com'
          and lower(p.email) = lower(coalesce(v_staff.personal_email, ''))
        )
      )
  loop
    perform public.create_notification(
      v_profile.id,
      v_profile.email,
      auth.uid(),
      v_actor_email,
      coalesce(public.my_role(), 'HR'),
      'LEAVE_EDITED',
      'LEAVE',
      v_new.id,
      'Leave Request Updated',
      'Your ' || v_old.leave_type || ' request (' || v_old.start_date || ' to ' || v_old.end_date ||
      ') was updated by ' || coalesce(public.my_role(), 'HR') || ' to ' ||
      v_new.leave_type || ' (' || v_new.start_date || ' to ' || v_new.end_date || ')' ||
      case when v_new.leave_duration = 'HOURLY' then ', ' || coalesce(v_new.leave_hours, 0)::text || ' hr(s)' else ', ' || v_new.days::text || ' day(s)' end ||
      ' [' || v_new.status || '].' || case when v_note is not null then ' Note: ' || v_note else '' end
    );
  end loop;

  -- Notify management team (excluding actor)
  for v_profile in
    select p.id, p.email
    from public.profiles p
    join public.user_roles ur on lower(ur.email) = lower(p.email)
    where ur.role in ('HR', 'SUPER_ADMIN')
      and p.is_active
      and p.id is distinct from auth.uid()
  loop
    perform public.create_notification(
      v_profile.id,
      v_profile.email,
      auth.uid(),
      v_actor_email,
      coalesce(public.my_role(), 'HR'),
      'LEAVE_EDITED',
      'LEAVE',
      v_new.id,
      'Leave Request Edited',
      coalesce(v_staff.full_name, v_new.staff_id) || ' (' || coalesce(v_staff.employee_code, '') || ') leave updated from ' ||
      v_old.leave_type || ' ' || v_old.start_date || ' to ' || v_old.end_date ||
      ' → ' || v_new.leave_type || ' ' || v_new.start_date || ' to ' || v_new.end_date ||
      ' (' || v_new.status || ') by ' || coalesce(public.my_role(), 'HR') || '.'
    );
  end loop;

  return v_new;
end;
$$;

revoke all on function public.update_leave_record(text, text, date, date, text, text, text, numeric, text) from public, anon;
grant execute on function public.update_leave_record(text, text, date, date, text, text, text, numeric, text) to authenticated;

notify pgrst, 'reload schema';
