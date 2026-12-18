-- Increase max CV_ATTACHMENT supporting documents per staff member from 4 to 6.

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

    if v_count >= 6 then
      raise exception 'Maximum of 6 supporting documents allowed per staff CV.';
    end if;
  end if;
  return new;
end;
$$;
