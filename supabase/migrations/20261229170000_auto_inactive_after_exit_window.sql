-- ============================================================================
-- Auto-Deactivate Staff to 'Inactive' After 5-Day Exit Document Window
-- + Retain All Records for HR & CEO + Server-Side Payroll Slip Window Guard
-- ============================================================================

-- 1. Helper: latest approved resignation's exit-doc window expiry for a staff member
create or replace function public.get_staff_exit_window_expiry(p_staff_id text)
returns timestamptz
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    rr.exit_docs_expires_at,
    public.compute_exit_docs_expiry(
      coalesce(rr.final_lwd, rr.last_working_date),
      coalesce((select cs.exit_doc_download_days from public.company_settings cs where cs.id = 'main' limit 1), 5)
    )
  )
  from public.resignation_requests rr
  where rr.staff_id = p_staff_id
    and rr.status = 'APPROVED'
  order by coalesce(rr.final_lwd, rr.last_working_date) desc, rr.updated_at desc
  limit 1;
$$;

-- 2. Helper: true when staff has an approved resignation whose exit download window is still open
create or replace function public.is_staff_in_exit_download_window(p_staff_id text)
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
      and s.status in ('Active', 'Left')
      and public.get_staff_exit_window_expiry(s.id) is not null
      and now() <= public.get_staff_exit_window_expiry(s.id)
      and exists (
        select 1
        from public.resignation_requests rr
        where rr.staff_id = s.id
          and rr.status = 'APPROVED'
      )
  );
$$;

-- 3. Helper: true when staff login & self-service reads must be blocked
--    - Manually set to 'Inactive' -> blocked immediately
--    - 'Left' with no active exit download window -> blocked
--    - Approved resignation whose exit_docs_expires_at has passed -> blocked
create or replace function public.is_staff_login_expired(p_staff_id text)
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
        s.status = 'Inactive'
        or (
          s.status = 'Left'
          and not (
            public.get_staff_exit_window_expiry(s.id) is not null
            and now() <= public.get_staff_exit_window_expiry(s.id)
          )
        )
        or (
          public.get_staff_exit_window_expiry(s.id) is not null
          and now() > public.get_staff_exit_window_expiry(s.id)
          and exists (
            select 1
            from public.resignation_requests rr
            where rr.staff_id = s.id
              and rr.status = 'APPROVED'
          )
        )
      )
  );
$$;

-- 4. Keep profiles.is_active synced when staff.status changes (Rejoin, Revoke, Extend, Auto-Inactive)
--    Never deletes staff or profile rows.
create or replace function public.sync_profile_active_on_staff_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_should_be_active boolean;
begin
  if new.status = 'Active' then
    v_should_be_active := true;
  elsif new.status = 'Left' and public.is_staff_in_exit_download_window(new.id) then
    v_should_be_active := true;
  else
    v_should_be_active := false;
  end if;

  update public.profiles p
  set is_active = v_should_be_active,
      updated_at = now()
  where lower(p.email) = lower(new.google_email)
     or (new.personal_email is not null and lower(p.email) = lower(new.personal_email));

  return new;
exception when undefined_column then
  -- In case profiles table does not have updated_at
  update public.profiles p
  set is_active = v_should_be_active
  where lower(p.email) = lower(new.google_email)
     or (new.personal_email is not null and lower(p.email) = lower(new.personal_email));
  return new;
end;
$$;

drop trigger if exists trg_sync_profile_active_on_staff_status on public.staff;
create trigger trg_sync_profile_active_on_staff_status
  after update of status on public.staff
  for each row
  when (old.status is distinct from new.status)
  execute function public.sync_profile_active_on_staff_status();

-- 5. RPC: Batch finalize expired exits (HR / CEO triggered, soft-deactivates to 'Inactive' only)
--    All staff, salary slips, leave, expense, document, and audit records remain permanently retained.
create or replace function public.finalize_expired_exits()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row record;
  v_count integer := 0;
  v_ids text[] := array[]::text[];
  v_actor_email text := coalesce(nullif(public.jwt_email(), ''), 'SYSTEM');
begin
  if not public.is_management() then
    raise exception 'Only HR or Super Admin can run exit finalization.';
  end if;

  for v_row in
    select
      s.id as staff_id,
      s.full_name,
      s.employee_code,
      s.status as prev_status,
      s.google_email,
      s.personal_email,
      rr.id as resignation_id,
      coalesce(rr.final_lwd, rr.last_working_date) as final_lwd,
      rr.reason as leaving_reason,
      public.get_staff_exit_window_expiry(s.id) as expires_at
    from public.staff s
    join lateral (
      select r.id, r.final_lwd, r.last_working_date, r.reason
      from public.resignation_requests r
      where r.staff_id = s.id
        and r.status = 'APPROVED'
      order by coalesce(r.final_lwd, r.last_working_date) desc, r.updated_at desc
      limit 1
    ) rr on true
    where s.status in ('Active', 'Left')
      and public.get_staff_exit_window_expiry(s.id) is not null
      and now() > public.get_staff_exit_window_expiry(s.id)
  loop
    update public.staff
    set status = 'Inactive',
        leaving_date = coalesce(leaving_date, v_row.final_lwd),
        leaving_reason = coalesce(leaving_reason, v_row.leaving_reason),
        updated_at = now()
    where id = v_row.staff_id;

    update public.profiles p
    set is_active = false
    where lower(p.email) = lower(v_row.google_email)
       or (v_row.personal_email is not null and lower(p.email) = lower(v_row.personal_email));

    insert into public.audit_logs (
      actor_uid, actor_email, actor_role, action, entity_type, entity_id, details
    ) values (
      coalesce(auth.uid()::text, 'SYSTEM'),
      v_actor_email,
      coalesce(public.my_role(), 'SYSTEM'),
      'AUTO_DEACTIVATE_AFTER_EXIT_WINDOW',
      'STAFF',
      v_row.staff_id,
      jsonb_build_object(
        'previousStatus', v_row.prev_status,
        'newStatus', 'Inactive',
        'resignationId', v_row.resignation_id,
        'finalLwd', v_row.final_lwd,
        'exitDocsExpiresAt', v_row.expires_at
      )::text
    );

    v_count := v_count + 1;
    v_ids := array_append(v_ids, v_row.staff_id);
  end loop;

  return jsonb_build_object(
    'deactivatedCount', v_count,
    'deactivatedStaffIds', to_jsonb(v_ids)
  );
end;
$$;

revoke all on function public.finalize_expired_exits() from public, anon;
grant execute on function public.finalize_expired_exits() to authenticated;

-- 6. RPC: Authoritative login/access check for the signed-in staff member.
--    Also auto-flips the caller's own status to 'Inactive' once their 5-day exit window expires.
create or replace function public.get_my_exit_access_status()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff_id text := public.my_staff_id();
  v_staff public.staff;
  v_expires_at timestamptz;
  v_has_approved_resign boolean := false;
  v_is_post_exit boolean := false;
  v_in_exit_window boolean := false;
  v_can_login boolean := true;
  v_reason text := 'ACTIVE';
  v_last_resign record;
begin
  if v_staff_id is null then
    return jsonb_build_object(
      'hasStaff', false,
      'canLogin', true,
      'isPostExit', false,
      'inExitWindow', false,
      'reason', 'NO_STAFF_PROFILE'
    );
  end if;

  select * into v_staff from public.staff where id = v_staff_id;
  if not found then
    return jsonb_build_object(
      'hasStaff', false,
      'canLogin', false,
      'isPostExit', false,
      'inExitWindow', false,
      'reason', 'STAFF_NOT_FOUND'
    );
  end if;

  select r.id, coalesce(r.final_lwd, r.last_working_date) as final_lwd, r.reason
  into v_last_resign
  from public.resignation_requests r
  where r.staff_id = v_staff.id
    and r.status = 'APPROVED'
  order by coalesce(r.final_lwd, r.last_working_date) desc, r.updated_at desc
  limit 1;

  v_has_approved_resign := found;
  v_expires_at := public.get_staff_exit_window_expiry(v_staff.id);
  v_is_post_exit := public.is_staff_post_exit(v_staff.id);

  if v_staff.status = 'Inactive' then
    v_can_login := false;
    v_in_exit_window := false;
    v_reason := case when v_has_approved_resign and v_expires_at is not null and now() > v_expires_at
      then 'EXIT_WINDOW_EXPIRED'
      else 'INACTIVE'
    end;
  elsif v_has_approved_resign and v_expires_at is not null and now() > v_expires_at then
    -- Auto-deactivate cleanly to 'Inactive' (never deleting any records)
    update public.staff
    set status = 'Inactive',
        leaving_date = coalesce(leaving_date, v_last_resign.final_lwd),
        leaving_reason = coalesce(leaving_reason, v_last_resign.reason),
        updated_at = now()
    where id = v_staff.id;

    update public.profiles p
    set is_active = false
    where lower(p.email) = lower(v_staff.google_email)
       or (v_staff.personal_email is not null and lower(p.email) = lower(v_staff.personal_email));

    insert into public.audit_logs (
      actor_uid, actor_email, actor_role, action, entity_type, entity_id, details
    ) values (
      coalesce(auth.uid()::text, 'SYSTEM'),
      coalesce(nullif(public.jwt_email(), ''), v_staff.google_email),
      'STAFF',
      'AUTO_DEACTIVATE_AFTER_EXIT_WINDOW',
      'STAFF',
      v_staff.id,
      jsonb_build_object(
        'previousStatus', v_staff.status,
        'newStatus', 'Inactive',
        'resignationId', v_last_resign.id,
        'finalLwd', v_last_resign.final_lwd,
        'exitDocsExpiresAt', v_expires_at
      )::text
    );

    v_staff.status := 'Inactive';
    v_can_login := false;
    v_in_exit_window := false;
    v_reason := 'EXIT_WINDOW_EXPIRED';
  elsif v_staff.status = 'Left' then
    if v_has_approved_resign and v_expires_at is not null and now() <= v_expires_at then
      v_can_login := true;
      v_in_exit_window := true;
      v_reason := 'EXIT_DOWNLOAD_WINDOW';
    else
      v_can_login := false;
      v_in_exit_window := false;
      v_reason := 'LEFT';
    end if;
  elsif v_is_post_exit and v_has_approved_resign and v_expires_at is not null and now() <= v_expires_at then
    v_can_login := true;
    v_in_exit_window := true;
    v_reason := 'EXIT_DOWNLOAD_WINDOW';
  else
    v_can_login := true;
    v_in_exit_window := false;
    v_reason := 'ACTIVE';
  end if;

  return jsonb_build_object(
    'hasStaff', true,
    'staffId', v_staff.id,
    'status', v_staff.status,
    'isPostExit', v_is_post_exit,
    'inExitWindow', v_in_exit_window,
    'canLogin', v_can_login,
    'exitDocsExpiresAt', v_expires_at,
    'reason', v_reason
  );
end;
$$;

revoke all on function public.get_my_exit_access_status() from public, anon;
grant execute on function public.get_my_exit_access_status() to authenticated;

-- 7. Upgrade extend_exit_docs_window so extending an expired account re-opens
--    read-only 'Left' exit-window login (never deletes, never grants 'Active' access)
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
  v_staff public.staff;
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

  -- If the staff member had auto-deactivated to 'Inactive', reopen them strictly as 'Left'
  -- so they can log in to download documents until v_new_expiry (read-only Post-Exit mode).
  select * into v_staff from public.staff where id = v_row.staff_id;
  if found and v_staff.status = 'Inactive' then
    update public.staff
    set status = 'Left',
        updated_at = now()
    where id = v_row.staff_id;
  end if;

  if found then
    update public.profiles p
    set is_active = true
    where lower(p.email) = lower(v_staff.google_email)
       or (v_staff.personal_email is not null and lower(p.email) = lower(v_staff.personal_email));
  end if;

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

-- 8. Enforce exit-window expiry server-side on payroll_records SELECT
--    Management (HR & CEO) ALWAYS retain full access to active AND inactive salary slips.
drop policy if exists payroll_records_select on public.payroll_records;
create policy payroll_records_select on public.payroll_records
  for select to authenticated
  using (
    public.is_management()
    or (
      staff_id = public.my_staff_id()
      and not public.is_staff_login_expired(staff_id)
    )
  );

notify pgrst, 'reload schema';
