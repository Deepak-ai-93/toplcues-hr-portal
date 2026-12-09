-- Bank Change Requests workflow: submit_bank_change_request + review_bank_change_request + CEO/HR/Staff notifications
-- Generated: 2026-12-09

-- 1. Extend notifications type constraint for bank change events
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications
  add constraint notifications_type_check check (type in (
    'LEAVE_APPLIED', 'LEAVE_HR_APPROVED', 'LEAVE_CEO_APPROVED', 'LEAVE_APPROVED', 'LEAVE_REJECTED', 'LEAVE_CANCELLED',
    'RESIGNATION_SUBMITTED', 'RESIGNATION_HR_APPROVED', 'RESIGNATION_CEO_APPROVED', 'RESIGNATION_REJECTED',
    'SALARY_SLIP_SENT', 'SALARY_REVISED', 'OFFER_LETTER_UPLOADED',
    'POINT_ADJUSTED', 'SALARY_REVISION_CREATED', 'SALARY_REVISION_APPROVED', 'SALARY_REVISION_REJECTED',
    'EXPENSE_SUBMITTED', 'EXPENSE_APPROVED', 'EXPENSE_REJECTED',
    'BANK_CHANGE_SUBMITTED', 'BANK_CHANGE_APPROVED', 'BANK_CHANGE_REJECTED'
  ));

-- 2. RPC: Staff submits a bank detail change request (does NOT overwrite staff bank details until approved)
create or replace function public.submit_bank_change_request(
  p_account_holder_name text,
  p_bank_name text,
  p_account_number_masked text,
  p_ifsc text,
  p_branch_name text default 'Main Branch',
  p_account_type text default 'Savings',
  p_upi_id text default null
)
returns public.bank_change_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff_id text;
  v_staff_name text;
  v_staff_code text;
  v_uid uuid := auth.uid();
  v_email text := coalesce(nullif(public.jwt_email(), ''), 'staff@topclues.in');
  v_req_id text := 'bcr_' || (extract(epoch from clock_timestamp()) * 1000)::bigint::text;
  v_row public.bank_change_requests;
  v_mgr record;
begin
  v_staff_id := public.my_staff_id();
  if v_staff_id is null or v_uid is null then
    raise exception 'No active staff profile found for current user.';
  end if;

  select full_name, employee_code
    into v_staff_name, v_staff_code
  from public.staff
  where id = v_staff_id;

  insert into public.bank_change_requests (
    id,
    staff_id,
    requester_uid,
    account_holder_name,
    bank_name,
    account_number_masked,
    ifsc,
    branch_name,
    account_type,
    upi_id,
    status,
    submitted_at
  ) values (
    v_req_id,
    v_staff_id,
    v_uid,
    trim(p_account_holder_name),
    trim(p_bank_name),
    trim(p_account_number_masked),
    upper(trim(p_ifsc)),
    coalesce(nullif(trim(p_branch_name), ''), 'Main Branch'),
    case when p_account_type in ('Savings', 'Current') then p_account_type else 'Savings' end,
    nullif(trim(p_upi_id), ''),
    'Pending',
    now()
  )
  returning * into v_row;

  -- Notify all active CEO (SUPER_ADMIN) and HR users
  for v_mgr in
    select id as uid, email
    from public.profiles
    where role in ('SUPER_ADMIN', 'HR')
      and is_active = true
  loop
    insert into public.notifications (
      recipient_uid,
      recipient_email,
      actor_uid,
      actor_email,
      actor_role,
      type,
      entity_type,
      entity_id,
      title,
      message
    ) values (
      v_mgr.uid,
      v_mgr.email,
      v_uid,
      v_email,
      'STAFF',
      'BANK_CHANGE_SUBMITTED',
      'STAFF',
      v_staff_id,
      'Bank Detail Change Request',
      coalesce(v_staff_name, v_email) || ' (' || coalesce(v_staff_code, v_staff_id) || ') requested bank update to ' || trim(p_bank_name) || ' (' || trim(p_account_number_masked) || ').'
    );
  end loop;

  return v_row;
end;
$$;

grant execute on function public.submit_bank_change_request(text, text, text, text, text, text, text) to authenticated;

-- 3. RPC: CEO or HR approves or rejects a bank change request and updates public.staff on approval
create or replace function public.review_bank_change_request(
  p_request_id text,
  p_decision text,
  p_rejection_reason text default null
)
returns public.bank_change_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_req public.bank_change_requests;
  v_staff_name text;
  v_actor_uid uuid := auth.uid();
  v_actor_email text := coalesce(nullif(public.jwt_email(), ''), 'admin@topclues.in');
  v_actor_role text;
  v_now timestamptz := now();
  v_requester_email text;
begin
  if not public.is_management() then
    raise exception 'Only HR or Super Admin can review bank change requests.';
  end if;

  if p_decision not in ('APPROVE', 'REJECT') then
    raise exception 'Invalid decision. Must be APPROVE or REJECT.';
  end if;

  select role into v_actor_role from public.profiles where id = v_actor_uid;

  select * into v_req
  from public.bank_change_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Bank change request not found.';
  end if;

  if v_req.status <> 'Pending' then
    raise exception 'This bank change request has already been reviewed (%).', v_req.status;
  end if;

  select full_name, google_email
    into v_staff_name, v_requester_email
  from public.staff
  where id = v_req.staff_id;

  if p_decision = 'APPROVE' then
    update public.bank_change_requests
    set status = 'Verified',
        reviewed_by = v_actor_email,
        reviewed_at = v_now,
        rejection_reason = null
    where id = p_request_id
    returning * into v_req;

    update public.staff
    set account_holder_name = v_req.account_holder_name,
        bank_name = v_req.bank_name,
        account_number_masked = v_req.account_number_masked,
        ifsc = v_req.ifsc,
        branch_name = v_req.branch_name,
        account_type = v_req.account_type,
        bank_verification_status = 'Verified',
        verified_by = v_actor_email,
        verified_at = v_now,
        rejection_reason = null,
        updated_at = v_now
    where id = v_req.staff_id;

    insert into public.notifications (
      recipient_uid,
      recipient_email,
      actor_uid,
      actor_email,
      actor_role,
      type,
      entity_type,
      entity_id,
      title,
      message
    ) values (
      v_req.requester_uid,
      coalesce(v_requester_email, ''),
      v_actor_uid,
      v_actor_email,
      coalesce(v_actor_role, 'HR'),
      'BANK_CHANGE_APPROVED',
      'STAFF',
      v_req.staff_id,
      'Bank Details Approved',
      'Your bank detail request (' || v_req.bank_name || ' · ' || v_req.account_number_masked || ') has been approved and updated on your profile.'
    );
  else
    update public.bank_change_requests
    set status = 'Rejected',
        reviewed_by = v_actor_email,
        reviewed_at = v_now,
        rejection_reason = nullif(trim(p_rejection_reason), '')
    where id = p_request_id
    returning * into v_req;

    insert into public.notifications (
      recipient_uid,
      recipient_email,
      actor_uid,
      actor_email,
      actor_role,
      type,
      entity_type,
      entity_id,
      title,
      message
    ) values (
      v_req.requester_uid,
      coalesce(v_requester_email, ''),
      v_actor_uid,
      v_actor_email,
      coalesce(v_actor_role, 'HR'),
      'BANK_CHANGE_REJECTED',
      'STAFF',
      v_req.staff_id,
      'Bank Details Request Rejected',
      'Your bank detail request (' || v_req.bank_name || ' · ' || v_req.account_number_masked || ') was rejected.' ||
        case when nullif(trim(p_rejection_reason), '') is not null then ' Reason: ' || trim(p_rejection_reason) else '' end
    );
  end if;

  return v_req;
end;
$$;

grant execute on function public.review_bank_change_request(text, text, text) to authenticated;

notify pgrst, 'reload schema';
