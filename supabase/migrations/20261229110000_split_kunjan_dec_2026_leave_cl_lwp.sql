-- Split Kunjan Mandaliya (staff_emp_019) Dec 2026 2-day LWP request (25-26 Dec)
-- into 1 day CL (2026-12-25) + 1 day LWP (2026-12-26), because she had 0 CL/EL
-- used in December 2026 and the auto-classifier previously fell back to full LWP
-- for multi-day ranges exceeding the remaining CL allowance.

do $$
declare
  v_orig_id text := 'fbc15bbe-b4d3-49c3-8ff3-17893b416d60';
  v_new_lwp_id text := 'fbc15bbe-b4d3-49c3-8ff3-17893b416d61';
  v_orig record;
  v_lwp_deduction numeric(12,2);
  v_other_deductions numeric(12,2);
begin
  select *
  into v_orig
  from public.leave_requests
  where id = v_orig_id
    and staff_id = 'staff_emp_019'
    and leave_type = 'LWP'
    and start_date = date '2026-12-25'
    and end_date = date '2026-12-26'
    and days = 2;

  if found then
    -- 1) Convert original row into 2026-12-25 (1 day CL)
    update public.leave_requests
    set leave_type = 'CL',
        start_date = date '2026-12-25',
        end_date = date '2026-12-25',
        days = 1,
        review_note = coalesce(nullif(trim(review_note), '') || E'\n', '')
          || 'Split 2-day request (25-26 Dec): 25 Dec counted as CL (1 day), 26 Dec as LWP (1 day).',
        updated_at = now()
    where id = v_orig_id;

    -- 2) Insert 2026-12-26 (1 day LWP) preserving original approval metadata
    insert into public.leave_requests (
      id,
      staff_id,
      leave_type,
      leave_duration,
      leave_hours,
      start_date,
      end_date,
      days,
      leave_month,
      reason,
      status,
      policy_outcome,
      cutoff_applied,
      applied_by_uid,
      applied_by_email,
      applied_on_behalf,
      submitted_at_utc,
      company_timezone,
      hr_reviewed_by,
      hr_reviewed_at,
      hr_review_note,
      ceo_reviewed_by,
      ceo_reviewed_at,
      ceo_review_note,
      reviewed_by,
      reviewed_at,
      review_note,
      created_at,
      updated_at
    )
    values (
      v_new_lwp_id,
      v_orig.staff_id,
      'LWP',
      v_orig.leave_duration,
      v_orig.leave_hours,
      date '2026-12-26',
      date '2026-12-26',
      1,
      v_orig.leave_month,
      v_orig.reason,
      v_orig.status,
      v_orig.policy_outcome,
      v_orig.cutoff_applied,
      v_orig.applied_by_uid,
      v_orig.applied_by_email,
      v_orig.applied_on_behalf,
      v_orig.submitted_at_utc,
      v_orig.company_timezone,
      v_orig.hr_reviewed_by,
      v_orig.hr_reviewed_at,
      v_orig.hr_review_note,
      v_orig.ceo_reviewed_by,
      v_orig.ceo_reviewed_at,
      v_orig.ceo_review_note,
      v_orig.reviewed_by,
      v_orig.reviewed_at,
      'Split from ' || v_orig_id || ' (25 Dec = CL, 26 Dec = LWP).',
      v_orig.created_at,
      now()
    )
    on conflict (id) do nothing;

    -- 3) Avoid double-counting LWP points: remove the per-request trigger row
    --    and update the existing period-level LEAVE_LWP row from 2.00 to 1.00.
    delete from public.staff_points
    where reference_id in (v_orig_id, v_new_lwp_id);

    update public.staff_points
    set points = 1.00,
        reason = 'LWP: 1.00 days'
    where staff_id = 'staff_emp_019'
      and period_id = '2026-12'
      and reference_id = 'staff_emp_019:2026-12:LEAVE_LWP';

    -- 4) Recalculate Kunjan's open Dec 2026 draft payroll record (CL 1, LWP 1)
    select
      round(1.00 * (monthly_salary / nullif(payroll_days, 0)), 2),
      coalesce(excess_cl_deduction, 0)
        + coalesce(extra_el_deduction, 0)
        + coalesce(late_deduction, 0)
        + coalesce(extra_break_deduction, 0)
        + coalesce(early_leave_deduction, 0)
    into v_lwp_deduction, v_other_deductions
    from public.payroll_records
    where id = '2026-12_staff_emp_019'
      and slip_status = 'NotGenerated';

    if v_lwp_deduction is not null then
      update public.payroll_records
      set cl_days = 1.00,
          lwp_days = 1.00,
          lwp_deduction = v_lwp_deduction,
          total_deductions = round(v_lwp_deduction + v_other_deductions, 2),
          net_salary = round(
            monthly_salary + coalesce(gross_additions, 0) - (v_lwp_deduction + v_other_deductions),
            2
          ),
          updated_at = now()
      where id = '2026-12_staff_emp_019'
        and slip_status = 'NotGenerated';
    end if;

    -- 5) Audit trail
    insert into public.audit_logs (
      id, actor_uid, actor_email, actor_role, action, entity_type, entity_id, details, timestamp, created_at
    )
    values (
      gen_random_uuid()::text,
      'SYSTEM',
      'SYSTEM',
      'SYSTEM',
      'SPLIT_LEAVE_CL_LWP',
      'LEAVE',
      v_orig_id,
      'Split Kunjan Mandaliya (EMP-026) Dec 2026 2-day LWP (25-26 Dec) into 1 CL (25 Dec) + 1 LWP (26 Dec) and updated 2026-12 draft payroll & LWP points.',
      now(),
      now()
    );
  end if;
end $$;
