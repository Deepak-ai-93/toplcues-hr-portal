-- Allow staff to delete/clear their own bank details cleanly via SECURITY DEFINER RPC
-- Generated: 2026-12-09

create or replace function public.clear_my_bank_details()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff_id text;
begin
  v_staff_id := public.my_staff_id();
  if v_staff_id is null then
    raise exception 'No active staff profile found for current user.';
  end if;

  update public.staff
  set bank_name = null,
      account_holder_name = null,
      account_number_masked = null,
      ifsc = null,
      branch_name = null,
      account_type = null,
      bank_verification_status = 'Pending',
      verified_by = null,
      verified_at = null,
      rejection_reason = null,
      updated_at = now()
  where id = v_staff_id;

  update public.bank_change_requests
  set status = 'Rejected',
      reviewed_by = 'STAFF_SELF',
      reviewed_at = now(),
      rejection_reason = 'Bank details deleted by staff member.'
  where staff_id = v_staff_id
    and status = 'Pending';
end;
$$;

grant execute on function public.clear_my_bank_details() to authenticated;

notify pgrst, 'reload schema';
