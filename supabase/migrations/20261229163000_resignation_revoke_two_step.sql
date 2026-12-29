-- ============================================================================
-- Resignation Revoke: Proper Two-Step HR -> CEO Approval Process
-- ============================================================================

-- 1. Allow 'REVOKED' status & metadata on public.resignation_requests
alter table public.resignation_requests
  drop constraint if exists resignation_requests_status_check;

alter table public.resignation_requests
  add constraint resignation_requests_status_check check (status in (
    'PENDING_HR',
    'PENDING_CEO',
    'APPROVED',
    'REJECTED',
    'WITHDRAWN',
    'REVOKED'
  ));

alter table public.resignation_requests
  add column if not exists revoked_at timestamptz,
  add column if not exists revoked_by text,
  add column if not exists revoke_reason text;

-- 2. Create public.resignation_revokes table
create table if not exists public.resignation_revokes (
  id text primary key default gen_random_uuid()::text,
  resignation_id text not null references public.resignation_requests(id) on delete cascade,
  staff_id text not null references public.staff(id) on delete cascade,
  requested_by_uid uuid,
  requested_by_email text not null,
  requested_by_role text not null,
  initiator text not null check (initiator in ('SELF', 'ON_BEHALF')),
  reason text not null,
  status text not null default 'PENDING_HR' check (status in ('PENDING_HR', 'PENDING_CEO', 'APPROVED', 'REJECTED', 'WITHDRAWN')),
  hr_reviewed_by text,
  hr_reviewed_at timestamptz,
  hr_note text,
  ceo_reviewed_by text,
  ceo_reviewed_at timestamptz,
  ceo_note text,
  rejected_by text,
  rejected_at timestamptz,
  rejection_stage text check (rejection_stage is null or rejection_stage in ('HR', 'CEO')),
  rejection_note text,
  withdrawn_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_resignation_revokes_resignation_id
  on public.resignation_revokes (resignation_id);
create index if not exists idx_resignation_revokes_staff_id
  on public.resignation_revokes (staff_id);

alter table public.resignation_revokes enable row level security;

drop policy if exists resignation_revokes_select on public.resignation_revokes;
create policy resignation_revokes_select on public.resignation_revokes
  for select using (public.is_management() or staff_id = public.my_staff_id());

-- Writes go exclusively through SECURITY DEFINER RPCs
drop policy if exists resignation_revokes_insert_none on public.resignation_revokes;
create policy resignation_revokes_insert_none on public.resignation_revokes
  for insert with check (false);

-- 3. RPC: Request revoke of an APPROVED resignation (staff self or HR/CEO on behalf)
create or replace function public.request_resignation_revoke(
  p_resignation_id text,
  p_reason text
)
returns public.resignation_revokes
language plpgsql
security definer
set search_path = public
as $$
declare
  v_resign public.resignation_requests;
  v_staff public.staff;
  v_row public.resignation_revokes;
  v_actor_email text := coalesce(nullif(public.jwt_email(), ''), 'SYSTEM');
  v_actor_role text := coalesce(public.my_role(), 'STAFF');
  v_is_mgmt boolean := public.is_management();
  v_hr_profile record;
begin
  if length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'A reason is required to request resignation revocation.';
  end if;

  select * into v_resign from public.resignation_requests where id = p_resignation_id for update;
  if not found then
    raise exception 'Resignation request not found.';
  end if;

  if not (v_is_mgmt or v_resign.staff_id = public.my_staff_id()) then
    raise exception 'You can only request revocation for your own resignation.';
  end if;

  if v_resign.status <> 'APPROVED' then
    raise exception 'Only an approved resignation can be revoked (current status: %).', v_resign.status;
  end if;

  if exists (
    select 1 from public.resignation_revokes
    where resignation_id = p_resignation_id
      and status in ('PENDING_HR', 'PENDING_CEO')
  ) then
    raise exception 'A revoke request is already pending for this resignation.';
  end if;

  select * into v_staff from public.staff where id = v_resign.staff_id;
  if not found then
    raise exception 'Staff member not found.';
  end if;

  insert into public.resignation_revokes (
    resignation_id, staff_id, requested_by_uid, requested_by_email,
    requested_by_role, initiator, reason, status
  ) values (
    p_resignation_id,
    v_resign.staff_id,
    auth.uid(),
    v_actor_email,
    v_actor_role,
    case when v_is_mgmt and v_resign.staff_id <> coalesce(public.my_staff_id(), '') then 'ON_BEHALF' else 'SELF' end,
    btrim(p_reason),
    'PENDING_HR'
  )
  returning * into v_row;

  -- Notify HR for Step 1 review
  for v_hr_profile in
    select p.id, p.email from public.profiles p
    join public.user_roles ur on ur.email = p.email
    where ur.role = 'HR' and p.is_active
  loop
    perform public.create_notification(
      v_hr_profile.id, v_hr_profile.email, auth.uid(), v_actor_email,
      v_actor_role, 'RESIGNATION_SUBMITTED', 'RESIGNATION', v_resign.id,
      'Resignation Revoke Requested',
      format('%s (%s) requested to revoke their approved resignation. Reason: %s', v_staff.full_name, v_staff.employee_code, btrim(p_reason))
    );
  end loop;

  insert into public.audit_logs (
    actor_uid, actor_email, actor_role, action, entity_type, entity_id, details
  ) values (
    coalesce(auth.uid()::text, 'SYSTEM'),
    v_actor_email,
    v_actor_role,
    'REQUEST_RESIGNATION_REVOKE',
    'RESIGNATION',
    v_resign.id,
    jsonb_build_object('revokeId', v_row.id, 'staffId', v_resign.staff_id, 'reason', btrim(p_reason))::text
  );

  return v_row;
end;
$$;

revoke all on function public.request_resignation_revoke(text, text) from public, anon;
grant execute on function public.request_resignation_revoke(text, text) to authenticated;

-- 4. RPC: Two-step HR -> CEO review of resignation revoke
create or replace function public.review_resignation_revoke(
  p_revoke_id text,
  p_decision text,
  p_note text default null
)
returns public.resignation_revokes
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.resignation_revokes;
  v_resign public.resignation_requests;
  v_staff public.staff;
  v_stage text;
  v_actor_email text := coalesce(nullif(public.jwt_email(), ''), 'SYSTEM');
  v_staff_profile record;
  v_ceo_profile record;
  v_hr_profile record;
begin
  if not public.is_management() then
    raise exception 'Only HR or Super Admin can review resignation revoke requests.';
  end if;
  if p_decision not in ('APPROVE', 'REJECT') then
    raise exception 'Invalid review decision.';
  end if;

  select * into v_row from public.resignation_revokes where id = p_revoke_id for update;
  if not found then
    raise exception 'Revoke request not found.';
  end if;
  if v_row.status not in ('PENDING_HR', 'PENDING_CEO') then
    raise exception 'This revoke request is already %.', v_row.status;
  end if;
  if v_row.staff_id = public.my_staff_id() then
    raise exception 'You cannot review your own revoke request.';
  end if;

  select * into v_resign from public.resignation_requests where id = v_row.resignation_id for update;
  select * into v_staff from public.staff where id = v_row.staff_id;

  select p.id, p.email into v_staff_profile
  from public.profiles p
  join public.staff s on lower(s.google_email) = lower(p.email) or lower(coalesce(s.personal_email, '')) = lower(p.email)
  where s.id = v_staff.id
  limit 1;

  if v_row.status = 'PENDING_HR' then
    if not public.is_hr() then
      raise exception 'First approval must be performed by HR.';
    end if;
    v_stage := 'HR';
  else
    if not public.is_super_admin() then
      raise exception 'Final approval must be performed by the CEO.';
    end if;
    v_stage := 'CEO';
  end if;

  if p_decision = 'REJECT' then
    if length(btrim(coalesce(p_note, ''))) = 0 then
      raise exception 'A rejection note is required.';
    end if;

    update public.resignation_revokes
    set status = 'REJECTED',
        rejected_by = v_actor_email,
        rejected_at = now(),
        rejection_stage = v_stage,
        rejection_note = btrim(p_note),
        updated_at = now()
    where id = p_revoke_id
    returning * into v_row;

    if v_staff_profile.id is not null then
      perform public.create_notification(
        v_staff_profile.id, v_staff_profile.email, auth.uid(), v_actor_email,
        coalesce(public.my_role(), 'HR'), 'RESIGNATION_REJECTED', 'RESIGNATION', v_resign.id,
        'Resignation Revoke Rejected',
        'Your resignation revoke request was rejected at ' || v_stage || ' stage. Reason: ' || btrim(p_note)
      );
    end if;

    insert into public.audit_logs (
      actor_uid, actor_email, actor_role, action, entity_type, entity_id, details
    ) values (
      coalesce(auth.uid()::text, 'SYSTEM'),
      v_actor_email,
      coalesce(public.my_role(), 'HR'),
      'REJECT_RESIGNATION_REVOKE',
      'RESIGNATION',
      v_resign.id,
      jsonb_build_object('revokeId', v_row.id, 'stage', v_stage, 'note', btrim(p_note))::text
    );
    return v_row;
  end if;

  if v_stage = 'HR' then
    update public.resignation_revokes
    set status = 'PENDING_CEO',
        hr_reviewed_by = v_actor_email,
        hr_reviewed_at = now(),
        hr_note = nullif(btrim(coalesce(p_note, '')), ''),
        updated_at = now()
    where id = p_revoke_id
    returning * into v_row;

    if v_staff_profile.id is not null then
      perform public.create_notification(
        v_staff_profile.id, v_staff_profile.email, auth.uid(), v_actor_email,
        'HR', 'RESIGNATION_HR_APPROVED', 'RESIGNATION', v_resign.id,
        'Revoke Request Approved by HR',
        'HR approved your resignation revoke request and forwarded it to the CEO for final confirmation.'
      );
    end if;

    for v_ceo_profile in
      select p.id, p.email from public.profiles p
      join public.user_roles ur on ur.email = p.email
      where ur.role = 'SUPER_ADMIN' and p.is_active
    loop
      perform public.create_notification(
        v_ceo_profile.id, v_ceo_profile.email, auth.uid(), v_actor_email,
        'HR', 'RESIGNATION_HR_APPROVED', 'RESIGNATION', v_resign.id,
        'Resignation Revoke Awaiting Final Approval',
        format('%s (%s) resignation revoke approved by HR. Awaiting your final approval.', v_staff.full_name, v_staff.employee_code)
      );
    end loop;

    insert into public.audit_logs (
      actor_uid, actor_email, actor_role, action, entity_type, entity_id, details
    ) values (
      coalesce(auth.uid()::text, 'SYSTEM'),
      v_actor_email,
      'HR',
      'HR_APPROVE_RESIGNATION_REVOKE',
      'RESIGNATION',
      v_resign.id,
      jsonb_build_object('revokeId', v_row.id, 'staffId', v_row.staff_id)::text
    );
    return v_row;
  end if;

  -- CEO Final Approval: revoke resignation & restore employee to Active
  update public.resignation_revokes
  set status = 'APPROVED',
      ceo_reviewed_by = v_actor_email,
      ceo_reviewed_at = now(),
      ceo_note = nullif(btrim(coalesce(p_note, '')), ''),
      updated_at = now()
  where id = p_revoke_id
  returning * into v_row;

  update public.resignation_requests
  set status = 'REVOKED',
      revoked_at = now(),
      revoked_by = v_actor_email,
      revoke_reason = v_row.reason,
      exit_docs_expires_at = null,
      exit_mode_started_at = null,
      updated_at = now()
  where id = v_row.resignation_id;

  update public.staff
  set status = 'Active',
      leaving_date = null,
      leaving_reason = null,
      updated_at = now()
  where id = v_row.staff_id;

  if v_staff_profile.id is not null then
    perform public.create_notification(
      v_staff_profile.id, v_staff_profile.email, auth.uid(), v_actor_email,
      'SUPER_ADMIN', 'RESIGNATION_CEO_APPROVED', 'RESIGNATION', v_resign.id,
      'Resignation Revoked — Portal Restored',
      'Your resignation has been revoked by the CEO. Full active access to the portal has been restored.'
    );
  end if;

  for v_hr_profile in
    select p.id, p.email from public.profiles p
    join public.user_roles ur on ur.email = p.email
    where ur.role = 'HR' and p.is_active
  loop
    perform public.create_notification(
      v_hr_profile.id, v_hr_profile.email, auth.uid(), v_actor_email,
      'SUPER_ADMIN', 'RESIGNATION_CEO_APPROVED', 'RESIGNATION', v_resign.id,
      'Resignation Revoked by CEO',
      format('%s (%s) resignation has been revoked. Staff status restored to Active.', v_staff.full_name, v_staff.employee_code)
    );
  end loop;

  insert into public.audit_logs (
    actor_uid, actor_email, actor_role, action, entity_type, entity_id, details
  ) values (
    coalesce(auth.uid()::text, 'SYSTEM'),
    v_actor_email,
    'SUPER_ADMIN',
    'CEO_APPROVE_RESIGNATION_REVOKE',
    'RESIGNATION',
    v_resign.id,
    jsonb_build_object('revokeId', v_row.id, 'staffId', v_row.staff_id, 'note', p_note)::text
  );

  return v_row;
end;
$$;

revoke all on function public.review_resignation_revoke(text, text, text) from public, anon;
grant execute on function public.review_resignation_revoke(text, text, text) to authenticated;

-- 5. RPC: Withdraw a pending revoke request
create or replace function public.withdraw_resignation_revoke(
  p_revoke_id text
)
returns public.resignation_revokes
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.resignation_revokes;
begin
  select * into v_row from public.resignation_revokes where id = p_revoke_id for update;
  if not found then
    raise exception 'Revoke request not found.';
  end if;
  if not (
    public.is_management()
    or v_row.staff_id = public.my_staff_id()
    or v_row.requested_by_uid = auth.uid()
  ) then
    raise exception 'You can only withdraw your own revoke request.';
  end if;
  if v_row.status not in ('PENDING_HR', 'PENDING_CEO') then
    raise exception 'Only pending revoke requests can be withdrawn.';
  end if;

  update public.resignation_revokes
  set status = 'WITHDRAWN',
      withdrawn_at = now(),
      updated_at = now()
  where id = p_revoke_id
  returning * into v_row;

  insert into public.audit_logs (
    actor_uid, actor_email, actor_role, action, entity_type, entity_id, details
  ) values (
    coalesce(auth.uid()::text, 'SYSTEM'),
    coalesce(nullif(public.jwt_email(), ''), 'SYSTEM'),
    coalesce(public.my_role(), 'STAFF'),
    'WITHDRAW_RESIGNATION_REVOKE',
    'RESIGNATION',
    v_row.resignation_id,
    jsonb_build_object('revokeId', v_row.id, 'staffId', v_row.staff_id)::text
  );

  return v_row;
end;
$$;

revoke all on function public.withdraw_resignation_revoke(text) from public, anon;
grant execute on function public.withdraw_resignation_revoke(text) to authenticated;
