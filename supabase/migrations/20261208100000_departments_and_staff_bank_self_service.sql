-- Support configurable departments on company_settings and staff self-service bank details updates

alter table public.company_settings
  add column if not exists departments jsonb;

create or replace function public.update_my_bank_details(
  p_account_holder_name text,
  p_bank_name text,
  p_account_number_masked text,
  p_ifsc text,
  p_branch_name text default null,
  p_account_type text default 'Savings'
)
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
  set
    account_holder_name = nullif(trim(p_account_holder_name), ''),
    bank_name = nullif(trim(p_bank_name), ''),
    account_number_masked = nullif(trim(p_account_number_masked), ''),
    ifsc = upper(nullif(trim(p_ifsc), '')),
    branch_name = coalesce(nullif(trim(p_branch_name), ''), 'Main Branch'),
    account_type = case when p_account_type in ('Savings', 'Current') then p_account_type else 'Savings' end,
    bank_verification_status = 'Pending',
    verified_by = null,
    verified_at = null,
    rejection_reason = null,
    updated_at = now()
  where id = v_staff_id;
end;
$$;

grant execute on function public.update_my_bank_details(text, text, text, text, text, text) to authenticated;
