-- Add configurable "Without Late (+0.25)" positive point rule to company_settings
-- and award WITHOUT_LATE points in calculate_staff_points_for_period when late_count = 0.

alter table public.company_settings
  add column if not exists point_without_late numeric(4,2) not null default 0.25;

alter table public.staff_points
  drop constraint if exists staff_points_category_check;

alter table public.staff_points
  add constraint staff_points_category_check
  check (category in (
    'OVERTIME',
    'HOLIDAY_WORK',
    'OUTDOOR_DUTY',
    'WITHOUT_LATE',
    'EXTRA_BREAK',
    'EARLY_LEAVE',
    'LATE_ARRIVAL',
    'LEAVE_CL',
    'LEAVE_EL',
    'LEAVE_LWP',
    'MANUAL_ADJUSTMENT'
  ));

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
begin
  -- Only HR or Super Admin can trigger
  if not public.is_management() then
    raise exception 'Only HR or Super Admin can calculate points.';
  end if;

  -- Load point configuration from company_settings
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

  -- If recalculating, delete existing points for this period (manual adjustments preserved via reference_id null check)
  if p_recalculate then
    delete from public.staff_points
    where period_id = p_period_id
      and reference_id is not null;
  end if;

  -- Iterate through payroll records for this period
  for v_rec in
    select
      pr.staff_id,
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
    where pr.period_id = p_period_id
  loop
    -- POSITIVE: Without late arrival (0 lates)
    if coalesce(v_rec.late_count, 0) = 0 and v_point_config.point_without_late > 0 then
      insert into public.staff_points (
        staff_id, period_id, point_type, category, points,
        reference_id, reason, created_by
      ) values (
        v_rec.staff_id, p_period_id, 'POSITIVE', 'WITHOUT_LATE',
        v_point_config.point_without_late,
        v_rec.staff_id || ':' || p_period_id || ':WITHOUT_LATE',
        'Without late arrival (0 lates)',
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

    -- NEGATIVE: CL days
    if v_rec.cl_days > 0 then
      insert into public.staff_points (
        staff_id, period_id, point_type, category, points,
        reference_id, reason, created_by
      ) values (
        v_rec.staff_id, p_period_id, 'NEGATIVE', 'LEAVE_CL',
        v_rec.cl_days * v_point_config.point_deduction_per_leave_day,
        v_rec.staff_id || ':' || p_period_id || ':LEAVE_CL',
        'Casual leave: ' || v_rec.cl_days || ' days',
        v_actor_email
      )
      on conflict do nothing;
      v_inserted_count := v_inserted_count + 1;
    end if;
  end loop;

  return v_inserted_count;
end;
$$;
