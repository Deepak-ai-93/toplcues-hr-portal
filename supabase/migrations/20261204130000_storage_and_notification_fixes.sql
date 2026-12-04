-- Phase 2/6 support: Notifications mark-as-read, Staff Documents Storage bucket, Resignation letter attachment
-- Generated: 2026-12-04

-- =============================================================================
-- 1. NOTIFICATIONS: Mark as read policy & RPCs
-- =============================================================================

grant update (read_at) on public.notifications to authenticated;

drop policy if exists notifications_update_own on public.notifications;
create policy notifications_update_own on public.notifications
  for update to authenticated
  using (recipient_uid = auth.uid())
  with check (recipient_uid = auth.uid());

create or replace function public.mark_notification_read(p_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.notifications
  set read_at = coalesce(read_at, now())
  where id = p_id
    and recipient_uid = auth.uid();
end;
$$;

create or replace function public.mark_all_notifications_read()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  update public.notifications
  set read_at = now()
  where recipient_uid = auth.uid()
    and read_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

grant execute on function public.mark_notification_read(text) to authenticated;
grant execute on function public.mark_all_notifications_read() to authenticated;

-- =============================================================================
-- 2. STAFF DOCUMENTS: Allow staff to insert own RESIGNATION_LETTER
-- =============================================================================

drop policy if exists staff_documents_insert_own_resignation on public.staff_documents;
create policy staff_documents_insert_own_resignation on public.staff_documents
  for insert to authenticated
  with check (
    staff_id = public.my_staff_id()
    and document_type = 'RESIGNATION_LETTER'
  );

-- =============================================================================
-- 3. STORAGE BUCKET: staff-documents (private, 5MB limit)
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'staff-documents',
  'staff-documents',
  false,
  5242880,
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'image/png',
    'image/jpeg'
  ]
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists staff_documents_storage_select on storage.objects;
create policy staff_documents_storage_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'staff-documents'
    and (
      public.is_management()
      or (storage.foldername(name))[1] = public.my_staff_id()
    )
  );

drop policy if exists staff_documents_storage_insert_mgmt on storage.objects;
create policy staff_documents_storage_insert_mgmt on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'staff-documents'
    and (
      public.is_management()
      or (
        (storage.foldername(name))[1] = public.my_staff_id()
        and (storage.foldername(name))[2] = 'RESIGNATION_LETTER'
      )
    )
  );

drop policy if exists staff_documents_storage_delete_mgmt on storage.objects;
create policy staff_documents_storage_delete_mgmt on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'staff-documents'
    and public.is_management()
  );

-- =============================================================================
-- 4. SUBMIT_RESIGNATION: Optional letter_document_id parameter
-- =============================================================================

create or replace function public.submit_resignation(
  p_last_working_date date,
  p_reason text,
  p_staff_id text default null,
  p_letter_document_id text default null
)
returns public.resignation_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_uid uuid := auth.uid();
  v_actor_email text := public.jwt_email();
  v_staff_id text;
  v_on_behalf boolean := false;
  v_row public.resignation_requests;
  v_staff public.staff;
  v_hr_profile record;
begin
  if p_last_working_date is null then
    raise exception 'Last working date is required.';
  end if;
  if length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'A resignation reason is required.';
  end if;

  if p_staff_id is null then
    v_staff_id := public.my_staff_id();
    if v_staff_id is null then
      raise exception 'Only active staff can submit a resignation.';
    end if;
  else
    if not public.is_management() then
      raise exception 'You can only submit your own resignation.';
    end if;
    v_staff_id := p_staff_id;
    v_on_behalf := true;
  end if;

  select * into v_staff from public.staff where id = v_staff_id;
  if not found or v_staff.status <> 'Active' then
    raise exception 'Staff member is not active.';
  end if;

  if not v_on_behalf and p_last_working_date < current_date then
    raise exception 'Last working date cannot be in the past.';
  end if;

  if exists (
    select 1 from public.resignation_requests r
    where r.staff_id = v_staff_id and r.status in ('PENDING_HR', 'PENDING_CEO')
  ) then
    raise exception 'This staff member already has a resignation awaiting approval.';
  end if;

  insert into public.resignation_requests (
    staff_id, requested_by_uid, requested_by_email, requested_by_role, initiator,
    reason, last_working_date, status, letter_document_id
  ) values (
    v_staff_id, v_actor_uid, v_actor_email, coalesce(public.my_role(), 'STAFF'),
    case when v_on_behalf then 'ON_BEHALF' else 'SELF' end,
    btrim(p_reason), p_last_working_date, 'PENDING_HR', p_letter_document_id
  )
  returning * into v_row;

  insert into public.audit_logs (actor_uid, actor_email, actor_role, action, entity_type, entity_id, details)
  values (
    coalesce(v_actor_uid::text, 'SYSTEM'), v_actor_email, coalesce(public.my_role(), 'STAFF'),
    'SUBMIT_RESIGNATION', 'RESIGNATION', v_row.id,
    jsonb_build_object(
      'staffId', v_staff_id,
      'lastWorkingDate', p_last_working_date,
      'initiator', v_row.initiator,
      'letterDocumentId', p_letter_document_id
    )::text
  );

  for v_hr_profile in
    select p.uid, p.email from public.profiles p
    join public.user_roles ur on ur.email = p.email
    where ur.role = 'HR' and p.is_active
  loop
    perform public.create_notification(
      v_hr_profile.uid,
      v_hr_profile.email,
      v_actor_uid,
      v_actor_email,
      coalesce(public.my_role(), 'STAFF'),
      'RESIGNATION_SUBMITTED',
      'RESIGNATION',
      v_row.id,
      'New Resignation Request',
      v_staff.full_name || ' (' || v_staff.employee_code || ') submitted resignation. Last working date: ' || p_last_working_date
    );
  end loop;

  return v_row;
end;
$$;

grant execute on function public.submit_resignation(date, text, text, text) to authenticated;
