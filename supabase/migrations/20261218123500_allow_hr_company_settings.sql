-- Allow HR and Super Admin (public.is_management()) to manage company_settings,
-- payroll_rule_versions, and payroll_rate_history.

drop policy if exists company_settings_write on public.company_settings;
create policy company_settings_write on public.company_settings
  for all to authenticated
  using (public.is_management()) with check (public.is_management());

drop policy if exists rule_versions_write on public.payroll_rule_versions;
create policy rule_versions_write on public.payroll_rule_versions
  for all to authenticated
  using (public.is_management()) with check (public.is_management());

drop policy if exists payroll_rate_history_insert on public.payroll_rate_history;
create policy payroll_rate_history_insert on public.payroll_rate_history
  for insert to authenticated with check (public.is_management());
