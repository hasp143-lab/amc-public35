-- =============================================================================
-- 20261218_002_supporting_tables_and_triggers.up.sql
-- STATUS  : DRAFT v2 (ALIGNED TO REAL AUDIT OF wfwwjfmykuiwhezczrty)
--           STAGING ONLY — DO NOT EXECUTE ON PRODUCTION WITHOUT WRITTEN APPROVAL
-- ALIGNED :
--   • ALL foreign keys referencing public.officers(id), public.projects(id),
--     and public.documents(id) use BIGINT (matching audited PK types).
--   • New supporting tables use UUID PKs (isolated cleanly).
--   • protect_last_active_admin() checks COALESCE(role_code, role) case-insensitively
--     so the existing admin row is protected immediately even while role_code is NULL.
--   • All new business tables start EMPTY (clean start).
-- =============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- Shared trigger helpers (namespaced to avoid colliding with existing functions)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.amc_pms_set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.amc_pms_prevent_append_only_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'Table %.% is append-only. UPDATE and DELETE operations are prohibited.',
    TG_TABLE_SCHEMA, TG_TABLE_NAME
    USING ERRCODE = '42501';
END;
$$;

-- Last-Administrator protection trigger (DB-level enforcement)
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

-- -----------------------------------------------------------------------------
-- 1. Designations & Officer FK link
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.designations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title_si TEXT NOT NULL,
  title_en TEXT NOT NULL,
  role_code TEXT NOT NULL CHECK (
    role_code IN (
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
  can_approve BOOLEAN NOT NULL DEFAULT FALSE,
  can_recommend BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_schema = 'public' AND constraint_name = 'fk_officers_designation'
  ) THEN
    ALTER TABLE public.officers
      ADD CONSTRAINT fk_officers_designation
      FOREIGN KEY (designation_id) REFERENCES public.designations(id) ON DELETE SET NULL;
  END IF;
END $$;

DROP TRIGGER IF EXISTS trg_officers_protect_last_admin ON public.officers;
CREATE TRIGGER trg_officers_protect_last_admin
  BEFORE UPDATE OR DELETE ON public.officers
  FOR EACH ROW EXECUTE FUNCTION public.amc_pms_protect_last_active_admin();

-- -----------------------------------------------------------------------------
-- 2. Historical Tax Rates (SSCL / VAT)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tax_rate_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sscl_rate_percent NUMERIC(6,3) NOT NULL CHECK (sscl_rate_percent >= 0 AND sscl_rate_percent <= 100),
  vat_rate_percent NUMERIC(6,3) NOT NULL CHECK (vat_rate_percent >= 0 AND vat_rate_percent <= 100),
  effective_from DATE NOT NULL UNIQUE,
  notes TEXT NOT NULL DEFAULT '',
  created_by_officer_id BIGINT REFERENCES public.officers(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 3. Atomic Numbering Counters (TMP, DOC, Agreements, Vouchers)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.numbering_counters (
  counter_key TEXT PRIMARY KEY,
  financial_year TEXT NOT NULL,
  prefix TEXT NOT NULL,
  last_sequence INTEGER NOT NULL DEFAULT 0 CHECK (last_sequence >= 0),
  last_formatted_value TEXT NOT NULL DEFAULT '',
  initial_setup_done BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 4. Budget: Expenditure Heads, Allocations & Contracts
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.expenditure_heads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  parent_head_id UUID REFERENCES public.expenditure_heads(id) ON DELETE RESTRICT,
  notes TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.annual_budget_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  financial_year TEXT NOT NULL,
  expenditure_head_id UUID NOT NULL REFERENCES public.expenditure_heads(id) ON DELETE RESTRICT,
  initial_allocation_cents BIGINT NOT NULL DEFAULT 0 CHECK (initial_allocation_cents >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (financial_year, expenditure_head_id)
);

CREATE TABLE IF NOT EXISTS public.contracts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id BIGINT REFERENCES public.projects(id) ON DELETE SET NULL,
  project_number TEXT NOT NULL,
  project_name TEXT NOT NULL,
  expenditure_head_id UUID NOT NULL REFERENCES public.expenditure_heads(id) ON DELETE RESTRICT,
  financial_year TEXT NOT NULL,
  contractor_name TEXT NOT NULL,
  initial_allocation_cents BIGINT CHECK (initial_allocation_cents IS NULL OR initial_allocation_cents >= 0),
  contract_amount_cents BIGINT NOT NULL DEFAULT 0 CHECK (contract_amount_cents >= 0),
  contract_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'cancelled')),
  description TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.contract_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id UUID NOT NULL REFERENCES public.contracts(id) ON DELETE RESTRICT,
  financial_year TEXT NOT NULL,
  expenditure_head_id UUID NOT NULL REFERENCES public.expenditure_heads(id) ON DELETE RESTRICT,
  action_type TEXT NOT NULL CHECK (
    action_type IN (
      'REGISTERED',
      'AMOUNT_INCREASED',
      'AMOUNT_DECREASED',
      'CANCELLED',
      'REACTIVATED',
      'DETAILS_UPDATED'
    )
  ),
  previous_amount_cents BIGINT NOT NULL DEFAULT 0,
  new_amount_cents BIGINT NOT NULL DEFAULT 0,
  delta_commitment_cents BIGINT NOT NULL DEFAULT 0,
  effective_date DATE NOT NULL,
  reason TEXT NOT NULL,
  created_by_officer_id BIGINT REFERENCES public.officers(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 5. Agreements, Append-Only Amendments & Human-Verified Extractions
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.agreements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id BIGINT REFERENCES public.projects(id) ON DELETE SET NULL,
  contract_id UUID REFERENCES public.contracts(id) ON DELETE SET NULL,
  file_number TEXT NOT NULL UNIQUE,
  agreement_date DATE NOT NULL,
  financial_year TEXT NOT NULL,
  expenditure_head_id UUID NOT NULL REFERENCES public.expenditure_heads(id) ON DELETE RESTRICT,
  project_number TEXT NOT NULL,
  project_name TEXT NOT NULL,
  contractor_name TEXT NOT NULL,
  contractor_address TEXT NOT NULL DEFAULT '',
  contract_amount_cents BIGINT NOT NULL CHECK (contract_amount_cents >= 0),
  maintenance_period_months INTEGER CHECK (maintenance_period_months IS NULL OR maintenance_period_months >= 0),
  maintenance_period_days INTEGER CHECK (maintenance_period_days IS NULL OR maintenance_period_days >= 0),
  completion_period_months INTEGER CHECK (completion_period_months IS NULL OR completion_period_months >= 0),
  completion_period_days INTEGER CHECK (completion_period_days IS NULL OR completion_period_days >= 0),
  commissioner_name TEXT NOT NULL,
  commissioner_position TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'signed', 'amended', 'terminated')),
  signed_date DATE,
  signed_pdf_document_id BIGINT REFERENCES public.documents(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_by_officer_id BIGINT REFERENCES public.officers(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.agreement_amendments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agreement_id UUID NOT NULL REFERENCES public.agreements(id) ON DELETE RESTRICT,
  original_file_number TEXT NOT NULL,
  amendment_number TEXT NOT NULL,
  amendment_date DATE NOT NULL,
  amendment_time TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL,
  reason TEXT NOT NULL,
  previous_amount_cents BIGINT NOT NULL,
  revised_amount_cents BIGINT,
  revised_completion_months INTEGER,
  revised_completion_days INTEGER,
  revised_completion_date DATE,
  created_by_officer_id BIGINT REFERENCES public.officers(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.agreement_extractions (
  agreement_id UUID PRIMARY KEY REFERENCES public.agreements(id) ON DELETE CASCADE,
  project_id BIGINT REFERENCES public.projects(id) ON DELETE SET NULL,
  contractor_name TEXT NOT NULL DEFAULT '',
  work_name TEXT NOT NULL DEFAULT '',
  agreement_number TEXT NOT NULL DEFAULT '',
  agreement_date DATE,
  agreement_amount_cents BIGINT NOT NULL DEFAULT 0 CHECK (agreement_amount_cents >= 0),
  completion_due_date DATE,
  maintenance_period_months INTEGER NOT NULL DEFAULT 0,
  deposit_info TEXT NOT NULL DEFAULT '',
  retention_info TEXT NOT NULL DEFAULT '',
  other_details TEXT NOT NULL DEFAULT '',
  verified_by_human BOOLEAN NOT NULL DEFAULT FALSE,
  verified_by_officer_id BIGINT REFERENCES public.officers(id) ON DELETE SET NULL,
  verified_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 6. Public 35 Vouchers (General 35 H-022255) & Line Items
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vouchers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  voucher_number TEXT NOT NULL,
  voucher_date DATE NOT NULL,
  cheque_number TEXT NOT NULL DEFAULT '',
  cheque_date DATE,
  project_id BIGINT REFERENCES public.projects(id) ON DELETE SET NULL,
  project_number TEXT NOT NULL DEFAULT '',
  project_name TEXT NOT NULL DEFAULT '',
  vote_head TEXT NOT NULL DEFAULT '',
  object_code TEXT NOT NULL DEFAULT '',
  department TEXT NOT NULL DEFAULT '',
  station TEXT NOT NULL DEFAULT '',
  warrant_ref TEXT NOT NULL DEFAULT '',
  contractor_category TEXT NOT NULL CHECK (
    contractor_category IN ('community_society', 'contractor_institution', 'individual_contractor', 'supplier')
  ),
  contractor_name TEXT NOT NULL DEFAULT '',
  contractor_address TEXT NOT NULL DEFAULT '',
  contractor_reg_or_nic TEXT NOT NULL DEFAULT '',
  contractor_vat_reg TEXT NOT NULL DEFAULT '',
  payment_particulars TEXT NOT NULL DEFAULT '',
  gross_amount_cents BIGINT NOT NULL DEFAULT 0 CHECK (gross_amount_cents >= 0),
  enable_sscl BOOLEAN NOT NULL DEFAULT FALSE,
  enable_vat BOOLEAN NOT NULL DEFAULT FALSE,
  tax_basis TEXT NOT NULL DEFAULT 'direct_on_gross' CHECK (
    tax_basis IN ('direct_on_gross', 'vat_on_gross_plus_sscl')
  ),
  sscl_rate_percent NUMERIC(6,3),
  vat_rate_percent NUMERIC(6,3),
  tax_rate_effective_from DATE,
  retention_percent_input TEXT NOT NULL DEFAULT '',
  retention_amount_cents BIGINT NOT NULL DEFAULT 0 CHECK (retention_amount_cents >= 0),
  additional_withholdings JSONB NOT NULL DEFAULT '[]'::jsonb,
  other_deductions_cents BIGINT NOT NULL DEFAULT 0 CHECK (other_deductions_cents >= 0),
  other_deductions_label TEXT NOT NULL DEFAULT '',
  net_payable_cents BIGINT NOT NULL DEFAULT 0 CHECK (net_payable_cents >= 0),
  reverse_notes TEXT NOT NULL DEFAULT '',
  payee_receipt_name TEXT NOT NULL DEFAULT '',
  stamp_duty_note TEXT NOT NULL DEFAULT '',
  expenditure_head_id UUID REFERENCES public.expenditure_heads(id) ON DELETE RESTRICT,
  contract_id UUID REFERENCES public.contracts(id) ON DELETE SET NULL,
  agreement_id UUID REFERENCES public.agreements(id) ON DELETE SET NULL,
  financial_year TEXT,
  payment_status TEXT NOT NULL DEFAULT 'draft' CHECK (payment_status IN ('draft', 'paid', 'cancelled')),
  paid_date DATE,
  pdf_document_id BIGINT REFERENCES public.documents(id) ON DELETE SET NULL,
  created_by_officer_id BIGINT REFERENCES public.officers(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_vouchers_number_year
  ON public.vouchers (voucher_number, COALESCE(financial_year, ''));

CREATE INDEX IF NOT EXISTS idx_vouchers_project_status
  ON public.vouchers (project_id, payment_status);

CREATE INDEX IF NOT EXISTS idx_vouchers_head_year
  ON public.vouchers (expenditure_head_id, financial_year);

CREATE TABLE IF NOT EXISTS public.voucher_line_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  voucher_id UUID NOT NULL REFERENCES public.vouchers(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  date_or_ref TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  amount_cents BIGINT NOT NULL DEFAULT 0 CHECK (amount_cents >= 0),
  is_non_retainable BOOLEAN NOT NULL DEFAULT FALSE,
  is_tax_exempt BOOLEAN NOT NULL DEFAULT FALSE,
  is_main_particulars BOOLEAN NOT NULL DEFAULT FALSE
);

-- Append-only Budget Transactions Ledger
CREATE TABLE IF NOT EXISTS public.budget_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  financial_year TEXT NOT NULL,
  expenditure_head_id UUID NOT NULL REFERENCES public.expenditure_heads(id) ON DELETE RESTRICT,
  transaction_type TEXT NOT NULL CHECK (
    transaction_type IN (
      'INITIAL_ALLOCATION_SET',
      'ADDITIONAL_FUNDS',
      'TRANSFER_OUT',
      'TRANSFER_IN',
      'VOUCHER_PAYMENT',
      'VOUCHER_REVERSAL'
    )
  ),
  amount_cents BIGINT NOT NULL CHECK (amount_cents >= 0),
  tx_date DATE NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  voucher_id UUID REFERENCES public.vouchers(id) ON DELETE RESTRICT,
  voucher_number TEXT,
  contract_id UUID REFERENCES public.contracts(id) ON DELETE RESTRICT,
  transfer_id UUID,
  counterparty_head_id UUID REFERENCES public.expenditure_heads(id) ON DELETE RESTRICT,
  created_by_officer_id BIGINT REFERENCES public.officers(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_budget_tx_head_year
  ON public.budget_transactions (expenditure_head_id, financial_year, tx_date);

-- -----------------------------------------------------------------------------
-- 7. Payment Certificates (Bills & Release Voucher Tracking)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payment_certificates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id BIGINT NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  agreement_id UUID REFERENCES public.agreements(id) ON DELETE SET NULL,
  voucher_id UUID REFERENCES public.vouchers(id) ON DELETE SET NULL,
  document_id BIGINT REFERENCES public.documents(id) ON DELETE SET NULL,
  bill_type TEXT NOT NULL CHECK (bill_type IN ('interim', 'final')),
  bill_number TEXT NOT NULL DEFAULT '',
  bill_date DATE,
  bill_amount_cents BIGINT NOT NULL DEFAULT 0 CHECK (bill_amount_cents >= 0),
  technical_recommended_cents BIGINT NOT NULL DEFAULT 0 CHECK (technical_recommended_cents >= 0),
  deductions_cents BIGINT NOT NULL DEFAULT 0 CHECK (deductions_cents >= 0),
  deductions_reason TEXT NOT NULL DEFAULT '',
  retention_cents BIGINT NOT NULL DEFAULT 0 CHECK (retention_cents >= 0),
  previous_payments_cents BIGINT NOT NULL DEFAULT 0 CHECK (previous_payments_cents >= 0),
  recommended_payable_cents BIGINT NOT NULL DEFAULT 0 CHECK (recommended_payable_cents >= 0),
  remaining_balance_cents BIGINT NOT NULL DEFAULT 0,
  is_release_voucher BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'recommended', 'approved', 'paid', 'rejected')),
  created_by_officer_id BIGINT REFERENCES public.officers(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 8. Project Number History, Subject Clerk Transfer History & Routing
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.project_number_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id BIGINT NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  folder_number TEXT NOT NULL,
  number_type TEXT NOT NULL CHECK (number_type IN ('temporary', 'permanent_agreement')),
  reason TEXT NOT NULL,
  agreement_id UUID REFERENCES public.agreements(id) ON DELETE SET NULL,
  assigned_by_officer_id BIGINT REFERENCES public.officers(id) ON DELETE SET NULL,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.subject_clerk_assignment_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id BIGINT NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  folder_number_at_change TEXT NOT NULL,
  previous_subject_officer_id BIGINT REFERENCES public.officers(id) ON DELETE RESTRICT,
  new_subject_officer_id BIGINT NOT NULL REFERENCES public.officers(id) ON DELETE RESTRICT,
  effective_date DATE NOT NULL,
  reason TEXT NOT NULL CHECK (char_length(trim(reason)) > 0),
  change_type TEXT NOT NULL CHECK (change_type IN ('initial_assignment', 'transfer')),
  changed_by_officer_id BIGINT REFERENCES public.officers(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_clerk_history_project
  ON public.subject_clerk_assignment_history (project_id, effective_date DESC);

CREATE INDEX IF NOT EXISTS idx_clerk_history_new_officer
  ON public.subject_clerk_assignment_history (new_subject_officer_id);

CREATE TABLE IF NOT EXISTS public.routing_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id BIGINT NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  folder_number TEXT NOT NULL,
  document_id BIGINT NOT NULL REFERENCES public.documents(id) ON DELETE RESTRICT,
  document_reference TEXT NOT NULL,
  sender_officer_id BIGINT NOT NULL REFERENCES public.officers(id) ON DELETE RESTRICT,
  recipient_officer_id BIGINT NOT NULL REFERENCES public.officers(id) ON DELETE RESTRICT,
  recipient_designation_id UUID REFERENCES public.designations(id) ON DELETE SET NULL,
  reason_for_routing TEXT NOT NULL CHECK (char_length(trim(reason_for_routing)) > 0),
  action_type TEXT NOT NULL CHECK (
    action_type IN (
      'recommend_and_return',
      'approve_and_return',
      'reject_and_return',
      'return_for_correction',
      'provide_info_and_return',
      'forward_and_return'
    )
  ),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed')),
  outcome TEXT,
  comments TEXT NOT NULL DEFAULT '',
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  returned_to_subject_officer BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_routing_recipient_status
  ON public.routing_records (recipient_officer_id, status);

-- -----------------------------------------------------------------------------
-- 9. Progress Photos (Separate private bucket recommended: project_progress_photos)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.progress_photos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id BIGINT NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  document_id BIGINT REFERENCES public.documents(id) ON DELETE SET NULL,
  progress_date DATE NOT NULL,
  caption TEXT NOT NULL DEFAULT '',
  storage_bucket TEXT NOT NULL DEFAULT 'project_progress_photos',
  storage_path TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0),
  uploaded_by_officer_id BIGINT REFERENCES public.officers(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 10. Weekly Saturday Progress Entries, Notifications & Audit Logs
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.weekly_saturday_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id BIGINT NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  saturday_date DATE NOT NULL,
  completion_percent NUMERIC(5,2) NOT NULL CHECK (completion_percent >= 0 AND completion_percent <= 100),
  entered_by_officer_id BIGINT REFERENCES public.officers(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, saturday_date)
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category TEXT NOT NULL CHECK (
    category IN (
      'assignment',
      'document_routed',
      'recommendation',
      'approval',
      'returned',
      'correction',
      'message',
      'deadline'
    )
  ),
  urgency TEXT NOT NULL DEFAULT 'info' CHECK (
    urgency IN ('reminder_14d', 'reminder_7d', 'due_today', 'overdue', 'info')
  ),
  title_si TEXT NOT NULL,
  title_en TEXT NOT NULL,
  body_si TEXT NOT NULL,
  body_en TEXT NOT NULL,
  recipient_officer_id BIGINT REFERENCES public.officers(id) ON DELETE CASCADE,
  project_id BIGINT REFERENCES public.projects(id) ON DELETE SET NULL,
  document_id BIGINT REFERENCES public.documents(id) ON DELETE SET NULL,
  date_iso DATE NOT NULL DEFAULT CURRENT_DATE,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_officer_id BIGINT REFERENCES public.officers(id) ON DELETE SET NULL,
  entity_table TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- Apply updated_at and append-only immutability triggers
-- -----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_designations_updated_at ON public.designations;
CREATE TRIGGER trg_designations_updated_at BEFORE UPDATE ON public.designations FOR EACH ROW EXECUTE FUNCTION public.amc_pms_set_updated_at();

DROP TRIGGER IF EXISTS trg_expenditure_heads_updated_at ON public.expenditure_heads;
CREATE TRIGGER trg_expenditure_heads_updated_at BEFORE UPDATE ON public.expenditure_heads FOR EACH ROW EXECUTE FUNCTION public.amc_pms_set_updated_at();

DROP TRIGGER IF EXISTS trg_allocations_updated_at ON public.annual_budget_allocations;
CREATE TRIGGER trg_allocations_updated_at BEFORE UPDATE ON public.annual_budget_allocations FOR EACH ROW EXECUTE FUNCTION public.amc_pms_set_updated_at();

DROP TRIGGER IF EXISTS trg_contracts_updated_at ON public.contracts;
CREATE TRIGGER trg_contracts_updated_at BEFORE UPDATE ON public.contracts FOR EACH ROW EXECUTE FUNCTION public.amc_pms_set_updated_at();

DROP TRIGGER IF EXISTS trg_agreements_updated_at ON public.agreements;
CREATE TRIGGER trg_agreements_updated_at BEFORE UPDATE ON public.agreements FOR EACH ROW EXECUTE FUNCTION public.amc_pms_set_updated_at();

DROP TRIGGER IF EXISTS trg_vouchers_updated_at ON public.vouchers;
CREATE TRIGGER trg_vouchers_updated_at BEFORE UPDATE ON public.vouchers FOR EACH ROW EXECUTE FUNCTION public.amc_pms_set_updated_at();

DROP TRIGGER IF EXISTS trg_payment_certs_updated_at ON public.payment_certificates;
CREATE TRIGGER trg_payment_certs_updated_at BEFORE UPDATE ON public.payment_certificates FOR EACH ROW EXECUTE FUNCTION public.amc_pms_set_updated_at();

DROP TRIGGER IF EXISTS trg_weekly_saturday_updated_at ON public.weekly_saturday_entries;
CREATE TRIGGER trg_weekly_saturday_updated_at BEFORE UPDATE ON public.weekly_saturday_entries FOR EACH ROW EXECUTE FUNCTION public.amc_pms_set_updated_at();

-- Append-only enforcement
DROP TRIGGER IF EXISTS trg_project_number_history_immutable ON public.project_number_history;
CREATE TRIGGER trg_project_number_history_immutable BEFORE UPDATE OR DELETE ON public.project_number_history FOR EACH ROW EXECUTE FUNCTION public.amc_pms_prevent_append_only_mutation();

DROP TRIGGER IF EXISTS trg_clerk_history_immutable ON public.subject_clerk_assignment_history;
CREATE TRIGGER trg_clerk_history_immutable BEFORE UPDATE OR DELETE ON public.subject_clerk_assignment_history FOR EACH ROW EXECUTE FUNCTION public.amc_pms_prevent_append_only_mutation();

DROP TRIGGER IF EXISTS trg_budget_tx_immutable ON public.budget_transactions;
CREATE TRIGGER trg_budget_tx_immutable BEFORE UPDATE OR DELETE ON public.budget_transactions FOR EACH ROW EXECUTE FUNCTION public.amc_pms_prevent_append_only_mutation();

DROP TRIGGER IF EXISTS trg_contract_history_immutable ON public.contract_history;
CREATE TRIGGER trg_contract_history_immutable BEFORE UPDATE OR DELETE ON public.contract_history FOR EACH ROW EXECUTE FUNCTION public.amc_pms_prevent_append_only_mutation();

DROP TRIGGER IF EXISTS trg_agreement_amendments_immutable ON public.agreement_amendments;
CREATE TRIGGER trg_agreement_amendments_immutable BEFORE UPDATE OR DELETE ON public.agreement_amendments FOR EACH ROW EXECUTE FUNCTION public.amc_pms_prevent_append_only_mutation();

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_immutable BEFORE UPDATE OR DELETE ON public.audit_logs FOR EACH ROW EXECUTE FUNCTION public.amc_pms_prevent_append_only_mutation();

-- -----------------------------------------------------------------------------
-- 11. Voucher Tax Snapshots, Append-Only Document Events & System Settings
--     (Completes parity with UnifiedPmsState & General 35/Agreement settings)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.voucher_tax_snapshots (
  voucher_id UUID PRIMARY KEY REFERENCES public.vouchers(id) ON DELETE CASCADE,
  voucher_date DATE NOT NULL,
  sscl_rate_percent NUMERIC(6,3) NOT NULL CHECK (sscl_rate_percent >= 0 AND sscl_rate_percent <= 100),
  vat_rate_percent NUMERIC(6,3) NOT NULL CHECK (vat_rate_percent >= 0 AND vat_rate_percent <= 100),
  effective_from DATE NOT NULL,
  captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.document_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id BIGINT NOT NULL,
  project_id BIGINT NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL CHECK (
    event_type IN (
      'UPLOADED_DRAFT',
      'UPLOADED_SAVED',
      'PROMOTED_TO_SAVED',
      'REPLACED_PDF',
      'ROUTED',
      'ROUTING_COMPLETED',
      'CANCELLED',
      'DELETED_DRAFT'
    )
  ),
  document_code TEXT,
  previous_file_path TEXT,
  new_file_path TEXT,
  previous_sha256 TEXT,
  new_sha256 TEXT,
  reason TEXT NOT NULL DEFAULT '',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  actor_officer_id BIGINT REFERENCES public.officers(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_document_events_doc
  ON public.document_events (document_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_document_events_project
  ON public.document_events (project_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_document_events_immutable ON public.document_events;
CREATE TRIGGER trg_document_events_immutable BEFORE UPDATE OR DELETE ON public.document_events FOR EACH ROW EXECUTE FUNCTION public.amc_pms_prevent_append_only_mutation();

-- Keeps General 35 layout config, commissioner defaults, agreement numbering prefix,
-- and council metadata inside Supabase (Single Source of Truth; zero business localStorage).
CREATE TABLE IF NOT EXISTS public.system_settings (
  setting_key TEXT PRIMARY KEY,
  setting_value JSONB NOT NULL DEFAULT '{}'::jsonb,
  description TEXT NOT NULL DEFAULT '',
  updated_by_officer_id BIGINT REFERENCES public.officers(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_system_settings_updated_at ON public.system_settings;
CREATE TRIGGER trg_system_settings_updated_at BEFORE UPDATE ON public.system_settings FOR EACH ROW EXECUTE FUNCTION public.amc_pms_set_updated_at();

-- -----------------------------------------------------------------------------
-- 12. Deferred Cross-Table Foreign Keys & Supporting Indexes
--     (Enforces referential integrity across 001 extended columns & 002 tables)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = 'public' AND constraint_name = 'fk_projects_expenditure_head') THEN
    ALTER TABLE public.projects ADD CONSTRAINT fk_projects_expenditure_head FOREIGN KEY (expenditure_head_id) REFERENCES public.expenditure_heads(id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = 'public' AND constraint_name = 'fk_projects_contract') THEN
    ALTER TABLE public.projects ADD CONSTRAINT fk_projects_contract FOREIGN KEY (contract_id) REFERENCES public.contracts(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = 'public' AND constraint_name = 'fk_projects_agreement') THEN
    ALTER TABLE public.projects ADD CONSTRAINT fk_projects_agreement FOREIGN KEY (agreement_id) REFERENCES public.agreements(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = 'public' AND constraint_name = 'fk_projects_closure_release_doc') THEN
    ALTER TABLE public.projects ADD CONSTRAINT fk_projects_closure_release_doc FOREIGN KEY (closure_release_voucher_doc_id) REFERENCES public.documents(id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = 'public' AND constraint_name = 'fk_documents_linked_agreement') THEN
    ALTER TABLE public.documents ADD CONSTRAINT fk_documents_linked_agreement FOREIGN KEY (linked_agreement_id) REFERENCES public.agreements(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = 'public' AND constraint_name = 'fk_documents_linked_voucher') THEN
    ALTER TABLE public.documents ADD CONSTRAINT fk_documents_linked_voucher FOREIGN KEY (linked_voucher_id) REFERENCES public.vouchers(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_budget_tx_transfer_id
  ON public.budget_transactions (transfer_id)
  WHERE transfer_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_budget_tx_voucher_id
  ON public.budget_transactions (voucher_id)
  WHERE voucher_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_budget_tx_contract_id
  ON public.budget_transactions (contract_id)
  WHERE contract_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_agreements_project_id
  ON public.agreements (project_id)
  WHERE project_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_agreements_signed_pdf_doc
  ON public.agreements (signed_pdf_document_id)
  WHERE signed_pdf_document_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_vouchers_pdf_doc
  ON public.vouchers (pdf_document_id)
  WHERE pdf_document_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_routing_document_id
  ON public.routing_records (document_id);

CREATE INDEX IF NOT EXISTS idx_payment_certs_document_id
  ON public.payment_certificates (document_id)
  WHERE document_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_recipient_unread
  ON public.notifications (recipient_officer_id, is_read, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_entity
  ON public.audit_logs (entity_table, entity_id, created_at DESC);

COMMIT;
