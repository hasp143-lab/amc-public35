-- =============================================================================
-- 20261218_001_extend_existing_core_tables.up.sql
-- STATUS  : DRAFT v2 (ALIGNED TO REAL AUDIT OF wfwwjfmykuiwhezczrty)
--           STAGING ONLY — DO NOT EXECUTE ON PRODUCTION WITHOUT WRITTEN APPROVAL
-- ALIGNED :
--   • officers.id, projects.id, documents.id are BIGINT (NOT UUID).
--   • officers already has: id, username, full_name, role, created_at,
--     auth_user_id (uuid unique), is_active (bool), can_upload (bool).
--   • projects already has: id, project_number, project_name, year, location,
--     estimated_amount, status, created_at, description, updated_at,
--     archived_at, archived_by (bigint).
--   • documents already has: id, project_id (bigint), document_name, file_path,
--     created_at, officer_id (bigint), document_type, description, updated_at,
--     file_name, file_size (bigint), mime_type.
-- SAFETY  : Additive ONLY (ADD COLUMN IF NOT EXISTS). Zero duplicate columns,
--           zero duplicate tables, zero overwrites or deletions of existing rows.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Extend existing `public.officers` (reuse id, role, auth_user_id, is_active, can_upload)
-- -----------------------------------------------------------------------------
ALTER TABLE public.officers
  ADD COLUMN IF NOT EXISTS role_code TEXT CHECK (
    role_code IS NULL OR role_code IN (
      'admin',
      'subject_officer',
      'technical_officer',
      'assistant_technical_officer',
      'municipal_engineer',
      'accountant',
      'commissioner',
      'mayor',
      'planning_officer',
      'viewer'
    )
  ),
  ADD COLUMN IF NOT EXISTS designation_id UUID,
  ADD COLUMN IF NOT EXISTS preferred_language TEXT NOT NULL DEFAULT 'si' CHECK (preferred_language IN ('si', 'en')),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- Prevent split-brain admin privileges if role_code is set on any officer row
-- (existing Production row with role='admin', role_code=NULL passes safely).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_schema = 'public' AND constraint_name = 'chk_officers_admin_role_sync'
  ) THEN
    ALTER TABLE public.officers
      ADD CONSTRAINT chk_officers_admin_role_sync
      CHECK (role_code IS NULL OR ((role_code = 'admin') = (lower(trim(role)) = 'admin')));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_officers_role_active
  ON public.officers (role_code, is_active);

-- Audited Production `officers` has NO UNIQUE constraint on `username` (only auth_user_id is UNIQUE).
-- Exclude NULL, empty string, and legacy DEFAULT '-' placeholder so existing rows never break.
CREATE UNIQUE INDEX IF NOT EXISTS uq_officers_username_lower
  ON public.officers (lower(trim(username)))
  WHERE username IS NOT NULL AND trim(username) NOT IN ('', '-');

-- -----------------------------------------------------------------------------
-- 2. Extend existing `public.projects` (reuse id, project_number, project_name,
--    year, location, estimated_amount, status, description, updated_at, archived_*)
-- -----------------------------------------------------------------------------
ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS active_folder_number TEXT,
  ADD COLUMN IF NOT EXISTS temporary_folder_number TEXT,
  ADD COLUMN IF NOT EXISTS permanent_agreement_number TEXT,
  ADD COLUMN IF NOT EXISTS financial_year TEXT,
  ADD COLUMN IF NOT EXISTS expenditure_head_id UUID,
  ADD COLUMN IF NOT EXISTS contract_id UUID,
  ADD COLUMN IF NOT EXISTS agreement_id UUID,
  ADD COLUMN IF NOT EXISTS assigned_to_officer_id BIGINT REFERENCES public.officers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS assigned_ato_officer_id BIGINT REFERENCES public.officers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS subject_clerk_id BIGINT REFERENCES public.officers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS pms_status TEXT NOT NULL DEFAULT 'active' CHECK (
    pms_status IN ('active', 'delayed', 'completed', 'closed')
  ),
  ADD COLUMN IF NOT EXISTS agreement_amount_cents BIGINT CHECK (agreement_amount_cents IS NULL OR agreement_amount_cents >= 0),
  ADD COLUMN IF NOT EXISTS agreement_date DATE,
  ADD COLUMN IF NOT EXISTS completion_due_date DATE,
  ADD COLUMN IF NOT EXISTS maintenance_period_months INTEGER CHECK (maintenance_period_months IS NULL OR maintenance_period_months >= 0),
  ADD COLUMN IF NOT EXISTS maintenance_end_date DATE,
  ADD COLUMN IF NOT EXISTS physical_progress_percent NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (
    physical_progress_percent >= 0 AND physical_progress_percent <= 100
  ),
  ADD COLUMN IF NOT EXISTS manual_financial_progress_cents BIGINT CHECK (
    manual_financial_progress_cents IS NULL OR manual_financial_progress_cents >= 0
  ),
  ADD COLUMN IF NOT EXISTS closure_release_voucher_doc_id BIGINT,
  ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS closed_by_officer_id BIGINT REFERENCES public.officers(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_projects_active_folder_number
  ON public.projects (active_folder_number)
  WHERE active_folder_number IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_projects_temporary_folder_number
  ON public.projects (temporary_folder_number)
  WHERE temporary_folder_number IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_projects_subject_clerk
  ON public.projects (subject_clerk_id);

CREATE INDEX IF NOT EXISTS idx_projects_to_ato
  ON public.projects (assigned_to_officer_id, assigned_ato_officer_id);

CREATE INDEX IF NOT EXISTS idx_projects_financial_year_status
  ON public.projects (financial_year, pms_status);

-- -----------------------------------------------------------------------------
-- 3. Extend existing `public.documents` (reuse id, project_id, document_name,
--    file_path, officer_id, document_type, description, file_name, file_size,
--    mime_type, created_at, updated_at)
-- -----------------------------------------------------------------------------
ALTER TABLE public.documents
  ADD COLUMN IF NOT EXISTS folder_number_at_save TEXT,
  ADD COLUMN IF NOT EXISTS section TEXT CHECK (
    section IS NULL OR section IN (
      'letters',
      'estimates',
      'fsc',
      'agreement',
      'vouchers',
      'progress',
      'bills',
      'completion',
      'deposits'
    )
  ),
  ADD COLUMN IF NOT EXISTS document_sequence INTEGER CHECK (document_sequence IS NULL OR document_sequence > 0),
  ADD COLUMN IF NOT EXISTS document_code TEXT,
  ADD COLUMN IF NOT EXISTS doc_status TEXT NOT NULL DEFAULT 'draft' CHECK (
    doc_status IN (
      'draft',
      'saved',
      'routed',
      'returned_for_correction',
      'recommended',
      'approved',
      'rejected',
      'cancelled'
    )
  ),
  ADD COLUMN IF NOT EXISTS saved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS linked_agreement_id UUID,
  ADD COLUMN IF NOT EXISTS linked_voucher_id UUID,
  ADD COLUMN IF NOT EXISTS storage_bucket TEXT NOT NULL DEFAULT 'project_documents',
  ADD COLUMN IF NOT EXISTS sha256_checksum TEXT,
  ADD COLUMN IF NOT EXISTS estimated_page_count INTEGER NOT NULL DEFAULT 1 CHECK (estimated_page_count >= 1),
  ADD COLUMN IF NOT EXISTS is_release_voucher BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS cancel_reason TEXT,
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE UNIQUE INDEX IF NOT EXISTS uq_documents_project_sequence
  ON public.documents (project_id, document_sequence)
  WHERE document_sequence IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_documents_project_section
  ON public.documents (project_id, section, doc_status);

COMMIT;
