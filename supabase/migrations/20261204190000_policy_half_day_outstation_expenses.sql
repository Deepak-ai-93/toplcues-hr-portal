-- Employee Attendance, Leave & Additional Remuneration Policy Implementation
-- 1. Half-day leave (FIRST_HALF / SECOND_HALF) + short-notice EL rules
-- 2. Policy rates: 1 CL/month, Outstation ₹250/day, Outstation Night Stay ₹500/day, 10-min late grace
-- 3. Separate Expense Reimbursements & Telecaller Incentives (expense_claims)
-- Generated: 2026-12-04

-- =============================================================================
-- 1. LEAVE_REQUESTS: Add leave_duration
-- =============================================================================

alter table public.leave_requests
  add column if not exists leave_duration text not null default 'FULL_DAY'
  check (leave_duration in ('FULL_DAY', 'FIRST_HALF', 'SECOND_HALF'));

-- =============================================================================
-- 2. PAYROLL_RULE_VERSIONS & PAYROLL_RECORDS: Policy Rates & Night Stay
-- =============================================================================

alter table public.payroll_rule_versions
  add column if not exists outstation_night_stay_rate numeric(10,2) not null default 500,
  add column if not exists late_grace_minutes integer not null default 10;

update public.payroll_rule_versions
set cl_allowed_per_month = 1,
    outdoor_work_rate_per_day = 250,
    outstation_night_stay_rate = 500,
    late_grace_minutes = 10,
    updated_at = now()
where id = 'rules-v1.0';

alter table public.payroll_records
  add column if not exists outstation_night_stay_days numeric(6,2) not null default 0,
  add column if not exists outstation_night_stay_payment numeric(12,2) not null default 0;

-- =============================================================================
-- 3. EXPENSE CLAIMS TABLE (Reimbursements & Telecaller Incentives)
-- =============================================================================

create table if not exists public.expense_claims (
  id text primary key default gen_random_uuid()::text,
  staff_id text not null references public.staff(id) on delete cascade,
  claim_type text not null check (claim_type in ('PETROL_FUEL', 'FOOD', 'TELECALLER_INCENTIVE', 'OTHER_EXPENSE')),
  expense_date date not null,
  amount numeric(10,2) not null check (amount > 0),
  description text not null,
  status text not null default 'PENDING' check (status in ('PENDING', 'APPROVED', 'REJECTED')),
  reviewed_by text,
  reviewed_at timestamptz,
  review_note text,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists expense_claims_staff_idx on public.expense_claims (staff_id, expense_date desc);
create index if not exists expense_claims_status_idx on public.expense_claims (status, created_at desc);

alter table public.expense_claims enable row level security;
revoke all on public.expense_claims from anon;
grant select, insert, update on public.expense_claims to authenticated;

drop policy if exists expense_claims_select on public.expense_claims;
create policy expense_claims_select on public.expense_claims
  for select to authenticated
  using (public.is_management() or staff_id = public.my_staff_id());

drop policy if exists expense_claims_insert on public.expense_claims;
create policy expense_claims_insert on public.expense_claims
  for insert to authenticated
  with check (public.is_management() or staff_id = public.my_staff_id());

drop policy if exists expense_claims_update_mgmt on public.expense_claims;
create policy expense_claims_update_mgmt on public.expense_claims
  for update to authenticated
  using (public.is_management())
  with check (public.is_management());

-- Extend notifications type/entity_type check for EXPENSE
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check check (type in (
  'LEAVE_APPLIED', 'LEAVE_APPROVED', 'LEAVE_REJECTED', 'LEAVE_CANCELLED',
  'RESIGNATION_SUBMITTED', 'RESIGNATION_HR_APPROVED', 'RESIGNATION_CEO_APPROVED', 'RESIGNATION_REJECTED',
  'SALARY_SLIP_SENT', 'SALARY_REVISED', 'OFFER_LETTER_UPLOADED',
  'POINT_ADJUSTED', 'SALARY_REVISION_CREATED', 'SALARY_REVISION_APPROVED', 'SALARY_REVISION_REJECTED',
  'EXPENSE_SUBMITTED', 'EXPENSE_APPROVED', 'EXPENSE_REJECTED'
));

alter table public.notifications drop constraint if exists notifications_entity_type_check;
alter table public.notifications add constraint notifications_entity_type_check check (
  entity_type in ('LEAVE', 'RESIGNATION', 'PAYROLL', 'STAFF', 'SETTINGS', 'POINTS', 'EXPENSE')
);

-- =============================================================================
-- 4. APPLY_LEAVE RPC: Support leave_duration (FULL_DAY / FIRST_HALF / SECOND_HALF)
-- =============================================================================

create or replace function public.apply_leave(
  p_leave_type text,
  p_start_date date,
  p_end_date date,
  p_reason text,
  p_staff_id text default null,
  p_leave_duration text default 'FULL_DAY'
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
      -- Policy 2.4: First-half after 7 PM previous day or same morning -> full-day EL
      v_days := 1.0;
      v_type := 'EL';
      v_policy_outcome := 'FIRST_HALF_SHORT_NOTICE_FULL_EL';
    else
      v_days := 0.5;
    end if;
  elsif v_duration = 'SECOND_HALF' then
    -- Policy 2.5: Second-half may be requested any time (0.5 day)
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

  v_month := to_char(p_start_date, 'YYYY-MM');
  perform pg_advisory_xact_lock(hashtext(v_target_staff_id || ':' || v_month));

  select count(*) into v_overlap_count
  from public.leave_requests
  where staff_id = v_target_staff_id
    and status in ('PENDING', 'APPROVED')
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
    staff_id, leave_type, leave_duration, start_date, end_date, days, leave_month, reason,
    status, applied_by_uid, applied_by_email, applied_on_behalf,
    submitted_at_utc, company_timezone, cutoff_applied, policy_outcome
  ) values (
    v_target_staff_id, v_type, v_duration, p_start_date, p_end_date, v_days, v_month, v_reason,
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
      'leaveDuration', v_duration,
      'startDate', p_start_date,
      'endDate', p_end_date,
      'days', v_days,
      'policyOutcome', v_policy_outcome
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
      auth.uid(),
      public.jwt_email(),
      coalesce(public.my_role(), 'STAFF'),
      'LEAVE_APPLIED',
      'LEAVE',
      v_row.id,
      'New Leave Request',
      v_staff.full_name || ' (' || v_staff.employee_code || ') applied for ' || v_type || ' (' || v_duration || ') from ' || p_start_date || ' to ' || p_end_date || ' (' || v_days || ' day(s))'
    );
  end loop;

  return v_row;
end;
$$;

grant execute on function public.apply_leave(text, date, date, text, text, text) to authenticated;

-- =============================================================================
-- 5. EXPENSE CLAIMS RPCs
-- =============================================================================

create or replace function public.submit_expense_claim(
  p_claim_type text,
  p_expense_date date,
  p_amount numeric,
  p_description text,
  p_staff_id text default null
)
returns public.expense_claims
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff_id text;
  v_staff public.staff;
  v_row public.expense_claims;
  v_hr_profile record;
begin
  if auth.uid() is null then raise exception 'Authentication required.'; end if;
  if p_staff_id is not null and length(btrim(p_staff_id)) > 0 then
    if not public.is_management() then
      raise exception 'Only HR or Super Admin can submit claims on behalf of staff.';
    end if;
    v_staff_id := p_staff_id;
  else
    v_staff_id := public.my_staff_id();
  end if;
  if v_staff_id is null then raise exception 'Staff profile not found.'; end if;
  select * into v_staff from public.staff where id = v_staff_id;
  if not found or v_staff.status <> 'Active' then raise exception 'Staff must be active.'; end if;

  insert into public.expense_claims (
    staff_id, claim_type, expense_date, amount, description, created_by
  ) values (
    v_staff_id, upper(p_claim_type), p_expense_date, p_amount, btrim(p_description), public.jwt_email()
  )
  returning * into v_row;

  for v_hr_profile in
    select p.id, p.email from public.profiles p
    join public.user_roles ur on ur.email = p.email
    where ur.role in ('HR', 'SUPER_ADMIN') and p.is_active
  loop
    perform public.create_notification(
      v_hr_profile.id,
      v_hr_profile.email,
      auth.uid(),
      public.jwt_email(),
      coalesce(public.my_role(), 'STAFF'),
      'EXPENSE_SUBMITTED',
      'EXPENSE',
      v_row.id,
      'New Expense / Incentive Claim',
      v_staff.full_name || ' submitted ' || v_row.claim_type || ' claim for ₹' || v_row.amount
    );
  end loop;

  return v_row;
end;
$$;

create or replace function public.review_expense_claim(
  p_claim_id text,
  p_decision text,
  p_note text default null
)
returns public.expense_claims
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.expense_claims;
  v_staff public.staff;
begin
  if not public.is_management() then
    raise exception 'Only HR or Super Admin can review expense claims.';
  end if;
  if p_decision not in ('APPROVE', 'REJECT') then
    raise exception 'Invalid decision.';
  end if;

  update public.expense_claims
  set status = case when p_decision = 'APPROVE' then 'APPROVED' else 'REJECTED' end,
      reviewed_by = public.jwt_email(),
      reviewed_at = now(),
      review_note = nullif(btrim(coalesce(p_note, '')), ''),
      updated_at = now()
  where id = p_claim_id and status = 'PENDING'
  returning * into v_row;

  if not found then raise exception 'Pending expense claim not found.'; end if;
  select * into v_staff from public.staff where id = v_row.staff_id;

  perform public.create_notification(
    (select id from public.profiles p where lower(p.email) = lower(v_staff.google_email) limit 1),
    v_staff.google_email,
    auth.uid(),
    public.jwt_email(),
    coalesce(public.my_role(), 'HR'),
    case when p_decision = 'APPROVE' then 'EXPENSE_APPROVED' else 'EXPENSE_REJECTED' end,
    'EXPENSE',
    v_row.id,
    case when p_decision = 'APPROVE' then 'Expense Claim Approved' else 'Expense Claim Rejected' end,
    'Your ' || v_row.claim_type || ' claim of ₹' || v_row.amount || ' was ' || lower(v_row.status) || '.'
  );

  return v_row;
end;
$$;

grant execute on function public.submit_expense_claim(text, date, numeric, text, text) to authenticated;
grant execute on function public.review_expense_claim(text, text, text) to authenticated;
