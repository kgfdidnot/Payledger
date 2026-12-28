# PayLedger: Product Specification

**Tagline:** "Smart Payroll. Complete Control."

Build a responsive, full-stack payroll MVP for business owners and managers to manage employees, salaries and monthly payroll. Priority order: **security, correctness, working features, visual polish**.

## 1. Stack
| Layer | Choice |
|---|---|
| Frontend | React, Vite, TypeScript, Tailwind CSS, React Router, TanStack Query, Recharts |
| Backend | Node.js, Express, TypeScript, Zod |
| Database and auth | Supabase PostgreSQL and Supabase Auth |
| AI | OpenRouter, model set by `OPENROUTER_MODEL` |
| Tests | Vitest, Supertest |
| Deploy | Vercel (web), Render (API), Supabase, GitHub |

## 2. Scope
Not in this MVP: employee self-service login, automatic tax calculation, proration, bank transfers, payslip PDFs, multiple currencies per organization, email notifications.

Tax is entered manually as a deduction. Mid-month joiners get no automatic proration.

## 3. Roles
| Action | Owner | Manager |
|---|---|---|
| Employees, salaries, payroll, reports, AI | Yes | Yes |
| Invite or remove managers, organization settings | Yes | No |

- Registration creates a new organization and makes that user its Owner.
- The Owner invites Managers. Each user belongs to exactly one organization.
- Removed or unauthenticated users have no access.

## 4. Data rules
- Money is `NUMERIC(12,2)`. Never use floating-point arithmetic for money.
- Each organization has one currency, chosen at registration.
- `Gross = Basic + Allowances + Bonuses`
- `Net = Gross - Deductions`. Reject any payroll where Net would be negative.
- **Allowances** recur monthly between a start and optional end month.
- **Bonuses** apply to one payroll month.
- **Deductions** are either one-off or recurring.
- Salary changes need a new amount, effective month and reason. History is append-only.
- Payroll uses the basic salary effective in the selected month.
- A payroll record stores a snapshot of every line item and total. Later changes never alter it.
- Allowed status changes: `Pending → Paid` and `Pending → Cancelled`. Paid and Cancelled are final.
- Marking Paid requires payment date and method (bank transfer, cash, cheque, other).
- Only one non-cancelled record per employee per month (partial unique index). A cancelled month can be generated again.
- Archived or inactive employees cannot receive new payroll. Their history stays.
- Employee ID is unique within an organization.

## 5. Database
Tables: `organizations`, `users` (profile linked to `auth.users`), `employees`, `salary_history`, `allowances`, `bonuses`, `deductions`, `payroll`, `payroll_items`, `notifications`, `audit_logs`.

- Every business table has `organization_id`, timestamps, foreign keys and check constraints. Foreign keys must prevent linking records across organizations.
- Row Level Security (RLS) is enabled on every table. Signed-in users may only **read** their own organization's rows.
- All writes go through Postgres functions that check the caller's identity, role and organization. Each function runs as one transaction and writes its own audit log.
- Audit logs and salary history cannot be edited or deleted.
- Employees are archived, never hard deleted.

## 6. Features
**Authentication:** register, log in, log out, password reset, protected routes.

**Dashboard** (selected month, default current):
- Active employees
- Total payroll: net of non-cancelled records
- Average basic salary of active employees
- Total bonuses and deductions from non-cancelled records
- Paid and pending amounts
- Charts: 12-month payroll trend, salary distribution
- Recent transactions, recently added employees, quick actions

**Employees:** create, view profile, edit, archive with confirmation. Fields: Employee ID, full name, email, phone, department, designation, joining date, basic salary, status (Active, On Leave, Inactive). Server-side search, sort, filter and pagination.

**Salary:** increase or decrease basic salary, manage allowances, bonuses and deductions, preview gross and net, view history with the manager and date.

**Payroll:** select employee and month, preview, generate, update status, view history.

**Notifications:** in-app, for payroll created and status changes, with read/unread.

**Reports:** monthly payroll, department-wise, salary history, bonuses and deductions, paid vs pending. Each has filters and CSV export. Escape cells that start with `=`, `+`, `-` or `@` to block spreadsheet formula injection, while keeping real numbers numeric.

## 7. AI Payroll Assistant
Example questions: total payroll this month, highest-paying department, how net salary is calculated, a monthly summary.

- The API key stays on the server.
- The backend computes all figures, using the signed-in user's organization. The model only explains them and never runs SQL or changes data.
- Send only aggregates. Never send names, emails, phone numbers or employee IDs.
- Group departments with fewer than 3 people as "Other", so individual salaries are not exposed.
- Warn users not to type personal details, and redact emails and phone numbers from questions.
- If the data is missing, the assistant says so. If OpenRouter fails, show an error, never a made-up answer.
- Rate limit requests and check the chosen model's data retention policy.

## 8. Design
Dark navy sidebar, white or light-gray workspace, emerald accent, one professional typeface, rounded cards, subtle shadows and transitions. Works on mobile, tablet and desktop. Every data view has loading, empty and error states. Forms show field-level errors. Meet basic accessibility: labels, keyboard use, visible focus, readable contrast.

## 9. Build phases
Finish and verify each phase before starting the next.

1. Project setup, database migrations, RLS and isolation tests
2. Authentication and roles
3. Employee management
4. Salary management
5. Payroll processing and notifications
6. Dashboard and reports
7. AI assistant
8. Polish and deployment

## 10. Acceptance criteria
- [ ] Add, view, edit and archive an employee; data survives a reload.
- [ ] A salary change creates a history entry and an audit log.
- [ ] Payroll totals are correct to two decimal places.
- [ ] A second payroll for the same employee and month is rejected, even with simultaneous requests.
- [ ] A Paid record cannot be changed.
- [ ] Organization A cannot read or write Organization B's data, through the API or directly through Supabase.
- [ ] A Manager cannot perform Owner-only actions.
- [ ] AI figures match the reports, and its request payload contains no personal data.
- [ ] No fake buttons, hardcoded records or simulated responses.

## 11. Deliverables
Source code, SQL migrations, tests, `.env.example`, and a `README.md` with setup and deployment steps. Never commit real secrets.
