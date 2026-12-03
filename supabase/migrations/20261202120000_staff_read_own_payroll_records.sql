-- Allow active staff members to read their own payroll records across all statuses
-- (Draft / Calculated / Generated / Published / Finalized) so HR saves and edits
-- appear on the Staff Dashboard and Salary History immediately.
drop policy if exists payroll_records_select on public.payroll_records;
create policy payroll_records_select on public.payroll_records
  for select to authenticated
  using (
    public.is_management()
    or staff_id = public.my_staff_id()
  );

notify pgrst, 'reload schema';
