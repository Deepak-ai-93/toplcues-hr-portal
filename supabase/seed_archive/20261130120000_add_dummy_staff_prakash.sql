-- Add the requested dummy/test employee and July 2026 payroll data.
do $$
declare
  v_staff_id text := 'staff_emp005';
  v_period_id text := '2026-07';
  v_now timestamptz := now();
begin
  insert into public.staff (
    id, employee_code, full_name, google_email, personal_email,
    department, designation, date_of_joining, employment_type, work_location,
    monthly_salary, salary_effective_date, status, notes,
    bank_verification_status, created_at, updated_at
  ) values (
    v_staff_id, 'TCS-105', 'Prakash', 'prakash.dummy@topclues.in',
    'prakash.dummy@topclues.in', 'Testing', 'Dummy', '2026-01-01',
    'Full-Time', 'Bengaluru HQ', 31000, '2026-01-01', 'Active', 'test',
    'Pending', v_now, v_now
  ) on conflict (id) do update set
    employee_code = excluded.employee_code,
    full_name = excluded.full_name,
    google_email = excluded.google_email,
    personal_email = excluded.personal_email,
    department = excluded.department,
    designation = excluded.designation,
    date_of_joining = excluded.date_of_joining,
    monthly_salary = excluded.monthly_salary,
    salary_effective_date = excluded.salary_effective_date,
    status = excluded.status,
    notes = excluded.notes,
    updated_at = v_now;

  insert into public.salary_history (
    id, staff_id, monthly_salary, effective_from, changed_by, reason, changed_at
  ) values (
    'salary_history_staff_emp005_2026-01-01', v_staff_id, 31000,
    '2026-01-01', 'ceo@topclues.in', 'Initial dummy/test employee salary', v_now
  ) on conflict (id) do update set
    monthly_salary = excluded.monthly_salary,
    effective_from = excluded.effective_from,
    reason = excluded.reason,
    changed_at = v_now;

  insert into public.payroll_records (
    period_id, staff_id, id, employee_code, full_name, department, designation,
    date_of_joining, monthly_salary, lwp_days, cl_days, el_count, late_count,
    extra_break_hours, early_leave_hours, extra_payment, extra_hours,
    holiday_working_days, outdoor_working_days, holiday_working_hours,
    payroll_days, per_day_salary, lwp_deduction, allowed_el_within_cl,
    excess_cl_days, excess_cl_deduction, extra_el_count, extra_el_deduction,
    chargeable_late_days, late_deduction, extra_break_deduction,
    early_leave_deduction, extra_hours_payment, holiday_day_payment,
    outdoor_payment, holiday_hourly_payment, gross_additions, gross_earnings,
    total_deductions, net_salary, remarks, slip_version, slip_status,
    email_status, terms_version_id, rule_version_id, updated_at
  ) values (
    v_period_id, v_staff_id, v_staff_id, 'TCS-105', 'Prakash', 'Testing', 'Dummy',
    '2026-01-01', 31000, 4, 4, 2, 0, 0, 0, 0, 8, 2, 0.5, 0,
    31, 1000.00, 4000.00, 1, 3, 3000.00, 1, 1500.00, 0, 0.00, 0.00,
    0.00, 800.00, 3000.00, 250.00, 0.00, 4050.00, 35050.00, 8500.00,
    26550.00, 'July 2026 test payroll - Prakash', 1, 'Generated', 'NotSent',
    'terms-v1.0', 'rules-v1.0', v_now
  ) on conflict (period_id, staff_id) do update set
    employee_code = excluded.employee_code,
    full_name = excluded.full_name,
    department = excluded.department,
    designation = excluded.designation,
    date_of_joining = excluded.date_of_joining,
    monthly_salary = excluded.monthly_salary,
    lwp_days = excluded.lwp_days,
    cl_days = excluded.cl_days,
    el_count = excluded.el_count,
    late_count = excluded.late_count,
    extra_break_hours = excluded.extra_break_hours,
    early_leave_hours = excluded.early_leave_hours,
    extra_payment = excluded.extra_payment,
    extra_hours = excluded.extra_hours,
    holiday_working_days = excluded.holiday_working_days,
    outdoor_working_days = excluded.outdoor_working_days,
    holiday_working_hours = excluded.holiday_working_hours,
    payroll_days = excluded.payroll_days,
    per_day_salary = excluded.per_day_salary,
    lwp_deduction = excluded.lwp_deduction,
    allowed_el_within_cl = excluded.allowed_el_within_cl,
    excess_cl_days = excluded.excess_cl_days,
    excess_cl_deduction = excluded.excess_cl_deduction,
    extra_el_count = excluded.extra_el_count,
    extra_el_deduction = excluded.extra_el_deduction,
    chargeable_late_days = excluded.chargeable_late_days,
    late_deduction = excluded.late_deduction,
    extra_break_deduction = excluded.extra_break_deduction,
    early_leave_deduction = excluded.early_leave_deduction,
    extra_hours_payment = excluded.extra_hours_payment,
    holiday_day_payment = excluded.holiday_day_payment,
    outdoor_payment = excluded.outdoor_payment,
    holiday_hourly_payment = excluded.holiday_hourly_payment,
    gross_additions = excluded.gross_additions,
    gross_earnings = excluded.gross_earnings,
    total_deductions = excluded.total_deductions,
    net_salary = excluded.net_salary,
    remarks = excluded.remarks,
    updated_at = v_now;
end
$$;
