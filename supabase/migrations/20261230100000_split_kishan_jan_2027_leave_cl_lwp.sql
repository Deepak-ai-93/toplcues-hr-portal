-- Split Kishan Gohel (staff_emp_008 / EMP-006) Jan 2027 3-day LWP request (14-16 Jan)
-- into 1 day CL (2027-01-14) + 2 days LWP (2027-01-15 to 2027-01-16), because he had
-- 0 CL/EL used in January 2027 and the auto-classifier previously fell back to full LWP
-- for multi-day ranges exceeding the remaining CL allowance.

do $$
declare
  v_orig_id text := 'e2eb2192-62ff-406a-b21a-4feaac68c76e';
  v_new_lwp_id text := 'e2eb2192-62ff-406a-b21a-4feaac68c76f';
  v_orig record;
  v_lwp_deduction numeric(12,2);
  v_other_deductions numeric(12,2);
begin
  select *
  into v_orig
  from public.leave_requests
  where id = v_orig_id
    and staff_id = 'staff_emp_008'
    and leave_type = 'LWP'
    and leave_month = '2027-01'
    and start_date = date '2027-01-14'
    and end_date = date '2027-01-16'
    and days = 3;

  if found then
    -- 1) Convert original row into 2027-01-14 (1 day CL).
    --    Trigger trg_sync_leave_request_points removes the old -3.00 LWP point entry
    --    because CL is neutral (0 points).
    update public.leave_requests
    set leave_type = 'CL',
        start_date = date '2027-01-14',
        end_date = date '2027-01-14',
        days = 1,
        review_note = coalesce(nullif(trim(review_note), '') || E'\n', '')
          || 'Split 3-day request (14-16 Jan): 14 Jan counted as CL (1 day), 15-16 Jan as LWP (2 days).',
        updated_at = now()
    where id = v_orig_id;

    -- 2) Insert 2027-01-15 to 2027-01-16 (2 days LWP) preserving original approval metadata.
    --    Trigger trg_sync_leave_request_points automatically creates the -2.00 LWP point entry
    --    for period 2027-01.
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
      date '2027-01-15',
      date '2027-01-16',
      2,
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
      'Split from ' || v_orig_id || ' (14 Jan = CL, 15-16 Jan = LWP).',
      v_orig.created_at,
      now()
    )
    on conflict (id) do nothing;

    -- 3) If a period-level LEAVE_LWP summary point row already exists (i.e., payroll
    --    has already been calculated for 2027-01), update it to 2.00 and avoid
    --    double-counting the per-request trigger rows.
    if exists (
      select 1
      from public.staff_points
      where staff_id = 'staff_emp_008'
        and period_id = '2027-01'
        and reference_id = 'staff_emp_008:2027-01:LEAVE_LWP'
    ) then
      delete from public.staff_points
      where reference_id in (v_orig_id, v_new_lwp_id);

      update public.staff_points
      set points = 2.00,
          reason = 'LWP: 2.00 days'
      where staff_id = 'staff_emp_008'
        and period_id = '2027-01'
        and reference_id = 'staff_emp_008:2027-01:LEAVE_LWP';
    end if;

    -- 4) If an open draft payroll record already exists for 2027-01, recalculate it
    --    (CL 1.00, LWP 2.00).
    select
      round(2.00 * (monthly_salary / nullif(payroll_days, 0)), 2),
      coalesce(excess_cl_deduction, 0)
        + coalesce(extra_el_deduction, 0)
        + coalesce(late_deduction, 0)
        + coalesce(extra_break_deduction, 0)
        + coalesce(early_leave_deduction, 0)
    into v_lwp_deduction, v_other_deductions
    from public.payroll_records
    where id = '2027-01_staff_emp_008'
      and slip_status = 'NotGenerated';

    if v_lwp_deduction is not null then
      update public.payroll_records
      set cl_days = 1.00,
          lwp_days = 2.00,
          lwp_deduction = v_lwp_deduction,
          total_deductions = round(v_lwp_deduction + v_other_deductions, 2),
          net_salary = round(
            monthly_salary + coalesce(gross_additions, 0) - (v_lwp_deduction + v_other_deductions),
            2
          ),
          updated_at = now()
      where id = '2027-01_staff_emp_008'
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
      'Split Kishan Gohel (EMP-006) Jan 2027 3-day LWP (14-16 Jan) into 1 CL (14 Jan) + 2 LWP (15-16 Jan) and updated 2027-01 LWP points to 2.00.',
      now(),
      now()
    );
  end if;
end $$;
