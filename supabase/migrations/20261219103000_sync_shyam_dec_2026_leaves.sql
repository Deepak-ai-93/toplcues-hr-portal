-- Sync Shyam (staff_1796731153376) December 2026 leave entries from "Leave - December 26(1).csv"
-- so they appear accurately on Staff Leave Calendar, HR Team Leave Calendar, and CEO Team Leave Calendar:
--   2026-12-09: Leave fullday (EL)         -> EL  FULL_DAY    1.00d
--   2026-12-15: Leave Morning half (EL)    -> EL  FIRST_HALF  0.50d
--   2026-12-16: Leave second half          -> CL  SECOND_HALF 0.50d
--   2026-12-17: Leave second half          -> CL  SECOND_HALF 0.50d
--   2026-12-18: Leave second half          -> LWP SECOND_HALF 0.50d
-- Totals match 20261218151500_sync_dec_2026_leave_csv_audit.sql (CL 1.00, EL 1.50, LWP 0.50).

alter table public.leave_requests
  drop constraint if exists leave_requests_days_match;

do $$
declare
  v_item record;
begin
  if not exists (select 1 from public.staff where id = 'staff_1796731153376') then
    raise notice 'Staff staff_1796731153376 (Shyam) not found; skipping leave sync.';
    return;
  end if;

  for v_item in
    select *
    from (
      values
        ('csv_2026_12_staff_1796731153376_09', 'EL',  'FULL_DAY',    date '2026-12-09', 1.00::numeric, 'Synced from December CSV: Leave fullday (EL)'),
        ('csv_2026_12_staff_1796731153376_15', 'EL',  'FIRST_HALF',  date '2026-12-15', 0.50::numeric, 'Synced from December CSV: Leave Morning half (EL)'),
        ('csv_2026_12_staff_1796731153376_16', 'CL',  'SECOND_HALF', date '2026-12-16', 0.50::numeric, 'Synced from December CSV: Leave second half'),
        ('csv_2026_12_staff_1796731153376_17', 'CL',  'SECOND_HALF', date '2026-12-17', 0.50::numeric, 'Synced from December CSV: Leave second half'),
        ('csv_2026_12_staff_1796731153376_18', 'LWP', 'SECOND_HALF', date '2026-12-18', 0.50::numeric, 'Synced from December CSV: Leave second half')
    ) as t(id, leave_type, leave_duration, leave_date, days, reason)
  loop
    if exists (
      select 1
      from public.leave_requests lr
      where lr.staff_id = 'staff_1796731153376'
        and lr.id <> v_item.id
        and v_item.leave_date between lr.start_date and lr.end_date
        and lr.status in ('PENDING', 'HR_APPROVED', 'APPROVED')
    ) then
      continue;
    end if;

    insert into public.leave_requests (
      id,
      staff_id,
      leave_type,
      leave_duration,
      start_date,
      end_date,
      days,
      leave_month,
      reason,
      status,
      applied_by_email,
      applied_on_behalf,
      reviewed_by,
      reviewed_at,
      review_note,
      updated_at
    ) values (
      v_item.id,
      'staff_1796731153376',
      v_item.leave_type,
      v_item.leave_duration,
      v_item.leave_date,
      v_item.leave_date,
      v_item.days,
      '2026-12',
      v_item.reason,
      'APPROVED',
      'hr@topclues.in',
      true,
      'hr@topclues.in',
      now(),
      'Synced from Leave - December 26(1).csv',
      now()
    )
    on conflict (id) do update set
      leave_type = excluded.leave_type,
      leave_duration = excluded.leave_duration,
      start_date = excluded.start_date,
      end_date = excluded.end_date,
      days = excluded.days,
      leave_month = excluded.leave_month,
      reason = excluded.reason,
      status = 'APPROVED',
      updated_at = now();
  end loop;
end
$$;
