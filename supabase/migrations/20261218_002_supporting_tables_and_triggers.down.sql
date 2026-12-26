-- =============================================================================
-- 20261218_002_supporting_tables_and_triggers.down.sql
-- STATUS  : ROLLBACK SCRIPT v2 — STAGING ONLY
-- PURPOSE : Reverses 20261218_002_supporting_tables_and_triggers.up.sql
--           NEVER touches existing officers, projects, or documents data/functions.
-- =============================================================================

BEGIN;

ALTER TABLE public.documents DROP CONSTRAINT IF EXISTS fk_documents_linked_voucher;
ALTER TABLE public.documents DROP CONSTRAINT IF EXISTS fk_documents_linked_agreement;
ALTER TABLE public.projects DROP CONSTRAINT IF EXISTS fk_projects_closure_release_doc;
ALTER TABLE public.projects DROP CONSTRAINT IF EXISTS fk_projects_agreement;
ALTER TABLE public.projects DROP CONSTRAINT IF EXISTS fk_projects_contract;
ALTER TABLE public.projects DROP CONSTRAINT IF EXISTS fk_projects_expenditure_head;

DROP TABLE IF EXISTS public.system_settings;
DROP TABLE IF EXISTS public.document_events;
DROP TABLE IF EXISTS public.voucher_tax_snapshots;
DROP TABLE IF EXISTS public.audit_logs;
DROP TABLE IF EXISTS public.notifications;
DROP TABLE IF EXISTS public.weekly_saturday_entries;
DROP TABLE IF EXISTS public.progress_photos;
DROP TABLE IF EXISTS public.routing_records;
DROP TABLE IF EXISTS public.subject_clerk_assignment_history;
DROP TABLE IF EXISTS public.project_number_history;
DROP TABLE IF EXISTS public.payment_certificates;
DROP TABLE IF EXISTS public.budget_transactions;
DROP TABLE IF EXISTS public.voucher_line_items;
DROP TABLE IF EXISTS public.vouchers;
DROP TABLE IF EXISTS public.agreement_extractions;
DROP TABLE IF EXISTS public.agreement_amendments;
DROP TABLE IF EXISTS public.agreements;
DROP TABLE IF EXISTS public.contract_history;
DROP TABLE IF EXISTS public.contracts;
DROP TABLE IF EXISTS public.annual_budget_allocations;
DROP TABLE IF EXISTS public.expenditure_heads;
DROP TABLE IF EXISTS public.numbering_counters;
DROP TABLE IF EXISTS public.tax_rate_history;

DROP TRIGGER IF EXISTS trg_officers_protect_last_admin ON public.officers;
ALTER TABLE public.officers DROP CONSTRAINT IF EXISTS fk_officers_designation;
DROP TABLE IF EXISTS public.designations;

DROP FUNCTION IF EXISTS public.amc_pms_protect_last_active_admin();
DROP FUNCTION IF EXISTS public.amc_pms_prevent_append_only_mutation();
DROP FUNCTION IF EXISTS public.amc_pms_set_updated_at();

COMMIT;
