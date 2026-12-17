-- Support staff PNG signature (CV_SIGNATURE) in public.staff_documents & Storage
-- Used exclusively for generating the employee's CV with signature.

-- 1. Extend staff_documents.document_type to allow CV_SIGNATURE
alter table public.staff_documents
  drop constraint if exists staff_documents_document_type_check;

alter table public.staff_documents
  add constraint staff_documents_document_type_check check (document_type in (
    'OFFER_LETTER',
    'RESIGNATION_LETTER',
    'EXPERIENCE_LETTER',
    'RELIEVING_LETTER',
    'CV_ATTACHMENT',
    'CV_SIGNATURE',
    'OTHER'
  ));

-- 2. Enforce PNG-only & <= 200 KB for CV_SIGNATURE in DB
create or replace function public.validate_cv_signature_doc()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.document_type = 'CV_SIGNATURE' then
    if lower(coalesce(new.mime_type, '')) <> 'image/png' then
      raise exception 'Signature must be a PNG image (.png).';
    end if;
    if coalesce(new.file_size, 0) > 204800 then
      raise exception 'Signature PNG must be 200 KB or smaller.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_validate_cv_signature_doc on public.staff_documents;
create trigger trg_validate_cv_signature_doc
  before insert on public.staff_documents
  for each row
  execute function public.validate_cv_signature_doc();

-- 3. Allow staff to insert/delete their own CV_SIGNATURE rows in staff_documents
drop policy if exists staff_documents_insert_own_cv on public.staff_documents;
create policy staff_documents_insert_own_cv on public.staff_documents
  for insert to authenticated
  with check (
    staff_id = public.my_staff_id()
    and document_type in ('CV_ATTACHMENT', 'CV_SIGNATURE')
  );

drop policy if exists staff_documents_delete_own_cv on public.staff_documents;
create policy staff_documents_delete_own_cv on public.staff_documents
  for delete to authenticated
  using (
    staff_id = public.my_staff_id()
    and document_type in ('CV_ATTACHMENT', 'CV_SIGNATURE')
  );

-- 4. Allow staff to upload/delete their own CV_SIGNATURE files in storage.objects
drop policy if exists staff_documents_storage_insert_mgmt on storage.objects;
create policy staff_documents_storage_insert_mgmt on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'staff-documents'
    and (
      public.is_management()
      or (
        (storage.foldername(name))[1] = public.my_staff_id()
        and (storage.foldername(name))[2] in ('RESIGNATION_LETTER', 'CV_ATTACHMENT', 'CV_SIGNATURE')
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
        and (storage.foldername(name))[2] in ('CV_ATTACHMENT', 'CV_SIGNATURE')
      )
    )
  );
