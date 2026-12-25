-- Sync ALL approved expense & incentive claims (including PETROL_FUEL, FOOD,
-- TELECALLER_INCENTIVE, OTHER_EXPENSE) into payroll_records.expense_claims_total,
-- restore any approved OUTDOOR_DAY / OUTDOOR_NIGHT_STAY / EXTRA_HOURS / HOLIDAY_DAY /
-- HOLIDAY_HOURS claims lost before the night-stay fix, and keep payroll_periods totals aligned.

alter table public.payroll_records
  add column if not exists expense_claims_total numeric(14, 2) not null default 0;

-- 1. Update review_expense_claim so ALL 9 claim types sync cleanly into payroll_records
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
  v_new_expense_claims_total numeric(14,2);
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
          v_new_expense_claims_total := coalesce(v_pr.expense_claims_total, 0);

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
          elsif v_row.claim_type = 'HOLIDAY_HOURS' then
            v_units := round(v_row.amount / greatest(v_holiday_hourly_rate, 1), 2);
            v_new_holiday_hours := v_new_holiday_hours + v_units;
          else
            -- Re-sum ALL approved reimbursement/incentive claims idempotently
            select coalesce(round(sum(ec.amount), 2), 0)
            into v_new_expense_claims_total
            from public.expense_claims ec
            where ec.staff_id = v_row.staff_id
              and ec.status = 'APPROVED'
              and to_char(ec.expense_date, 'YYYY-MM') = v_period_id
              and ec.claim_type in ('PETROL_FUEL', 'FOOD', 'TELECALLER_INCENTIVE', 'OTHER_EXPENSE');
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
            v_new_holiday_hourly_pay +
            v_new_expense_claims_total,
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
              expense_claims_total = v_new_expense_claims_total,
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

-- 2. Keep sync_attendance_to_draft_payroll preserving expense_claims_total
create or replace function public.sync_attendance_to_draft_payroll(
  p_period_id text,
  p_include_extra_hours boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_period_status text;
  v_rules public.payroll_rule_versions;
  v_row record;
  v_pr public.payroll_records;
  v_updated integer := 0;
  v_extra_break_ded numeric(14, 2);
  v_early_leave_ded numeric(14, 2);
  v_late_charge_days numeric(8, 2);
  v_late_ded numeric(14, 2);
  v_extra_hours_val numeric(8, 2);
  v_extra_hours_pay numeric(14, 2);
  v_new_gross_add numeric(14, 2);
  v_new_gross_earn numeric(14, 2);
  v_new_tot_ded numeric(14, 2);
  v_new_net numeric(14, 2);
begin
  if not public.is_management() then
    raise exception 'Only HR or Super Admin can sync attendance to payroll.';
  end if;

  select status into v_period_status
  from public.payroll_periods
  where id = p_period_id;

  if v_period_status is null then
    raise exception 'Payroll period % does not exist yet. Open Payroll & Attendance for that month first.', p_period_id;
  end if;

  if v_period_status in ('Finalized', 'Closed') then
    raise exception 'Cannot sync attendance into a % payroll period.', v_period_status;
  end if;

  select * into v_rules
  from public.payroll_rule_versions
  where status = 'Active'
  order by updated_at desc
  limit 1;

  for v_row in select * from public.get_monthly_attendance_summary(p_period_id)
  loop
    select * into v_pr
    from public.payroll_records
    where period_id = p_period_id
      and staff_id = v_row.staff_id
    for update;

    if found then
      v_late_charge_days := floor(greatest(0, v_row.late_count - coalesce(v_rules.late_allowed_grace, 2))::numeric / greatest(1, coalesce(v_rules.lates_per_deduction_block, 2))) * coalesce(v_rules.late_penalty_days_per_pair, 0.5);
      v_late_ded := round(coalesce(v_pr.per_day_salary, 0) * v_late_charge_days, 2);
      v_extra_break_ded := round(v_row.extra_break_hours * coalesce(v_rules.extra_break_rate_per_hour, 50), 2);
      v_early_leave_ded := round(v_row.early_leave_hours * coalesce(v_rules.early_leave_rate_per_hour, 50), 2);

      v_extra_hours_val := case when p_include_extra_hours then v_row.extra_hours else coalesce(v_pr.extra_hours, 0) end;
      v_extra_hours_pay := round(v_extra_hours_val * coalesce(v_rules.extra_hours_rate_per_hour, 100), 2);

      v_new_gross_add := round(
        coalesce(v_pr.extra_payment, 0) +
        v_extra_hours_pay +
        coalesce(v_pr.extra_hours_claim, 0) +
        coalesce(v_pr.holiday_day_payment, 0) +
        coalesce(v_pr.outdoor_payment, 0) +
        coalesce(v_pr.outstation_night_stay_payment, 0) +
        coalesce(v_pr.outdoor_claim, 0) +
        coalesce(v_pr.holiday_hourly_payment, 0) +
        coalesce(v_pr.expense_claims_total, 0),
        2
      );
      v_new_gross_earn := round(coalesce(v_pr.monthly_salary, 0) + v_new_gross_add, 2);
      v_new_tot_ded := round(
        coalesce(v_pr.lwp_deduction, 0) +
        coalesce(v_pr.excess_cl_deduction, 0) +
        coalesce(v_pr.extra_el_deduction, 0) +
        v_late_ded +
        v_extra_break_ded +
        v_early_leave_ded,
        2
      );
      v_new_net := greatest(0, round(v_new_gross_earn - v_new_tot_ded, 2));

      update public.payroll_records
      set late_count = v_row.late_count,
          chargeable_late_days = v_late_charge_days,
          late_deduction = v_late_ded,
          extra_break_hours = v_row.extra_break_hours,
          extra_break_deduction = v_extra_break_ded,
          early_leave_hours = v_row.early_leave_hours,
          early_leave_deduction = v_early_leave_ded,
          extra_hours = v_extra_hours_val,
          extra_hours_payment = v_extra_hours_pay,
          gross_additions = v_new_gross_add,
          gross_earnings = v_new_gross_earn,
          total_deductions = v_new_tot_ded,
          net_salary = v_new_net,
          updated_at = now()
      where period_id = p_period_id
        and staff_id = v_row.staff_id;

      v_updated := v_updated + 1;
    end if;
  end loop;

  insert into public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, entity_type, entity_id, timestamp, details
  ) values (
    gen_random_uuid()::text,
    auth.uid()::text,
    coalesce(nullif(public.jwt_email(), ''), 'HR'),
    coalesce(public.my_role(), 'HR'),
    'SYNC_ATTENDANCE_TO_PAYROLL',
    'PAYROLL',
    p_period_id,
    now(),
    json_build_object('updatedRecords', v_updated, 'includeExtraHours', p_include_extra_hours)::text
  );

  return jsonb_build_object('periodId', p_period_id, 'updatedRecords', v_updated);
end;
$$;

-- 3. Idempotent backfill for all open payroll periods (syncs already-approved claims!)
do $$
declare
  v_outdoor_rate numeric(10,2);
  v_night_rate numeric(10,2);
  v_extra_rate numeric(10,2);
  v_holiday_mult numeric(6,2);
  v_holiday_hourly_rate numeric(10,2);
  v_rec record;
  v_per_day numeric(14,4);
  v_day_rate numeric(14,4);
  v_exp_total numeric(14,2);
  v_app_outdoor_days numeric(8,2);
  v_app_night_days numeric(8,2);
  v_app_extra_hrs numeric(8,2);
  v_app_hol_days numeric(8,2);
  v_app_hol_hrs numeric(8,2);
  v_final_outdoor_days numeric(8,2);
  v_final_night_days numeric(8,2);
  v_final_extra_hrs numeric(8,2);
  v_final_hol_days numeric(8,2);
  v_final_hol_hrs numeric(8,2);
  v_outdoor_pay numeric(12,2);
  v_night_pay numeric(12,2);
  v_extra_pay numeric(12,2);
  v_hol_day_pay numeric(12,2);
  v_hol_hr_pay numeric(12,2);
  v_gross_add numeric(14,2);
  v_gross_earn numeric(14,2);
  v_net numeric(14,2);
  v_period record;
begin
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

  for v_rec in
    select pr.*, pp.days_in_month
    from public.payroll_records pr
    join public.payroll_periods pp on pp.id = pr.period_id
    where pp.status not in ('Finalized', 'Closed')
  loop
    v_per_day := coalesce(
      nullif(v_rec.per_day_salary, 0),
      round(coalesce(v_rec.monthly_salary, 0) / greatest(coalesce(v_rec.days_in_month, 30), 1), 2)
    );
    v_day_rate := round(v_per_day * v_holiday_mult, 2);

    select
      coalesce(round(sum(case when claim_type in ('PETROL_FUEL', 'FOOD', 'TELECALLER_INCENTIVE', 'OTHER_EXPENSE') then amount else 0 end), 2), 0),
      coalesce(round(sum(case when claim_type = 'OUTDOOR_DAY' then amount / greatest(v_outdoor_rate, 1) else 0 end), 2), 0),
      coalesce(round(sum(case when claim_type = 'OUTDOOR_NIGHT_STAY' then amount / greatest(v_night_rate, 1) else 0 end), 2), 0),
      coalesce(round(sum(case when claim_type = 'EXTRA_HOURS' then amount / greatest(v_extra_rate, 1) else 0 end), 2), 0),
      coalesce(round(sum(case when claim_type = 'HOLIDAY_DAY' then amount / greatest(v_day_rate, 1) else 0 end), 2), 0),
      coalesce(round(sum(case when claim_type = 'HOLIDAY_HOURS' then amount / greatest(v_holiday_hourly_rate, 1) else 0 end), 2), 0)
    into v_exp_total, v_app_outdoor_days, v_app_night_days, v_app_extra_hrs, v_app_hol_days, v_app_hol_hrs
    from public.expense_claims ec
    where ec.staff_id = v_rec.staff_id
      and ec.status = 'APPROVED'
      and to_char(ec.expense_date, 'YYYY-MM') = v_rec.period_id;

    v_final_outdoor_days := greatest(coalesce(v_rec.outdoor_working_days, 0), v_app_outdoor_days);
    v_final_night_days := greatest(coalesce(v_rec.outstation_night_stay_days, 0), v_app_night_days);
    v_final_extra_hrs := greatest(coalesce(v_rec.extra_hours, 0), v_app_extra_hrs);
    v_final_hol_days := greatest(coalesce(v_rec.holiday_working_days, 0), v_app_hol_days);
    v_final_hol_hrs := greatest(coalesce(v_rec.holiday_working_hours, 0), v_app_hol_hrs);

    v_outdoor_pay := round(v_final_outdoor_days * v_outdoor_rate, 2);
    v_night_pay := round(v_final_night_days * v_night_rate, 2);
    v_extra_pay := round(v_final_extra_hrs * v_extra_rate, 2);
    v_hol_day_pay := round(v_final_hol_days * v_per_day * v_holiday_mult, 2);
    v_hol_hr_pay := round(v_final_hol_hrs * v_holiday_hourly_rate, 2);

    v_gross_add := round(
      coalesce(v_rec.extra_payment, 0) +
      v_extra_pay +
      coalesce(v_rec.extra_hours_claim, 0) +
      v_hol_day_pay +
      v_outdoor_pay +
      v_night_pay +
      coalesce(v_rec.outdoor_claim, 0) +
      v_hol_hr_pay +
      v_exp_total,
      2
    );
    v_gross_earn := round(coalesce(v_rec.monthly_salary, 0) + v_gross_add, 2);
    v_net := greatest(0, round(v_gross_earn - coalesce(v_rec.total_deductions, 0), 2));

    update public.payroll_records
    set outdoor_working_days = v_final_outdoor_days,
        outstation_night_stay_days = v_final_night_days,
        extra_hours = v_final_extra_hrs,
        holiday_working_days = v_final_hol_days,
        holiday_working_hours = v_final_hol_hrs,
        expense_claims_total = v_exp_total,
        outdoor_payment = v_outdoor_pay,
        outstation_night_stay_payment = v_night_pay,
        extra_hours_payment = v_extra_pay,
        holiday_day_payment = v_hol_day_pay,
        holiday_hourly_payment = v_hol_hr_pay,
        gross_additions = v_gross_add,
        gross_earnings = v_gross_earn,
        net_salary = v_net,
        updated_at = now()
    where period_id = v_rec.period_id
      and staff_id = v_rec.staff_id;
  end loop;

  for v_period in
    select id from public.payroll_periods where status not in ('Finalized', 'Closed')
  loop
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
      where period_id = v_period.id
    ) sub
    where pp.id = v_period.id;
  end loop;
end
$$;

notify pgrst, 'reload schema';
