-- Swap mistakenly attributed December 2026 entries between Riddhi Ambasana and Riddhi Joshi:
--   1. 5 Dec 2026 full-day CL leave -> Riddhi Joshi (staff_topcluesriddhi)
--   2. 2 Dec 2026 1 hour extra (₹100) -> Riddhi Ambasana (staff_emp_009)

-- 1. Move 2026-12-05 full-day leave request to Riddhi Joshi (staff_topcluesriddhi)
update public.leave_requests
set id = 'csv_2026_12_staff_topcluesriddhi_05',
    staff_id = 'staff_topcluesriddhi',
    updated_at = now()
where id = 'csv_2026_12_staff_emp_009_05'
  and staff_id = 'staff_emp_009';

-- 2. Update December 2026 payroll record for Riddhi Ambasana (staff_emp_009): 0 CL, +1h extra (₹100)
update public.payroll_records
set cl_days = 0.00,
    extra_hours = 1.00,
    extra_hours_payment = 100.00,
    gross_additions = 100.00,
    gross_earnings = monthly_salary + 100.00,
    net_salary = (monthly_salary + 100.00) - total_deductions,
    updated_at = now()
where period_id = '2026-12'
  and staff_id = 'staff_emp_009';

-- 3. Update December 2026 payroll record for Riddhi Joshi (staff_topcluesriddhi): 1 CL, 0h extra
update public.payroll_records
set cl_days = 1.00,
    extra_hours = 0.00,
    extra_hours_payment = 0.00,
    gross_additions = 0.00,
    gross_earnings = monthly_salary,
    net_salary = monthly_salary - total_deductions,
    updated_at = now()
where period_id = '2026-12'
  and staff_id = 'staff_topcluesriddhi';
