-- Add structured CV/Resume JSON storage on public.staff and support up to 4
-- CV supporting documents (CV_ATTACHMENT) in public.staff_documents + Storage.

-- 1. Add cv_data column to public.staff
alter table public.staff
  add column if not exists cv_data jsonb;

-- 2. Extend staff_documents.document_type to allow CV_ATTACHMENT
alter table public.staff_documents
  drop constraint if exists staff_documents_document_type_check;

alter table public.staff_documents
  add constraint staff_documents_document_type_check check (document_type in (
    'OFFER_LETTER',
    'RESIGNATION_LETTER',
    'EXPERIENCE_LETTER',
    'RELIEVING_LETTER',
    'CV_ATTACHMENT',
    'OTHER'
  ));

-- 3. Enforce max 4 CV_ATTACHMENT documents per staff member
create or replace function public.enforce_max_cv_attachments()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  if new.document_type = 'CV_ATTACHMENT' then
    select count(*)
      into v_count
    from public.staff_documents
    where staff_id = new.staff_id
      and document_type = 'CV_ATTACHMENT';

    if v_count >= 4 then
      raise exception 'Maximum of 4 supporting documents allowed per staff CV.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_enforce_max_cv_attachments on public.staff_documents;
create trigger trg_enforce_max_cv_attachments
  before insert on public.staff_documents
  for each row
  execute function public.enforce_max_cv_attachments();

-- 4. Allow staff to insert/delete their own CV_ATTACHMENT rows in staff_documents
drop policy if exists staff_documents_insert_own_cv on public.staff_documents;
create policy staff_documents_insert_own_cv on public.staff_documents
  for insert to authenticated
  with check (
    staff_id = public.my_staff_id()
    and document_type = 'CV_ATTACHMENT'
  );

drop policy if exists staff_documents_delete_own_cv on public.staff_documents;
create policy staff_documents_delete_own_cv on public.staff_documents
  for delete to authenticated
  using (
    staff_id = public.my_staff_id()
    and document_type = 'CV_ATTACHMENT'
  );

-- 5. Allow staff to upload/delete their own CV_ATTACHMENT files in storage.objects
drop policy if exists staff_documents_storage_insert_mgmt on storage.objects;
create policy staff_documents_storage_insert_mgmt on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'staff-documents'
    and (
      public.is_management()
      or (
        (storage.foldername(name))[1] = public.my_staff_id()
        and (storage.foldername(name))[2] in ('RESIGNATION_LETTER', 'CV_ATTACHMENT')
      )
    )
  );

drop policy if exists staff_documents_storage_delete_mgmt on storage.objects;
create policy staff_documents_storage_delete_mgmt on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'staff-documents'
    and (
      public.is_management()
      or (
        (storage.foldername(name))[1] = public.my_staff_id()
        and (storage.foldername(name))[2] = 'CV_ATTACHMENT'
      )
    )
  );

-- 6. RPC for Staff (own profile) or Management (HR / CEO) to save cv_data safely
create or replace function public.save_staff_cv(
  p_staff_id text,
  p_cv_data jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_saved jsonb;
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  if p_staff_id is null or length(trim(p_staff_id)) = 0 then
    raise exception 'staff_id is required.';
  end if;

  if not (public.is_management() or p_staff_id = public.my_staff_id()) then
    raise exception 'You do not have permission to update this CV.';
  end if;

  update public.staff
  set cv_data = p_cv_data,
      updated_at = now()
  where id = p_staff_id
  returning cv_data into v_saved;

  if not found then
    raise exception 'Staff record not found.';
  end if;

  return v_saved;
end;
$$;

revoke all on function public.save_staff_cv(text, jsonb) from public, anon;
grant execute on function public.save_staff_cv(text, jsonb) to authenticated;
