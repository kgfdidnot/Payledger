-- PayLedger SECURITY DEFINER RPC Functions
-- All writes go through these transactional functions with fixed search_path,
-- strict auth.uid(), role, and organization checks, and audit logging.

-- 1. Create Employee
CREATE OR REPLACE FUNCTION public.create_employee(
  p_employee_code TEXT,
  p_full_name TEXT,
  p_email TEXT,
  p_phone TEXT,
  p_department TEXT,
  p_designation TEXT,
  p_joining_date DATE,
  p_basic_salary NUMERIC(12,2),
  p_status TEXT DEFAULT 'Active'
)
RETURNS public.employees
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user public.users;
  v_emp public.employees;
BEGIN
  SELECT * INTO v_user FROM public.users WHERE id = auth.uid() AND is_active = true;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF v_user.role NOT IN ('owner', 'manager') THEN RAISE EXCEPTION 'Forbidden'; END IF;

  INSERT INTO public.employees (
    organization_id, employee_code, full_name, email, phone,
    department, designation, joining_date, basic_salary, status
  ) VALUES (
    v_user.organization_id, trim(p_employee_code), trim(p_full_name), lower(trim(p_email)),
    coalesce(trim(p_phone), ''), trim(p_department), trim(p_designation),
    p_joining_date, p_basic_salary, p_status
  ) RETURNING * INTO v_emp;

  INSERT INTO public.salary_history (
    organization_id, employee_id, previous_salary, new_salary,
    effective_month, reason, changed_by
  ) VALUES (
    v_user.organization_id, v_emp.id, 0, p_basic_salary,
    date_trunc('month', p_joining_date)::date, 'Initial salary', v_user.id
  );

  INSERT INTO public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, metadata)
  VALUES (v_user.organization_id, v_user.id, 'employee.created', 'employee', v_emp.id,
    jsonb_build_object('employee_code', v_emp.employee_code));

  RETURN v_emp;
END;
$$;

REVOKE ALL ON FUNCTION public.create_employee(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, DATE, NUMERIC, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_employee(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, DATE, NUMERIC, TEXT) TO authenticated;

-- 2. Archive Employee (never hard delete)
CREATE OR REPLACE FUNCTION public.archive_employee(p_employee_id UUID)
RETURNS public.employees
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user public.users;
  v_emp public.employees;
BEGIN
  SELECT * INTO v_user FROM public.users WHERE id = auth.uid() AND is_active = true;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unauthorized'; END IF;

  UPDATE public.employees
  SET archived_at = now(), status = 'Inactive'
  WHERE id = p_employee_id AND organization_id = v_user.organization_id AND archived_at IS NULL
  RETURNING * INTO v_emp;

  IF NOT FOUND THEN RAISE EXCEPTION 'Employee not found or already archived'; END IF;

  INSERT INTO public.audit_logs (organization_id, actor_id, action, entity_type, entity_id)
  VALUES (v_user.organization_id, v_user.id, 'employee.archived', 'employee', v_emp.id);

  RETURN v_emp;
END;
$$;

REVOKE ALL ON FUNCTION public.archive_employee(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.archive_employee(UUID) TO authenticated;

-- 3. Change Basic Salary (append-only history + audit log)
CREATE OR REPLACE FUNCTION public.change_employee_salary(
  p_employee_id UUID,
  p_new_salary NUMERIC(12,2),
  p_effective_month DATE,
  p_reason TEXT
)
RETURNS public.salary_history
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user public.users;
  v_emp public.employees;
  v_hist public.salary_history;
  v_month DATE := date_trunc('month', p_effective_month)::date;
BEGIN
  SELECT * INTO v_user FROM public.users WHERE id = auth.uid() AND is_active = true;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF p_new_salary < 0 THEN RAISE EXCEPTION 'Salary cannot be negative'; END IF;

  SELECT * INTO v_emp FROM public.employees
  WHERE id = p_employee_id AND organization_id = v_user.organization_id AND archived_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Employee not found'; END IF;

  INSERT INTO public.salary_history (
    organization_id, employee_id, previous_salary, new_salary, effective_month, reason, changed_by
  ) VALUES (
    v_user.organization_id, v_emp.id, v_emp.basic_salary, p_new_salary, v_month, trim(p_reason), v_user.id
  ) RETURNING * INTO v_hist;

  UPDATE public.employees SET basic_salary = p_new_salary WHERE id = v_emp.id;

  INSERT INTO public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, metadata)
  VALUES (v_user.organization_id, v_user.id, 'salary.changed', 'employee', v_emp.id,
    jsonb_build_object('effective_month', v_month));

  RETURN v_hist;
END;
$$;

REVOKE ALL ON FUNCTION public.change_employee_salary(UUID, NUMERIC, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.change_employee_salary(UUID, NUMERIC, DATE, TEXT) TO authenticated;

-- 4. Generate Payroll Snapshot (atomic transaction)
CREATE OR REPLACE FUNCTION public.generate_payroll(
  p_employee_id UUID,
  p_payroll_month DATE
)
RETURNS public.payroll
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user public.users;
  v_emp public.employees;
  v_month DATE := date_trunc('month', p_payroll_month)::date;
  v_basic NUMERIC(12,2);
  v_allowances NUMERIC(12,2) := 0;
  v_bonuses NUMERIC(12,2) := 0;
  v_deductions NUMERIC(12,2) := 0;
  v_gross NUMERIC(12,2);
  v_net NUMERIC(12,2);
  v_payroll public.payroll;
BEGIN
  SELECT * INTO v_user FROM public.users WHERE id = auth.uid() AND is_active = true;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unauthorized'; END IF;

  SELECT * INTO v_emp FROM public.employees
  WHERE id = p_employee_id AND organization_id = v_user.organization_id AND archived_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Employee not found'; END IF;
  IF v_emp.status <> 'Active' THEN RAISE EXCEPTION 'Only active employees can receive payroll'; END IF;

  -- Resolve basic salary effective in p_payroll_month
  SELECT sh.new_salary INTO v_basic
  FROM public.salary_history sh
  WHERE sh.organization_id = v_user.organization_id
    AND sh.employee_id = v_emp.id
    AND sh.effective_month <= v_month
  ORDER BY sh.effective_month DESC, sh.created_at DESC
  LIMIT 1;
  IF v_basic IS NULL THEN v_basic := v_emp.basic_salary; END IF;

  SELECT coalesce(sum(amount), 0) INTO v_allowances
  FROM public.allowances
  WHERE organization_id = v_user.organization_id
    AND employee_id = v_emp.id
    AND start_month <= v_month
    AND (end_month IS NULL OR end_month >= v_month);

  SELECT coalesce(sum(amount), 0) INTO v_bonuses
  FROM public.bonuses
  WHERE organization_id = v_user.organization_id
    AND employee_id = v_emp.id
    AND payroll_month = v_month;

  SELECT coalesce(sum(amount), 0) INTO v_deductions
  FROM public.deductions
  WHERE organization_id = v_user.organization_id
    AND employee_id = v_emp.id
    AND (
      (is_recurring = true AND start_month <= v_month AND (end_month IS NULL OR end_month >= v_month))
      OR (is_recurring = false AND start_month = v_month)
    );

  v_gross := v_basic + v_allowances + v_bonuses;
  v_net := v_gross - v_deductions;

  IF v_net < 0 THEN
    RAISE EXCEPTION 'Net salary cannot be negative';
  END IF;

  INSERT INTO public.payroll (
    organization_id, employee_id, payroll_month,
    basic_salary, total_allowances, total_bonuses, total_deductions,
    gross_salary, net_salary, status, generated_by
  ) VALUES (
    v_user.organization_id, v_emp.id, v_month,
    v_basic, v_allowances, v_bonuses, v_deductions,
    v_gross, v_net, 'Pending', v_user.id
  ) RETURNING * INTO v_payroll;

  INSERT INTO public.payroll_items (organization_id, payroll_id, item_type, label, amount)
  VALUES (v_user.organization_id, v_payroll.id, 'basic', 'Basic Salary', v_basic);

  INSERT INTO public.payroll_items (organization_id, payroll_id, item_type, label, amount)
  SELECT v_user.organization_id, v_payroll.id, 'allowance', label, amount
  FROM public.allowances
  WHERE organization_id = v_user.organization_id AND employee_id = v_emp.id
    AND start_month <= v_month AND (end_month IS NULL OR end_month >= v_month);

  INSERT INTO public.payroll_items (organization_id, payroll_id, item_type, label, amount)
  SELECT v_user.organization_id, v_payroll.id, 'bonus', label, amount
  FROM public.bonuses
  WHERE organization_id = v_user.organization_id AND employee_id = v_emp.id AND payroll_month = v_month;

  INSERT INTO public.payroll_items (organization_id, payroll_id, item_type, label, amount)
  SELECT v_user.organization_id, v_payroll.id, 'deduction', label, amount
  FROM public.deductions
  WHERE organization_id = v_user.organization_id AND employee_id = v_emp.id
    AND (
      (is_recurring = true AND start_month <= v_month AND (end_month IS NULL OR end_month >= v_month))
      OR (is_recurring = false AND start_month = v_month)
    );

  INSERT INTO public.notifications (organization_id, title, message)
  VALUES (v_user.organization_id, 'Payroll Generated',
    format('Payroll generated for %s (%s)', v_emp.employee_code, to_char(v_month, 'Mon YYYY')));

  INSERT INTO public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, metadata)
  VALUES (v_user.organization_id, v_user.id, 'payroll.generated', 'payroll', v_payroll.id,
    jsonb_build_object('payroll_month', v_month));

  RETURN v_payroll;
END;
$$;

REVOKE ALL ON FUNCTION public.generate_payroll(UUID, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_payroll(UUID, DATE) TO authenticated;

-- 5. Update Payroll Status (Pending -> Paid | Cancelled)
CREATE OR REPLACE FUNCTION public.update_payroll_status(
  p_payroll_id UUID,
  p_status TEXT,
  p_payment_date DATE DEFAULT NULL,
  p_payment_method TEXT DEFAULT NULL
)
RETURNS public.payroll
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user public.users;
  v_payroll public.payroll;
BEGIN
  SELECT * INTO v_user FROM public.users WHERE id = auth.uid() AND is_active = true;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unauthorized'; END IF;

  IF p_status NOT IN ('Paid', 'Cancelled') THEN
    RAISE EXCEPTION 'Invalid status transition';
  END IF;

  SELECT * INTO v_payroll FROM public.payroll
  WHERE id = p_payroll_id AND organization_id = v_user.organization_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payroll record not found'; END IF;

  IF v_payroll.status <> 'Pending' THEN
    RAISE EXCEPTION 'Only Pending payroll records can be updated';
  END IF;

  IF p_status = 'Paid' AND (p_payment_date IS NULL OR p_payment_method IS NULL) THEN
    RAISE EXCEPTION 'Payment date and method are required when marking Paid';
  END IF;

  UPDATE public.payroll
  SET status = p_status,
      payment_date = CASE WHEN p_status = 'Paid' THEN p_payment_date ELSE NULL END,
      payment_method = CASE WHEN p_status = 'Paid' THEN p_payment_method ELSE NULL END
  WHERE id = v_payroll.id
  RETURNING * INTO v_payroll;

  INSERT INTO public.notifications (organization_id, title, message)
  VALUES (v_user.organization_id, 'Payroll ' || p_status,
    format('Payroll for %s marked as %s', to_char(v_payroll.payroll_month, 'Mon YYYY'), p_status));

  INSERT INTO public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, metadata)
  VALUES (v_user.organization_id, v_user.id, 'payroll.status_changed', 'payroll', v_payroll.id,
    jsonb_build_object('status', p_status));

  RETURN v_payroll;
END;
$$;

REVOKE ALL ON FUNCTION public.update_payroll_status(UUID, TEXT, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_payroll_status(UUID, TEXT, DATE, TEXT) TO authenticated;

-- 6. Mark Notification Read
CREATE OR REPLACE FUNCTION public.mark_notification_read(p_notification_id UUID)
RETURNS public.notifications
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user public.users;
  v_notif public.notifications;
BEGIN
  SELECT * INTO v_user FROM public.users WHERE id = auth.uid() AND is_active = true;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unauthorized'; END IF;

  UPDATE public.notifications
  SET is_read = true
  WHERE id = p_notification_id AND organization_id = v_user.organization_id
  RETURNING * INTO v_notif;

  IF NOT FOUND THEN RAISE EXCEPTION 'Notification not found'; END IF;
  RETURN v_notif;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_notification_read(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_notification_read(UUID) TO authenticated;
