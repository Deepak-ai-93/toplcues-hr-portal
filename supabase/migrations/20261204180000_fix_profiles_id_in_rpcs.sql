-- Fix public.profiles.id vs uid column reference in all notification-emitting RPCs


create or replace function public.submit_salary_revision(
  p_staff_id text,
  p_proposed_salary numeric,
  p_effective_from date,
  p_reason text
)
returns public.salary_revisions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff public.staff;
  v_row public.salary_revisions;
  v_actor_email text := coalesce(nullif(public.jwt_email(), ''), 'SYSTEM');
  v_current_salary numeric;
begin
  if not public.is_management() then
    raise exception 'Only HR or Super Admin can create salary revisions.';
  end if;

  if p_staff_id is null then
    raise exception 'Staff ID is required.';
  end if;
  if p_proposed_salary is null or p_proposed_salary <= 0 then
    raise exception 'Valid proposed salary is required.';
  end if;
  if p_effective_from is null then
    raise exception 'Effective from date is required.';
  end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then
    raise exception 'Reason is required.';
  end if;

  select * into v_staff from public.staff where id = p_staff_id;
  if not found then
    raise exception 'Staff member not found.';
  end if;

  v_current_salary := coalesce(v_staff.monthly_salary, 0);
  if v_current_salary = p_proposed_salary then
    raise exception 'Proposed salary is the same as current salary.';
  end if;

  -- Check for existing pending revision
  if exists (
    select 1 from public.salary_revisions
    where staff_id = p_staff_id
      and status in ('PENDING_HR', 'PENDING_CEO')
  ) then
    raise exception 'This staff member already has a pending salary revision.';
  end if;

  insert into public.salary_revisions (
    staff_id, current_salary, proposed_salary, effective_from,
    reason, status, created_by
  ) values (
    p_staff_id, v_current_salary, p_proposed_salary, p_effective_from,
    btrim(p_reason), 'PENDING_HR', v_actor_email
  )
  returning * into v_row;

  -- Notify HR (if created by Super Admin) or notify CEO that HR needs to review
  -- We'll notify all HR users and Super Admins
  perform public.create_notification(
    (select id from public.profiles where email = v_row.created_by limit 1),
    v_row.created_by,
    auth.uid(),
    public.jwt_email(),
    coalesce(public.my_role(), 'HR'),
    'SALARY_REVISION_CREATED',
    'STAFF',
    v_row.id,
    'Salary Revision Submitted',
    'Salary revision for ' || v_staff.full_name || ' (' || v_staff.employee_code || ') from ' || v_current_salary || ' to ' || p_proposed_salary || ' effective ' || p_effective_from
  );

  -- Audit log
  insert into public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, entity_type, entity_id, timestamp, details
  ) values (
    gen_random_uuid()::text,
    coalesce(auth.uid()::text, v_actor_email),
    v_actor_email,
    coalesce(public.my_role(), 'HR'),
    'CREATE_SALARY_REVISION',
    'STAFF',
    v_row.id,
    now(),
    json_build_object(
      'staffId', p_staff_id,
      'currentSalary', v_current_salary,
      'proposedSalary', p_proposed_salary,
      'effectiveFrom', p_effective_from,
      'reason', p_reason
    )::text
  );

  return v_row;
end;
$$;

revoke all on function public.submit_salary_revision(text, numeric, date, text) from public, anon;
grant execute on function public.submit_salary_revision(text, numeric, date, text) to authenticated;

-- -----------------------------------------------------------
-- Review Salary Revision (HR Approve -> PENDING_CEO, CEO Approve -> APPROVED)
-- -----------------------------------------------------------

create or replace function public.review_salary_revision(
  p_revision_id text,
  p_decision text,
  p_note text default null
)
returns public.salary_revisions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.salary_revisions;
  v_staff public.staff;
  v_stage text;
  v_actor_email text := coalesce(nullif(public.jwt_email(), ''), 'SYSTEM');
begin
  if not public.is_management() then
    raise exception 'Only HR or Super Admin can review salary revisions.';
  end if;
  if p_decision not in ('APPROVE', 'REJECT') then
    raise exception 'Invalid review decision.';
  end if;

  select * into v_row from public.salary_revisions where id = p_revision_id for update;
  if not found then
    raise exception 'Salary revision not found.';
  end if;
  if v_row.status not in ('PENDING_HR', 'PENDING_CEO') then
    raise exception 'This revision is already %.', v_row.status;
  end if;

  select * into v_staff from public.staff where id = v_row.staff_id;
  if not found then
    raise exception 'Staff member not found.';
  end if;

  if v_row.status = 'PENDING_HR' then
    if not public.is_hr() then
      raise exception 'HR review must be performed by HR.';
    end if;
    v_stage := 'HR';
  else
    if not public.is_super_admin() then
      raise exception 'Final approval must be performed by Super Admin.';
    end if;
    v_stage := 'CEO';
  end if;

  if p_decision = 'REJECT' then
    if length(btrim(coalesce(p_note, ''))) = 0 then
      raise exception 'A rejection note is required.';
    end if;

    update public.salary_revisions
    set status = 'REJECTED', rejected_by = v_actor_email, rejected_at = now(),
        rejection_stage = v_stage, rejection_note = btrim(p_note), updated_at = now()
    where id = p_revision_id
    returning * into v_row;

    -- Notify creator
    perform public.create_notification(
      (select id from public.profiles where email = v_row.created_by limit 1),
      v_row.created_by,
      auth.uid(),
      v_actor_email,
      coalesce(public.my_role(), 'HR'),
      'SALARY_REVISION_REJECTED',
      'STAFF',
      v_row.id,
      'Salary Revision Rejected',
      'Salary revision for ' || v_staff.full_name || ' was rejected at ' || v_stage || ' stage. Reason: ' || btrim(p_note)
    );

    insert into public.audit_logs (
      id, actor_uid, actor_email, actor_role, action, entity_type, entity_id, timestamp, details
    ) values (
      gen_random_uuid()::text,
      coalesce(auth.uid()::text, v_actor_email),
      v_actor_email,
      coalesce(public.my_role(), 'HR'),
      'REJECT_SALARY_REVISION',
      'STAFF',
      v_row.id,
      now(),
      json_build_object(
        'staffId', v_row.staff_id,
        'stage', v_stage,
        'note', p_note
      )::text
    );

    return v_row;
  end if;

  if v_stage = 'HR' then
    update public.salary_revisions
    set status = 'PENDING_CEO', hr_reviewed_by = v_actor_email, hr_reviewed_at = now(),
        hr_note = nullif(btrim(coalesce(p_note, '')), ''), updated_at = now()
    where id = p_revision_id
    returning * into v_row;

    -- Notify Super Admin for final approval
    perform public.create_notification(
      (select id from public.profiles where role = 'SUPER_ADMIN' limit 1),
      (select email from public.profiles where role = 'SUPER_ADMIN' limit 1),
      auth.uid(),
      v_actor_email,
      'HR',
      'SALARY_REVISION_CREATED',
      'STAFF',
      v_row.id,
      'Salary Revision Awaiting Final Approval',
      'Salary revision for ' || v_staff.full_name || ' approved by HR. Awaiting CEO final approval.'
    );

    insert into public.audit_logs (
      id, actor_uid, actor_email, actor_role, action, entity_type, entity_id, timestamp, details
    ) values (
      gen_random_uuid()::text,
      coalesce(auth.uid()::text, v_actor_email),
      v_actor_email,
      'HR',
      'HR_APPROVE_SALARY_REVISION',
      'STAFF',
      v_row.id,
      now(),
      json_build_object(
        'staffId', v_row.staff_id,
        'proposedSalary', v_row.proposed_salary,
        'effectiveFrom', v_row.effective_from
      )::text
    );

    return v_row;
  end if;

  -- CEO Final Approval
  update public.salary_revisions
  set status = 'APPROVED', ceo_reviewed_by = v_actor_email, ceo_reviewed_at = now(),
      ceo_note = nullif(btrim(coalesce(p_note, '')), ''), updated_at = now()
  where id = p_revision_id
  returning * into v_row;

  -- Update staff salary and create salary_history entry
  update public.staff
  set monthly_salary = v_row.proposed_salary,
      salary_effective_date = v_row.effective_from,
      updated_at = now()
  where id = v_row.staff_id;

  insert into public.salary_history (
    id, staff_id, monthly_salary, effective_from, changed_by, changed_at, reason
  ) values (
    gen_random_uuid()::text,
    v_row.staff_id,
    v_row.proposed_salary,
    v_row.effective_from,
    v_actor_email,
    now(),
    'Salary revision approved: ' || coalesce(v_row.reason, '')
  );

  -- Notify staff member
  perform public.create_notification(
    (select id from public.profiles p join public.staff s on s.google_email = p.email where s.id = v_row.staff_id limit 1),
    (select email from public.profiles p join public.staff s on s.google_email = p.email where s.id = v_row.staff_id limit 1),
    auth.uid(),
    v_actor_email,
    'SUPER_ADMIN',
    'SALARY_REVISED',
    'STAFF',
    v_row.id,
    'Salary Revised',
    'Your salary has been revised to ' || v_row.proposed_salary || ' effective ' || v_row.effective_from
  );

  -- Notify HR who created it
  perform public.create_notification(
    (select id from public.profiles where email = v_row.created_by limit 1),
    v_row.created_by,
    auth.uid(),
    v_actor_email,
    'SUPER_ADMIN',
    'SALARY_REVISION_APPROVED',
    'STAFF',
    v_row.id,
    'Salary Revision Fully Approved',
    'Salary revision for ' || v_staff.full_name || ' has been fully approved and is now effective.'
  );

  insert into public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, entity_type, entity_id, timestamp, details
  ) values (
    gen_random_uuid()::text,
    coalesce(auth.uid()::text, v_actor_email),
    v_actor_email,
    'SUPER_ADMIN',
    'CEO_APPROVE_SALARY_REVISION',
    'STAFF',
    v_row.id,
    now(),
    json_build_object(
      'staffId', v_row.staff_id,
      'newSalary', v_row.proposed_salary,
      'effectiveFrom', v_row.effective_from
    )::text
  );

  return v_row;
end;
$$;


-- with notification integration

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
  v_hr_profile record;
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

  -- Audit log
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

  -- Notify HR (all HR users)
  -- Get HR emails
  for v_hr_profile in
    select p.id, p.email from public.profiles p
    join public.user_roles ur on ur.email = p.email
    where ur.role = 'HR' and p.is_active
  loop
    perform public.create_notification(
      v_hr_profile.id,
      v_hr_profile.email,
      auth.uid(),
      public.jwt_email(),
      coalesce(public.my_role(), 'STAFF'),
      'LEAVE_APPLIED',
      'LEAVE',
      v_row.id,
      'New Leave Request',
      v_staff.full_name || ' (' || v_staff.employee_code || ') applied for ' || v_type || ' from ' || p_start_date || ' to ' || p_end_date || ' (' || v_days || ' day(s))'
    );
  end loop;

  return v_row;
end;
$$;

-- =============================================================================
-- 15. REVIEW_LEAVE RPC - Add notifications to employee and CEO
-- =============================================================================

create or replace function public.review_leave(
  p_request_id text,
  p_decision text,
  p_note text default null
)
returns public.leave_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.leave_requests;
  v_staff public.staff;
  v_cl_allow numeric := 7;
  v_el_allow numeric := 1;
  v_cl_days numeric := 0;
  v_el_days numeric := 0;
  v_actor_email text := coalesce(nullif(public.jwt_email(), ''), 'SYSTEM');
  v_hr_profile record;
  v_ceo_profile record;
begin
  if not public.is_management() then
    raise exception 'Only HR or Super Admin can review leave requests.';
  end if;
  if p_decision not in ('APPROVE', 'REJECT') then
    raise exception 'Invalid review decision.';
  end if;

  select * into v_row from public.leave_requests where id = p_request_id for update;
  if not found then raise exception 'Leave request not found.'; end if;
  if v_row.status <> 'PENDING' then
    raise exception 'This request is already %.', v_row.status;
  end if;
  if v_row.staff_id = public.my_staff_id() then
    raise exception 'You cannot review your own leave request.';
  end if;

  select * into v_staff from public.staff where id = v_row.staff_id;
  if not found then raise exception 'Staff member not found.'; end if;

  if p_decision = 'REJECT' then
    if length(btrim(coalesce(p_note, ''))) = 0 then
      raise exception 'A rejection note is required.';
    end if;
    update public.leave_requests
    set status = 'REJECTED', reviewed_by = public.jwt_email(), reviewed_at = now(),
        review_note = btrim(p_note), updated_at = now()
    where id = p_request_id
    returning * into v_row;

    -- Notify employee
    perform public.create_notification(
      (select id from public.profiles p join public.staff s on s.google_email = p.email where s.id = v_staff.id limit 1),
      (select email from public.profiles p join public.staff s on s.google_email = p.email where s.id = v_staff.id limit 1),
      auth.uid(),
      v_actor_email,
      coalesce(public.my_role(), 'HR'),
      'LEAVE_REJECTED',
      'LEAVE',
      v_row.id,
      'Leave Request Rejected',
      'Your ' || v_row.leave_type || ' request from ' || v_row.start_date || ' to ' || v_row.end_date || ' has been rejected. Reason: ' || btrim(p_note)
    );

    insert into public.audit_logs (actor_uid, actor_email, actor_role, action, entity_type, entity_id, details)
    values (
      coalesce(auth.uid()::text, 'SYSTEM'), v_actor_email, coalesce(public.my_role(), 'HR'),
      'REJECT_LEAVE', 'LEAVE', v_row.id,
      jsonb_build_object('staffId', v_row.staff_id, 'type', v_row.leave_type, 'note', p_note)::text
    );
    return v_row;
  end if;

  perform pg_advisory_xact_lock(hashtext(v_row.staff_id || ':' || v_row.leave_month)::bigint);

  select coalesce(cl_allowed_per_month, 7), coalesce(el_allowed_within_cl, 1)
    into v_cl_allow, v_el_allow
  from public.payroll_rule_versions
  where status = 'Active'
  order by updated_at desc
  limit 1;

  v_cl_allow := coalesce(v_cl_allow, 7);
  v_el_allow := coalesce(v_el_allow, 1);

  select
    coalesce(sum(lr.days) filter (where lr.leave_type = 'CL'), 0),
    coalesce(sum(lr.days) filter (where lr.leave_type = 'EL'), 0)
    into v_cl_days, v_el_days
  from public.leave_requests lr
  where lr.staff_id = v_row.staff_id
    and lr.leave_month = v_row.leave_month
    and lr.status in ('PENDING', 'APPROVED')
    and lr.id <> v_row.id;

  if v_row.leave_type = 'CL' then v_cl_days := v_cl_days + v_row.days; end if;
  if v_row.leave_type = 'EL' then v_el_days := v_el_days + v_row.days; end if;

  if v_el_days > v_el_allow then
    raise exception 'Cannot approve: EL % day(s) would exceed the % allowed for %.', v_el_days, v_el_allow, v_row.leave_month;
  end if;
  if v_cl_days + least(v_el_days, v_el_allow) > v_cl_allow then
    raise exception 'Cannot approve: CL % + EL % exceeds the % day CL allowance for %.',
      v_cl_days, least(v_el_days, v_el_allow), v_cl_allow, v_row.leave_month;
  end if;

  update public.leave_requests
  set status = 'APPROVED', reviewed_by = public.jwt_email(), reviewed_at = now(),
      review_note = nullif(btrim(coalesce(p_note, '')), ''), updated_at = now()
  where id = p_request_id
  returning * into v_row;

  -- Notify employee
  perform public.create_notification(
    (select id from public.profiles p join public.staff s on s.google_email = p.email where s.id = v_staff.id limit 1),
    (select email from public.profiles p join public.staff s on s.google_email = p.email where s.id = v_staff.id limit 1),
    auth.uid(),
    v_actor_email,
    coalesce(public.my_role(), 'HR'),
    'LEAVE_APPROVED',
    'LEAVE',
    v_row.id,
    'Leave Request Approved',
    'Your ' || v_row.leave_type || ' request from ' || v_row.start_date || ' to ' || v_row.end_date || ' has been approved.'
  );

  -- Notify Super Admin (CEO) for visibility - Step 2 approval concept
  for v_ceo_profile in
    select p.id, p.email from public.profiles p
    join public.user_roles ur on ur.email = p.email
    where ur.role = 'SUPER_ADMIN' and p.is_active
  loop
    perform public.create_notification(
      v_ceo_profile.id,
      v_ceo_profile.email,
      auth.uid(),
      v_actor_email,
      'HR',
      'LEAVE_APPROVED',
      'LEAVE',
      v_row.id,
      'Leave Approved by HR (For Your Review)',
      v_staff.full_name || ' (' || v_staff.employee_code || ') ' || v_row.leave_type || ' from ' || v_row.start_date || ' to ' || v_row.end_date || ' approved by HR.'
    );
  end loop;

  insert into public.audit_logs (actor_uid, actor_email, actor_role, action, entity_type, entity_id, details)
  values (
    coalesce(auth.uid()::text, 'SYSTEM'), v_actor_email, coalesce(public.my_role(), 'HR'),
    'APPROVE_LEAVE', 'LEAVE', v_row.id,
    jsonb_build_object('staffId', v_row.staff_id, 'type', v_row.leave_type, 'days', v_row.days)::text
  );

  return v_row;
end;
$$;

-- =============================================================================
-- 16. CANCEL_LEAVE RPC - Add notification to HR
-- =============================================================================

create or replace function public.cancel_leave(p_request_id text)
returns public.leave_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.leave_requests;
  v_staff public.staff;
  v_actor_email text := coalesce(nullif(public.jwt_email(), ''), 'SYSTEM');
  v_hr_profile record;
begin
  select * into v_row from public.leave_requests where id = p_request_id for update;
  if not found then raise exception 'Leave request not found.'; end if;
  if not (public.is_management() or v_row.staff_id = public.my_staff_id()) then
    raise exception 'You can only cancel your own leave request.';
  end if;
  if v_row.status <> 'PENDING' then
    raise exception 'Only pending requests can be cancelled.';
  end if;

  select * into v_staff from public.staff where id = v_row.staff_id;
  if not found then raise exception 'Staff member not found.'; end if;

  update public.leave_requests
  set status = 'CANCELLED', cancelled_at = now(), updated_at = now()
  where id = p_request_id
  returning * into v_row;

  -- Audit log
  insert into public.audit_logs (actor_uid, actor_email, actor_role, action, entity_type, entity_id, details)
  values (
    coalesce(auth.uid()::text, 'SYSTEM'), v_actor_email, coalesce(public.my_role(), 'STAFF'),
    'CANCEL_LEAVE', 'LEAVE', v_row.id,
    jsonb_build_object('staffId', v_row.staff_id, 'days', v_row.days)::text
  );

  -- Notify HR if cancelled by employee
  if not public.is_management() then
    for v_hr_profile in
      select p.id, p.email from public.profiles p
      join public.user_roles ur on ur.email = p.email
      where ur.role = 'HR' and p.is_active
    loop
      perform public.create_notification(
        v_hr_profile.id,
        v_hr_profile.email,
        auth.uid(),
        v_actor_email,
        coalesce(public.my_role(), 'STAFF'),
        'LEAVE_CANCELLED',
        'LEAVE',
        v_row.id,
        'Leave Request Cancelled',
        v_staff.full_name || ' (' || v_staff.employee_code || ') cancelled their ' || v_row.leave_type || ' request from ' || v_row.start_date || ' to ' || v_row.end_date
      );
    end loop;
  end if;

  return v_row;
end;
$$;


-- =============================================================================

create or replace function public.review_resignation(
  p_request_id text,
  p_decision text,
  p_note text default null
)
returns public.resignation_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.resignation_requests;
  v_staff public.staff;
  v_stage text;
  v_actor_email text := coalesce(nullif(public.jwt_email(), ''), 'SYSTEM');
  v_ceo_profile record;
  v_hr_profile record;
  v_staff_profile record;
begin
  if not public.is_management() then
    raise exception 'Only HR or Super Admin can review resignations.';
  end if;
  if p_decision not in ('APPROVE', 'REJECT') then
    raise exception 'Invalid review decision.';
  end if;

  select * into v_row from public.resignation_requests where id = p_request_id for update;
  if not found then raise exception 'Resignation request not found.'; end if;
  if v_row.status not in ('PENDING_HR', 'PENDING_CEO') then
    raise exception 'This resignation is already %.', v_row.status;
  end if;
  if v_row.staff_id = public.my_staff_id() then
    raise exception 'You cannot review your own resignation.';
  end if;

  select * into v_staff from public.staff where id = v_row.staff_id;
  if not found then raise exception 'Staff member not found.'; end if;

  -- Get staff profile for notification
  select p.id, p.email into v_staff_profile
  from public.profiles p
  join public.staff s on s.google_email = p.email
  where s.id = v_staff.id
  limit 1;

  if v_row.status = 'PENDING_HR' then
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

  if p_decision = 'REJECT' then
    if length(btrim(coalesce(p_note, ''))) = 0 then
      raise exception 'A rejection note is required.';
    end if;
    update public.resignation_requests
    set status = 'REJECTED', rejected_by = v_actor_email, rejected_at = now(),
        rejection_stage = v_stage, rejection_note = btrim(p_note), updated_at = now()
    where id = p_request_id
    returning * into v_row;

    -- Notify staff
    perform public.create_notification(
      v_staff_profile.id,
      v_staff_profile.email,
      auth.uid(),
      v_actor_email,
      coalesce(public.my_role(), 'HR'),
      'RESIGNATION_REJECTED',
      'RESIGNATION',
      v_row.id,
      'Resignation Rejected',
      'Your resignation has been rejected at ' || v_stage || ' stage. Reason: ' || btrim(p_note)
    );

    -- Notify HR if rejected by CEO
    if v_stage = 'CEO' then
      for v_hr_profile in
        select p.id, p.email from public.profiles p
        join public.user_roles ur on ur.email = p.email
        where ur.role = 'HR' and p.is_active
      loop
        perform public.create_notification(
          v_hr_profile.id,
          v_hr_profile.email,
          auth.uid(),
          v_actor_email,
          'SUPER_ADMIN',
          'RESIGNATION_REJECTED',
          'RESIGNATION',
          v_row.id,
          'Resignation Rejected by CEO',
          format('%s''s resignation was rejected by CEO. Reason: %s', v_staff.full_name, btrim(p_note))
        );
      end loop;
    end if;

    insert into public.audit_logs (actor_uid, actor_email, actor_role, action, entity_type, entity_id, details)
    values (
      coalesce(auth.uid()::text, 'SYSTEM'), v_actor_email, coalesce(public.my_role(), 'HR'),
      'REJECT_RESIGNATION', 'RESIGNATION', v_row.id,
      jsonb_build_object('staffId', v_row.staff_id, 'stage', v_stage, 'note', p_note)::text
    );
    return v_row;
  end if;

  if v_stage = 'HR' then
    update public.resignation_requests
    set status = 'PENDING_CEO', hr_reviewed_by = v_actor_email, hr_reviewed_at = now(),
        hr_note = nullif(btrim(coalesce(p_note, '')), ''), updated_at = now()
    where id = p_request_id
    returning * into v_row;

    -- Notify staff
    perform public.create_notification(
      v_staff_profile.id,
      v_staff_profile.email,
      auth.uid(),
      v_actor_email,
      'HR',
      'RESIGNATION_HR_APPROVED',
      'RESIGNATION',
      v_row.id,
      'Resignation Approved by HR',
      'Your resignation has been approved by HR and forwarded to CEO for final approval.'
    );

    -- Notify CEO (Super Admin)
    for v_ceo_profile in
      select p.id, p.email from public.profiles p
      join public.user_roles ur on ur.email = p.email
      where ur.role = 'SUPER_ADMIN' and p.is_active
    loop
      perform public.create_notification(
        v_ceo_profile.id,
        v_ceo_profile.email,
        auth.uid(),
        v_actor_email,
        'HR',
        'RESIGNATION_HR_APPROVED',
        'RESIGNATION',
        v_row.id,
        'Resignation Awaiting Final Approval',
        v_staff.full_name || ' (' || v_staff.employee_code || ') resignation approved by HR. Awaiting your final approval. Last working date: ' || v_row.last_working_date
      );
    end loop;

    insert into public.audit_logs (actor_uid, actor_email, actor_role, action, entity_type, entity_id, details)
    values (
      coalesce(auth.uid()::text, 'SYSTEM'), v_actor_email, 'HR',
      'HR_APPROVE_RESIGNATION', 'RESIGNATION', v_row.id,
      jsonb_build_object('staffId', v_row.staff_id, 'lastWorkingDate', v_row.last_working_date)::text
    );
    return v_row;
  end if;

  -- CEO Final Approval
  update public.resignation_requests
  set status = 'APPROVED', ceo_reviewed_by = v_actor_email, ceo_reviewed_at = now(),
      ceo_note = nullif(btrim(coalesce(p_note, '')), ''), updated_at = now()
  where id = p_request_id
  returning * into v_row;

  update public.staff
  set status = 'Left', leaving_date = v_row.last_working_date,
      leaving_reason = v_row.reason, updated_at = now()
  where id = v_row.staff_id;

  update public.leave_requests
  set status = 'CANCELLED', cancelled_at = now(), updated_at = now()
  where staff_id = v_row.staff_id and status = 'PENDING';

  -- Notify staff
  perform public.create_notification(
    v_staff_profile.id,
    v_staff_profile.email,
    auth.uid(),
    v_actor_email,
    'SUPER_ADMIN',
    'RESIGNATION_CEO_APPROVED',
    'RESIGNATION',
    v_row.id,
    'Resignation Fully Approved',
    'Your resignation has been fully approved. Your last working day is ' || v_row.last_working_date || '.'
  );

  -- Notify HR
  for v_hr_profile in
    select p.id, p.email from public.profiles p
    join public.user_roles ur on ur.email = p.email
    where ur.role = 'HR' and p.is_active
  loop
    perform public.create_notification(
      v_hr_profile.id,
      v_hr_profile.email,
      auth.uid(),
      v_actor_email,
      'SUPER_ADMIN',
      'RESIGNATION_CEO_APPROVED',
      'RESIGNATION',
      v_row.id,
      'Resignation Fully Approved',
      format('%s''s resignation has been fully approved. Last working day: %s', v_staff.full_name, v_row.last_working_date)
    );
  end loop;

  insert into public.audit_logs (actor_uid, actor_email, actor_role, action, entity_type, entity_id, details)
  values (
    coalesce(auth.uid()::text, 'SYSTEM'), v_actor_email, 'SUPER_ADMIN',
    'CEO_APPROVE_RESIGNATION', 'RESIGNATION', v_row.id,
    jsonb_build_object('staffId', v_row.staff_id, 'lastWorkingDate', v_row.last_working_date)::text
  );

  return v_row;
end;
$$;

-- =============================================================================
-- 19. GRANTS
-- =============================================================================

revoke all on function public.apply_leave(text, date, date, text, text) from public, anon;
revoke all on function public.review_leave(text, text, text) from public, anon;
revoke all on function public.cancel_leave(text) from public, anon;
revoke all on function public.submit_resignation(date, text, text) from public, anon;
revoke all on function public.review_resignation(text, text, text) from public, anon;

grant execute on function public.apply_leave(text, date, date, text, text) to authenticated;
grant execute on function public.review_leave(text, text, text) to authenticated;
grant execute on function public.cancel_leave(text) to authenticated;
grant execute on function public.submit_resignation(date, text, text) to authenticated;
grant execute on function public.review_resignation(text, text, text) to authenticated;

notify pgrst, 'reload schema';

-- =============================================================================

create or replace function public.submit_resignation(
  p_last_working_date date,
  p_reason text,
  p_staff_id text default null,
  p_letter_document_id text default null
)
returns public.resignation_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_uid uuid := auth.uid();
  v_actor_email text := public.jwt_email();
  v_staff_id text;
  v_on_behalf boolean := false;
  v_row public.resignation_requests;
  v_staff public.staff;
  v_hr_profile record;
begin
  if p_last_working_date is null then
    raise exception 'Last working date is required.';
  end if;
  if length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'A resignation reason is required.';
  end if;

  if p_staff_id is null then
    v_staff_id := public.my_staff_id();
    if v_staff_id is null then
      raise exception 'Only active staff can submit a resignation.';
    end if;
  else
    if not public.is_management() then
      raise exception 'You can only submit your own resignation.';
    end if;
    v_staff_id := p_staff_id;
    v_on_behalf := true;
  end if;

  select * into v_staff from public.staff where id = v_staff_id;
  if not found or v_staff.status <> 'Active' then
    raise exception 'Staff member is not active.';
  end if;

  if not v_on_behalf and p_last_working_date < current_date then
    raise exception 'Last working date cannot be in the past.';
  end if;

  if exists (
    select 1 from public.resignation_requests r
    where r.staff_id = v_staff_id and r.status in ('PENDING_HR', 'PENDING_CEO')
  ) then
    raise exception 'This staff member already has a resignation awaiting approval.';
  end if;

  insert into public.resignation_requests (
    staff_id, requested_by_uid, requested_by_email, requested_by_role, initiator,
    reason, last_working_date, status, letter_document_id
  ) values (
    v_staff_id, v_actor_uid, v_actor_email, coalesce(public.my_role(), 'STAFF'),
    case when v_on_behalf then 'ON_BEHALF' else 'SELF' end,
    btrim(p_reason), p_last_working_date, 'PENDING_HR', p_letter_document_id
  )
  returning * into v_row;

  insert into public.audit_logs (actor_uid, actor_email, actor_role, action, entity_type, entity_id, details)
  values (
    coalesce(v_actor_uid::text, 'SYSTEM'), v_actor_email, coalesce(public.my_role(), 'STAFF'),
    'SUBMIT_RESIGNATION', 'RESIGNATION', v_row.id,
    jsonb_build_object(
      'staffId', v_staff_id,
      'lastWorkingDate', p_last_working_date,
      'initiator', v_row.initiator,
      'letterDocumentId', p_letter_document_id
    )::text
  );

  for v_hr_profile in
    select p.id, p.email from public.profiles p
    join public.user_roles ur on ur.email = p.email
    where ur.role = 'HR' and p.is_active
  loop
    perform public.create_notification(
      v_hr_profile.id,
      v_hr_profile.email,
      v_actor_uid,
      v_actor_email,
      coalesce(public.my_role(), 'STAFF'),
      'RESIGNATION_SUBMITTED',
      'RESIGNATION',
      v_row.id,
      'New Resignation Request',
      v_staff.full_name || ' (' || v_staff.employee_code || ') submitted resignation. Last working date: ' || p_last_working_date
    );
  end loop;

  return v_row;
end;
$$;

