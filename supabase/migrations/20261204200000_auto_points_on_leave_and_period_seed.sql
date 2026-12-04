-- Auto-record negative points when leave is approved, ensure payroll_periods exists,
-- and backfill points for existing approved leaves.
-- Generated: 2026-12-04

-- 1. Helper to ensure a payroll_periods row exists for YYYY-MM
create or replace function public.ensure_payroll_period(p_period_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_year integer;
  v_month_num integer;
  v_first_day date;
  v_days integer;
  v_month_name text;
begin
  if exists (select 1 from public.payroll_periods where id = p_period_id) then
    return;
  end if;

  v_year := split_part(p_period_id, '-', 1)::integer;
  v_month_num := split_part(p_period_id, '-', 2)::integer;
  v_first_day := make_date(v_year, v_month_num, 1);
  v_days := extract(day from (v_first_day + interval '1 month - 1 day'))::integer;
  v_month_name := trim(to_char(v_first_day, 'Month'));

  insert into public.payroll_periods (
    id, month, year, days_in_month, status, rule_version_id, terms_version_id, created_by
  ) values (
    p_period_id, v_month_name, v_year, v_days, 'Draft', 'rules-v1.0', 'terms-v1.0', 'SYSTEM'
  )
  on conflict (id) do nothing;
end;
$$;

-- Ensure current month 2026-12 exists
select public.ensure_payroll_period('2026-12');

-- 2. Trigger function: sync staff_points when a leave_request becomes APPROVED (or leaves APPROVED)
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

  if new.status = 'APPROVED' then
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
        when 'CL' then 'LEAVE_CL'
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

drop trigger if exists trg_sync_leave_request_points on public.leave_requests;
create trigger trg_sync_leave_request_points
  after insert or update of status, days, leave_type on public.leave_requests
  for each row
  execute function public.sync_leave_request_points();

-- 3. Backfill points for already-approved leaves
do $$
declare
  v_rec record;
  v_deduction numeric(6,2) := 1.00;
  v_cat text;
begin
  select coalesce(point_deduction_per_leave_day, 1.00) into v_deduction
  from public.company_settings where id = 'main' limit 1;

  for v_rec in
    select * from public.leave_requests where status = 'APPROVED'
  loop
    perform public.ensure_payroll_period(v_rec.leave_month);
    if not exists (select 1 from public.staff_points where reference_id = v_rec.id) then
      v_cat := case v_rec.leave_type when 'CL' then 'LEAVE_CL' when 'EL' then 'LEAVE_EL' else 'LEAVE_LWP' end;
      insert into public.staff_points (
        staff_id, period_id, point_type, category, points, reference_id, reason, created_by
      ) values (
        v_rec.staff_id,
        v_rec.leave_month,
        'NEGATIVE',
        v_cat,
        round((v_rec.days * v_deduction)::numeric, 2),
        v_rec.id,
        'Approved ' || v_rec.leave_type || ' leave (' || v_rec.start_date || ' to ' || v_rec.end_date || ')',
        coalesce(v_rec.reviewed_by, 'SYSTEM')
      );
    end if;
  end loop;
end
$$;
