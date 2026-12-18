-- Recalculate all regular staff_points for 2026-12 (including WITHOUT_LATE +0.25,
-- OVERTIME, HOLIDAY_WORK, OUTDOOR_DUTY, EXTRA_BREAK, EARLY_LEAVE, LATE_ARRIVAL,
-- and LEAVE_CL / LEAVE_EL / LEAVE_LWP) from current payroll_records.

do $$
declare
  v_rec record;
  v_point_config record;
  v_period_id text := '2026-12';
  v_actor_email text := 'ceo@topclues.in';
begin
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
    return;
  end if;

  -- Clear all non-manual points for 2026-12 before recalculating
  delete from public.staff_points
  where period_id = v_period_id
    and reference_id is not null;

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
    where pr.period_id = v_period_id
  loop
    if coalesce(v_rec.late_count, 0) = 0 and v_point_config.point_without_late > 0 then
      insert into public.staff_points (
        staff_id, period_id, point_type, category, points,
        reference_id, reason, created_by
      ) values (
        v_rec.staff_id, v_period_id, 'POSITIVE', 'WITHOUT_LATE',
        v_point_config.point_without_late,
        v_rec.staff_id || ':' || v_period_id || ':WITHOUT_LATE',
        'Without late arrival (0 lates)',
        v_actor_email
      )
      on conflict do nothing;
    end if;

    if v_rec.extra_hours > 0 then
      insert into public.staff_points (
        staff_id, period_id, point_type, category, points,
        reference_id, reason, created_by
      ) values (
        v_rec.staff_id, v_period_id, 'POSITIVE', 'OVERTIME',
        v_rec.extra_hours * v_point_config.point_per_overtime_hour,
        v_rec.staff_id || ':' || v_period_id || ':OVERTIME',
        'Overtime: ' || v_rec.extra_hours || ' hours',
        v_actor_email
      )
      on conflict do nothing;
    end if;

    if v_rec.holiday_working_days > 0 then
      insert into public.staff_points (
        staff_id, period_id, point_type, category, points,
        reference_id, reason, created_by
      ) values (
        v_rec.staff_id, v_period_id, 'POSITIVE', 'HOLIDAY_WORK',
        v_rec.holiday_working_days * v_point_config.point_per_holiday_day,
        v_rec.staff_id || ':' || v_period_id || ':HOLIDAY_WORK',
        'Holiday work: ' || v_rec.holiday_working_days || ' days',
        v_actor_email
      )
      on conflict do nothing;
    end if;

    if v_rec.outdoor_working_days > 0 then
      insert into public.staff_points (
        staff_id, period_id, point_type, category, points,
        reference_id, reason, created_by
      ) values (
        v_rec.staff_id, v_period_id, 'POSITIVE', 'OUTDOOR_DUTY',
        v_rec.outdoor_working_days * v_point_config.point_per_outdoor_day,
        v_rec.staff_id || ':' || v_period_id || ':OUTDOOR_DUTY',
        'Outdoor duty: ' || v_rec.outdoor_working_days || ' days',
        v_actor_email
      )
      on conflict do nothing;
    end if;

    if v_rec.extra_break_hours > 0 then
      insert into public.staff_points (
        staff_id, period_id, point_type, category, points,
        reference_id, reason, created_by
      ) values (
        v_rec.staff_id, v_period_id, 'NEGATIVE', 'EXTRA_BREAK',
        v_rec.extra_break_hours * v_point_config.point_deduction_per_extra_break,
        v_rec.staff_id || ':' || v_period_id || ':EXTRA_BREAK',
        'Extra break: ' || v_rec.extra_break_hours || ' hours',
        v_actor_email
      )
      on conflict do nothing;
    end if;

    if v_rec.early_leave_hours > 0 then
      insert into public.staff_points (
        staff_id, period_id, point_type, category, points,
        reference_id, reason, created_by
      ) values (
        v_rec.staff_id, v_period_id, 'NEGATIVE', 'EARLY_LEAVE',
        v_rec.early_leave_hours * v_point_config.point_deduction_per_early_leave,
        v_rec.staff_id || ':' || v_period_id || ':EARLY_LEAVE',
        'Early leave: ' || v_rec.early_leave_hours || ' hours',
        v_actor_email
      )
      on conflict do nothing;
    end if;

    if v_rec.chargeable_late_days > 0 then
      insert into public.staff_points (
        staff_id, period_id, point_type, category, points,
        reference_id, reason, created_by
      ) values (
        v_rec.staff_id, v_period_id, 'NEGATIVE', 'LATE_ARRIVAL',
        v_rec.chargeable_late_days * v_point_config.point_deduction_per_late,
        v_rec.staff_id || ':' || v_period_id || ':LATE_ARRIVAL',
        'Late arrivals: ' || v_rec.chargeable_late_days || ' chargeable days',
        v_actor_email
      )
      on conflict do nothing;
    end if;

    if v_rec.lwp_days > 0 then
      insert into public.staff_points (
        staff_id, period_id, point_type, category, points,
        reference_id, reason, created_by
      ) values (
        v_rec.staff_id, v_period_id, 'NEGATIVE', 'LEAVE_LWP',
        v_rec.lwp_days * v_point_config.point_deduction_per_leave_day,
        v_rec.staff_id || ':' || v_period_id || ':LEAVE_LWP',
        'LWP: ' || v_rec.lwp_days || ' days',
        v_actor_email
      )
      on conflict do nothing;
    end if;

    if v_rec.el_count > 0 then
      insert into public.staff_points (
        staff_id, period_id, point_type, category, points,
        reference_id, reason, created_by
      ) values (
        v_rec.staff_id, v_period_id, 'NEGATIVE', 'LEAVE_EL',
        v_rec.el_count * v_point_config.point_deduction_per_leave_day,
        v_rec.staff_id || ':' || v_period_id || ':LEAVE_EL',
        'Emergency leave: ' || v_rec.el_count || ' days',
        v_actor_email
      )
      on conflict do nothing;
    end if;

    if v_rec.cl_days > 0 then
      insert into public.staff_points (
        staff_id, period_id, point_type, category, points,
        reference_id, reason, created_by
      ) values (
        v_rec.staff_id, v_period_id, 'NEGATIVE', 'LEAVE_CL',
        v_rec.cl_days * v_point_config.point_deduction_per_leave_day,
        v_rec.staff_id || ':' || v_period_id || ':LEAVE_CL',
        'Casual leave: ' || v_rec.cl_days || ' days',
        v_actor_email
      )
      on conflict do nothing;
    end if;
  end loop;
end
$$;
