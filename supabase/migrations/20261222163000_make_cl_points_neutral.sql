-- Make Casual Leave (CL) points neutral (0 points: neither positive nor negative)
-- and remove existing LEAVE_CL entries so every staff member's My Points reflects this.

create or replace function public.sync_leave_request_points()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_enabled boolean := true;
  v_deduction_per_day numeric(6,2) := 1.00;
  v_category text;
  v_points numeric(6,2);
begin
  -- Remove any previous point entry for this leave request
  delete from public.staff_points where reference_id = new.id;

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


-- Remove all existing LEAVE_CL point entries so My Points updates immediately for all staff
delete from public.staff_points where category = 'LEAVE_CL';
