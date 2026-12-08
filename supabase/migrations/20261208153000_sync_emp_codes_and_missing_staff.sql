-- Sync official EMP-001..EMP-027 employee codes (without Kishan Stay - 2) and ensure all 27 staff members exist in public.staff

do $$
begin
  -- Remove Kishan Stay - 2 if previously inserted
  delete from public.staff
  where id = 'staff_emp_007_stay2'
     or lower(google_email) = 'emp007_stay2@topclues.in';

  -- Clear any temporary employee_code collisions before reassigning EMP-XXX codes
  update public.staff
  set employee_code = 'TMP_' || id
  where employee_code like 'EMP-%';

  -- 1. Yogesh Chandegra -> EMP-001
  update public.staff
  set employee_code = 'EMP-001', full_name = 'Yogesh Chandegra', updated_at = now()
  where lower(google_email) = 'emp003@topclues.in';

  -- 2. Jayesh Thapaliya -> EMP-002
  update public.staff
  set employee_code = 'EMP-002', full_name = 'Jayesh Thapaliya', updated_at = now()
  where lower(google_email) = 'emp004@topclues.in';

  -- 3. Keval Muliya -> EMP-003
  update public.staff
  set employee_code = 'EMP-003', full_name = 'Keval Muliya', updated_at = now()
  where lower(google_email) = 'emp005@topclues.in';

  -- 4. Deepak Bagada -> EMP-004
  update public.staff
  set employee_code = 'EMP-004', full_name = 'Deepak Bagada', updated_at = now()
  where lower(google_email) = 'dbagada910@gmail.com';

  -- 5. Raj Tank -> EMP-005
  update public.staff
  set employee_code = 'EMP-005', full_name = 'Raj Tank', updated_at = now()
  where lower(google_email) = 'emp007@topclues.in';

  -- 6. Kishan Gohel -> EMP-006
  update public.staff
  set employee_code = 'EMP-006', full_name = 'Kishan Gohel', updated_at = now()
  where lower(google_email) = 'emp008@topclues.in';

  -- 7. Riddhi Ambasana -> EMP-007
  update public.staff
  set employee_code = 'EMP-007', full_name = 'Riddhi Ambasana', updated_at = now()
  where lower(google_email) = 'emp009@topclues.in';

  -- 8. Ram Ajay -> EMP-008
  update public.staff
  set employee_code = 'EMP-008', full_name = 'Ram Ajay', updated_at = now()
  where lower(google_email) = 'emp010@topclues.in';

  -- 9. Viral Patoliya -> EMP-009
  update public.staff
  set employee_code = 'EMP-009', full_name = 'Viral Patoliya', updated_at = now()
  where lower(google_email) = 'emp011@topclues.in';

  -- 10. Vashu Dhaduk -> EMP-010
  update public.staff
  set employee_code = 'EMP-010', full_name = 'Vashu Dhaduk', updated_at = now()
  where lower(google_email) = 'emp012@topclues.in';

  -- 11. Riddhi Joshi -> EMP-011
  update public.staff
  set employee_code = 'EMP-011', full_name = 'Riddhi Joshi', updated_at = now()
  where lower(google_email) = 'topcluesriddhi@gmail.com';

  -- 12. Dixita Meghani -> EMP-012
  update public.staff
  set employee_code = 'EMP-012', full_name = 'Dixita Meghani', updated_at = now()
  where lower(google_email) = 'emp013@topclues.in';

  -- 13. Sunny Lalwani -> EMP-013
  update public.staff
  set employee_code = 'EMP-013', full_name = 'Sunny Lalwani', updated_at = now()
  where lower(google_email) = 'emp014@topclues.in';

  -- 14. Nensi Bajaniya -> EMP-014
  update public.staff
  set employee_code = 'EMP-014', full_name = 'Nensi Bajaniya', updated_at = now()
  where lower(google_email) = 'emp015@topclues.in';

  -- 15. Prakash Zinzuvadiya -> EMP-015
  update public.staff
  set employee_code = 'EMP-015', full_name = 'Prakash Zinzuvadiya', updated_at = now()
  where lower(google_email) = 'zinzuvadiyap50@gmail.com';

  -- 16. Nikunj Sidpara -> EMP-016
  update public.staff
  set employee_code = 'EMP-016', full_name = 'Nikunj Sidpara', updated_at = now()
  where lower(google_email) = 'emp017@topclues.in';

  -- 17. Bariya Hiren -> EMP-017
  insert into public.staff (
    id, employee_code, full_name, google_email, personal_email, mobile,
    department, designation, date_of_joining, employment_type, work_location,
    shift_start_time, shift_end_time, monthly_salary, salary_effective_date,
    status, bank_verification_status
  ) values (
    'staff_emp_022_hiren', 'EMP-017', 'Bariya Hiren', 'emp022@topclues.in', null, null,
    'Design', 'Staff Member', '2026-12-08', 'Full-Time', 'TOPCLUES SOLUTIONS',
    '09:00', '17:00', 15000, '2026-12-08',
    'Active', 'Pending'
  )
  on conflict (lower(google_email)) do update set
    employee_code = excluded.employee_code,
    full_name = excluded.full_name,
    updated_at = now();

  -- 18. Rajan Chhaiya -> EMP-018
  update public.staff
  set employee_code = 'EMP-018', full_name = 'Rajan Chhaiya', updated_at = now()
  where lower(google_email) = 'rajanahir609@gmail.com';

  -- 19. Simaranjeet Kaur -> EMP-019
  insert into public.staff (
    id, employee_code, full_name, google_email, personal_email, mobile,
    department, designation, date_of_joining, employment_type, work_location,
    shift_start_time, shift_end_time, monthly_salary, salary_effective_date,
    status, bank_verification_status
  ) values (
    'staff_emp_024_simaranjeet', 'EMP-019', 'Simaranjeet Kaur', 'emp024_simaranjeet@topclues.in', null, null,
    'Content', 'Staff Member', '2026-12-08', 'Full-Time', 'TOPCLUES SOLUTIONS',
    '09:00', '17:00', 15000, '2026-12-08',
    'Active', 'Pending'
  )
  on conflict (lower(google_email)) do update set
    employee_code = excluded.employee_code,
    full_name = excluded.full_name,
    updated_at = now();

  -- 20. Saroj masi -> EMP-020
  insert into public.staff (
    id, employee_code, full_name, google_email, personal_email, mobile,
    department, designation, date_of_joining, employment_type, work_location,
    shift_start_time, shift_end_time, monthly_salary, salary_effective_date,
    status, bank_verification_status
  ) values (
    'staff_emp_025_saroj', 'EMP-020', 'Saroj masi', 'emp025@topclues.in', null, null,
    'Management', 'Staff Member', '2026-12-08', 'Full-Time', 'TOPCLUES SOLUTIONS',
    '09:00', '17:00', 15000, '2026-12-08',
    'Active', 'Pending'
  )
  on conflict (lower(google_email)) do update set
    employee_code = excluded.employee_code,
    full_name = excluded.full_name,
    updated_at = now();

  -- 21. Kunjan Mandaliya -> EMP-021
  update public.staff
  set employee_code = 'EMP-021', full_name = 'Kunjan Mandaliya', updated_at = now()
  where lower(google_email) = 'emp019@topclues.in';

  -- 22. Harsh Lagdhir -> EMP-022
  insert into public.staff (
    id, employee_code, full_name, google_email, personal_email, mobile,
    department, designation, date_of_joining, employment_type, work_location,
    shift_start_time, shift_end_time, monthly_salary, salary_effective_date,
    status, bank_verification_status
  ) values (
    'staff_emp_027_harsh', 'EMP-022', 'Harsh Lagdhir', 'emp027_harsh@topclues.in', null, null,
    'Design', 'Staff Member', '2026-12-08', 'Full-Time', 'TOPCLUES SOLUTIONS',
    '09:00', '17:00', 15000, '2026-12-08',
    'Active', 'Pending'
  )
  on conflict (lower(google_email)) do update set
    employee_code = excluded.employee_code,
    full_name = excluded.full_name,
    updated_at = now();

  -- 23. Anmol Parmar -> EMP-023
  update public.staff
  set employee_code = 'EMP-023', full_name = 'Anmol Parmar', updated_at = now()
  where lower(google_email) = 'emp023@topclues.in';

  -- 24. Darshna Vaghela -> EMP-024
  update public.staff
  set employee_code = 'EMP-024', full_name = 'Darshna Vaghela', updated_at = now()
  where lower(google_email) = 'emp021@topclues.in';

  -- 25. Vandana Rathod -> EMP-025
  update public.staff
  set employee_code = 'EMP-025', full_name = 'Vandana Rathod', updated_at = now()
  where lower(google_email) = 'emp020@topclues.in';

  -- 26. Dhwani Jain -> EMP-026
  insert into public.staff (
    id, employee_code, full_name, google_email, personal_email, mobile,
    department, designation, date_of_joining, employment_type, work_location,
    shift_start_time, shift_end_time, monthly_salary, salary_effective_date,
    status, bank_verification_status
  ) values (
    'staff_emp_031_dhwani', 'EMP-026', 'Dhwani Jain', 'emp031@topclues.in', null, null,
    'Content', 'Staff Member', '2026-12-08', 'Full-Time', 'TOPCLUES SOLUTIONS',
    '09:00', '17:00', 15000, '2026-12-08',
    'Active', 'Pending'
  )
  on conflict (lower(google_email)) do update set
    employee_code = excluded.employee_code,
    full_name = excluded.full_name,
    updated_at = now();

  -- 27. Naimish Thapaliya -> EMP-027
  insert into public.staff (
    id, employee_code, full_name, google_email, personal_email, mobile,
    department, designation, date_of_joining, employment_type, work_location,
    shift_start_time, shift_end_time, monthly_salary, salary_effective_date,
    status, bank_verification_status
  ) values (
    'staff_emp_032_naimish', 'EMP-027', 'Naimish Thapaliya', 'emp032@topclues.in', null, null,
    'Cinematic', 'Staff Member', '2026-12-08', 'Full-Time', 'TOPCLUES SOLUTIONS',
    '09:00', '17:00', 15000, '2026-12-08',
    'Active', 'Pending'
  )
  on conflict (lower(google_email)) do update set
    employee_code = excluded.employee_code,
    full_name = excluded.full_name,
    updated_at = now();

  -- Keep payroll_records and salary_slips employee_code synced with public.staff
  update public.payroll_records pr
  set employee_code = s.employee_code,
      full_name = s.full_name,
      updated_at = now()
  from public.staff s
  where pr.staff_id = s.id
    and pr.employee_code is distinct from s.employee_code;

  update public.salary_slips ss
  set employee_code = s.employee_code,
      full_name = s.full_name
  from public.staff s
  where ss.staff_id = s.id
    and ss.employee_code is distinct from s.employee_code;
end
$$;
