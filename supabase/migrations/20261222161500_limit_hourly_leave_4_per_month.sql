-- Enforce maximum 4 hourly leaves per month in both apply_leave and review_leave

create or replace function public.apply_leave(
  p_leave_type text,
  p_start_date date,
  p_end_date date,
  p_reason text,
  p_staff_id text default null,
  p_leave_duration text default 'FULL_DAY',
  p_handovers jsonb default '[]'::jsonb,
  p_leave_hours numeric default null
)
returns public.leave_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_mgmt boolean := public.is_management();
  v_caller_staff_id text := public.my_staff_id();
  v_target_staff_id text;
  v_on_behalf boolean := false;
  v_staff public.staff;
  v_type text := upper(btrim(coalesce(p_leave_type, '')));
  v_duration text := upper(btrim(coalesce(p_leave_duration, 'FULL_DAY')));
  v_reason text := btrim(coalesce(p_reason, ''));
  v_month text;
  v_days numeric(5,2);
  v_hours numeric(5,2) := null;
  v_cl_allow numeric := 1;
  v_el_allow numeric := 1;
  v_cl_used numeric := 0;
  v_hourly_used integer := 0;
  v_el_used numeric := 0;
  v_overlap_count integer := 0;
  v_tz text := 'Asia/Kolkata';
  v_cutoff time := '19:00:00'::time;
  v_el_only_enabled boolean := true;
  v_local_now timestamp;
  v_is_today boolean := false;
  v_is_next_day boolean := false;
  v_cutoff_hit boolean := false;
  v_policy_outcome text := 'STANDARD';
  v_row public.leave_requests;
  v_mgmt_profile record;
  v_staff_profile record;
  v_handover_item jsonb;
  v_assignee_id text;
  v_task_summary text;
  v_assignee_staff public.staff;
  v_assignee_profile record;
  v_handover_summary text := '';
  v_handover_count integer := 0;
begin
  if auth.uid() is null then
    raise exception 'Authentication required.';
  end if;
  if v_type not in ('CL', 'EL', 'LWP') then
    raise exception 'Invalid leave type. Choose CL, EL, or LWP.';
  end if;
  if v_duration not in ('FULL_DAY', 'FIRST_HALF', 'SECOND_HALF', 'HOURLY') then
    raise exception 'Invalid leave duration.';
  end if;
  if p_start_date is null or p_end_date is null or p_end_date < p_start_date then
    raise exception 'Invalid leave date range.';
  end if;
  if v_duration <> 'FULL_DAY' and p_start_date <> p_end_date then
    raise exception 'Half-day or hourly leave must be for a single date.';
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

  v_is_today := (p_start_date = v_local_now::date);
  v_is_next_day := (p_start_date = (v_local_now::date + 1));
  v_cutoff_hit := (v_el_only_enabled and (v_is_today or (v_is_next_day and v_local_now::time >= v_cutoff)));

  if v_duration = 'HOURLY' then
    v_hours := round(coalesce(p_leave_hours, 0), 2);
    if v_hours < 0.5 or v_hours > 4.0 then
      raise exception 'Hourly leave must be between 0.5 and 4.0 hours.';
    end if;
    v_days := 0;
    v_type := 'LWP';
    v_policy_outcome := 'HOURLY_LEAVE';
  elsif v_duration = 'FIRST_HALF' then
    if v_cutoff_hit and not v_on_behalf then
      v_days := 1.0;
      if v_type = 'LWP' then
        v_policy_outcome := 'FIRST_HALF_SHORT_NOTICE_FULL_LWP';
      else
        v_type := 'EL';
        v_policy_outcome := 'FIRST_HALF_SHORT_NOTICE_FULL_EL';
      end if;
    else
      v_days := 0.5;
    end if;
  elsif v_duration = 'SECOND_HALF' then
    v_days := 0.5;
  else
    v_days := (p_end_date - p_start_date + 1)::numeric(5,2);
    if v_cutoff_hit and not v_on_behalf and v_type = 'CL' then
      raise exception 'Short-notice leave (same-day or after % cutoff) cannot use Casual Leave (CL); use EL or LWP.', to_char(v_cutoff, 'HH24:MI');
    end if;
    if v_cutoff_hit then
      v_policy_outcome := case when v_type = 'LWP' then 'LWP_AFTER_CUTOFF' else 'EL_ONLY_AFTER_CUTOFF' end;
    end if;
  end if;

  v_month := to_char(p_start_date, 'YYYY-MM');
  perform pg_advisory_xact_lock(hashtext(v_target_staff_id || ':' || v_month));

  select count(*) into v_overlap_count
  from public.leave_requests
  where staff_id = v_target_staff_id
    and status in ('PENDING', 'HR_APPROVED', 'APPROVED')
    and daterange(start_date, end_date, '[]') && daterange(p_start_date, p_end_date, '[]');

  if v_overlap_count > 0 then
    raise exception 'Leave dates overlap with an existing pending or approved leave request.';
  end if;

  if v_duration = 'HOURLY' then
    select count(*) into v_hourly_used
    from public.leave_requests
    where staff_id = v_target_staff_id
      and leave_month = v_month
      and leave_duration = 'HOURLY'
      and status in ('PENDING', 'HR_APPROVED', 'APPROVED');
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
      coalesce(sum(case when leave_type = 'CL' then days else 0 end), 0),
      coalesce(sum(case when leave_type = 'EL' then days else 0 end), 0)
    into v_cl_used, v_el_used
    from public.leave_requests
    where staff_id = v_target_staff_id
      and leave_month = v_month
      and status in ('PENDING', 'HR_APPROVED', 'APPROVED');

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

  insert into public.leave_requests (
    staff_id, leave_type, leave_duration, leave_hours, start_date, end_date, days, leave_month, reason,
    status, applied_by_uid, applied_by_email, applied_on_behalf,
    submitted_at_utc, company_timezone, cutoff_applied, policy_outcome
  ) values (
    v_target_staff_id, v_type, v_duration, v_hours, p_start_date, p_end_date, v_days, v_month, v_reason,
    'PENDING', auth.uid(), public.jwt_email(), v_on_behalf,
    now(), v_tz, v_cutoff_hit, v_policy_outcome
  )
  returning * into v_row;

  if p_handovers is not null and jsonb_typeof(p_handovers) = 'array' then
    for v_handover_item in select * from jsonb_array_elements(p_handovers)
    loop
      v_assignee_id := btrim(coalesce(v_handover_item->>'assignee_staff_id', ''));
      v_task_summary := btrim(coalesce(v_handover_item->>'task_summary', ''));

      if v_assignee_id = '' then
        continue;
      end if;
      if v_assignee_id = v_target_staff_id then
        raise exception 'You cannot assign a handover task to yourself.';
      end if;
      if v_task_summary = '' then
        raise exception 'Please enter handover task details for every selected staff member.';
      end if;

      select * into v_assignee_staff from public.staff where id = v_assignee_id and status = 'Active';
      if not found then
        raise exception 'Selected handover staff member (%) is not active.', v_assignee_id;
      end if;

      insert into public.leave_handovers (
        leave_request_id, assignee_staff_id, task_summary, status
      ) values (
        v_row.id, v_assignee_id, v_task_summary, 'ASSIGNED'
      )
      on conflict (leave_request_id, assignee_staff_id)
      do update set task_summary = excluded.task_summary, updated_at = now();

      v_handover_count := v_handover_count + 1;
      v_handover_summary := v_handover_summary
        || case when v_handover_summary <> '' then '; ' else '' end
        || v_assignee_staff.full_name || ' (' || v_assignee_staff.employee_code || '): ' || v_task_summary;

      for v_assignee_profile in
        select p.id, p.email
        from public.profiles p
        where p.is_active
          and (
            p.staff_id = v_assignee_staff.id
            or lower(p.email) = lower(v_assignee_staff.google_email)
            or (
              lower(v_assignee_staff.google_email) = 'dbagada910@gmail.com'
              and lower(p.email) = lower(coalesce(v_assignee_staff.personal_email, ''))
            )
          )
      loop
        perform public.create_notification(
          v_assignee_profile.id,
          v_assignee_profile.email,
          auth.uid(),
          public.jwt_email(),
          coalesce(public.my_role(), 'STAFF'),
          'LEAVE_HANDOVER_ASSIGNED',
          'LEAVE',
          v_row.id,
          'Leave Handover Task Assigned to You',
          v_staff.full_name || ' (' || v_staff.employee_code || ') applied for ' || v_type || ' (' || v_duration || ') from ' || p_start_date || ' to ' || p_end_date || ' and assigned you a handover task: ' || v_task_summary
        );
      end loop;
    end loop;
  end if;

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
      'leaveDuration', v_duration,
      'leaveHours', v_hours,
      'startDate', p_start_date,
      'endDate', p_end_date,
      'days', v_days,
      'policyOutcome', v_policy_outcome,
      'handoverCount', v_handover_count
    )::text
  );

  for v_mgmt_profile in
    select p.id, p.email
    from public.profiles p
    join public.user_roles ur on lower(ur.email) = lower(p.email)
    where ur.role in ('HR', 'SUPER_ADMIN')
      and p.is_active
      and p.id is distinct from auth.uid()
  loop
    perform public.create_notification(
      v_mgmt_profile.id,
      v_mgmt_profile.email,
      auth.uid(),
      public.jwt_email(),
      coalesce(public.my_role(), 'STAFF'),
      'LEAVE_APPLIED',
      'LEAVE',
      v_row.id,
      'New Leave Request',
      v_staff.full_name || ' (' || v_staff.employee_code || ') applied for ' || v_type || ' (' || v_duration || ') from ' || p_start_date || ' to ' || p_end_date || ' (' || case when v_duration = 'HOURLY' then coalesce(v_hours, 0)::text || ' hr(s)' else v_days::text || ' day(s)' end || '). Reason: ' || v_reason
      || case when v_handover_summary <> '' then ' | Handover Tasks: ' || v_handover_summary else '' end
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
      public.jwt_email(),
      coalesce(public.my_role(), 'STAFF'),
      'LEAVE_APPLIED',
      'LEAVE',
      v_row.id,
      'Leave Request Submitted',
      'Your ' || v_type || ' (' || v_duration || ') request from ' || p_start_date || ' to ' || p_end_date || ' (' || case when v_duration = 'HOURLY' then coalesce(v_hours, 0)::text || ' hr(s)' else v_days::text || ' day(s)' end || ') has been submitted and sent to HR for review.'
      || case when v_handover_summary <> '' then ' Handover assigned to: ' || v_handover_summary else '' end
    );
  end loop;

  return v_row;
end;
$$;

revoke all on function public.apply_leave(text, date, date, text, text, text, jsonb, numeric) from public, anon;
grant execute on function public.apply_leave(text, date, date, text, text, text, jsonb, numeric) to authenticated;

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
  v_stage text;
  v_cl_allow numeric := 1;
  v_el_allow numeric := 1;
  v_cl_days numeric := 0;
  v_el_days numeric := 0;
  v_hourly_count integer := 0;
  v_actor_email text := coalesce(nullif(public.jwt_email(), ''), 'SYSTEM');
  v_staff_profile record;
  v_hr_profile record;
  v_ceo_profile record;
  v_period_status text;
  v_early_rate numeric(10,2);
  v_pr public.payroll_records;
  v_new_early_hrs numeric(6,2);
  v_new_early_ded numeric(12,2);
  v_new_tot_ded numeric(12,2);
  v_new_net numeric(12,2);
begin
  if not public.is_management() then
    raise exception 'Only HR or Super Admin can review leave requests.';
  end if;
  if p_decision not in ('APPROVE', 'REJECT') then
    raise exception 'Invalid review decision.';
  end if;

  select * into v_row from public.leave_requests where id = p_request_id for update;
  if not found then raise exception 'Leave request not found.'; end if;
  if v_row.status not in ('PENDING', 'HR_APPROVED') then
    raise exception 'This request is already %.', v_row.status;
  end if;
  if v_row.staff_id = public.my_staff_id() then
    raise exception 'You cannot review your own leave request.';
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
  if not found then raise exception 'Staff member not found.'; end if;

  if p_decision = 'REJECT' then
    if length(btrim(coalesce(p_note, ''))) = 0 then
      raise exception 'A rejection note is required.';
    end if;

    if v_stage = 'HR' then
      update public.leave_requests
      set status = 'REJECTED',
          hr_reviewed_by = v_actor_email,
          hr_reviewed_at = now(),
          hr_review_note = btrim(p_note),
          reviewed_by = v_actor_email,
          reviewed_at = now(),
          review_note = btrim(p_note),
          updated_at = now()
      where id = p_request_id
      returning * into v_row;
    else
      update public.leave_requests
      set status = 'REJECTED',
          ceo_reviewed_by = v_actor_email,
          ceo_reviewed_at = now(),
          ceo_review_note = btrim(p_note),
          reviewed_by = v_actor_email,
          reviewed_at = now(),
          review_note = btrim(p_note),
          updated_at = now()
      where id = p_request_id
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
        'LEAVE_REJECTED',
        'LEAVE',
        v_row.id,
        'Leave Request Rejected',
        'Your ' || v_row.leave_type || ' request from ' || v_row.start_date || ' to ' || v_row.end_date || ' was rejected at ' || v_stage || ' stage. Reason: ' || btrim(p_note)
      );
    end loop;

    for v_hr_profile in
      select p.id, p.email from public.profiles p
      join public.user_roles ur on lower(ur.email) = lower(p.email)
      where ur.role in ('HR', 'SUPER_ADMIN') and p.is_active
    loop
      perform public.create_notification(
        v_hr_profile.id,
        v_hr_profile.email,
        auth.uid(),
        v_actor_email,
        coalesce(public.my_role(), v_stage),
        'LEAVE_REJECTED',
        'LEAVE',
        v_row.id,
        'Leave Rejected by ' || v_stage,
        v_staff.full_name || ' (' || v_staff.employee_code || ') ' || v_row.leave_type || ' from ' || v_row.start_date || ' to ' || v_row.end_date || ' was rejected by ' || v_stage || '. Reason: ' || btrim(p_note)
      );
    end loop;

    insert into public.audit_logs (actor_uid, actor_email, actor_role, action, entity_type, entity_id, details)
    values (
      coalesce(auth.uid()::text, 'SYSTEM'), v_actor_email, coalesce(public.my_role(), 'HR'),
      'REJECT_LEAVE', 'LEAVE', v_row.id,
      jsonb_build_object('staffId', v_row.staff_id, 'stage', v_stage, 'type', v_row.leave_type, 'note', p_note)::text
    );
    return v_row;
  end if;

  -- APPROVE branch
  perform pg_advisory_xact_lock(hashtext(v_row.staff_id || ':' || v_row.leave_month)::bigint);

  if coalesce(v_row.leave_duration, 'FULL_DAY') = 'HOURLY' then
    select count(*) into v_hourly_count
    from public.leave_requests lr
    where lr.staff_id = v_row.staff_id
      and lr.leave_month = v_row.leave_month
      and lr.leave_duration = 'HOURLY'
      and lr.status in ('PENDING', 'HR_APPROVED', 'APPROVED')
      and lr.id <> v_row.id;
    if v_hourly_count >= 4 then
      raise exception 'Cannot approve: monthly hourly leave limit (4 per month) exceeded for %.', v_row.leave_month;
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
      coalesce(sum(lr.days) filter (where lr.leave_type = 'CL'), 0),
      coalesce(sum(lr.days) filter (where lr.leave_type = 'EL'), 0)
      into v_cl_days, v_el_days
    from public.leave_requests lr
    where lr.staff_id = v_row.staff_id
      and lr.leave_month = v_row.leave_month
      and lr.status in ('PENDING', 'HR_APPROVED', 'APPROVED')
      and lr.id <> v_row.id;

    if v_row.leave_type = 'CL' then v_cl_days := v_cl_days + v_row.days; end if;
    if v_row.leave_type = 'EL' then v_el_days := v_el_days + v_row.days; end if;

    if v_row.leave_type = 'EL' and v_el_days > v_el_allow then
      raise exception 'Cannot approve: EL % day(s) would exceed the % allowed for %.', v_el_days, v_el_allow, v_row.leave_month;
    end if;
    if v_row.leave_type in ('CL', 'EL') and (v_cl_days + least(v_el_days, v_el_allow)) > v_cl_allow then
      raise exception 'Cannot approve: CL % + EL % exceeds the % day CL allowance for %.',
        v_cl_days, least(v_el_days, v_el_allow), v_cl_allow, v_row.leave_month;
    end if;
  end if;

  if v_stage = 'HR' then
    update public.leave_requests
    set status = 'HR_APPROVED',
        hr_reviewed_by = v_actor_email,
        hr_reviewed_at = now(),
        hr_review_note = nullif(btrim(coalesce(p_note, '')), ''),
        reviewed_by = v_actor_email,
        reviewed_at = now(),
        review_note = nullif(btrim(coalesce(p_note, '')), ''),
        updated_at = now()
    where id = p_request_id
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
        'LEAVE_HR_APPROVED',
        'LEAVE',
        v_row.id,
        'Leave Approved by HR',
        'Your ' || v_row.leave_type || ' request from ' || v_row.start_date || ' to ' || v_row.end_date || ' has been approved by HR and forwarded to CEO for final approval.'
      );
    end loop;

    for v_ceo_profile in
      select p.id, p.email from public.profiles p
      join public.user_roles ur on lower(ur.email) = lower(p.email)
      where ur.role = 'SUPER_ADMIN' and p.is_active
    loop
      perform public.create_notification(
        v_ceo_profile.id,
        v_ceo_profile.email,
        auth.uid(),
        v_actor_email,
        'HR',
        'LEAVE_HR_APPROVED',
        'LEAVE',
        v_row.id,
        'Leave Awaiting Final Approval',
        v_staff.full_name || ' (' || v_staff.employee_code || ') ' || v_row.leave_type || ' from ' || v_row.start_date || ' to ' || v_row.end_date || ' approved by HR. Awaiting your final approval.'
      );
    end loop;

    for v_hr_profile in
      select p.id, p.email from public.profiles p
      join public.user_roles ur on lower(ur.email) = lower(p.email)
      where ur.role = 'HR' and p.is_active
    loop
      perform public.create_notification(
        v_hr_profile.id,
        v_hr_profile.email,
        auth.uid(),
        v_actor_email,
        'HR',
        'LEAVE_HR_APPROVED',
        'LEAVE',
        v_row.id,
        'Leave Forwarded to CEO',
        v_staff.full_name || ' (' || v_staff.employee_code || ') ' || v_row.leave_type || ' from ' || v_row.start_date || ' to ' || v_row.end_date || ' was approved by HR and forwarded to CEO for final approval.'
      );
    end loop;

    insert into public.audit_logs (actor_uid, actor_email, actor_role, action, entity_type, entity_id, details)
    values (
      coalesce(auth.uid()::text, 'SYSTEM'), v_actor_email, 'HR',
      'HR_APPROVE_LEAVE', 'LEAVE', v_row.id,
      jsonb_build_object('staffId', v_row.staff_id, 'type', v_row.leave_type, 'days', v_row.days, 'hours', v_row.leave_hours)::text
    );
    return v_row;
  end if;

  -- Stage = CEO -> Final Approval
  update public.leave_requests
  set status = 'APPROVED',
      ceo_reviewed_by = v_actor_email,
      ceo_reviewed_at = now(),
      ceo_review_note = nullif(btrim(coalesce(p_note, '')), ''),
      reviewed_by = v_actor_email,
      reviewed_at = now(),
      review_note = coalesce(nullif(btrim(coalesce(p_note, '')), ''), v_row.hr_review_note),
      updated_at = now()
  where id = p_request_id
  returning * into v_row;

  -- Sync approved HOURLY leave into open payroll_records.early_leave_hours
  if coalesce(v_row.leave_duration, 'FULL_DAY') = 'HOURLY' and coalesce(v_row.leave_hours, 0) > 0 then
    select status into v_period_status
    from public.payroll_periods
    where id = v_row.leave_month;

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
      where period_id = v_row.leave_month
        and staff_id = v_row.staff_id
      for update;

      if found then
        v_new_early_hrs := coalesce(v_pr.early_leave_hours, 0) + v_row.leave_hours;
        v_new_early_ded := round(v_new_early_hrs * v_early_rate, 2);
        v_new_tot_ded := round(
          coalesce(v_pr.lwp_deduction, 0) +
          coalesce(v_pr.excess_cl_deduction, 0) +
          coalesce(v_pr.extra_el_deduction, 0) +
          coalesce(v_pr.late_deduction, 0) +
          coalesce(v_pr.extra_break_deduction, 0) +
          v_new_early_ded,
          2
        );
        v_new_net := greatest(0, round(coalesce(v_pr.gross_earnings, 0) - v_new_tot_ded, 2));

        update public.payroll_records
        set early_leave_hours = v_new_early_hrs,
            early_leave_deduction = v_new_early_ded,
            total_deductions = v_new_tot_ded,
            net_salary = v_new_net,
            updated_at = now()
        where period_id = v_row.leave_month
          and staff_id = v_row.staff_id;
      end if;
    end if;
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
      'SUPER_ADMIN',
      'LEAVE_CEO_APPROVED',
      'LEAVE',
      v_row.id,
      'Leave Final Approved',
      'Your ' || v_row.leave_type || ' request from ' || v_row.start_date || ' to ' || v_row.end_date || ' has received final approval from CEO.'
    );
  end loop;

  for v_hr_profile in
    select p.id, p.email from public.profiles p
    join public.user_roles ur on lower(ur.email) = lower(p.email)
    where ur.role in ('HR', 'SUPER_ADMIN') and p.is_active
  loop
    perform public.create_notification(
      v_hr_profile.id,
      v_hr_profile.email,
      auth.uid(),
      v_actor_email,
      'SUPER_ADMIN',
      'LEAVE_CEO_APPROVED',
      'LEAVE',
      v_row.id,
      'Leave Final Approved by CEO',
      v_staff.full_name || ' (' || v_staff.employee_code || ') ' || v_row.leave_type || ' from ' || v_row.start_date || ' to ' || v_row.end_date || ' has been final approved by CEO.'
    );
  end loop;

  insert into public.audit_logs (actor_uid, actor_email, actor_role, action, entity_type, entity_id, details)
  values (
    coalesce(auth.uid()::text, 'SYSTEM'), v_actor_email, 'SUPER_ADMIN',
    'CEO_APPROVE_LEAVE', 'LEAVE', v_row.id,
    jsonb_build_object('staffId', v_row.staff_id, 'type', v_row.leave_type, 'days', v_row.days, 'hours', v_row.leave_hours)::text
  );

  return v_row;
end;
$$;
