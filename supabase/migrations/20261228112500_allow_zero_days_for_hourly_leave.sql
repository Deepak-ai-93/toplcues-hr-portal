-- Allow days = 0 for HOURLY leave requests while keeping days > 0 for full-day and half-day leaves.
-- Fixes: new row for relation "leave_requests" violates check constraint "leave_requests_days_check"

alter table public.leave_requests
  drop constraint if exists leave_requests_days_check;

alter table public.leave_requests
  add constraint leave_requests_days_check
  check (
    (leave_duration = 'HOURLY' and days = 0)
    or (coalesce(leave_duration, 'FULL_DAY') <> 'HOURLY' and days > 0)
  );
