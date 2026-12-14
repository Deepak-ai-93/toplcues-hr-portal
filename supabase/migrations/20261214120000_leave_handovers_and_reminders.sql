-- Leave Handover Tasks: multi-staff assignment on leave application,
-- full handover visibility for assignees/HR/CEO, acknowledgement, and reminder follow-ups.

-- 1. Create leave_handovers table
create table if not exists public.leave_handovers (
  id text primary key default ('LHO-' || replace(gen_random_uuid()::text, '-', '')),
  leave_request_id text not null references public.leave_requests(id) on delete cascade,
  assignee_staff_id text not null references public.staff(id),
  task_summary text not null,
  status text not null default 'ASSIGNED' check (status in ('ASSIGNED', 'ACKNOWLEDGED', 'COMPLETED', 'CANCELLED')),
  acknowledged_at timestamptz,
  completed_at timestamptz,
  reminder_sent_at timestamptz,
  followup_sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (leave_request_id, assignee_staff_id)
);

create index if not exists idx_leave_handovers_assignee_status
  on public.leave_handovers (assignee_staff_id, status);

create index if not exists idx_leave_handovers_request
  on public.leave_handovers (leave_request_id);

alter table public.leave_handovers enable row level security;

drop policy if exists leave_handovers_select on public.leave_handovers;
create policy leave_handovers_select on public.leave_handovers
  for select to authenticated
  using (
    public.is_management()
    or assignee_staff_id = public.my_staff_id()
    or exists (
      select 1 from public.leave_requests lr
      where lr.id = leave_request_id
        and lr.staff_id = public.my_staff_id()
    )
  );

drop policy if exists leave_handovers_update_assignee on public.leave_handovers;
create policy leave_handovers_update_assignee on public.leave_handovers
  for update to authenticated
  using (
    public.is_management()
    or assignee_staff_id = public.my_staff_id()
  )
  with check (
    public.is_management()
    or assignee_staff_id = public.my_staff_id()
  );

-- 2. Safe colleague directory RPC for staff handover dropdown (no salary/bank PII)
create or replace function public.list_active_colleagues()
returns table (
  id text,
  employee_code text,
  full_name text,
  department text,
  designation text
)
language sql
security definer
set search_path = public
as $$
  select s.id, s.employee_code, s.full_name, s.department, s.designation
  from public.staff s
  where s.status = 'Active'
  order by s.full_name asc;
$$;

revoke all on function public.list_active_colleagues() from public, anon;
grant execute on function public.list_active_colleagues() to authenticated;

-- 3. Update apply_leave to accept p_handovers jsonb and notify assignees + HR + CEO
drop function if exists public.apply_leave(text, date, date, text, text, text);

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
      'handoverCount', coalesce(jsonb_array_length(p_handovers), 0)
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

-- 4. RPC for assigned staff to acknowledge or complete a handover task
create or replace function public.acknowledge_leave_handover(
  p_handover_id text,
  p_status text default 'ACKNOWLEDGED'
)
returns public.leave_handovers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_handover public.leave_handovers;
  v_leave public.leave_requests;
  v_applicant public.staff;
  v_assignee public.staff;
  v_next_status text := upper(btrim(coalesce(p_status, 'ACKNOWLEDGED')));
  v_actor_email text := coalesce(nullif(public.jwt_email(), ''), 'SYSTEM');
  v_target_profile record;
begin
  if auth.uid() is null then
    raise exception 'Authentication required.';
  end if;
  if v_next_status not in ('ACKNOWLEDGED', 'COMPLETED') then
    raise exception 'Invalid handover status.';
  end if;

  select * into v_handover from public.leave_handovers where id = p_handover_id for update;
  if not found then
    raise exception 'Handover task not found.';
  end if;
  if not (public.is_management() or v_handover.assignee_staff_id = public.my_staff_id()) then
    raise exception 'Only the assigned staff member or management can update this handover.';
  end if;
  if v_handover.status = 'CANCELLED' then
    raise exception 'This handover task has been cancelled.';
  end if;

  update public.leave_handovers
  set status = v_next_status,
      acknowledged_at = case
        when acknowledged_at is null and v_next_status in ('ACKNOWLEDGED', 'COMPLETED') then now()
        else acknowledged_at
      end,
      completed_at = case
        when v_next_status = 'COMPLETED' then now()
        else completed_at
      end,
      updated_at = now()
  where id = p_handover_id
  returning * into v_handover;

  select * into v_leave from public.leave_requests where id = v_handover.leave_request_id;
  select * into v_applicant from public.staff where id = v_leave.staff_id;
  select * into v_assignee from public.staff where id = v_handover.assignee_staff_id;

  -- Notify applicant, HR, and CEO
  for v_target_profile in
    select distinct p.id, p.email
    from public.profiles p
    left join public.user_roles ur on lower(ur.email) = lower(p.email)
    where p.is_active
      and p.id is distinct from auth.uid()
      and (
        ur.role in ('HR', 'SUPER_ADMIN')
        or p.staff_id = v_applicant.id
        or lower(p.email) = lower(v_applicant.google_email)
      )
  loop
    perform public.create_notification(
      v_target_profile.id,
      v_target_profile.email,
      auth.uid(),
      v_actor_email,
      coalesce(public.my_role(), 'STAFF'),
      'LEAVE_HANDOVER_' || v_next_status,
      'LEAVE',
      v_leave.id,
      'Handover Task ' || initcap(lower(v_next_status)),
      v_assignee.full_name || ' (' || v_assignee.employee_code || ') marked the handover task for ' || v_applicant.full_name || '''s leave (' || v_leave.start_date || ' to ' || v_leave.end_date || ') as ' || v_next_status || '. Task: ' || v_handover.task_summary
    );
  end loop;

  return v_handover;
end;
$$;

revoke all on function public.acknowledge_leave_handover(text, text) from public, anon;
grant execute on function public.acknowledge_leave_handover(text, text) to authenticated;

-- 5. RPC to dispatch leave handover reminders & post-leave follow-ups
create or replace function public.dispatch_leave_handover_reminders()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tz text := 'Asia/Kolkata';
  v_today date;
  v_rec record;
  v_profile record;
  v_count integer := 0;
begin
  if auth.uid() is not null and not public.is_management() then
    raise exception 'Only HR or Super Admin can dispatch leave handover reminders.';
  end if;

  select coalesce(nullif(company_timezone, ''), 'Asia/Kolkata')
  into v_tz
  from public.company_settings
  where id = 'main'
  limit 1;

  v_today := (now() at time zone v_tz)::date;

  -- A) Pre-leave / active-leave reminder (1 day before or during leave)
  for v_rec in
    select
      h.id as handover_id,
      h.task_summary,
      h.status as handover_status,
      lr.id as leave_id,
      lr.start_date,
      lr.end_date,
      lr.leave_type,
      app.id as applicant_id,
      app.full_name as applicant_name,
      app.employee_code as applicant_code,
      asg.id as assignee_id,
      asg.full_name as assignee_name,
      asg.employee_code as assignee_code,
      asg.google_email as assignee_email,
      asg.personal_email as assignee_personal_email
    from public.leave_handovers h
    join public.leave_requests lr on lr.id = h.leave_request_id
    join public.staff app on app.id = lr.staff_id
    join public.staff asg on asg.id = h.assignee_staff_id
    where lr.status = 'APPROVED'
      and h.status in ('ASSIGNED', 'ACKNOWLEDGED')
      and h.reminder_sent_at is null
      and lr.start_date <= (v_today + 1)
      and lr.end_date >= v_today
  loop
    for v_profile in
      select p.id, p.email
      from public.profiles p
      where p.is_active
        and (
          p.staff_id = v_rec.assignee_id
          or lower(p.email) = lower(v_rec.assignee_email)
          or (
            lower(v_rec.assignee_email) = 'dbagada910@gmail.com'
            and lower(p.email) = lower(coalesce(v_rec.assignee_personal_email, ''))
          )
        )
    loop
      perform public.create_notification(
        v_profile.id,
        v_profile.email,
        auth.uid(),
        coalesce(nullif(public.jwt_email(), ''), 'SYSTEM'),
        coalesce(public.my_role(), 'SUPER_ADMIN'),
        'LEAVE_HANDOVER_REMINDER',
        'LEAVE',
        v_rec.leave_id,
        'Reminder: Leave Handover Task Active',
        'Reminder: ' || v_rec.applicant_name || ' (' || v_rec.applicant_code || ') is on approved ' || v_rec.leave_type || ' (' || v_rec.start_date || ' to ' || v_rec.end_date || '). Your assigned handover task: ' || v_rec.task_summary
      );
      v_count := v_count + 1;
    end loop;

    -- Alert HR & CEO if still unacknowledged
    if v_rec.handover_status = 'ASSIGNED' then
      for v_profile in
        select p.id, p.email
        from public.profiles p
        join public.user_roles ur on lower(ur.email) = lower(p.email)
        where ur.role in ('HR', 'SUPER_ADMIN')
          and p.is_active
      loop
        perform public.create_notification(
          v_profile.id,
          v_profile.email,
          auth.uid(),
          coalesce(nullif(public.jwt_email(), ''), 'SYSTEM'),
          coalesce(public.my_role(), 'SUPER_ADMIN'),
          'LEAVE_HANDOVER_REMINDER',
          'LEAVE',
          v_rec.leave_id,
          'Follow-Up: Unacknowledged Leave Handover',
          v_rec.assignee_name || ' (' || v_rec.assignee_code || ') has not yet acknowledged the handover task for ' || v_rec.applicant_name || '''s leave (' || v_rec.start_date || ' to ' || v_rec.end_date || '). Task: ' || v_rec.task_summary
        );
      end loop;
    end if;

    update public.leave_handovers
    set reminder_sent_at = now(), updated_at = now()
    where id = v_rec.handover_id;
  end loop;

  -- B) Post-leave return-to-work handback follow-up
  for v_rec in
    select
      h.id as handover_id,
      h.task_summary,
      lr.id as leave_id,
      lr.start_date,
      lr.end_date,
      app.id as applicant_id,
      app.full_name as applicant_name,
      app.google_email as applicant_email,
      asg.id as assignee_id,
      asg.full_name as assignee_name,
      asg.google_email as assignee_email
    from public.leave_handovers h
    join public.leave_requests lr on lr.id = h.leave_request_id
    join public.staff app on app.id = lr.staff_id
    join public.staff asg on asg.id = h.assignee_staff_id
    where lr.status = 'APPROVED'
      and h.status in ('ASSIGNED', 'ACKNOWLEDGED')
      and h.followup_sent_at is null
      and lr.end_date < v_today
  loop
    for v_profile in
      select distinct p.id, p.email
      from public.profiles p
      where p.is_active
        and (
          p.staff_id in (v_rec.applicant_id, v_rec.assignee_id)
          or lower(p.email) in (lower(v_rec.applicant_email), lower(v_rec.assignee_email))
        )
    loop
      perform public.create_notification(
        v_profile.id,
        v_profile.email,
        auth.uid(),
        coalesce(nullif(public.jwt_email(), ''), 'SYSTEM'),
        coalesce(public.my_role(), 'SUPER_ADMIN'),
        'LEAVE_HANDOVER_FOLLOWUP',
        'LEAVE',
        v_rec.leave_id,
        'Follow-Up: Confirm Leave Handover Completion',
        'Leave period (' || v_rec.start_date || ' to ' || v_rec.end_date || ') for ' || v_rec.applicant_name || ' has ended. Please confirm completion/handback of the task assigned to ' || v_rec.assignee_name || ': ' || v_rec.task_summary
      );
      v_count := v_count + 1;
    end loop;

    update public.leave_handovers
    set followup_sent_at = now(), updated_at = now()
    where id = v_rec.handover_id;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.dispatch_leave_handover_reminders() from public, anon;
grant execute on function public.dispatch_leave_handover_reminders() to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'leave_handovers'
    ) then
      alter publication supabase_realtime add table public.leave_handovers;
    end if;
  end if;
end
$$;

-- 6. Sync handover status & notify assignees when leave request is Approved / Rejected / Cancelled
create or replace function public.sync_leave_handovers_on_status_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_applicant public.staff;
  v_rec record;
  v_profile record;
  v_title text;
  v_msg text;
begin
  if new.status is not distinct from old.status then
    return new;
  end if;

  if new.status not in ('APPROVED', 'REJECTED', 'CANCELLED') then
    return new;
  end if;

  select * into v_applicant from public.staff where id = new.staff_id;

  if new.status in ('REJECTED', 'CANCELLED') then
    for v_rec in
      select h.id, h.task_summary, asg.id as assignee_id, asg.google_email, asg.personal_email
      from public.leave_handovers h
      join public.staff asg on asg.id = h.assignee_staff_id
      where h.leave_request_id = new.id
        and h.status in ('ASSIGNED', 'ACKNOWLEDGED')
    loop
      update public.leave_handovers
      set status = 'CANCELLED', updated_at = now()
      where id = v_rec.id;

      v_title := 'Leave Handover Cancelled (' || initcap(lower(new.status)) || ')';
      v_msg := coalesce(v_applicant.full_name, new.staff_id) || '''s ' || new.leave_type || ' request (' || new.start_date || ' to ' || new.end_date || ') was ' || lower(new.status) || '. Your handover task is no longer needed: ' || v_rec.task_summary;

      for v_profile in
        select p.id, p.email
        from public.profiles p
        where p.is_active
          and (
            p.staff_id = v_rec.assignee_id
            or lower(p.email) = lower(v_rec.google_email)
            or (
              lower(v_rec.google_email) = 'dbagada910@gmail.com'
              and lower(p.email) = lower(coalesce(v_rec.personal_email, ''))
            )
          )
      loop
        perform public.create_notification(
          v_profile.id,
          v_profile.email,
          auth.uid(),
          coalesce(nullif(public.jwt_email(), ''), 'SYSTEM'),
          coalesce(public.my_role(), 'SYSTEM'),
          'LEAVE_HANDOVER_CANCELLED',
          'LEAVE',
          new.id,
          v_title,
          v_msg
        );
      end loop;
    end loop;
  elsif new.status = 'APPROVED' then
    for v_rec in
      select h.id, h.task_summary, asg.id as assignee_id, asg.google_email, asg.personal_email
      from public.leave_handovers h
      join public.staff asg on asg.id = h.assignee_staff_id
      where h.leave_request_id = new.id
        and h.status in ('ASSIGNED', 'ACKNOWLEDGED')
    loop
      v_title := 'Leave Approved – Handover Task Confirmed';
      v_msg := coalesce(v_applicant.full_name, new.staff_id) || '''s ' || new.leave_type || ' (' || new.start_date || ' to ' || new.end_date || ') has been final approved by CEO. Please cover your assigned handover task: ' || v_rec.task_summary;

      for v_profile in
        select p.id, p.email
        from public.profiles p
        where p.is_active
          and (
            p.staff_id = v_rec.assignee_id
            or lower(p.email) = lower(v_rec.google_email)
            or (
              lower(v_rec.google_email) = 'dbagada910@gmail.com'
              and lower(p.email) = lower(coalesce(v_rec.personal_email, ''))
            )
          )
      loop
        perform public.create_notification(
          v_profile.id,
          v_profile.email,
          auth.uid(),
          coalesce(nullif(public.jwt_email(), ''), 'SYSTEM'),
          coalesce(public.my_role(), 'SUPER_ADMIN'),
          'LEAVE_HANDOVER_CONFIRMED',
          'LEAVE',
          new.id,
          v_title,
          v_msg
        );
      end loop;
    end loop;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_sync_leave_handovers_on_status on public.leave_requests;
create trigger trg_sync_leave_handovers_on_status
  after update of status on public.leave_requests
  for each row
  execute function public.sync_leave_handovers_on_status_change();
