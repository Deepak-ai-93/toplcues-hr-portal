-- Add separate editable Extra Hours Claim and Outdoor Claim amount fields to payroll_records
-- and preserve them whenever review_expense_claim recalculates gross_additions.

alter table public.payroll_records
  add column if not exists extra_hours_claim numeric(14, 2) not null default 0,
  add column if not exists outdoor_claim numeric(14, 2) not null default 0;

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
  v_outdoor_rate numeric(10,2);
  v_night_rate numeric(10,2);
  v_extra_rate numeric(10,2);
  v_units numeric(6,2);
  v_pr public.payroll_records;
  v_new_outdoor_days numeric(6,2);
  v_new_night_days numeric(6,2);
  v_new_extra_hours numeric(6,2);
  v_new_outdoor_pay numeric(12,2);
  v_new_night_pay numeric(12,2);
  v_new_extra_pay numeric(12,2);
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

      if v_row.claim_type in ('OUTDOOR_DAY', 'OUTDOOR_NIGHT_STAY', 'EXTRA_HOURS') then
        v_period_id := to_char(v_row.expense_date, 'YYYY-MM');

        select status into v_period_status
        from public.payroll_periods
        where id = v_period_id;

        if v_period_status is not null and v_period_status not in ('Finalized', 'Closed') then
          select
            coalesce(outdoor_work_rate_per_day, 250),
            coalesce(outstation_night_stay_rate, 500),
            coalesce(extra_hours_rate_per_hour, 100)
          into v_outdoor_rate, v_night_rate, v_extra_rate
          from public.payroll_rule_versions
          where status = 'Active'
          order by updated_at desc
          limit 1;

          v_outdoor_rate := coalesce(v_outdoor_rate, 250);
          v_night_rate := coalesce(v_night_rate, 500);
          v_extra_rate := coalesce(v_extra_rate, 100);

          select * into v_pr
          from public.payroll_records
          where period_id = v_period_id
            and staff_id = v_row.staff_id
          for update;

          if found then
            v_new_outdoor_days := coalesce(v_pr.outdoor_working_days, 0);
            v_new_night_days := coalesce(v_pr.outstation_night_stay_days, 0);
            v_new_extra_hours := coalesce(v_pr.extra_hours, 0);

            if v_row.claim_type = 'OUTDOOR_DAY' then
              v_units := round(v_row.amount / greatest(v_outdoor_rate, 1), 2);
              v_new_outdoor_days := v_new_outdoor_days + v_units;
            elsif v_row.claim_type = 'OUTDOOR_NIGHT_STAY' then
              v_units := round(v_row.amount / greatest(v_night_rate, 1), 2);
              v_new_night_days := v_new_night_days + v_units;
            else
              v_units := round(v_row.amount / greatest(v_extra_rate, 1), 2);
              v_new_extra_hours := v_new_extra_hours + v_units;
            end if;

            v_new_outdoor_pay := round(v_new_outdoor_days * v_outdoor_rate, 2);
            v_new_night_pay := round(v_new_night_days * v_night_rate, 2);
            v_new_extra_pay := round(v_new_extra_hours * v_extra_rate, 2);
            v_new_gross_add := round(
              coalesce(v_pr.extra_payment, 0) +
              v_new_extra_pay +
              coalesce(v_pr.extra_hours_claim, 0) +
              coalesce(v_pr.holiday_day_payment, 0) +
              v_new_outdoor_pay +
              v_new_night_pay +
              coalesce(v_pr.outdoor_claim, 0) +
              coalesce(v_pr.holiday_hourly_payment, 0),
              2
            );
            v_new_gross_earn := round(coalesce(v_pr.monthly_salary, 0) + v_new_gross_add, 2);
            v_new_net := greatest(0, round(v_new_gross_earn - coalesce(v_pr.total_deductions, 0), 2));

            update public.payroll_records
            set outdoor_working_days = v_new_outdoor_days,
                outstation_night_stay_days = v_new_night_days,
                extra_hours = v_new_extra_hours,
                outdoor_payment = v_new_outdoor_pay,
                outstation_night_stay_payment = v_new_night_pay,
                extra_hours_payment = v_new_extra_pay,
                gross_additions = v_new_gross_add,
                gross_earnings = v_new_gross_earn,
                net_salary = v_new_net,
                updated_at = now()
            where period_id = v_period_id
              and staff_id = v_row.staff_id;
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
