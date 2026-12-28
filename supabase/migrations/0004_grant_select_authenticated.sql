-- Grant read-only SELECT access to authenticated users.
-- Row Level Security (RLS) policies still strictly isolate every query to the caller's organization.

GRANT USAGE ON SCHEMA public TO authenticated;

GRANT SELECT ON TABLE
  public.organizations,
  public.users,
  public.employees,
  public.salary_history,
  public.allowances,
  public.bonuses,
  public.deductions,
  public.payroll,
  public.payroll_items,
  public.notifications,
  public.audit_logs
TO authenticated;
