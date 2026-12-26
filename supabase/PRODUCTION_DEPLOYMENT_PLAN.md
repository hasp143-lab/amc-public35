# AMC Unified System — Future Production Deployment Plan (`wfwwjfmykuiwhezczrty`)

> **PRODUCTION WRITE FREEZE ACTIVE:** This document is a **planning artifact only**. Do **NOT** execute any step below until:
> 1. All Staging migrations (`000`–`006`), `v4` Edge Functions, and **100% of `STAGING_UAT_CHECKLIST.md`** pass on `hltxgalcobupxrblzsig`.
> 2. You provide **separate, explicit written approval** for Production promotion.

---

## 1. Key Differences Between Staging and Production
| Item | Staging (`hltxgalcobupxrblzsig`) | Production (`wfwwjfmykuiwhezczrty`) |
| :--- | :--- | :--- |
| Migration `20261218_000` | **RUN** (empty DB bootstrap) | **SKIP!** (Core tables, helpers, RLS, `project_documents` bucket already exist) |
| Existing Data | Synthetic UAT data only | **MUST STAY INTACT** (1 admin officer, 1 planning project, 0 documents) |
| Existing Helpers | Created by `000` | **UNTOUCHED** (`is_active_officer()`, `is_admin()`, `can_upload_documents()`, `project_file_allowed()`) |
| Existing Admin Account | Synthetic Staging admin | **PRESERVED** & immediately protected by `trg_officers_protect_last_admin` |
| Automatic API Grants | Disabled | Check current Production defaults before running `005`; confirm `anon` revocation won't affect any external consumer |
| Firebase Firestore | Untouched | Remains untouched read-only archive (zero deletion or overwrite) |

---

## 2. Mandatory Pre-Promotion Checklist (Read-Only First)
1. Confirm **fresh Production DB backup / point-in-time recovery snapshot** is enabled and verified.
2. Re-run `supabase/inspection/01_readonly_function_and_policy_defs.sql` (read-only) to confirm zero schema drift since the original audit and verify exact `project_file_allowed()` regex.
3. Verify zero orphan rows in `public.documents` (`project_id NOT IN (SELECT id FROM public.projects)`) and zero duplicate non-placeholder usernames (`lower(trim(username))`).
4. Confirm exact Production `ALLOWED_ORIGINS` and `OFFICER_AUTH_EMAIL_DOMAIN` (if legacy username-only `create-officer` calls still run from the external Lovable DMS frontend).
5. Confirm written approval from the authorized Council administrator.

---

## 3. Additive Production Migration Order (Skipping `000`)
Execute sequentially inside a maintenance window:
1. `20261218_001_extend_existing_core_tables.up.sql` *(additive columns only; `role_code = NULL` keeps existing admin valid)*
2. `20261218_002_supporting_tables_and_triggers.up.sql` *(all new business tables start empty — Clean Start)*
3. `20261218_003_rls_policies_and_atomic_rpcs.up.sql` *(existing DMS policies untouched; zero `FOR ALL` policies; guard triggers active)*
4. `20261218_004_atomic_audit_and_workflow_rpcs.up.sql`
5. `20261218_005_grants_and_storage_policies.up.sql` *(preserves `EXECUTE` on pre-existing helpers via `to_regprocedure`; creates separate private buckets without touching `project_documents`)*
6. `20261218_006_staging_post_002_hardening.up.sql` *(attaches `trg_tax_rate_history_immutable`, `trg_officers_guard_mutation`, `uq_agreement_amendments_num`, bucket `CHECK` constraints, and lookup indexes)*

## 4. Production Edge Functions Cutover
- Deploy the 4 verified `v4` functions from `supabase/functions-staging/` to `wfwwjfmykuiwhezczrty` ONLY after backing up the previous Production function source code locally for instant rollback.
- Verify smoke tests: existing Admin login, read existing planning project, read-only health check, zero errors in Supabase Edge Function & Postgres logs.

## 5. Production Rollback Plan (If Needed)
- **Edge Functions:** Redeploy backed-up previous Production function versions immediately.
- **Database:** Run `.down.sql` in reverse order **`006` → `005` → `004` → `003` → `002` → `001`** *(NEVER run `000.down.sql` on Production!)*. Existing `officers`, `projects`, `documents`, admin account, and `project_documents` bucket remain completely intact.
- **Frontend:** Revert `VITE_DMS_ADAPTER_MODE` feature flag if needed.
