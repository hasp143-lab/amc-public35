-- =============================================================================
-- 20261218_004_atomic_audit_and_workflow_rpcs.down.sql
-- STATUS  : ROLLBACK SCRIPT v1 — STAGING ONLY
-- =============================================================================

BEGIN;

DROP FUNCTION IF EXISTS public.upsert_weekly_saturday_entry_with_audit(BIGINT, DATE, NUMERIC, BIGINT);
DROP FUNCTION IF EXISTS public.save_agreement_amendment_with_audit(UUID, TEXT, DATE, TEXT, TEXT, TEXT, BIGINT, INTEGER, INTEGER, DATE);
DROP FUNCTION IF EXISTS public.update_contract_with_history(UUID, TEXT, BIGINT, TEXT, DATE, TEXT);
DROP FUNCTION IF EXISTS public.register_contract_with_history(BIGINT, TEXT, TEXT, UUID, TEXT, TEXT, BIGINT, BIGINT, DATE, TEXT);
DROP FUNCTION IF EXISTS public.reverse_voucher_payment_with_ledger(UUID, DATE, TEXT);
DROP FUNCTION IF EXISTS public.record_voucher_payment_with_ledger(UUID, DATE);
DROP FUNCTION IF EXISTS public.complete_routing_action_with_audit(UUID, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.route_document_with_audit(BIGINT, BIGINT, UUID, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.promote_project_to_agreement_number(BIGINT, UUID, TEXT, TEXT);

DROP FUNCTION IF EXISTS public.amc_pms_delete_draft_document_with_audit(BIGINT, BIGINT);
DROP FUNCTION IF EXISTS public.amc_pms_cancel_document_with_audit(BIGINT, BIGINT, TEXT);
DROP FUNCTION IF EXISTS public.amc_pms_replace_document_with_audit(BIGINT, BIGINT, TEXT, TEXT, BIGINT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.amc_pms_finalize_document_upload_with_audit(BIGINT, BIGINT, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, UUID, UUID, TEXT, INTEGER, BOOLEAN, JSONB);
DROP FUNCTION IF EXISTS public.amc_pms_create_officer_with_audit(BIGINT, TEXT, TEXT, TEXT, TEXT, UUID, UUID, BOOLEAN, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.amc_pms_next_sequence_code_internal(TEXT, TEXT, TEXT, INTEGER);

COMMIT;
