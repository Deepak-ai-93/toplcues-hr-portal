-- Fix ambiguous column reference "id" in review_salary_revision and review_leave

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
    (select p.id from public.profiles p join public.staff s on s.google_email = p.email where s.id = v_row.staff_id limit 1),
    (select p.email from public.profiles p join public.staff s on s.google_email = p.email where s.id = v_row.staff_id limit 1),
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
      (select p.id from public.profiles p join public.staff s on s.google_email = p.email where s.id = v_staff.id limit 1),
      (select p.email from public.profiles p join public.staff s on s.google_email = p.email where s.id = v_staff.id limit 1),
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

  select coalesce(cl_allowed_per_month, 1), coalesce(el_allowed_within_cl, 1)
    into v_cl_allow, v_el_allow
  from public.payroll_rule_versions
  where status = 'Active'
  order by updated_at desc
  limit 1;

  v_cl_allow := coalesce(v_cl_allow, 1);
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
    (select p.id from public.profiles p join public.staff s on s.google_email = p.email where s.id = v_staff.id limit 1),
    (select p.email from public.profiles p join public.staff s on s.google_email = p.email where s.id = v_staff.id limit 1),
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
