-- PayLedger Initial Schema Migration
-- Tables, constraints, composite foreign keys (cross-org safe), indexes, and RLS policies.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Helper: updated_at trigger
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- 1. Organizations
CREATE TABLE public.organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 120),
  currency TEXT NOT NULL DEFAULT 'PKR' CHECK (currency ~ '^[A-Z]{3}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_organizations_updated_at
  BEFORE UPDATE ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2. Users (profile linked to auth.users)
CREATE TABLE public.users (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL CHECK (char_length(trim(full_name)) BETWEEN 2 AND 120),
  role TEXT NOT NULL CHECK (role IN ('owner', 'manager')),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, organization_id)
);

CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX idx_users_org ON public.users(organization_id);

-- 3. Employees
CREATE TABLE public.employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  employee_code TEXT NOT NULL CHECK (char_length(trim(employee_code)) BETWEEN 1 AND 32),
  full_name TEXT NOT NULL CHECK (char_length(trim(full_name)) BETWEEN 2 AND 120),
  email TEXT NOT NULL CHECK (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone TEXT NOT NULL DEFAULT '',
  department TEXT NOT NULL CHECK (char_length(trim(department)) BETWEEN 1 AND 80),
  designation TEXT NOT NULL CHECK (char_length(trim(designation)) BETWEEN 1 AND 80),
  joining_date DATE NOT NULL,
  basic_salary NUMERIC(12,2) NOT NULL CHECK (basic_salary >= 0),
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'On Leave', 'Inactive')),
  archived_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, employee_code),
  UNIQUE (id, organization_id)
);

CREATE TRIGGER trg_employees_updated_at
  BEFORE UPDATE ON public.employees
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX idx_employees_org_status ON public.employees(organization_id, status) WHERE archived_at IS NULL;
CREATE INDEX idx_employees_org_dept ON public.employees(organization_id, department) WHERE archived_at IS NULL;

-- 4. Salary History (append-only)
CREATE TABLE public.salary_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  employee_id UUID NOT NULL,
  previous_salary NUMERIC(12,2) NOT NULL CHECK (previous_salary >= 0),
  new_salary NUMERIC(12,2) NOT NULL CHECK (new_salary >= 0),
  effective_month DATE NOT NULL CHECK (EXTRACT(DAY FROM effective_month) = 1),
  reason TEXT NOT NULL CHECK (char_length(trim(reason)) BETWEEN 2 AND 300),
  changed_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (employee_id, organization_id) REFERENCES public.employees(id, organization_id) ON DELETE RESTRICT,
  FOREIGN KEY (changed_by, organization_id) REFERENCES public.users(id, organization_id) ON DELETE RESTRICT
);

CREATE INDEX idx_salary_history_org_emp ON public.salary_history(organization_id, employee_id, effective_month DESC);

-- 5. Allowances (recurring monthly)
CREATE TABLE public.allowances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  employee_id UUID NOT NULL,
  label TEXT NOT NULL CHECK (char_length(trim(label)) BETWEEN 1 AND 80),
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  start_month DATE NOT NULL CHECK (EXTRACT(DAY FROM start_month) = 1),
  end_month DATE NULL CHECK (end_month IS NULL OR (EXTRACT(DAY FROM end_month) = 1 AND end_month >= start_month)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (employee_id, organization_id) REFERENCES public.employees(id, organization_id) ON DELETE RESTRICT
);

CREATE INDEX idx_allowances_org_emp ON public.allowances(organization_id, employee_id);

-- 6. Bonuses (single payroll month)
CREATE TABLE public.bonuses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  employee_id UUID NOT NULL,
  label TEXT NOT NULL CHECK (char_length(trim(label)) BETWEEN 1 AND 80),
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  payroll_month DATE NOT NULL CHECK (EXTRACT(DAY FROM payroll_month) = 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (employee_id, organization_id) REFERENCES public.employees(id, organization_id) ON DELETE RESTRICT
);

CREATE INDEX idx_bonuses_org_emp_month ON public.bonuses(organization_id, employee_id, payroll_month);

-- 7. Deductions (one-off or recurring)
CREATE TABLE public.deductions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  employee_id UUID NOT NULL,
  label TEXT NOT NULL CHECK (char_length(trim(label)) BETWEEN 1 AND 80),
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  is_recurring BOOLEAN NOT NULL DEFAULT false,
  start_month DATE NOT NULL CHECK (EXTRACT(DAY FROM start_month) = 1),
  end_month DATE NULL CHECK (end_month IS NULL OR (EXTRACT(DAY FROM end_month) = 1 AND end_month >= start_month)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (employee_id, organization_id) REFERENCES public.employees(id, organization_id) ON DELETE RESTRICT
);

CREATE INDEX idx_deductions_org_emp ON public.deductions(organization_id, employee_id);

-- 8. Payroll (immutable snapshot per employee/month)
CREATE TABLE public.payroll (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  employee_id UUID NOT NULL,
  payroll_month DATE NOT NULL CHECK (EXTRACT(DAY FROM payroll_month) = 1),
  basic_salary NUMERIC(12,2) NOT NULL CHECK (basic_salary >= 0),
  total_allowances NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (total_allowances >= 0),
  total_bonuses NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (total_bonuses >= 0),
  total_deductions NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (total_deductions >= 0),
  gross_salary NUMERIC(12,2) NOT NULL CHECK (gross_salary >= 0),
  net_salary NUMERIC(12,2) NOT NULL CHECK (net_salary >= 0),
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Paid', 'Cancelled')),
  payment_date DATE NULL,
  payment_method TEXT NULL CHECK (payment_method IS NULL OR payment_method IN ('bank_transfer', 'cash', 'cheque', 'other')),
  generated_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, organization_id),
  FOREIGN KEY (employee_id, organization_id) REFERENCES public.employees(id, organization_id) ON DELETE RESTRICT,
  FOREIGN KEY (generated_by, organization_id) REFERENCES public.users(id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT chk_payroll_paid_fields CHECK (
    (status = 'Paid' AND payment_date IS NOT NULL AND payment_method IS NOT NULL)
    OR (status <> 'Paid')
  )
);

-- Only one non-cancelled payroll record per employee per month
CREATE UNIQUE INDEX uq_payroll_active_emp_month
  ON public.payroll(organization_id, employee_id, payroll_month)
  WHERE status <> 'Cancelled';

CREATE INDEX idx_payroll_org_month ON public.payroll(organization_id, payroll_month DESC);

-- 9. Payroll Items (line-item snapshots)
CREATE TABLE public.payroll_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  payroll_id UUID NOT NULL,
  item_type TEXT NOT NULL CHECK (item_type IN ('basic', 'allowance', 'bonus', 'deduction')),
  label TEXT NOT NULL,
  amount NUMERIC(12,2) NOT NULL CHECK (amount >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (payroll_id, organization_id) REFERENCES public.payroll(id, organization_id) ON DELETE RESTRICT
);

CREATE INDEX idx_payroll_items_payroll ON public.payroll_items(payroll_id);

-- 10. Notifications
CREATE TABLE public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_notifications_org_created ON public.notifications(organization_id, created_at DESC);

-- 11. Audit Logs (append-only)
CREATE TABLE public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  actor_id UUID NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_logs_org_created ON public.audit_logs(organization_id, created_at DESC);

-- Helper function to fetch caller's organization_id safely
CREATE OR REPLACE FUNCTION public.current_user_org_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT organization_id FROM public.users WHERE id = auth.uid() AND is_active = true LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.current_user_org_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_org_id() TO authenticated;

-- Enable RLS on every table (read-only for authenticated users in their own org)
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'organizations', 'users', 'employees', 'salary_history',
    'allowances', 'bonuses', 'deductions', 'payroll',
    'payroll_items', 'notifications', 'audit_logs'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', t);
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE ON public.%I FROM anon, authenticated;', t);
  END LOOP;
END;
$$;

-- Read-only SELECT policies scoped to caller's organization
CREATE POLICY org_select ON public.organizations FOR SELECT TO authenticated
  USING (id = public.current_user_org_id());

CREATE POLICY users_select ON public.users FOR SELECT TO authenticated
  USING (organization_id = public.current_user_org_id());

CREATE POLICY employees_select ON public.employees FOR SELECT TO authenticated
  USING (organization_id = public.current_user_org_id());

CREATE POLICY salary_history_select ON public.salary_history FOR SELECT TO authenticated
  USING (organization_id = public.current_user_org_id());

CREATE POLICY allowances_select ON public.allowances FOR SELECT TO authenticated
  USING (organization_id = public.current_user_org_id());

CREATE POLICY bonuses_select ON public.bonuses FOR SELECT TO authenticated
  USING (organization_id = public.current_user_org_id());

CREATE POLICY deductions_select ON public.deductions FOR SELECT TO authenticated
  USING (organization_id = public.current_user_org_id());

CREATE POLICY payroll_select ON public.payroll FOR SELECT TO authenticated
  USING (organization_id = public.current_user_org_id());

CREATE POLICY payroll_items_select ON public.payroll_items FOR SELECT TO authenticated
  USING (organization_id = public.current_user_org_id());

CREATE POLICY notifications_select ON public.notifications FOR SELECT TO authenticated
  USING (organization_id = public.current_user_org_id());

CREATE POLICY audit_logs_select ON public.audit_logs FOR SELECT TO authenticated
  USING (organization_id = public.current_user_org_id());
