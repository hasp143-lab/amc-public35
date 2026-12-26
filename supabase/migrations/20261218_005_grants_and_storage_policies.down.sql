-- =============================================================================
-- 20261218_005_grants_and_storage_policies.down.sql
-- STATUS  : ROLLBACK SCRIPT v3 — STAGING ONLY
-- PURPOSE : Narrowly reverses ONLY the Storage policies, new private buckets,
--           and `authenticated` grants on AMC PMS tables/views/functions
--           introduced by migrations 002-005.
--           NEVER strips pre-existing `authenticated` privileges on core DMS
--           tables (`officers`, `projects`, `documents`), sequences
--           (`projects_id_seq`), or pre-existing helpers (`is_active_officer()`,
--           `is_admin()`, `can_upload_documents()`, `project_file_allowed()`).
-- =============================================================================

BEGIN;

-- 1. Drop Storage RLS policies created in 005
DROP POLICY IF EXISTS amc_pms_general_vouchers_guard_delete ON storage.objects;
DROP POLICY IF EXISTS amc_pms_general_vouchers_guard_update ON storage.objects;
DROP POLICY IF EXISTS amc_pms_general_vouchers_guard_insert ON storage.objects;
DROP POLICY IF EXISTS amc_pms_general_vouchers_guard_write ON storage.objects;
DROP POLICY IF EXISTS amc_pms_general_vouchers_storage_read ON storage.objects;
DROP POLICY IF EXISTS amc_pms_progress_photos_guard_delete ON storage.objects;
DROP POLICY IF EXISTS amc_pms_progress_photos_guard_update ON storage.objects;
DROP POLICY IF EXISTS amc_pms_progress_photos_storage_insert ON storage.objects;
DROP POLICY IF EXISTS amc_pms_progress_photos_storage_read ON storage.objects;

-- 2. Narrowly revoke `authenticated` privileges ONLY on new 002 tables & 003 views
DO $$
DECLARE
  v_rel TEXT;
  v_rels CONSTANT TEXT[] := ARRAY[
    'public.designations',
    'public.tax_rate_history',
    'public.numbering_counters',
    'public.expenditure_heads',
    'public.annual_budget_allocations',
    'public.contracts',
    'public.contract_history',
    'public.agreements',
    'public.agreement_amendments',
    'public.agreement_extractions',
    'public.vouchers',
    'public.voucher_line_items',
    'public.voucher_tax_snapshots',
    'public.budget_transactions',
    'public.payment_certificates',
    'public.project_number_history',
    'public.subject_clerk_assignment_history',
    'public.routing_records',
    'public.progress_photos',
    'public.weekly_saturday_entries',
    'public.notifications',
    'public.audit_logs',
    'public.document_events',
    'public.system_settings',
    'public.v_budget_head_balances',
    'public.v_project_payment_summary',
    'public.v_saturday_progress_report',
    'public.v_project_document_index',
    'public.v_officer_workload_summary'
  ];
BEGIN
  FOREACH v_rel IN ARRAY v_rels LOOP
    IF to_regclass(v_rel) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL PRIVILEGES ON %s FROM authenticated', v_rel);
    END IF;
  END LOOP;
END $$;

-- 3. Narrowly revoke `authenticated` EXECUTE ONLY on 003/004 AMC PMS functions
DO $$
DECLARE
  v_sig TEXT;
  v_sigs CONSTANT TEXT[] := ARRAY[
    'public.amc_pms_current_officer_id()',
    'public.amc_pms_is_active_admin()',
    'public.amc_pms_current_officer_role()',
    'public.amc_pms_is_assigned_subject_clerk(bigint)',
    'public.amc_pms_is_assigned_technical_officer(bigint)',
    'public.next_sequence_code(text, text, text, integer)',
    'public.transfer_budget_funds(text, uuid, uuid, bigint, date, text)',
    'public.transfer_project_subject_clerk(bigint, bigint, date, text)',
    'public.close_project_with_release_gate(bigint, bigint)',
    'public.promote_project_to_agreement_number(bigint, uuid, text, text)',
    'public.route_document_with_audit(bigint, bigint, uuid, text, text, text)',
    'public.complete_routing_action_with_audit(uuid, text, text)',
    'public.record_voucher_payment_with_ledger(uuid, date)',
    'public.reverse_voucher_payment_with_ledger(uuid, date, text)',
    'public.register_contract_with_history(bigint, text, text, uuid, text, text, bigint, bigint, date, text)',
    'public.update_contract_with_history(uuid, text, bigint, text, date, text)',
    'public.save_agreement_amendment_with_audit(uuid, text, date, text, text, text, bigint, integer, integer, date)',
    'public.upsert_weekly_saturday_entry_with_audit(bigint, date, numeric, bigint)'
  ];
BEGIN
  FOREACH v_sig IN ARRAY v_sigs LOOP
    IF to_regprocedure(v_sig) IS NOT NULL THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM authenticated', v_sig);
    END IF;
  END LOOP;
END $$;

-- 4. Remove empty buckets created by 005 (empty via Storage API first if objects exist)
DELETE FROM storage.buckets
WHERE id IN ('project_progress_photos', 'general_voucher_pdfs')
  AND NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = storage.buckets.id);

COMMIT;
