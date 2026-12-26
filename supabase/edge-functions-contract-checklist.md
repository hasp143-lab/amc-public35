# Edge Functions Code & Contract Verification Checklist (Completed Static Review — v4)

> **Safety Status:** All four files in `supabase/functions-staging/` are **Staging-only `v4` drafts** targeting `hltxgalcobupxrblzsig`. **Zero** changes have been deployed or made to Production (`wfwwjfmykuiwhezczrty`). Existing Production Edge Functions remain untouched.

---

## 1. `create-officer` (`v4`)
- [x] Existing Production implementation reviewed via user-provided audit details
- [x] **Security issue flagged & fixed:** Production checked `role = 'admin'` without checking `is_active = true`; Staging `v4` checks BOTH `is_active === true` AND `lower(role) === 'admin'` (both in Edge Function AND inside `amc_pms_create_officer_with_audit`)
- [x] Caller JWT verified server-side (`Authorization: Bearer <token>`)
- [x] **Legacy frontend compatibility verified:** Zero calls exist in this AI Studio repo's `src/` (caller lives in the external Lovable DMS frontend). Accepts explicit `email` OR legacy `{ username, full_name, password }`; derives `<normalized_username>@<OFFICER_AUTH_EMAIL_DOMAIN>` when `email` is omitted; fails closed (HTTP `500`) if neither is configured
- [x] Atomic `officers` insert + mandatory `audit_logs` insert via `amc_pms_create_officer_with_audit` (`service_role` ONLY); Auth user rollback attempted on RPC failure
- [x] Case-insensitive username uniqueness enforced (backed by `uq_officers_username_lower` in `20261218_001`)
- [x] Supports unlimited Subject Clerks (no cap of 2) and preserves existing Admin account
- [x] Strict fail-closed CORS (`ALLOWED_ORIGINS`, zero wildcard `*`), BIGINT string IDs

## 2. `upload-project-document` (`v4`)
- [x] Caller JWT verified + active officer check + project archived/closed gate
- [x] Role/assignment check: active Admin OR assigned Subject Clerk (`can_upload=true`) OR assigned TO/ATO (`section = 'progress'`, strictly blocked from `is_release_voucher` and agreement/voucher links)
- [x] Hardcoded private bucket `project_documents`; strict `.pdf` extension, `application/pdf` MIME, `%PDF-` magic bytes, 1 byte–20 MB (`20,971,520` bytes)
- [x] **Storage path strictly locked** to `projects/{project_id}/{uuid}.pdf`; rejects any invalid custom `STORAGE_PATH_TEMPLATE` with HTTP `500`
- [x] **Uploads PDF first**, then calls `amc_pms_finalize_document_upload_with_audit` (`service_role` ONLY) to allocate `DOC-001` (only when `doc_status === 'saved'`), insert `documents`, append `document_events`, and insert mandatory `audit_logs` in **ONE PostgreSQL transaction**
- [x] Cancelled/failed document numbers are NEVER reused; Storage PDF cleanup attempted if atomic RPC fails
- [x] SHA-256 checksum recorded; BIGINT string IDs; fail-closed CORS

## 3. `delete-project-document` (`v4`)
- [x] Caller JWT verified + active officer + Admin/assigned Subject Clerk check
- [x] Checks `.error` on **all 4** immutability/reference queries (`agreements`, `vouchers`, `routing_records`, `payment_certificates`) with `.limit(1)`; aborts with HTTP `500` preserving original document & PDF if ANY query fails
- [x] Validates `mode` strictly (`'delete' | 'cancel'`, rejects invalid values with HTTP `400`); blocks deletion/cancellation of release vouchers, signed/amended/terminated agreements, paid vouchers, and approved/paid payment certificates (`409`)
- [x] `cancel` mode: atomic `amc_pms_cancel_document_with_audit` (`documents` + `document_events` + `audit_logs`; sequence number never reused)
- [x] `delete` mode (unnumbered, unreferenced drafts only): atomic `amc_pms_delete_draft_document_with_audit` (re-checks locks under `FOR UPDATE`, deletes row + appends `document_events` + `audit_logs`). Storage PDF removed **only after** DB commit
- [x] BIGINT string IDs; `storage_bucket === 'project_documents'`; fail-closed CORS

## 4. `replace-project-document` (`v4`)
- [x] Caller JWT verified + active officer + assignment check
- [x] Allowed ONLY for `draft` or `returned_for_correction` documents; blocks archived/closed projects, release vouchers, signed/amended/terminated agreements, paid vouchers, and approved/paid payment certificates (`409`)
- [x] Checks `.error` on all 3 immutability pre-checks (`agreements`, `vouchers`, `payment_certificates`) with `.limit(1)`; aborts with HTTP `500` on any query error
- [x] Strict PDF validation (`.pdf`, `application/pdf`, `%PDF-`, 20 MB), SHA-256 checksum, **strict path lock** `projects/{project_id}/{uuid}.pdf` (rejects invalid custom `STORAGE_PATH_TEMPLATE`)
- [x] Uploads **new PDF first** to a fresh UUID path, then calls atomic `amc_pms_replace_document_with_audit` (`documents` update + `document_events` + `audit_logs`). Previous PDF removed **only after** DB commit; new PDF cleanup attempted on RPC failure
- [x] Preserves `document_sequence` / `document_code`, BIGINT string IDs, and fail-closed CORS

---

## Decision Outcome Per Function

| Edge Function | Reuse Production As-Is | Separate Hardened Staging Version (`v4`) | Notes |
| :--- | :---: | :---: | :--- |
| `create-officer` | [ ] | [x] | Fixes missing `is_active = true` check; adds atomic RPC + `uq_officers_username_lower` + legacy email-domain fallback |
| `upload-project-document` | [ ] | [x] | Locks path to `projects/{project_id}/{uuid}.pdf`; atomic sequence + insert + `document_events` + `audit_logs` |
| `delete-project-document` | [ ] | [x] | Fail-closed `.error` checks on all 4 references; atomic cancel & draft-delete RPCs |
| `replace-project-document` | [ ] | [x] | Locks path to `projects/{project_id}/{uuid}.pdf`; fail-closed `.error` checks; atomic replace + history + audit RPC |

> **Verified Compatibility:** Uses exact Production `project_file_allowed()` regex (`^projects/[0-9]{1,18}/[A-Za-z0-9][A-Za-z0-9_-]{0,200}\.pdf$`), preserves legacy `create-officer` `{ username, full_name, password }` → `username@login.example.com` (synthetic emails do not support normal email password recovery), and routes non-project general voucher PDFs to the private `general_voucher_pdfs` bucket.
