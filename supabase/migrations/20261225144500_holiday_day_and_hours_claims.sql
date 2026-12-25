-- Add HOLIDAY_DAY and HOLIDAY_HOURS claim types to expense_claims
-- with 2-step approval (HR -> CEO) and automatic payroll_records sync
-- preserving extra_hours_claim, outdoor_claim, and outstation_night_stay_payment.

alter table public.expense_claims
  drop constraint if exists expense_claims_claim_type_check;

alter table public.expense_claims
  add constraint expense_claims_claim_type_check
  check (claim_type in (
    'PETROL_FUEL',
    'FOOD',
    'TELECALLER_INCENTIVE',
    'OUTDOOR_DAY',
    'OUTDOOR_NIGHT_STAY',
    'EXTRA_HOURS',
    'HOLIDAY_DAY',
    'HOLIDAY_HOURS',
    'OTHER_EXPENSE'
  ));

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
  v_role text := public.my_role();
  v_actor text := public.jwt_email();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_row public.expense_claims;
  v_staff public.staff;
  v_period_id text;
  v_period_status text;
  v_period_days integer;
  v_outdoor_rate numeric(10,2);
  v_night_rate numeric(10,2);
  v_extra_rate numeric(10,2);
  v_holiday_mult numeric(6,2);
  v_holiday_hourly_rate numeric(10,2);
  v_per_day_salary numeric(14,4);
  v_day_rate numeric(14,4);
  v_units numeric(6,2);
  v_pr public.payroll_records;
  v_new_outdoor_days numeric(6,2);
  v_new_night_days numeric(6,2);
  v_new_extra_hours numeric(6,2);
  v_new_holiday_days numeric(8,2);
  v_new_holiday_hours numeric(8,2);
  v_new_outdoor_pay numeric(12,2);
  v_new_night_pay numeric(12,2);
  v_new_extra_pay numeric(12,2);
  v_new_holiday_day_pay numeric(12,2);
  v_new_holiday_hourly_pay numeric(12,2);
  v_new_gross_add numeric(12,2);
  v_new_gross_earn numeric(12,2);
  v_new_net numeric(12,2);
  v_ceo_profile record;
  v_hr_profile record;
  v_staff_uid uuid;
begin
  if not public.is_management() then
    raise exception 'Only HR or Super Admin can review expense claims.';
  end if;
  if p_decision not in ('APPROVE', 'REJECT') then
    raise exception 'Invalid decision.';
  end if;

  select * into v_row
  from public.expense_claims
  where id = p_claim_id
  for update;

  if not found then
    raise exception 'Expense claim not found.';
  end if;

  select * into v_staff from public.staff where id = v_row.staff_id;
  select id into v_staff_uid
  from public.profiles p
  where lower(p.email) = lower(v_staff.google_email)
     or (v_staff.personal_email is not null and lower(p.email) = lower(v_staff.personal_email))
  limit 1;

  -- Step 1: HR reviews PENDING
  if v_row.status = 'PENDING' then
    if v_role <> 'HR' then
      raise exception 'HR must review this claim first before CEO approval.';
    end if;

    if p_decision = 'APPROVE' then
      update public.expense_claims
      set status = 'HR_APPROVED',
          hr_reviewed_by = v_actor,
          hr_reviewed_at = now(),
          hr_review_note = v_note,
          reviewed_by = v_actor,
          reviewed_at = now(),
          review_note = v_note,
          updated_at = now()
      where id = p_claim_id
      returning * into v_row;

      for v_ceo_profile in
        select p.id, p.email from public.profiles p
        join public.user_roles ur on lower(ur.email) = lower(p.email)
        where ur.role = 'SUPER_ADMIN' and p.is_active
      loop
        perform public.create_notification(
          v_ceo_profile.id,
          v_ceo_profile.email,
          auth.uid(),
          v_actor,
          'HR',
          'EXPENSE_HR_APPROVED',
          'EXPENSE',
          v_row.id,
          'Expense Claim Needs Final CEO Approval',
          v_staff.full_name || ' (' || v_row.claim_type || ' ₹' || v_row.amount || ') was approved by HR and awaits CEO final approval.'
        );
      end loop;

      if v_staff_uid is not null then
        perform public.create_notification(
          v_staff_uid,
          v_staff.google_email,
          auth.uid(),
          v_actor,
          'HR',
          'EXPENSE_HR_APPROVED',
          'EXPENSE',
          v_row.id,
          'Expense Claim Approved by HR',
          'Your ' || v_row.claim_type || ' claim of ₹' || v_row.amount || ' was approved by HR and forwarded to the CEO.'
        );
      end if;

      return v_row;
    else
      update public.expense_claims
      set status = 'REJECTED',
          hr_reviewed_by = v_actor,
          hr_reviewed_at = now(),
          hr_review_note = v_note,
          reviewed_by = v_actor,
          reviewed_at = now(),
          review_note = v_note,
          updated_at = now()
      where id = p_claim_id
      returning * into v_row;

      if v_staff_uid is not null then
        perform public.create_notification(
          v_staff_uid,
          v_staff.google_email,
          auth.uid(),
          v_actor,
          'HR',
          'EXPENSE_REJECTED',
          'EXPENSE',
          v_row.id,
          'Expense Claim Rejected',
          'Your ' || v_row.claim_type || ' claim of ₹' || v_row.amount || ' was rejected by HR.'
        );
      end if;

      return v_row;
    end if;
  end if;

  -- Step 2: CEO (SUPER_ADMIN) reviews HR_APPROVED
  if v_row.status = 'HR_APPROVED' then
    if v_role <> 'SUPER_ADMIN' then
      raise exception 'Only CEO / Super Admin can give final approval for HR-approved claims.';
    end if;

    if p_decision = 'APPROVE' then
      update public.expense_claims
      set status = 'APPROVED',
          ceo_reviewed_by = v_actor,
          ceo_reviewed_at = now(),
          ceo_review_note = v_note,
          reviewed_by = v_actor,
          reviewed_at = now(),
          review_note = v_note,
          updated_at = now()
      where id = p_claim_id
      returning * into v_row;

      if v_row.claim_type in ('OUTDOOR_DAY', 'OUTDOOR_NIGHT_STAY', 'EXTRA_HOURS', 'HOLIDAY_DAY', 'HOLIDAY_HOURS') then
        v_period_id := to_char(v_row.expense_date, 'YYYY-MM');

        select status, days_in_month into v_period_status, v_period_days
        from public.payroll_periods
        where id = v_period_id;

        if v_period_status is not null and v_period_status not in ('Finalized', 'Closed') then
          select
            coalesce(outdoor_work_rate_per_day, 250),
            coalesce(outstation_night_stay_rate, 500),
            coalesce(extra_hours_rate_per_hour, 100),
            coalesce(holiday_working_day_multiplier, 1.5),
            coalesce(holiday_hourly_rate, 150)
          into v_outdoor_rate, v_night_rate, v_extra_rate, v_holiday_mult, v_holiday_hourly_rate
          from public.payroll_rule_versions
          where status = 'Active'
          order by updated_at desc
          limit 1;

          v_outdoor_rate := coalesce(v_outdoor_rate, 250);
          v_night_rate := coalesce(v_night_rate, 500);
          v_extra_rate := coalesce(v_extra_rate, 100);
          v_holiday_mult := coalesce(v_holiday_mult, 1.5);
          v_holiday_hourly_rate := coalesce(v_holiday_hourly_rate, 150);

          select * into v_pr
          from public.payroll_records
          where period_id = v_period_id
            and staff_id = v_row.staff_id
          for update;

          if found then
            v_new_outdoor_days := coalesce(v_pr.outdoor_working_days, 0);
            v_new_night_days := coalesce(v_pr.outstation_night_stay_days, 0);
            v_new_extra_hours := coalesce(v_pr.extra_hours, 0);
            v_new_holiday_days := coalesce(v_pr.holiday_working_days, 0);
            v_new_holiday_hours := coalesce(v_pr.holiday_working_hours, 0);

            v_per_day_salary := coalesce(
              nullif(v_pr.per_day_salary, 0),
              round(coalesce(v_pr.monthly_salary, 0) / greatest(coalesce(v_period_days, 30), 1), 2)
            );
            v_day_rate := round(v_per_day_salary * v_holiday_mult, 2);

            if v_row.claim_type = 'OUTDOOR_DAY' then
              v_units := round(v_row.amount / greatest(v_outdoor_rate, 1), 2);
              v_new_outdoor_days := v_new_outdoor_days + v_units;
            elsif v_row.claim_type = 'OUTDOOR_NIGHT_STAY' then
              v_units := round(v_row.amount / greatest(v_night_rate, 1), 2);
              v_new_night_days := v_new_night_days + v_units;
            elsif v_row.claim_type = 'EXTRA_HOURS' then
              v_units := round(v_row.amount / greatest(v_extra_rate, 1), 2);
              v_new_extra_hours := v_new_extra_hours + v_units;
            elsif v_row.claim_type = 'HOLIDAY_DAY' then
              v_units := round(v_row.amount / greatest(v_day_rate, 1), 2);
              v_new_holiday_days := v_new_holiday_days + v_units;
            else
              v_units := round(v_row.amount / greatest(v_holiday_hourly_rate, 1), 2);
              v_new_holiday_hours := v_new_holiday_hours + v_units;
            end if;

            v_new_outdoor_pay := round(v_new_outdoor_days * v_outdoor_rate, 2);
            v_new_night_pay := round(v_new_night_days * v_night_rate, 2);
            v_new_extra_pay := round(v_new_extra_hours * v_extra_rate, 2);
            v_new_holiday_day_pay := round(v_new_holiday_days * v_per_day_salary * v_holiday_mult, 2);
            v_new_holiday_hourly_pay := round(v_new_holiday_hours * v_holiday_hourly_rate, 2);

            v_new_gross_add := round(
              coalesce(v_pr.extra_payment, 0) +
              v_new_extra_pay +
              coalesce(v_pr.extra_hours_claim, 0) +
              v_new_holiday_day_pay +
              v_new_outdoor_pay +
              v_new_night_pay +
              coalesce(v_pr.outdoor_claim, 0) +
              v_new_holiday_hourly_pay,
              2
            );
            v_new_gross_earn := round(coalesce(v_pr.monthly_salary, 0) + v_new_gross_add, 2);
            v_new_net := greatest(0, round(v_new_gross_earn - coalesce(v_pr.total_deductions, 0), 2));

            update public.payroll_records
            set outdoor_working_days = v_new_outdoor_days,
                outstation_night_stay_days = v_new_night_days,
                extra_hours = v_new_extra_hours,
                holiday_working_days = v_new_holiday_days,
                holiday_working_hours = v_new_holiday_hours,
                outdoor_payment = v_new_outdoor_pay,
                outstation_night_stay_payment = v_new_night_pay,
                extra_hours_payment = v_new_extra_pay,
                holiday_day_payment = v_new_holiday_day_pay,
                holiday_hourly_payment = v_new_holiday_hourly_pay,
                gross_additions = v_new_gross_add,
                gross_earnings = v_new_gross_earn,
                net_salary = v_new_net,
                updated_at = now()
            where period_id = v_period_id
              and staff_id = v_row.staff_id;

            -- Keep payroll_periods summary totals aligned
            update public.payroll_periods pp
            set total_additions = sub.sum_add,
                total_deductions = sub.sum_ded,
                total_net_payout = sub.sum_net
            from (
              select
                coalesce(sum(gross_additions), 0) as sum_add,
                coalesce(sum(total_deductions), 0) as sum_ded,
                coalesce(sum(net_salary), 0) as sum_net
              from public.payroll_records
              where period_id = v_period_id
            ) sub
            where pp.id = v_period_id;
          end if;
        end if;
      end if;

      if v_staff_uid is not null then
        perform public.create_notification(
          v_staff_uid,
          v_staff.google_email,
          auth.uid(),
          v_actor,
          'SUPER_ADMIN',
          'EXPENSE_APPROVED',
          'EXPENSE',
          v_row.id,
          'Expense Claim Final Approved',
          'Your ' || v_row.claim_type || ' claim of ₹' || v_row.amount || ' was final approved by CEO.'
        );
      end if;

      for v_hr_profile in
        select p.id, p.email from public.profiles p
        join public.user_roles ur on lower(ur.email) = lower(p.email)
        where ur.role = 'HR' and p.is_active
      loop
        perform public.create_notification(
          v_hr_profile.id,
          v_hr_profile.email,
          auth.uid(),
          v_actor,
          'SUPER_ADMIN',
          'EXPENSE_CEO_APPROVED',
          'EXPENSE',
          v_row.id,
          'Expense Claim Final Approved by CEO',
          v_staff.full_name || ' (' || v_row.claim_type || ' ₹' || v_row.amount || ') was final approved by CEO.'
        );
      end loop;

      return v_row;
    else
      update public.expense_claims
      set status = 'REJECTED',
          ceo_reviewed_by = v_actor,
          ceo_reviewed_at = now(),
          ceo_review_note = v_note,
          reviewed_by = v_actor,
          reviewed_at = now(),
          review_note = v_note,
          updated_at = now()
      where id = p_claim_id
      returning * into v_row;

      if v_staff_uid is not null then
        perform public.create_notification(
          v_staff_uid,
          v_staff.google_email,
          auth.uid(),
          v_actor,
          'SUPER_ADMIN',
          'EXPENSE_REJECTED',
          'EXPENSE',
          v_row.id,
          'Expense Claim Rejected by CEO',
          'Your ' || v_row.claim_type || ' claim of ₹' || v_row.amount || ' was rejected by CEO.'
        );
      end if;

      return v_row;
    end if;
  end if;

  raise exception 'This expense claim has already been finalized (%).', v_row.status;
end;
$$;
