-- ============================================================================
-- Outsourcing Staff (Work-Hours Basis) — Exclude from Point System
-- Marks Riddhi Ambasana (staff_emp_009), Bariya Hiren (staff_emp_022_hiren),
-- and Simaranjeet Kaur (staff_emp_024_simaranjeet) as outsourced staff.
-- ============================================================================

-- 1. Add outsourcing fields to public.staff
alter table public.staff
  add column if not exists is_outsourced boolean not null default false,
  add column if not exists hourly_rate numeric(10,2),
  add column if not exists outsourcing_notes text;

create index if not exists idx_staff_is_outsourced
  on public.staff (is_outsourced)
  where is_outsourced = true;

-- 2. Mark the requested 3 outsourced staff (work-hours basis)
update public.staff
set is_outsourced = true,
    outsourcing_notes = coalesce(
      outsourcing_notes,
      'Outsourced (work-hours basis) — point system not applicable'
    ),
    updated_at = now()
where id in ('staff_emp_009', 'staff_emp_022_hiren', 'staff_emp_024_simaranjeet');

-- 3. Remove any existing staff_points entries for outsourced staff
delete from public.staff_points
where staff_id in (
  select id from public.staff where is_outsourced = true
);

-- 4. Update leave-points trigger to skip outsourced staff
create or replace function public.sync_leave_request_points()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_enabled boolean := true;
  v_deduction_per_day numeric(6,2) := 1.00;
  v_is_outsourced boolean := false;
  v_category text;
  v_points numeric(6,2);
begin
  -- Always remove any previous point entry for this leave request
  delete from public.staff_points where reference_id = new.id;

  -- Outsourced (work-hours basis) staff are excluded from the point system
  select coalesce(is_outsourced, false) into v_is_outsourced
  from public.staff
  where id = new.staff_id;

  if v_is_outsourced then
    return new;
  end if;

  -- CL is neutral (0 points); only EL and LWP deduct points when APPROVED
  if new.status = 'APPROVED' and new.leave_type in ('EL', 'LWP') then
    select
      coalesce(point_system_enabled, true),
      coalesce(point_deduction_per_leave_day, 1.00)
    into v_enabled, v_deduction_per_day
    from public.company_settings
    where id = 'main'
    limit 1;

    if v_enabled and new.days > 0 then
      perform public.ensure_payroll_period(new.leave_month);
      v_category := case new.leave_type
        when 'EL' then 'LEAVE_EL'
        else 'LEAVE_LWP'
      end;
      v_points := round((new.days * v_deduction_per_day)::numeric, 2);

      if v_points > 0 then
        insert into public.staff_points (
          staff_id, period_id, point_type, category, points, reference_id, reason, created_by
        ) values (
          new.staff_id,
          new.leave_month,
          'NEGATIVE',
          v_category,
          v_points,
          new.id,
          'Approved ' || new.leave_type || ' leave (' || new.start_date || ' to ' || new.end_date || ')',
          coalesce(new.reviewed_by, 'SYSTEM')
        );
      end if;
    end if;
  end if;

  return new;
end;
$$;

-- 5. Update period points calculation to exclude outsourced staff
create or replace function public.calculate_staff_points_for_period(
  p_period_id text,
  p_recalculate boolean default false
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rec record;
  v_point_config record;
  v_inserted_count integer := 0;
  v_actor_email text := coalesce(nullif(public.jwt_email(), ''), 'SYSTEM');
  v_month_start date;
  v_month_end date;
  v_today_ist date;
  v_eff_start date;
  v_eff_end date;
  v_working_days integer;
  v_on_time_days numeric(6,2);
begin
  if not public.is_management() then
    raise exception 'Only HR or Super Admin can calculate points.';
  end if;

  select
    coalesce(point_system_enabled, true) as point_system_enabled,
    coalesce(point_per_overtime_hour, 1.00) as point_per_overtime_hour,
    coalesce(point_per_holiday_day, 2.00) as point_per_holiday_day,
    coalesce(point_per_outdoor_day, 1.50) as point_per_outdoor_day,
    coalesce(point_without_late, 0.25) as point_without_late,
    coalesce(point_deduction_per_leave_day, 1.00) as point_deduction_per_leave_day,
    coalesce(point_deduction_per_late, 0.50) as point_deduction_per_late,
    coalesce(point_deduction_per_early_leave, 0.50) as point_deduction_per_early_leave,
    coalesce(point_deduction_per_extra_break, 0.50) as point_deduction_per_extra_break
  into v_point_config
  from public.company_settings
  where id = 'main';

  if not v_point_config.point_system_enabled then
    return 0;
  end if;

  v_month_start := to_date(p_period_id || '-01', 'YYYY-MM-DD');
  v_month_end := (v_month_start + interval '1 month - 1 day')::date;
  v_today_ist := (now() at time zone 'Asia/Kolkata')::date;
  v_eff_end := least(v_month_end, v_today_ist);

  if p_recalculate then
    delete from public.staff_points
    where period_id = p_period_id
      and reference_id is not null;
  end if;

  for v_rec in
    select
      pr.staff_id,
      s.date_of_joining::date as date_of_joining,
      pr.extra_hours,
      pr.holiday_working_days,
      pr.outdoor_working_days,
      pr.extra_break_hours,
      pr.early_leave_hours,
      pr.late_count,
      pr.chargeable_late_days,
      pr.lwp_days,
      pr.el_count,
      pr.cl_days
    from public.payroll_records pr
    join public.staff s on s.id = pr.staff_id
    where pr.period_id = p_period_id
      and coalesce(s.is_outsourced, false) = false
  loop
    v_eff_start := greatest(v_month_start, coalesce(v_rec.date_of_joining, v_month_start));
    v_working_days := public.count_working_days(v_eff_start, v_eff_end);
    v_on_time_days := greatest(
      0,
      v_working_days
      - (coalesce(v_rec.cl_days, 0) + coalesce(v_rec.el_count, 0) + coalesce(v_rec.lwp_days, 0))
      - coalesce(v_rec.late_count, 0)
    );

    -- POSITIVE: Without late (+0.25 per on-time working day)
    if v_on_time_days > 0 and v_point_config.point_without_late > 0 then
      insert into public.staff_points (
        staff_id, period_id, point_type, category, points,
        reference_id, reason, created_by
      ) values (
        v_rec.staff_id, p_period_id, 'POSITIVE', 'WITHOUT_LATE',
        round(v_on_time_days * v_point_config.point_without_late, 2),
        v_rec.staff_id || ':' || p_period_id || ':WITHOUT_LATE',
        'Without late: ' || v_on_time_days || ' working days × ' || v_point_config.point_without_late,
        v_actor_email
      )
      on conflict do nothing;
      v_inserted_count := v_inserted_count + 1;
    end if;

    -- POSITIVE: Overtime hours
    if v_rec.extra_hours > 0 then
      insert into public.staff_points (
        staff_id, period_id, point_type, category, points,
        reference_id, reason, created_by
      ) values (
        v_rec.staff_id, p_period_id, 'POSITIVE', 'OVERTIME',
        v_rec.extra_hours * v_point_config.point_per_overtime_hour,
        v_rec.staff_id || ':' || p_period_id || ':OVERTIME',
        'Overtime: ' || v_rec.extra_hours || ' hours',
        v_actor_email
      )
      on conflict do nothing;
      v_inserted_count := v_inserted_count + 1;
    end if;

    -- POSITIVE: Holiday work days
    if v_rec.holiday_working_days > 0 then
      insert into public.staff_points (
        staff_id, period_id, point_type, category, points,
        reference_id, reason, created_by
      ) values (
        v_rec.staff_id, p_period_id, 'POSITIVE', 'HOLIDAY_WORK',
        v_rec.holiday_working_days * v_point_config.point_per_holiday_day,
        v_rec.staff_id || ':' || p_period_id || ':HOLIDAY_WORK',
        'Holiday work: ' || v_rec.holiday_working_days || ' days',
        v_actor_email
      )
      on conflict do nothing;
      v_inserted_count := v_inserted_count + 1;
    end if;

    -- POSITIVE: Outdoor duty days
    if v_rec.outdoor_working_days > 0 then
      insert into public.staff_points (
        staff_id, period_id, point_type, category, points,
        reference_id, reason, created_by
      ) values (
        v_rec.staff_id, p_period_id, 'POSITIVE', 'OUTDOOR_DUTY',
        v_rec.outdoor_working_days * v_point_config.point_per_outdoor_day,
        v_rec.staff_id || ':' || p_period_id || ':OUTDOOR_DUTY',
        'Outdoor duty: ' || v_rec.outdoor_working_days || ' days',
        v_actor_email
      )
      on conflict do nothing;
      v_inserted_count := v_inserted_count + 1;
    end if;

    -- NEGATIVE: Extra break hours
    if v_rec.extra_break_hours > 0 then
      insert into public.staff_points (
        staff_id, period_id, point_type, category, points,
        reference_id, reason, created_by
      ) values (
        v_rec.staff_id, p_period_id, 'NEGATIVE', 'EXTRA_BREAK',
        v_rec.extra_break_hours * v_point_config.point_deduction_per_extra_break,
        v_rec.staff_id || ':' || p_period_id || ':EXTRA_BREAK',
        'Extra break: ' || v_rec.extra_break_hours || ' hours',
        v_actor_email
      )
      on conflict do nothing;
      v_inserted_count := v_inserted_count + 1;
    end if;

    -- NEGATIVE: Early leave hours
    if v_rec.early_leave_hours > 0 then
      insert into public.staff_points (
        staff_id, period_id, point_type, category, points,
        reference_id, reason, created_by
      ) values (
        v_rec.staff_id, p_period_id, 'NEGATIVE', 'EARLY_LEAVE',
        v_rec.early_leave_hours * v_point_config.point_deduction_per_early_leave,
        v_rec.staff_id || ':' || p_period_id || ':EARLY_LEAVE',
        'Early leave: ' || v_rec.early_leave_hours || ' hours',
        v_actor_email
      )
      on conflict do nothing;
      v_inserted_count := v_inserted_count + 1;
    end if;

    -- NEGATIVE: Late arrivals (chargeable late days)
    if v_rec.chargeable_late_days > 0 then
      insert into public.staff_points (
        staff_id, period_id, point_type, category, points,
        reference_id, reason, created_by
      ) values (
        v_rec.staff_id, p_period_id, 'NEGATIVE', 'LATE_ARRIVAL',
        v_rec.chargeable_late_days * v_point_config.point_deduction_per_late,
        v_rec.staff_id || ':' || p_period_id || ':LATE_ARRIVAL',
        'Late arrivals: ' || v_rec.chargeable_late_days || ' chargeable days',
        v_actor_email
      )
      on conflict do nothing;
      v_inserted_count := v_inserted_count + 1;
    end if;

    -- NEGATIVE: LWP days
    if v_rec.lwp_days > 0 then
      insert into public.staff_points (
        staff_id, period_id, point_type, category, points,
        reference_id, reason, created_by
      ) values (
        v_rec.staff_id, p_period_id, 'NEGATIVE', 'LEAVE_LWP',
        v_rec.lwp_days * v_point_config.point_deduction_per_leave_day,
        v_rec.staff_id || ':' || p_period_id || ':LEAVE_LWP',
        'LWP: ' || v_rec.lwp_days || ' days',
        v_actor_email
      )
      on conflict do nothing;
      v_inserted_count := v_inserted_count + 1;
    end if;

    -- NEGATIVE: EL count (emergency leave)
    if v_rec.el_count > 0 then
      insert into public.staff_points (
        staff_id, period_id, point_type, category, points,
        reference_id, reason, created_by
      ) values (
        v_rec.staff_id, p_period_id, 'NEGATIVE', 'LEAVE_EL',
        v_rec.el_count * v_point_config.point_deduction_per_leave_day,
        v_rec.staff_id || ':' || p_period_id || ':LEAVE_EL',
        'Emergency leave: ' || v_rec.el_count || ' days',
        v_actor_email
      )
      on conflict do nothing;
      v_inserted_count := v_inserted_count + 1;
    end if;
  end loop;

  return v_inserted_count;
end;
$$;

-- 6. Guard manual point adjustments for outsourced staff
create or replace function public.add_manual_point_adjustment(
  p_staff_id text,
  p_period_id text,
  p_point_type text,
  p_category text,
  p_points numeric,
  p_reason text
)
returns public.staff_points
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.staff_points;
  v_is_outsourced boolean := false;
  v_actor_email text := coalesce(nullif(public.jwt_email(), ''), 'SYSTEM');
begin
  if not public.is_management() then
    raise exception 'Only HR or Super Admin can add manual point adjustments.';
  end if;

  if p_staff_id is null or p_period_id is null then
    raise exception 'Staff ID and Period ID are required.';
  end if;
  if p_point_type not in ('POSITIVE', 'NEGATIVE') then
    raise exception 'Point type must be POSITIVE or NEGATIVE.';
  end if;
  if p_category not in (
    'OVERTIME', 'HOLIDAY_WORK', 'OUTDOOR_DUTY',
    'WITHOUT_LATE',
    'EXTRA_BREAK', 'EARLY_LEAVE', 'LATE_ARRIVAL',
    'LEAVE_CL', 'LEAVE_EL', 'LEAVE_LWP',
    'MANUAL_ADJUSTMENT'
  ) then
    raise exception 'Invalid category.';
  end if;
  if p_points is null or p_points = 0 then
    raise exception 'Points must be non-zero.';
  end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then
    raise exception 'Reason is required for manual adjustment.';
  end if;

  select coalesce(is_outsourced, false) into v_is_outsourced
  from public.staff where id = p_staff_id;
  if not found then
    raise exception 'Staff member not found.';
  end if;
  if v_is_outsourced then
    raise exception 'Point system does not apply to outsourced (work-hours basis) staff.';
  end if;

  if not exists (select 1 from public.payroll_periods where id = p_period_id) then
    raise exception 'Payroll period not found.';
  end if;

  insert into public.staff_points (
    staff_id, period_id, point_type, category, points,
    reference_id, reason, created_by
  ) values (
    p_staff_id, p_period_id, p_point_type, p_category, p_points,
    'MANUAL:' || gen_random_uuid()::text,
    btrim(p_reason),
    v_actor_email
  )
  returning * into v_row;

  insert into public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, entity_type, entity_id, timestamp, details
  ) values (
    gen_random_uuid()::text,
    coalesce(auth.uid()::text, v_actor_email),
    v_actor_email,
    coalesce(public.my_role(), 'HR'),
    'MANUAL_POINT_ADJUSTMENT',
    'POINTS',
    v_row.id,
    now(),
    json_build_object(
      'staffId', p_staff_id,
      'periodId', p_period_id,
      'pointType', p_point_type,
      'category', p_category,
      'points', p_points,
      'reason', p_reason
    )::text
  );

  return v_row;
end;
$$;

revoke all on function public.add_manual_point_adjustment(text, text, text, text, numeric, text) from public, anon;
grant execute on function public.add_manual_point_adjustment(text, text, text, text, numeric, text) to authenticated;

-- 7. RPC: Manage outsourcing flag, hourly rate, and notes (clears points when enabled)
create or replace function public.set_staff_outsourcing(
  p_staff_id text,
  p_is_outsourced boolean,
  p_hourly_rate numeric default null,
  p_notes text default null
)
returns public.staff
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.staff;
  v_actor_email text := coalesce(nullif(public.jwt_email(), ''), 'SYSTEM');
  v_removed_points integer := 0;
begin
  if not public.is_management() then
    raise exception 'Only HR or Super Admin can update outsourcing settings.';
  end if;

  if p_hourly_rate is not null and p_hourly_rate < 0 then
    raise exception 'Hourly rate cannot be negative.';
  end if;

  update public.staff
  set is_outsourced = coalesce(p_is_outsourced, false),
      hourly_rate = case when coalesce(p_is_outsourced, false) then p_hourly_rate else null end,
      outsourcing_notes = case when coalesce(p_is_outsourced, false) then nullif(btrim(coalesce(p_notes, '')), '') else null end,
      updated_at = now()
  where id = p_staff_id
  returning * into v_row;

  if not found then
    raise exception 'Staff member not found.';
  end if;

  if coalesce(p_is_outsourced, false) then
    delete from public.staff_points where staff_id = p_staff_id;
    get diagnostics v_removed_points = row_count;
  end if;

  insert into public.audit_logs (
    actor_uid, actor_email, actor_role, action, entity_type, entity_id, details
  ) values (
    coalesce(auth.uid()::text, 'SYSTEM'),
    v_actor_email,
    coalesce(public.my_role(), 'HR'),
    case when coalesce(p_is_outsourced, false) then 'MARK_STAFF_OUTSOURCED' else 'UNMARK_STAFF_OUTSOURCED' end,
    'STAFF',
    p_staff_id,
    jsonb_build_object(
      'isOutsourced', coalesce(p_is_outsourced, false),
      'hourlyRate', p_hourly_rate,
      'notes', nullif(btrim(coalesce(p_notes, '')), ''),
      'removedPointsCount', v_removed_points
    )::text
  );

  return v_row;
end;
$$;

revoke all on function public.set_staff_outsourcing(text, boolean, numeric, text) from public, anon;
grant execute on function public.set_staff_outsourcing(text, boolean, numeric, text) to authenticated;

notify pgrst, 'reload schema';
