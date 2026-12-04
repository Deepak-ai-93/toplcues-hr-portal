-- Authorize zinzuvadiyap50@gmail.com (Prakash) as an active staff member with 14,000 monthly salary.
do $$
declare
  existing_id text;
  next_num integer := 105;
  chosen_code text;
begin
  select id into existing_id
  from public.staff
  where lower(google_email) = 'zinzuvadiyap50@gmail.com';

  if existing_id is not null then
    update public.staff
    set status = 'Active',
        full_name = 'Prakash',
        monthly_salary = 14000,
        salary_effective_date = '2026-12-04',
        updated_at = now()
    where id = existing_id;
  else
    existing_id := 'staff_zinzuvadiyap50';
    loop
      chosen_code := 'TCS-' || next_num::text;
      exit when not exists (select 1 from public.staff where employee_code = chosen_code);
      next_num := next_num + 1;
    end loop;

    insert into public.staff (
      id,
      employee_code,
      full_name,
      google_email,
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
      existing_id,
      chosen_code,
      'Prakash',
      'zinzuvadiyap50@gmail.com',
      'Operations',
      'Staff Member',
      '2026-12-04',
      'Full-Time',
      'Bengaluru HQ',
      '09:00',
      '17:00',
      14000,
      '2026-12-04',
      'Active',
      'Pending'
    );
  end if;

  if not exists (select 1 from public.salary_history where staff_id = existing_id) then
    insert into public.salary_history (
      id,
      staff_id,
      monthly_salary,
      effective_from,
      changed_by,
      reason
    ) values (
      'sal_' || existing_id || '_init',
      existing_id,
      14000,
      '2026-12-04',
      'SYSTEM',
      'Initial salary setup'
    );
  end if;
end
$$;
