-- Allow ONLY dbagada910@gmail.com to also log in with personal email deeepakbagada25@gmail.com.
-- Both emails resolve to the same staff record, STAFF role, and RLS identity.

update public.staff
set personal_email = 'deeepakbagada25@gmail.com',
    updated_at = now()
where lower(google_email) = 'dbagada910@gmail.com';

create or replace function public.role_for_email(p_email text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select r.role
      from public.user_roles r
      where lower(r.email) = lower(p_email)
      limit 1
    ),
    case
      when exists (
        select 1
        from public.staff s
        where s.status = 'Active'
          and (
            lower(s.google_email) = lower(p_email)
            or (
              lower(s.google_email) = 'dbagada910@gmail.com'
              and lower(coalesce(s.personal_email, '')) = lower(p_email)
            )
          )
      ) then 'STAFF'
    end
  );
$$;

create or replace function public.my_staff_id()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select s.id
  from public.staff s
  where s.status = 'Active'
    and (
      lower(s.google_email) = public.jwt_email()
      or (
        lower(s.google_email) = 'dbagada910@gmail.com'
        and lower(coalesce(s.personal_email, '')) = public.jwt_email()
      )
    )
  limit 1;
$$;

create or replace function public.my_staff_id_any()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select s.id
  from public.staff s
  where (
    lower(s.google_email) = public.jwt_email()
    or (
      lower(s.google_email) = 'dbagada910@gmail.com'
      and lower(coalesce(s.personal_email, '')) = public.jwt_email()
    )
  )
  limit 1;
$$;
