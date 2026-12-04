-- Sync all 24 staff members from public/employees_1796381800071.xlsx
-- Updates Riddhi Joshi (topcluesriddhi@gmail.com, keeps 22000 salary) and Prakash Zinzuvadiya (zinzuvadiyap50@gmail.com, keeps 14000 salary)
do $$
begin

  insert into public.staff (
    id, employee_code, full_name, google_email, personal_email, mobile,
    department, designation, date_of_joining, employment_type, work_location,
    shift_start_time, shift_end_time, monthly_salary, salary_effective_date,
    status, bank_verification_status
  ) values (
    'staff_emp_001', 'TCS-001', 'Rajan Chhaiya', 'rajanahir609@gmail.com', 'rajanahir609@gmail.com', '9510133057',
    'Management', 'Manager', '2021-09-01', 'Full-Time', 'TOPCLUES SOLUTIONS',
    '09:00', '17:00', 15000, '2021-09-01',
    'Active', 'Pending'
  )
  on conflict (lower(google_email)) do update set
    employee_code = excluded.employee_code,
    full_name = excluded.full_name,
    mobile = excluded.mobile,
    department = excluded.department,
    designation = excluded.designation,
    work_location = excluded.work_location,
    updated_at = now();

  update public.staff
  set employee_code = 'TCS-002',
      full_name = 'Riddhi Joshi',
      mobile = '9662311895',
      personal_email = 'joshi.riddhi9889@gmail.com',
      department = 'Management',
      designation = 'Team Leader & HR Manager',
      date_of_joining = '2025-12-15',
      work_location = 'TOPCLUES SOLUTIONS',
      updated_at = now()
  where lower(google_email) = 'topcluesriddhi@gmail.com';

  insert into public.staff (
    id, employee_code, full_name, google_email, personal_email, mobile,
    department, designation, date_of_joining, employment_type, work_location,
    shift_start_time, shift_end_time, monthly_salary, salary_effective_date,
    status, bank_verification_status
  ) values (
    'staff_emp_003', 'TCS-003', 'Yogesh Chandegra', 'emp003@topclues.in', null, '8155043932',
    'Social Media', 'Content Writer', '2026-12-04', 'Full-Time', 'TOPCLUES SOLUTIONS',
    '09:00', '17:00', 15000, '2026-12-04',
    'Active', 'Pending'
  )
  on conflict (lower(google_email)) do update set
    employee_code = excluded.employee_code,
    full_name = excluded.full_name,
    mobile = excluded.mobile,
    department = excluded.department,
    designation = excluded.designation,
    work_location = excluded.work_location,
    updated_at = now();

  insert into public.staff (
    id, employee_code, full_name, google_email, personal_email, mobile,
    department, designation, date_of_joining, employment_type, work_location,
    shift_start_time, shift_end_time, monthly_salary, salary_effective_date,
    status, bank_verification_status
  ) values (
    'staff_emp_004', 'TCS-004', 'Jayesh Thapaliya', 'emp004@topclues.in', null, '7201942795',
    'Social Media', 'Graphic Designer & Video Editor', '2026-12-04', 'Full-Time', 'TOPCLUES SOLUTIONS',
    '09:00', '17:00', 15000, '2026-12-04',
    'Active', 'Pending'
  )
  on conflict (lower(google_email)) do update set
    employee_code = excluded.employee_code,
    full_name = excluded.full_name,
    mobile = excluded.mobile,
    department = excluded.department,
    designation = excluded.designation,
    work_location = excluded.work_location,
    updated_at = now();

  insert into public.staff (
    id, employee_code, full_name, google_email, personal_email, mobile,
    department, designation, date_of_joining, employment_type, work_location,
    shift_start_time, shift_end_time, monthly_salary, salary_effective_date,
    status, bank_verification_status
  ) values (
    'staff_emp_005', 'TCS-005', 'Keval Muliya', 'emp005@topclues.in', null, '8849278403',
    'Social Media', 'Graphic Designer & Video Editor', '2026-12-04', 'Full-Time', 'TOPCLUES SOLUTIONS',
    '09:00', '17:00', 15000, '2026-12-04',
    'Active', 'Pending'
  )
  on conflict (lower(google_email)) do update set
    employee_code = excluded.employee_code,
    full_name = excluded.full_name,
    mobile = excluded.mobile,
    department = excluded.department,
    designation = excluded.designation,
    work_location = excluded.work_location,
    updated_at = now();

  update public.staff
  set employee_code = 'TCS-006',
      full_name = 'Deepak Bagada',
      mobile = '8238453080',
      department = 'Website Development',
      designation = 'Web Developer',
      work_location = 'TOPCLUES SOLUTIONS',
      updated_at = now()
  where lower(google_email) = 'dbagada910@gmail.com';

  insert into public.staff (
    id, employee_code, full_name, google_email, personal_email, mobile,
    department, designation, date_of_joining, employment_type, work_location,
    shift_start_time, shift_end_time, monthly_salary, salary_effective_date,
    status, bank_verification_status
  ) values (
    'staff_emp_007', 'TCS-007', 'Raj Tank', 'emp007@topclues.in', null, '8128221190',
    'Social Media', 'Graphic Designer & Video Editor', '2026-12-04', 'Full-Time', 'TOPCLUES SOLUTIONS',
    '09:00', '17:00', 15000, '2026-12-04',
    'Active', 'Pending'
  )
  on conflict (lower(google_email)) do update set
    employee_code = excluded.employee_code,
    full_name = excluded.full_name,
    mobile = excluded.mobile,
    department = excluded.department,
    designation = excluded.designation,
    work_location = excluded.work_location,
    updated_at = now();

  insert into public.staff (
    id, employee_code, full_name, google_email, personal_email, mobile,
    department, designation, date_of_joining, employment_type, work_location,
    shift_start_time, shift_end_time, monthly_salary, salary_effective_date,
    status, bank_verification_status
  ) values (
    'staff_emp_008', 'TCS-008', 'Kishan Gohel', 'emp008@topclues.in', null, '8511850305',
    'Social Media', 'Graphic Designer & Video Editor', '2026-12-04', 'Full-Time', 'TOPCLUES SOLUTIONS',
    '09:00', '17:00', 15000, '2026-12-04',
    'Active', 'Pending'
  )
  on conflict (lower(google_email)) do update set
    employee_code = excluded.employee_code,
    full_name = excluded.full_name,
    mobile = excluded.mobile,
    department = excluded.department,
    designation = excluded.designation,
    work_location = excluded.work_location,
    updated_at = now();

  insert into public.staff (
    id, employee_code, full_name, google_email, personal_email, mobile,
    department, designation, date_of_joining, employment_type, work_location,
    shift_start_time, shift_end_time, monthly_salary, salary_effective_date,
    status, bank_verification_status
  ) values (
    'staff_emp_009', 'TCS-009', 'Riddhi Ambasana', 'emp009@topclues.in', null, '8980019804',
    'Social Media', 'Content Writer', '2026-12-04', 'Full-Time', 'TOPCLUES SOLUTIONS',
    '09:00', '17:00', 15000, '2026-12-04',
    'Active', 'Pending'
  )
  on conflict (lower(google_email)) do update set
    employee_code = excluded.employee_code,
    full_name = excluded.full_name,
    mobile = excluded.mobile,
    department = excluded.department,
    designation = excluded.designation,
    work_location = excluded.work_location,
    updated_at = now();

  insert into public.staff (
    id, employee_code, full_name, google_email, personal_email, mobile,
    department, designation, date_of_joining, employment_type, work_location,
    shift_start_time, shift_end_time, monthly_salary, salary_effective_date,
    status, bank_verification_status
  ) values (
    'staff_emp_010', 'TCS-010', 'Ram Ajay', 'emp010@topclues.in', null, '8200813397',
    'Social Media', 'Graphic Designer', '2026-12-04', 'Full-Time', 'TOPCLUES SOLUTIONS',
    '09:00', '17:00', 15000, '2026-12-04',
    'Active', 'Pending'
  )
  on conflict (lower(google_email)) do update set
    employee_code = excluded.employee_code,
    full_name = excluded.full_name,
    mobile = excluded.mobile,
    department = excluded.department,
    designation = excluded.designation,
    work_location = excluded.work_location,
    updated_at = now();

  insert into public.staff (
    id, employee_code, full_name, google_email, personal_email, mobile,
    department, designation, date_of_joining, employment_type, work_location,
    shift_start_time, shift_end_time, monthly_salary, salary_effective_date,
    status, bank_verification_status
  ) values (
    'staff_emp_011', 'TCS-011', 'Viral Patoliya', 'emp011@topclues.in', null, '9099362309',
    'Social Media', 'Graphic Designer', '2026-12-04', 'Full-Time', 'TOPCLUES SOLUTIONS',
    '09:00', '17:00', 15000, '2026-12-04',
    'Active', 'Pending'
  )
  on conflict (lower(google_email)) do update set
    employee_code = excluded.employee_code,
    full_name = excluded.full_name,
    mobile = excluded.mobile,
    department = excluded.department,
    designation = excluded.designation,
    work_location = excluded.work_location,
    updated_at = now();

  insert into public.staff (
    id, employee_code, full_name, google_email, personal_email, mobile,
    department, designation, date_of_joining, employment_type, work_location,
    shift_start_time, shift_end_time, monthly_salary, salary_effective_date,
    status, bank_verification_status
  ) values (
    'staff_emp_012', 'TCS-012', 'Vashu Dhaduk', 'emp012@topclues.in', null, '6352761700',
    'Social Media', 'Social Media Manager', '2026-12-04', 'Full-Time', 'TOPCLUES SOLUTIONS',
    '09:00', '17:00', 15000, '2026-12-04',
    'Active', 'Pending'
  )
  on conflict (lower(google_email)) do update set
    employee_code = excluded.employee_code,
    full_name = excluded.full_name,
    mobile = excluded.mobile,
    department = excluded.department,
    designation = excluded.designation,
    work_location = excluded.work_location,
    updated_at = now();

  insert into public.staff (
    id, employee_code, full_name, google_email, personal_email, mobile,
    department, designation, date_of_joining, employment_type, work_location,
    shift_start_time, shift_end_time, monthly_salary, salary_effective_date,
    status, bank_verification_status
  ) values (
    'staff_emp_013', 'TCS-013', 'Dixita Meghani', 'emp013@topclues.in', null, '9104654641',
    'Social Media', 'Marketing Executive', '2026-12-04', 'Full-Time', 'TOPCLUES SOLUTIONS',
    '09:00', '17:00', 15000, '2026-12-04',
    'Active', 'Pending'
  )
  on conflict (lower(google_email)) do update set
    employee_code = excluded.employee_code,
    full_name = excluded.full_name,
    mobile = excluded.mobile,
    department = excluded.department,
    designation = excluded.designation,
    work_location = excluded.work_location,
    updated_at = now();

  insert into public.staff (
    id, employee_code, full_name, google_email, personal_email, mobile,
    department, designation, date_of_joining, employment_type, work_location,
    shift_start_time, shift_end_time, monthly_salary, salary_effective_date,
    status, bank_verification_status
  ) values (
    'staff_emp_014', 'TCS-014', 'Sunny Lalwani', 'emp014@topclues.in', null, '7048632411',
    'Social Media', 'Graphic Designer & Video Editor', '2026-12-04', 'Full-Time', 'TOPCLUES SOLUTIONS',
    '09:00', '17:00', 15000, '2026-12-04',
    'Active', 'Pending'
  )
  on conflict (lower(google_email)) do update set
    employee_code = excluded.employee_code,
    full_name = excluded.full_name,
    mobile = excluded.mobile,
    department = excluded.department,
    designation = excluded.designation,
    work_location = excluded.work_location,
    updated_at = now();

  insert into public.staff (
    id, employee_code, full_name, google_email, personal_email, mobile,
    department, designation, date_of_joining, employment_type, work_location,
    shift_start_time, shift_end_time, monthly_salary, salary_effective_date,
    status, bank_verification_status
  ) values (
    'staff_emp_015', 'TCS-015', 'Nensi Bajaniya', 'emp015@topclues.in', null, '9016915084',
    'Social Media', 'Graphic Designer', '2026-12-04', 'Full-Time', 'TOPCLUES SOLUTIONS',
    '09:00', '17:00', 15000, '2026-12-04',
    'Active', 'Pending'
  )
  on conflict (lower(google_email)) do update set
    employee_code = excluded.employee_code,
    full_name = excluded.full_name,
    mobile = excluded.mobile,
    department = excluded.department,
    designation = excluded.designation,
    work_location = excluded.work_location,
    updated_at = now();

  update public.staff
  set employee_code = 'TCS-016',
      full_name = 'Prakash Zinzuvadiya',
      mobile = '9328588073',
      department = 'Website Development',
      designation = 'Web Developer',
      work_location = 'TOPCLUES SOLUTIONS',
      updated_at = now()
  where lower(google_email) = 'zinzuvadiyap50@gmail.com';

  insert into public.staff (
    id, employee_code, full_name, google_email, personal_email, mobile,
    department, designation, date_of_joining, employment_type, work_location,
    shift_start_time, shift_end_time, monthly_salary, salary_effective_date,
    status, bank_verification_status
  ) values (
    'staff_emp_017', 'TCS-017', 'Nikunj Sidapara', 'emp017@topclues.in', null, '8320046517',
    'Social Media', 'Graphic Designer & Video Editor', '2026-12-04', 'Full-Time', 'TOPCLUES SOLUTIONS',
    '09:00', '17:00', 15000, '2026-12-04',
    'Active', 'Pending'
  )
  on conflict (lower(google_email)) do update set
    employee_code = excluded.employee_code,
    full_name = excluded.full_name,
    mobile = excluded.mobile,
    department = excluded.department,
    designation = excluded.designation,
    work_location = excluded.work_location,
    updated_at = now();

  insert into public.staff (
    id, employee_code, full_name, google_email, personal_email, mobile,
    department, designation, date_of_joining, employment_type, work_location,
    shift_start_time, shift_end_time, monthly_salary, salary_effective_date,
    status, bank_verification_status
  ) values (
    'staff_emp_019', 'TCS-019', 'Kunjan Mandaliya', 'emp019@topclues.in', null, '9429765065',
    'Social Media', 'Content Writer', '2026-12-04', 'Full-Time', 'TOPCLUES SOLUTIONS',
    '09:00', '17:00', 15000, '2026-12-04',
    'Active', 'Pending'
  )
  on conflict (lower(google_email)) do update set
    employee_code = excluded.employee_code,
    full_name = excluded.full_name,
    mobile = excluded.mobile,
    department = excluded.department,
    designation = excluded.designation,
    work_location = excluded.work_location,
    updated_at = now();

  insert into public.staff (
    id, employee_code, full_name, google_email, personal_email, mobile,
    department, designation, date_of_joining, employment_type, work_location,
    shift_start_time, shift_end_time, monthly_salary, salary_effective_date,
    status, bank_verification_status
  ) values (
    'staff_emp_020', 'TCS-020', 'Rathore Vandana', 'emp020@topclues.in', null, '7862840284',
    'Social Media', 'Content Writer', '2026-12-04', 'Full-Time', 'TOPCLUES SOLUTIONS',
    '09:00', '17:00', 15000, '2026-12-04',
    'Active', 'Pending'
  )
  on conflict (lower(google_email)) do update set
    employee_code = excluded.employee_code,
    full_name = excluded.full_name,
    mobile = excluded.mobile,
    department = excluded.department,
    designation = excluded.designation,
    work_location = excluded.work_location,
    updated_at = now();

  insert into public.staff (
    id, employee_code, full_name, google_email, personal_email, mobile,
    department, designation, date_of_joining, employment_type, work_location,
    shift_start_time, shift_end_time, monthly_salary, salary_effective_date,
    status, bank_verification_status
  ) values (
    'staff_emp_021', 'TCS-021', 'Darshana Vaghela', 'emp021@topclues.in', null, '9426877937',
    'Social Media', 'Graphic Designer', '2026-12-04', 'Full-Time', 'TOPCLUES SOLUTIONS',
    '09:00', '17:00', 15000, '2026-12-04',
    'Active', 'Pending'
  )
  on conflict (lower(google_email)) do update set
    employee_code = excluded.employee_code,
    full_name = excluded.full_name,
    mobile = excluded.mobile,
    department = excluded.department,
    designation = excluded.designation,
    work_location = excluded.work_location,
    updated_at = now();

  insert into public.staff (
    id, employee_code, full_name, google_email, personal_email, mobile,
    department, designation, date_of_joining, employment_type, work_location,
    shift_start_time, shift_end_time, monthly_salary, salary_effective_date,
    status, bank_verification_status
  ) values (
    'staff_emp_023', 'TCS-023', 'Anmol Parmar', 'emp023@topclues.in', null, '6352227895',
    'Social Media', 'Content Writer', '2026-12-04', 'Full-Time', 'TOPCLUES SOLUTIONS',
    '09:00', '17:00', 15000, '2026-12-04',
    'Active', 'Pending'
  )
  on conflict (lower(google_email)) do update set
    employee_code = excluded.employee_code,
    full_name = excluded.full_name,
    mobile = excluded.mobile,
    department = excluded.department,
    designation = excluded.designation,
    work_location = excluded.work_location,
    updated_at = now();

  insert into public.staff (
    id, employee_code, full_name, google_email, personal_email, mobile,
    department, designation, date_of_joining, employment_type, work_location,
    shift_start_time, shift_end_time, monthly_salary, salary_effective_date,
    status, bank_verification_status
  ) values (
    'staff_emp_024', 'TCS-024', 'Harsh Barot', 'emp024@topclues.in', null, '6355820271',
    'Social Media', 'Graphic Designer', '2026-12-04', 'Full-Time', 'TOPCLUES SOLUTIONS',
    '09:00', '17:00', 15000, '2026-12-04',
    'Active', 'Pending'
  )
  on conflict (lower(google_email)) do update set
    employee_code = excluded.employee_code,
    full_name = excluded.full_name,
    mobile = excluded.mobile,
    department = excluded.department,
    designation = excluded.designation,
    work_location = excluded.work_location,
    updated_at = now();

  insert into public.staff (
    id, employee_code, full_name, google_email, personal_email, mobile,
    department, designation, date_of_joining, employment_type, work_location,
    shift_start_time, shift_end_time, monthly_salary, salary_effective_date,
    status, bank_verification_status
  ) values (
    'staff_emp_026', 'TCS-026', 'Bhargav Kanjariya', 'kanjariyabhargav04@gmail.com', 'kanjariyabhargav04@gmail.com', '7096055059',
    'Social Media', 'Social Media Manager', '2026-12-04', 'Full-Time', 'TOPCLUES SOLUTIONS',
    '09:00', '17:00', 15000, '2026-12-04',
    'Active', 'Pending'
  )
  on conflict (lower(google_email)) do update set
    employee_code = excluded.employee_code,
    full_name = excluded.full_name,
    mobile = excluded.mobile,
    department = excluded.department,
    designation = excluded.designation,
    work_location = excluded.work_location,
    updated_at = now();

  insert into public.staff (
    id, employee_code, full_name, google_email, personal_email, mobile,
    department, designation, date_of_joining, employment_type, work_location,
    shift_start_time, shift_end_time, monthly_salary, salary_effective_date,
    status, bank_verification_status
  ) values (
    'staff_emp_027', 'TCS-027', 'Sweta Pithiya', 'emp027@topclues.in', null, '8141578778',
    'Social Media', 'Marketing Executive', '2026-12-04', 'Full-Time', 'TOPCLUES SOLUTIONS',
    '09:00', '17:00', 15000, '2026-12-04',
    'Active', 'Pending'
  )
  on conflict (lower(google_email)) do update set
    employee_code = excluded.employee_code,
    full_name = excluded.full_name,
    mobile = excluded.mobile,
    department = excluded.department,
    designation = excluded.designation,
    work_location = excluded.work_location,
    updated_at = now();
end
$$;