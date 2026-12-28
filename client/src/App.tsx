import { useState, type FormEvent } from 'react';
import {
  BarChart3,
  Bot,
  Calculator,
  CheckCircle2,
  Download,
  LayoutDashboard,
  LogOut,
  Plus,
  Send,
  Settings,
  Users,
  Wallet,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ThemePicker } from './components/ThemePicker';
import { apiFetch } from './lib/api';
import { isSupabaseConfigured, supabase } from './lib/supabase';

type NavKey =
  | 'dashboard'
  | 'employees'
  | 'salaries'
  | 'payroll'
  | 'reports'
  | 'ai'
  | 'settings';

interface EmployeeRow {
  id: string;
  employee_code: string;
  full_name: string;
  email: string;
  department: string;
  designation: string;
  basic_salary: string;
  status: string;
}

interface ChatMessage {
  role: 'assistant' | 'user';
  content: string;
}

const NAV_ITEMS: Array<{ key: NavKey; label: string; icon: typeof LayoutDashboard }> = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'employees', label: 'Employees', icon: Users },
  { key: 'salaries', label: 'Salaries', icon: Wallet },
  { key: 'payroll', label: 'Payroll', icon: Calculator },
  { key: 'reports', label: 'Reports', icon: BarChart3 },
  { key: 'ai', label: 'AI Assistant', icon: Bot },
  { key: 'settings', label: 'Settings', icon: Settings },
];

const PIE_COLORS = ['#3b82f6', '#f59e0b', '#0b9b63', '#94a3b8'];

function LoginScreen({ onEnter }: { onEnter: () => void }) {
  const [mode, setMode] = useState<'signin' | 'register' | 'reset'>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!supabase) {
      setError('Supabase is not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.');
      return;
    }
    setLoading(true);
    try {
      if (mode === 'signin') {
        const { error: authErr } = await supabase.auth.signInWithPassword({ email, password });
        if (authErr) {
          setError(authErr.message);
          return;
        }
        onEnter();
      } else if (mode === 'register') {
        const { error: authErr } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { full_name: fullName } },
        });
        if (authErr) {
          setError(authErr.message);
          return;
        }
        setNotice('Account created. Check your email to confirm your address before signing in.');
        setMode('signin');
      } else {
        const { error: authErr } = await supabase.auth.resetPasswordForEmail(email);
        if (authErr) {
          setError(authErr.message);
          return;
        }
        setNotice('If an account exists for that email, a password reset link has been sent.');
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-hero">
        <div className="logo" style={{ padding: 0 }}>
          <span className="logo-mark">⬢</span>
          <span>PayLedger</span>
        </div>
        <div style={{ opacity: 0.85, marginTop: 8 }}>Smart Payroll. Complete Control.</div>
        <h2>
          Manage Your
          <br />
          Employees &amp; Salaries
          <br />
          with Ease
        </h2>
        <p style={{ opacity: 0.82, maxWidth: 400 }}>
          A modern, secure payroll management platform with exact decimal calculations,
          immutable snapshots, and privacy-safe AI insights.
        </p>
        <ul>
          <li><CheckCircle2 size={16} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />Track Employees</li>
          <li><CheckCircle2 size={16} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />Manage Salaries</li>
          <li><CheckCircle2 size={16} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />Generate Payroll</li>
          <li><CheckCircle2 size={16} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />Get AI Insights</li>
        </ul>
      </div>

      <div className="login-form-wrap">
        <form className="login-form" onSubmit={handleSubmit}>
          <div style={{ textAlign: 'center', marginBottom: 4 }}>
            <h1 style={{ margin: 0, fontSize: 24 }}>
              {mode === 'signin' ? 'Welcome Back' : mode === 'register' ? 'Create Account' : 'Reset Password'}
            </h1>
            <div className="subtitle">
              {mode === 'signin'
                ? 'Sign in to your PayLedger account'
                : mode === 'register'
                  ? 'Register your organization account'
                  : 'We will email you a reset link'}
            </div>
          </div>

          {!isSupabaseConfigured && (
            <div className="banner">
              Supabase auth keys are not set in <code>.env</code>. You can still preview the
              application shell below.
            </div>
          )}

          {error && <div className="error-banner">{error}</div>}
          {notice && <div className="banner">{notice}</div>}

          {mode === 'register' && (
            <label className="field">
              Full Name
              <input
                type="text"
                placeholder="Jane Doe"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
              />
            </label>
          )}

          <label className="field">
            Email Address
            <input
              type="email"
              placeholder="owner@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </label>

          {mode !== 'reset' && (
            <label className="field">
              Password
              <input
                type="password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={6}
              />
            </label>
          )}

          <button type="submit" className="primary" disabled={loading}>
            {loading
              ? 'Please wait…'
              : mode === 'signin'
                ? 'Sign In'
                : mode === 'register'
                  ? 'Create Account'
                  : 'Send Reset Link'}
          </button>

          <div className="row" style={{ justifyContent: 'space-between', fontSize: 13 }}>
            {mode === 'signin' ? (
              <>
                <button type="button" onClick={() => setMode('register')} style={{ padding: '4px 8px', border: 0 }}>
                  Register
                </button>
                <button type="button" onClick={() => setMode('reset')} style={{ padding: '4px 8px', border: 0 }}>
                  Forgot password?
                </button>
              </>
            ) : (
              <button type="button" onClick={() => setMode('signin')} style={{ padding: '4px 8px', border: 0 }}>
                Back to Sign In
              </button>
            )}
          </div>

          {!isSupabaseConfigured && (
            <button type="button" onClick={onEnter}>
              Open App Shell
            </button>
          )}

          <div className="row" style={{ justifyContent: 'space-between', marginTop: 6 }}>
            <span className="subtitle">Theme</span>
            <ThemePicker />
          </div>
        </form>
      </div>
    </div>
  );
}

function DashboardView({ onNavigate }: { onNavigate: (k: NavKey) => void }) {
  const { data: health } = useQuery({
    queryKey: ['health'],
    queryFn: () => apiFetch<{ status: string; aiConfigured: boolean }>('/api/health'),
  });

  const trendData: Array<{ month: string; net: number }> = [];
  const deptData: Array<{ name: string; value: number }> = [];

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Dashboard</h1>
          <div className="subtitle">Overview of your payroll system</div>
        </div>
        <div className="row">
          <button className="primary" onClick={() => onNavigate('employees')}>
            <Plus size={16} /> Add Employee
          </button>
          <button onClick={() => onNavigate('payroll')}>Generate Payroll</button>
        </div>
      </div>

      {!isSupabaseConfigured && (
        <div className="banner">
          Connect your Supabase project in <code>.env</code> (<code>SUPABASE_URL</code>,{' '}
          <code>SUPABASE_ANON_KEY</code>, <code>VITE_SUPABASE_URL</code>,{' '}
          <code>VITE_SUPABASE_ANON_KEY</code>) to load live organization data.
          {health?.aiConfigured ? ' OpenRouter AI is configured on the server.' : ''}
        </div>
      )}

      <div className="kpi-grid">
        <div className="card">
          <div className="kpi-label"><Users size={15} /> Active Employees</div>
          <div className="kpi-value">—</div>
        </div>
        <div className="card">
          <div className="kpi-label"><Wallet size={15} /> Total Payroll</div>
          <div className="kpi-value">—</div>
        </div>
        <div className="card">
          <div className="kpi-label"><BarChart3 size={15} /> Avg Basic Salary</div>
          <div className="kpi-value">—</div>
        </div>
        <div className="card">
          <div className="kpi-label"><Calculator size={15} /> Total Bonuses</div>
          <div className="kpi-value">—</div>
        </div>
      </div>

      <div className="two-col">
        <div className="card">
          <strong>12-Month Payroll Trend</strong>
          {trendData.length === 0 ? (
            <div className="empty-state">No payroll snapshots recorded yet.</div>
          ) : (
            <div style={{ width: '100%', height: 220, marginTop: 12 }}>
              <ResponsiveContainer>
                <AreaChart data={trendData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
                  <XAxis dataKey="month" />
                  <YAxis />
                  <Tooltip />
                  <Area type="monotone" dataKey="net" stroke="var(--acc)" fill="var(--soft)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="card">
          <strong>Salary Distribution</strong>
          {deptData.length === 0 ? (
            <div className="empty-state">Add employees to see department distribution.</div>
          ) : (
            <div style={{ width: '100%', height: 220, marginTop: 12 }}>
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={deptData} dataKey="value" nameKey="name" innerRadius={50} outerRadius={80}>
                    {deptData.map((_, i) => (
                      <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function EmployeesView() {
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    employee_code: '',
    full_name: '',
    email: '',
    phone: '',
    department: 'Development',
    designation: '',
    joining_date: new Date().toISOString().slice(0, 10),
    basic_salary: '',
    status: 'Active',
  });

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['employees', search],
    queryFn: () =>
      apiFetch<{ items: EmployeeRow[]; total: number }>(
        `/api/employees?search=${encodeURIComponent(search)}`
      ),
    enabled: isSupabaseConfigured,
  });

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      await apiFetch('/api/employees', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setShowAdd(false);
      setForm({
        employee_code: '',
        full_name: '',
        email: '',
        phone: '',
        department: 'Development',
        designation: '',
        joining_date: new Date().toISOString().slice(0, 10),
        basic_salary: '',
        status: 'Active',
      });
      await refetch();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleArchive(id: string) {
    if (!window.confirm('Archive this employee? Their payroll history will be preserved.')) {
      return;
    }
    try {
      await apiFetch(`/api/employees/${id}/archive`, { method: 'POST' });
      await refetch();
    } catch (err) {
      setFormError((err as Error).message);
    }
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Employees</h1>
          <div className="subtitle">Manage your team members</div>
        </div>
        <div className="row">
          <input
            placeholder="Search employees..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ width: 220 }}
          />
          <button
            className="primary"
            type="button"
            onClick={() => setShowAdd((v) => !v)}
          >
            <Plus size={16} /> {showAdd ? 'Cancel' : 'Add Employee'}
          </button>
        </div>
      </div>

      {showAdd && (
        <form className="card" style={{ marginBottom: 16 }} onSubmit={handleAdd}>
          <div className="form-grid">
            <label className="field">
              Employee ID *
              <input
                placeholder="EMP001"
                value={form.employee_code}
                onChange={(e) => setForm({ ...form, employee_code: e.target.value })}
                required
              />
            </label>
            <label className="field">
              Full Name *
              <input
                placeholder="Ahmed Khan"
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                required
              />
            </label>
            <label className="field">
              Email *
              <input
                type="email"
                placeholder="ahmed@company.com"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                required
              />
            </label>
            <label className="field">
              Phone
              <input
                placeholder="+92 300 1234567"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </label>
            <label className="field">
              Department *
              <input
                placeholder="Development"
                value={form.department}
                onChange={(e) => setForm({ ...form, department: e.target.value })}
                required
              />
            </label>
            <label className="field">
              Designation *
              <input
                placeholder="Software Engineer"
                value={form.designation}
                onChange={(e) => setForm({ ...form, designation: e.target.value })}
                required
              />
            </label>
            <label className="field">
              Joining Date *
              <input
                type="date"
                value={form.joining_date}
                onChange={(e) => setForm({ ...form, joining_date: e.target.value })}
                required
              />
            </label>
            <label className="field">
              Basic Salary *
              <input
                type="number"
                min="0"
                step="0.01"
                placeholder="80000"
                value={form.basic_salary}
                onChange={(e) => setForm({ ...form, basic_salary: e.target.value })}
                required
              />
            </label>
            <label className="field">
              Status *
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
              >
                <option value="Active">Active</option>
                <option value="On Leave">On Leave</option>
                <option value="Inactive">Inactive</option>
              </select>
            </label>
          </div>
          {formError && <div className="error-banner" style={{ marginTop: 12 }}>{formError}</div>}
          <div className="row" style={{ marginTop: 14, justifyContent: 'flex-end' }}>
            <button type="button" onClick={() => setShowAdd(false)}>Cancel</button>
            <button type="submit" className="primary" disabled={saving}>
              {saving ? 'Saving…' : 'Create Employee'}
            </button>
          </div>
        </form>
      )}

      {formError && !showAdd && <div className="error-banner">{formError}</div>}

      <div className="card table-wrap">
        {!isSupabaseConfigured ? (
          <div className="empty-state">
            Configure Supabase in <code>.env</code> and sign in to view and manage employees.
          </div>
        ) : isLoading ? (
          <div className="empty-state">Loading employees…</div>
        ) : error ? (
          <div className="error-banner">{(error as Error).message}</div>
        ) : !data?.items.length ? (
          <div className="empty-state">No employees found. Click “Add Employee” to create your first one.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>Name</th>
                <th>Department</th>
                <th>Designation</th>
                <th>Basic Salary</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((emp) => (
                <tr key={emp.id}>
                  <td>{emp.employee_code}</td>
                  <td>{emp.full_name}</td>
                  <td>{emp.department}</td>
                  <td>{emp.designation}</td>
                  <td>{emp.basic_salary}</td>
                  <td>
                    <span className={emp.status === 'Active' ? 'badge' : 'badge neutral'}>
                      {emp.status}
                    </span>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="danger"
                      style={{ padding: '4px 10px', fontSize: 12 }}
                      onClick={() => handleArchive(emp.id)}
                    >
                      Archive
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

function PayrollCalculatorView() {
  const [basic, setBasic] = useState('80000');
  const [allowances, setAllowances] = useState('10000');
  const [bonuses, setBonuses] = useState('5000');
  const [deductions, setDeductions] = useState('7500');
  const [result, setResult] = useState<{ gross: string; net: string } | null>(null);
  const [error, setError] = useState('');

  async function preview(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const res = await apiFetch<{ totals: { gross: string; net: string } }>('/api/payroll/preview', {
        method: 'POST',
        body: JSON.stringify({
          basic,
          allowances: allowances ? [allowances] : [],
          bonuses: bonuses ? [bonuses] : [],
          deductions: deductions ? [deductions] : [],
        }),
      });
      setResult(res.totals);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Payroll</h1>
          <div className="subtitle">Preview gross and net calculations with exact decimal math</div>
        </div>
      </div>

      <form className="card" onSubmit={preview}>
        <div className="form-grid">
          <label className="field">
            Basic Salary
            <input value={basic} onChange={(e) => setBasic(e.target.value)} />
          </label>
          <label className="field">
            Allowances
            <input value={allowances} onChange={(e) => setAllowances(e.target.value)} />
          </label>
          <label className="field">
            Bonuses
            <input value={bonuses} onChange={(e) => setBonuses(e.target.value)} />
          </label>
          <label className="field">
            Deductions
            <input value={deductions} onChange={(e) => setDeductions(e.target.value)} />
          </label>
        </div>
        {error && <div className="error-banner" style={{ marginTop: 14 }}>{error}</div>}
        <div className="row" style={{ marginTop: 16 }}>
          <button type="submit" className="primary">Preview Totals</button>
          {result && (
            <span className="badge">
              Gross: {result.gross} · Net: {result.net}
            </span>
          )}
        </div>
      </form>
    </>
  );
}

function ReportsView() {
  return (
    <>
      <div className="page-header">
        <div>
          <h1>Reports</h1>
          <div className="subtitle">Department summaries and formula-safe CSV exports</div>
        </div>
        <a href="/api/reports/department-csv">
          <button className="primary" type="button">
            <Download size={16} /> Export CSV
          </button>
        </a>
      </div>
      <div className="card">
        <div className="empty-state">
          Sign in with a connected Supabase project to generate live payroll and department reports.
        </div>
      </div>
    </>
  );
}

function AiAssistantView() {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: 'assistant',
      content:
        'Hello! I am your PayLedger AI Payroll Assistant. Do not enter personal details such as names, emails, or phone numbers—I only receive aggregated organization figures.',
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function send(e: FormEvent) {
    e.preventDefault();
    const question = input.trim();
    if (!question || loading) return;

    setMessages((prev) => [...prev, { role: 'user', content: question }]);
    setInput('');
    setError('');
    setLoading(true);

    try {
      const res = await apiFetch<{ reply: string }>('/api/ai/ask', {
        method: 'POST',
        body: JSON.stringify({ question }),
      });
      setMessages((prev) => [...prev, { role: 'assistant', content: res.reply }]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h1>AI Payroll Assistant</h1>
          <div className="subtitle">Powered by OpenRouter · Aggregated non-personal data only</div>
        </div>
      </div>

      <div className="card">
        <div className="chat-box">
          {messages.map((m, idx) => (
            <div key={idx} className={m.role === 'user' ? 'msg mine' : 'msg'}>
              {m.content}
            </div>
          ))}
          {loading && <div className="msg">Thinking…</div>}
        </div>
        {error && <div className="error-banner">{error}</div>}
        <form className="row" style={{ flexWrap: 'nowrap' }} onSubmit={send}>
          <input
            placeholder="Ask about payroll totals, departments, or net salary formulas…"
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
          <button type="submit" className="primary" disabled={loading} aria-label="Send message">
            <Send size={16} />
          </button>
        </form>
      </div>
    </>
  );
}

export function App() {
  const [signedIn, setSignedIn] = useState(false);
  const [active, setActive] = useState<NavKey>('dashboard');

  if (!signedIn) {
    return <LoginScreen onEnter={() => setSignedIn(true)} />;
  }

  async function handleLogout() {
    if (supabase) {
      await supabase.auth.signOut();
    }
    setSignedIn(false);
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="logo">
          <span className="logo-mark">⬢</span>
          <span>PayLedger</span>
        </div>

        {NAV_ITEMS.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            className={`nav-btn ${active === key ? 'active' : ''}`}
            onClick={() => setActive(key)}
          >
            <Icon size={17} />
            <span>{label}</span>
          </button>
        ))}

        <div className="sidebar-footer">
          <ThemePicker />
          <button className="nav-btn" onClick={handleLogout}>
            <LogOut size={17} />
            <span>Log out</span>
          </button>
        </div>
      </aside>

      <main className="main-content">
        {active === 'dashboard' && <DashboardView onNavigate={setActive} />}
        {active === 'employees' && <EmployeesView />}
        {active === 'salaries' && (
          <div className="card">
            <h1>Salaries</h1>
            <div className="empty-state">
              Select an employee after connecting Supabase to adjust basic salary, allowances,
              bonuses, and deductions.
            </div>
          </div>
        )}
        {active === 'payroll' && <PayrollCalculatorView />}
        {active === 'reports' && <ReportsView />}
        {active === 'ai' && <AiAssistantView />}
        {active === 'settings' && (
          <div className="card">
            <h1>Settings</h1>
            <div className="subtitle" style={{ marginBottom: 14 }}>
              Owner-only organization settings and manager management.
            </div>
            <div className="row">
              <span className="subtitle">Color Theme</span>
              <ThemePicker />
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
export default App;
