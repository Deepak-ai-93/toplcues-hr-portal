-- 1. Allow dbagada910@gmail.com's personal email (deeepakbagada25@gmail.com) to read the same
--    staff record via RLS on public.staff.
drop policy if exists staff_select on public.staff;
create policy staff_select on public.staff
  for select to authenticated
  using (
    public.is_management()
    or lower(google_email) = public.jwt_email()
    or (
      lower(google_email) = 'dbagada910@gmail.com'
      and lower(coalesce(personal_email, '')) = public.jwt_email()
    )
  );

-- 2. Update review_leave so notifications for dbagada910@gmail.com also reach his personal email profile.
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
  v_allow_short_notice_el boolean := false;
  v_actor_email text := coalesce(nullif(public.jwt_email(), ''), 'SYSTEM');
  v_staff_profile record;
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

    if v_stage = 'CEO' then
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
          'SUPER_ADMIN',
          'LEAVE_REJECTED',
          'LEAVE',
          v_row.id,
          'Leave Rejected by CEO',
          v_staff.full_name || ' (' || v_staff.employee_code || ') ' || v_row.leave_type || ' from ' || v_row.start_date || ' to ' || v_row.end_date || ' was rejected by CEO. Reason: ' || btrim(p_note)
        );
      end loop;
    end if;

    insert into public.audit_logs (actor_uid, actor_email, actor_role, action, entity_type, entity_id, details)
    values (
      coalesce(auth.uid()::text, 'SYSTEM'), v_actor_email, coalesce(public.my_role(), 'HR'),
      'REJECT_LEAVE', 'LEAVE', v_row.id,
      jsonb_build_object('staffId', v_row.staff_id, 'stage', v_stage, 'type', v_row.leave_type, 'note', p_note)::text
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
    and lr.status in ('PENDING', 'HR_APPROVED', 'APPROVED')
    and lr.id <> v_row.id;

  if v_row.leave_type = 'CL' then v_cl_days := v_cl_days + v_row.days; end if;
  if v_row.leave_type = 'EL' then v_el_days := v_el_days + v_row.days; end if;

  v_allow_short_notice_el := (coalesce(v_row.cutoff_applied, false) and v_row.leave_type = 'EL');

  if not v_allow_short_notice_el then
    if v_el_days > v_el_allow then
      raise exception 'Cannot approve: EL % day(s) would exceed the % allowed for %.', v_el_days, v_el_allow, v_row.leave_month;
    end if;
    if v_cl_days + least(v_el_days, v_el_allow) > v_cl_allow then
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

    insert into public.audit_logs (actor_uid, actor_email, actor_role, action, entity_type, entity_id, details)
    values (
      coalesce(auth.uid()::text, 'SYSTEM'), v_actor_email, 'HR',
      'HR_APPROVE_LEAVE', 'LEAVE', v_row.id,
      jsonb_build_object('staffId', v_row.staff_id, 'type', v_row.leave_type, 'days', v_row.days)::text
    );
    return v_row;
  end if;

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
    where ur.role = 'HR' and p.is_active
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
    jsonb_build_object('staffId', v_row.staff_id, 'type', v_row.leave_type, 'days', v_row.days)::text
  );

  return v_row;
end;
$$;
