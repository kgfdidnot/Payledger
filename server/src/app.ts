import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { z } from 'zod';
import { createUserSupabaseClient } from './lib/supabase.js';
import { requireAuth, requireRole } from './middleware/auth.js';
import { errorHandler } from './middleware/errors.js';
import {
  askOpenRouter,
  buildAggregatedDepartmentSummary,
  type AggregatedPayrollContext,
} from './services/aiService.js';
import { calculatePayrollTotals, escapeCsvCell } from './services/payrollMath.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(
    cors({
      origin: process.env.CLIENT_ORIGIN ?? 'http://localhost:5173',
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  const aiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 15,
    standardHeaders: true,
    legacyHeaders: false,
    validate: { xForwardedForHeader: false },
    message: {
      error: { code: 'RATE_LIMITED', message: 'Too many AI requests. Please wait a minute.' },
    },
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'payledger-api',
      aiConfigured: Boolean(process.env.OPENROUTER_API_KEY),
    });
  });

  // Protected: Current user & organization
  app.get('/api/me', requireAuth, async (req, res, next) => {
    try {
      const supabase = createUserSupabaseClient(req.accessToken!);
      const { data: org } = await supabase
        .from('organizations')
        .select('id, name, currency')
        .eq('id', req.authUser!.organizationId)
        .single();
      res.json({ user: req.authUser, organization: org });
    } catch (err) {
      next(err);
    }
  });

  // Protected: Employees list (server-side search, filter, sort, pagination)
  app.get('/api/employees', requireAuth, async (req, res, next) => {
    try {
      const querySchema = z.object({
        search: z.string().optional(),
        department: z.string().optional(),
        status: z.enum(['Active', 'On Leave', 'Inactive']).optional(),
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(100).default(10),
        sortBy: z.enum(['full_name', 'department', 'basic_salary', 'created_at']).default('created_at'),
        sortDir: z.enum(['asc', 'desc']).default('desc'),
      });
      const q = querySchema.parse(req.query);
      const supabase = createUserSupabaseClient(req.accessToken!);
      const from = (q.page - 1) * q.pageSize;
      const to = from + q.pageSize - 1;

      let builder = supabase
        .from('employees')
        .select('*', { count: 'exact' })
        .is('archived_at', null)
        .order(q.sortBy, { ascending: q.sortDir === 'asc' })
        .range(from, to);

      if (q.department) builder = builder.eq('department', q.department);
      if (q.status) builder = builder.eq('status', q.status);
      if (q.search) {
        const s = q.search.replace(/[%,()]/g, '');
        builder = builder.or(`full_name.ilike.%${s}%,employee_code.ilike.%${s}%,email.ilike.%${s}%`);
      }

      const { data, count, error } = await builder;
      if (error) {
        res.status(400).json({ error: { code: 'QUERY_ERROR', message: error.message } });
        return;
      }

      res.json({ items: data ?? [], total: count ?? 0, page: q.page, pageSize: q.pageSize });
    } catch (err) {
      next(err);
    }
  });

  // Protected: Create Employee (via SECURITY DEFINER RPC)
  app.post('/api/employees', requireAuth, async (req, res, next) => {
    try {
      const schema = z.object({
        employee_code: z.string().min(1).max(32),
        full_name: z.string().min(2).max(120),
        email: z.string().email(),
        phone: z.string().max(40).default(''),
        department: z.string().min(1).max(80),
        designation: z.string().min(1).max(80),
        joining_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        basic_salary: z.union([z.number().nonnegative(), z.string().regex(/^\d+(\.\d{1,2})?$/)]),
        status: z.enum(['Active', 'On Leave', 'Inactive']).default('Active'),
      });
      const body = schema.parse(req.body);
      const supabase = createUserSupabaseClient(req.accessToken!);
      const { data, error } = await supabase.rpc('create_employee', {
        p_employee_code: body.employee_code,
        p_full_name: body.full_name,
        p_email: body.email,
        p_phone: body.phone,
        p_department: body.department,
        p_designation: body.designation,
        p_joining_date: body.joining_date,
        p_basic_salary: body.basic_salary,
        p_status: body.status,
      });
      if (error) {
        res.status(400).json({ error: { code: 'CREATE_EMPLOYEE_FAILED', message: error.message } });
        return;
      }
      res.status(201).json({ employee: data });
    } catch (err) {
      next(err);
    }
  });

  // Protected: Archive Employee
  app.post('/api/employees/:id/archive', requireAuth, async (req, res, next) => {
    try {
      const id = z.string().uuid().parse(req.params.id);
      const supabase = createUserSupabaseClient(req.accessToken!);
      const { data, error } = await supabase.rpc('archive_employee', { p_employee_id: id });
      if (error) {
        res.status(400).json({ error: { code: 'ARCHIVE_FAILED', message: error.message } });
        return;
      }
      res.json({ employee: data });
    } catch (err) {
      next(err);
    }
  });

  // Protected: Change Employee Salary
  app.post('/api/employees/:id/salary', requireAuth, async (req, res, next) => {
    try {
      const id = z.string().uuid().parse(req.params.id);
      const schema = z.object({
        new_salary: z.union([z.number().nonnegative(), z.string().regex(/^\d+(\.\d{1,2})?$/)]),
        effective_month: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        reason: z.string().min(2).max(300),
      });
      const body = schema.parse(req.body);
      const supabase = createUserSupabaseClient(req.accessToken!);
      const { data, error } = await supabase.rpc('change_employee_salary', {
        p_employee_id: id,
        p_new_salary: body.new_salary,
        p_effective_month: body.effective_month,
        p_reason: body.reason,
      });
      if (error) {
        res.status(400).json({ error: { code: 'SALARY_CHANGE_FAILED', message: error.message } });
        return;
      }
      res.status(201).json({ salaryHistory: data });
    } catch (err) {
      next(err);
    }
  });

  // Protected: Preview payroll calculation (no DB write)
  app.post('/api/payroll/preview', requireAuth, (req, res, next) => {
    try {
      const schema = z.object({
        basic: z.union([z.number(), z.string()]),
        allowances: z.array(z.union([z.number(), z.string()])).default([]),
        bonuses: z.array(z.union([z.number(), z.string()])).default([]),
        deductions: z.array(z.union([z.number(), z.string()])).default([]),
      });
      const body = schema.parse(req.body);
      const totals = calculatePayrollTotals(body);
      res.json({ totals });
    } catch (err) {
      next(err);
    }
  });

  // Protected: Generate Payroll
  app.post('/api/payroll/generate', requireAuth, async (req, res, next) => {
    try {
      const schema = z.object({
        employee_id: z.string().uuid(),
        payroll_month: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      });
      const body = schema.parse(req.body);
      const supabase = createUserSupabaseClient(req.accessToken!);
      const { data, error } = await supabase.rpc('generate_payroll', {
        p_employee_id: body.employee_id,
        p_payroll_month: body.payroll_month,
      });
      if (error) {
        res.status(400).json({ error: { code: 'PAYROLL_GENERATE_FAILED', message: error.message } });
        return;
      }
      res.status(201).json({ payroll: data });
    } catch (err) {
      next(err);
    }
  });

  // Protected: Update Payroll Status
  app.patch('/api/payroll/:id/status', requireAuth, async (req, res, next) => {
    try {
      const id = z.string().uuid().parse(req.params.id);
      const schema = z.object({
        status: z.enum(['Paid', 'Cancelled']),
        payment_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        payment_method: z.enum(['bank_transfer', 'cash', 'cheque', 'other']).optional(),
      });
      const body = schema.parse(req.body);
      const supabase = createUserSupabaseClient(req.accessToken!);
      const { data, error } = await supabase.rpc('update_payroll_status', {
        p_payroll_id: id,
        p_status: body.status,
        p_payment_date: body.payment_date ?? null,
        p_payment_method: body.payment_method ?? null,
      });
      if (error) {
        res.status(400).json({ error: { code: 'PAYROLL_STATUS_FAILED', message: error.message } });
        return;
      }
      res.json({ payroll: data });
    } catch (err) {
      next(err);
    }
  });

  // Protected: Export CSV with formula injection protection
  app.get('/api/reports/department-csv', requireAuth, async (req, res, next) => {
    try {
      const supabase = createUserSupabaseClient(req.accessToken!);
      const { data, error } = await supabase
        .from('employees')
        .select('department, basic_salary')
        .is('archived_at', null);

      if (error) {
        res.status(400).json({ error: { code: 'REPORT_ERROR', message: error.message } });
        return;
      }

      const summary = buildAggregatedDepartmentSummary(
        (data ?? []).map((r) => ({
          department: r.department,
          basicSalary: r.basic_salary,
        }))
      );

      const header = ['Department', 'Employees', 'Total Basic Salary', 'Average Basic Salary']
        .map(escapeCsvCell)
        .join(',');
      const lines = summary.map((row) =>
        [row.department, row.employeeCount, row.totalBasicSalary, row.averageBasicSalary]
          .map(escapeCsvCell)
          .join(',')
      );

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="department-report.csv"');
      res.send([header, ...lines].join('\n'));
    } catch (err) {
      next(err);
    }
  });

  // Protected: AI Payroll Assistant (sends only aggregated, non-personal data)
  app.post('/api/ai/ask', aiLimiter, requireAuth, async (req, res, next) => {
    try {
      const schema = z.object({
        question: z.string().min(2).max(1000),
        month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
      });
      const body = schema.parse(req.body);
      const monthStr = body.month ?? new Date().toISOString().slice(0, 7);
      const monthDate = `${monthStr}-01`;

      const supabase = createUserSupabaseClient(req.accessToken!);
      const [{ data: org }, { data: emps }, { data: payrolls }] = await Promise.all([
        supabase.from('organizations').select('currency').eq('id', req.authUser!.organizationId).single(),
        supabase.from('employees').select('department, basic_salary').is('archived_at', null).eq('status', 'Active'),
        supabase.from('payroll').select('net_salary, total_bonuses, total_deductions, status').eq('payroll_month', monthDate).neq('status', 'Cancelled'),
      ]);

      const deptSummary = buildAggregatedDepartmentSummary(
        (emps ?? []).map((e) => ({ department: e.department, basicSalary: e.basic_salary }))
      );

      const sumField = (rows: Array<Record<string, unknown>>, key: string) =>
        rows.reduce((acc, r) => acc + Number(r[key] ?? 0), 0).toFixed(2);

      const pRows = (payrolls ?? []) as Array<Record<string, unknown>>;
      const context: AggregatedPayrollContext = {
        month: monthStr,
        currency: org?.currency ?? 'PKR',
        totalActiveEmployees: (emps ?? []).length,
        totalPayrollNet: sumField(pRows, 'net_salary'),
        totalBasicSalary: sumField((emps ?? []) as Array<Record<string, unknown>>, 'basic_salary'),
        totalBonuses: sumField(pRows, 'total_bonuses'),
        totalDeductions: sumField(pRows, 'total_deductions'),
        paidAmount: sumField(pRows.filter((r) => r.status === 'Paid'), 'net_salary'),
        pendingAmount: sumField(pRows.filter((r) => r.status === 'Pending'), 'net_salary'),
        departments: deptSummary,
      };

      try {
        const result = await askOpenRouter({ question: body.question, context });
        res.json({ reply: result.reply, model: result.model, month: monthStr });
      } catch (aiErr) {
        const msg = aiErr instanceof Error ? aiErr.message : 'AI provider request failed.';
        res.status(502).json({
          error: { code: 'AI_PROVIDER_ERROR', message: msg },
        });
      }
    } catch (err) {
      next(err);
    }
  });

  // Owner-only example endpoint for organization settings
  app.get('/api/organization/settings', requireAuth, requireRole(['owner']), async (req, res, next) => {
    try {
      const supabase = createUserSupabaseClient(req.accessToken!);
      const { data: org } = await supabase
        .from('organizations')
        .select('id, name, currency, created_at')
        .eq('id', req.authUser!.organizationId)
        .single();
      const { data: members } = await supabase
        .from('users')
        .select('id, full_name, email, role, is_active')
        .order('created_at', { ascending: true });
      res.json({ organization: org, members: members ?? [] });
    } catch (err) {
      next(err);
    }
  });

  app.use(errorHandler);
  return app;
}
