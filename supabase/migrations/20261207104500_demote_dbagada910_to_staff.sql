-- Move dbagada910@gmail.com from SUPER_ADMIN to an active STAFF directory entry.

-- 1. Remove management role assignment so role_for_email() resolves to STAFF via public.staff.
delete from public.user_roles
where lower(email) = 'dbagada910@gmail.com';

-- 2. Sync any existing profile row to STAFF.
update public.profiles
set role = 'STAFF',
    is_active = true
where lower(email) = 'dbagada910@gmail.com';

-- 3. Ensure an active staff directory record exists for dbagada910@gmail.com.
do $$
declare
  existing_id text;
  chosen_code text;
  next_num integer := 105;
begin
  select id into existing_id
  from public.staff
  where lower(google_email) = 'dbagada910@gmail.com'
  limit 1;

  if existing_id is not null then
    update public.staff
    set full_name = 'Deepak Bagada',
        mobile = '8238453080',
        department = 'Website Development',
        designation = 'Web Developer',
        work_location = 'TOPCLUES SOLUTIONS',
        status = 'Active',
        updated_at = now()
    where id = existing_id;
  else
    if not exists (select 1 from public.staff where employee_code = 'TCS-006') then
      chosen_code := 'TCS-006';
    else
      loop
        chosen_code := 'TCS-' || next_num::text;
        exit when not exists (select 1 from public.staff where employee_code = chosen_code);
        next_num := next_num + 1;
      end loop;
    end if;

    insert into public.staff (
      id,
      employee_code,
      full_name,
      google_email,
      mobile,
      department,
      designation,
      date_of_joining,
      employment_type,
      work_location,
      shift_start_time,
      shift_end_time,
      monthly_salary,
      salary_effective_date,
      status,
      bank_verification_status
    ) values (
      'staff_dbagada910',
      chosen_code,
      'Deepak Bagada',
      'dbagada910@gmail.com',
      '8238453080',
      'Website Development',
      'Web Developer',
      '2026-11-02',
      'Full-Time',
      'TOPCLUES SOLUTIONS',
      '09:00',
      '17:00',
      0,
      '2026-11-02',
      'Active',
      'Pending'
    );
  end if;
end
$$;
