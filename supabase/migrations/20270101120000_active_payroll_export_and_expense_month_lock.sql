-- 2027-01-01: Active-only backend payroll export RPC + current-month IST validation
-- for new and updated expense claims. Historical records remain completely unchanged.
-- NOTE: Leave policy changes (#6) are intentionally excluded pending HR approval.

-- ---------------------------------------------------------------------------
-- 1. Helper: current Asia/Kolkata month bounds
-- ---------------------------------------------------------------------------
create or replace function public.assert_expense_date_in_current_month(p_expense_date date)
returns void
language plpgsql
stable
set search_path = public
as $$
declare
  v_today_ist date := (now() at time zone 'Asia/Kolkata')::date;
  v_month_start date := date_trunc('month', v_today_ist)::date;
  v_month_end date := (date_trunc('month', v_today_ist) + interval '1 month - 1 day')::date;
begin
  if p_expense_date is null or p_expense_date < v_month_start or p_expense_date > v_month_end then
    raise exception 'Expense date must be within the current month (% to %).',
      to_char(v_month_start, 'DD Mon YYYY'),
      to_char(v_month_end, 'DD Mon YYYY');
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Enforce current-month IST date check in submit_expense_claim
-- ---------------------------------------------------------------------------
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
  v_type text := upper(btrim(coalesce(p_claim_type, '')));
  v_extra_rate numeric(10,2);
  v_holiday_hourly_rate numeric(10,2);
  v_min_amount numeric(10,2);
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

  -- Enforce current-month IST date range for new expense entries
  perform public.assert_expense_date_in_current_month(p_expense_date);

  if v_type = 'EXTRA_HOURS' then
    select coalesce(extra_hours_rate_per_hour, 100)
    into v_extra_rate
    from public.payroll_rule_versions
    where status = 'Active'
    order by updated_at desc
    limit 1;
    v_extra_rate := coalesce(v_extra_rate, 100);
    v_min_amount := round(0.5 * v_extra_rate, 2);
    if coalesce(p_amount, 0) < v_min_amount then
      raise exception 'Minimum 30 minutes (0.5 hr) is required to claim extra hours.';
    end if;
  elsif v_type = 'HOLIDAY_HOURS' then
    select coalesce(holiday_hourly_rate, 150)
    into v_holiday_hourly_rate
    from public.payroll_rule_versions
    where status = 'Active'
    order by updated_at desc
    limit 1;
    v_holiday_hourly_rate := coalesce(v_holiday_hourly_rate, 150);
    v_min_amount := round(0.5 * v_holiday_hourly_rate, 2);
    if coalesce(p_amount, 0) < v_min_amount then
      raise exception 'Minimum 30 minutes (0.5 hr) is required to claim holiday work hours.';
    end if;
  end if;

  insert into public.expense_claims (
    staff_id, claim_type, expense_date, amount, description, created_by
  ) values (
    v_staff_id, v_type, p_expense_date, p_amount, btrim(p_description), public.jwt_email()
  )
  returning * into v_row;

  for v_hr_profile in
    select p.id, p.email from public.profiles p
    join public.user_roles ur on lower(ur.email) = lower(p.email)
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

-- ---------------------------------------------------------------------------
-- 3. Enforce current-month IST date check in update_expense_claim
-- ---------------------------------------------------------------------------
create or replace function public.update_expense_claim(
  p_claim_id text,
  p_claim_type text,
  p_expense_date date,
  p_amount numeric,
  p_description text
)
returns public.expense_claims
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.expense_claims;
  v_next_date date;
  v_actor_email text := coalesce(nullif(public.jwt_email(), ''), 'SYSTEM');
  v_actor_role text := coalesce(public.my_role(), 'STAFF');
begin
  select * into v_row from public.expense_claims where id = p_claim_id for update;
  if not found then
    raise exception 'Expense claim not found.';
  end if;

  if not (public.is_management() or v_row.staff_id = public.my_staff_id()) then
    raise exception 'You can only edit your own expense claims.';
  end if;

  if not public.is_management() and public.is_staff_post_exit(v_row.staff_id) then
    raise exception 'This action is disabled because your Last Working Date has passed.';
  end if;

  if v_row.status <> 'PENDING' then
    raise exception 'Only Pending HR claims can be edited. Current status: %.', v_row.status;
  end if;

  if p_claim_type not in (
    'PETROL_FUEL', 'FOOD', 'TELECALLER_INCENTIVE', 'OUTDOOR_DAY',
    'OUTDOOR_NIGHT_STAY', 'EXTRA_HOURS', 'HOLIDAY_DAY', 'HOLIDAY_HOURS', 'OTHER_EXPENSE'
  ) then
    raise exception 'Invalid claim category.';
  end if;

  v_next_date := coalesce(p_expense_date, v_row.expense_date);
  perform public.assert_expense_date_in_current_month(v_next_date);

  if p_amount is null or p_amount <= 0 then
    raise exception 'Claim amount must be greater than zero.';
  end if;

  if length(btrim(coalesce(p_description, ''))) = 0 then
    raise exception 'Claim description is required.';
  end if;

  update public.expense_claims
  set claim_type = p_claim_type,
      expense_date = v_next_date,
      amount = round(p_amount, 2),
      description = btrim(p_description),
      updated_at = now()
  where id = p_claim_id
  returning * into v_row;

  insert into public.audit_logs (
    actor_uid, actor_email, actor_role, action, entity_type, entity_id, details
  ) values (
    coalesce(auth.uid()::text, 'SYSTEM'),
    v_actor_email,
    v_actor_role,
    'UPDATE_EXPENSE_CLAIM',
    'EXPENSE',
    v_row.id,
    jsonb_build_object(
      'staffId', v_row.staff_id,
      'claimType', v_row.claim_type,
      'expenseDate', v_row.expense_date,
      'amount', v_row.amount
    )::text
  );

  return v_row;
end;
$$;

revoke all on function public.update_expense_claim(text, text, date, numeric, text) from public, anon;
grant execute on function public.update_expense_claim(text, text, date, numeric, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Active-only backend payroll export RPC (deduplicated by staff_id)
--    Bank account number (masked at rest) is restricted strictly to SUPER_ADMIN.
-- ---------------------------------------------------------------------------
create or replace function public.get_active_payroll_export(p_period_id text)
returns table (
  staff_id text,
  employee_code text,
  full_name text,
  department text,
  designation text,
  account_holder_name text,
  bank_name text,
  account_number_masked text,
  ifsc text,
  mobile text,
  email text,
  monthly_salary numeric,
  payroll_days integer,
  lwp_days numeric,
  cl_days numeric,
  el_count numeric,
  late_count integer,
  extra_break_hours numeric,
  early_leave_hours numeric,
  extra_payment numeric,
  extra_hours numeric,
  extra_hours_claim numeric,
  holiday_working_days numeric,
  holiday_working_hours numeric,
  outdoor_working_days numeric,
  outstation_night_stay_days numeric,
  outdoor_claim numeric,
  expense_claims_total numeric,
  gross_additions numeric,
  total_deductions numeric,
  net_salary numeric,
  remarks text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_super_admin boolean := (public.my_role() = 'SUPER_ADMIN');
  v_days integer := coalesce(
    (select pp.days_in_month from public.payroll_periods pp where pp.id = p_period_id limit 1),
    30
  );
begin
  if not public.is_management() then
    raise exception 'HR or Super Admin access required.';
  end if;

  return query
  select distinct on (s.id)
    s.id as staff_id,
    s.employee_code,
    s.full_name,
    s.department,
    s.designation,
    coalesce(nullif(btrim(s.account_holder_name), ''), s.full_name) as account_holder_name,
    case when v_is_super_admin then coalesce(nullif(s.bank_name, ''), pr.bank_name, '') else '' end as bank_name,
    case when v_is_super_admin then coalesce(nullif(s.account_number_masked, ''), pr.account_number_masked, '') else '' end as account_number_masked,
    case when v_is_super_admin then coalesce(nullif(s.ifsc, ''), pr.ifsc, '') else '' end as ifsc,
    coalesce(s.mobile, '') as mobile,
    coalesce(nullif(btrim(s.personal_email), ''), s.google_email, '') as email,
    coalesce(pr.monthly_salary, s.monthly_salary, 0)::numeric as monthly_salary,
    coalesce(pr.payroll_days, v_days)::integer as payroll_days,
    coalesce(pr.lwp_days, 0)::numeric as lwp_days,
    coalesce(pr.cl_days, 0)::numeric as cl_days,
    coalesce(pr.el_count, 0)::numeric as el_count,
    coalesce(pr.late_count, 0)::integer as late_count,
    coalesce(pr.extra_break_hours, 0)::numeric as extra_break_hours,
    coalesce(pr.early_leave_hours, 0)::numeric as early_leave_hours,
    coalesce(pr.extra_payment, 0)::numeric as extra_payment,
    coalesce(pr.extra_hours, 0)::numeric as extra_hours,
    coalesce(pr.extra_hours_claim, 0)::numeric as extra_hours_claim,
    coalesce(pr.holiday_working_days, 0)::numeric as holiday_working_days,
    coalesce(pr.holiday_working_hours, 0)::numeric as holiday_working_hours,
    coalesce(pr.outdoor_working_days, 0)::numeric as outdoor_working_days,
    coalesce(pr.outstation_night_stay_days, 0)::numeric as outstation_night_stay_days,
    coalesce(pr.outdoor_claim, 0)::numeric as outdoor_claim,
    coalesce(pr.expense_claims_total, 0)::numeric as expense_claims_total,
    coalesce(pr.gross_additions, 0)::numeric as gross_additions,
    coalesce(pr.total_deductions, 0)::numeric as total_deductions,
    coalesce(pr.net_salary, s.monthly_salary, 0)::numeric as net_salary,
    coalesce(pr.remarks, '') as remarks
  from public.staff s
  left join public.payroll_records pr
    on pr.staff_id = s.id
   and pr.period_id = p_period_id
  where s.status = 'Active'
  order by s.id, s.employee_code asc;
end;
$$;

revoke all on function public.get_active_payroll_export(text) from public, anon;
grant execute on function public.get_active_payroll_export(text) to authenticated;
