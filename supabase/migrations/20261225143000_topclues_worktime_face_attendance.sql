-- ============================================================================
-- Topclues WorkTime: Android & iOS PWA Face-Scan Attendance System
-- Migration: 20261225143000_topclues_worktime_face_attendance.sql
--
-- Features:
--   1. Dedicated locked `WORKTIME` role (can ONLY access WorkTime punch RPCs).
--   2. `company_settings` fields for face match threshold, PIN fallback,
--      auto-reset timer, selfie retention days, and OT approval toggle.
--   3. `staff_face_profiles` storing 128-d face embeddings + bcrypt fallback PIN.
--   4. `attendance_punches` immutable event log (server IST timestamp).
--   5. `attendance_daily_records` computed working hours, breaks, late, early, OT.
--   6. Private `attendance-selfies` storage bucket with scoped RLS.
--   7. SECURITY DEFINER RPCs for enrollment, WorkTime roster, face punch,
--      PIN fallback punch, HR/CEO manual adjustment, monthly summary,
--      and one-click sync to Draft/Calculated payroll.
-- ============================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Role constraints & helper functions (add dedicated `WORKTIME` device role)
-- ---------------------------------------------------------------------------

alter table public.user_roles
  drop constraint if exists user_roles_role_check;

alter table public.user_roles
  add constraint user_roles_role_check
  check (role in ('SUPER_ADMIN', 'HR', 'WORKTIME'));

alter table public.profiles
  drop constraint if exists profiles_role_check;

alter table public.profiles
  add constraint profiles_role_check
  check (role in ('SUPER_ADMIN', 'HR', 'STAFF', 'WORKTIME'));

create or replace function public.is_worktime()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_roles r
    where lower(r.email) = public.jwt_email()
      and r.role = 'WORKTIME'
  );
$$;

create or replace function public.is_worktime_or_management()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_worktime() or public.is_management();
$$;

grant execute on function public.is_worktime() to authenticated;
grant execute on function public.is_worktime_or_management() to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Extend company_settings with Topclues WorkTime settings
-- ---------------------------------------------------------------------------

alter table public.company_settings
  add column if not exists face_match_threshold numeric(4, 2) not null default 0.48,
  add column if not exists worktime_pin_fallback_enabled boolean not null default true,
  add column if not exists worktime_auto_reset_seconds integer not null default 3,
  add column if not exists worktime_selfie_retention_days integer not null default 90,
  add column if not exists require_ot_approval_from_worktime boolean not null default true,
  add column if not exists worktime_enabled boolean not null default true;

-- ---------------------------------------------------------------------------
-- 3. Tables: staff_face_profiles, attendance_punches, attendance_daily_records
-- ---------------------------------------------------------------------------

create table if not exists public.staff_face_profiles (
  staff_id text primary key references public.staff (id) on delete cascade,
  descriptors jsonb not null default '[]'::jsonb,
  reference_photo_path text,
  worktime_pin_hash text,
  consent_accepted_at timestamptz,
  enrolled_by text,
  enrolled_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.staff_face_profiles enable row level security;

drop policy if exists staff_face_profiles_mgmt_all on public.staff_face_profiles;
create policy staff_face_profiles_mgmt_all on public.staff_face_profiles
  for all to authenticated
  using (public.is_management())
  with check (public.is_management());

revoke all on public.staff_face_profiles from public, anon;
grant select, insert, update, delete on public.staff_face_profiles to authenticated;

create table if not exists public.attendance_punches (
  id text primary key default gen_random_uuid()::text,
  staff_id text not null references public.staff (id) on delete cascade,
  work_date date not null,
  punch_type text not null check (punch_type in ('IN', 'BREAK_START', 'BREAK_END', 'OUT')),
  punched_at timestamptz not null default now(),
  source text not null default 'WORKTIME' check (source in ('WORKTIME', 'MANUAL_HR', 'MANUAL_CEO', 'MOBILE_GPS')),
  verification_method text not null check (verification_method in ('FACE', 'PIN_FALLBACK', 'MANUAL')),
  face_match_score numeric(5, 4),
  liveness_score numeric(5, 4),
  selfie_path text,
  trust_status text not null default 'VERIFIED' check (trust_status in ('VERIFIED', 'FLAGGED', 'MANUAL_EDITED')),
  flag_reason text,
  offline_queued_at timestamptz,
  created_by text,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists idx_attendance_punches_staff_date
  on public.attendance_punches (staff_id, work_date, punched_at);

create index if not exists idx_attendance_punches_work_date
  on public.attendance_punches (work_date desc);

alter table public.attendance_punches enable row level security;

drop policy if exists attendance_punches_select on public.attendance_punches;
create policy attendance_punches_select on public.attendance_punches
  for select to authenticated
  using (public.is_management() or staff_id = public.my_staff_id());

-- No direct client INSERT/UPDATE/DELETE — writes go only through SECURITY DEFINER RPCs.
revoke all on public.attendance_punches from public, anon;
revoke insert, update, delete on public.attendance_punches from authenticated;
grant select on public.attendance_punches to authenticated;

create table if not exists public.attendance_daily_records (
  staff_id text not null references public.staff (id) on delete cascade,
  work_date date not null,
  first_in timestamptz,
  last_out timestamptz,
  total_break_minutes numeric(8, 2) not null default 0,
  allowed_break_minutes numeric(8, 2) not null default 45,
  extra_break_minutes numeric(8, 2) not null default 0,
  gross_span_minutes numeric(8, 2) not null default 0,
  net_working_minutes numeric(8, 2) not null default 0,
  is_late boolean not null default false,
  late_minutes numeric(8, 2) not null default 0,
  early_leave_minutes numeric(8, 2) not null default 0,
  extra_minutes numeric(8, 2) not null default 0,
  missing_punch_out boolean not null default false,
  flagged_count integer not null default 0,
  status text not null default 'PRESENT'
    check (status in ('PRESENT', 'LATE', 'ON_BREAK', 'ABSENT', 'LEAVE', 'HALF_DAY', 'FLAGGED')),
  manual_override_by text,
  manual_override_reason text,
  updated_at timestamptz not null default now(),
  primary key (staff_id, work_date)
);

create index if not exists idx_attendance_daily_work_date
  on public.attendance_daily_records (work_date desc);

alter table public.attendance_daily_records enable row level security;

drop policy if exists attendance_daily_select on public.attendance_daily_records;
create policy attendance_daily_select on public.attendance_daily_records
  for select to authenticated
  using (public.is_management() or staff_id = public.my_staff_id());

revoke all on public.attendance_daily_records from public, anon;
revoke insert, update, delete on public.attendance_daily_records from authenticated;
grant select on public.attendance_daily_records to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Private Storage Bucket: attendance-selfies
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'attendance-selfies',
  'attendance-selfies',
  false,
  2097152,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = false,
      file_size_limit = 2097152,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists attendance_selfies_upload on storage.objects;
create policy attendance_selfies_upload on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'attendance-selfies'
    and public.is_worktime_or_management()
  );

drop policy if exists attendance_selfies_read_mgmt on storage.objects;
create policy attendance_selfies_read_mgmt on storage.objects
  for select to authenticated
  using (
    bucket_id = 'attendance-selfies'
    and public.is_management()
  );

drop policy if exists attendance_selfies_delete_mgmt on storage.objects;
create policy attendance_selfies_delete_mgmt on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'attendance-selfies'
    and public.is_management()
  );

-- ---------------------------------------------------------------------------
-- 5. Daily Summary Recomputation Helper
-- ---------------------------------------------------------------------------

create or replace function public.recompute_attendance_daily_record(
  p_staff_id text,
  p_work_date date
)
returns public.attendance_daily_records
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tz text := 'Asia/Kolkata';
  v_staff public.staff;
  v_shift_start text := '09:00';
  v_shift_end text := '18:00';
  v_allowed_break numeric := 45;
  v_grace_min integer := 10;
  v_punch record;
  v_first_in timestamptz := null;
  v_last_out timestamptz := null;
  v_break_start timestamptz := null;
  v_total_break_min numeric := 0;
  v_last_type text := null;
  v_flagged_count integer := 0;
  v_gross_span_min numeric := 0;
  v_net_working_min numeric := 0;
  v_extra_break_min numeric := 0;
  v_late_min numeric := 0;
  v_is_late boolean := false;
  v_early_leave_min numeric := 0;
  v_extra_min numeric := 0;
  v_missing_out boolean := false;
  v_status text := 'PRESENT';
  v_shift_start_ts timestamp;
  v_shift_end_ts timestamp;
  v_local_in timestamp;
  v_local_out timestamp;
  v_today_ist date;
  v_manual_by text := null;
  v_manual_reason text := null;
  v_result public.attendance_daily_records;
begin
  select coalesce(nullif(company_timezone, ''), 'Asia/Kolkata')
  into v_tz
  from public.company_settings
  where id = 'main'
  limit 1;

  v_today_ist := (now() at time zone v_tz)::date;

  select * into v_staff from public.staff where id = p_staff_id;
  if found then
    v_shift_start := coalesce(nullif(v_staff.shift_start_time, ''), '09:00');
    v_shift_end := coalesce(nullif(v_staff.shift_end_time, ''), '18:00');
    v_allowed_break := greatest(0, coalesce(v_staff.break_minutes, 45));
  end if;

  select coalesce(late_grace_minutes, 10)
  into v_grace_min
  from public.payroll_rule_versions
  where status = 'Active'
  order by updated_at desc
  limit 1;
  v_grace_min := coalesce(v_grace_min, 10);

  for v_punch in
    select *
    from public.attendance_punches
    where staff_id = p_staff_id
      and work_date = p_work_date
    order by punched_at asc, created_at asc
  loop
    v_last_type := v_punch.punch_type;

    if v_punch.trust_status = 'FLAGGED' then
      v_flagged_count := v_flagged_count + 1;
    end if;

    if v_punch.source in ('MANUAL_HR', 'MANUAL_CEO') then
      v_manual_by := v_punch.created_by;
      v_manual_reason := coalesce(v_punch.note, v_manual_reason);
    end if;

    if v_punch.punch_type = 'IN' then
      if v_first_in is null then
        v_first_in := v_punch.punched_at;
      end if;
    elsif v_punch.punch_type = 'BREAK_START' then
      if v_break_start is null then
        v_break_start := v_punch.punched_at;
      end if;
    elsif v_punch.punch_type = 'BREAK_END' then
      if v_break_start is not null then
        v_total_break_min := v_total_break_min + greatest(0, extract(epoch from (v_punch.punched_at - v_break_start)) / 60.0);
        v_break_start := null;
      end if;
    elsif v_punch.punch_type = 'OUT' then
      v_last_out := v_punch.punched_at;
      if v_break_start is not null then
        v_total_break_min := v_total_break_min + greatest(0, extract(epoch from (v_punch.punched_at - v_break_start)) / 60.0);
        v_break_start := null;
      end if;
    end if;
  end loop;

  v_total_break_min := round(v_total_break_min, 2);
  v_extra_break_min := round(greatest(0, v_total_break_min - v_allowed_break), 2);

  if v_first_in is not null and v_last_out is not null then
    v_gross_span_min := round(greatest(0, extract(epoch from (v_last_out - v_first_in)) / 60.0), 2);
    v_net_working_min := round(greatest(0, v_gross_span_min - v_total_break_min), 2);
  end if;

  -- Shift start/end math in company timezone (IST)
  begin
    v_shift_start_ts := p_work_date + substring(v_shift_start from 1 for 5)::time;
    v_shift_end_ts := p_work_date + substring(v_shift_end from 1 for 5)::time;
    if v_shift_end_ts <= v_shift_start_ts then
      v_shift_end_ts := v_shift_end_ts + interval '1 day';
    end if;

    if v_first_in is not null then
      v_local_in := v_first_in at time zone v_tz;
      if v_local_in > (v_shift_start_ts + make_interval(mins => v_grace_min)) then
        v_is_late := true;
        v_late_min := round(greatest(0, extract(epoch from (v_local_in - v_shift_start_ts)) / 60.0), 2);
      end if;
    end if;

    if v_last_out is not null then
      v_local_out := v_last_out at time zone v_tz;
      if v_local_out < v_shift_end_ts then
        v_early_leave_min := round(greatest(0, extract(epoch from (v_shift_end_ts - v_local_out)) / 60.0), 2);
      elsif v_local_out > v_shift_end_ts then
        v_extra_min := round(greatest(0, extract(epoch from (v_local_out - v_shift_end_ts)) / 60.0), 2);
        -- Align with company rule: OT counts only if >= 30 min
        if v_extra_min < 30 then
          v_extra_min := 0;
        end if;
      end if;
    end if;
  exception when others then
    null;
  end;

  if v_first_in is not null and v_last_out is null and p_work_date < v_today_ist then
    v_missing_out := true;
  end if;

  if v_first_in is null and v_last_out is null then
    v_status := 'ABSENT';
  elsif v_last_type = 'BREAK_START' then
    v_status := 'ON_BREAK';
  elsif v_flagged_count > 0 then
    v_status := 'FLAGGED';
  elsif v_is_late then
    v_status := 'LATE';
  else
    v_status := 'PRESENT';
  end if;

  insert into public.attendance_daily_records (
    staff_id, work_date, first_in, last_out,
    total_break_minutes, allowed_break_minutes, extra_break_minutes,
    gross_span_minutes, net_working_minutes,
    is_late, late_minutes, early_leave_minutes, extra_minutes,
    missing_punch_out, flagged_count, status,
    manual_override_by, manual_override_reason, updated_at
  ) values (
    p_staff_id, p_work_date, v_first_in, v_last_out,
    v_total_break_min, v_allowed_break, v_extra_break_min,
    v_gross_span_min, v_net_working_min,
    v_is_late, v_late_min, v_early_leave_min, v_extra_min,
    v_missing_out, v_flagged_count, v_status,
    v_manual_by, v_manual_reason, now()
  )
  on conflict (staff_id, work_date) do update set
    first_in = excluded.first_in,
    last_out = excluded.last_out,
    total_break_minutes = excluded.total_break_minutes,
    allowed_break_minutes = excluded.allowed_break_minutes,
    extra_break_minutes = excluded.extra_break_minutes,
    gross_span_minutes = excluded.gross_span_minutes,
    net_working_minutes = excluded.net_working_minutes,
    is_late = excluded.is_late,
    late_minutes = excluded.late_minutes,
    early_leave_minutes = excluded.early_leave_minutes,
    extra_minutes = excluded.extra_minutes,
    missing_punch_out = excluded.missing_punch_out,
    flagged_count = excluded.flagged_count,
    status = excluded.status,
    manual_override_by = coalesce(excluded.manual_override_by, public.attendance_daily_records.manual_override_by),
    manual_override_reason = coalesce(excluded.manual_override_reason, public.attendance_daily_records.manual_override_reason),
    updated_at = now()
  returning * into v_result;

  return v_result;
end;
$$;

revoke all on function public.recompute_attendance_daily_record(text, date) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. Management Enrollment & Device Role RPCs
-- ---------------------------------------------------------------------------

create or replace function public.enroll_staff_face_profile(
  p_staff_id text,
  p_descriptors jsonb,
  p_reference_photo_path text default null,
  p_pin text default null,
  p_consent_accepted boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_actor text := coalesce(nullif(public.jwt_email(), ''), 'HR');
  v_pin_clean text := nullif(btrim(coalesce(p_pin, '')), '');
  v_pin_hash text := null;
  v_existing public.staff_face_profiles;
begin
  if not public.is_management() then
    raise exception 'Only HR or Super Admin can enroll staff face profiles.';
  end if;

  if not exists (select 1 from public.staff where id = p_staff_id) then
    raise exception 'Staff profile not found.';
  end if;

  if p_descriptors is null or jsonb_typeof(p_descriptors) <> 'array' or jsonb_array_length(p_descriptors) = 0 then
    raise exception 'At least one face descriptor is required.';
  end if;

  if v_pin_clean is not null then
    if v_pin_clean !~ '^\d{4}$' then
      raise exception 'Fallback PIN must be exactly 4 digits.';
    end if;
    v_pin_hash := crypt(v_pin_clean, gen_salt('bf'));
  end if;

  select * into v_existing from public.staff_face_profiles where staff_id = p_staff_id;

  insert into public.staff_face_profiles (
    staff_id, descriptors, reference_photo_path, worktime_pin_hash,
    consent_accepted_at, enrolled_by, enrolled_at, updated_at
  ) values (
    p_staff_id,
    p_descriptors,
    nullif(btrim(coalesce(p_reference_photo_path, '')), ''),
    v_pin_hash,
    case when p_consent_accepted then now() else null end,
    v_actor,
    now(),
    now()
  )
  on conflict (staff_id) do update set
    descriptors = excluded.descriptors,
    reference_photo_path = coalesce(excluded.reference_photo_path, public.staff_face_profiles.reference_photo_path),
    worktime_pin_hash = coalesce(excluded.worktime_pin_hash, public.staff_face_profiles.worktime_pin_hash),
    consent_accepted_at = coalesce(excluded.consent_accepted_at, public.staff_face_profiles.consent_accepted_at),
    enrolled_by = excluded.enrolled_by,
    updated_at = now();

  insert into public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, entity_type, entity_id, timestamp, details
  ) values (
    gen_random_uuid()::text,
    auth.uid()::text,
    v_actor,
    coalesce(public.my_role(), 'HR'),
    'ENROLL_FACE_PROFILE',
    'STAFF',
    p_staff_id,
    now(),
    json_build_object(
      'descriptorCount', jsonb_array_length(p_descriptors),
      'pinUpdated', v_pin_clean is not null
    )::text
  );

  return json_build_object(
    'staffId', p_staff_id,
    'descriptorCount', jsonb_array_length(p_descriptors),
    'hasPin', (v_pin_hash is not null or (v_existing.worktime_pin_hash is not null))
  );
end;
$$;

revoke all on function public.enroll_staff_face_profile(text, jsonb, text, text, boolean) from public, anon;
grant execute on function public.enroll_staff_face_profile(text, jsonb, text, text, boolean) to authenticated;

create or replace function public.delete_staff_face_profile(p_staff_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_management() then
    raise exception 'Only HR or Super Admin can remove face profiles.';
  end if;
  delete from public.staff_face_profiles where staff_id = p_staff_id;
end;
$$;

revoke all on function public.delete_staff_face_profile(text) from public, anon;
grant execute on function public.delete_staff_face_profile(text) to authenticated;

create or replace function public.grant_worktime_device_role(p_email text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if not public.is_super_admin() then
    raise exception 'Only Super Admin can configure the WorkTime device account.';
  end if;
  if v_email = '' then
    raise exception 'Email is required.';
  end if;
  insert into public.user_roles (email, role, granted_by)
  values (v_email, 'WORKTIME', public.jwt_email())
  on conflict (email) do update set role = 'WORKTIME', granted_by = public.jwt_email();
end;
$$;

revoke all on function public.grant_worktime_device_role(text) from public, anon;
grant execute on function public.grant_worktime_device_role(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Topclues WorkTime Device RPCs (Roster, Face Punch, PIN Fallback Punch)
-- ---------------------------------------------------------------------------

create or replace function public.worktime_get_active_roster()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_tz text := 'Asia/Kolkata';
  v_today date;
  v_settings record;
  v_staff_json jsonb;
begin
  if not public.is_worktime_or_management() then
    raise exception 'Unauthorized: WorkTime device or management access required.';
  end if;

  select
    coalesce(nullif(company_timezone, ''), 'Asia/Kolkata') as tz,
    coalesce(face_match_threshold, 0.48) as face_match_threshold,
    coalesce(worktime_pin_fallback_enabled, true) as pin_fallback_enabled,
    coalesce(worktime_auto_reset_seconds, 3) as auto_reset_seconds,
    coalesce(worktime_enabled, true) as worktime_enabled,
    coalesce(company_name, 'Topclues Solutions') as company_name
  into v_settings
  from public.company_settings
  where id = 'main'
  limit 1;

  v_tz := coalesce(v_settings.tz, 'Asia/Kolkata');
  v_today := (now() at time zone v_tz)::date;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'staffId', s.id,
        'employeeCode', s.employee_code,
        'fullName', s.full_name,
        'department', s.department,
        'designation', s.designation,
        'profilePhotoUrl', s.profile_photo_url,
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
      )
      order by s.full_name asc
    ),
    '[]'::jsonb
  )
  into v_staff_json
  from public.staff s
  left join public.staff_face_profiles fp on fp.staff_id = s.id
  left join lateral (
    select ap.punch_type, ap.punched_at
    from public.attendance_punches ap
    where ap.staff_id = s.id
      and ap.work_date = v_today
    order by ap.punched_at desc, ap.created_at desc
    limit 1
  ) lp on true
  where s.status = 'Active';

  return jsonb_build_object(
    'workDate', v_today,
    'timezone', v_tz,
    'settings', jsonb_build_object(
      'companyName', coalesce(v_settings.company_name, 'Topclues Solutions'),
      'faceMatchThreshold', coalesce(v_settings.face_match_threshold, 0.48),
      'pinFallbackEnabled', coalesce(v_settings.pin_fallback_enabled, true),
      'autoResetSeconds', coalesce(v_settings.auto_reset_seconds, 3),
      'worktimeEnabled', coalesce(v_settings.worktime_enabled, true)
    ),
    'staff', v_staff_json
  );
end;
$$;

revoke all on function public.worktime_get_active_roster() from public, anon;
grant execute on function public.worktime_get_active_roster() to authenticated;

create or replace function public.worktime_record_punch(
  p_staff_id text,
  p_punch_type text,
  p_face_match_score numeric default null,
  p_liveness_score numeric default null,
  p_selfie_path text default null,
  p_offline_queued_at timestamptz default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tz text := 'Asia/Kolkata';
  v_now timestamptz := now();
  v_work_date date;
  v_type text := upper(btrim(coalesce(p_punch_type, '')));
  v_staff public.staff;
  v_recent public.attendance_punches;
  v_trust text := 'VERIFIED';
  v_flag_reason text := null;
  v_punch public.attendance_punches;
  v_daily public.attendance_daily_records;
  v_enabled boolean := true;
begin
  if not public.is_worktime_or_management() then
    raise exception 'Unauthorized: WorkTime device or management access required.';
  end if;

  select
    coalesce(nullif(company_timezone, ''), 'Asia/Kolkata'),
    coalesce(worktime_enabled, true)
  into v_tz, v_enabled
  from public.company_settings
  where id = 'main'
  limit 1;

  if not v_enabled and not public.is_management() then
    raise exception 'Topclues WorkTime punching is currently paused by management.';
  end if;

  if v_type not in ('IN', 'BREAK_START', 'BREAK_END', 'OUT') then
    raise exception 'Invalid punch type. Choose IN, BREAK_START, BREAK_END, or OUT.';
  end if;

  select * into v_staff from public.staff where id = p_staff_id and status = 'Active';
  if not found then
    raise exception 'Active employee profile not found.';
  end if;

  v_work_date := (v_now at time zone v_tz)::date;

  -- Prevent accidental double-tap within 2 minutes for same punch type
  select * into v_recent
  from public.attendance_punches
  where staff_id = p_staff_id
    and work_date = v_work_date
    and punch_type = v_type
    and punched_at > (v_now - interval '2 minutes')
  order by punched_at desc
  limit 1;

  if found then
    raise exception 'Already punched % moments ago. Please wait 2 minutes.', v_type;
  end if;

  if p_offline_queued_at is not null and (v_now - p_offline_queued_at) > interval '5 minutes' then
    v_trust := 'FLAGGED';
    v_flag_reason := 'Synced after offline delay (>5 min)';
  end if;

  if p_liveness_score is not null and p_liveness_score < 0.08 then
    v_trust := 'FLAGGED';
    v_flag_reason := coalesce(v_flag_reason || '; ', '') || 'Low liveness score';
  end if;

  insert into public.attendance_punches (
    staff_id, work_date, punch_type, punched_at, source,
    verification_method, face_match_score, liveness_score, selfie_path,
    trust_status, flag_reason, offline_queued_at, created_by, note
  ) values (
    p_staff_id, v_work_date, v_type, v_now, 'WORKTIME',
    'FACE', p_face_match_score, p_liveness_score, nullif(btrim(coalesce(p_selfie_path, '')), ''),
    v_trust, v_flag_reason, p_offline_queued_at, public.jwt_email(), nullif(btrim(coalesce(p_note, '')), '')
  )
  returning * into v_punch;

  v_daily := public.recompute_attendance_daily_record(p_staff_id, v_work_date);

  return jsonb_build_object(
    'punch', row_to_json(v_punch),
    'daily', row_to_json(v_daily),
    'staffName', v_staff.full_name,
    'employeeCode', v_staff.employee_code
  );
end;
$$;

revoke all on function public.worktime_record_punch(text, text, numeric, numeric, text, timestamptz, text) from public, anon;
grant execute on function public.worktime_record_punch(text, text, numeric, numeric, text, timestamptz, text) to authenticated;

create or replace function public.worktime_verify_pin_and_punch(
  p_staff_id text,
  p_pin text,
  p_punch_type text,
  p_selfie_path text default null,
  p_offline_queued_at timestamptz default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_tz text := 'Asia/Kolkata';
  v_now timestamptz := now();
  v_work_date date;
  v_type text := upper(btrim(coalesce(p_punch_type, '')));
  v_staff public.staff;
  v_fp public.staff_face_profiles;
  v_pin_enabled boolean := true;
  v_punch public.attendance_punches;
  v_daily public.attendance_daily_records;
  v_mgmt record;
begin
  if not public.is_worktime_or_management() then
    raise exception 'Unauthorized: WorkTime device or management access required.';
  end if;

  select
    coalesce(nullif(company_timezone, ''), 'Asia/Kolkata'),
    coalesce(worktime_pin_fallback_enabled, true)
  into v_tz, v_pin_enabled
  from public.company_settings
  where id = 'main'
  limit 1;

  if not v_pin_enabled then
    raise exception 'PIN fallback punching is disabled in Company Settings.';
  end if;

  if v_type not in ('IN', 'BREAK_START', 'BREAK_END', 'OUT') then
    raise exception 'Invalid punch type.';
  end if;

  select * into v_staff from public.staff where id = p_staff_id and status = 'Active';
  if not found then
    raise exception 'Active employee profile not found.';
  end if;

  select * into v_fp from public.staff_face_profiles where staff_id = p_staff_id;
  if not found or v_fp.worktime_pin_hash is null then
    raise exception 'No 4-digit fallback PIN is set for this employee. Contact HR.';
  end if;

  if crypt(coalesce(p_pin, ''), v_fp.worktime_pin_hash) <> v_fp.worktime_pin_hash then
    raise exception 'Incorrect 4-digit PIN.';
  end if;

  v_work_date := (v_now at time zone v_tz)::date;

  insert into public.attendance_punches (
    staff_id, work_date, punch_type, punched_at, source,
    verification_method, selfie_path, trust_status, flag_reason,
    offline_queued_at, created_by, note
  ) values (
    p_staff_id, v_work_date, v_type, v_now, 'WORKTIME',
    'PIN_FALLBACK', nullif(btrim(coalesce(p_selfie_path, '')), ''), 'FLAGGED',
    'PIN fallback used after face match failed',
    p_offline_queued_at, public.jwt_email(), nullif(btrim(coalesce(p_note, '')), '')
  )
  returning * into v_punch;

  v_daily := public.recompute_attendance_daily_record(p_staff_id, v_work_date);

  for v_mgmt in
    select p.id, p.email
    from public.profiles p
    join public.user_roles ur on lower(ur.email) = lower(p.email)
    where ur.role in ('HR', 'SUPER_ADMIN') and p.is_active
  loop
    begin
      perform public.create_notification(
        v_mgmt.id,
        v_mgmt.email,
        auth.uid(),
        public.jwt_email(),
        'WORKTIME',
        'RULES_UPDATED',
        'STAFF',
        v_staff.id,
        'WorkTime PIN Fallback Punch (Review)',
        v_staff.full_name || ' (' || v_staff.employee_code || ') punched ' || v_type || ' using 4-digit PIN fallback. Please review selfie on Attendance page.'
      );
    exception when others then
      null;
    end;
  end loop;

  return jsonb_build_object(
    'punch', row_to_json(v_punch),
    'daily', row_to_json(v_daily),
    'staffName', v_staff.full_name,
    'employeeCode', v_staff.employee_code
  );
end;
$$;

revoke all on function public.worktime_verify_pin_and_punch(text, text, text, text, timestamptz, text) from public, anon;
grant execute on function public.worktime_verify_pin_and_punch(text, text, text, text, timestamptz, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. HR/CEO Manual Adjustment, Monthly Summary & Payroll Sync RPCs
-- ---------------------------------------------------------------------------

create or replace function public.hr_adjust_attendance_punch(
  p_staff_id text,
  p_work_date date,
  p_punch_type text,
  p_punched_at timestamptz,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := coalesce(public.my_role(), 'HR');
  v_actor text := coalesce(nullif(public.jwt_email(), ''), 'HR');
  v_reason text := btrim(coalesce(p_reason, ''));
  v_type text := upper(btrim(coalesce(p_punch_type, '')));
  v_source text := case when v_role = 'SUPER_ADMIN' then 'MANUAL_CEO' else 'MANUAL_HR' end;
  v_punch public.attendance_punches;
  v_daily public.attendance_daily_records;
begin
  if not public.is_management() then
    raise exception 'Only HR or Super Admin can manually adjust attendance punches.';
  end if;
  if v_reason = '' then
    raise exception 'A mandatory reason is required for manual attendance adjustments.';
  end if;
  if v_type not in ('IN', 'BREAK_START', 'BREAK_END', 'OUT') then
    raise exception 'Invalid punch type.';
  end if;

  insert into public.attendance_punches (
    staff_id, work_date, punch_type, punched_at, source,
    verification_method, trust_status, flag_reason, created_by, note
  ) values (
    p_staff_id, p_work_date, v_type, p_punched_at, v_source,
    'MANUAL', 'MANUAL_EDITED', 'Manual adjustment by ' || v_role, v_actor, v_reason
  )
  returning * into v_punch;

  v_daily := public.recompute_attendance_daily_record(p_staff_id, p_work_date);

  insert into public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, entity_type, entity_id, timestamp, details
  ) values (
    gen_random_uuid()::text,
    auth.uid()::text,
    v_actor,
    v_role,
    'MANUAL_ATTENDANCE_ADJUSTMENT',
    'STAFF',
    p_staff_id,
    now(),
    json_build_object(
      'workDate', p_work_date,
      'punchType', v_type,
      'punchedAt', p_punched_at,
      'reason', v_reason
    )::text
  );

  return jsonb_build_object('punch', row_to_json(v_punch), 'daily', row_to_json(v_daily));
end;
$$;

revoke all on function public.hr_adjust_attendance_punch(text, date, text, timestamptz, text) from public, anon;
grant execute on function public.hr_adjust_attendance_punch(text, date, text, timestamptz, text) to authenticated;

create or replace function public.get_monthly_attendance_summary(p_period_id text)
returns table (
  staff_id text,
  employee_code text,
  full_name text,
  department text,
  present_days integer,
  late_count integer,
  extra_break_hours numeric(8, 2),
  early_leave_hours numeric(8, 2),
  extra_hours numeric(8, 2),
  total_working_hours numeric(10, 2),
  flagged_count integer,
  missing_punch_out_count integer
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_start date;
  v_end date;
begin
  if not public.is_management() then
    raise exception 'Only HR or Super Admin can view monthly attendance summaries.';
  end if;

  v_start := to_date(p_period_id || '-01', 'YYYY-MM-DD');
  v_end := (v_start + interval '1 month - 1 day')::date;

  return query
  select
    s.id,
    s.employee_code,
    s.full_name,
    s.department,
    count(d.work_date) filter (where d.first_in is not null)::integer as present_days,
    count(d.work_date) filter (where d.is_late)::integer as late_count,
    round(coalesce(sum(d.extra_break_minutes), 0) / 60.0, 2)::numeric(8, 2) as extra_break_hours,
    round(coalesce(sum(d.early_leave_minutes), 0) / 60.0, 2)::numeric(8, 2) as early_leave_hours,
    round(coalesce(sum(d.extra_minutes), 0) / 60.0, 2)::numeric(8, 2) as extra_hours,
    round(coalesce(sum(d.net_working_minutes), 0) / 60.0, 2)::numeric(10, 2) as total_working_hours,
    coalesce(sum(d.flagged_count), 0)::integer as flagged_count,
    count(d.work_date) filter (where d.missing_punch_out)::integer as missing_punch_out_count
  from public.staff s
  left join public.attendance_daily_records d
    on d.staff_id = s.id
   and d.work_date between v_start and v_end
  where s.status = 'Active'
  group by s.id, s.employee_code, s.full_name, s.department
  order by s.employee_code asc;
end;
$$;

revoke all on function public.get_monthly_attendance_summary(text) from public, anon;
grant execute on function public.get_monthly_attendance_summary(text) to authenticated;

create or replace function public.sync_attendance_to_draft_payroll(
  p_period_id text,
  p_include_extra_hours boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_period_status text;
  v_rules public.payroll_rule_versions;
  v_row record;
  v_pr public.payroll_records;
  v_updated integer := 0;
  v_extra_break_ded numeric(14, 2);
  v_early_leave_ded numeric(14, 2);
  v_late_charge_days numeric(8, 2);
  v_late_ded numeric(14, 2);
  v_extra_hours_val numeric(8, 2);
  v_extra_hours_pay numeric(14, 2);
  v_new_gross_add numeric(14, 2);
  v_new_gross_earn numeric(14, 2);
  v_new_tot_ded numeric(14, 2);
  v_new_net numeric(14, 2);
begin
  if not public.is_management() then
    raise exception 'Only HR or Super Admin can sync attendance to payroll.';
  end if;

  select status into v_period_status
  from public.payroll_periods
  where id = p_period_id;

  if v_period_status is null then
    raise exception 'Payroll period % does not exist yet. Open Payroll & Attendance for that month first.', p_period_id;
  end if;

  if v_period_status in ('Finalized', 'Closed') then
    raise exception 'Cannot sync attendance into a % payroll period.', v_period_status;
  end if;

  select * into v_rules
  from public.payroll_rule_versions
  where status = 'Active'
  order by updated_at desc
  limit 1;

  for v_row in select * from public.get_monthly_attendance_summary(p_period_id)
  loop
    select * into v_pr
    from public.payroll_records
    where period_id = p_period_id
      and staff_id = v_row.staff_id
    for update;

    if found then
      v_late_charge_days := floor(greatest(0, v_row.late_count - coalesce(v_rules.late_allowed_grace, 2))::numeric / greatest(1, coalesce(v_rules.lates_per_deduction_block, 2))) * coalesce(v_rules.late_penalty_days_per_pair, 0.5);
      v_late_ded := round(coalesce(v_pr.per_day_salary, 0) * v_late_charge_days, 2);
      v_extra_break_ded := round(v_row.extra_break_hours * coalesce(v_rules.extra_break_rate_per_hour, 50), 2);
      v_early_leave_ded := round(v_row.early_leave_hours * coalesce(v_rules.early_leave_rate_per_hour, 50), 2);

      v_extra_hours_val := case when p_include_extra_hours then v_row.extra_hours else coalesce(v_pr.extra_hours, 0) end;
      v_extra_hours_pay := round(v_extra_hours_val * coalesce(v_rules.extra_hours_rate_per_hour, 100), 2);

      -- Preserve manual claim fields (extra_hours_claim, outdoor_claim, outstation_night_stay_payment)
      v_new_gross_add := round(
        coalesce(v_pr.extra_payment, 0) +
        v_extra_hours_pay +
        coalesce(v_pr.extra_hours_claim, 0) +
        coalesce(v_pr.holiday_day_payment, 0) +
        coalesce(v_pr.outdoor_payment, 0) +
        coalesce(v_pr.outstation_night_stay_payment, 0) +
        coalesce(v_pr.outdoor_claim, 0) +
        coalesce(v_pr.holiday_hourly_payment, 0),
        2
      );
      v_new_gross_earn := round(coalesce(v_pr.monthly_salary, 0) + v_new_gross_add, 2);
      v_new_tot_ded := round(
        coalesce(v_pr.lwp_deduction, 0) +
        coalesce(v_pr.excess_cl_deduction, 0) +
        coalesce(v_pr.extra_el_deduction, 0) +
        v_late_ded +
        v_extra_break_ded +
        v_early_leave_ded,
        2
      );
      v_new_net := greatest(0, round(v_new_gross_earn - v_new_tot_ded, 2));

      update public.payroll_records
      set late_count = v_row.late_count,
          chargeable_late_days = v_late_charge_days,
          late_deduction = v_late_ded,
          extra_break_hours = v_row.extra_break_hours,
          extra_break_deduction = v_extra_break_ded,
          early_leave_hours = v_row.early_leave_hours,
          early_leave_deduction = v_early_leave_ded,
          extra_hours = v_extra_hours_val,
          extra_hours_payment = v_extra_hours_pay,
          gross_additions = v_new_gross_add,
          gross_earnings = v_new_gross_earn,
          total_deductions = v_new_tot_ded,
          net_salary = v_new_net,
          updated_at = now()
      where period_id = p_period_id
        and staff_id = v_row.staff_id;

      v_updated := v_updated + 1;
    end if;
  end loop;

  insert into public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, entity_type, entity_id, timestamp, details
  ) values (
    gen_random_uuid()::text,
    auth.uid()::text,
    coalesce(nullif(public.jwt_email(), ''), 'HR'),
    coalesce(public.my_role(), 'HR'),
    'SYNC_ATTENDANCE_TO_PAYROLL',
    'PAYROLL',
    p_period_id,
    now(),
    json_build_object('updatedRecords', v_updated, 'includeExtraHours', p_include_extra_hours)::text
  );

  return jsonb_build_object('periodId', p_period_id, 'updatedRecords', v_updated);
end;
$$;

revoke all on function public.sync_attendance_to_draft_payroll(text, boolean) from public, anon;
grant execute on function public.sync_attendance_to_draft_payroll(text, boolean) to authenticated;

notify pgrst, 'reload schema';
