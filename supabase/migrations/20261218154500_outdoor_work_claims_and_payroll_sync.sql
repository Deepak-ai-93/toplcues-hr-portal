-- Allow staff to claim OUTDOOR_DAY and OUTDOOR_NIGHT_STAY via expense_claims
-- and automatically include approved outdoor claims in that month's payroll_records.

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
    'OTHER_EXPENSE'
  ));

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
  v_period_id text;
  v_period_status text;
  v_outdoor_rate numeric(10,2);
  v_night_rate numeric(10,2);
  v_units numeric(6,2);
  v_pr public.payroll_records;
  v_new_outdoor_days numeric(6,2);
  v_new_night_days numeric(6,2);
  v_new_outdoor_pay numeric(12,2);
  v_new_night_pay numeric(12,2);
  v_new_gross_add numeric(12,2);
  v_new_gross_earn numeric(12,2);
  v_new_net numeric(12,2);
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

  -- Auto-include approved outdoor work claims into the open payroll record for that month
  if p_decision = 'APPROVE' and v_row.claim_type in ('OUTDOOR_DAY', 'OUTDOOR_NIGHT_STAY') then
    v_period_id := to_char(v_row.expense_date, 'YYYY-MM');

    select status into v_period_status
    from public.payroll_periods
    where id = v_period_id;

    if v_period_status is not null and v_period_status not in ('Finalized', 'Closed') then
      select
        coalesce(outdoor_work_rate_per_day, 250),
        coalesce(outstation_night_stay_rate, 500)
      into v_outdoor_rate, v_night_rate
      from public.payroll_rule_versions
      where status = 'Active'
      order by updated_at desc
      limit 1;

      v_outdoor_rate := coalesce(v_outdoor_rate, 250);
      v_night_rate := coalesce(v_night_rate, 500);

      select * into v_pr
      from public.payroll_records
      where period_id = v_period_id
        and staff_id = v_row.staff_id
      for update;

      if found then
        if v_row.claim_type = 'OUTDOOR_DAY' then
          v_units := round(v_row.amount / greatest(v_outdoor_rate, 1), 2);
          v_new_outdoor_days := coalesce(v_pr.outdoor_working_days, 0) + v_units;
          v_new_night_days := coalesce(v_pr.outstation_night_stay_days, 0);
        else
          v_units := round(v_row.amount / greatest(v_night_rate, 1), 2);
          v_new_outdoor_days := coalesce(v_pr.outdoor_working_days, 0);
          v_new_night_days := coalesce(v_pr.outstation_night_stay_days, 0) + v_units;
        end if;

        v_new_outdoor_pay := round(v_new_outdoor_days * v_outdoor_rate, 2);
        v_new_night_pay := round(v_new_night_days * v_night_rate, 2);
        v_new_gross_add := round(
          coalesce(v_pr.extra_payment, 0) +
          coalesce(v_pr.extra_hours_payment, 0) +
          coalesce(v_pr.holiday_day_payment, 0) +
          v_new_outdoor_pay +
          v_new_night_pay +
          coalesce(v_pr.holiday_hourly_payment, 0),
          2
        );
        v_new_gross_earn := round(coalesce(v_pr.monthly_salary, 0) + v_new_gross_add, 2);
        v_new_net := greatest(0, round(v_new_gross_earn - coalesce(v_pr.total_deductions, 0), 2));

        update public.payroll_records
        set outdoor_working_days = v_new_outdoor_days,
            outstation_night_stay_days = v_new_night_days,
            outdoor_payment = v_new_outdoor_pay,
            outstation_night_stay_payment = v_new_night_pay,
            gross_additions = v_new_gross_add,
            gross_earnings = v_new_gross_earn,
            net_salary = v_new_net,
            updated_at = now()
        where period_id = v_period_id
          and staff_id = v_row.staff_id;
      end if;
    end if;
  end if;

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
