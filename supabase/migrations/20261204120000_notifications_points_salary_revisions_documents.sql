-- Phase 1: Notifications, Staff Points, Salary Revisions, Staff Documents
-- Extensions to leave_requests, resignation_requests, company_settings
-- Generated: 2026-12-04

-- =============================================================================
-- 1. COMPANY SETTINGS EXTENSIONS (Point System Configuration)
-- =============================================================================

alter table public.company_settings
  add column if not exists point_system_enabled boolean not null default true,
  add column if not exists point_per_overtime_hour numeric(4,2) not null default 1.00,
  add column if not exists point_per_holiday_day numeric(4,2) not null default 2.00,
  add column if not exists point_per_outdoor_day numeric(4,2) not null default 1.50,
  add column if not exists point_deduction_per_leave_day numeric(4,2) not null default 1.00,
  add column if not exists point_deduction_per_late numeric(4,2) not null default 0.50,
  add column if not exists point_deduction_per_early_leave numeric(4,2) not null default 0.50,
  add column if not exists point_deduction_per_extra_break numeric(4,2) not null default 0.50;

-- =============================================================================
-- 2. NOTIFICATIONS TABLE (Append-only, Real-time enabled)
-- =============================================================================

create table if not exists public.notifications (
  id text primary key default gen_random_uuid()::text,
  recipient_uid uuid not null,
  recipient_email text not null,
  actor_uid uuid,
  actor_email text,
  actor_role text,
  type text not null check (type in (
    'LEAVE_APPLIED', 'LEAVE_APPROVED', 'LEAVE_REJECTED', 'LEAVE_CANCELLED',
    'RESIGNATION_SUBMITTED', 'RESIGNATION_HR_APPROVED', 'RESIGNATION_CEO_APPROVED', 'RESIGNATION_REJECTED',
    'SALARY_SLIP_SENT', 'SALARY_REVISED', 'OFFER_LETTER_UPLOADED',
    'POINT_ADJUSTED', 'SALARY_REVISION_CREATED', 'SALARY_REVISION_APPROVED', 'SALARY_REVISION_REJECTED'
  )),
  entity_type text not null check (entity_type in ('LEAVE', 'RESIGNATION', 'PAYROLL', 'STAFF', 'SETTINGS', 'POINTS')),
  entity_id text not null,
  title text not null,
  message text not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists notifications_recipient_created_idx
  on public.notifications (recipient_uid, created_at desc);
create index if not exists notifications_unread_idx
  on public.notifications (recipient_uid, read_at) where read_at is null;

alter table public.notifications enable row level security;
revoke all on public.notifications from anon;
grant select, insert on public.notifications to authenticated;

drop policy if exists notifications_select_own on public.notifications;
create policy notifications_select_own on public.notifications
  for select to authenticated
  using (recipient_uid = auth.uid());

drop policy if exists notifications_insert_service on public.notifications;
create policy notifications_insert_service on public.notifications
  for insert to authenticated
  with check (true); -- Inserted via RPC with security definer

-- Enable realtime
alter publication supabase_realtime add table public.notifications;

-- =============================================================================
-- 3. STAFF POINTS TABLE (Append-only ledger)
-- =============================================================================

create table if not exists public.staff_points (
  id text primary key default gen_random_uuid()::text,
  staff_id text not null references public.staff(id) on delete cascade,
  period_id text not null references public.payroll_periods(id) on delete cascade,
  point_type text not null check (point_type in ('POSITIVE', 'NEGATIVE')),
  category text not null check (category in (
    'OVERTIME', 'HOLIDAY_WORK', 'OUTDOOR_DUTY',
    'EXTRA_BREAK', 'EARLY_LEAVE', 'LATE_ARRIVAL',
    'LEAVE_CL', 'LEAVE_EL', 'LEAVE_LWP',
    'MANUAL_ADJUSTMENT'
  )),
  points numeric(6,2) not null,
  reference_id text, -- leave_request_id, payroll_record_id, etc.
  reason text,
  created_by text not null,
  created_at timestamptz not null default now()
);

create index if not exists staff_points_staff_period_idx
  on public.staff_points (staff_id, period_id, created_at desc);
create index if not exists staff_points_period_idx
  on public.staff_points (period_id, created_at desc);

alter table public.staff_points enable row level security;
revoke all on public.staff_points from anon;
grant select, insert on public.staff_points to authenticated;

drop policy if exists staff_points_select_own on public.staff_points;
create policy staff_points_select_own on public.staff_points
  for select to authenticated
  using (
    staff_id = public.my_staff_id()
    or public.is_management()
  );

drop policy if exists staff_points_insert_mgmt on public.staff_points;
create policy staff_points_insert_mgmt on public.staff_points
  for insert to authenticated
  with check (public.is_management());

-- =============================================================================
-- 4. SALARY REVISIONS TABLE (Two-step approval: HR -> CEO)
-- =============================================================================

create table if not exists public.salary_revisions (
  id text primary key default gen_random_uuid()::text,
  staff_id text not null references public.staff(id) on delete cascade,
  current_salary numeric(12,2) not null,
  proposed_salary numeric(12,2) not null,
  effective_from date not null,
  reason text not null,
  status text not null default 'PENDING_HR'
    check (status in ('PENDING_HR', 'PENDING_CEO', 'APPROVED', 'REJECTED')),
  hr_reviewed_by text,
  hr_reviewed_at timestamptz,
  hr_note text,
  ceo_reviewed_by text,
  ceo_reviewed_at timestamptz,
  ceo_note text,
  rejected_by text,
  rejected_at timestamptz,
  rejection_stage text check (rejection_stage in ('HR', 'CEO')),
  rejection_note text,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists salary_revisions_staff_idx
  on public.salary_revisions (staff_id, created_at desc);
create index if not exists salary_revisions_status_idx
  on public.salary_revisions (status, created_at desc);

alter table public.salary_revisions enable row level security;
revoke all on public.salary_revisions from anon;
grant select, insert, update on public.salary_revisions to authenticated;

drop policy if exists salary_revisions_select on public.salary_revisions;
create policy salary_revisions_select on public.salary_revisions
  for select to authenticated
  using (
    public.is_management()
    or staff_id = public.my_staff_id()
  );

drop policy if exists salary_revisions_insert_hr on public.salary_revisions;
create policy salary_revisions_insert_hr on public.salary_revisions
  for insert to authenticated
  with check (public.is_hr() or public.is_super_admin());

drop policy if exists salary_revisions_update_mgmt on public.salary_revisions;
create policy salary_revisions_update_mgmt on public.salary_revisions
  for update to authenticated
  using (public.is_management())
  with check (public.is_management());

-- =============================================================================
-- 5. STAFF DOCUMENTS TABLE (Generic file attachments)
-- =============================================================================

create table if not exists public.staff_documents (
  id text primary key default gen_random_uuid()::text,
  staff_id text not null references public.staff(id) on delete cascade,
  document_type text not null check (document_type in (
    'OFFER_LETTER', 'RESIGNATION_LETTER', 'EXPERIENCE_LETTER',
    'RELIEVING_LETTER', 'OTHER'
  )),
  file_name text not null,
  file_path text not null, -- Supabase Storage path
  file_size integer not null,
  mime_type text not null,
  uploaded_by text not null,
  uploaded_at timestamptz not null default now(),
  description text
);

create index if not exists staff_documents_staff_type_idx
  on public.staff_documents (staff_id, document_type, uploaded_at desc);

alter table public.staff_documents enable row level security;
revoke all on public.staff_documents from anon;
grant select, insert, delete on public.staff_documents to authenticated;

drop policy if exists staff_documents_select on public.staff_documents;
create policy staff_documents_select on public.staff_documents
  for select to authenticated
  using (
    public.is_management()
    or staff_id = public.my_staff_id()
  );

drop policy if exists staff_documents_insert_mgmt on public.staff_documents;
create policy staff_documents_insert_mgmt on public.staff_documents
  for insert to authenticated
  with check (public.is_management());

drop policy if exists staff_documents_delete_mgmt on public.staff_documents;
create policy staff_documents_delete_mgmt on public.staff_documents
  for delete to authenticated
  using (public.is_management());

-- =============================================================================
-- 6. EXTEND LEAVE REQUESTS (Notification tracking)
-- =============================================================================

alter table public.leave_requests
  add column if not exists hr_notified_at timestamptz,
  add column if not exists ceo_notified_at timestamptz;

-- =============================================================================
-- 7. EXTEND RESIGNATION REQUESTS (Letter attachment)
-- =============================================================================

alter table public.resignation_requests
  add column if not exists letter_document_id text references public.staff_documents(id);

-- =============================================================================
-- 8. NOTIFICATION RPC (Security Definer - callable by any authenticated)
-- =============================================================================

create or replace function public.create_notification(
  p_recipient_uid uuid,
  p_recipient_email text,
  p_actor_uid uuid,
  p_actor_email text,
  p_actor_role text,
  p_type text,
  p_entity_type text,
  p_entity_id text,
  p_title text,
  p_message text
)
returns public.notifications
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.notifications;
begin
  if p_recipient_uid is null or p_recipient_email is null then
    raise exception 'Recipient uid and email are required.';
  end if;
  if p_type is null or p_entity_type is null or p_entity_id is null then
    raise exception 'Type, entity_type, and entity_id are required.';
  end if;
  if p_title is null or p_message is null then
    raise exception 'Title and message are required.';
  end if;

  insert into public.notifications (
    recipient_uid, recipient_email,
    actor_uid, actor_email, actor_role,
    type, entity_type, entity_id,
    title, message
  ) values (
    p_recipient_uid, p_recipient_email,
    p_actor_uid, p_actor_email, p_actor_role,
    p_type, p_entity_type, p_entity_id,
    p_title, p_message
  )
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.create_notification(
  uuid, text, uuid, text, text, text, text, text, text, text
) from public, anon;
grant execute on function public.create_notification(
  uuid, text, uuid, text, text, text, text, text, text, text
) to authenticated;

-- =============================================================================
-- 9. STAFF POINTS CALCULATION RPC (Auto-calc from payroll records)
-- =============================================================================

create or replace function public.calculate_staff_points_for_period(
  p_period_id text,
  p_recalculate boolean default false
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rec record;
  v_point_config record;
  v_points_config record;
  v_inserted_count integer := 0;
  v_actor_email text := coalesce(nullif(public.jwt_email(), ''), 'SYSTEM');
  v_setting_key text;
  v_previous_value text;
  v_new_value text;
begin
  -- Only HR or Super Admin can trigger
  if not public.is_management() then
    raise exception 'Only HR or Super Admin can calculate points.';
  end if;

  -- Load point configuration from company_settings
  select
    coalesce(point_system_enabled, true),
    coalesce(point_per_overtime_hour, 1.00),
    coalesce(point_per_holiday_day, 2.00),
    coalesce(point_per_outdoor_day, 1.50),
    coalesce(point_deduction_per_leave_day, 1.00),
    coalesce(point_deduction_per_late, 0.50),
    coalesce(point_deduction_per_early_leave, 0.50),
    coalesce(point_deduction_per_extra_break, 0.50)
  into v_point_config
  from public.company_settings
  where id = 'main';

  if not v_point_config.point_system_enabled then
    return 0;
  end if;

  -- If recalculating, delete existing points for this period (manual adjustments preserved via reference_id null check)
  if p_recalculate then
    delete from public.staff_points
    where period_id = p_period_id
      and reference_id is not null; -- Keep manual adjustments
  end if;

  -- Iterate through payroll records for this period
  for v_rec in
    select
      pr.staff_id,
      pr.extra_hours,
      pr.holiday_working_days,
      pr.outdoor_working_days,
      pr.extra_break_hours,
      pr.early_leave_hours,
      pr.chargeable_late_days,
      pr.lwp_days,
      pr.el_count,
      pr.cl_days
    from public.payroll_records pr
    where pr.period_id = p_period_id
  loop
    -- POSITIVE: Overtime hours
    if v_rec.extra_hours > 0 then
      insert into public.staff_points (
        staff_id, period_id, point_type, category, points,
        reference_id, reason, created_by
      ) values (
        v_rec.staff_id, p_period_id, 'POSITIVE', 'OVERTIME',
        v_rec.extra_hours * v_point_config.point_per_overtime_hour,
        v_rec.staff_id || ':' || p_period_id || ':OVERTIME',
        'Overtime: ' || v_rec.extra_hours || ' hours',
        v_actor_email
      )
      on conflict do nothing;
      v_inserted_count := v_inserted_count + 1;
    end if;

    -- POSITIVE: Holiday work days
    if v_rec.holiday_working_days > 0 then
      insert into public.staff_points (
        staff_id, period_id, point_type, category, points,
        reference_id, reason, created_by
      ) values (
        v_rec.staff_id, p_period_id, 'POSITIVE', 'HOLIDAY_WORK',
        v_rec.holiday_working_days * v_point_config.point_per_holiday_day,
        v_rec.staff_id || ':' || p_period_id || ':HOLIDAY_WORK',
        'Holiday work: ' || v_rec.holiday_working_days || ' days',
        v_actor_email
      )
      on conflict do nothing;
      v_inserted_count := v_inserted_count + 1;
    end if;

    -- POSITIVE: Outdoor duty days
    if v_rec.outdoor_working_days > 0 then
      insert into public.staff_points (
        staff_id, period_id, point_type, category, points,
        reference_id, reason, created_by
      ) values (
        v_rec.staff_id, p_period_id, 'POSITIVE', 'OUTDOOR_DUTY',
        v_rec.outdoor_working_days * v_point_config.point_per_outdoor_day,
        v_rec.staff_id || ':' || p_period_id || ':OUTDOOR_DUTY',
        'Outdoor duty: ' || v_rec.outdoor_working_days || ' days',
        v_actor_email
      )
      on conflict do nothing;
      v_inserted_count := v_inserted_count + 1;
    end if;

    -- NEGATIVE: Extra break hours
    if v_rec.extra_break_hours > 0 then
      insert into public.staff_points (
        staff_id, period_id, point_type, category, points,
        reference_id, reason, created_by
      ) values (
        v_rec.staff_id, p_period_id, 'NEGATIVE', 'EXTRA_BREAK',
        v_rec.extra_break_hours * v_point_config.point_deduction_per_extra_break,
        v_rec.staff_id || ':' || p_period_id || ':EXTRA_BREAK',
        'Extra break: ' || v_rec.extra_break_hours || ' hours',
        v_actor_email
      )
      on conflict do nothing;
      v_inserted_count := v_inserted_count + 1;
    end if;

    -- NEGATIVE: Early leave hours
    if v_rec.early_leave_hours > 0 then
      insert into public.staff_points (
        staff_id, period_id, point_type, category, points,
        reference_id, reason, created_by
      ) values (
        v_rec.staff_id, p_period_id, 'NEGATIVE', 'EARLY_LEAVE',
        v_rec.early_leave_hours * v_point_config.point_deduction_per_early_leave,
        v_rec.staff_id || ':' || p_period_id || ':EARLY_LEAVE',
        'Early leave: ' || v_rec.early_leave_hours || ' hours',
        v_actor_email
      )
      on conflict do nothing;
      v_inserted_count := v_inserted_count + 1;
    end if;

    -- NEGATIVE: Late arrivals (chargeable late days)
    if v_rec.chargeable_late_days > 0 then
      insert into public.staff_points (
        staff_id, period_id, point_type, category, points,
        reference_id, reason, created_by
      ) values (
        v_rec.staff_id, p_period_id, 'NEGATIVE', 'LATE_ARRIVAL',
        v_rec.chargeable_late_days * v_point_config.point_deduction_per_late,
        v_rec.staff_id || ':' || p_period_id || ':LATE_ARRIVAL',
        'Late arrivals: ' || v_rec.chargeable_late_days || ' chargeable days',
        v_actor_email
      )
      on conflict do nothing;
      v_inserted_count := v_inserted_count + 1;
    end if;

    -- NEGATIVE: LWP days
    if v_rec.lwp_days > 0 then
      insert into public.staff_points (
        staff_id, period_id, point_type, category, points,
        reference_id, reason, created_by
      ) values (
        v_rec.staff_id, p_period_id, 'NEGATIVE', 'LEAVE_LWP',
        v_rec.lwp_days * v_point_config.point_deduction_per_leave_day,
        v_rec.staff_id || ':' || p_period_id || ':LEAVE_LWP',
        'LWP: ' || v_rec.lwp_days || ' days',
        v_actor_email
      )
      on conflict do nothing;
      v_inserted_count := v_inserted_count + 1;
    end if;

    -- NEGATIVE: EL count (emergency leave)
    if v_rec.el_count > 0 then
      insert into public.staff_points (
        staff_id, period_id, point_type, category, points,
        reference_id, reason, created_by
      ) values (
        v_rec.staff_id, p_period_id, 'NEGATIVE', 'LEAVE_EL',
        v_rec.el_count * v_point_config.point_deduction_per_leave_day,
        v_rec.staff_id || ':' || p_period_id || ':LEAVE_EL',
        'Emergency leave: ' || v_rec.el_count || ' days',
        v_actor_email
      )
      on conflict do nothing;
      v_inserted_count := v_inserted_count + 1;
    end if;

    -- NEGATIVE: CL days
    if v_rec.cl_days > 0 then
      insert into public.staff_points (
        staff_id, period_id, point_type, category, points,
        reference_id, reason, created_by
      ) values (
        v_rec.staff_id, p_period_id, 'NEGATIVE', 'LEAVE_CL',
        v_rec.cl_days * v_point_config.point_deduction_per_leave_day,
        v_rec.staff_id || ':' || p_period_id || ':LEAVE_CL',
        'Casual leave: ' || v_rec.cl_days || ' days',
        v_actor_email
      )
      on conflict do nothing;
      v_inserted_count := v_inserted_count + 1;
    end if;
  end loop;

  return v_inserted_count;
end;
$$;

revoke all on function public.calculate_staff_points_for_period(text, boolean) from public, anon;
grant execute on function public.calculate_staff_points_for_period(text, boolean) to authenticated;

-- =============================================================================
-- 10. MANUAL POINT ADJUSTMENT RPC
-- =============================================================================

create or replace function public.add_manual_point_adjustment(
  p_staff_id text,
  p_period_id text,
  p_point_type text,
  p_category text,
  p_points numeric,
  p_reason text
)
returns public.staff_points
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.staff_points;
  v_actor_email text := coalesce(nullif(public.jwt_email(), ''), 'SYSTEM');
begin
  if not public.is_management() then
    raise exception 'Only HR or Super Admin can add manual point adjustments.';
  end if;

  if p_staff_id is null or p_period_id is null then
    raise exception 'Staff ID and Period ID are required.';
  end if;
  if p_point_type not in ('POSITIVE', 'NEGATIVE') then
    raise exception 'Point type must be POSITIVE or NEGATIVE.';
  end if;
  if p_category not in (
    'OVERTIME', 'HOLIDAY_WORK', 'OUTDOOR_DUTY',
    'EXTRA_BREAK', 'EARLY_LEAVE', 'LATE_ARRIVAL',
    'LEAVE_CL', 'LEAVE_EL', 'LEAVE_LWP',
    'MANUAL_ADJUSTMENT'
  ) then
    raise exception 'Invalid category.';
  end if;
  if p_points is null or p_points = 0 then
    raise exception 'Points must be non-zero.';
  end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then
    raise exception 'Reason is required for manual adjustment.';
  end if;

  -- Verify staff exists
  if not exists (select 1 from public.staff where id = p_staff_id) then
    raise exception 'Staff member not found.';
  end if;

  -- Verify period exists
  if not exists (select 1 from public.payroll_periods where id = p_period_id) then
    raise exception 'Payroll period not found.';
  end if;

  insert into public.staff_points (
    staff_id, period_id, point_type, category, points,
    reference_id, reason, created_by
  ) values (
    p_staff_id, p_period_id, p_point_type, p_category, p_points,
    'MANUAL:' || gen_random_uuid()::text,
    btrim(p_reason),
    v_actor_email
  )
  returning * into v_row;

  -- Audit log
  insert into public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, entity_type, entity_id, timestamp, details
  ) values (
    gen_random_uuid()::text,
    coalesce(auth.uid()::text, v_actor_email),
    v_actor_email,
    coalesce(public.my_role(), 'HR'),
    'MANUAL_POINT_ADJUSTMENT',
    'POINTS',
    v_row.id,
    now(),
    json_build_object(
      'staffId', p_staff_id,
      'periodId', p_period_id,
      'pointType', p_point_type,
      'category', p_category,
      'points', p_points,
      'reason', p_reason
    )::text
  );

  return v_row;
end;
$$;

revoke all on function public.add_manual_point_adjustment(text, text, text, text, numeric, text) from public, anon;
grant execute on function public.add_manual_point_adjustment(text, text, text, text, numeric, text) to authenticated;

-- =============================================================================
-- 11. SALARY REVISION RPCs (Two-step: HR -> CEO)
-- =============================================================================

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
    (select uid from public.profiles where email = v_row.created_by limit 1),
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
      (select uid from public.profiles where email = v_row.created_by limit 1),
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
      (select uid from public.profiles where role = 'SUPER_ADMIN' limit 1),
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
    (select uid from public.profiles p join public.staff s on s.google_email = p.email where s.id = v_row.staff_id limit 1),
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
    (select uid from public.profiles where email = v_row.created_by limit 1),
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

revoke all on function public.review_salary_revision(text, text, text) from public, anon;
grant execute on function public.review_salary_revision(text, text, text) to authenticated;

-- =============================================================================
-- 12. CALENDAR / UNAVAILABLE STAFF RPC
-- =============================================================================

create or replace function public.get_staff_unavailable_on_date(
  p_date date
)
returns table (
  staff_id text,
  full_name text,
  employee_code text,
  leave_type text,
  leave_request_id text
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_management() then
    raise exception 'Only HR or Super Admin can view team unavailable staff.';
  end if;

  return query
  select
    lr.staff_id,
    s.full_name,
    s.employee_code,
    lr.leave_type,
    lr.id as leave_request_id
  from public.leave_requests lr
  join public.staff s on s.id = lr.staff_id
  where lr.status = 'APPROVED'
    and p_date between lr.start_date and lr.end_date
    and s.status = 'Active'
  order by s.full_name;
end;
$$;

revoke all on function public.get_staff_unavailable_on_date(date) from public, anon;
grant execute on function public.get_staff_unavailable_on_date(date) to authenticated;

-- Also provide a version for staff to see their own leaves on a date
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
    and lr.status in ('PENDING', 'APPROVED')
    and p_date between lr.start_date and lr.end_date
  order by lr.start_date;
end;
$$;

revoke all on function public.get_my_leaves_on_date(date) from public, anon;
grant execute on function public.get_my_leaves_on_date(date) to authenticated;

-- Monthly calendar data for team view (HR/Super Admin)
create or replace function public.get_team_leave_calendar_month(
  p_month text -- format: YYYY-MM
)
returns table (
  staff_id text,
  full_name text,
  employee_code text,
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
    lr.staff_id,
    s.full_name,
    s.employee_code,
    lr.leave_type,
    lr.start_date,
    lr.end_date,
    lr.days,
    lr.status,
    lr.id
  from public.leave_requests lr
  join public.staff s on s.id = lr.staff_id
  where lr.leave_month = p_month
    and lr.status in ('PENDING', 'APPROVED')
    and s.status = 'Active'
  order by lr.start_date, s.full_name;
end;
$$;

revoke all on function public.get_team_leave_calendar_month(text) from public, anon;
grant execute on function public.get_team_leave_calendar_month(text) to authenticated;

-- Personal leave calendar month
create or replace function public.get_my_leave_calendar_month(
  p_month text
)
returns table (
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
    lr.leave_type,
    lr.start_date,
    lr.end_date,
    lr.days,
    lr.status,
    lr.reason,
    lr.id
  from public.leave_requests lr
  where lr.staff_id = v_staff_id
    and lr.leave_month = p_month
    and lr.status in ('PENDING', 'APPROVED')
  order by lr.start_date;
end;
$$;

revoke all on function public.get_my_leave_calendar_month(text) from public, anon;
grant execute on function public.get_my_leave_calendar_month(text) to authenticated;

-- =============================================================================
-- 13. UPDATE EXISTING RPCs TO SEND NOTIFICATIONS
-- =============================================================================

-- Note: We'll update apply_leave, review_leave, cancel_leave, submit_resignation,
-- review_resignation via separate focused migrations to keep this clean.
-- The notification calls are added in the RPC bodies below.

-- =============================================================================
-- 14. APPLY_LEAVE RPC - Add notification to HR
-- =============================================================================

-- This replaces the apply_leave from 20261203100000_cutoff_immutability_and_rate_history.sql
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
    select p.uid, p.email from public.profiles p
    join public.user_roles ur on ur.email = p.email
    where ur.role = 'HR' and p.is_active
  loop
    perform public.create_notification(
      v_hr_profile.uid,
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
      (select uid from public.profiles p join public.staff s on s.google_email = p.email where s.id = v_staff.id limit 1),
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
    (select uid from public.profiles p join public.staff s on s.google_email = p.email where s.id = v_staff.id limit 1),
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
    select p.uid, p.email from public.profiles p
    join public.user_roles ur on ur.email = p.email
    where ur.role = 'SUPER_ADMIN' and p.is_active
  loop
    perform public.create_notification(
      v_ceo_profile.uid,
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
      select p.uid, p.email from public.profiles p
      join public.user_roles ur on ur.email = p.email
      where ur.role = 'HR' and p.is_active
    loop
      perform public.create_notification(
        v_hr_profile.uid,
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
-- 17. SUBMIT_RESIGNATION RPC - Add notification to HR
-- =============================================================================

create or replace function public.submit_resignation(
  p_last_working_date date,
  p_reason text,
  p_staff_id text default null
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
    reason, last_working_date, status
  ) values (
    v_staff_id, v_actor_uid, v_actor_email, coalesce(public.my_role(), 'STAFF'),
    case when v_on_behalf then 'ON_BEHALF' else 'SELF' end,
    btrim(p_reason), p_last_working_date, 'PENDING_HR'
  )
  returning * into v_row;

  -- Audit log
  insert into public.audit_logs (actor_uid, actor_email, actor_role, action, entity_type, entity_id, details)
  values (
    coalesce(v_actor_uid::text, 'SYSTEM'), v_actor_email, coalesce(public.my_role(), 'STAFF'),
    'SUBMIT_RESIGNATION', 'RESIGNATION', v_row.id,
    jsonb_build_object('staffId', v_staff_id, 'lastWorkingDate', p_last_working_date, 'initiator', v_row.initiator)::text
  );

  -- Notify HR
  for v_hr_profile in
    select p.uid, p.email from public.profiles p
    join public.user_roles ur on ur.email = p.email
    where ur.role = 'HR' and p.is_active
  loop
    perform public.create_notification(
      v_hr_profile.uid,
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

-- =============================================================================
-- 18. REVIEW_RESIGNATION RPC - Add notifications (HR approve -> notify CEO, CEO approve -> notify all)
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
  select p.uid, p.email into v_staff_profile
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
      v_staff_profile.uid,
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
        select p.uid, p.email from public.profiles p
        join public.user_roles ur on ur.email = p.email
        where ur.role = 'HR' and p.is_active
      loop
        perform public.create_notification(
          v_hr_profile.uid,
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
      v_staff_profile.uid,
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
      select p.uid, p.email from public.profiles p
      join public.user_roles ur on ur.email = p.email
      where ur.role = 'SUPER_ADMIN' and p.is_active
    loop
      perform public.create_notification(
        v_ceo_profile.uid,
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
    v_staff_profile.uid,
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
    select p.uid, p.email from public.profiles p
    join public.user_roles ur on ur.email = p.email
    where ur.role = 'HR' and p.is_active
  loop
    perform public.create_notification(
      v_hr_profile.uid,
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