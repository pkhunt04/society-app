# Backup & Restore Guide

> **Safety rule:** Always test a restore into a **separate test Supabase project** — **never** restore over your live production database.

## 1. Running a backup locally

Run from the project root (`/Users/princekhunt/society-app`):

```bash
node scripts/backup.mjs
```

- Uses `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SECRET_KEY` from `.env.local` (never printed or saved in Git).
- Prompts for your **Postgres Session Pooler URI** (or leave blank to use `supabase db dump --linked`).
- Saves everything to `backups/<timestamp>/` (ignored by Git via `.gitignore`):
  - `schema.sql` — `public` database schema
  - `data.sql` — `public` table data
  - `storage/expense-bills/` — all uploaded bill files (including historical replaced bills)
  - `manifest.json` — timestamp, file count, sizes, and SHA-256 checksums

*(Keep a second copy of your `backups/` folder offline or in encrypted cloud storage.)*

---

## 2. Testing a restore into a separate test project

1. **Create a brand-new test Supabase project** (for example, `society-app-restore-test`) in the Supabase Dashboard.
   - Note its project ref and **Session Pooler Postgres URI** from **Connect**.
   - **Double-check** the project ref is **different** from your live project.

2. **Push migrations to the test project** (creates all tables, functions, triggers, RLS, and the private `expense-bills` bucket):
   ```bash
   supabase link --project-ref <TEST-PROJECT-REF>
   supabase db push
   ```
   *(Re-link back to your live project ref afterwards when done testing.)*

3. **Restore table data into the test project**:
   First ensure the same `auth.users` IDs exist in the test project (or recreate test users before importing `profiles`), then run:
   ```bash
   psql "<TEST-POSTGRES-URI>" -v ON_ERROR_STOP=1 -f backups/<timestamp>/data.sql
   ```
   *(If `data.sql` hits foreign-key ordering or trigger locks on `month_closings` / closed months, load it inside a single session with `SET session_replication_role = replica;` only in the isolated test project, then reset to `origin` immediately after.)*

4. **Upload the backed-up bill files to the test project's `expense-bills` bucket**:
   - Use the Supabase Dashboard (**Storage → `expense-bills`**) or a one-off script pointing at the **test** project's URL and secret key to upload everything inside `backups/<timestamp>/storage/expense-bills/` preserving the exact `expenses/<expense_id>/<file>` paths.

5. **Verify the restored test project**:
   - Check `manifest.json` file count matches the files in Storage.
   - Compare row counts for `flats`, `maintenance_charges`, `payments`, `expenses`, `other_income`, `account_transfers`, `month_closings`, and `audit_log`.
   - Call `get_society_month_totals(month)` on both live and test databases and confirm every INR total matches identically.
   - Confirm RLS is enabled on all tables and closed months still reject changes.
   - Re-link your local folder back to your live project:
     ```bash
     supabase link --project-ref <LIVE-PROJECT-REF>
     ```
