-- ============================================================================
-- Resignation Lifecycle: HR -> CEO LWD Approval, 5-Day Exit Docs Window,
-- Post-Exit Access Guards & Two-Step Rejoin Requests
-- ============================================================================

-- 1. Extend company_settings with configurable exit window & rejoin cooldown
alter table public.company_settings
  add column if not exists exit_doc_download_days integer not null default 5,
  add column if not exists rejoin_cooldown_days integer not null default 30;

-- 2. Extend resignation_requests with LWD workflow & 5-day exit doc expiry
alter table public.resignation_requests
  add column if not exists proposed_lwd date,
  add column if not exists hr_approved_lwd date,
  add column if not exists final_lwd date,
  add column if not exists lwd_change_reason text,
  add column if not exists exit_docs_expires_at timestamptz,
  add column if not exists exit_mode_started_at timestamptz;

-- Backfill existing rows cleanly
update public.resignation_requests
set proposed_lwd = coalesce(proposed_lwd, last_working_date),
    hr_approved_lwd = case
      when status in ('PENDING_CEO', 'APPROVED') then coalesce(hr_approved_lwd, last_working_date)
      else hr_approved_lwd
    end,
    final_lwd = case
      when status = 'APPROVED' then coalesce(final_lwd, last_working_date)
      else final_lwd
    end,
    exit_docs_expires_at = case
      when status = 'APPROVED' and exit_docs_expires_at is null
        then ((coalesce(final_lwd, last_working_date) + 5)::text || ' 23:59:59+05:30')::timestamptz
      else exit_docs_expires_at
    end
where proposed_lwd is null
   or (status = 'APPROVED' and (final_lwd is null or exit_docs_expires_at is null));

-- 3. Extend staff_documents with exit doc types and optional expiry window
alter table public.staff_documents
  add column if not exists visible_from timestamptz,
  add column if not exists expires_at timestamptz;

alter table public.staff_documents
  drop constraint if exists staff_documents_document_type_check;

alter table public.staff_documents
  add constraint staff_documents_document_type_check check (document_type in (
    'OFFER_LETTER',
    'RESIGNATION_LETTER',
    'EXPERIENCE_LETTER',
    'RELIEVING_LETTER',
    'FNF_STATEMENT',
    'EXIT_SALARY_SLIP',
    'OTHER_EXIT_DOC',
    'CV_ATTACHMENT',
    'CV_SIGNATURE',
    'OTHER'
  ));

-- 4. Create rejoin_requests table (two-step HR -> CEO approval)
create table if not exists public.rejoin_requests (
  id text primary key default gen_random_uuid()::text,
  staff_id text not null references public.staff(id) on delete cascade,
  resignation_id text references public.resignation_requests(id) on delete set null,
  requested_join_date date not null,
  reason text not null,
  status text not null default 'PENDING_HR' check (status in ('PENDING_HR', 'PENDING_CEO', 'APPROVED', 'REJECTED')),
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
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.rejoin_requests enable row level security;

drop policy if exists rejoin_requests_select on public.rejoin_requests;
create policy rejoin_requests_select on public.rejoin_requests
  for select using (public.is_management() or staff_id = public.my_staff_id());

-- Writes go exclusively through SECURITY DEFINER RPCs
drop policy if exists rejoin_requests_insert_none on public.rejoin_requests;
create policy rejoin_requests_insert_none on public.rejoin_requests
  for insert with check (false);

-- 5. Helper: compute IST end-of-day expiry N days after LWD
create or replace function public.compute_exit_docs_expiry(p_lwd date, p_days integer default 5)
returns timestamptz
language sql
immutable
as $$
  select (((p_lwd + greatest(0, coalesce(p_days, 5)))::text) || ' 23:59:59+05:30')::timestamptz;
$$;

-- 6. Helper: check if a staff member is in Post-Exit mode (status Left OR past approved final_lwd)
create or replace function public.is_staff_post_exit(p_staff_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.staff s
    where s.id = p_staff_id
      and (
        s.status <> 'Active'
        or (
          s.leaving_date is not null
          and s.leaving_date::date < (now() at time zone 'Asia/Kolkata')::date
        )
        or exists (
          select 1
          from public.resignation_requests rr
          where rr.staff_id = s.id
            and rr.status = 'APPROVED'
            and coalesce(rr.final_lwd, rr.last_working_date) < (now() at time zone 'Asia/Kolkata')::date
        )
      )
  );
$$;

-- 7. Helper: check if an exit document is currently downloadable by the staff member
create or replace function public.can_staff_view_document(
  p_staff_id text,
  p_document_type text,
  p_expires_at timestamptz,
  p_visible_from timestamptz
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    case
      when p_staff_id <> public.my_staff_id() then false
      when p_visible_from is not null and now() < p_visible_from then false
      when p_document_type not in ('EXPERIENCE_LETTER', 'RELIEVING_LETTER', 'FNF_STATEMENT', 'EXIT_SALARY_SLIP', 'OTHER_EXIT_DOC') then true
      when p_expires_at is not null then now() <= p_expires_at
      else exists (
        select 1
        from public.resignation_requests rr
        where rr.staff_id = p_staff_id
          and rr.status = 'APPROVED'
          and (rr.exit_docs_expires_at is null or now() <= rr.exit_docs_expires_at)
      )
    end;
$$;

-- 8. Update staff_documents & storage.objects SELECT RLS to enforce 5-day expiry server-side
drop policy if exists staff_documents_select on public.staff_documents;
create policy staff_documents_select on public.staff_documents
  for select using (
    public.is_management()
    or public.can_staff_view_document(staff_id, document_type, expires_at, visible_from)
  );

drop policy if exists staff_documents_storage_select on storage.objects;
create policy staff_documents_storage_select on storage.objects
  for select using (
    bucket_id = 'staff-documents'
    and (
      public.is_management()
      or (
        (storage.foldername(name))[1] = public.my_staff_id()
        and (
          coalesce((storage.foldername(name))[2], '') not in ('EXPERIENCE_LETTER', 'RELIEVING_LETTER', 'FNF_STATEMENT', 'EXIT_SALARY_SLIP', 'OTHER_EXIT_DOC')
          or exists (
            select 1
            from public.staff_documents sd
            where sd.file_path = storage.objects.name
              and public.can_staff_view_document(sd.staff_id, sd.document_type, sd.expires_at, sd.visible_from)
          )
        )
      )
    )
  );

-- 9. Upgrade review_resignation to support HR/CEO editing LWD and keep portal access until LWD passes
drop function if exists public.review_resignation(text, text, text);

create or replace function public.review_resignation(
  p_request_id text,
  p_decision text,
  p_note text default null,
  p_lwd date default null,
  p_lwd_reason text default null
)
returns public.resignation_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.resignation_requests;
  v_staff public.staff;
  v_stage text;
  v_actor_email text := coalesce(nullif(public.jwt_email(), ''), 'SYSTEM');
  v_ceo_profile record;
  v_hr_profile record;
  v_staff_profile record;
  v_effective_lwd date;
  v_exit_days integer := 5;
  v_expires_at timestamptz;
  v_today_ist date := (now() at time zone 'Asia/Kolkata')::date;
  v_reason_text text;
begin
  if not public.is_management() then
    raise exception 'Only HR or Super Admin can review resignations.';
  end if;
  if p_decision not in ('APPROVE', 'REJECT') then
    raise exception 'Invalid review decision.';
  end if;

  select * into v_row from public.resignation_requests where id = p_request_id for update;
  if not found then raise exception 'Resignation request not found.'; end if;
  if v_row.status not in ('PENDING_HR', 'PENDING_CEO') then
    raise exception 'This resignation is already %.', v_row.status;
  end if;
  if v_row.staff_id = public.my_staff_id() then
    raise exception 'You cannot review your own resignation.';
  end if;

  select * into v_staff from public.staff where id = v_row.staff_id;
  if not found then raise exception 'Staff member not found.'; end if;

  select p.id, p.email into v_staff_profile
  from public.profiles p
  join public.staff s on lower(s.google_email) = lower(p.email) or lower(coalesce(s.personal_email, '')) = lower(p.email)
  where s.id = v_staff.id
  limit 1;

  select coalesce(exit_doc_download_days, 5) into v_exit_days
  from public.company_settings where id = 'main' limit 1;

  if v_row.status = 'PENDING_HR' then
    if not public.is_hr() then
      raise exception 'The first approval step must be performed by HR.';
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
    update public.resignation_requests
    set status = 'REJECTED', rejected_by = v_actor_email, rejected_at = now(),
        rejection_stage = v_stage, rejection_note = btrim(p_note), updated_at = now()
    where id = p_request_id
    returning * into v_row;

    if v_staff_profile.id is not null then
      perform public.create_notification(
        v_staff_profile.id, v_staff_profile.email, auth.uid(), v_actor_email,
        coalesce(public.my_role(), 'HR'), 'RESIGNATION_REJECTED', 'RESIGNATION', v_row.id,
        'Resignation Rejected',
        'Your resignation has been rejected at ' || v_stage || ' stage. Reason: ' || btrim(p_note)
      );
    end if;

    if v_stage = 'CEO' then
      for v_hr_profile in
        select p.id, p.email from public.profiles p
        join public.user_roles ur on ur.email = p.email
        where ur.role = 'HR' and p.is_active
      loop
        perform public.create_notification(
          v_hr_profile.id, v_hr_profile.email, auth.uid(), v_actor_email,
          'SUPER_ADMIN', 'RESIGNATION_REJECTED', 'RESIGNATION', v_row.id,
          'Resignation Rejected by CEO',
          format('%s''s resignation was rejected by CEO. Reason: %s', v_staff.full_name, btrim(p_note))
        );
      end loop;
    end if;

    insert into public.audit_logs (actor_uid, actor_email, actor_role, action, entity_type, entity_id, details)
    values (
      coalesce(auth.uid()::text, 'SYSTEM'), v_actor_email, coalesce(public.my_role(), 'HR'),
      'REJECT_RESIGNATION', 'RESIGNATION', v_row.id,
      jsonb_build_object('staffId', v_row.staff_id, 'stage', v_stage, 'note', p_note)::text
    );
    return v_row;
  end if;

  v_effective_lwd := coalesce(p_lwd, v_row.hr_approved_lwd, v_row.last_working_date);
  v_reason_text := nullif(btrim(coalesce(p_lwd_reason, '')), '');

  if v_stage = 'HR' then
    update public.resignation_requests
    set status = 'PENDING_CEO',
        proposed_lwd = coalesce(proposed_lwd, last_working_date),
        hr_approved_lwd = v_effective_lwd,
        last_working_date = v_effective_lwd,
        lwd_change_reason = coalesce(v_reason_text, lwd_change_reason),
        hr_reviewed_by = v_actor_email,
        hr_reviewed_at = now(),
        hr_note = nullif(btrim(coalesce(p_note, '')), ''),
        updated_at = now()
    where id = p_request_id
    returning * into v_row;

    if v_staff_profile.id is not null then
      perform public.create_notification(
        v_staff_profile.id, v_staff_profile.email, auth.uid(), v_actor_email,
        'HR', 'RESIGNATION_HR_APPROVED', 'RESIGNATION', v_row.id,
        'Resignation Approved by HR',
        'HR reviewed your resignation (proposed Last Working Date: ' || v_effective_lwd || ') and forwarded it to CEO for final approval.'
      );
    end if;

    for v_ceo_profile in
      select p.id, p.email from public.profiles p
      join public.user_roles ur on ur.email = p.email
      where ur.role = 'SUPER_ADMIN' and p.is_active
    loop
      perform public.create_notification(
        v_ceo_profile.id, v_ceo_profile.email, auth.uid(), v_actor_email,
        'HR', 'RESIGNATION_HR_APPROVED', 'RESIGNATION', v_row.id,
        'Resignation Awaiting Final Approval',
        v_staff.full_name || ' (' || v_staff.employee_code || ') resignation approved by HR. Proposed LWD: ' || v_effective_lwd || '.'
      );
    end loop;

    insert into public.audit_logs (actor_uid, actor_email, actor_role, action, entity_type, entity_id, details)
    values (
      coalesce(auth.uid()::text, 'SYSTEM'), v_actor_email, 'HR',
      'HR_APPROVE_RESIGNATION', 'RESIGNATION', v_row.id,
      jsonb_build_object('staffId', v_row.staff_id, 'hrApprovedLwd', v_effective_lwd, 'lwdReason', v_reason_text)::text
    );
    return v_row;
  end if;

  -- CEO Final Approval: confirm final LWD + set 5-day exit document download window
  v_expires_at := public.compute_exit_docs_expiry(v_effective_lwd, v_exit_days);

  update public.resignation_requests
  set status = 'APPROVED',
      proposed_lwd = coalesce(proposed_lwd, last_working_date),
      hr_approved_lwd = coalesce(hr_approved_lwd, last_working_date),
      final_lwd = v_effective_lwd,
      last_working_date = v_effective_lwd,
      lwd_change_reason = coalesce(v_reason_text, lwd_change_reason),
      exit_docs_expires_at = v_expires_at,
      exit_mode_started_at = case when v_effective_lwd < v_today_ist then coalesce(exit_mode_started_at, now()) else exit_mode_started_at end,
      ceo_reviewed_by = v_actor_email,
      ceo_reviewed_at = now(),
      ceo_note = nullif(btrim(coalesce(p_note, '')), ''),
      updated_at = now()
  where id = p_request_id
  returning * into v_row;

  -- Set leaving_date to confirmed final LWD; only flip status='Left' immediately if LWD already passed
  update public.staff
  set status = case when v_effective_lwd < v_today_ist then 'Left' else status end,
      leaving_date = v_effective_lwd,
      leaving_reason = v_row.reason,
      updated_at = now()
  where id = v_row.staff_id;

  -- Apply the 5-day exit window to any already-uploaded exit docs for this staff member
  update public.staff_documents
  set expires_at = coalesce(expires_at, v_expires_at)
  where staff_id = v_row.staff_id
    and document_type in ('EXPERIENCE_LETTER', 'RELIEVING_LETTER', 'FNF_STATEMENT', 'EXIT_SALARY_SLIP', 'OTHER_EXIT_DOC');

  -- Cancel pending leave requests starting after final LWD
  update public.leave_requests
  set status = 'CANCELLED', cancelled_at = now(), updated_at = now()
  where staff_id = v_row.staff_id
    and status = 'PENDING'
    and start_date > v_effective_lwd;

  if v_staff_profile.id is not null then
    perform public.create_notification(
      v_staff_profile.id, v_staff_profile.email, auth.uid(), v_actor_email,
      'SUPER_ADMIN', 'RESIGNATION_CEO_APPROVED', 'RESIGNATION', v_row.id,
      'Resignation Approved — Last Working Date Confirmed',
      'Your confirmed Last Working Date is ' || v_effective_lwd || '. Exit documents will be available to download for ' || v_exit_days || ' days after your Last Working Date.'
    );
  end if;

  for v_hr_profile in
    select p.id, p.email from public.profiles p
    join public.user_roles ur on ur.email = p.email
    where ur.role = 'HR' and p.is_active
  loop
    perform public.create_notification(
      v_hr_profile.id, v_hr_profile.email, auth.uid(), v_actor_email,
      'SUPER_ADMIN', 'RESIGNATION_CEO_APPROVED', 'RESIGNATION', v_row.id,
      'Resignation Final Approved',
      format('%s''s resignation is approved. Final LWD: %s. Upload exit docs within window.', v_staff.full_name, v_effective_lwd)
    );
  end loop;

  insert into public.audit_logs (actor_uid, actor_email, actor_role, action, entity_type, entity_id, details)
  values (
    coalesce(auth.uid()::text, 'SYSTEM'), v_actor_email, 'SUPER_ADMIN',
    'CEO_APPROVE_RESIGNATION', 'RESIGNATION', v_row.id,
    jsonb_build_object('staffId', v_row.staff_id, 'finalLwd', v_effective_lwd, 'exitDocsExpiresAt', v_expires_at, 'lwdReason', v_reason_text)::text
  );

  return v_row;
end;
$$;

revoke all on function public.review_resignation(text, text, text, date, text) from public, anon;
grant execute on function public.review_resignation(text, text, text, date, text) to authenticated;

-- 10. RPC: HR/CEO extend 5-day exit documents download window
create or replace function public.extend_exit_docs_window(
  p_resignation_id text,
  p_extra_days integer,
  p_reason text
)
returns public.resignation_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.resignation_requests;
  v_new_expiry timestamptz;
  v_actor_email text := coalesce(nullif(public.jwt_email(), ''), 'SYSTEM');
begin
  if not public.is_management() then
    raise exception 'Only HR or Super Admin can extend exit document access.';
  end if;
  if coalesce(p_extra_days, 0) < 1 or p_extra_days > 90 then
    raise exception 'Extension must be between 1 and 90 days.';
  end if;
  if length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'A reason is required to extend exit document access.';
  end if;

  select * into v_row from public.resignation_requests where id = p_resignation_id for update;
  if not found then raise exception 'Resignation request not found.'; end if;
  if v_row.status <> 'APPROVED' then
    raise exception 'Only approved resignations have an exit document window.';
  end if;

  v_new_expiry := greatest(coalesce(v_row.exit_docs_expires_at, now()), now()) + make_interval(days => p_extra_days);

  update public.resignation_requests
  set exit_docs_expires_at = v_new_expiry,
      updated_at = now()
  where id = p_resignation_id
  returning * into v_row;

  update public.staff_documents
  set expires_at = v_new_expiry
  where staff_id = v_row.staff_id
    and document_type in ('EXPERIENCE_LETTER', 'RELIEVING_LETTER', 'FNF_STATEMENT', 'EXIT_SALARY_SLIP', 'OTHER_EXIT_DOC');

  insert into public.audit_logs (actor_uid, actor_email, actor_role, action, entity_type, entity_id, details)
  values (
    coalesce(auth.uid()::text, 'SYSTEM'), v_actor_email, coalesce(public.my_role(), 'HR'),
    'EXTEND_EXIT_DOCS_WINDOW', 'RESIGNATION', v_row.id,
    jsonb_build_object('staffId', v_row.staff_id, 'extraDays', p_extra_days, 'newExpiresAt', v_new_expiry, 'reason', btrim(p_reason))::text
  );

  return v_row;
end;
$$;

revoke all on function public.extend_exit_docs_window(text, integer, text) from public, anon;
grant execute on function public.extend_exit_docs_window(text, integer, text) to authenticated;

-- 11. RPCs: Submit & two-step review Rejoin Request
create or replace function public.submit_rejoin_request(
  p_requested_join_date date,
  p_reason text
)
returns public.rejoin_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff_id text := public.my_staff_id();
  v_staff public.staff;
  v_last_resign public.resignation_requests;
  v_cooldown integer := 30;
  v_lwd date;
  v_eligible_date date;
  v_today_ist date := (now() at time zone 'Asia/Kolkata')::date;
  v_row public.rejoin_requests;
  v_actor_email text := coalesce(nullif(public.jwt_email(), ''), 'SYSTEM');
  v_hr_profile record;
begin
  if v_staff_id is null then
    raise exception 'No staff profile linked to your account.';
  end if;
  if length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'Please enter a reason / message for your rejoin request.';
  end if;

  select * into v_staff from public.staff where id = v_staff_id;
  if not found then raise exception 'Staff member not found.'; end if;

  if not public.is_staff_post_exit(v_staff_id) then
    raise exception 'Rejoin requests are only available after your Last Working Date.';
  end if;

  if exists (
    select 1 from public.rejoin_requests
    where staff_id = v_staff_id and status in ('PENDING_HR', 'PENDING_CEO')
  ) then
    raise exception 'You already have a pending rejoin request.';
  end if;

  select * into v_last_resign
  from public.resignation_requests
  where staff_id = v_staff_id and status = 'APPROVED'
  order by coalesce(final_lwd, last_working_date) desc
  limit 1;

  select coalesce(rejoin_cooldown_days, 30) into v_cooldown
  from public.company_settings where id = 'main' limit 1;

  v_lwd := coalesce(v_last_resign.final_lwd, v_last_resign.last_working_date, v_staff.leaving_date::date);
  if v_lwd is not null and v_cooldown > 0 then
    v_eligible_date := v_lwd + v_cooldown;
    if v_today_ist < v_eligible_date then
      raise exception 'Rejoin requests unlock on % (% day cooldown after LWD).', v_eligible_date, v_cooldown;
    end if;
  end if;

  insert into public.rejoin_requests (
    staff_id, resignation_id, requested_join_date, reason, status
  ) values (
    v_staff_id, v_last_resign.id, coalesce(p_requested_join_date, v_today_ist), btrim(p_reason), 'PENDING_HR'
  ) returning * into v_row;

  for v_hr_profile in
    select p.id, p.email from public.profiles p
    join public.user_roles ur on ur.email = p.email
    where ur.role = 'HR' and p.is_active
  loop
    perform public.create_notification(
      v_hr_profile.id, v_hr_profile.email, auth.uid(), v_actor_email,
      'STAFF', 'RESIGNATION_SUBMITTED', 'RESIGNATION', v_row.id,
      'Rejoin Request Submitted',
      format('%s (%s) requested to rejoin from %s.', v_staff.full_name, v_staff.employee_code, v_row.requested_join_date)
    );
  end loop;

  insert into public.audit_logs (actor_uid, actor_email, actor_role, action, entity_type, entity_id, details)
  values (
    coalesce(auth.uid()::text, 'SYSTEM'), v_actor_email, 'STAFF',
    'SUBMIT_REJOIN_REQUEST', 'STAFF', v_staff_id,
    jsonb_build_object('rejoinRequestId', v_row.id, 'requestedJoinDate', v_row.requested_join_date)::text
  );

  return v_row;
end;
$$;

revoke all on function public.submit_rejoin_request(date, text) from public, anon;
grant execute on function public.submit_rejoin_request(date, text) to authenticated;

create or replace function public.review_rejoin_request(
  p_request_id text,
  p_decision text,
  p_note text default null,
  p_join_date date default null
)
returns public.rejoin_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.rejoin_requests;
  v_staff public.staff;
  v_stage text;
  v_actor_email text := coalesce(nullif(public.jwt_email(), ''), 'SYSTEM');
  v_join_date date;
begin
  if not public.is_management() then
    raise exception 'Only HR or Super Admin can review rejoin requests.';
  end if;
  if p_decision not in ('APPROVE', 'REJECT') then
    raise exception 'Invalid decision.';
  end if;

  select * into v_row from public.rejoin_requests where id = p_request_id for update;
  if not found then raise exception 'Rejoin request not found.'; end if;
  if v_row.status not in ('PENDING_HR', 'PENDING_CEO') then
    raise exception 'Rejoin request is already %.', v_row.status;
  end if;

  select * into v_staff from public.staff where id = v_row.staff_id;
  if not found then raise exception 'Staff member not found.'; end if;

  if v_row.status = 'PENDING_HR' then
    if not public.is_hr() then raise exception 'First approval must be performed by HR.'; end if;
    v_stage := 'HR';
  else
    if not public.is_super_admin() then raise exception 'Final approval must be performed by the CEO.'; end if;
    v_stage := 'CEO';
  end if;

  if p_decision = 'REJECT' then
    if length(btrim(coalesce(p_note, ''))) = 0 then
      raise exception 'A rejection note is required.';
    end if;
    update public.rejoin_requests
    set status = 'REJECTED', rejected_by = v_actor_email, rejected_at = now(),
        rejection_stage = v_stage, rejection_note = btrim(p_note), updated_at = now()
    where id = p_request_id
    returning * into v_row;
    return v_row;
  end if;

  v_join_date := coalesce(p_join_date, v_row.requested_join_date);

  if v_stage = 'HR' then
    update public.rejoin_requests
    set status = 'PENDING_CEO', requested_join_date = v_join_date,
        hr_reviewed_by = v_actor_email, hr_reviewed_at = now(),
        hr_note = nullif(btrim(coalesce(p_note, '')), ''), updated_at = now()
    where id = p_request_id
    returning * into v_row;
    return v_row;
  end if;

  -- CEO approval reactivates the employee cleanly
  update public.rejoin_requests
  set status = 'APPROVED', requested_join_date = v_join_date,
      ceo_reviewed_by = v_actor_email, ceo_reviewed_at = now(),
      ceo_note = nullif(btrim(coalesce(p_note, '')), ''), updated_at = now()
  where id = p_request_id
  returning * into v_row;

  update public.staff
  set status = 'Active',
      rejoined_date = v_join_date,
      leaving_date = null,
      leaving_reason = null,
      updated_at = now()
  where id = v_row.staff_id;

  insert into public.audit_logs (actor_uid, actor_email, actor_role, action, entity_type, entity_id, details)
  values (
    coalesce(auth.uid()::text, 'SYSTEM'), v_actor_email, 'SUPER_ADMIN',
    'CEO_APPROVE_REJOIN', 'STAFF', v_row.staff_id,
    jsonb_build_object('rejoinRequestId', v_row.id, 'rejoinedDate', v_join_date, 'note', p_note)::text
  );

  return v_row;
end;
$$;

revoke all on function public.review_rejoin_request(text, text, text, date) from public, anon;
grant execute on function public.review_rejoin_request(text, text, text, date) to authenticated;

-- 12. Exclude exited staff (past approved final_lwd) from WorkTime active roster
create or replace function public.worktime_get_active_roster()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_staff jsonb;
  v_settings jsonb;
begin
  if not (public.is_worktime_device() or public.is_management()) then
    raise exception 'Only the WorkTime device or management can read the attendance roster.';
  end if;

  select coalesce(jsonb_agg(row_obj), '[]'::jsonb)
  into v_staff
  from (
    select
      jsonb_build_object(
        'staffId', s.id,
        'fullName', s.full_name,
        'employeeCode', s.employee_code,
        'department', s.department,
        'designation', s.designation,
        'descriptors', coalesce(fp.descriptors, '[]'::jsonb),
        'hasFace', (fp.staff_id is not null and jsonb_array_length(coalesce(fp.descriptors, '[]'::jsonb)) > 0),
        'hasPin', (fp.worktime_pin_hash is not null),
        'lastPunchTypeToday', lp.punch_type,
        'lastPunchAtToday', lp.punched_at,
        'suggestedNextPunch', case
          when lp.punch_type is null then 'IN'
          when lp.punch_type = 'IN' then 'BREAK_START'
          when lp.punch_type = 'BREAK_START' then 'BREAK_END'
          when lp.punch_type = 'BREAK_END' then 'OUT'
          else 'IN'
        end
      ) as row_obj
    from public.staff s
    left join public.staff_face_profiles fp on fp.staff_id = s.id
    left join lateral (
      select p.punch_type, p.punched_at
      from public.attendance_punches p
      where p.staff_id = s.id and p.work_date = v_today
      order by p.punched_at desc
      limit 1
    ) lp on true
    where s.status = 'Active'
      and not public.is_staff_post_exit(s.id)
    order by s.full_name asc
  ) t;

  select jsonb_build_object(
    'companyName', coalesce(company_name, 'Topclues Solutions'),
    'faceMatchThreshold', coalesce(face_match_threshold, 0.48),
    'pinFallbackEnabled', coalesce(worktime_pin_fallback_enabled, true),
    'autoResetSeconds', coalesce(worktime_auto_reset_seconds, 3),
    'worktimeEnabled', coalesce(worktime_enabled, true)
  )
  into v_settings
  from public.company_settings
  where id = 'main'
  limit 1;

  return jsonb_build_object('staff', v_staff, 'settings', coalesce(v_settings, '{}'::jsonb));
end;
$$;
