-- Allow staff (and management) to update or delete PENDING expense/incentive claims
-- before HR reviews them. HR_APPROVED / APPROVED / REJECTED claims stay immutable.

create or replace function public.update_expense_claim(
  p_claim_id text,
  p_claim_type text,
  p_expense_date date,
  p_amount numeric,
  p_description text
)
returns public.expense_claims
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.expense_claims;
  v_actor_email text := coalesce(nullif(public.jwt_email(), ''), 'SYSTEM');
  v_actor_role text := coalesce(public.my_role(), 'STAFF');
begin
  select * into v_row from public.expense_claims where id = p_claim_id for update;
  if not found then
    raise exception 'Expense claim not found.';
  end if;

  if not (public.is_management() or v_row.staff_id = public.my_staff_id()) then
    raise exception 'You can only edit your own expense claims.';
  end if;

  if not public.is_management() and public.is_staff_post_exit(v_row.staff_id) then
    raise exception 'This action is disabled because your Last Working Date has passed.';
  end if;

  if v_row.status <> 'PENDING' then
    raise exception 'Only Pending HR claims can be edited. Current status: %.', v_row.status;
  end if;

  if p_claim_type not in (
    'PETROL_FUEL', 'FOOD', 'TELECALLER_INCENTIVE', 'OUTDOOR_DAY',
    'OUTDOOR_NIGHT_STAY', 'EXTRA_HOURS', 'HOLIDAY_DAY', 'HOLIDAY_HOURS', 'OTHER_EXPENSE'
  ) then
    raise exception 'Invalid claim category.';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'Claim amount must be greater than zero.';
  end if;

  if length(btrim(coalesce(p_description, ''))) = 0 then
    raise exception 'Claim description is required.';
  end if;

  update public.expense_claims
  set claim_type = p_claim_type,
      expense_date = coalesce(p_expense_date, expense_date),
      amount = round(p_amount, 2),
      description = btrim(p_description),
      updated_at = now()
  where id = p_claim_id
  returning * into v_row;

  insert into public.audit_logs (
    actor_uid, actor_email, actor_role, action, entity_type, entity_id, details
  ) values (
    coalesce(auth.uid()::text, 'SYSTEM'),
    v_actor_email,
    v_actor_role,
    'UPDATE_EXPENSE_CLAIM',
    'EXPENSE',
    v_row.id,
    jsonb_build_object(
      'staffId', v_row.staff_id,
      'claimType', v_row.claim_type,
      'expenseDate', v_row.expense_date,
      'amount', v_row.amount
    )::text
  );

  return v_row;
end;
$$;

revoke all on function public.update_expense_claim(text, text, date, numeric, text) from public, anon;
grant execute on function public.update_expense_claim(text, text, date, numeric, text) to authenticated;

create or replace function public.delete_expense_claim(
  p_claim_id text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.expense_claims;
  v_actor_email text := coalesce(nullif(public.jwt_email(), ''), 'SYSTEM');
  v_actor_role text := coalesce(public.my_role(), 'STAFF');
begin
  select * into v_row from public.expense_claims where id = p_claim_id for update;
  if not found then
    raise exception 'Expense claim not found.';
  end if;

  if not (public.is_management() or v_row.staff_id = public.my_staff_id()) then
    raise exception 'You can only delete your own expense claims.';
  end if;

  if not public.is_management() and public.is_staff_post_exit(v_row.staff_id) then
    raise exception 'This action is disabled because your Last Working Date has passed.';
  end if;

  if v_row.status <> 'PENDING' then
    raise exception 'Only Pending HR claims can be deleted. Current status: %.', v_row.status;
  end if;

  delete from public.expense_claims where id = p_claim_id;

  delete from public.notifications
  where entity_type = 'EXPENSE'
    and entity_id = p_claim_id
    and is_read = false;

  insert into public.audit_logs (
    actor_uid, actor_email, actor_role, action, entity_type, entity_id, details
  ) values (
    coalesce(auth.uid()::text, 'SYSTEM'),
    v_actor_email,
    v_actor_role,
    'DELETE_EXPENSE_CLAIM',
    'EXPENSE',
    v_row.id,
    jsonb_build_object(
      'staffId', v_row.staff_id,
      'claimType', v_row.claim_type,
      'expenseDate', v_row.expense_date,
      'amount', v_row.amount
    )::text
  );
end;
$$;

revoke all on function public.delete_expense_claim(text) from public, anon;
grant execute on function public.delete_expense_claim(text) to authenticated;
