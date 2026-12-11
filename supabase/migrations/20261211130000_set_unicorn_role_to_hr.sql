-- Ensure unicorn@topclues.in has the HR role (not SUPER_ADMIN) so HR Step 1 leave approvals and HR permissions apply.
update public.user_roles
set role = 'HR'
where lower(email) = 'unicorn@topclues.in';

update public.profiles
set role = 'HR'
where lower(email) = 'unicorn@topclues.in';
