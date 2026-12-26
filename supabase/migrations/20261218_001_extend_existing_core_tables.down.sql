-- =============================================================================
-- 20261218_001_extend_existing_core_tables.down.sql
-- STATUS  : ROLLBACK SCRIPT v2 — STAGING ONLY
-- PURPOSE : Reverses ONLY columns & indexes added by migration 001 v2.
--           NEVER drops any pre-existing column on officers, projects, or documents.
-- =============================================================================

BEGIN;

DROP INDEX IF EXISTS public.idx_documents_project_section;
DROP INDEX IF EXISTS public.uq_documents_project_sequence;

ALTER TABLE public.documents
  DROP COLUMN IF EXISTS metadata,
  DROP COLUMN IF EXISTS cancel_reason,
  DROP COLUMN IF EXISTS is_release_voucher,
  DROP COLUMN IF EXISTS estimated_page_count,
  DROP COLUMN IF EXISTS sha256_checksum,
  DROP COLUMN IF EXISTS storage_bucket,
  DROP COLUMN IF EXISTS linked_voucher_id,
  DROP COLUMN IF EXISTS linked_agreement_id,
  DROP COLUMN IF EXISTS saved_at,
  DROP COLUMN IF EXISTS doc_status,
  DROP COLUMN IF EXISTS document_code,
  DROP COLUMN IF EXISTS document_sequence,
  DROP COLUMN IF EXISTS section,
  DROP COLUMN IF EXISTS folder_number_at_save;

DROP INDEX IF EXISTS public.idx_projects_financial_year_status;
DROP INDEX IF EXISTS public.idx_projects_to_ato;
DROP INDEX IF EXISTS public.idx_projects_subject_clerk;
DROP INDEX IF EXISTS public.uq_projects_temporary_folder_number;
DROP INDEX IF EXISTS public.uq_projects_active_folder_number;

ALTER TABLE public.projects
  DROP COLUMN IF EXISTS closed_by_officer_id,
  DROP COLUMN IF EXISTS closed_at,
  DROP COLUMN IF EXISTS closure_release_voucher_doc_id,
  DROP COLUMN IF EXISTS manual_financial_progress_cents,
  DROP COLUMN IF EXISTS physical_progress_percent,
  DROP COLUMN IF EXISTS maintenance_end_date,
  DROP COLUMN IF EXISTS maintenance_period_months,
  DROP COLUMN IF EXISTS completion_due_date,
  DROP COLUMN IF EXISTS agreement_date,
  DROP COLUMN IF EXISTS agreement_amount_cents,
  DROP COLUMN IF EXISTS pms_status,
  DROP COLUMN IF EXISTS subject_clerk_id,
  DROP COLUMN IF EXISTS assigned_ato_officer_id,
  DROP COLUMN IF EXISTS assigned_to_officer_id,
  DROP COLUMN IF EXISTS agreement_id,
  DROP COLUMN IF EXISTS contract_id,
  DROP COLUMN IF EXISTS expenditure_head_id,
  DROP COLUMN IF EXISTS financial_year,
  DROP COLUMN IF EXISTS permanent_agreement_number,
  DROP COLUMN IF EXISTS temporary_folder_number,
  DROP COLUMN IF EXISTS active_folder_number;

DROP INDEX IF EXISTS public.uq_officers_username_lower;
DROP INDEX IF EXISTS public.idx_officers_role_active;

ALTER TABLE public.officers
  DROP CONSTRAINT IF EXISTS chk_officers_admin_role_sync,
  DROP COLUMN IF EXISTS updated_at,
  DROP COLUMN IF EXISTS preferred_language,
  DROP COLUMN IF EXISTS designation_id,
  DROP COLUMN IF EXISTS role_code;

COMMIT;
