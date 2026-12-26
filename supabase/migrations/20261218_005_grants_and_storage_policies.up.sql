-- =============================================================================
-- 20261218_005_grants_and_storage_policies.up.sql
-- STATUS  : HARDENED v4 — STAGING ONLY (NEVER EXECUTE ON PRODUCTION WITHOUT APPROVAL)
-- PURPOSE : Explicit least-privilege PostgreSQL GRANTs for Staging
--           (hltxgalcobupxrblzsig), where automatic API grants for new tables
--           are DISABLED by default.
--           Also creates separate private Storage buckets for progress photos
--           and non-project general voucher PDFs WITHOUT modifying the
--           existing `project_documents` bucket or its RESTRICTIVE guards.
--
-- ROLE MODEL:
--   • PUBLIC / anon   : ZERO access to any AMC table, view, sequence, or RPC.
--   • authenticated   : Read access (governed by RLS) + scoped DML only where
--                       client CRUD is intended + EXECUTE on client-callable RPCs.
--                       Column-scoped UPDATE (is_read) on routing_records & notifications.
--                       NO direct DELETE on business/append-only/audit tables.
--                       NO direct INSERT on routing_records, audit_logs, or document_events.
--   • service_role    : Full access for trusted server-side Edge Functions only.
-- =============================================================================

BEGIN;

-- 1. Schema usage
REVOKE ALL ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON SCHEMA public FROM anon;
GRANT USAGE ON SCHEMA public TO authenticated, service_role;

-- 2. Revoke any accidental default grants from PUBLIC / anon
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon;

-- 3. Service Role (server-side Edge Functions ONLY — never exposed in browser)
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;

-- 4. Authenticated Role — Core Existing Tables (REVOKE first so no prior table-level grant can override column-scoped grants)
REVOKE ALL ON TABLE public.officers FROM authenticated;
GRANT SELECT ON public.officers TO authenticated;
GRANT UPDATE (full_name, preferred_language, updated_at, is_active, can_upload, role, role_code, designation_id)
  ON public.officers TO authenticated; -- Strictly gated by admin RLS + last-admin trigger

REVOKE ALL ON TABLE public.projects FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.projects TO authenticated;

REVOKE ALL ON TABLE public.documents FROM authenticated;
GRANT SELECT ON public.documents TO authenticated; -- PDF writes go ONLY through Edge Functions!
DO $$
DECLARE
  v_proj_seq TEXT;
BEGIN
  IF to_regclass('public.projects_id_seq') IS NOT NULL THEN
    GRANT USAGE, SELECT ON SEQUENCE public.projects_id_seq TO authenticated; -- For Admin project creation
  ELSE
    v_proj_seq := pg_get_serial_sequence('public.projects', 'id');
    IF v_proj_seq IS NOT NULL THEN
      EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE %s TO authenticated', v_proj_seq);
    END IF;
  END IF;
END $$;

-- 5. Authenticated Role — Supporting Business Tables (NO DELETE on permanent/audit records)
REVOKE ALL ON TABLE public.designations FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.designations TO authenticated;

REVOKE ALL ON TABLE public.expenditure_heads FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.expenditure_heads TO authenticated;

REVOKE ALL ON TABLE public.annual_budget_allocations FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.annual_budget_allocations TO authenticated;

REVOKE ALL ON TABLE public.contracts FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.contracts TO authenticated;

REVOKE ALL ON TABLE public.agreements FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.agreements TO authenticated;

REVOKE ALL ON TABLE public.agreement_extractions FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.agreement_extractions TO authenticated;

REVOKE ALL ON TABLE public.vouchers FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.vouchers TO authenticated;

REVOKE ALL ON TABLE public.voucher_line_items FROM authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.voucher_line_items TO authenticated; -- Editable only on draft vouchers

REVOKE ALL ON TABLE public.voucher_tax_snapshots FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.voucher_tax_snapshots TO authenticated;

REVOKE ALL ON TABLE public.payment_certificates FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.payment_certificates TO authenticated;

REVOKE ALL ON TABLE public.routing_records FROM authenticated;
GRANT SELECT, UPDATE (is_read) ON public.routing_records TO authenticated; -- Workflow routes/completions MUST use atomic RPCs!

REVOKE ALL ON TABLE public.weekly_saturday_entries FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.weekly_saturday_entries TO authenticated;

REVOKE ALL ON TABLE public.notifications FROM authenticated;
GRANT SELECT, INSERT, UPDATE (is_read) ON public.notifications TO authenticated; -- INSERT is Admin-only RLS; NO table-level UPDATE; recipients mark is_read only

REVOKE ALL ON TABLE public.system_settings FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.system_settings TO authenticated;

REVOKE ALL ON TABLE public.progress_photos FROM authenticated;
GRANT SELECT, INSERT ON public.progress_photos TO authenticated;

-- 6. Authenticated Role — Append-Only Tables (SELECT + INSERT only where allowed by RLS)
REVOKE ALL ON TABLE public.tax_rate_history FROM authenticated;
GRANT SELECT, INSERT ON public.tax_rate_history TO authenticated;

REVOKE ALL ON TABLE public.contract_history FROM authenticated;
GRANT SELECT, INSERT ON public.contract_history TO authenticated;

REVOKE ALL ON TABLE public.budget_transactions FROM authenticated;
GRANT SELECT, INSERT ON public.budget_transactions TO authenticated;

REVOKE ALL ON TABLE public.project_number_history FROM authenticated;
GRANT SELECT, INSERT ON public.project_number_history TO authenticated;

REVOKE ALL ON TABLE public.subject_clerk_assignment_history FROM authenticated;
GRANT SELECT, INSERT ON public.subject_clerk_assignment_history TO authenticated;

REVOKE ALL ON TABLE public.agreement_amendments FROM authenticated;
GRANT SELECT, INSERT ON public.agreement_amendments TO authenticated;

REVOKE ALL ON TABLE public.numbering_counters FROM authenticated;
GRANT SELECT ON public.numbering_counters TO authenticated; -- Mutated ONLY via RPCs!

-- Strictly server-written append-only logs (NO direct client INSERT/UPDATE/DELETE)
REVOKE ALL ON TABLE public.audit_logs FROM authenticated;
GRANT SELECT ON public.audit_logs TO authenticated;

REVOKE ALL ON TABLE public.document_events FROM authenticated;
GRANT SELECT ON public.document_events TO authenticated;

-- 7. Authenticated Role — Deduplicated Reporting Views (security_invoker = true)
REVOKE ALL ON TABLE public.v_budget_head_balances FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.v_budget_head_balances TO authenticated;

REVOKE ALL ON TABLE public.v_project_payment_summary FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.v_project_payment_summary TO authenticated;

REVOKE ALL ON TABLE public.v_saturday_progress_report FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.v_saturday_progress_report TO authenticated;

REVOKE ALL ON TABLE public.v_project_document_index FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.v_project_document_index TO authenticated;

REVOKE ALL ON TABLE public.v_officer_workload_summary FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.v_officer_workload_summary TO authenticated;

-- 8. Authenticated Role — RLS Helper Functions & Client-Callable Atomic RPCs
GRANT EXECUTE ON FUNCTION public.amc_pms_current_officer_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.amc_pms_is_active_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.amc_pms_current_officer_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.amc_pms_is_assigned_subject_clerk(BIGINT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.amc_pms_is_assigned_technical_officer(BIGINT) TO authenticated;

GRANT EXECUTE ON FUNCTION public.next_sequence_code(TEXT, TEXT, TEXT, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.transfer_budget_funds(TEXT, UUID, UUID, BIGINT, DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.transfer_project_subject_clerk(BIGINT, BIGINT, DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.close_project_with_release_gate(BIGINT, BIGINT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.promote_project_to_agreement_number(BIGINT, UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.route_document_with_audit(BIGINT, BIGINT, UUID, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_routing_action_with_audit(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_voucher_payment_with_ledger(UUID, DATE) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reverse_voucher_payment_with_ledger(UUID, DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.register_contract_with_history(BIGINT, TEXT, TEXT, UUID, TEXT, TEXT, BIGINT, BIGINT, DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_contract_with_history(UUID, TEXT, BIGINT, TEXT, DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_agreement_amendment_with_audit(UUID, TEXT, DATE, TEXT, TEXT, TEXT, BIGINT, INTEGER, INTEGER, DATE) TO authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_weekly_saturday_entry_with_audit(BIGINT, DATE, NUMERIC, BIGINT) TO authenticated;

-- 8b. Preserve EXECUTE for authenticated on pre-existing DMS helpers (only if present)
DO $$
BEGIN
  IF to_regprocedure('public.is_active_officer()') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION public.is_active_officer() TO authenticated;
  END IF;
  IF to_regprocedure('public.is_admin()') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
  END IF;
  IF to_regprocedure('public.can_upload_documents()') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION public.can_upload_documents() TO authenticated;
  END IF;
  IF to_regprocedure('public.project_file_allowed(text, text)') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION public.project_file_allowed(text, text) TO authenticated;
  END IF;
END $$;

-- 9. Explicitly block client execution on internal, trigger, & service_role-only Edge Function RPCs
REVOKE EXECUTE ON FUNCTION public.amc_pms_set_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.amc_pms_prevent_append_only_mutation() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.amc_pms_protect_last_active_admin() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.amc_pms_next_sequence_code_internal(TEXT, TEXT, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.amc_pms_create_officer_with_audit(BIGINT, TEXT, TEXT, TEXT, TEXT, UUID, UUID, BOOLEAN, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.amc_pms_finalize_document_upload_with_audit(BIGINT, BIGINT, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, UUID, UUID, TEXT, INTEGER, BOOLEAN, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.amc_pms_replace_document_with_audit(BIGINT, BIGINT, TEXT, TEXT, BIGINT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.amc_pms_cancel_document_with_audit(BIGINT, BIGINT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.amc_pms_delete_draft_document_with_audit(BIGINT, BIGINT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.amc_pms_guard_projects_scoped_update() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.amc_pms_guard_routing_records_update() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.amc_pms_guard_notifications_update() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.amc_pms_guard_vouchers_mutation() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.amc_pms_guard_voucher_lines_draft_only() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.amc_pms_guard_voucher_tax_snap_draft_only() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.amc_pms_guard_agreements_mutation() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.amc_pms_guard_contracts_update() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.amc_pms_guard_payment_certs_update() FROM PUBLIC, anon, authenticated;
DO $$
BEGIN
  IF to_regprocedure('public.amc_pms_guard_officers_mutation()') IS NOT NULL THEN
    REVOKE EXECUTE ON FUNCTION public.amc_pms_guard_officers_mutation() FROM PUBLIC, anon, authenticated;
  END IF;
END $$;

-- 10. Separate Private Storage Buckets (NEVER modifies existing `project_documents`!)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('project_progress_photos', 'project_progress_photos', FALSE, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('general_voucher_pdfs', 'general_voucher_pdfs', FALSE, 20971520, ARRAY['application/pdf'])
ON CONFLICT (id) DO UPDATE
SET public = FALSE,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Progress Photos Storage RLS: active officers can read; assigned TO/ATO/Subject Clerk/Admin can upload
-- ONLY to existing, non-archived, non-closed projects; NO UPDATE/DELETE
DROP POLICY IF EXISTS amc_pms_progress_photos_storage_read ON storage.objects;
CREATE POLICY amc_pms_progress_photos_storage_read
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'project_progress_photos'
    AND public.is_active_officer()
  );

DROP POLICY IF EXISTS amc_pms_progress_photos_storage_insert ON storage.objects;
CREATE POLICY amc_pms_progress_photos_storage_insert
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'project_progress_photos'
    AND name ~ '^projects/[1-9][0-9]{0,18}/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}\.(jpg|jpeg|png|webp|JPG|JPEG|PNG|WEBP)$'
    AND EXISTS (
      SELECT 1
      FROM public.projects p
      WHERE p.id = (
        CASE
          WHEN name ~ '^projects/[1-9][0-9]{0,17}/' THEN split_part(name, '/', 2)::BIGINT
          WHEN name ~ '^projects/[1-9][0-9]{18}/' AND split_part(name, '/', 2) <= '9223372036854775807' THEN split_part(name, '/', 2)::BIGINT
          ELSE NULL
        END
      )
        AND p.archived_at IS NULL
        AND p.pms_status <> 'closed'
    )
    AND (
      public.amc_pms_is_active_admin()
      OR public.amc_pms_is_assigned_technical_officer(
        CASE
          WHEN name ~ '^projects/[1-9][0-9]{0,17}/' THEN split_part(name, '/', 2)::BIGINT
          WHEN name ~ '^projects/[1-9][0-9]{18}/' AND split_part(name, '/', 2) <= '9223372036854775807' THEN split_part(name, '/', 2)::BIGINT
          ELSE NULL
        END
      )
      OR public.amc_pms_is_assigned_subject_clerk(
        CASE
          WHEN name ~ '^projects/[1-9][0-9]{0,17}/' THEN split_part(name, '/', 2)::BIGINT
          WHEN name ~ '^projects/[1-9][0-9]{18}/' AND split_part(name, '/', 2) <= '9223372036854775807' THEN split_part(name, '/', 2)::BIGINT
          ELSE NULL
        END
      )
    )
  );

DROP POLICY IF EXISTS amc_pms_progress_photos_guard_update ON storage.objects;
CREATE POLICY amc_pms_progress_photos_guard_update
  ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (bucket_id IS DISTINCT FROM 'project_progress_photos')
  WITH CHECK (bucket_id IS DISTINCT FROM 'project_progress_photos');

DROP POLICY IF EXISTS amc_pms_progress_photos_guard_delete ON storage.objects;
CREATE POLICY amc_pms_progress_photos_guard_delete
  ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
  USING (bucket_id IS DISTINCT FROM 'project_progress_photos');

-- General (non-project) Voucher PDFs Storage RLS: active officers can read; writes server-side only (service_role)
DROP POLICY IF EXISTS amc_pms_general_vouchers_storage_read ON storage.objects;
CREATE POLICY amc_pms_general_vouchers_storage_read
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'general_voucher_pdfs'
    AND public.is_active_officer()
  );

DROP POLICY IF EXISTS amc_pms_general_vouchers_guard_insert ON storage.objects;
DROP POLICY IF EXISTS amc_pms_general_vouchers_guard_write ON storage.objects;
CREATE POLICY amc_pms_general_vouchers_guard_insert
  ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (bucket_id IS DISTINCT FROM 'general_voucher_pdfs');

DROP POLICY IF EXISTS amc_pms_general_vouchers_guard_update ON storage.objects;
CREATE POLICY amc_pms_general_vouchers_guard_update
  ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (bucket_id IS DISTINCT FROM 'general_voucher_pdfs')
  WITH CHECK (bucket_id IS DISTINCT FROM 'general_voucher_pdfs');

DROP POLICY IF EXISTS amc_pms_general_vouchers_guard_delete ON storage.objects;
CREATE POLICY amc_pms_general_vouchers_guard_delete
  ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
  USING (bucket_id IS DISTINCT FROM 'general_voucher_pdfs');

COMMIT;
