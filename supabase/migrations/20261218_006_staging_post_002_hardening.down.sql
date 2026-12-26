-- =============================================================================
-- 20261218_006_staging_post_002_hardening.down.sql
-- STATUS  : ROLLBACK SCRIPT v3 — STAGING ONLY
-- =============================================================================

BEGIN;

DROP INDEX IF EXISTS public.idx_progress_photos_project_date;
DROP INDEX IF EXISTS public.idx_payment_certs_project_status;
DROP INDEX IF EXISTS public.idx_agreements_head_year;
DROP INDEX IF EXISTS public.idx_contracts_head_year;
DROP INDEX IF EXISTS public.idx_contracts_project_id;
DROP INDEX IF EXISTS public.idx_vouchers_agreement_id;
DROP INDEX IF EXISTS public.idx_vouchers_contract_id;

ALTER TABLE public.agreement_amendments
  DROP CONSTRAINT IF EXISTS chk_agreement_amendments_revised_non_neg,
  DROP CONSTRAINT IF EXISTS chk_agreement_amendments_non_empty;

ALTER TABLE public.vouchers
  DROP CONSTRAINT IF EXISTS chk_vouchers_paid_fields,
  DROP CONSTRAINT IF EXISTS chk_vouchers_number_non_empty;

ALTER TABLE public.documents
  DROP CONSTRAINT IF EXISTS chk_documents_bucket;

ALTER TABLE public.progress_photos
  DROP CONSTRAINT IF EXISTS chk_progress_photos_storage_path,
  DROP CONSTRAINT IF EXISTS chk_progress_photos_size_limit,
  DROP CONSTRAINT IF EXISTS chk_progress_photos_bucket;

DROP INDEX IF EXISTS public.uq_budget_tx_voucher_reversal;
DROP INDEX IF EXISTS public.uq_budget_tx_voucher_payment;
DROP INDEX IF EXISTS public.uq_agreement_amendments_num;

-- Restore 002 definition of amc_pms_protect_last_active_admin() (do NOT drop while trg_officers_protect_last_admin exists)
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
  old_is_admin := lower(trim(COALESCE(OLD.role_code, OLD.role, ''))) = 'admin';

  IF TG_OP = 'DELETE' THEN
    IF old_is_admin AND OLD.is_active = TRUE THEN
      SELECT count(*) INTO remaining_admins
      FROM public.officers
      WHERE lower(trim(COALESCE(role_code, role, ''))) = 'admin'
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
    new_is_admin := lower(trim(COALESCE(NEW.role_code, NEW.role, ''))) = 'admin';
    IF old_is_admin AND OLD.is_active = TRUE
       AND (NOT new_is_admin OR NEW.is_active = FALSE) THEN
      SELECT count(*) INTO remaining_admins
      FROM public.officers
      WHERE lower(trim(COALESCE(role_code, role, ''))) = 'admin'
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

DROP TRIGGER IF EXISTS trg_officers_guard_mutation ON public.officers;
DROP FUNCTION IF EXISTS public.amc_pms_guard_officers_mutation();

DROP TRIGGER IF EXISTS trg_agreement_extractions_updated_at ON public.agreement_extractions;
DROP TRIGGER IF EXISTS trg_tax_rate_history_immutable ON public.tax_rate_history;

COMMIT;
