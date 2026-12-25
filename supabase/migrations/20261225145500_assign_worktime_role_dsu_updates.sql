-- Assign the dedicated WORKTIME device role to dsu.updates@gmail.com for testing
-- Topclues WorkTime face-scan attendance (leaves dbagada910@gmail.com untouched).

insert into public.user_roles (email, role, granted_by)
values ('dsu.updates@gmail.com', 'WORKTIME', 'system')
on conflict (email) do update
  set role = 'WORKTIME',
      granted_by = excluded.granted_by;

update public.profiles
set role = 'WORKTIME',
    is_active = true
where lower(email) = 'dsu.updates@gmail.com';

notify pgrst, 'reload schema';
