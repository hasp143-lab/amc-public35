-- =============================================================================
-- 20261218_003_rls_policies_and_atomic_rpcs.down.sql
-- STATUS  : ROLLBACK SCRIPT v3 — STAGING ONLY
-- PURPOSE : Reverses ONLY policies, guard triggers, RPCs, views, and amc_pms_*
--           helpers added in 003 v3.
--           NEVER drops or alters existing is_active_officer(), is_admin(),
--           can_upload_documents(), project_file_allowed(), or existing DMS policies.
-- =============================================================================

BEGIN;

DROP VIEW IF EXISTS public.v_officer_workload_summary;
DROP VIEW IF EXISTS public.v_project_document_index;
DROP VIEW IF EXISTS public.v_saturday_progress_report;
DROP VIEW IF EXISTS public.v_project_payment_summary;
DROP VIEW IF EXISTS public.v_budget_head_balances;

DROP FUNCTION IF EXISTS public.close_project_with_release_gate(BIGINT, BIGINT);
DROP FUNCTION IF EXISTS public.transfer_project_subject_clerk(BIGINT, BIGINT, DATE, TEXT);
DROP FUNCTION IF EXISTS public.transfer_budget_funds(TEXT, UUID, UUID, BIGINT, DATE, TEXT);
DROP FUNCTION IF EXISTS public.next_sequence_code(TEXT, TEXT, TEXT, INTEGER);

DO $$
DECLARE
  v_pk_name TEXT;
  v_pk_cols TEXT;
  v_has_multi_year BOOLEAN;
BEGIN
  IF to_regclass('public.numbering_counters') IS NULL THEN
    RETURN;
  END IF;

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

  IF v_pk_cols = 'counter_key,financial_year' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.numbering_counters GROUP BY counter_key HAVING count(*) > 1
    ) INTO v_has_multi_year;

    IF NOT v_has_multi_year THEN
      EXECUTE format('ALTER TABLE public.numbering_counters DROP CONSTRAINT %I', v_pk_name);
      ALTER TABLE public.numbering_counters
        ADD CONSTRAINT numbering_counters_pkey PRIMARY KEY (counter_key);
    ELSE
      RAISE NOTICE 'Skipping numbering_counters PK revert in 003.down because multi-year counter rows exist; 002.down will drop the table.';
    END IF;
  END IF;
END $$;

DROP POLICY IF EXISTS amc_pms_notifications_update ON public.notifications;
DROP POLICY IF EXISTS amc_pms_notifications_insert ON public.notifications;
DROP POLICY IF EXISTS amc_pms_notifications_read ON public.notifications;
DROP POLICY IF EXISTS amc_pms_weekly_update ON public.weekly_saturday_entries;
DROP POLICY IF EXISTS amc_pms_weekly_insert ON public.weekly_saturday_entries;
DROP POLICY IF EXISTS amc_pms_weekly_write ON public.weekly_saturday_entries;
DROP POLICY IF EXISTS amc_pms_weekly_read ON public.weekly_saturday_entries;
DROP POLICY IF EXISTS amc_pms_progress_photos_insert ON public.progress_photos;
DROP POLICY IF EXISTS amc_pms_progress_photos_read ON public.progress_photos;
DROP POLICY IF EXISTS amc_pms_routing_update ON public.routing_records;
DROP POLICY IF EXISTS amc_pms_routing_insert ON public.routing_records;
DROP POLICY IF EXISTS amc_pms_routing_read ON public.routing_records;
DROP POLICY IF EXISTS amc_pms_payment_certs_update ON public.payment_certificates;
DROP POLICY IF EXISTS amc_pms_payment_certs_insert ON public.payment_certificates;
DROP POLICY IF EXISTS amc_pms_payment_certs_write ON public.payment_certificates;
DROP POLICY IF EXISTS amc_pms_payment_certs_read ON public.payment_certificates;
DROP POLICY IF EXISTS amc_pms_voucher_lines_delete ON public.voucher_line_items;
DROP POLICY IF EXISTS amc_pms_voucher_lines_update ON public.voucher_line_items;
DROP POLICY IF EXISTS amc_pms_voucher_lines_insert ON public.voucher_line_items;
DROP POLICY IF EXISTS amc_pms_voucher_lines_write ON public.voucher_line_items;
DROP POLICY IF EXISTS amc_pms_voucher_lines_read ON public.voucher_line_items;
DROP POLICY IF EXISTS amc_pms_vouchers_update ON public.vouchers;
DROP POLICY IF EXISTS amc_pms_vouchers_insert ON public.vouchers;
DROP POLICY IF EXISTS amc_pms_vouchers_read ON public.vouchers;
DROP POLICY IF EXISTS amc_pms_extractions_update ON public.agreement_extractions;
DROP POLICY IF EXISTS amc_pms_extractions_insert ON public.agreement_extractions;
DROP POLICY IF EXISTS amc_pms_extractions_write ON public.agreement_extractions;
DROP POLICY IF EXISTS amc_pms_extractions_read ON public.agreement_extractions;
DROP POLICY IF EXISTS amc_pms_amendments_insert ON public.agreement_amendments;
DROP POLICY IF EXISTS amc_pms_amendments_read ON public.agreement_amendments;
DROP POLICY IF EXISTS amc_pms_agreements_update ON public.agreements;
DROP POLICY IF EXISTS amc_pms_agreements_insert ON public.agreements;
DROP POLICY IF EXISTS amc_pms_agreements_read ON public.agreements;
DROP POLICY IF EXISTS amc_pms_system_settings_admin_update ON public.system_settings;
DROP POLICY IF EXISTS amc_pms_system_settings_admin_insert ON public.system_settings;
DROP POLICY IF EXISTS amc_pms_system_settings_admin_write ON public.system_settings;
DROP POLICY IF EXISTS amc_pms_system_settings_read ON public.system_settings;
DROP POLICY IF EXISTS amc_pms_document_events_read ON public.document_events;
DROP POLICY IF EXISTS amc_pms_voucher_tax_snap_update ON public.voucher_tax_snapshots;
DROP POLICY IF EXISTS amc_pms_voucher_tax_snap_insert ON public.voucher_tax_snapshots;
DROP POLICY IF EXISTS amc_pms_voucher_tax_snap_write ON public.voucher_tax_snapshots;
DROP POLICY IF EXISTS amc_pms_voucher_tax_snap_read ON public.voucher_tax_snapshots;
DROP POLICY IF EXISTS amc_pms_audit_logs_insert ON public.audit_logs;
DROP POLICY IF EXISTS amc_pms_audit_logs_read ON public.audit_logs;
DROP POLICY IF EXISTS amc_pms_clerk_hist_insert ON public.subject_clerk_assignment_history;
DROP POLICY IF EXISTS amc_pms_clerk_hist_read ON public.subject_clerk_assignment_history;
DROP POLICY IF EXISTS amc_pms_project_num_hist_insert ON public.project_number_history;
DROP POLICY IF EXISTS amc_pms_project_num_hist_read ON public.project_number_history;
DROP POLICY IF EXISTS amc_pms_budget_tx_insert ON public.budget_transactions;
DROP POLICY IF EXISTS amc_pms_budget_tx_read ON public.budget_transactions;
DROP POLICY IF EXISTS amc_pms_contract_history_insert ON public.contract_history;
DROP POLICY IF EXISTS amc_pms_contract_history_read ON public.contract_history;
DROP POLICY IF EXISTS amc_pms_contracts_update ON public.contracts;
DROP POLICY IF EXISTS amc_pms_contracts_insert ON public.contracts;
DROP POLICY IF EXISTS amc_pms_contracts_write ON public.contracts;
DROP POLICY IF EXISTS amc_pms_contracts_read ON public.contracts;
DROP POLICY IF EXISTS amc_pms_allocations_admin_update ON public.annual_budget_allocations;
DROP POLICY IF EXISTS amc_pms_allocations_admin_insert ON public.annual_budget_allocations;
DROP POLICY IF EXISTS amc_pms_allocations_admin_write ON public.annual_budget_allocations;
DROP POLICY IF EXISTS amc_pms_allocations_read ON public.annual_budget_allocations;
DROP POLICY IF EXISTS amc_pms_heads_admin_update ON public.expenditure_heads;
DROP POLICY IF EXISTS amc_pms_heads_admin_insert ON public.expenditure_heads;
DROP POLICY IF EXISTS amc_pms_heads_admin_write ON public.expenditure_heads;
DROP POLICY IF EXISTS amc_pms_heads_read ON public.expenditure_heads;
DROP POLICY IF EXISTS amc_pms_counters_admin_write ON public.numbering_counters;
DROP POLICY IF EXISTS amc_pms_counters_read ON public.numbering_counters;
DROP POLICY IF EXISTS amc_pms_tax_rates_admin_insert ON public.tax_rate_history;
DROP POLICY IF EXISTS amc_pms_tax_rates_read ON public.tax_rate_history;
DROP POLICY IF EXISTS amc_pms_designations_admin_update ON public.designations;
DROP POLICY IF EXISTS amc_pms_designations_admin_insert ON public.designations;
DROP POLICY IF EXISTS amc_pms_designations_admin_write ON public.designations;
DROP POLICY IF EXISTS amc_pms_designations_read ON public.designations;

DROP TRIGGER IF EXISTS trg_payment_certs_guard_update ON public.payment_certificates;
DROP FUNCTION IF EXISTS public.amc_pms_guard_payment_certs_update();
DROP TRIGGER IF EXISTS trg_contracts_guard_update ON public.contracts;
DROP FUNCTION IF EXISTS public.amc_pms_guard_contracts_update();
DROP TRIGGER IF EXISTS trg_agreements_guard_mutation ON public.agreements;
DROP FUNCTION IF EXISTS public.amc_pms_guard_agreements_mutation();
DROP TRIGGER IF EXISTS trg_voucher_tax_snap_guard_draft ON public.voucher_tax_snapshots;
DROP FUNCTION IF EXISTS public.amc_pms_guard_voucher_tax_snap_draft_only();
DROP TRIGGER IF EXISTS trg_voucher_lines_guard_draft ON public.voucher_line_items;
DROP FUNCTION IF EXISTS public.amc_pms_guard_voucher_lines_draft_only();
DROP TRIGGER IF EXISTS trg_vouchers_guard_mutation ON public.vouchers;
DROP FUNCTION IF EXISTS public.amc_pms_guard_vouchers_mutation();
DROP TRIGGER IF EXISTS trg_notifications_guard_update ON public.notifications;
DROP FUNCTION IF EXISTS public.amc_pms_guard_notifications_update();
DROP TRIGGER IF EXISTS trg_routing_records_guard_update ON public.routing_records;
DROP FUNCTION IF EXISTS public.amc_pms_guard_routing_records_update();

DROP TRIGGER IF EXISTS trg_projects_guard_scoped_update ON public.projects;
DROP FUNCTION IF EXISTS public.amc_pms_guard_projects_scoped_update();
DROP POLICY IF EXISTS amc_pms_projects_update_scoped ON public.projects;

DROP FUNCTION IF EXISTS public.amc_pms_is_assigned_technical_officer(BIGINT);
DROP FUNCTION IF EXISTS public.amc_pms_is_assigned_subject_clerk(BIGINT);
DROP FUNCTION IF EXISTS public.amc_pms_current_officer_role();
DROP FUNCTION IF EXISTS public.amc_pms_is_active_admin();
DROP FUNCTION IF EXISTS public.amc_pms_current_officer_id();

COMMIT;
