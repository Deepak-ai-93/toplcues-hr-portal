-- 2027-01-01: Independent CL (1/month) & EL (1/month) monthly quotas +
-- atomic multi-segment leave submission RPC.
-- Example 1 (today 1 Jan morning, apply 1-3 Jan): 1 EL (1 Jan) + 1 CL (2 Jan) + 1 LWP (3 Jan).
-- Example 2 (today 1 Jan, advance 5-6 Jan): 1 CL (5 Jan) + 1 LWP (6 Jan).
-- CL and EL quotas are tracked independently; EL is only used on short-notice days,
-- CL is used on advance future days when CL quota remains, and excess days become LWP.

-- ---------------------------------------------------------------------------
-- 1. apply_leave: independent CL & EL monthly limits
-- ---------------------------------------------------------------------------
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

    -- Independent monthly quotas: CL checked against cl_allowed_per_month,
    -- EL checked against el_allowed_within_cl.
    if v_type = 'CL' and (v_cl_used + v_days) > v_cl_allow then
      raise exception 'CL limit exceeded: % of % day(s) already used/pending in %.', v_cl_used, v_cl_allow, v_month;
    end if;

    if v_type = 'EL' and (v_el_used + v_days) > v_el_allow then
      raise exception 'EL limit exceeded: % of % day(s) already used/pending in %.', v_el_used, v_el_allow, v_month;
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

-- ---------------------------------------------------------------------------
-- 2. apply_leave_segments: atomic multi-segment submission (all or nothing)
-- ---------------------------------------------------------------------------
create or replace function public.apply_leave_segments(
  p_segments jsonb,
  p_staff_id text default null,
  p_handovers jsonb default '[]'::jsonb
)
returns setof public.leave_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item jsonb;
  v_created public.leave_requests;
begin
  if p_segments is null or jsonb_typeof(p_segments) <> 'array' or jsonb_array_length(p_segments) = 0 then
    raise exception 'At least one leave segment is required.';
  end if;

  for v_item in select * from jsonb_array_elements(p_segments)
  loop
    v_created := public.apply_leave(
      p_leave_type := coalesce(v_item->>'leave_type', ''),
      p_start_date := (v_item->>'start_date')::date,
      p_end_date := (v_item->>'end_date')::date,
      p_reason := coalesce(v_item->>'reason', ''),
      p_staff_id := p_staff_id,
      p_leave_duration := coalesce(nullif(v_item->>'leave_duration', ''), 'FULL_DAY'),
      p_handovers := p_handovers,
      p_leave_hours := case
        when (v_item ? 'leave_hours') and nullif(v_item->>'leave_hours', '') is not null
          then (v_item->>'leave_hours')::numeric
        else null
      end
    );
    return next v_created;
  end loop;
end;
$$;

revoke all on function public.apply_leave_segments(jsonb, text, jsonb) from public, anon;
grant execute on function public.apply_leave_segments(jsonb, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. update_leave_record: independent CL & EL monthly limits
-- ---------------------------------------------------------------------------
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

  select count(*) into v_overlap
  from public.leave_requests lr
  where lr.staff_id = v_old.staff_id
    and lr.id <> v_old.id
    and lr.status in ('PENDING', 'HR_APPROVED', 'APPROVED')
    and daterange(lr.start_date, lr.end_date, '[]') && daterange(p_start_date, p_end_date, '[]');

  if v_overlap > 0 then
    raise exception 'Leave dates overlap with an existing pending or approved leave request.';
  end if;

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

      -- Independent monthly quotas for CL and EL
      if v_type = 'CL' and (v_cl_used + v_days) > v_cl_allow then
        raise exception 'CL limit exceeded: % of % day(s) already used/pending in %.', v_cl_used, v_cl_allow, v_month;
      end if;
      if v_type = 'EL' and (v_el_used + v_days) > v_el_allow then
        raise exception 'EL limit exceeded: % of % day(s) already used/pending in %.', v_el_used, v_el_allow, v_month;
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
