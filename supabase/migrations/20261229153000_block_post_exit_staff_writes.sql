-- Block active-only staff writes (leave, expense claims, worktime punch) after LWD passes.
-- Management (HR / SUPER_ADMIN) corrections and historical adjustments remain allowed.

create or replace function public.guard_active_staff_only()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_management() and public.is_staff_post_exit(new.staff_id) then
    raise exception 'This action is disabled because your Last Working Date has passed.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_leave_post_exit on public.leave_requests;
create trigger trg_guard_leave_post_exit
  before insert on public.leave_requests
  for each row execute function public.guard_active_staff_only();

drop trigger if exists trg_guard_expense_post_exit on public.expense_claims;
create trigger trg_guard_expense_post_exit
  before insert on public.expense_claims
  for each row execute function public.guard_active_staff_only();

drop trigger if exists trg_guard_attendance_punch_post_exit on public.attendance_punches;
create trigger trg_guard_attendance_punch_post_exit
  before insert on public.attendance_punches
  for each row execute function public.guard_active_staff_only();
