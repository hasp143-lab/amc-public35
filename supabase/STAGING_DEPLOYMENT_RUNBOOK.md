# AMC Unified System — Staging Deployment, Configuration & Rollback Runbook

> **Target Environment:** `hltxgalcobupxrblzsig` (*AMC Unified System - Staging*, Region `ap-south-1`, PostgreSQL `17.12`, RLS enabled on all business tables, automatic API grants disabled).  
> **NEVER run `20261218_000_*` or these Staging commands against Production (`wfwwjfmykuiwhezczrty`).**  
> **Current Staging DB Status:** Migrations `000`, `001`, and `002` have **already executed cleanly** on `hltxgalcobupxrblzsig`. Resume from `003` → `004` → `005` → `006` (do NOT re-run `000`–`002` unless rebuilding an empty Staging instance from scratch).

---

## 1. Exact Configuration & Environment Variables

### Supabase Edge Function Secrets (`hltxgalcobupxrblzsig` ONLY — leave values blank in Git)
| Variable | Required | Purpose & Rules |
| :--- | :---: | :--- |
| `SUPABASE_URL` | Yes | Staging URL (`https://hltxgalcobupxrblzsig.supabase.co`) |
| `SUPABASE_ANON_KEY` | Yes | Staging anon/publishable key (validates caller JWTs) |
| `SERVICE_ROLE_KEY` | Yes | Staging service role key (server-side only; falls back to runtime `SUPABASE_SERVICE_ROLE_KEY`) |
| `ALLOWED_ORIGINS` | Yes | `https://ais-dev-w3abhujkak2r6za7ekj3nk-618773407342.asia-east1.run.app,https://ais-pre-w3abhujkak2r6za7ekj3nk-618773407342.asia-east1.run.app` *(confirmed Staging allowlist; excludes `public35-voucher.ai.studio`, `localhost`, Lovable URLs, and Production origins)* |
| `OFFICER_AUTH_EMAIL_DOMAIN` | Optional | Defaults to verified legacy domain `'login.example.com'` so `{ username, full_name, password }` creates `username@login.example.com` unchanged. Override in Secrets only when switching to real Council emails. **Password recovery note:** synthetic `@login.example.com` addresses do NOT support normal email password recovery; admins must reset passwords via admin API/dashboard. |
| `STORAGE_PATH_TEMPLATE` | Optional | Leave unset (defaults to `projects/{project_id}/{uuid}.pdf`). Any custom value not matching `projects/{project_id}/{uuid}.pdf` **exactly** fails closed with HTTP `500`. |

### Frontend Environment Variables (`VITE_*` — Staging Browser Build Only; NEVER put service-role keys here)
| Variable | Required | Purpose |
| :--- | :---: | :--- |
| `VITE_SUPABASE_URL` | Yes *(when `supabase` mode active)* | Staging URL (`https://hltxgalcobupxrblzsig.supabase.co`) |
| `VITE_SUPABASE_ANON_KEY` | Yes *(when `supabase` mode active)* | Staging anon/publishable key ONLY (**never** `SERVICE_ROLE_KEY` or `SUPABASE_SERVICE_ROLE_KEY`) |
| `VITE_DMS_ADAPTER_MODE` | Yes | Existing flag from `.env.example` / `src/services/dmsAdapter.ts` (`local` \| `supabase`; set to `supabase` for Staging UAT only) |

> **Note on `OFFICER_PASSWORD_FUNCTION_URL`:** `OFFICER_PASSWORD_FUNCTION_URL` in `.env.example` is strictly an **optional legacy Firebase Express proxy variable (`server.ts`)** (while `adminAuthService.ts` optionally reads `VITE_OFFICER_PASSWORD_FUNCTION_URL` with fallback `/api/admin/set-officer-password`). Neither variable is used by Supabase Staging or required as a mandatory frontend variable.

---

## 2. Pre-Flight Check Before Executing Remaining Migrations (`003`–`006`)
1. Confirm the verified Production regex (`^projects/[0-9]{1,18}/[A-Za-z0-9][A-Za-z0-9_-]{0,200}\.pdf$`) is present in `20261218_000_staging_base_dms_bootstrap.up.sql`.
2. Confirm `ALLOWED_ORIGINS` equals `https://ais-dev-w3abhujkak2r6za7ekj3nk-618773407342.asia-east1.run.app,https://ais-pre-w3abhujkak2r6za7ekj3nk-618773407342.asia-east1.run.app`.
3. Confirm Supabase project ref in Dashboard/CLI is **`hltxgalcobupxrblzsig`** (NOT `wfwwjfmykuiwhezczrty`).
4. Confirm migrations `000`, `001`, and `002` already succeeded on Staging (check `public.officers`, `public.projects`, `public.documents`, and `public.tax_rate_history` exist in Table Editor).

---

## 3. Exact Staging Migration Execution Order (`000`–`006`)
Run sequentially in **Staging SQL Editor** (or via Supabase CLI linked to `hltxgalcobupxrblzsig`):
1. *(Already applied on Staging)* `supabase/migrations/20261218_000_staging_base_dms_bootstrap.up.sql`
2. *(Already applied on Staging)* `supabase/migrations/20261218_001_extend_existing_core_tables.up.sql`
3. *(Already applied on Staging)* `supabase/migrations/20261218_002_supporting_tables_and_triggers.up.sql`
4. **RUN NOW:** `supabase/migrations/20261218_003_rls_policies_and_atomic_rpcs.up.sql`
5. **RUN NOW:** `supabase/migrations/20261218_004_atomic_audit_and_workflow_rpcs.up.sql`
6. **RUN NOW:** `supabase/migrations/20261218_005_grants_and_storage_policies.up.sql`
7. **RUN NOW:** `supabase/migrations/20261218_006_staging_post_002_hardening.up.sql`

> Each file wraps its changes in `BEGIN; ... COMMIT;`, so any partial error automatically rolls back that migration cleanly without leaving half-applied state.

---

## 4. Edge Function Secrets & Deployment Commands (Staging Only)
Because the hardened `v4` sources live in `supabase/functions-staging/` (rather than `supabase/functions/`), deploy from an isolated temporary `--workdir` so Production functions are never mixed or overwritten. Do **not** pass `--no-verify-jwt` (nor attempt a boolean `=false` assignment on it, which is invalid Supabase CLI syntax; JWT verification stays enabled by default and is explicitly pinned via `verify_jwt = true` in the staged `config.toml`):

```bash
supabase link --project-ref hltxgalcobupxrblzsig

supabase secrets set --project-ref hltxgalcobupxrblzsig \
  ALLOWED_ORIGINS="https://ais-dev-w3abhujkak2r6za7ekj3nk-618773407342.asia-east1.run.app,https://ais-pre-w3abhujkak2r6za7ekj3nk-618773407342.asia-east1.run.app" \
  OFFICER_AUTH_EMAIL_DOMAIN="login.example.com"

STAGE_WORKDIR="$(mktemp -d)"
mkdir -p "$STAGE_WORKDIR/supabase/functions"
cp -R supabase/functions-staging/* "$STAGE_WORKDIR/supabase/functions/"

cat <<'EOF' > "$STAGE_WORKDIR/supabase/config.toml"
[functions.create-officer]
verify_jwt = true

[functions.upload-project-document]
verify_jwt = true

[functions.delete-project-document]
verify_jwt = true

[functions.replace-project-document]
verify_jwt = true
EOF

for fn in create-officer upload-project-document delete-project-document replace-project-document; do
  supabase functions deploy "$fn" --project-ref hltxgalcobupxrblzsig --workdir "$STAGE_WORKDIR"
done

rm -rf "$STAGE_WORKDIR"
```

> **NEVER** pass `--project-ref wfwwjfmykuiwhezczrty`. Supabase Edge Runtime automatically injects `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`; set `SERVICE_ROLE_KEY` explicitly only if your deployment workflow requires that alias.

---

## 5. Staging Test-Account Creation Procedure (After Migrations `000`–`006`)
1. Create the **first bootstrap Admin** in Staging Supabase Dashboard → **Authentication → Users → Add user** (email + temporary strong password, email confirmed).
2. Insert its matching row in `public.officers` (Staging SQL Editor ONLY):
   - `username`, `full_name`, `role = 'admin'`, `role_code = 'admin'`, `auth_user_id = '<new-auth-uuid>'`, `is_active = TRUE`, `can_upload = TRUE`.
   *(Tip: Seed designations first — Admin, Subject Officer, Technical Officer, Assistant Technical Officer, Accountant — so `designation_id` can be linked.)*
3. Sign in as that Staging Admin and use the **`create-officer` (v4)** Edge Function to create the remaining synthetic Staging UAT accounts (exercising `create-officer` + atomic `audit_logs` end-to-end):
   - **Subject Clerk A** (`role = 'officer'`, `role_code = 'subject_officer'`, `can_upload = true`) — assigned as `subject_clerk_id` on Test Project 1
   - **Subject Clerk B** (`role = 'officer'`, `role_code = 'subject_officer'`, `can_upload = true`) — NOT assigned to Test Project 1
   - **Technical Officer (TO)** (`role = 'officer'`, `role_code = 'technical_officer'`, `can_upload = true`) — assigned as `assigned_to_officer_id` on Test Project 1 (`progress` only)
   - **Accountant** (`role = 'officer'`, `role_code = 'accountant'`, `can_upload = false`)
   - **Inactive Officer / Deactivated Admin** (set `is_active = FALSE` after creation via SQL/Admin update — verify all access blocked)
   *(Never use Production user credentials or personal data in Staging.)*

---

## 6. Post-Deployment Verification (SQL + Live E2E Harness)
1. Execute `supabase/tests/staging_verification_checks.sql` in Staging SQL Editor:
   - Checks 1–11 assert RLS enabled everywhere, explicit least-privilege table & column `GRANT`/`REVOKE` (including verifying `has_table_privilege('authenticated', 'public.notifications', 'UPDATE') = false`), append-only triggers (`budget_transactions`, `document_events`, `tax_rate_history`), `uq_officers_username_lower`, `uq_agreement_amendments_num`, last-admin guard, Public 35 negative-balance view math, **JWT-simulated `SET LOCAL ROLE authenticated` tests**, and private Storage bucket limits.
   - All synthetic writes automatically roll back via `RAISE EXCEPTION 'ROLLBACK_TEST_OK'`.
2. Run the live Edge Function + REST verification harness from an operator shell (requires all 5 UAT accounts + assigned `STAGING_PROJECT_ID`; fails explicitly with exit code `2` if any prerequisite is missing so no test falsely passes):
   ```bash
   STAGING_SUPABASE_URL="https://hltxgalcobupxrblzsig.supabase.co" \
   STAGING_SUPABASE_ANON_KEY="<staging-anon-key>" \
   STAGING_ADMIN_EMAIL="<staging-admin-email>" \
   STAGING_ADMIN_PASSWORD="<staging-admin-password>" \
   STAGING_CLERK_A_EMAIL="<clerk-a-email>" \
   STAGING_CLERK_A_PASSWORD="<clerk-a-password>" \
   STAGING_CLERK_B_EMAIL="<clerk-b-email>" \
   STAGING_CLERK_B_PASSWORD="<clerk-b-password>" \
   STAGING_TO_EMAIL="<to-email>" \
   STAGING_TO_PASSWORD="<to-password>" \
   STAGING_ACCOUNTANT_EMAIL="<accountant-email>" \
   STAGING_ACCOUNTANT_PASSWORD="<accountant-password>" \
   STAGING_INACTIVE_EMAIL="<inactive-email>" \
   STAGING_INACTIVE_PASSWORD="<inactive-password>" \
   STAGING_PROJECT_ID="<assigned-active-test-project-id>" \
   npx tsx supabase/tests/staging_e2e_uat.ts
   ```

---

## 7. Exact Rollback Order & Instructions (Staging Only)
Run `.down.sql` in **strict reverse order**:
1. `supabase/migrations/20261218_006_staging_post_002_hardening.down.sql`
2. `supabase/migrations/20261218_005_grants_and_storage_policies.down.sql` *(empty `project_progress_photos` & `general_voucher_pdfs` via Storage API first if objects exist)*
3. `supabase/migrations/20261218_004_atomic_audit_and_workflow_rpcs.down.sql`
4. `supabase/migrations/20261218_003_rls_policies_and_atomic_rpcs.down.sql`
5. `supabase/migrations/20261218_002_supporting_tables_and_triggers.down.sql`
6. `supabase/migrations/20261218_001_extend_existing_core_tables.down.sql`
7. *(Only for full Staging teardown)* Empty `project_documents` via Storage API, then run `supabase/migrations/20261218_000_staging_base_dms_bootstrap.down.sql`.
