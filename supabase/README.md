# AMC Unified Project Management System — Supabase Staging-First Package

> **Start here:** [`MASTER_DELIVERY_PACKAGE.md`](./MASTER_DELIVERY_PACKAGE.md) — complete index of all package deliverables, hardening fixes, module matrix, and consolidated external decisions.

## Key Documents
- [`MASTER_DELIVERY_PACKAGE.md`](./MASTER_DELIVERY_PACKAGE.md) — Master package summary (`000`–`006` + `v4` Edge Functions)
- [`STAGING_DEPLOYMENT_RUNBOOK.md`](./STAGING_DEPLOYMENT_RUNBOOK.md) — Secrets/env vars, `000`–`006` execution order (Staging resumes at `003`→`006`), test-account setup & rollback order
- [`STAGING_UAT_CHECKLIST.md`](./STAGING_UAT_CHECKLIST.md) — Complete UAT checklist for all 11 modules & role matrix
- [`PRODUCTION_DEPLOYMENT_PLAN.md`](./PRODUCTION_DEPLOYMENT_PLAN.md) — Future read-only-first Production plan (skips `000`; requires separate written approval)
- [`frontend-integration-spec.md`](./frontend-integration-spec.md) — Verified `create-officer` payload audit & module mapping
- [`edge-functions-contract-checklist.md`](./edge-functions-contract-checklist.md) — Completed static review of all 4 `v4` Edge Functions

## Safety Status
- **Production (`wfwwjfmykuiwhezczrty`):** READ-ONLY / FROZEN (zero changes).
- **Staging (`hltxgalcobupxrblzsig`):** Migrations `000`–`002` applied; hardened migrations `003`–`006` and `v4` Edge Functions ready for operator deployment.
- **Firebase Firestore:** Untouched read-only archive.
