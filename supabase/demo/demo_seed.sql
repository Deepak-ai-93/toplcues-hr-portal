-- Demo seed for a SEPARATE Supabase demo project.
-- Run AFTER applying the production migrations and creating the demo auth users
-- (demo.superadmin@topclues.in, demo.hr@topclues.in, demo.staff@topclues.in).
-- Never run this against the production project that holds real payroll data.

-- Demo management roles (resolved by public.my_role()).
insert into public.user_roles (email, role, granted_by)
values
  ('demo.superadmin@topclues.in', 'SUPER_ADMIN', 'demo-setup'),
  ('demo.hr@topclues.in', 'HR', 'demo-setup')
on conflict (email) do update set role = excluded.role;

-- Demo staff. The six salaries match the specification total of Rs 1,33,000.
-- demo.staff@topclues.in is the staff self-service login account.
insert into public.staff (
  id, employee_code, full_name, google_email, department, designation,
  date_of_joining, employment_type, work_location, monthly_salary,
  salary_effective_date, status, bank_name, account_holder_name,
  account_number_masked, ifsc, branch_name, account_type,
  bank_verification_status
) values
  (
    'staff_demo_001', 'DEMO-001', 'Demo Staff', 'demo.staff@topclues.in',
    'Engineering', 'Software Engineer', '2024-01-15', 'Full-Time', 'Bengaluru HQ',
    27000, '2024-01-15', 'Active', 'HDFC Bank', 'Demo Staff',
    'XXXXXX1122', 'HDFC0001234', 'Koramangala Branch', 'Savings', 'Verified'
  ),
  (
    'staff_demo_002', 'DEMO-002', 'Priya Sharma', 'demo.employee2@topclues.in',
    'Marketing', 'Marketing Executive', '2024-03-01', 'Full-Time', 'Bengaluru HQ',
    28000, '2024-03-01', 'Active', 'ICICI Bank', 'Priya Sharma',
    'XXXXXX2233', 'ICIC0001234', 'Indiranagar Branch', 'Savings', 'Verified'
  ),
  (
    'staff_demo_003', 'DEMO-003', 'Arjun Mehta', 'demo.employee3@topclues.in',
    'Operations', 'Operations Associate', '2024-06-10', 'Full-Time', 'Remote',
    19000, '2024-06-10', 'Active', 'Axis Bank', 'Arjun Mehta',
    'XXXXXX3344', 'UTIB0001234', 'Whitefield Branch', 'Savings', 'Verified'
  ),
  (
    'staff_demo_004', 'DEMO-004', 'Neha Patel', 'demo.employee4@topclues.in',
    'Design', 'UI/UX Designer', '2023-11-20', 'Full-Time', 'Bengaluru HQ',
    22000, '2023-11-20', 'Active', 'SBI', 'Neha Patel',
    'XXXXXX4455', 'SBIN0001234', 'Jayanagar Branch', 'Savings', 'Verified'
  ),
  (
    'staff_demo_005', 'DEMO-005', 'Rohan Desai', 'demo.employee5@topclues.in',
    'Sales', 'Sales Associate', '2024-08-05', 'Full-Time', 'Mumbai Office',
    22000, '2024-08-05', 'Active', 'Kotak Bank', 'Rohan Desai',
    'XXXXXX5566', 'KKBK0001234', 'Andheri Branch', 'Savings', 'Verified'
  ),
  (
    'staff_demo_006', 'DEMO-006', 'Sneha Iyer', 'demo.employee6@topclues.in',
    'Support', 'Support Executive', '2024-09-12', 'Full-Time', 'Chennai Office',
    15000, '2024-09-12', 'Active', 'HDFC Bank', 'Sneha Iyer',
    'XXXXXX6677', 'HDFC0005678', 'T Nagar Branch', 'Savings', 'Verified'
  )
on conflict (id) do update set
  employee_code = excluded.employee_code,
  full_name = excluded.full_name,
  google_email = excluded.google_email,
  department = excluded.department,
  designation = excluded.designation,
  date_of_joining = excluded.date_of_joining,
  employment_type = excluded.employment_type,
  work_location = excluded.work_location,
  monthly_salary = excluded.monthly_salary,
  salary_effective_date = excluded.salary_effective_date,
  status = excluded.status,
  bank_name = excluded.bank_name,
  account_holder_name = excluded.account_holder_name,
  account_number_masked = excluded.account_number_masked,
  ifsc = excluded.ifsc,
  branch_name = excluded.branch_name,
  account_type = excluded.account_type,
  bank_verification_status = excluded.bank_verification_status,
  updated_at = now();

-- Keep salary history aligned so the Staff list and revisions look realistic.
insert into public.salary_history (
  id, staff_id, monthly_salary, effective_from, changed_by, reason
)
select
  'sal_demo_' || s.id,
  s.id,
  s.monthly_salary,
  s.salary_effective_date,
  'demo-setup@topclues.in',
  'Demo seed initial compensation'
from public.staff s
where s.id like 'staff_demo_%'
on conflict (id) do update set
  monthly_salary = excluded.monthly_salary,
  effective_from = excluded.effective_from;

notify pgrst, 'reload schema';
