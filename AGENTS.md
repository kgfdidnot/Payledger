# AGENTS.md

Instructions for AI coding agents working on **PayLedger**, a payroll management app.
`SPEC.md` defines what to build. This file defines how to work. If they conflict or something is unclear, ask before guessing.

## Project layout
```
client/                React + Vite + TypeScript
server/                Express + TypeScript
  src/routes/          HTTP routes only
  src/services/        business logic
  src/middleware/      auth, roles, validation, errors
supabase/migrations/   SQL schema, functions, RLS
.env.example
```
Use npm workspaces.

## Commands
Create these root scripts during setup and keep them working:

| Command | Purpose |
|---|---|
| `npm install` | install dependencies |
| `npm run dev` | run client and server |
| `npm run lint` | lint |
| `npm run typecheck` | TypeScript check |
| `npm test` | tests |
| `npm run build` | production build |

## Workflow
1. Read `SPEC.md` and the existing code.
2. Work on one build phase at a time (SPEC section 9).
3. State a short plan before large changes.
4. Make small, focused changes. Do not refactor unrelated code.
5. Add or update tests with each feature.
6. Before saying a task is done, run lint, typecheck, tests and build.
7. Report what was done, what was verified and what was not. Never claim a test passed if you did not run it.

## Security rules (never break these)
- The browser uses Supabase only for authentication. All app data goes through the Express API.
- The API verifies the access token on every protected route and queries Supabase **with the user's token**, so RLS applies.
- The service role key is server-only and used only for Auth admin tasks such as inviting managers. Never use it for normal queries.
- The browser holds a user token and could call Supabase directly, so permissions and business rules must be enforced in the database too.
- Signed-in users get read-only table access under RLS. Writes go through `SECURITY DEFINER` functions that:
  - set a fixed `search_path`
  - check `auth.uid()`, role and organization inside the function
  - have `EXECUTE` revoked from `PUBLIC` and `anon`
- Never trust `organization_id`, role or calculated totals sent by the client.
- Validate all API input with Zod.
- Never commit secrets or put them in client code. Only public values may use the `VITE_` prefix.
- Never log tokens, passwords, salaries or personal data.
- Send the AI provider only aggregated, non-personal data.

## Data rules
- Money is `NUMERIC(12,2)` in the database. Calculate in SQL or with a decimal library, never with JavaScript floats.
- Multi-step writes (salary change, payroll generation, status change) are one database transaction.
- Payroll records are snapshots. Never recalculate old ones.
- Paid and Cancelled payroll cannot be edited.
- Audit logs and salary history are append-only.
- Archive employees. Never hard delete them.
- Change the schema only through new migration files. Never edit an applied migration.

## Code style
- TypeScript strict mode. Avoid `any`.
- Keep routes thin and business logic in services.
- One error response shape: `{ "error": { "code": "", "message": "" } }`. Do not expose stack traces.
- Every data screen handles loading, empty and error states.
- Reuse shared components for tables, forms and dialogs.

## Testing priorities
1. Cross-organization isolation, using two organizations, via both the API and direct Supabase calls
2. Role restrictions
3. Gross and net calculations, including decimals and negative net
4. Duplicate and concurrent payroll generation
5. Payroll status transitions
6. AI payload contains no personal data (mock OpenRouter in tests only)

Run tests against a local or dedicated test Supabase project, never production.

## Environment variables
```
# client
VITE_API_URL=
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=

# server
PORT=
CLIENT_ORIGIN=
SUPABASE_URL=
SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
OPENROUTER_API_KEY=
OPENROUTER_MODEL=
```

## Ask before
- Adding a major dependency or changing the stack
- Running destructive database commands
- Changing RLS policies or permission rules in a way that widens access
- Deploying or pushing to the main branch

## Never
- Add fake data to the UI, dead buttons or simulated AI replies
- Disable RLS, skip tests or weaken checks to make something pass
