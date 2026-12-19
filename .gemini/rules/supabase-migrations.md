# Permanent Workflow: Automatic Supabase Database Migrations (Repz)

## Project Database Target
- **Supabase Host**: `db.zngxcrcuxuvwaetggbhm.supabase.co:5432`
- **Project Ref**: `zngxcrcuxuvwaetggbhm`
- **Configuration**: Frontend URL & publishable key in `.env`; add `SUPABASE_DB_URL` to `.env` for automated CLI migrations (`npm run db:push`).

## Core Inviolable Rules
1. **Never recreate or re-initialize the existing Supabase project.**
2. **Never delete, recreate, or edit already-applied migration files** (`20261125000000` through `20261127000001`).
3. **Never reset the database, drop tables, truncate records, or execute destructive changes without explicit user approval.**
4. **Never create migrations if a feature does not require database changes.**
5. **Never ask the user to manually copy-paste SQL into the Supabase SQL Editor for routine changes.**
6. **Never ask the user to run migration commands manually.** Execute them automatically via `npm run db:push` or `scripts/supabase-db.js`.
7. **Do not report success until Supabase CLI confirms the migration was applied.**

## Permanent 7-Step Migration Workflow
Whenever a feature requires a database change:
1. **Inspect Existing Schema**: Inspect tables, columns, indexes, functions, triggers, and RLS policies in `supabase/migrations/`.
2. **Create Timestamped Migration**: Add a new SQL file in `supabase/migrations/YYYYMMDDHHMMSS_<descriptive_name>.sql`.
3. **Validate Migration**: Ensure standard PostgreSQL syntax, idempotent statements (`if not exists`, etc.), and RLS protection.
4. **Check Status**: Run `npm run db:status` or `npx supabase migration list --remote="<db_url>"`.
5. **Execute Automatically**: Run `npm run db:push` (`node scripts/supabase-db.js push`).
6. **Verify Confirmation**: Confirm output shows `Finished supabase db push` and `Remote database is up to date`.
7. **Update Frontend & Test**: Update frontend models, context, or queries, and verify with `npm run build`.
