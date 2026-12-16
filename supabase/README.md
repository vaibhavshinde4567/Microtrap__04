# Supabase migrations

Run in the Supabase SQL editor, in order, on a fresh project:

1. `0000_baseline.sql` - generated from `src/db/schema.ts` with drizzle-kit (30 tables). Remove the `--> statement-breakpoint` comments if your editor complains (they are plain SQL comments, so it normally does not).
2. `0001_supabase_n8n_sync.sql` - additive: event queue columns, flow-health prediction columns, collection cycles, triggers, queue/accrual/confirmation functions, RLS on every public table, read-only owner policies, Realtime publication. Idempotent.

Status: written but NOT yet executed against Postgres. Run on a branch/staging project first.

App configuration afterwards: set SQL_HOST / SQL_DB_NAME / SQL_USER / SQL_PASSWORD to the Supabase Postgres connection (use the direct or session-pooler host). The app silently falls back to an in-memory mock database when these are unset.

Dashboard JWT: the app must sign a short-lived JWT (Supabase JWT secret) with role `authenticated` and claim `app_user_id` = users.id. RLS policies use `mt_uid()` which reads that claim.
