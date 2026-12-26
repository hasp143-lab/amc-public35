# AMC Unified System — Master Development Preparation Package (Complete Staging-First Edition)

> **Execution Freeze Confirmation:** Zero live changes have been performed by this audit against **Production (`wfwwjfmykuiwhezczrty`)** or **Firebase Firestore (`ai-studio-public35voucherm-6e6a9ba1-8fb9-463d-ad27-ea067cca0846`)**. On **Staging (`hltxgalcobupxrblzsig`)**, migrations `000`, `001`, and `002` were previously executed and remain intact; migrations `003`–`006` and `v4` Edge Functions are ready for operator deployment in Staging. Existing `src/` workflows, Public 35 (H-022255) print layouts, and the 6-page Sinhala agreement layout remain completely untouched.

---

## 1. Complete Package Inventory

| # | Deliverable | Exact Files |
| :---: | :--- | :--- |
| 1 | **All SQL Migrations (`000`–`006`, paired `.up.sql` & `.down.sql`)** | `supabase/migrations/20261218_000_staging_base_dms_bootstrap.{up,down}.sql` *(Staging only; already applied)*<br>`supabase/migrations/20261218_001_extend_existing_core_tables.{up,down}.sql` *(already applied on Staging)*<br>`supabase/migrations/20261218_002_supporting_tables_and_triggers.{up,down}.sql` *(already applied on Staging)*<br>`supabase/migrations/20261218_003_rls_policies_and_atomic_rpcs.{up,down}.sql` *(hardened v3)*<br>`supabase/migrations/20261218_004_atomic_audit_and_workflow_rpcs.{up,down}.sql` *(hardened v2)*<br>`supabase/migrations/20261218_005_grants_and_storage_policies.{up,down}.sql` *(hardened v2)*<br>`supabase/migrations/20261218_006_staging_post_002_hardening.{up,down}.sql` *(forward-only post-002 hardening)* |
| 2 | **All 4 Final Staging Edge Functions (`v4`)** | `supabase/functions-staging/create-officer/index.ts`<br>`supabase/functions-staging/upload-project-document/index.ts`<br>`supabase/functions-staging/delete-project-document/index.ts`<br>`supabase/functions-staging/replace-project-document/index.ts` |
| 3 | **All RPCs, Triggers, RLS & Storage Policies** | Included in `000`, `002`, `003`, `004`, `005`, `006` (details in §2 & §3 below) |
| 4 | **Complete Frontend Integration Specification** | `supabase/frontend-integration-spec.md` |
| 5 | **Complete Test Files & Local Results** | `supabase/tests/static_cross_file_check.ts` + `supabase/tests/staging_verification_checks.sql` + `supabase/tests/staging_e2e_uat.ts` + `src/utils/__tests__/runTests.ts` |
| 6 | **Exact Configuration Requirements** | `supabase/STAGING_DEPLOYMENT_RUNBOOK.md` §1 |
| 7 | **Migration Execution Order** | `supabase/STAGING_DEPLOYMENT_RUNBOOK.md` §3 (Resume Staging at `003`→`004`→`005`→`006`; skip `000` on Production) |
| 8 | **Rollback Order & Instructions** | `supabase/STAGING_DEPLOYMENT_RUNBOOK.md` §7 (`006`→`005`→`004`→`003`→`002`→`001`, plus `000` for full Staging teardown only) |
| 9 | **Staging Deployment & Test-Account Instructions** | `supabase/STAGING_DEPLOYMENT_RUNBOOK.md` §4–§6 |
| 10 | **Complete Staging UAT Checklist (All 11 Modules)** | `supabase/STAGING_UAT_CHECKLIST.md` |
| 11 | **Future Production Deployment Plan** | `supabase/PRODUCTION_DEPLOYMENT_PLAN.md` |
| 12 | **Consolidated Unresolved External Decisions** | §5 below (single list; zero invented values) |

---

## 2. All 11 AMC Unified System Modules Mapped End-to-End

| Module | Tables / Views | Atomic RPCs / Edge Functions / Guards |
| :--- | :--- | :--- |
| Project Management | `projects`, `project_number_history`, `subject_clerk_assignment_history`, `numbering_counters` | `next_sequence_code`, `promote_project_to_agreement_number`, `transfer_project_subject_clerk`, `close_project_with_release_gate`, `trg_projects_guard_scoped_update` |
| Project Document Management | `documents`, `document_events`, `v_project_document_index`, bucket `project_documents` | `upload-project-document`, `replace-project-document`, `delete-project-document` (via `amc_pms_*_with_audit`), `chk_documents_bucket` |
| Public 35 Voucher Management (H-022255) | `vouchers`, `voucher_line_items`, `voucher_tax_snapshots`, `system_settings` | `record_voucher_payment_with_ledger` *(allows negative balance per Public 35 rule)*, `reverse_voucher_payment_with_ledger`, `trg_vouchers_guard_mutation`, `trg_voucher_lines_guard_draft`, `trg_voucher_tax_snap_guard_draft` |
| Budget Management | `expenditure_heads`, `annual_budget_allocations`, `budget_transactions`, `v_budget_head_balances` | `transfer_budget_funds` *(forbids overdraft + locks heads + atomic `audit_logs`)*, `trg_budget_tx_immutable` |
| Agreement Management | `agreements`, `agreement_amendments`, `agreement_extractions`, `contracts`, `contract_history` | `register_contract_with_history`, `update_contract_with_history`, `save_agreement_amendment_with_audit`, `trg_agreements_guard_mutation`, `trg_contracts_guard_update`, `uq_agreement_amendments_num` |
| Payment Management | `payment_certificates`, `v_project_payment_summary` | `trg_payment_certs_guard_update`, linked to `vouchers` & release voucher PDF gate |
| Officer & User Management | `officers`, `designations`, `tax_rate_history`, `audit_logs` | `create-officer` → `amc_pms_create_officer_with_audit`, `trg_officers_protect_last_admin`, `trg_officers_guard_mutation`, `trg_tax_rate_history_immutable`, `uq_officers_username_lower` |
| Document Routing & Approvals | `routing_records` | `route_document_with_audit`, `complete_routing_action_with_audit` *(always returns to Subject Officer)*, `trg_routing_records_guard_update`, `UPDATE (is_read)` grant |
| Saturday Weekly Progress Reports | `weekly_saturday_entries`, `progress_photos`, `v_saturday_progress_report`, bucket `project_progress_photos` | `upsert_weekly_saturday_entry_with_audit`, `chk_progress_photos_bucket`, Storage `UPDATE`/`DELETE` `RESTRICTIVE` guards |
| Notifications & Reminders | `notifications` | Bilingual server-generated rows on routing, clerk transfer, and return; `trg_notifications_guard_update`, `UPDATE (is_read)` grant |
| Reports & Dashboard | All 5 `security_invoker = true` views (`v_budget_head_balances`, `v_project_payment_summary`, `v_saturday_progress_report`, `v_project_document_index`, `v_officer_workload_summary`) | Zero fan-out joins verified; `v_budget_head_balances` handles heads without initial allocations |

---

## 3. Security Hardening Summary (`003` v3, `004` v2, `005` v2, `006`, & `v4` Edge Functions)
1. **Zero `FOR ALL` RLS Policies (`003`):** Every policy in `003` uses explicit `SELECT`, `INSERT`, `UPDATE`, or draft-only `DELETE` on `voucher_line_items`; removed `amc_pms_counters_admin_write`.
2. **Direct-REST Bypass Closure (`003` + `005`):** Added `amc_pms_guard_*` triggers blocking direct REST project closure without release gate, direct voucher `paid` status or paid/cancelled edits, line-item edits on paid vouchers, direct signed/amended agreement edits, direct contract amount/status edits, approved/paid payment certificate unauthorized edits, and non-`is_read` edits on `routing_records` & `notifications`; `005` explicitly `REVOKE`s prior table-level `authenticated` privileges before applying scoped grants (so table-level `UPDATE` cannot override `UPDATE (is_read)` on `notifications`/`routing_records`), and `005.down.sql` narrowly revokes only `002`–`004` AMC PMS objects without stripping pre-existing core DMS grants.
3. **Forward-Only Post-002 Hardening (`006`):** Preserves already-applied `000`–`002` untouched while attaching missing `trg_tax_rate_history_immutable`, `trg_officers_guard_mutation`, `uq_agreement_amendments_num`, Storage bucket `CHECK` constraints, and lookup indexes.
4. **Hardened Edge Functions (`v4`):** Enforces `role_code === 'admin'` parity and valid non-`'-'` usernames on `create-officer`, blocks TO/ATO release-voucher/financial links in `upload-project-document`, validates `mode` + payment certificate immutability on `delete-project-document` and `replace-project-document`.

---

## 4. Explicit Least-Privilege `GRANT` Matrix (`20261218_005` & `20261218_006`)
- **`PUBLIC` / `anon`:** ZERO access to tables, sequences, views, or functions.
- **`authenticated`:** `SELECT` (RLS-scoped) on tables/views; `INSERT`/`UPDATE` only on intended business tables; `DELETE` **only** on draft `voucher_line_items`; column-scoped `UPDATE` on `officers`; `UPDATE (is_read)`-only on `routing_records` & `notifications` (plus Admin-only `INSERT` on `notifications`); `SELECT`-only on `documents`, `numbering_counters`, `audit_logs`, `document_events`; `EXECUTE` only on RLS helpers, pre-existing helpers (via `to_regprocedure`), 4 RPCs in `003`, and 9 client workflow RPCs in `004`.
- **`service_role`:** Full access (Edge Functions only — includes internal sequence allocator, 5 `amc_pms_*_with_audit` RPCs, and trigger functions).

---

## 5. Finalized Decisions & Remaining External Actions

### Verified & Finalized (No Re-Audit Required)
- **`ALLOWED_ORIGINS` (Confirmed for Staging ONLY):**
  `https://ais-dev-w3abhujkak2r6za7ekj3nk-618773407342.asia-east1.run.app,https://ais-pre-w3abhujkak2r6za7ekj3nk-618773407342.asia-east1.run.app`
- **`project_file_allowed()` regex:** `^projects/[0-9]{1,18}/[A-Za-z0-9][A-Za-z0-9_-]{0,200}\.pdf$` in `20261218_000`.
- **Legacy `create-officer` contract:** `{ username, full_name, password }` generating `<username>@login.example.com` (`OFFICER_AUTH_EMAIL_DOMAIN`). Synthetic emails do not support standard email password recovery.

### Genuine External Execution Requirement
1. **No Live Supabase Access From Sandbox:** Migrations `003`–`006`, `v4` Edge Function deployments, secret configuration, and live `staging_verification_checks.sql` / `staging_e2e_uat.ts` execution must be run against `hltxgalcobupxrblzsig` from the operator's authenticated Supabase Staging dashboard/CLI per `supabase/STAGING_DEPLOYMENT_RUNBOOK.md`.
2. **Production freeze:** `wfwwjfmykuiwhezczrty` remains untouched until separate written approval after Staging UAT passes.
