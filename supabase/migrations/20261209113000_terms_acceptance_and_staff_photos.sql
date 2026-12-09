-- Terms & Conditions acceptance tracking + Staff Profile Photos bucket
-- Generated: 2026-12-09

-- =============================================================================
-- 1. STAFF TABLE: Track latest accepted Terms & Conditions on employee profile
-- =============================================================================

alter table public.staff
  add column if not exists accepted_terms_version_id text,
  add column if not exists terms_accepted_at timestamptz;

-- =============================================================================
-- 2. STAFF TERMS ACCEPTANCES AUDIT TABLE
-- =============================================================================

create table if not exists public.staff_terms_acceptances (
  id uuid primary key default gen_random_uuid(),
  staff_id text not null references public.staff(id) on delete cascade,
  terms_version_id text not null references public.terms_versions(id) on delete cascade,
  version_number text not null,
  accepted_at timestamptz not null default now(),
  accepted_by_uid uuid,
  user_agent text,
  constraint staff_terms_acceptances_unique unique (staff_id, terms_version_id)
);

alter table public.staff_terms_acceptances enable row level security;

drop policy if exists staff_terms_acceptances_select on public.staff_terms_acceptances;
create policy staff_terms_acceptances_select on public.staff_terms_acceptances
  for select to authenticated
  using (
    public.is_management()
    or staff_id = public.my_staff_id()
  );

drop policy if exists staff_terms_acceptances_insert_own on public.staff_terms_acceptances;
create policy staff_terms_acceptances_insert_own on public.staff_terms_acceptances
  for insert to authenticated
  with check (
    staff_id = public.my_staff_id()
  );

-- RPC: Record Terms & Conditions acceptance against the employee's profile
create or replace function public.accept_terms_version(
  p_terms_version_id text,
  p_version_number text,
  p_user_agent text default null
)
returns public.staff_terms_acceptances
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff_id text;
  v_now timestamptz := now();
  v_row public.staff_terms_acceptances;
begin
  v_staff_id := public.my_staff_id();
  if v_staff_id is null then
    raise exception 'No staff profile linked to current user.';
  end if;

  insert into public.staff_terms_acceptances (
    staff_id,
    terms_version_id,
    version_number,
    accepted_at,
    accepted_by_uid,
    user_agent
  )
  values (
    v_staff_id,
    p_terms_version_id,
    p_version_number,
    v_now,
    auth.uid(),
    left(p_user_agent, 300)
  )
  on conflict (staff_id, terms_version_id) do update
    set accepted_at = excluded.accepted_at,
        accepted_by_uid = excluded.accepted_by_uid,
        user_agent = excluded.user_agent
  returning * into v_row;

  update public.staff
  set accepted_terms_version_id = p_terms_version_id,
      terms_accepted_at = v_now
  where id = v_staff_id;

  return v_row;
end;
$$;

grant execute on function public.accept_terms_version(text, text, text) to authenticated;

-- =============================================================================
-- 3. STAFF PROFILE PHOTOS BUCKET + RPC
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'staff-photos',
  'staff-photos',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

drop policy if exists staff_photos_public_read on storage.objects;
create policy staff_photos_public_read on storage.objects
  for select to public
  using (bucket_id = 'staff-photos');

drop policy if exists staff_photos_authenticated_upload on storage.objects;
create policy staff_photos_authenticated_upload on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'staff-photos'
    and (
      public.is_management()
      or split_part(name, '/', 1) = public.my_staff_id()
    )
  );

drop policy if exists staff_photos_authenticated_update on storage.objects;
create policy staff_photos_authenticated_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'staff-photos'
    and (
      public.is_management()
      or split_part(name, '/', 1) = public.my_staff_id()
    )
  );

create or replace function public.update_staff_profile_photo(
  p_staff_id text,
  p_photo_url text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (public.is_management() or p_staff_id = public.my_staff_id()) then
    raise exception 'Not authorized to update profile photo for this staff member.';
  end if;

  update public.staff
  set profile_photo_url = p_photo_url
  where id = p_staff_id;
end;
$$;

grant execute on function public.update_staff_profile_photo(text, text) to authenticated;

notify pgrst, 'reload schema';
