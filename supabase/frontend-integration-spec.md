# AMC Unified System — Frontend Integration Specification (Staging-First)

> **Scope & Safety Notice:** This document maps every existing React/TypeScript module in `src/` to the target Staging Supabase schema (`hltxgalcobupxrblzsig`), migrations `20261218_000`–`20261218_006`, and `v4` Edge Functions. **Zero changes** have been made to `src/`, `firestore.rules`, Public 35 (H-022255) print layouts, or the 6-page Sinhala agreement print/PDF layout.

---

## 1. Integration Architecture & Data Source Principles

1. **Single Source of Truth:** Once approved for Staging, operational business records move to Supabase PostgreSQL via a thin adapter layer (replacing `LocalUnifiedPmsAdapter` and `localStorage` operational caches). UI language preference (`si`/`en`) may stay in `localStorage` as a non-authoritative preference.
2. **Untouched Legacy Firebase Archive:** Existing Firebase Firestore (`ai-studio-public35voucherm-6e6a9ba1-8fb9-463d-ad27-ea067cca0846`) stays completely untouched and read-only as a historical archive. No automated bulk deletion or destructive migration.
3. **Preserved Print Layouts:**
   - **Public 35 (H-022255) A4 Front/Back voucher print layout** stays byte-for-byte intact.
   - **6-page Sinhala Contract Agreement print/PDF layout** stays byte-for-byte intact.
   - Only their data persistence/read adapters will connect to Supabase tables (`vouchers`, `voucher_line_items`, `voucher_tax_snapshots`, `agreements`, `agreement_amendments`, `system_settings`).
4. **BIGINT Safety Rule:** Because `officers.id`, `projects.id`, and `documents.id` are PostgreSQL `BIGINT`, all TypeScript IDs MUST remain `string` (never `Number(id)`) in API requests, state, and route params.
5. **Project PDF Write Rule:** Direct client-side `storage.from('project_documents').upload/update/remove` is blocked by existing `RESTRICTIVE` guard policies (`bucket_id IS DISTINCT FROM 'project_documents'`). All project PDF writes MUST invoke the authenticated `v4` Edge Functions with `Authorization: Bearer <supabase_access_token>`.

---

## 2. Exact `create-officer` Frontend Payload Audit

**Verified finding from inspecting `src/`:**
- **Zero calls** exist in this AI Studio repository (`src/`) to `create-officer`, `upload-project-document`, `delete-project-document`, or `replace-project-document`.
- `src/components/LoginScreen.tsx` + `src/config/authConfig.ts` authenticate via Firebase Auth using synthetic emails (`samantha@amc-public35.local`, `officer@amc-public35.local`, `public@amc-public35.local`).
- `src/services/adminAuthService.ts` calls Firebase `/api/admin/set-officer-password` with `{ password }`.
- `src/components/pms/AdminSettingsWorkspace.tsx` manages officers locally via `LocalUnifiedPmsAdapter` (`src/services/dmsAdapter.ts`).
- The **real caller** of `create-officer` lives in the **external Lovable DMS frontend** (not present in this repo) using the legacy `{ username, full_name, password }` contract.

**Compatibility Design in `supabase/functions-staging/create-officer/index.ts` (v4):**
- Preserves the verified Production legacy contract `{ username, full_name, password }`, deriving `<username>@login.example.com` (`OFFICER_AUTH_EMAIL_DOMAIN` defaults to `'login.example.com'`, overridable via Secrets) and returning `email_source: 'derived_from_username'`.
- Also accepts an explicit `email` field when provided by future UI updates.
- **Password recovery implication:** Synthetic `@login.example.com` addresses **cannot** receive standard Supabase Auth email password-reset messages; administrators must perform password resets manually until real email addresses are used.

---

## 3. Module-by-Module Backend Mapping

| Frontend Module / File | Current Storage | Target Supabase Tables / Views | Authoritative Write Path (RPC / Edge Function) | Access Rule |
| :--- | :--- | :--- | :--- | :--- |
| **Auth & Officer Admin** (`LoginScreen.tsx`, `AdminSettingsWorkspace.tsx`) | Firebase Auth / local state | `officers`, `designations`, `audit_logs` | `create-officer` (v4) → `amc_pms_create_officer_with_audit`; direct `UPDATE` on `officers` (admin-only RLS + last-admin trigger) | Active Admin writes; active officers read |
| **System Settings** (`AdminSettingsWorkspace.tsx`) | `localStorage` / config | `system_settings`, `tax_rate_history` | Direct `INSERT`/`UPDATE` on `system_settings` (admin RLS); append-only `INSERT` on `tax_rate_history` | Active Admin writes; active officers read |
| **Projects & Folders** (`projectFolderService.ts`, Unified PMS UI) | Local adapter | `projects`, `project_number_history`, `subject_clerk_assignment_history`, `numbering_counters` | `next_sequence_code`, `promote_project_to_agreement_number`, `transfer_project_subject_clerk`, `close_project_with_release_gate` | All active officers READ all; Admin or assigned Subject Clerk writes |
| **Project DMS PDFs** (`dmsAdapter.ts`) | Local mock adapter | `documents`, `document_events`, `v_project_document_index`, bucket `project_documents` | `upload-project-document` (v4), `replace-project-document` (v4), `delete-project-document` (v4) | All active officers READ; Admin or assigned clerk (`can_upload=true`) writes; assigned TO/ATO for `progress` |
| **Document Routing** (Inbox / Outbox / Returns) | Local adapter | `routing_records`, `notifications`, `document_events` | `route_document_with_audit`, `complete_routing_action_with_audit` | Admin/assigned clerk routes; recipient/Admin completes (always returns to Subject Officer) |
| **Budgets & Ledger** (`budgetRepository.ts`) | Firestore / local | `expenditure_heads`, `annual_budget_allocations`, `budget_transactions`, `v_budget_head_balances` | `transfer_budget_funds` (forbids overdraft); append-only `budget_transactions` | Active Admin/Accountant writes; active officers read |
| **Contracts** (Contract Register) | Firestore / local | `contracts`, `contract_history` | `register_contract_with_history`, `update_contract_with_history` | Admin or assigned Subject Clerk writes |
| **Agreements** (`firestoreAgreementRepository.ts`, `signedAgreementPdfService.ts`) | Firestore | `agreements`, `agreement_amendments`, `agreement_extractions` | `save_agreement_amendment_with_audit` (append-only); signed PDF via `upload-project-document` | Admin creates amendments; active officers read; signed PDFs immutable |
| **Vouchers (Public 35)** (`voucherRepository.ts`) | Firestore | `vouchers`, `voucher_line_items`, `voucher_tax_snapshots`, `payment_certificates`, `v_project_payment_summary` | `record_voucher_payment_with_ledger` (**allows negative cash balance per Public 35 rule**), `reverse_voucher_payment_with_ledger` | Admin/Accountant pays/reverses; assigned clerk drafts |
| **Non-Project General Voucher PDFs** *(optional)* | Not yet uploaded | Bucket `general_voucher_pdfs` | Server-side `service_role` upload only (separate from `project_documents`) | Active officers read; direct client writes blocked |
| **Weekly Saturday Progress** | Local adapter | `weekly_saturday_entries`, `v_saturday_progress_report` | `upsert_weekly_saturday_entry_with_audit` | Admin, assigned Subject Clerk, or assigned TO/ATO |
| **Progress Photos** | Local adapter | `progress_photos`, bucket `project_progress_photos` | Direct authenticated upload to `project_progress_photos` (`projects/{id}/{uuid}.(jpg\|jpeg\|png\|webp)`) + `INSERT` `progress_photos` | Active officers read; Admin/assigned clerk/TO/ATO upload |
| **Notifications & Reporting** | Local adapter | `notifications`, `v_officer_workload_summary`, `v_saturday_progress_report`, `v_project_document_index`, `v_budget_head_balances`, `v_project_payment_summary` | Recipient marks `notifications` read; views are `security_invoker = true` | Scoped per active officer / recipient |
| **Audit Trail** | Local adapter | `audit_logs`, `document_events` | **Strictly server-written** via `SECURITY DEFINER` RPCs / `service_role` | Active officers read (no client `INSERT`/`UPDATE`/`DELETE`) |

---

## 4. Environment Variables Required at Frontend Build Time (Staging Only)

Configure in environment settings **after** Staging approval — never commit secrets:
- `VITE_SUPABASE_URL` → Staging URL (`https://hltxgalcobupxrblzsig.supabase.co`)
- `VITE_SUPABASE_ANON_KEY` → Staging Publishable/Anon key ONLY (**never** `SERVICE_ROLE_KEY` or `SUPABASE_SERVICE_ROLE_KEY`)
- `VITE_DMS_ADAPTER_MODE` → Existing feature flag from `.env.example` / `src/services/dmsAdapter.ts` (`local` \| `supabase`; set to `supabase` for Staging UAT only)

> **Legacy Firebase Env Note:** `OFFICER_PASSWORD_FUNCTION_URL` in `.env.example` is used ONLY server-side by `server.ts` for Firebase Admin password updates (and `VITE_OFFICER_PASSWORD_FUNCTION_URL` is optional in `adminAuthService.ts` with fallback `/api/admin/set-officer-password`). Neither is required for Supabase Staging.

---

## 5. Recommended Staging Rollout Pattern for Frontend Adapter

1. Introduce a feature-flagged `SupabaseUnifiedPmsAdapter` implementing the existing interface in `src/services/dmsAdapter.ts` (zero workflow/layout changes).
2. Add typed RPC wrappers converting `BIGINT` IDs cleanly to `string` and surfacing PostgreSQL error codes (`42501` → 403, `23514` → 409, `22023` → 400, `P0002` → 404).
3. Replace direct client `audit_logs` inserts with the atomic RPCs in `20261218_004`.
4. Verify Public 35 (H-022255) front/back print and 6-page Sinhala agreement print output pixel-for-pixel against baseline screenshots on Staging data.
5. Keep `VITE_DMS_ADAPTER_MODE=local` / Firebase legacy read-only fallback available until explicit written Production cutover approval.
