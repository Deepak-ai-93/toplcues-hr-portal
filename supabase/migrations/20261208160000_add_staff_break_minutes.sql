-- Add per-staff daily break timing (in minutes) and populate individual staff break allowances
-- Extra break beyond the allowed break timing is deducted at Rs. 50/hr via payroll_rule_versions.extra_break_rate_per_hour

alter table public.staff
  add column if not exists break_minutes integer not null default 45;

do $$
begin
  -- 45 min
  update public.staff set break_minutes = 45, updated_at = now()
  where id in (
    'staff_emp_003',       -- Yogesh Chandegra
    'staff_emp_004',       -- Jayesh Thapaliya
    'staff_emp_005',       -- Keval Muliya
    'staff_dbagada910',    -- Deepak Bagada
    'staff_emp_007',       -- Raj Tank
    'staff_emp_008',       -- Kishan Gohel
    'staff_emp_010',       -- Ram Ajay
    'staff_emp_011',       -- Viral Patoliya
    'staff_emp_012',       -- Vashu Dhaduk
    'staff_emp_013',       -- Dixita Meghani
    'staff_emp_014',       -- Sunny Lalwani
    'staff_emp_017',       -- Nikunj Sidpara
    'staff_emp_027_harsh', -- Harsh Lagdhir
    'staff_emp_023',       -- Anmol Parmar
    'staff_emp_021',       -- Darshna Vaghela
    'staff_emp_020',       -- Vandana Rathod
    'staff_emp_032_naimish'-- Naimish Thapaliya
  );

  -- 30 min
  update public.staff set break_minutes = 30, updated_at = now()
  where id in (
    'staff_topcluesriddhi', -- Riddhi Joshi
    'staff_emp_015',       -- Nensi Bajaniya
    'staff_zinzuvadiyap50',-- Prakash Zinzuvadiya
    'staff_emp_019'        -- Kunjan Mandaliya
  );

  -- 1 hour (60 min)
  update public.staff set break_minutes = 60, updated_at = now()
  where id in (
    'staff_emp_001'        -- Rajan Chhaiya
  );
end
$$;
