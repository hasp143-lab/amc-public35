-- =============================================================================
-- 20261218_006_staging_post_002_hardening.up.sql
-- STATUS  : HARDENED v3 — FORWARD-ONLY REPAIR & HARDENING MIGRATION (STAGING + PRODUCTION SAFE)
-- PURPOSE : Applies schema-level hardening for tables created in migrations
--           20261218_001 and 20261218_002 WITHOUT altering already-executed
--           migration files 000, 001, 002, 003, or 004 v4.
--   1. Attaches append-only immutability trigger on `public.tax_rate_history`
--      and automatic `updated_at` trigger on `public.agreement_extractions`
--      (both were omitted in 002).
--   2. Adds `amc_pms_guard_officers_mutation()` trigger on `public.officers`
--      so `role` and `role_code` are normalized (`''` -> NULL), validated for
--      strict cross-field consistency (no conflicting role vs role_code),
--      `can_upload` stays TRUE for admins, `updated_at` is maintained on updates,
--      active `designation_id` is verified at the DB layer, and forward-patches
--      `amc_pms_protect_last_active_admin()` (from 002) so empty-string
--      `role_code` (`''`) falls back cleanly to `role`.
--   3. Enforces per-agreement normalized uniqueness on `agreement_amendments`
--      (`uq_agreement_amendments_num`) and single payment/reversal ledger rows
--      per `voucher_id` (`uq_budget_tx_voucher_payment`, `uq_budget_tx_voucher_reversal`).
--   4. Adds storage bucket, path & size CHECK constraints on `progress_photos`
--      and `documents`, voucher non-empty/paid-field invariants, plus non-empty
--      and non-negative CHECK constraints on `agreement_amendments`.
--   5. Adds missing query performance indexes on `contracts`, `vouchers`,
--      `agreements`, `payment_certificates`, and `progress_photos`.
-- =============================================================================

BEGIN;

-- 1. Enforce append-only immutability on tax_rate_history & updated_at on agreement_extractions
DROP TRIGGER IF EXISTS trg_tax_rate_history_immutable ON public.tax_rate_history;
CREATE TRIGGER trg_tax_rate_history_immutable
  BEFORE UPDATE OR DELETE ON public.tax_rate_history
  FOR EACH ROW
  EXECUTE FUNCTION public.amc_pms_prevent_append_only_mutation();

DROP TRIGGER IF EXISTS trg_agreement_extractions_updated_at ON public.agreement_extractions;
CREATE TRIGGER trg_agreement_extractions_updated_at
  BEFORE UPDATE ON public.agreement_extractions
  FOR EACH ROW
  EXECUTE FUNCTION public.amc_pms_set_updated_at();

-- 2. Normalize officers.role/role_code, enforce role<->role_code consistency,
--    verify active designation_id on INSERT/UPDATE, and forward-patch
--    amc_pms_protect_last_active_admin() for empty-string role_code fallback
CREATE OR REPLACE FUNCTION public.amc_pms_guard_officers_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.role := CASE
    WHEN NEW.role IS NULL THEN 'officer'
    ELSE lower(trim(NEW.role))
  END;
  NEW.role_code := NULLIF(lower(trim(NEW.role_code)), '');

  IF NEW.role NOT IN (
    'admin',
    'officer',
    'subject_officer',
    'technical_officer',
    'assistant_technical_officer',
    'municipal_engineer',
    'accountant',
    'commissioner',
    'mayor',
    'planning_officer',
    'viewer'
  ) THEN
    RAISE EXCEPTION 'Invalid officer role %.', NEW.role
      USING ERRCODE = '22023';
  END IF;

  IF NEW.role_code IS NOT NULL AND NEW.role_code NOT IN (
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
  ) THEN
    RAISE EXCEPTION 'Invalid officer role_code %.', NEW.role_code
      USING ERRCODE = '22023';
  END IF;

  IF NEW.role_code IS NOT NULL AND ((NEW.role = 'admin') <> (NEW.role_code = 'admin')) THEN
    RAISE EXCEPTION 'Officer role (%) and role_code (%) mismatch on admin privilege.', NEW.role, NEW.role_code
      USING ERRCODE = '23514';
  END IF;

  IF NEW.role NOT IN ('admin', 'officer') AND NEW.role_code IS NOT NULL AND NEW.role_code IS DISTINCT FROM NEW.role THEN
    RAISE EXCEPTION 'Conflicting officer role (%) and role_code (%).', NEW.role, NEW.role_code
      USING ERRCODE = '23514';
  END IF;

  IF NEW.role = 'admin' THEN
    NEW.can_upload := TRUE;
  END IF;

  IF NEW.designation_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.designation_id IS DISTINCT FROM OLD.designation_id) THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.designations d
      WHERE d.id = NEW.designation_id AND d.is_active = TRUE
    ) THEN
      RAISE EXCEPTION 'designation_id not found or inactive.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    NEW.updated_at := NOW();
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_officers_guard_mutation ON public.officers;
CREATE TRIGGER trg_officers_guard_mutation
  BEFORE INSERT OR UPDATE ON public.officers
  FOR EACH ROW
  EXECUTE FUNCTION public.amc_pms_guard_officers_mutation();

REVOKE ALL ON FUNCTION public.amc_pms_guard_officers_mutation() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.amc_pms_guard_officers_mutation() TO service_role;

CREATE OR REPLACE FUNCTION public.amc_pms_protect_last_active_admin()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  remaining_admins INTEGER;
  old_is_admin BOOLEAN;
  new_is_admin BOOLEAN;
BEGIN
  old_is_admin := COALESCE(NULLIF(lower(trim(OLD.role_code)), ''), NULLIF(lower(trim(OLD.role)), ''), '') = 'admin';

  IF TG_OP = 'DELETE' THEN
    IF old_is_admin AND OLD.is_active = TRUE THEN
      SELECT count(*) INTO remaining_admins
      FROM public.officers
      WHERE COALESCE(NULLIF(lower(trim(role_code)), ''), NULLIF(lower(trim(role)), ''), '') = 'admin'
        AND is_active = TRUE
        AND id <> OLD.id;
      IF remaining_admins = 0 THEN
        RAISE EXCEPTION 'Cannot delete the last active administrator account.'
          USING ERRCODE = '23514';
      END IF;
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    new_is_admin := COALESCE(NULLIF(lower(trim(NEW.role_code)), ''), NULLIF(lower(trim(NEW.role)), ''), '') = 'admin';
    IF old_is_admin AND OLD.is_active = TRUE
       AND (NOT new_is_admin OR NEW.is_active = FALSE) THEN
      SELECT count(*) INTO remaining_admins
      FROM public.officers
      WHERE COALESCE(NULLIF(lower(trim(role_code)), ''), NULLIF(lower(trim(role)), ''), '') = 'admin'
        AND is_active = TRUE
        AND id <> OLD.id;
      IF remaining_admins = 0 THEN
        RAISE EXCEPTION 'Cannot deactivate or demote the last active administrator account.'
          USING ERRCODE = '23514';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.amc_pms_protect_last_active_admin() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.amc_pms_protect_last_active_admin() TO service_role;

-- 3. Case-insensitive uniqueness of amendment_number within each agreement &
--    single VOUCHER_PAYMENT / VOUCHER_REVERSAL per voucher_id in budget_transactions
CREATE UNIQUE INDEX IF NOT EXISTS uq_agreement_amendments_num
  ON public.agreement_amendments (agreement_id, lower(trim(amendment_number)));

CREATE UNIQUE INDEX IF NOT EXISTS uq_budget_tx_voucher_payment
  ON public.budget_transactions (voucher_id)
  WHERE transaction_type = 'VOUCHER_PAYMENT' AND voucher_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_budget_tx_voucher_reversal
  ON public.budget_transactions (voucher_id)
  WHERE transaction_type = 'VOUCHER_REVERSAL' AND voucher_id IS NOT NULL;

-- 4. Bucket, Storage Path, Size, Voucher & Amendment CHECK constraints (idempotent)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_schema = 'public' AND constraint_name = 'chk_progress_photos_bucket'
  ) THEN
    ALTER TABLE public.progress_photos
      ADD CONSTRAINT chk_progress_photos_bucket
      CHECK (storage_bucket = 'project_progress_photos');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_schema = 'public' AND constraint_name = 'chk_progress_photos_size_limit'
  ) THEN
    ALTER TABLE public.progress_photos
      ADD CONSTRAINT chk_progress_photos_size_limit
      CHECK (file_size_bytes > 0 AND file_size_bytes <= 10485760);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_schema = 'public' AND constraint_name = 'chk_progress_photos_storage_path'
  ) THEN
    ALTER TABLE public.progress_photos
      ADD CONSTRAINT chk_progress_photos_storage_path
      CHECK (
        storage_path ~ '^projects/[1-9][0-9]{0,18}/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}\.(jpg|jpeg|png|webp|JPG|JPEG|PNG|WEBP)$'
        AND split_part(storage_path, '/', 2) = project_id::text
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_schema = 'public' AND constraint_name = 'chk_documents_bucket'
  ) THEN
    ALTER TABLE public.documents
      ADD CONSTRAINT chk_documents_bucket
      CHECK (storage_bucket IN ('project_documents', 'general_voucher_pdfs'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_schema = 'public' AND constraint_name = 'chk_vouchers_number_non_empty'
  ) THEN
    ALTER TABLE public.vouchers
      ADD CONSTRAINT chk_vouchers_number_non_empty
      CHECK (char_length(trim(voucher_number)) > 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_schema = 'public' AND constraint_name = 'chk_vouchers_paid_fields'
  ) THEN
    ALTER TABLE public.vouchers
      ADD CONSTRAINT chk_vouchers_paid_fields
      CHECK (
        payment_status <> 'paid'
        OR (
          paid_date IS NOT NULL
          AND expenditure_head_id IS NOT NULL
          AND char_length(trim(COALESCE(financial_year, ''))) > 0
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_schema = 'public' AND constraint_name = 'chk_agreement_amendments_non_empty'
  ) THEN
    ALTER TABLE public.agreement_amendments
      ADD CONSTRAINT chk_agreement_amendments_non_empty
      CHECK (
        char_length(trim(amendment_number)) > 0
        AND char_length(trim(description)) > 0
        AND char_length(trim(reason)) > 0
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_schema = 'public' AND constraint_name = 'chk_agreement_amendments_revised_non_neg'
  ) THEN
    ALTER TABLE public.agreement_amendments
      ADD CONSTRAINT chk_agreement_amendments_revised_non_neg
      CHECK (
        (revised_amount_cents IS NULL OR revised_amount_cents >= 0)
        AND (revised_completion_months IS NULL OR revised_completion_months >= 0)
        AND (revised_completion_days IS NULL OR revised_completion_days >= 0)
      );
  END IF;
END $$;

-- 5. Supporting lookup indexes for contracts, vouchers, agreements, payment_certificates & progress_photos
CREATE INDEX IF NOT EXISTS idx_vouchers_contract_id
  ON public.vouchers (contract_id)
  WHERE contract_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_vouchers_agreement_id
  ON public.vouchers (agreement_id)
  WHERE agreement_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_contracts_project_id
  ON public.contracts (project_id)
  WHERE project_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_contracts_head_year
  ON public.contracts (expenditure_head_id, financial_year);

CREATE INDEX IF NOT EXISTS idx_agreements_head_year
  ON public.agreements (expenditure_head_id, financial_year);

CREATE INDEX IF NOT EXISTS idx_payment_certs_project_status
  ON public.payment_certificates (project_id, status);

CREATE INDEX IF NOT EXISTS idx_progress_photos_project_date
  ON public.progress_photos (project_id, progress_date DESC);

COMMIT;
