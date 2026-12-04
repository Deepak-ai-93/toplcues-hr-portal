-- Add manual shift start and end time columns to public.staff.
alter table public.staff
  add column if not exists shift_start_time text default '09:00',
  add column if not exists shift_end_time text default '17:00';
