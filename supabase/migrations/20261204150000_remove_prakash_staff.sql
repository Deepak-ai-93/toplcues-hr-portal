-- Remove only Prakash's staff profile without touching any other staff.
do $$
begin
  update public.profiles
  set staff_id = null
  where staff_id in (
    select id from public.staff
    where lower(full_name) like '%prakash%'
       or lower(google_email) like '%prakash%'
  );

  delete from public.staff
  where lower(full_name) like '%prakash%'
     or lower(google_email) like '%prakash%';
end
$$;
