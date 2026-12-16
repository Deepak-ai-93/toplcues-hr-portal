-- Fix leave handover failures on leave apply, acknowledgement, reminders, and status sync:
-- 20261214120000_leave_handovers_and_reminders.sql introduced LEAVE_HANDOVER_* notification
-- types without updating public.notifications.notifications_type_check, causing apply_leave
-- (with handovers), acknowledge_leave_handover, dispatch_leave_handover_reminders, and
-- sync_leave_handovers_on_status_change to fail with a check constraint violation.

-- 1. Extend notifications_type_check to allow all LEAVE_HANDOVER_* notification types
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications
  add constraint notifications_type_check check (type in (
    'LEAVE_APPLIED', 'LEAVE_HR_APPROVED', 'LEAVE_CEO_APPROVED', 'LEAVE_APPROVED', 'LEAVE_REJECTED', 'LEAVE_CANCELLED',
    'LEAVE_HANDOVER_ASSIGNED', 'LEAVE_HANDOVER_ACKNOWLEDGED', 'LEAVE_HANDOVER_COMPLETED',
    'LEAVE_HANDOVER_REMINDER', 'LEAVE_HANDOVER_FOLLOWUP', 'LEAVE_HANDOVER_CANCELLED', 'LEAVE_HANDOVER_CONFIRMED',
    'RESIGNATION_SUBMITTED', 'RESIGNATION_HR_APPROVED', 'RESIGNATION_CEO_APPROVED', 'RESIGNATION_REJECTED',
    'SALARY_SLIP_SENT', 'SALARY_REVISED', 'OFFER_LETTER_UPLOADED',
    'POINT_ADJUSTED', 'SALARY_REVISION_CREATED', 'SALARY_REVISION_APPROVED', 'SALARY_REVISION_REJECTED',
    'EXPENSE_SUBMITTED', 'EXPENSE_APPROVED', 'EXPENSE_REJECTED',
    'BANK_CHANGE_SUBMITTED', 'BANK_CHANGE_APPROVED', 'BANK_CHANGE_REJECTED',
    'TERMS_PUBLISHED', 'RULES_UPDATED'
  ));

-- 2. Drop any legacy 5-arg overload of apply_leave and harden p_handovers jsonb handling
drop function if exists public.apply_leave(text, date, date, text, text);

create or replace function public.apply_leave(
  p_leave_type text,
  p_start_date date,
  p_end_date date,
  p_reason text,
  p_staff_id text default null,
  p_leave_duration text default 'FULL_DAY',
  p_handovers jsonb default '[]'::jsonb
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
  v_cl_allow numeric := 1;
  v_el_allow numeric := 1;
  v_cl_used numeric := 0;
  v_el_used numeric := 0;
  v_overlap_count integer := 0;
  v_tz text := 'Asia/Kolkata';
  v_cutoff time := '19:00:00'::time;
  v_el_only_enabled boolean := true;
  v_local_now timestamp;
  v_is_today boolean := false;
  v_is_next_day boolean := false;
  v_cutoff_hit boolean := false;
  v_allow_short_notice_el boolean := false;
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
  if v_duration not in ('FULL_DAY', 'FIRST_HALF', 'SECOND_HALF') then
    raise exception 'Invalid leave duration.';
  end if;
  if p_start_date is null or p_end_date is null or p_end_date < p_start_date then
    raise exception 'Invalid leave date range.';
  end if;
  if v_duration <> 'FULL_DAY' and p_start_date <> p_end_date then
    raise exception 'Half-day leave must be for a single date.';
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

  if v_duration = 'FIRST_HALF' then
    if v_cutoff_hit and not v_on_behalf then
      v_days := 1.0;
      v_type := 'EL';
      v_policy_outcome := 'FIRST_HALF_SHORT_NOTICE_FULL_EL';
    else
      v_days := 0.5;
    end if;
  elsif v_duration = 'SECOND_HALF' then
    v_days := 0.5;
  else
    v_days := (p_end_date - p_start_date + 1)::numeric(5,2);
    if v_cutoff_hit and not v_on_behalf and v_type <> 'EL' then
      raise exception 'Short-notice leave (same-day or after % cutoff) must be Emergency Leave (EL).', to_char(v_cutoff, 'HH24:MI');
    end if;
    if v_cutoff_hit then
      v_policy_outcome := 'EL_ONLY_AFTER_CUTOFF';
    end if;
  end if;

  v_allow_short_notice_el := (v_cutoff_hit and v_type = 'EL');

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

  select coalesce(cl_allowed_per_month, 1), coalesce(el_allowed_within_cl, 1)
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
    and status in ('PENDING', 'HR_APPROVED', 'APPROVED');

  if not v_allow_short_notice_el then
    if v_type = 'EL' and (v_el_used + v_days) > v_el_allow then
      raise exception 'EL limit exceeded: % of % day(s) already used/pending in %.', v_el_used, v_el_allow, v_month;
    end if;

    if v_type in ('CL', 'EL') then
      if (v_cl_used + case when v_type = 'CL' then v_days else 0 end)
         + least(v_el_used + case when v_type = 'EL' then v_days else 0 end, v_el_allow) > v_cl_allow then
        raise exception 'Monthly CL/EL allowance (%) exceeded for %.', v_cl_allow, v_month;
      end if;
    end if;
  end if;

  insert into public.leave_requests (
    staff_id, leave_type, leave_duration, start_date, end_date, days, leave_month, reason,
    status, applied_by_uid, applied_by_email, applied_on_behalf,
    submitted_at_utc, company_timezone, cutoff_applied, policy_outcome
  ) values (
    v_target_staff_id, v_type, v_duration, p_start_date, p_end_date, v_days, v_month, v_reason,
    'PENDING', auth.uid(), public.jwt_email(), v_on_behalf,
    now(), v_tz, v_cutoff_hit, v_policy_outcome
  )
  returning * into v_row;

  -- Process handover assignments (multi-staff)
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

      -- Notify assigned handover staff member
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
      'startDate', p_start_date,
      'endDate', p_end_date,
      'days', v_days,
      'policyOutcome', v_policy_outcome,
      'handoverCount', v_handover_count
    )::text
  );

  -- Notify HR and CEO (SUPER_ADMIN) with full handover details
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
      v_staff.full_name || ' (' || v_staff.employee_code || ') applied for ' || v_type || ' (' || v_duration || ') from ' || p_start_date || ' to ' || p_end_date || ' (' || v_days || ' day(s)). Reason: ' || v_reason
      || case when v_handover_summary <> '' then ' | Handover Tasks: ' || v_handover_summary else '' end
    );
  end loop;

  -- Notify Staff member (submission confirmation)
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
      'Your ' || v_type || ' (' || v_duration || ') request from ' || p_start_date || ' to ' || p_end_date || ' (' || v_days || ' day(s)) has been submitted and sent to HR for review.'
      || case when v_handover_summary <> '' then ' Handover assigned to: ' || v_handover_summary else '' end
    );
  end loop;

  return v_row;
end;
$$;

revoke all on function public.apply_leave(text, date, date, text, text, text, jsonb) from public, anon;
grant execute on function public.apply_leave(text, date, date, text, text, text, jsonb) to authenticated;
