-- =============================================================================
-- 20261218_003_rls_policies_and_atomic_rpcs.up.sql
-- STATUS  : HARDENED v3 (STAGING ONLY — DO NOT EXECUTE ON PRODUCTION WITHOUT APPROVAL)
-- CRITICAL ALIGNMENTS:
--   1. Does NOT overwrite existing SECURITY DEFINER functions:
--      public.is_active_officer(), public.is_admin(),
--      public.can_upload_documents(), public.project_file_allowed()
--   2. Reuses public.is_active_officer() and public.is_admin() directly.
--   3. All NEW helper/guard functions use `amc_pms_*` prefix and BIGINT IDs.
--   4. Does NOT drop or duplicate existing DMS RLS policies.
--   5. ZERO broad `FOR ALL` RLS policies — every table uses explicit
--      SELECT / INSERT / UPDATE (and DELETE only on draft voucher_line_items).
--   6. Field-level, status-transition, and immutability guard triggers prevent
--      bypassing RPC audit/ledger/closure gates via direct REST DML.
--   7. `next_sequence_code`, `transfer_budget_funds`, `transfer_project_subject_clerk`,
--      `close_project_with_release_gate`, and `v_budget_head_balances` hardened.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. NEW Namespaced Helper Functions (BIGINT IDs; NEVER overwrite existing helpers)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.amc_pms_current_officer_id()
RETURNS BIGINT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT o.id
  FROM public.officers o
  WHERE o.auth_user_id = auth.uid()
    AND o.is_active = TRUE
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.amc_pms_is_active_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  -- Existing public.is_admin() checks auth_user_id = auth.uid() AND role = 'admin'
  -- without checking is_active. Compose with public.is_active_officer() defensively
  -- without modifying either existing Production function.
  SELECT public.is_active_officer() AND public.is_admin();
$$;

CREATE OR REPLACE FUNCTION public.amc_pms_current_officer_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    NULLIF(lower(trim(o.role_code)), ''),
    NULLIF(lower(trim(o.role)), ''),
    ''
  )
  FROM public.officers o
  WHERE o.auth_user_id = auth.uid()
    AND o.is_active = TRUE
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.amc_pms_is_assigned_subject_clerk(target_project_id BIGINT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.projects p
    WHERE p.id = target_project_id
      AND p.subject_clerk_id = public.amc_pms_current_officer_id()
      AND public.amc_pms_current_officer_role() = 'subject_officer'
  );
$$;

CREATE OR REPLACE FUNCTION public.amc_pms_is_assigned_technical_officer(target_project_id BIGINT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.projects p
    WHERE p.id = target_project_id
      AND (
        p.assigned_to_officer_id = public.amc_pms_current_officer_id()
        OR p.assigned_ato_officer_id = public.amc_pms_current_officer_id()
      )
      AND public.amc_pms_current_officer_role() IN ('technical_officer', 'assistant_technical_officer')
  );
$$;

-- -----------------------------------------------------------------------------
-- 2. Enable RLS on all NEW supporting tables (existing tables stay RLS-enabled)
-- -----------------------------------------------------------------------------
ALTER TABLE public.designations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tax_rate_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.numbering_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenditure_heads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.annual_budget_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contracts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contract_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agreements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agreement_amendments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agreement_extractions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vouchers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voucher_line_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.budget_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_certificates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_number_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subject_clerk_assignment_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.routing_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.progress_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.weekly_saturday_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voucher_tax_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- 3. Minimal Additive Policy & Field-Level Guard on `public.projects`
--    • Existing `projects_select_active_officers` & `documents_select_active_officers`
--      remain UNTOUCHED.
--    • Existing `projects_insert_admin` & `projects_update_admin` remain UNTOUCHED.
--    • Assigned Subject Clerks & TO/ATO can update ONLY non-archived, non-closed
--      assigned projects, strictly within positive column allowlists.
--    • Even active Admins cannot set pms_status = 'closed' via direct REST UPDATE
--      (must use close_project_with_release_gate() to enforce the release voucher gate).
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS amc_pms_projects_update_scoped ON public.projects;
CREATE POLICY amc_pms_projects_update_scoped
  ON public.projects FOR UPDATE
  TO authenticated
  USING (
    archived_at IS NULL
    AND pms_status <> 'closed'
    AND (
      public.amc_pms_is_assigned_subject_clerk(id)
      OR public.amc_pms_is_assigned_technical_officer(id)
    )
  )
  WITH CHECK (
    archived_at IS NULL
    AND pms_status <> 'closed'
    AND (
      public.amc_pms_is_assigned_subject_clerk(id)
      OR public.amc_pms_is_assigned_technical_officer(id)
    )
  );

-- SECURITY INVOKER so `current_user` stays 'authenticated' on direct REST DML
-- while trusted SECURITY DEFINER RPCs run as table owner.
CREATE OR REPLACE FUNCTION public.amc_pms_guard_projects_scoped_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_subject_clerk_allowed_cols CONSTANT TEXT[] := ARRAY[
    'project_name',
    'year',
    'location',
    'description',
    'financial_year',
    'expenditure_head_id',
    'contract_id',
    'agreement_id',
    'pms_status',
    'agreement_amount_cents',
    'agreement_date',
    'completion_due_date',
    'maintenance_period_months',
    'maintenance_end_date',
    'manual_financial_progress_cents',
    'updated_at'
  ];
  v_to_allowed_cols CONSTANT TEXT[] := ARRAY[
    'physical_progress_percent',
    'pms_status',
    'updated_at'
  ];
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF OLD.pms_status IS DISTINCT FROM 'closed' AND NEW.pms_status = 'closed' THEN
    RAISE EXCEPTION 'Forbidden: Use close_project_with_release_gate() to close a project.'
      USING ERRCODE = '42501';
  END IF;

  IF public.amc_pms_is_active_admin() THEN
    RETURN NEW;
  END IF;

  IF OLD.archived_at IS NOT NULL OR OLD.pms_status = 'closed' THEN
    RAISE EXCEPTION 'Forbidden: Archived or closed projects cannot be modified directly.' USING ERRCODE = '42501';
  END IF;

  IF public.amc_pms_is_assigned_subject_clerk(OLD.id) THEN
    IF (to_jsonb(NEW) - v_subject_clerk_allowed_cols) IS DISTINCT FROM (to_jsonb(OLD) - v_subject_clerk_allowed_cols) THEN
      RAISE EXCEPTION 'Forbidden: Subject Clerk may only update permitted project metadata, schedule, budget head, contract/agreement link, financial progress, and non-closed status fields.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF public.amc_pms_is_assigned_technical_officer(OLD.id) THEN
    IF (to_jsonb(NEW) - v_to_allowed_cols) IS DISTINCT FROM (to_jsonb(OLD) - v_to_allowed_cols) THEN
      RAISE EXCEPTION 'Forbidden: Technical Officer may only update physical_progress_percent, non-closed pms_status, and updated_at.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Forbidden: Caller is not authorized to update this project.' USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_projects_guard_scoped_update ON public.projects;
CREATE TRIGGER trg_projects_guard_scoped_update
  BEFORE UPDATE ON public.projects
  FOR EACH ROW
  EXECUTE FUNCTION public.amc_pms_guard_projects_scoped_update();

-- -----------------------------------------------------------------------------
-- 4. Guard Triggers on Workflow, Financial & Agreement Tables
-- -----------------------------------------------------------------------------

-- 4a. Routing records: direct client updates may ONLY mark is_read; workflow transitions MUST use complete_routing_action_with_audit()
CREATE OR REPLACE FUNCTION public.amc_pms_guard_routing_records_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF (to_jsonb(NEW) - ARRAY['is_read']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['is_read']) THEN
    RAISE EXCEPTION 'Forbidden: Direct updates to routing_records may only change is_read; use complete_routing_action_with_audit() for workflow actions.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_routing_records_guard_update ON public.routing_records;
CREATE TRIGGER trg_routing_records_guard_update
  BEFORE UPDATE ON public.routing_records
  FOR EACH ROW
  EXECUTE FUNCTION public.amc_pms_guard_routing_records_update();

-- 4b. Notifications: non-admin recipients may ONLY toggle is_read
CREATE OR REPLACE FUNCTION public.amc_pms_guard_notifications_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') OR public.amc_pms_is_active_admin() THEN
    RETURN NEW;
  END IF;

  IF (to_jsonb(NEW) - ARRAY['is_read']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['is_read']) THEN
    RAISE EXCEPTION 'Forbidden: Recipients may only mark notifications as read.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notifications_guard_update ON public.notifications;
CREATE TRIGGER trg_notifications_guard_update
  BEFORE UPDATE ON public.notifications
  FOR EACH ROW
  EXECUTE FUNCTION public.amc_pms_guard_notifications_update();

-- 4c. Vouchers: trusted SECURITY DEFINER RPCs bypass via current_user NOT IN ('authenticated', 'anon');
--     direct inserts must start 'draft'; authorized users may cancel 'draft' vouchers directly;
--     'paid'/'cancelled' vouchers are immutable directly (must use record_voucher_payment_with_ledger() / reverse_voucher_payment_with_ledger()).
CREATE OR REPLACE FUNCTION public.amc_pms_guard_vouchers_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- Trusted SECURITY DEFINER RPCs (record_voucher_payment_with_ledger, reverse_voucher_payment_with_ledger)
  -- and service_role run as privileged owner/role, not 'authenticated' or 'anon'.
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.payment_status IS DISTINCT FROM 'draft' THEN
      RAISE EXCEPTION 'Invalid voucher status: new vouchers must start in draft status; use record_voucher_payment_with_ledger() to pay.'
        USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.payment_status IN ('paid', 'cancelled') THEN
    RAISE EXCEPTION 'Conflict: Paid or cancelled vouchers cannot be modified or cancelled directly; use reverse_voucher_payment_with_ledger() to reverse a paid voucher.'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.payment_status = 'paid' THEN
    RAISE EXCEPTION 'Forbidden: Vouchers cannot be marked paid directly; use record_voucher_payment_with_ledger().'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.payment_status IS DISTINCT FROM 'draft' AND NEW.payment_status IS DISTINCT FROM 'cancelled' THEN
    RAISE EXCEPTION 'Invalid voucher status transition: direct updates on a draft voucher may only keep draft or set cancelled.'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_vouchers_guard_mutation ON public.vouchers;
CREATE TRIGGER trg_vouchers_guard_mutation
  BEFORE INSERT OR UPDATE ON public.vouchers
  FOR EACH ROW
  EXECUTE FUNCTION public.amc_pms_guard_vouchers_mutation();

-- 4d. Voucher line items & tax snapshots: mutations/deletes allowed ONLY while parent voucher is 'draft'
CREATE OR REPLACE FUNCTION public.amc_pms_guard_voucher_lines_draft_only()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_voucher_id UUID;
  v_status TEXT;
BEGIN
  v_voucher_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.voucher_id ELSE NEW.voucher_id END;
  SELECT payment_status INTO v_status FROM public.vouchers WHERE id = v_voucher_id;
  IF NOT FOUND OR v_status IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'Conflict: Voucher line items can only be modified while parent voucher is in draft status.'
      USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.voucher_id IS DISTINCT FROM OLD.voucher_id THEN
    RAISE EXCEPTION 'Forbidden: Cannot reassign a voucher line item to another voucher.'
      USING ERRCODE = '23514';
  END IF;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS trg_voucher_lines_guard_draft ON public.voucher_line_items;
CREATE TRIGGER trg_voucher_lines_guard_draft
  BEFORE INSERT OR UPDATE OR DELETE ON public.voucher_line_items
  FOR EACH ROW
  EXECUTE FUNCTION public.amc_pms_guard_voucher_lines_draft_only();

CREATE OR REPLACE FUNCTION public.amc_pms_guard_voucher_tax_snap_draft_only()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_voucher_id UUID;
  v_status TEXT;
BEGIN
  v_voucher_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.voucher_id ELSE NEW.voucher_id END;
  SELECT payment_status INTO v_status FROM public.vouchers WHERE id = v_voucher_id;
  IF NOT FOUND OR v_status IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'Conflict: Voucher tax snapshots can only be written or modified while parent voucher is in draft status.'
      USING ERRCODE = '23514';
  END IF;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS trg_voucher_tax_snap_guard_draft ON public.voucher_tax_snapshots;
CREATE TRIGGER trg_voucher_tax_snap_guard_draft
  BEFORE INSERT OR UPDATE OR DELETE ON public.voucher_tax_snapshots
  FOR EACH ROW
  EXECUTE FUNCTION public.amc_pms_guard_voucher_tax_snap_draft_only();

-- 4e. Agreements: direct client DML cannot set status = 'amended' on INSERT or UPDATE (must use save_agreement_amendment_with_audit());
--     signed/amended/terminated terms cannot be altered directly;
--     signing requires an existing non-draft, non-cancelled PDF document.
CREATE OR REPLACE FUNCTION public.amc_pms_guard_agreements_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_doc_ok BOOLEAN;
BEGIN
  -- Trusted SECURITY DEFINER RPCs (save_agreement_amendment_with_audit, promote_project_to_agreement_number)
  -- and service_role run as privileged owner/role, not 'authenticated' or 'anon'.
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'amended' THEN
    RAISE EXCEPTION 'Conflict: Agreements cannot be set to amended status directly; use save_agreement_amendment_with_audit().'
      USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status IN ('signed', 'amended', 'terminated') THEN
    RAISE EXCEPTION 'Conflict: Signed, amended, or terminated agreements are immutable; use save_agreement_amendment_with_audit() to record amendments.'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.status = 'signed' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'signed') THEN
    IF NEW.signed_pdf_document_id IS NULL THEN
      RAISE EXCEPTION 'Conflict: Signing an agreement requires signed_pdf_document_id.'
        USING ERRCODE = '23514';
    END IF;
    SELECT EXISTS (
      SELECT 1
      FROM public.documents d
      WHERE d.id = NEW.signed_pdf_document_id
        AND d.doc_status NOT IN ('draft', 'cancelled')
        AND COALESCE(d.storage_bucket, 'project_documents') = 'project_documents'
        AND (NEW.project_id IS NULL OR d.project_id = NEW.project_id)
    ) INTO v_doc_ok;
    IF NOT v_doc_ok THEN
      RAISE EXCEPTION 'Conflict: signed_pdf_document_id must reference a saved, non-cancelled project PDF matching the agreement project.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_agreements_guard_mutation ON public.agreements;
CREATE TRIGGER trg_agreements_guard_mutation
  BEFORE INSERT OR UPDATE ON public.agreements
  FOR EACH ROW
  EXECUTE FUNCTION public.amc_pms_guard_agreements_mutation();

-- 4f. Contracts: financial commitment & status changes MUST go through update_contract_with_history()
CREATE OR REPLACE FUNCTION public.amc_pms_guard_contracts_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF NEW.contract_amount_cents IS DISTINCT FROM OLD.contract_amount_cents
     OR NEW.status IS DISTINCT FROM OLD.status
     OR NEW.expenditure_head_id IS DISTINCT FROM OLD.expenditure_head_id
     OR NEW.financial_year IS DISTINCT FROM OLD.financial_year
     OR NEW.project_id IS DISTINCT FROM OLD.project_id THEN
    RAISE EXCEPTION 'Forbidden: Contract amount, status, head, year, and project link must be updated via update_contract_with_history() to preserve contract_history.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_contracts_guard_update ON public.contracts;
CREATE TRIGGER trg_contracts_guard_update
  BEFORE UPDATE ON public.contracts
  FOR EACH ROW
  EXECUTE FUNCTION public.amc_pms_guard_contracts_update();

-- 4g. Payment Certificates: paid certificates immutable; approval/paid status restricted to Admin/Accountant
CREATE OR REPLACE FUNCTION public.amc_pms_guard_payment_certs_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF OLD.status = 'paid' THEN
    RAISE EXCEPTION 'Conflict: Paid payment certificates are immutable.'
      USING ERRCODE = '23514';
  END IF;

  IF current_user IN ('authenticated', 'anon')
     AND (
       OLD.status = 'approved'
       OR (NEW.status IN ('approved', 'paid') AND OLD.status IS DISTINCT FROM NEW.status)
     )
     AND NOT (public.amc_pms_is_active_admin() OR public.amc_pms_current_officer_role() = 'accountant') THEN
    RAISE EXCEPTION 'Forbidden: Only active Admin or Accountant can modify approved certificates or mark payment certificates approved or paid.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_payment_certs_guard_update ON public.payment_certificates;
CREATE TRIGGER trg_payment_certs_guard_update
  BEFORE UPDATE ON public.payment_certificates
  FOR EACH ROW
  EXECUTE FUNCTION public.amc_pms_guard_payment_certs_update();

-- -----------------------------------------------------------------------------
-- 5. Least-Privilege RLS Policies for NEW Supporting Tables (ZERO `FOR ALL`)
-- -----------------------------------------------------------------------------

-- Designations (Admin INSERT/UPDATE; soft-deactivate via is_active = FALSE)
DROP POLICY IF EXISTS amc_pms_designations_read ON public.designations;
CREATE POLICY amc_pms_designations_read ON public.designations FOR SELECT TO authenticated USING (public.is_active_officer());
DROP POLICY IF EXISTS amc_pms_designations_admin_write ON public.designations;
DROP POLICY IF EXISTS amc_pms_designations_admin_insert ON public.designations;
CREATE POLICY amc_pms_designations_admin_insert ON public.designations FOR INSERT TO authenticated WITH CHECK (public.amc_pms_is_active_admin());
DROP POLICY IF EXISTS amc_pms_designations_admin_update ON public.designations;
CREATE POLICY amc_pms_designations_admin_update ON public.designations FOR UPDATE TO authenticated USING (public.amc_pms_is_active_admin()) WITH CHECK (public.amc_pms_is_active_admin());

-- Historical Tax Rates (append-only; enforced by trigger in 006)
DROP POLICY IF EXISTS amc_pms_tax_rates_read ON public.tax_rate_history;
CREATE POLICY amc_pms_tax_rates_read ON public.tax_rate_history FOR SELECT TO authenticated USING (public.is_active_officer());
DROP POLICY IF EXISTS amc_pms_tax_rates_admin_insert ON public.tax_rate_history;
CREATE POLICY amc_pms_tax_rates_admin_insert ON public.tax_rate_history FOR INSERT TO authenticated WITH CHECK (public.amc_pms_is_active_admin());

-- Numbering Counters (SELECT only for clients; mutated strictly via SECURITY DEFINER RPCs)
DROP POLICY IF EXISTS amc_pms_counters_read ON public.numbering_counters;
CREATE POLICY amc_pms_counters_read ON public.numbering_counters FOR SELECT TO authenticated USING (public.is_active_officer());
DROP POLICY IF EXISTS amc_pms_counters_admin_write ON public.numbering_counters;

-- Expenditure Heads (Admin INSERT/UPDATE)
DROP POLICY IF EXISTS amc_pms_heads_read ON public.expenditure_heads;
CREATE POLICY amc_pms_heads_read ON public.expenditure_heads FOR SELECT TO authenticated USING (public.is_active_officer());
DROP POLICY IF EXISTS amc_pms_heads_admin_write ON public.expenditure_heads;
DROP POLICY IF EXISTS amc_pms_heads_admin_insert ON public.expenditure_heads;
CREATE POLICY amc_pms_heads_admin_insert ON public.expenditure_heads FOR INSERT TO authenticated WITH CHECK (public.amc_pms_is_active_admin());
DROP POLICY IF EXISTS amc_pms_heads_admin_update ON public.expenditure_heads;
CREATE POLICY amc_pms_heads_admin_update ON public.expenditure_heads FOR UPDATE TO authenticated USING (public.amc_pms_is_active_admin()) WITH CHECK (public.amc_pms_is_active_admin());

-- Annual Budget Allocations (Admin INSERT/UPDATE)
DROP POLICY IF EXISTS amc_pms_allocations_read ON public.annual_budget_allocations;
CREATE POLICY amc_pms_allocations_read ON public.annual_budget_allocations FOR SELECT TO authenticated USING (public.is_active_officer());
DROP POLICY IF EXISTS amc_pms_allocations_admin_write ON public.annual_budget_allocations;
DROP POLICY IF EXISTS amc_pms_allocations_admin_insert ON public.annual_budget_allocations;
CREATE POLICY amc_pms_allocations_admin_insert ON public.annual_budget_allocations FOR INSERT TO authenticated WITH CHECK (public.amc_pms_is_active_admin());
DROP POLICY IF EXISTS amc_pms_allocations_admin_update ON public.annual_budget_allocations;
CREATE POLICY amc_pms_allocations_admin_update ON public.annual_budget_allocations FOR UPDATE TO authenticated USING (public.amc_pms_is_active_admin()) WITH CHECK (public.amc_pms_is_active_admin());

-- Contracts (INSERT/UPDATE only; no DELETE; project must not be archived/closed when linked)
DROP POLICY IF EXISTS amc_pms_contracts_read ON public.contracts;
CREATE POLICY amc_pms_contracts_read ON public.contracts FOR SELECT TO authenticated USING (public.is_active_officer());
DROP POLICY IF EXISTS amc_pms_contracts_write ON public.contracts;
DROP POLICY IF EXISTS amc_pms_contracts_insert ON public.contracts;
CREATE POLICY amc_pms_contracts_insert ON public.contracts FOR INSERT TO authenticated
  WITH CHECK (
    (
      public.amc_pms_is_active_admin()
      OR (project_id IS NOT NULL AND public.amc_pms_is_assigned_subject_clerk(project_id))
    )
    AND (
      project_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.projects p
        WHERE p.id = project_id AND p.archived_at IS NULL AND p.pms_status <> 'closed'
      )
    )
  );
DROP POLICY IF EXISTS amc_pms_contracts_update ON public.contracts;
CREATE POLICY amc_pms_contracts_update ON public.contracts FOR UPDATE TO authenticated
  USING (
    (
      public.amc_pms_is_active_admin()
      OR (project_id IS NOT NULL AND public.amc_pms_is_assigned_subject_clerk(project_id))
    )
    AND (
      project_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.projects p
        WHERE p.id = project_id AND p.archived_at IS NULL AND p.pms_status <> 'closed'
      )
    )
  )
  WITH CHECK (
    (
      public.amc_pms_is_active_admin()
      OR (project_id IS NOT NULL AND public.amc_pms_is_assigned_subject_clerk(project_id))
    )
    AND (
      project_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.projects p
        WHERE p.id = project_id AND p.archived_at IS NULL AND p.pms_status <> 'closed'
      )
    )
  );

-- Append-only histories: SELECT active, INSERT authorized, NO UPDATE/DELETE
DROP POLICY IF EXISTS amc_pms_contract_history_read ON public.contract_history;
CREATE POLICY amc_pms_contract_history_read ON public.contract_history FOR SELECT TO authenticated USING (public.is_active_officer());
DROP POLICY IF EXISTS amc_pms_contract_history_insert ON public.contract_history;
CREATE POLICY amc_pms_contract_history_insert ON public.contract_history FOR INSERT TO authenticated WITH CHECK (public.amc_pms_is_active_admin());

DROP POLICY IF EXISTS amc_pms_budget_tx_read ON public.budget_transactions;
CREATE POLICY amc_pms_budget_tx_read ON public.budget_transactions FOR SELECT TO authenticated USING (public.is_active_officer());
DROP POLICY IF EXISTS amc_pms_budget_tx_insert ON public.budget_transactions;
CREATE POLICY amc_pms_budget_tx_insert ON public.budget_transactions FOR INSERT TO authenticated
  WITH CHECK (
    (public.amc_pms_is_active_admin() OR public.amc_pms_current_officer_role() = 'accountant')
    AND transaction_type IN ('INITIAL_ALLOCATION_SET', 'ADDITIONAL_FUNDS')
    AND transfer_id IS NULL
    AND voucher_id IS NULL
  );

DROP POLICY IF EXISTS amc_pms_project_num_hist_read ON public.project_number_history;
CREATE POLICY amc_pms_project_num_hist_read ON public.project_number_history FOR SELECT TO authenticated USING (public.is_active_officer());
DROP POLICY IF EXISTS amc_pms_project_num_hist_insert ON public.project_number_history;
CREATE POLICY amc_pms_project_num_hist_insert ON public.project_number_history FOR INSERT TO authenticated
  WITH CHECK (public.amc_pms_is_active_admin() OR public.amc_pms_is_assigned_subject_clerk(project_id));

DROP POLICY IF EXISTS amc_pms_clerk_hist_read ON public.subject_clerk_assignment_history;
CREATE POLICY amc_pms_clerk_hist_read ON public.subject_clerk_assignment_history FOR SELECT TO authenticated USING (public.is_active_officer());
DROP POLICY IF EXISTS amc_pms_clerk_hist_insert ON public.subject_clerk_assignment_history;
CREATE POLICY amc_pms_clerk_hist_insert ON public.subject_clerk_assignment_history FOR INSERT TO authenticated WITH CHECK (public.amc_pms_is_active_admin());

-- Audit logs: read-only for active Admins; INSERT restricted to SECURITY DEFINER RPCs & service_role
DROP POLICY IF EXISTS amc_pms_audit_logs_read ON public.audit_logs;
CREATE POLICY amc_pms_audit_logs_read ON public.audit_logs FOR SELECT TO authenticated USING (public.amc_pms_is_active_admin());
DROP POLICY IF EXISTS amc_pms_audit_logs_insert ON public.audit_logs;

-- Voucher tax snapshots: read active, insert/update ONLY on draft vouchers (no DELETE)
DROP POLICY IF EXISTS amc_pms_voucher_tax_snap_read ON public.voucher_tax_snapshots;
CREATE POLICY amc_pms_voucher_tax_snap_read ON public.voucher_tax_snapshots FOR SELECT TO authenticated USING (public.is_active_officer());
DROP POLICY IF EXISTS amc_pms_voucher_tax_snap_write ON public.voucher_tax_snapshots;
DROP POLICY IF EXISTS amc_pms_voucher_tax_snap_insert ON public.voucher_tax_snapshots;
CREATE POLICY amc_pms_voucher_tax_snap_insert ON public.voucher_tax_snapshots FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.vouchers v
      WHERE v.id = voucher_id
        AND v.payment_status = 'draft'
        AND (
          public.amc_pms_is_active_admin()
          OR public.amc_pms_current_officer_role() = 'accountant'
          OR (v.project_id IS NOT NULL AND public.amc_pms_is_assigned_subject_clerk(v.project_id))
        )
    )
  );
DROP POLICY IF EXISTS amc_pms_voucher_tax_snap_update ON public.voucher_tax_snapshots;
CREATE POLICY amc_pms_voucher_tax_snap_update ON public.voucher_tax_snapshots FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.vouchers v
      WHERE v.id = voucher_id
        AND v.payment_status = 'draft'
        AND (
          public.amc_pms_is_active_admin()
          OR public.amc_pms_current_officer_role() = 'accountant'
          OR (v.project_id IS NOT NULL AND public.amc_pms_is_assigned_subject_clerk(v.project_id))
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.vouchers v
      WHERE v.id = voucher_id
        AND v.payment_status = 'draft'
        AND (
          public.amc_pms_is_active_admin()
          OR public.amc_pms_current_officer_role() = 'accountant'
          OR (v.project_id IS NOT NULL AND public.amc_pms_is_assigned_subject_clerk(v.project_id))
        )
    )
  );

-- Document lifecycle events (append-only): read active; INSERT restricted to SECURITY DEFINER RPCs & service_role
DROP POLICY IF EXISTS amc_pms_document_events_read ON public.document_events;
CREATE POLICY amc_pms_document_events_read ON public.document_events FOR SELECT TO authenticated USING (public.is_active_officer());

-- System settings: read active, INSERT/UPDATE active Admin (no DELETE)
DROP POLICY IF EXISTS amc_pms_system_settings_read ON public.system_settings;
CREATE POLICY amc_pms_system_settings_read ON public.system_settings FOR SELECT TO authenticated USING (public.is_active_officer());
DROP POLICY IF EXISTS amc_pms_system_settings_admin_write ON public.system_settings;
DROP POLICY IF EXISTS amc_pms_system_settings_admin_insert ON public.system_settings;
CREATE POLICY amc_pms_system_settings_admin_insert ON public.system_settings FOR INSERT TO authenticated
  WITH CHECK (public.amc_pms_is_active_admin());
DROP POLICY IF EXISTS amc_pms_system_settings_admin_update ON public.system_settings;
CREATE POLICY amc_pms_system_settings_admin_update ON public.system_settings FOR UPDATE TO authenticated
  USING (public.amc_pms_is_active_admin())
  WITH CHECK (public.amc_pms_is_active_admin());

-- Agreements & Amendments & Extractions (no DELETE)
DROP POLICY IF EXISTS amc_pms_agreements_read ON public.agreements;
CREATE POLICY amc_pms_agreements_read ON public.agreements FOR SELECT TO authenticated USING (public.is_active_officer());
DROP POLICY IF EXISTS amc_pms_agreements_insert ON public.agreements;
CREATE POLICY amc_pms_agreements_insert ON public.agreements FOR INSERT TO authenticated
  WITH CHECK (
    status IN ('draft', 'signed', 'terminated')
    AND (public.amc_pms_is_active_admin() OR (project_id IS NOT NULL AND public.amc_pms_is_assigned_subject_clerk(project_id)))
    AND (
      project_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.projects p
        WHERE p.id = project_id AND p.archived_at IS NULL AND p.pms_status <> 'closed'
      )
    )
  );
DROP POLICY IF EXISTS amc_pms_agreements_update ON public.agreements;
CREATE POLICY amc_pms_agreements_update ON public.agreements FOR UPDATE TO authenticated
  USING (
    status = 'draft'
    AND (public.amc_pms_is_active_admin() OR (project_id IS NOT NULL AND public.amc_pms_is_assigned_subject_clerk(project_id)))
    AND (
      project_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.projects p
        WHERE p.id = project_id AND p.archived_at IS NULL AND p.pms_status <> 'closed'
      )
    )
  )
  WITH CHECK (
    status IN ('draft', 'signed', 'terminated')
    AND (public.amc_pms_is_active_admin() OR (project_id IS NOT NULL AND public.amc_pms_is_assigned_subject_clerk(project_id)))
    AND (
      project_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.projects p
        WHERE p.id = project_id AND p.archived_at IS NULL AND p.pms_status <> 'closed'
      )
    )
  );

DROP POLICY IF EXISTS amc_pms_amendments_read ON public.agreement_amendments;
CREATE POLICY amc_pms_amendments_read ON public.agreement_amendments FOR SELECT TO authenticated USING (public.is_active_officer());
DROP POLICY IF EXISTS amc_pms_amendments_insert ON public.agreement_amendments;
CREATE POLICY amc_pms_amendments_insert ON public.agreement_amendments FOR INSERT TO authenticated WITH CHECK (public.amc_pms_is_active_admin());

DROP POLICY IF EXISTS amc_pms_extractions_read ON public.agreement_extractions;
CREATE POLICY amc_pms_extractions_read ON public.agreement_extractions FOR SELECT TO authenticated USING (public.is_active_officer());
DROP POLICY IF EXISTS amc_pms_extractions_write ON public.agreement_extractions;
DROP POLICY IF EXISTS amc_pms_extractions_insert ON public.agreement_extractions;
CREATE POLICY amc_pms_extractions_insert ON public.agreement_extractions FOR INSERT TO authenticated
  WITH CHECK (
    (public.amc_pms_is_active_admin() OR (project_id IS NOT NULL AND public.amc_pms_is_assigned_subject_clerk(project_id)))
    AND (
      project_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.projects p
        WHERE p.id = project_id AND p.archived_at IS NULL AND p.pms_status <> 'closed'
      )
    )
  );
DROP POLICY IF EXISTS amc_pms_extractions_update ON public.agreement_extractions;
CREATE POLICY amc_pms_extractions_update ON public.agreement_extractions FOR UPDATE TO authenticated
  USING (
    (public.amc_pms_is_active_admin() OR (project_id IS NOT NULL AND public.amc_pms_is_assigned_subject_clerk(project_id)))
    AND (
      project_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.projects p
        WHERE p.id = project_id AND p.archived_at IS NULL AND p.pms_status <> 'closed'
      )
    )
  )
  WITH CHECK (
    (public.amc_pms_is_active_admin() OR (project_id IS NOT NULL AND public.amc_pms_is_assigned_subject_clerk(project_id)))
    AND (
      project_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.projects p
        WHERE p.id = project_id AND p.archived_at IS NULL AND p.pms_status <> 'closed'
      )
    )
  );

-- Vouchers & Line Items (draft-gated updates/line deletes; Accountant allowed for project & non-project vouchers)
DROP POLICY IF EXISTS amc_pms_vouchers_read ON public.vouchers;
CREATE POLICY amc_pms_vouchers_read ON public.vouchers FOR SELECT TO authenticated USING (public.is_active_officer());
DROP POLICY IF EXISTS amc_pms_vouchers_insert ON public.vouchers;
CREATE POLICY amc_pms_vouchers_insert ON public.vouchers FOR INSERT TO authenticated
  WITH CHECK (
    payment_status = 'draft'
    AND (
      public.amc_pms_is_active_admin()
      OR public.amc_pms_current_officer_role() = 'accountant'
      OR (project_id IS NOT NULL AND public.amc_pms_is_assigned_subject_clerk(project_id))
    )
    AND (
      project_id IS NULL
      OR EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.archived_at IS NULL)
    )
  );
DROP POLICY IF EXISTS amc_pms_vouchers_update ON public.vouchers;
CREATE POLICY amc_pms_vouchers_update ON public.vouchers FOR UPDATE TO authenticated
  USING (
    payment_status = 'draft'
    AND (
      public.amc_pms_is_active_admin()
      OR public.amc_pms_current_officer_role() = 'accountant'
      OR (project_id IS NOT NULL AND public.amc_pms_is_assigned_subject_clerk(project_id))
    )
  )
  WITH CHECK (
    payment_status IN ('draft', 'cancelled')
    AND (
      public.amc_pms_is_active_admin()
      OR public.amc_pms_current_officer_role() = 'accountant'
      OR (project_id IS NOT NULL AND public.amc_pms_is_assigned_subject_clerk(project_id))
    )
  );

DROP POLICY IF EXISTS amc_pms_voucher_lines_read ON public.voucher_line_items;
CREATE POLICY amc_pms_voucher_lines_read ON public.voucher_line_items FOR SELECT TO authenticated USING (public.is_active_officer());
DROP POLICY IF EXISTS amc_pms_voucher_lines_write ON public.voucher_line_items;
DROP POLICY IF EXISTS amc_pms_voucher_lines_insert ON public.voucher_line_items;
CREATE POLICY amc_pms_voucher_lines_insert ON public.voucher_line_items FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.vouchers v
      WHERE v.id = voucher_id
        AND v.payment_status = 'draft'
        AND (
          public.amc_pms_is_active_admin()
          OR public.amc_pms_current_officer_role() = 'accountant'
          OR (v.project_id IS NOT NULL AND public.amc_pms_is_assigned_subject_clerk(v.project_id))
        )
    )
  );
DROP POLICY IF EXISTS amc_pms_voucher_lines_update ON public.voucher_line_items;
CREATE POLICY amc_pms_voucher_lines_update ON public.voucher_line_items FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.vouchers v
      WHERE v.id = voucher_id
        AND v.payment_status = 'draft'
        AND (
          public.amc_pms_is_active_admin()
          OR public.amc_pms_current_officer_role() = 'accountant'
          OR (v.project_id IS NOT NULL AND public.amc_pms_is_assigned_subject_clerk(v.project_id))
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.vouchers v
      WHERE v.id = voucher_id
        AND v.payment_status = 'draft'
        AND (
          public.amc_pms_is_active_admin()
          OR public.amc_pms_current_officer_role() = 'accountant'
          OR (v.project_id IS NOT NULL AND public.amc_pms_is_assigned_subject_clerk(v.project_id))
        )
    )
  );
DROP POLICY IF EXISTS amc_pms_voucher_lines_delete ON public.voucher_line_items;
CREATE POLICY amc_pms_voucher_lines_delete ON public.voucher_line_items FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.vouchers v
      WHERE v.id = voucher_id
        AND v.payment_status = 'draft'
        AND (
          public.amc_pms_is_active_admin()
          OR public.amc_pms_current_officer_role() = 'accountant'
          OR (v.project_id IS NOT NULL AND public.amc_pms_is_assigned_subject_clerk(v.project_id))
        )
    )
  );

-- Payment Certificates (INSERT/UPDATE only; non-archived project; paid immutable via trigger)
DROP POLICY IF EXISTS amc_pms_payment_certs_read ON public.payment_certificates;
CREATE POLICY amc_pms_payment_certs_read ON public.payment_certificates FOR SELECT TO authenticated USING (public.is_active_officer());
DROP POLICY IF EXISTS amc_pms_payment_certs_write ON public.payment_certificates;
DROP POLICY IF EXISTS amc_pms_payment_certs_insert ON public.payment_certificates;
CREATE POLICY amc_pms_payment_certs_insert ON public.payment_certificates FOR INSERT TO authenticated
  WITH CHECK (
    (
      public.amc_pms_is_active_admin()
      OR public.amc_pms_current_officer_role() = 'accountant'
      OR public.amc_pms_is_assigned_subject_clerk(project_id)
    )
    AND EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.archived_at IS NULL)
  );
DROP POLICY IF EXISTS amc_pms_payment_certs_update ON public.payment_certificates;
CREATE POLICY amc_pms_payment_certs_update ON public.payment_certificates FOR UPDATE TO authenticated
  USING (
    status <> 'paid'
    AND (
      public.amc_pms_is_active_admin()
      OR public.amc_pms_current_officer_role() = 'accountant'
      OR public.amc_pms_is_assigned_subject_clerk(project_id)
    )
    AND EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.archived_at IS NULL)
  )
  WITH CHECK (
    (
      public.amc_pms_is_active_admin()
      OR public.amc_pms_current_officer_role() = 'accountant'
      OR public.amc_pms_is_assigned_subject_clerk(project_id)
    )
    AND EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.archived_at IS NULL)
  );

-- Routing Records: direct INSERT blocked for clients via GRANT in 005; direct UPDATE strictly limited to is_read
DROP POLICY IF EXISTS amc_pms_routing_read ON public.routing_records;
CREATE POLICY amc_pms_routing_read ON public.routing_records FOR SELECT TO authenticated USING (public.is_active_officer());
DROP POLICY IF EXISTS amc_pms_routing_insert ON public.routing_records;
CREATE POLICY amc_pms_routing_insert ON public.routing_records FOR INSERT TO authenticated
  WITH CHECK (public.amc_pms_is_active_admin());
DROP POLICY IF EXISTS amc_pms_routing_update ON public.routing_records;
CREATE POLICY amc_pms_routing_update ON public.routing_records FOR UPDATE TO authenticated
  USING (
    public.amc_pms_is_active_admin()
    OR recipient_officer_id = public.amc_pms_current_officer_id()
    OR public.amc_pms_is_assigned_subject_clerk(project_id)
  )
  WITH CHECK (
    public.amc_pms_is_active_admin()
    OR recipient_officer_id = public.amc_pms_current_officer_id()
    OR public.amc_pms_is_assigned_subject_clerk(project_id)
  );

-- Progress Photos (INSERT only on non-archived, non-closed assigned projects; no UPDATE/DELETE)
DROP POLICY IF EXISTS amc_pms_progress_photos_read ON public.progress_photos;
CREATE POLICY amc_pms_progress_photos_read ON public.progress_photos FOR SELECT TO authenticated USING (public.is_active_officer());
DROP POLICY IF EXISTS amc_pms_progress_photos_insert ON public.progress_photos;
CREATE POLICY amc_pms_progress_photos_insert ON public.progress_photos FOR INSERT TO authenticated
  WITH CHECK (
    (
      public.amc_pms_is_active_admin()
      OR public.amc_pms_is_assigned_technical_officer(project_id)
      OR public.amc_pms_is_assigned_subject_clerk(project_id)
    )
    AND EXISTS (
      SELECT 1 FROM public.projects p
      WHERE p.id = project_id AND p.archived_at IS NULL AND p.pms_status <> 'closed'
    )
  );

-- Weekly Saturday Entries (INSERT/UPDATE only; no DELETE; project must not be archived/closed)
DROP POLICY IF EXISTS amc_pms_weekly_read ON public.weekly_saturday_entries;
CREATE POLICY amc_pms_weekly_read ON public.weekly_saturday_entries FOR SELECT TO authenticated USING (public.is_active_officer());
DROP POLICY IF EXISTS amc_pms_weekly_write ON public.weekly_saturday_entries;
DROP POLICY IF EXISTS amc_pms_weekly_insert ON public.weekly_saturday_entries;
CREATE POLICY amc_pms_weekly_insert ON public.weekly_saturday_entries FOR INSERT TO authenticated
  WITH CHECK (
    (
      public.amc_pms_is_active_admin()
      OR public.amc_pms_is_assigned_subject_clerk(project_id)
      OR public.amc_pms_is_assigned_technical_officer(project_id)
    )
    AND EXISTS (
      SELECT 1 FROM public.projects p
      WHERE p.id = project_id AND p.archived_at IS NULL AND p.pms_status <> 'closed'
    )
  );
DROP POLICY IF EXISTS amc_pms_weekly_update ON public.weekly_saturday_entries;
CREATE POLICY amc_pms_weekly_update ON public.weekly_saturday_entries FOR UPDATE TO authenticated
  USING (
    (
      public.amc_pms_is_active_admin()
      OR public.amc_pms_is_assigned_subject_clerk(project_id)
      OR public.amc_pms_is_assigned_technical_officer(project_id)
    )
    AND EXISTS (
      SELECT 1 FROM public.projects p
      WHERE p.id = project_id AND p.archived_at IS NULL AND p.pms_status <> 'closed'
    )
  )
  WITH CHECK (
    (
      public.amc_pms_is_active_admin()
      OR public.amc_pms_is_assigned_subject_clerk(project_id)
      OR public.amc_pms_is_assigned_technical_officer(project_id)
    )
    AND EXISTS (
      SELECT 1 FROM public.projects p
      WHERE p.id = project_id AND p.archived_at IS NULL AND p.pms_status <> 'closed'
    )
  );

-- Notifications (Admin INSERT; recipient or Admin can mark read — protected by trg_notifications_guard_update + column GRANT)
DROP POLICY IF EXISTS amc_pms_notifications_read ON public.notifications;
CREATE POLICY amc_pms_notifications_read ON public.notifications FOR SELECT TO authenticated
  USING (public.amc_pms_is_active_admin() OR recipient_officer_id = public.amc_pms_current_officer_id());
DROP POLICY IF EXISTS amc_pms_notifications_insert ON public.notifications;
CREATE POLICY amc_pms_notifications_insert ON public.notifications FOR INSERT TO authenticated
  WITH CHECK (public.amc_pms_is_active_admin());
DROP POLICY IF EXISTS amc_pms_notifications_update ON public.notifications;
CREATE POLICY amc_pms_notifications_update ON public.notifications FOR UPDATE TO authenticated
  USING (public.amc_pms_is_active_admin() OR recipient_officer_id = public.amc_pms_current_officer_id())
  WITH CHECK (public.amc_pms_is_active_admin() OR recipient_officer_id = public.amc_pms_current_officer_id());

-- -----------------------------------------------------------------------------
-- 6. Atomic PostgreSQL RPC Functions (BIGINT IDs, FOR UPDATE row locking)
-- -----------------------------------------------------------------------------
-- Ensure numbering_counters uses composite PRIMARY KEY (counter_key, financial_year)
-- so per-year sequences are isolated and ON CONFLICT (counter_key, financial_year) matches.
-- Also removes any stale single-column UNIQUE constraint or index on (counter_key) alone.
DO $$
DECLARE
  v_pk_name TEXT;
  v_pk_cols TEXT;
  v_uq RECORD;
  v_idx RECORD;
BEGIN
  FOR v_uq IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    CROSS JOIN LATERAL unnest(con.conkey) WITH ORDINALITY AS u(attnum, ord)
    JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = u.attnum
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'numbering_counters'
      AND con.contype = 'u'
    GROUP BY con.conname
    HAVING string_agg(att.attname, ',' ORDER BY u.ord) = 'counter_key'
  LOOP
    EXECUTE format('ALTER TABLE public.numbering_counters DROP CONSTRAINT IF EXISTS %I', v_uq.conname);
  END LOOP;

  FOR v_idx IN
    SELECT idx_rel.relname AS index_name
    FROM pg_index idx
    JOIN pg_class tbl ON tbl.oid = idx.indrelid
    JOIN pg_namespace nsp ON nsp.oid = tbl.relnamespace
    JOIN pg_class idx_rel ON idx_rel.oid = idx.indexrelid
    WHERE nsp.nspname = 'public'
      AND tbl.relname = 'numbering_counters'
      AND idx.indisunique = TRUE
      AND idx.indisprimary = FALSE
      AND NOT EXISTS (SELECT 1 FROM pg_constraint con WHERE con.conindid = idx.indexrelid)
      AND (
        SELECT string_agg(att.attname, ',' ORDER BY k.ord)
        FROM unnest(idx.indkey) WITH ORDINALITY AS k(attnum, ord)
        JOIN pg_attribute att ON att.attrelid = tbl.oid AND att.attnum = k.attnum
      ) = 'counter_key'
  LOOP
    EXECUTE format('DROP INDEX IF EXISTS public.%I', v_idx.index_name);
  END LOOP;

  SELECT con.conname,
         string_agg(att.attname, ',' ORDER BY u.ord)
  INTO v_pk_name, v_pk_cols
  FROM pg_constraint con
  JOIN pg_class rel ON rel.oid = con.conrelid
  JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
  CROSS JOIN LATERAL unnest(con.conkey) WITH ORDINALITY AS u(attnum, ord)
  JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = u.attnum
  WHERE nsp.nspname = 'public'
    AND rel.relname = 'numbering_counters'
    AND con.contype = 'p'
  GROUP BY con.conname;

  IF v_pk_cols IS DISTINCT FROM 'counter_key,financial_year' THEN
    IF v_pk_name IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.numbering_counters DROP CONSTRAINT %I', v_pk_name);
    END IF;
    ALTER TABLE public.numbering_counters
      ADD CONSTRAINT numbering_counters_pkey PRIMARY KEY (counter_key, financial_year);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.next_sequence_code(
  p_counter_key TEXT,
  p_financial_year TEXT,
  p_prefix TEXT,
  p_pad_width INTEGER DEFAULT 3
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_key TEXT := trim(COALESCE(p_counter_key, ''));
  v_year TEXT := trim(COALESCE(p_financial_year, ''));
  v_prefix TEXT := COALESCE(p_prefix, '');
  v_width INTEGER := LEAST(GREATEST(COALESCE(p_pad_width, 3), 1), 12);
  v_next INTEGER;
  v_code TEXT;
BEGIN
  IF NOT public.is_active_officer() THEN
    RAISE EXCEPTION 'Unauthorized: Active officer required.' USING ERRCODE = '42501';
  END IF;

  IF v_key = '' OR v_year = '' THEN
    RAISE EXCEPTION 'counter_key and financial_year are required.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.numbering_counters (
    counter_key, financial_year, prefix, last_sequence, last_formatted_value
  )
  VALUES (v_key, v_year, v_prefix, 0, '')
  ON CONFLICT (counter_key, financial_year) DO NOTHING;

  SELECT last_sequence + 1 INTO v_next
  FROM public.numbering_counters
  WHERE counter_key = v_key
    AND financial_year = v_year
  FOR UPDATE;

  v_code := v_prefix || lpad(v_next::text, v_width, '0');

  UPDATE public.numbering_counters
  SET last_sequence = v_next,
      last_formatted_value = v_code,
      prefix = v_prefix,
      updated_at = NOW()
  WHERE counter_key = v_key
    AND financial_year = v_year;

  RETURN v_code;
END;
$$;

CREATE OR REPLACE FUNCTION public.transfer_budget_funds(
  p_financial_year TEXT,
  p_from_head_id UUID,
  p_to_head_id UUID,
  p_amount_cents BIGINT,
  p_tx_date DATE,
  p_description TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_transfer_id UUID := gen_random_uuid();
  v_actor BIGINT := public.amc_pms_current_officer_id();
  v_year TEXT := trim(COALESCE(p_financial_year, ''));
  v_available BIGINT;
  v_from_active BOOLEAN;
  v_to_active BOOLEAN;
BEGIN
  IF NOT (public.amc_pms_is_active_admin() OR public.amc_pms_current_officer_role() = 'accountant') THEN
    RAISE EXCEPTION 'Forbidden: Only Admin or Accountant can transfer budget funds.' USING ERRCODE = '42501';
  END IF;

  IF v_year = '' THEN
    RAISE EXCEPTION 'financial_year is required.' USING ERRCODE = '22023';
  END IF;

  IF p_from_head_id IS NULL OR p_to_head_id IS NULL OR p_from_head_id = p_to_head_id THEN
    RAISE EXCEPTION 'Source and destination expenditure heads must be distinct and non-null.' USING ERRCODE = '22023';
  END IF;

  IF p_amount_cents IS NULL OR p_amount_cents <= 0 THEN
    RAISE EXCEPTION 'Transfer amount must be greater than zero cents.' USING ERRCODE = '22023';
  END IF;

  -- Lock both expenditure_heads rows in deterministic UUID order to prevent concurrent race conditions
  -- even when annual_budget_allocations rows do not yet exist.
  PERFORM 1
  FROM public.expenditure_heads
  WHERE id IN (p_from_head_id, p_to_head_id)
  ORDER BY id
  FOR UPDATE;

  SELECT is_active INTO v_from_active FROM public.expenditure_heads WHERE id = p_from_head_id;
  IF NOT FOUND OR v_from_active IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Source expenditure head not found or inactive.' USING ERRCODE = '23514';
  END IF;

  SELECT is_active INTO v_to_active FROM public.expenditure_heads WHERE id = p_to_head_id;
  IF NOT FOUND OR v_to_active IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Destination expenditure head not found or inactive.' USING ERRCODE = '23514';
  END IF;

  PERFORM 1 FROM public.annual_budget_allocations
  WHERE financial_year = v_year
    AND expenditure_head_id IN (p_from_head_id, p_to_head_id)
  ORDER BY expenditure_head_id
  FOR UPDATE;

  SELECT
    COALESCE((
      SELECT initial_allocation_cents
      FROM public.annual_budget_allocations
      WHERE financial_year = v_year AND expenditure_head_id = p_from_head_id
    ), 0)
    + COALESCE(SUM(
      CASE
        WHEN transaction_type IN ('ADDITIONAL_FUNDS', 'TRANSFER_IN', 'VOUCHER_REVERSAL') THEN amount_cents
        WHEN transaction_type IN ('TRANSFER_OUT', 'VOUCHER_PAYMENT') THEN -amount_cents
        ELSE 0
      END
    ), 0)
  INTO v_available
  FROM public.budget_transactions
  WHERE financial_year = v_year AND expenditure_head_id = p_from_head_id;

  IF v_available < p_amount_cents THEN
    RAISE EXCEPTION 'Insufficient available balance in source expenditure head (available: % cents).', v_available
      USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.budget_transactions (
    financial_year, expenditure_head_id, transaction_type, amount_cents, tx_date,
    description, transfer_id, counterparty_head_id, created_by_officer_id
  ) VALUES
    (v_year, p_from_head_id, 'TRANSFER_OUT', p_amount_cents, COALESCE(p_tx_date, CURRENT_DATE),
     COALESCE(p_description, ''), v_transfer_id, p_to_head_id, v_actor),
    (v_year, p_to_head_id, 'TRANSFER_IN', p_amount_cents, COALESCE(p_tx_date, CURRENT_DATE),
     COALESCE(p_description, ''), v_transfer_id, p_from_head_id, v_actor);

  INSERT INTO public.audit_logs (
    actor_officer_id, entity_table, entity_id, action, details
  ) VALUES (
    v_actor, 'budget_transactions', v_transfer_id::text, 'TRANSFER_BUDGET_FUNDS',
    jsonb_build_object(
      'financial_year', v_year,
      'from_head_id', p_from_head_id,
      'to_head_id', p_to_head_id,
      'amount_cents', p_amount_cents,
      'tx_date', COALESCE(p_tx_date, CURRENT_DATE)
    )
  );

  RETURN v_transfer_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.transfer_project_subject_clerk(
  p_project_id BIGINT,
  p_new_clerk_id BIGINT,
  p_effective_date DATE,
  p_reason TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor BIGINT := public.amc_pms_current_officer_id();
  v_proj RECORD;
  v_folder_num TEXT;
  v_new_active BOOLEAN;
  v_new_role_code TEXT;
  v_history_id UUID;
BEGIN
  IF NOT public.amc_pms_is_active_admin() THEN
    RAISE EXCEPTION 'Forbidden: Only Admin can transfer Subject Clerk responsibility.' USING ERRCODE = '42501';
  END IF;

  IF p_reason IS NULL OR char_length(trim(p_reason)) = 0 THEN
    RAISE EXCEPTION 'Transfer reason is mandatory.' USING ERRCODE = '22023';
  END IF;

  SELECT
    id,
    subject_clerk_id,
    archived_at,
    pms_status,
    COALESCE(active_folder_number, temporary_folder_number, project_number, id::text) AS folder_num
  INTO v_proj
  FROM public.projects
  WHERE id = p_project_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Project not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_proj.archived_at IS NOT NULL OR v_proj.pms_status = 'closed' THEN
    RAISE EXCEPTION 'Conflict: Cannot transfer Subject Clerk on an archived or closed project.' USING ERRCODE = '23514';
  END IF;

  v_folder_num := v_proj.folder_num;

  IF v_proj.subject_clerk_id IS NOT DISTINCT FROM p_new_clerk_id THEN
    RAISE EXCEPTION 'Target Subject Clerk must be different from the currently assigned clerk.' USING ERRCODE = '22023';
  END IF;

  SELECT is_active,
         COALESCE(NULLIF(lower(trim(role_code)), ''), NULLIF(lower(trim(role)), ''), '')
  INTO v_new_active, v_new_role_code
  FROM public.officers
  WHERE id = p_new_clerk_id;

  IF NOT FOUND OR v_new_active IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Target Subject Clerk must be an active officer.' USING ERRCODE = '23514';
  END IF;

  IF v_new_role_code IS DISTINCT FROM 'subject_officer' THEN
    RAISE EXCEPTION 'Target officer must have role_code = ''subject_officer''.' USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.subject_clerk_assignment_history (
    project_id, folder_number_at_change, previous_subject_officer_id,
    new_subject_officer_id, effective_date, reason, change_type, changed_by_officer_id
  ) VALUES (
    p_project_id, v_folder_num, v_proj.subject_clerk_id, p_new_clerk_id, COALESCE(p_effective_date, CURRENT_DATE),
    trim(p_reason), CASE WHEN v_proj.subject_clerk_id IS NULL THEN 'initial_assignment' ELSE 'transfer' END, v_actor
  )
  RETURNING id INTO v_history_id;

  UPDATE public.projects
  SET subject_clerk_id = p_new_clerk_id,
      updated_at = NOW()
  WHERE id = p_project_id;

  INSERT INTO public.notifications (
    category, urgency, title_si, title_en, body_si, body_en, recipient_officer_id, project_id
  ) VALUES (
    'assignment', 'info',
    'ව්‍යාපෘති වගකීම පැවරුණි: ' || v_folder_num,
    'Project Responsibility Assigned: ' || v_folder_num,
    'ව්‍යාපෘතියේ විෂය ලිපිකරු වගකීම ඔබ වෙත පවරන ලදී. හේතුව: ' || trim(p_reason),
    'You have been assigned Subject Clerk responsibility. Reason: ' || trim(p_reason),
    p_new_clerk_id, p_project_id
  );

  INSERT INTO public.audit_logs (
    actor_officer_id, entity_table, entity_id, action, details
  ) VALUES (
    v_actor, 'subject_clerk_assignment_history', v_history_id::text, 'TRANSFER_SUBJECT_CLERK',
    jsonb_build_object(
      'project_id', p_project_id::text,
      'previous_subject_officer_id', CASE WHEN v_proj.subject_clerk_id IS NULL THEN NULL ELSE v_proj.subject_clerk_id::text END,
      'new_subject_officer_id', p_new_clerk_id::text,
      'effective_date', COALESCE(p_effective_date, CURRENT_DATE),
      'reason', trim(p_reason)
    )
  );

  RETURN v_history_id;
END;
$$;

-- Closure gate uses existing `public.documents.file_path` column!
CREATE OR REPLACE FUNCTION public.close_project_with_release_gate(
  p_project_id BIGINT,
  p_release_voucher_doc_id BIGINT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor BIGINT := public.amc_pms_current_officer_id();
  v_proj RECORD;
  v_valid BOOLEAN;
BEGIN
  IF NOT (public.amc_pms_is_active_admin() OR public.amc_pms_is_assigned_subject_clerk(p_project_id)) THEN
    RAISE EXCEPTION 'Forbidden: Only Admin or assigned Subject Clerk can close this project.' USING ERRCODE = '42501';
  END IF;

  SELECT id, archived_at, pms_status INTO v_proj
  FROM public.projects
  WHERE id = p_project_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Project not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_proj.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'Conflict: Archived project cannot be closed.' USING ERRCODE = '23514';
  END IF;
  IF v_proj.pms_status = 'closed' THEN
    RAISE EXCEPTION 'Conflict: Project is already closed.' USING ERRCODE = '23514';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.documents d
    WHERE d.id = p_release_voucher_doc_id
      AND d.project_id = p_project_id
      AND COALESCE(d.storage_bucket, 'project_documents') = 'project_documents'
      AND d.is_release_voucher = TRUE
      AND d.doc_status IN ('saved', 'approved')
      AND d.file_path IS NOT NULL
      AND char_length(trim(d.file_path)) > 0
  ) INTO v_valid;

  IF NOT v_valid THEN
    RAISE EXCEPTION 'Closure gate failed: A saved release voucher PDF document is required before closing this project.'
      USING ERRCODE = '23514';
  END IF;

  UPDATE public.projects
  SET pms_status = 'closed',
      closure_release_voucher_doc_id = p_release_voucher_doc_id,
      closed_at = NOW(),
      closed_by_officer_id = v_actor,
      updated_at = NOW()
  WHERE id = p_project_id;

  INSERT INTO public.audit_logs (
    actor_officer_id, entity_table, entity_id, action, details
  ) VALUES (
    v_actor, 'projects', p_project_id::text, 'CLOSE_PROJECT',
    jsonb_build_object('release_voucher_doc_id', p_release_voucher_doc_id::text)
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 7. Deduplicated Reporting SQL Views
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_budget_head_balances
WITH (security_invoker = true) AS
WITH year_head_keys AS (
  SELECT financial_year, expenditure_head_id FROM public.annual_budget_allocations
  UNION
  SELECT financial_year, expenditure_head_id FROM public.budget_transactions
),
tx_agg AS (
  SELECT
    financial_year,
    expenditure_head_id,
    COALESCE(SUM(CASE WHEN transaction_type = 'ADDITIONAL_FUNDS' THEN amount_cents ELSE 0 END), 0)::BIGINT AS additional_funds_cents,
    COALESCE(SUM(CASE WHEN transaction_type = 'TRANSFER_IN' THEN amount_cents ELSE 0 END), 0)::BIGINT AS transferred_in_cents,
    COALESCE(SUM(CASE WHEN transaction_type = 'TRANSFER_OUT' THEN amount_cents ELSE 0 END), 0)::BIGINT AS transferred_out_cents,
    (
      COALESCE(SUM(CASE WHEN transaction_type = 'VOUCHER_PAYMENT' THEN amount_cents ELSE 0 END), 0)
      - COALESCE(SUM(CASE WHEN transaction_type = 'VOUCHER_REVERSAL' THEN amount_cents ELSE 0 END), 0)
    )::BIGINT AS total_paid_cents,
    (
      COALESCE(SUM(CASE WHEN transaction_type IN ('ADDITIONAL_FUNDS', 'TRANSFER_IN', 'VOUCHER_REVERSAL') THEN amount_cents ELSE 0 END), 0)
      - COALESCE(SUM(CASE WHEN transaction_type IN ('TRANSFER_OUT', 'VOUCHER_PAYMENT') THEN amount_cents ELSE 0 END), 0)
    )::BIGINT AS net_tx_cents
  FROM public.budget_transactions
  GROUP BY financial_year, expenditure_head_id
)
SELECT
  k.financial_year,
  h.id AS expenditure_head_id,
  h.code AS head_code,
  h.name AS head_name,
  COALESCE(a.initial_allocation_cents, 0)::BIGINT AS initial_allocation_cents,
  COALESCE(t.additional_funds_cents, 0)::BIGINT AS additional_funds_cents,
  COALESCE(t.transferred_in_cents, 0)::BIGINT AS transferred_in_cents,
  COALESCE(t.transferred_out_cents, 0)::BIGINT AS transferred_out_cents,
  COALESCE(t.total_paid_cents, 0)::BIGINT AS total_paid_cents,
  (COALESCE(a.initial_allocation_cents, 0) + COALESCE(t.net_tx_cents, 0))::BIGINT AS remaining_balance_cents
FROM year_head_keys k
JOIN public.expenditure_heads h ON h.id = k.expenditure_head_id
LEFT JOIN public.annual_budget_allocations a
  ON a.financial_year = k.financial_year
  AND a.expenditure_head_id = k.expenditure_head_id
LEFT JOIN tx_agg t
  ON t.financial_year = k.financial_year
  AND t.expenditure_head_id = k.expenditure_head_id;

CREATE OR REPLACE VIEW public.v_project_payment_summary
WITH (security_invoker = true) AS
SELECT
  p.id AS project_id,
  COALESCE(p.active_folder_number, p.temporary_folder_number, p.project_number) AS active_folder_number,
  p.subject_clerk_id,
  p.assigned_to_officer_id,
  p.pms_status,
  p.agreement_amount_cents,
  COUNT(DISTINCT v.id) FILTER (WHERE v.payment_status = 'paid')::INTEGER AS paid_voucher_count,
  COALESCE(SUM(v.gross_amount_cents) FILTER (WHERE v.payment_status = 'paid'), 0)::BIGINT AS paid_gross_cents,
  COALESCE(SUM(v.net_payable_cents) FILTER (WHERE v.payment_status = 'paid'), 0)::BIGINT AS paid_net_cents,
  COALESCE(SUM(v.retention_amount_cents) FILTER (WHERE v.payment_status = 'paid'), 0)::BIGINT AS paid_retention_cents
FROM public.projects p
LEFT JOIN public.vouchers v ON v.project_id = p.id
GROUP BY p.id, p.active_folder_number, p.temporary_folder_number, p.project_number, p.subject_clerk_id, p.assigned_to_officer_id, p.pms_status, p.agreement_amount_cents;

CREATE OR REPLACE VIEW public.v_saturday_progress_report
WITH (security_invoker = true) AS
SELECT
  p.id AS project_id,
  COALESCE(p.active_folder_number, p.temporary_folder_number, p.project_number) AS active_folder_number,
  p.project_name,
  p.financial_year,
  p.pms_status,
  p.subject_clerk_id,
  sc.full_name AS subject_clerk_name,
  p.assigned_to_officer_id,
  to_off.full_name AS technical_officer_name,
  p.assigned_ato_officer_id,
  ato_off.full_name AS assistant_technical_officer_name,
  p.agreement_amount_cents,
  p.agreement_date,
  p.completion_due_date,
  p.maintenance_period_months,
  p.maintenance_end_date,
  p.physical_progress_percent,
  p.manual_financial_progress_cents,
  w.saturday_date,
  w.completion_percent AS weekly_completion_percent,
  w.updated_at AS weekly_updated_at
FROM public.projects p
LEFT JOIN public.officers sc ON sc.id = p.subject_clerk_id
LEFT JOIN public.officers to_off ON to_off.id = p.assigned_to_officer_id
LEFT JOIN public.officers ato_off ON ato_off.id = p.assigned_ato_officer_id
LEFT JOIN LATERAL (
  SELECT wse.saturday_date, wse.completion_percent, wse.updated_at
  FROM public.weekly_saturday_entries wse
  WHERE wse.project_id = p.id
  ORDER BY wse.saturday_date DESC
  LIMIT 1
) w ON TRUE;

CREATE OR REPLACE VIEW public.v_project_document_index
WITH (security_invoker = true) AS
SELECT
  d.id AS document_id,
  d.project_id,
  d.folder_number_at_save,
  d.section,
  d.document_sequence,
  d.document_code,
  d.document_name,
  d.file_name,
  d.file_path,
  d.file_size,
  d.doc_status,
  d.estimated_page_count,
  d.is_release_voucher,
  d.saved_at,
  d.officer_id,
  o.full_name AS uploaded_by_name,
  CASE
    WHEN d.document_sequence IS NOT NULL THEN
      1 + COALESCE(SUM(d.estimated_page_count) OVER (
        PARTITION BY d.project_id
        ORDER BY d.document_sequence ASC
        ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
      ), 0)
    ELSE NULL
  END::INTEGER AS start_page,
  CASE
    WHEN d.document_sequence IS NOT NULL THEN
      COALESCE(SUM(d.estimated_page_count) OVER (
        PARTITION BY d.project_id
        ORDER BY d.document_sequence ASC
        ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
      ), d.estimated_page_count)
    ELSE NULL
  END::INTEGER AS end_page
FROM public.documents d
LEFT JOIN public.officers o ON o.id = d.officer_id;

CREATE OR REPLACE VIEW public.v_officer_workload_summary
WITH (security_invoker = true) AS
SELECT
  o.id AS officer_id,
  o.username,
  o.full_name,
  o.role,
  o.role_code,
  o.designation_id,
  o.is_active,
  COUNT(DISTINCT p.id) FILTER (WHERE p.subject_clerk_id = o.id AND p.archived_at IS NULL)::INTEGER AS assigned_project_count,
  COUNT(DISTINCT p.id) FILTER (WHERE p.subject_clerk_id = o.id AND p.pms_status = 'closed')::INTEGER AS closed_project_count,
  COUNT(DISTINCT p.id) FILTER (WHERE p.subject_clerk_id = o.id AND p.pms_status = 'delayed')::INTEGER AS delayed_project_count,
  COUNT(DISTINCT r.id) FILTER (WHERE r.recipient_officer_id = o.id AND r.status = 'pending')::INTEGER AS pending_routing_count
FROM public.officers o
LEFT JOIN public.projects p ON p.subject_clerk_id = o.id
LEFT JOIN public.routing_records r ON r.recipient_officer_id = o.id AND r.status = 'pending'
GROUP BY o.id, o.username, o.full_name, o.role, o.role_code, o.designation_id, o.is_active;

COMMIT;
