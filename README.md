# PayLedger

**Smart Payroll. Complete Control.**

Full-stack payroll management MVP built with React, Vite, TypeScript, Express, Zod, Supabase PostgreSQL (RLS + `SECURITY DEFINER` RPCs), and OpenRouter AI.

## Project Structure

- `client/` — React + Vite + TypeScript frontend (dark navy sidebar, emerald accent, 5 selectable themes)
- `server/` — Express + TypeScript API (auth verification, decimal math, CSV formula escaping, OpenRouter AI assistant)
- `supabase/migrations/` — SQL schema, composite cross-org foreign keys, RLS policies, and transactional write RPCs

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and fill in your Supabase keys and OpenRouter API key.
   - Never expose `OPENROUTER_API_KEY` or `SUPABASE_SERVICE_ROLE_KEY` to `client/`.
3. Apply the SQL migrations in `supabase/migrations/` to your Supabase project:
   - `0001_initial_schema.sql`
   - `0002_rpc_functions.sql`
4. Run development servers:
   ```bash
   npm run dev
   ```

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Run Express API and Vite client |
| `npm run lint` | Lint / typecheck both workspaces |
| `npm run typecheck` | TypeScript check |
| `npm test` | Run Vitest unit & API tests |
| `npm run build` | Production build |

## Security Notes

- The browser uses Supabase only for authentication; all data flows through Express with the user's access token so RLS applies.
- Signed-in users have read-only table access under RLS; all writes go through `SECURITY DEFINER` Postgres functions.
- The AI assistant receives only aggregated, non-personal metrics and groups departments with fewer than 3 employees into `"Other"`.
