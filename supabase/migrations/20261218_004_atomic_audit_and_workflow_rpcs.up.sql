-- =============================================================================
-- 20261218_004_atomic_audit_and_workflow_rpcs.up.sql
-- STATUS  : HARDENED v4 — STAGING ONLY (NEVER EXECUTE ON PRODUCTION WITHOUT APPROVAL)
-- PURPOSE : Single-transaction PostgreSQL RPCs guaranteeing atomic audit logging,
--           append-only document_events history, zero burned DOC-001 sequence
--           numbers, and transactional integrity across ALL AMC Unified System
--           modules:
--             A. Internal sequence allocator (safe for service_role RPCs where
--                auth.uid() is NULL; revoked from PUBLIC/anon/authenticated)
--             B. Edge Function atomic RPCs (EXECUTE granted to service_role ONLY):
--                  • amc_pms_create_officer_with_audit
--                  • amc_pms_finalize_document_upload_with_audit
--                  • amc_pms_replace_document_with_audit
--                  • amc_pms_cancel_document_with_audit
--                  • amc_pms_delete_draft_document_with_audit
--             C. Client-callable atomic module RPCs (EXECUTE granted to authenticated ONLY):
--                  • promote_project_to_agreement_number
--                  • route_document_with_audit
--                  • complete_routing_action_with_audit
--                  • record_voucher_payment_with_ledger
--                  • reverse_voucher_payment_with_ledger
--                  • register_contract_with_history
--                  • update_contract_with_history
--                  • save_agreement_amendment_with_audit
--                  • upsert_weekly_saturday_entry_with_audit
--             D. Explicit self-contained REVOKE / GRANT EXECUTE permissions
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- A. Internal sequence helper (NOT granted to anon/authenticated)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.amc_pms_next_sequence_code_internal(
  p_counter_key TEXT,
  p_financial_year TEXT,
  p_prefix TEXT,
  p_pad_width INTEGER DEFAULT 3
)
RETURNS TABLE (sequence_number INTEGER, formatted_code TEXT)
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
  IF v_key = '' OR v_year = '' THEN
    RAISE EXCEPTION 'counter_key and financial_year are required.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.numbering_counters (
    counter_key, financial_year, prefix, last_sequence, last_formatted_value
  )
  VALUES (v_key, v_year, v_prefix, 0, '')
  ON CONFLICT (counter_key, financial_year) DO NOTHING;

  SELECT c.last_sequence + 1 INTO v_next
  FROM public.numbering_counters c
  WHERE c.counter_key = v_key
    AND c.financial_year = v_year
  FOR UPDATE;

  v_code := v_prefix || lpad(v_next::text, v_width, '0');

  UPDATE public.numbering_counters
  SET last_sequence = v_next,
      last_formatted_value = v_code,
      prefix = v_prefix,
      updated_at = NOW()
  WHERE counter_key = v_key
    AND financial_year = v_year;

  RETURN QUERY SELECT v_next, v_code;
END;
$$;

-- -----------------------------------------------------------------------------
-- B. Edge Function Atomic RPCs (service_role ONLY — revoked from PUBLIC/anon/authenticated)
-- -----------------------------------------------------------------------------

-- B1. Atomic Officer Insert + Audit Log
CREATE OR REPLACE FUNCTION public.amc_pms_create_officer_with_audit(
  p_actor_officer_id BIGINT,
  p_username TEXT,
  p_full_name TEXT,
  p_role TEXT,
  p_role_code TEXT,
  p_designation_id UUID,
  p_auth_user_id UUID,
  p_can_upload BOOLEAN,
  p_preferred_language TEXT,
  p_email_source TEXT
)
RETURNS public.officers
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_new_officer public.officers;
  v_clean_role TEXT := lower(trim(COALESCE(p_role, 'officer')));
  v_clean_role_code TEXT := NULLIF(lower(trim(COALESCE(p_role_code, ''))), '');
  v_clean_lang TEXT := CASE WHEN lower(trim(COALESCE(p_preferred_language, 'si'))) = 'en' THEN 'en' ELSE 'si' END;
  v_clean_username TEXT := lower(trim(COALESCE(p_username, '')));
  v_clean_full_name TEXT := trim(COALESCE(p_full_name, ''));
BEGIN
  IF p_actor_officer_id IS NULL OR p_actor_officer_id <= 0 THEN
    RAISE EXCEPTION 'Forbidden: Active administrator required.' USING ERRCODE = '42501';
  END IF;

  SELECT id, role, role_code, is_active INTO v_actor
  FROM public.officers
  WHERE id = p_actor_officer_id;

  IF NOT FOUND OR v_actor.is_active IS DISTINCT FROM TRUE
     OR (lower(trim(COALESCE(v_actor.role, ''))) <> 'admin' AND lower(trim(COALESCE(v_actor.role_code, ''))) <> 'admin') THEN
    RAISE EXCEPTION 'Forbidden: Active administrator required.' USING ERRCODE = '42501';
  END IF;

  IF v_clean_username = '' OR v_clean_username = '-' THEN
    RAISE EXCEPTION 'Invalid username.' USING ERRCODE = '22023';
  END IF;
  IF v_clean_full_name = '' THEN
    RAISE EXCEPTION 'full_name is required.' USING ERRCODE = '22023';
  END IF;
  IF v_clean_role NOT IN ('admin', 'officer') THEN
    RAISE EXCEPTION 'role must be admin or officer.' USING ERRCODE = '22023';
  END IF;
  IF v_clean_role_code IS NOT NULL AND v_clean_role_code NOT IN (
    'admin', 'subject_officer', 'technical_officer', 'assistant_technical_officer',
    'municipal_engineer', 'accountant', 'commissioner', 'mayor', 'planning_officer', 'viewer'
  ) THEN
    RAISE EXCEPTION 'Unsupported role_code value.' USING ERRCODE = '22023';
  END IF;
  IF v_clean_role_code IS NOT NULL AND ((v_clean_role = 'admin') <> (v_clean_role_code = 'admin')) THEN
    RAISE EXCEPTION 'role and role_code mismatch on admin privilege.' USING ERRCODE = '22023';
  END IF;

  IF p_designation_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.designations d WHERE d.id = p_designation_id AND d.is_active = TRUE) THEN
      RAISE EXCEPTION 'designation_id not found or inactive.' USING ERRCODE = '23503';
    END IF;
  END IF;

  INSERT INTO public.officers (
    username, full_name, role, role_code, designation_id, auth_user_id,
    is_active, can_upload, preferred_language
  ) VALUES (
    v_clean_username,
    v_clean_full_name,
    v_clean_role,
    v_clean_role_code,
    p_designation_id,
    p_auth_user_id,
    TRUE,
    CASE WHEN v_clean_role = 'admin' THEN TRUE ELSE COALESCE(p_can_upload, FALSE) END,
    v_clean_lang
  )
  RETURNING * INTO v_new_officer;

  INSERT INTO public.audit_logs (
    actor_officer_id, entity_table, entity_id, action, details
  ) VALUES (
    p_actor_officer_id,
    'officers',
    v_new_officer.id::text,
    'CREATE_OFFICER',
    jsonb_build_object(
      'username', v_new_officer.username,
      'email_source', COALESCE(p_email_source, 'provided'),
      'role', v_new_officer.role,
      'role_code', v_new_officer.role_code,
      'designation_id', v_new_officer.designation_id,
      'can_upload', v_new_officer.can_upload,
      'preferred_language', v_new_officer.preferred_language
    )
  );

  RETURN v_new_officer;
END;
$$;

-- B2. Atomic Document Upload Finalization (sequence + insert + document_events + audit_logs)
--     Guarantees ZERO burned DOC-001 sequence numbers if insert or audit fails.
CREATE OR REPLACE FUNCTION public.amc_pms_finalize_document_upload_with_audit(
  p_actor_officer_id BIGINT,
  p_project_id BIGINT,
  p_document_name TEXT,
  p_file_path TEXT,
  p_document_type TEXT,
  p_description TEXT,
  p_file_name TEXT,
  p_file_size BIGINT,
  p_section TEXT,
  p_doc_status TEXT,
  p_linked_agreement_id UUID,
  p_linked_voucher_id UUID,
  p_sha256_checksum TEXT,
  p_estimated_page_count INTEGER,
  p_is_release_voucher BOOLEAN,
  p_metadata JSONB
)
RETURNS public.documents
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_proj RECORD;
  v_is_admin BOOLEAN;
  v_actor_role TEXT;
  v_authorized BOOLEAN := FALSE;
  v_is_progress_to BOOLEAN := FALSE;
  v_folder_number TEXT;
  v_seq INTEGER := NULL;
  v_code TEXT := NULL;
  v_saved_at TIMESTAMPTZ := NULL;
  v_target_status TEXT := lower(trim(COALESCE(p_doc_status, 'draft')));
  v_clean_section TEXT := NULLIF(lower(trim(COALESCE(p_section, ''))), '');
  v_doc_name TEXT := trim(COALESCE(p_document_name, ''));
  v_file_name TEXT := trim(COALESCE(p_file_name, ''));
  v_clean_sha256 TEXT := NULLIF(lower(trim(COALESCE(p_sha256_checksum, ''))), '');
  v_doc public.documents;
BEGIN
  IF p_actor_officer_id IS NULL OR p_actor_officer_id <= 0 THEN
    RAISE EXCEPTION 'Forbidden: Active officer required.' USING ERRCODE = '42501';
  END IF;
  IF p_project_id IS NULL OR p_project_id <= 0 THEN
    RAISE EXCEPTION 'A valid positive integer p_project_id is required.' USING ERRCODE = '22023';
  END IF;
  IF v_clean_section IS NOT NULL AND v_clean_section NOT IN (
    'letters', 'estimates', 'fsc', 'agreement', 'vouchers',
    'progress', 'bills', 'completion', 'deposits'
  ) THEN
    RAISE EXCEPTION 'Invalid document section.' USING ERRCODE = '22023';
  END IF;
  IF v_target_status NOT IN ('draft', 'saved') THEN
    RAISE EXCEPTION 'doc_status on upload must be draft or saved.' USING ERRCODE = '22023';
  END IF;
  IF v_doc_name = '' OR v_file_name = '' THEN
    RAISE EXCEPTION 'document_name and file_name are required.' USING ERRCODE = '22023';
  END IF;
  IF p_metadata IS NOT NULL AND jsonb_typeof(p_metadata) <> 'object' THEN
    RAISE EXCEPTION 'metadata must be a valid JSON object.' USING ERRCODE = '22023';
  END IF;

  IF p_file_path IS NULL OR p_file_path !~* '^projects/[1-9][0-9]{0,18}/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.pdf$' THEN
    RAISE EXCEPTION 'Invalid storage file_path format; expected projects/{project_id}/{uuid}.pdf.' USING ERRCODE = '22023';
  END IF;
  IF split_part(p_file_path, '/', 2) <> p_project_id::text THEN
    RAISE EXCEPTION 'Storage file_path project segment does not match p_project_id.' USING ERRCODE = '22023';
  END IF;
  IF p_file_size IS NULL OR p_file_size <= 0 OR p_file_size > 20971520 THEN
    RAISE EXCEPTION 'PDF file_size must be between 1 byte and 20 MB (20,971,520 bytes).' USING ERRCODE = '22023';
  END IF;

  SELECT id, role, role_code, is_active, can_upload INTO v_actor
  FROM public.officers
  WHERE id = p_actor_officer_id;

  IF NOT FOUND OR v_actor.is_active IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Forbidden: Active officer required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_proj
  FROM public.projects
  WHERE id = p_project_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Project not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_proj.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'Conflict: Cannot upload documents to an archived project.' USING ERRCODE = '23514';
  END IF;
  IF v_proj.pms_status = 'closed' THEN
    RAISE EXCEPTION 'Conflict: Cannot upload documents to a closed project.' USING ERRCODE = '23514';
  END IF;

  v_is_admin := (
    lower(trim(COALESCE(v_actor.role, ''))) = 'admin'
    OR lower(trim(COALESCE(v_actor.role_code, ''))) = 'admin'
  );
  v_actor_role := COALESCE(
    NULLIF(lower(trim(v_actor.role_code)), ''),
    NULLIF(lower(trim(v_actor.role)), ''),
    ''
  );

  IF v_is_admin THEN
    v_authorized := TRUE;
  ELSIF v_actor.can_upload = TRUE AND v_actor_role = 'subject_officer' AND v_proj.subject_clerk_id = p_actor_officer_id THEN
    v_authorized := TRUE;
  ELSIF v_actor.can_upload = TRUE AND v_clean_section = 'progress'
        AND v_actor_role IN ('technical_officer', 'assistant_technical_officer')
        AND (v_proj.assigned_to_officer_id = p_actor_officer_id OR v_proj.assigned_ato_officer_id = p_actor_officer_id) THEN
    v_authorized := TRUE;
    v_is_progress_to := TRUE;
  END IF;

  IF NOT v_authorized THEN
    RAISE EXCEPTION 'Forbidden: Caller is not authorized to upload to this project.' USING ERRCODE = '42501';
  END IF;

  IF v_is_progress_to AND (COALESCE(p_is_release_voucher, FALSE) = TRUE OR p_linked_agreement_id IS NOT NULL OR p_linked_voucher_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Forbidden: Technical Officers may only upload progress documents without release voucher or financial links.' USING ERRCODE = '42501';
  END IF;

  IF p_linked_agreement_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.agreements a
      WHERE a.id = p_linked_agreement_id AND (a.project_id IS NULL OR a.project_id = p_project_id)
    ) THEN
      RAISE EXCEPTION 'Conflict: linked_agreement_id does not exist or belongs to a different project.' USING ERRCODE = '23514';
    END IF;
  END IF;

  IF p_linked_voucher_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.vouchers v
      WHERE v.id = p_linked_voucher_id AND (v.project_id IS NULL OR v.project_id = p_project_id)
    ) THEN
      RAISE EXCEPTION 'Conflict: linked_voucher_id does not exist or belongs to a different project.' USING ERRCODE = '23514';
    END IF;
  END IF;

  v_folder_number := COALESCE(
    NULLIF(trim(v_proj.active_folder_number), ''),
    NULLIF(trim(v_proj.temporary_folder_number), ''),
    NULLIF(trim(v_proj.project_number), ''),
    p_project_id::text
  );

  IF v_target_status = 'saved' THEN
    -- Project document numbering is project-lifetime (uq_documents_project_sequence is on (project_id, document_sequence)),
    -- so pass 'PROJECT' to prevent resetting DOC-001 if projects.financial_year changes.
    SELECT s.sequence_number, s.formatted_code
    INTO v_seq, v_code
    FROM public.amc_pms_next_sequence_code_internal('doc_project_' || p_project_id::text, 'PROJECT', 'DOC-', 3) s;
    v_saved_at := NOW();
  END IF;

  INSERT INTO public.documents (
    project_id, document_name, file_path, officer_id, document_type, description,
    file_name, file_size, mime_type, folder_number_at_save, section,
    document_sequence, document_code, doc_status, saved_at,
    linked_agreement_id, linked_voucher_id, storage_bucket,
    sha256_checksum, estimated_page_count, is_release_voucher, metadata
  ) VALUES (
    p_project_id, v_doc_name, p_file_path, p_actor_officer_id,
    COALESCE(NULLIF(trim(p_document_type), ''), COALESCE(v_clean_section, 'general')),
    COALESCE(p_description, ''),
    v_file_name, p_file_size, 'application/pdf', v_folder_number, v_clean_section,
    v_seq, v_code, v_target_status, v_saved_at,
    p_linked_agreement_id, p_linked_voucher_id, 'project_documents',
    v_clean_sha256, GREATEST(COALESCE(p_estimated_page_count, 1), 1),
    COALESCE(p_is_release_voucher, FALSE),
    COALESCE(p_metadata, '{}'::jsonb)
  )
  RETURNING * INTO v_doc;

  INSERT INTO public.document_events (
    document_id, project_id, event_type, document_code, new_file_path, new_sha256, metadata, actor_officer_id
  ) VALUES (
    v_doc.id, p_project_id,
    CASE WHEN v_target_status = 'saved' THEN 'UPLOADED_SAVED' ELSE 'UPLOADED_DRAFT' END,
    v_code, p_file_path, v_clean_sha256,
    jsonb_build_object('section', v_clean_section, 'file_size', p_file_size),
    p_actor_officer_id
  );

  INSERT INTO public.audit_logs (
    actor_officer_id, entity_table, entity_id, action, details
  ) VALUES (
    p_actor_officer_id,
    'documents',
    v_doc.id::text,
    'UPLOAD_DOCUMENT',
    jsonb_build_object(
      'project_id', p_project_id::text,
      'file_path', p_file_path,
      'section', v_clean_section,
      'doc_status', v_target_status,
      'document_code', v_code,
      'file_size', p_file_size,
      'sha256_checksum', v_clean_sha256
    )
  );

  RETURN v_doc;
END;
$$;

-- B3. Atomic Document Replacement (immutability re-check + update + document_events + audit_logs)
CREATE OR REPLACE FUNCTION public.amc_pms_replace_document_with_audit(
  p_actor_officer_id BIGINT,
  p_document_id BIGINT,
  p_new_file_path TEXT,
  p_new_file_name TEXT,
  p_new_file_size BIGINT,
  p_new_sha256 TEXT,
  p_new_description TEXT DEFAULT NULL
)
RETURNS TABLE (updated_doc public.documents, previous_file_path TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_doc public.documents;
  v_proj RECORD;
  v_is_admin BOOLEAN;
  v_actor_role TEXT;
  v_authorized BOOLEAN := FALSE;
  v_prev_path TEXT;
  v_prev_sha TEXT;
  v_clean_file_name TEXT := trim(COALESCE(p_new_file_name, ''));
  v_clean_sha256 TEXT := NULLIF(lower(trim(COALESCE(p_new_sha256, ''))), '');
BEGIN
  IF p_actor_officer_id IS NULL OR p_actor_officer_id <= 0 THEN
    RAISE EXCEPTION 'Forbidden: Active officer required.' USING ERRCODE = '42501';
  END IF;
  IF p_document_id IS NULL OR p_document_id <= 0 THEN
    RAISE EXCEPTION 'A valid positive integer p_document_id is required.' USING ERRCODE = '22023';
  END IF;
  IF v_clean_file_name = '' THEN
    RAISE EXCEPTION 'file_name is required.' USING ERRCODE = '22023';
  END IF;
  IF p_new_file_path IS NULL OR p_new_file_path !~* '^projects/[1-9][0-9]{0,18}/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.pdf$' THEN
    RAISE EXCEPTION 'Invalid storage file_path format; expected projects/{project_id}/{uuid}.pdf.' USING ERRCODE = '22023';
  END IF;
  IF p_new_file_size IS NULL OR p_new_file_size <= 0 OR p_new_file_size > 20971520 THEN
    RAISE EXCEPTION 'PDF file_size must be between 1 byte and 20 MB (20,971,520 bytes).' USING ERRCODE = '22023';
  END IF;

  SELECT id, role, role_code, is_active, can_upload INTO v_actor
  FROM public.officers
  WHERE id = p_actor_officer_id;
  IF NOT FOUND OR v_actor.is_active IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Forbidden: Active officer required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_doc FROM public.documents WHERE id = p_document_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Document not found.' USING ERRCODE = 'P0002';
  END IF;
  IF split_part(p_new_file_path, '/', 2) <> v_doc.project_id::text THEN
    RAISE EXCEPTION 'Storage file_path project segment does not match document project_id.' USING ERRCODE = '22023';
  END IF;
  IF COALESCE(v_doc.storage_bucket, 'project_documents') <> 'project_documents' THEN
    RAISE EXCEPTION 'Conflict: Document does not belong to project_documents bucket.' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_proj FROM public.projects WHERE id = v_doc.project_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parent project not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_proj.archived_at IS NOT NULL OR v_proj.pms_status = 'closed' THEN
    RAISE EXCEPTION 'Conflict: Cannot replace documents in an archived or closed project.' USING ERRCODE = '23514';
  END IF;

  v_is_admin := (
    lower(trim(COALESCE(v_actor.role, ''))) = 'admin'
    OR lower(trim(COALESCE(v_actor.role_code, ''))) = 'admin'
  );
  v_actor_role := COALESCE(
    NULLIF(lower(trim(v_actor.role_code)), ''),
    NULLIF(lower(trim(v_actor.role)), ''),
    ''
  );
  IF v_is_admin THEN
    v_authorized := TRUE;
  ELSIF v_actor.can_upload = TRUE AND v_actor_role = 'subject_officer' AND v_proj.subject_clerk_id = p_actor_officer_id THEN
    v_authorized := TRUE;
  ELSIF v_actor.can_upload = TRUE AND v_doc.section = 'progress'
        AND v_actor_role IN ('technical_officer', 'assistant_technical_officer')
        AND (v_proj.assigned_to_officer_id = p_actor_officer_id OR v_proj.assigned_ato_officer_id = p_actor_officer_id) THEN
    v_authorized := TRUE;
  END IF;
  IF NOT v_authorized THEN
    RAISE EXCEPTION 'Forbidden: Caller is not authorized to replace this document.' USING ERRCODE = '42501';
  END IF;

  IF v_doc.doc_status NOT IN ('draft', 'returned_for_correction') THEN
    RAISE EXCEPTION 'Conflict: Only draft or returned_for_correction documents may be replaced.' USING ERRCODE = '23514';
  END IF;
  IF v_doc.is_release_voucher = TRUE OR v_proj.closure_release_voucher_doc_id = v_doc.id THEN
    RAISE EXCEPTION 'Conflict: Release voucher PDFs are immutable.' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.agreements a WHERE a.signed_pdf_document_id = v_doc.id AND a.status IN ('signed', 'amended', 'terminated')) THEN
    RAISE EXCEPTION 'Conflict: Signed agreement PDFs are immutable.' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.vouchers v WHERE v.pdf_document_id = v_doc.id AND v.payment_status = 'paid') THEN
    RAISE EXCEPTION 'Conflict: Paid voucher PDFs are immutable.' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.payment_certificates pc WHERE pc.document_id = v_doc.id AND pc.status IN ('approved', 'paid')) THEN
    RAISE EXCEPTION 'Conflict: Documents linked to approved or paid payment certificates are immutable.' USING ERRCODE = '23514';
  END IF;

  v_prev_path := v_doc.file_path;
  v_prev_sha := v_doc.sha256_checksum;

  UPDATE public.documents
  SET file_path = p_new_file_path,
      file_name = v_clean_file_name,
      file_size = p_new_file_size,
      mime_type = 'application/pdf',
      sha256_checksum = v_clean_sha256,
      description = COALESCE(p_new_description, description),
      updated_at = NOW()
  WHERE id = v_doc.id
  RETURNING * INTO v_doc;

  INSERT INTO public.document_events (
    document_id, project_id, event_type, document_code,
    previous_file_path, new_file_path, previous_sha256, new_sha256,
    metadata, actor_officer_id
  ) VALUES (
    v_doc.id, v_doc.project_id, 'REPLACED_PDF', v_doc.document_code,
    v_prev_path, p_new_file_path, v_prev_sha, v_clean_sha256,
    jsonb_build_object('file_size', p_new_file_size), p_actor_officer_id
  );

  INSERT INTO public.audit_logs (
    actor_officer_id, entity_table, entity_id, action, details
  ) VALUES (
    p_actor_officer_id,
    'documents',
    v_doc.id::text,
    'REPLACE_DOCUMENT',
    jsonb_build_object(
      'project_id', v_doc.project_id::text,
      'document_code', v_doc.document_code,
      'previous_file_path', v_prev_path,
      'new_file_path', p_new_file_path,
      'previous_sha256', v_prev_sha,
      'new_sha256', v_clean_sha256,
      'file_size', p_new_file_size
    )
  );

  RETURN QUERY SELECT v_doc, v_prev_path;
END;
$$;

-- B4. Atomic Document Cancellation (never deletes or reuses DOC-001 number)
CREATE OR REPLACE FUNCTION public.amc_pms_cancel_document_with_audit(
  p_actor_officer_id BIGINT,
  p_document_id BIGINT,
  p_cancel_reason TEXT
)
RETURNS public.documents
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_doc public.documents;
  v_proj RECORD;
  v_is_admin BOOLEAN;
  v_actor_role TEXT;
  v_reason TEXT := trim(COALESCE(p_cancel_reason, ''));
BEGIN
  IF p_actor_officer_id IS NULL OR p_actor_officer_id <= 0 THEN
    RAISE EXCEPTION 'Forbidden: Active officer required.' USING ERRCODE = '42501';
  END IF;
  IF p_document_id IS NULL OR p_document_id <= 0 THEN
    RAISE EXCEPTION 'A valid positive integer p_document_id is required.' USING ERRCODE = '22023';
  END IF;
  IF v_reason = '' THEN
    RAISE EXCEPTION 'cancel_reason is mandatory when cancelling a document.' USING ERRCODE = '22023';
  END IF;

  SELECT id, role, role_code, is_active, can_upload INTO v_actor FROM public.officers WHERE id = p_actor_officer_id;
  IF NOT FOUND OR v_actor.is_active IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Forbidden: Active officer required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_doc FROM public.documents WHERE id = p_document_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Document not found.' USING ERRCODE = 'P0002';
  END IF;
  IF COALESCE(v_doc.storage_bucket, 'project_documents') <> 'project_documents' THEN
    RAISE EXCEPTION 'Conflict: Document does not belong to project_documents bucket.' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_proj FROM public.projects WHERE id = v_doc.project_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parent project not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_proj.archived_at IS NOT NULL OR v_proj.pms_status = 'closed' THEN
    RAISE EXCEPTION 'Conflict: Cannot cancel documents in an archived or closed project.' USING ERRCODE = '23514';
  END IF;

  v_is_admin := (
    lower(trim(COALESCE(v_actor.role, ''))) = 'admin'
    OR lower(trim(COALESCE(v_actor.role_code, ''))) = 'admin'
  );
  v_actor_role := COALESCE(
    NULLIF(lower(trim(v_actor.role_code)), ''),
    NULLIF(lower(trim(v_actor.role)), ''),
    ''
  );
  IF NOT (v_is_admin OR (v_actor.can_upload = TRUE AND v_actor_role = 'subject_officer' AND v_proj.subject_clerk_id = p_actor_officer_id)) THEN
    RAISE EXCEPTION 'Forbidden: Only active admin or assigned Subject Clerk can cancel documents.' USING ERRCODE = '42501';
  END IF;

  IF v_doc.doc_status = 'cancelled' THEN
    RAISE EXCEPTION 'Conflict: Document is already cancelled.' USING ERRCODE = '23514';
  END IF;
  IF v_doc.is_release_voucher = TRUE OR v_proj.closure_release_voucher_doc_id = v_doc.id THEN
    RAISE EXCEPTION 'Conflict: Release voucher PDFs are immutable.' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.agreements a WHERE a.signed_pdf_document_id = v_doc.id AND a.status IN ('signed', 'amended', 'terminated')) THEN
    RAISE EXCEPTION 'Conflict: Signed agreement PDFs are immutable.' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.vouchers v WHERE v.pdf_document_id = v_doc.id AND v.payment_status = 'paid') THEN
    RAISE EXCEPTION 'Conflict: Paid voucher PDFs are immutable.' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.payment_certificates pc WHERE pc.document_id = v_doc.id AND pc.status IN ('approved', 'paid')) THEN
    RAISE EXCEPTION 'Conflict: Documents linked to approved or paid payment certificates are immutable.' USING ERRCODE = '23514';
  END IF;

  UPDATE public.documents
  SET doc_status = 'cancelled',
      cancel_reason = v_reason,
      updated_at = NOW()
  WHERE id = v_doc.id
  RETURNING * INTO v_doc;

  INSERT INTO public.document_events (
    document_id, project_id, event_type, document_code, previous_file_path, reason, actor_officer_id
  ) VALUES (
    v_doc.id, v_doc.project_id, 'CANCELLED', v_doc.document_code, v_doc.file_path, v_reason, p_actor_officer_id
  );

  INSERT INTO public.audit_logs (
    actor_officer_id, entity_table, entity_id, action, details
  ) VALUES (
    p_actor_officer_id,
    'documents',
    v_doc.id::text,
    'CANCEL_DOCUMENT',
    jsonb_build_object('project_id', v_doc.project_id::text, 'document_code', v_doc.document_code, 'cancel_reason', v_reason)
  );

  RETURN v_doc;
END;
$$;

-- B5. Atomic Draft Document Hard-Delete + document_events + audit_logs
CREATE OR REPLACE FUNCTION public.amc_pms_delete_draft_document_with_audit(
  p_actor_officer_id BIGINT,
  p_document_id BIGINT
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_doc public.documents;
  v_proj RECORD;
  v_is_admin BOOLEAN;
  v_actor_role TEXT;
BEGIN
  IF p_actor_officer_id IS NULL OR p_actor_officer_id <= 0 THEN
    RAISE EXCEPTION 'Forbidden: Active officer required.' USING ERRCODE = '42501';
  END IF;
  IF p_document_id IS NULL OR p_document_id <= 0 THEN
    RAISE EXCEPTION 'A valid positive integer p_document_id is required.' USING ERRCODE = '22023';
  END IF;

  SELECT id, role, role_code, is_active, can_upload INTO v_actor FROM public.officers WHERE id = p_actor_officer_id;
  IF NOT FOUND OR v_actor.is_active IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Forbidden: Active officer required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_doc FROM public.documents WHERE id = p_document_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Document not found.' USING ERRCODE = 'P0002';
  END IF;
  IF COALESCE(v_doc.storage_bucket, 'project_documents') <> 'project_documents' THEN
    RAISE EXCEPTION 'Conflict: Document does not belong to project_documents bucket.' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_proj FROM public.projects WHERE id = v_doc.project_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parent project not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_proj.archived_at IS NOT NULL OR v_proj.pms_status = 'closed' THEN
    RAISE EXCEPTION 'Conflict: Cannot delete documents in an archived or closed project.' USING ERRCODE = '23514';
  END IF;

  v_is_admin := (
    lower(trim(COALESCE(v_actor.role, ''))) = 'admin'
    OR lower(trim(COALESCE(v_actor.role_code, ''))) = 'admin'
  );
  v_actor_role := COALESCE(
    NULLIF(lower(trim(v_actor.role_code)), ''),
    NULLIF(lower(trim(v_actor.role)), ''),
    ''
  );
  IF NOT (v_is_admin OR (v_actor.can_upload = TRUE AND v_actor_role = 'subject_officer' AND v_proj.subject_clerk_id = p_actor_officer_id)) THEN
    RAISE EXCEPTION 'Forbidden: Only active admin or assigned Subject Clerk can delete draft documents.' USING ERRCODE = '42501';
  END IF;

  IF v_doc.doc_status <> 'draft' OR v_doc.document_sequence IS NOT NULL OR v_doc.document_code IS NOT NULL THEN
    RAISE EXCEPTION 'Conflict: Only unnumbered draft documents may be hard-deleted. Use cancel mode instead.' USING ERRCODE = '23514';
  END IF;
  IF v_doc.is_release_voucher = TRUE OR v_proj.closure_release_voucher_doc_id = v_doc.id
     OR v_doc.linked_agreement_id IS NOT NULL OR v_doc.linked_voucher_id IS NOT NULL
     OR EXISTS (SELECT 1 FROM public.agreements a WHERE a.signed_pdf_document_id = v_doc.id)
     OR EXISTS (SELECT 1 FROM public.vouchers v WHERE v.pdf_document_id = v_doc.id)
     OR EXISTS (SELECT 1 FROM public.routing_records r WHERE r.document_id = v_doc.id)
     OR EXISTS (SELECT 1 FROM public.payment_certificates pc WHERE pc.document_id = v_doc.id) THEN
    RAISE EXCEPTION 'Conflict: Linked or routed documents cannot be hard-deleted.' USING ERRCODE = '23514';
  END IF;

  DELETE FROM public.documents WHERE id = v_doc.id;

  INSERT INTO public.document_events (
    document_id, project_id, event_type, previous_file_path, actor_officer_id
  ) VALUES (
    v_doc.id, v_doc.project_id, 'DELETED_DRAFT', v_doc.file_path, p_actor_officer_id
  );

  INSERT INTO public.audit_logs (
    actor_officer_id, entity_table, entity_id, action, details
  ) VALUES (
    p_actor_officer_id,
    'documents',
    v_doc.id::text,
    'DELETE_DRAFT_DOCUMENT',
    jsonb_build_object('project_id', v_doc.project_id::text, 'file_path', v_doc.file_path)
  );

  RETURN v_doc.file_path;
END;
$$;

-- -----------------------------------------------------------------------------
-- C. Client-Callable Atomic Workflow RPCs (authenticated, strictly role-checked)
-- -----------------------------------------------------------------------------

-- C1. Promote Project TMP-YYYY-NNN -> Permanent Agreement File Number
CREATE OR REPLACE FUNCTION public.promote_project_to_agreement_number(
  p_project_id BIGINT,
  p_agreement_id UUID,
  p_agreement_file_number TEXT,
  p_reason TEXT DEFAULT 'Promoted upon agreement confirmation'
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor BIGINT := public.amc_pms_current_officer_id();
  v_proj public.projects;
  v_agr public.agreements;
  v_perm TEXT := trim(COALESCE(p_agreement_file_number, ''));
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Forbidden: Active officer required.' USING ERRCODE = '42501';
  END IF;
  IF p_project_id IS NULL OR p_project_id <= 0 OR p_agreement_id IS NULL THEN
    RAISE EXCEPTION 'Valid p_project_id and p_agreement_id are required.' USING ERRCODE = '22023';
  END IF;
  IF NOT (public.amc_pms_is_active_admin() OR public.amc_pms_is_assigned_subject_clerk(p_project_id)) THEN
    RAISE EXCEPTION 'Forbidden: Only active Admin or assigned Subject Clerk can promote project folder numbers.' USING ERRCODE = '42501';
  END IF;
  IF v_perm = '' THEN
    RAISE EXCEPTION 'Permanent agreement file number is required.' USING ERRCODE = '22023';
  END IF;

  -- Lock agreement before project (consistent with save_agreement_amendment_with_audit lock order)
  SELECT * INTO v_agr FROM public.agreements WHERE id = p_agreement_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Agreement not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_agr.status = 'terminated' THEN
    RAISE EXCEPTION 'Conflict: Terminated agreements cannot be promoted onto a project.' USING ERRCODE = '23514';
  END IF;
  IF v_agr.project_id IS NOT NULL AND v_agr.project_id <> p_project_id THEN
    RAISE EXCEPTION 'Conflict: Agreement belongs to a different project.' USING ERRCODE = '23514';
  END IF;
  IF trim(v_agr.file_number) <> v_perm THEN
    RAISE EXCEPTION 'Conflict: p_agreement_file_number must match agreements.file_number.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_proj FROM public.projects WHERE id = p_project_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Project not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_proj.archived_at IS NOT NULL OR v_proj.pms_status = 'closed' THEN
    RAISE EXCEPTION 'Conflict: Cannot promote folder number on an archived or closed project.' USING ERRCODE = '23514';
  END IF;

  IF v_agr.project_id IS NULL THEN
    UPDATE public.agreements
    SET project_id = p_project_id,
        updated_at = NOW()
    WHERE id = p_agreement_id;
  END IF;

  UPDATE public.projects
  SET active_folder_number = v_perm,
      permanent_agreement_number = v_perm,
      agreement_id = p_agreement_id,
      agreement_date = COALESCE(v_agr.agreement_date, agreement_date),
      agreement_amount_cents = COALESCE(v_agr.contract_amount_cents, agreement_amount_cents),
      maintenance_period_months = COALESCE(v_agr.maintenance_period_months, maintenance_period_months),
      updated_at = NOW()
  WHERE id = p_project_id;

  -- Keep documents.folder_number_at_save immutable; update routing display reference only
  UPDATE public.routing_records
  SET folder_number = v_perm
  WHERE project_id = p_project_id;

  INSERT INTO public.project_number_history (
    project_id, folder_number, number_type, reason, agreement_id, assigned_by_officer_id
  ) VALUES (
    p_project_id, v_perm, 'permanent_agreement', COALESCE(NULLIF(trim(p_reason), ''), 'Promoted upon agreement confirmation'), p_agreement_id, v_actor
  );

  INSERT INTO public.audit_logs (
    actor_officer_id, entity_table, entity_id, action, details
  ) VALUES (
    v_actor, 'projects', p_project_id::text, 'PROMOTE_FOLDER_NUMBER',
    jsonb_build_object('temporary_folder_number', v_proj.temporary_folder_number, 'permanent_agreement_number', v_perm, 'agreement_id', p_agreement_id)
  );
END;
$$;

-- C2. Atomic Document Routing + Notification + Event + Audit
CREATE OR REPLACE FUNCTION public.route_document_with_audit(
  p_document_id BIGINT,
  p_recipient_officer_id BIGINT,
  p_recipient_designation_id UUID,
  p_reason_for_routing TEXT,
  p_action_type TEXT,
  p_comments TEXT DEFAULT ''
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor BIGINT := public.amc_pms_current_officer_id();
  v_doc public.documents;
  v_proj public.projects;
  v_routing_id UUID;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Forbidden: Active officer required.' USING ERRCODE = '42501';
  END IF;
  IF p_document_id IS NULL OR p_document_id <= 0 OR p_recipient_officer_id IS NULL OR p_recipient_officer_id <= 0 THEN
    RAISE EXCEPTION 'Valid positive p_document_id and p_recipient_officer_id are required.' USING ERRCODE = '22023';
  END IF;

  IF p_action_type IS NULL OR p_action_type NOT IN (
    'recommend_and_return',
    'approve_and_return',
    'reject_and_return',
    'return_for_correction',
    'provide_info_and_return',
    'forward_and_return'
  ) THEN
    RAISE EXCEPTION 'Invalid routing action_type.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_doc FROM public.documents WHERE id = p_document_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Document not found.' USING ERRCODE = 'P0002';
  END IF;
  IF COALESCE(v_doc.storage_bucket, 'project_documents') <> 'project_documents' THEN
    RAISE EXCEPTION 'Conflict: Only project_documents items can be routed via project workflow.' USING ERRCODE = '23514';
  END IF;
  IF NOT (public.amc_pms_is_active_admin() OR public.amc_pms_is_assigned_subject_clerk(v_doc.project_id)) THEN
    RAISE EXCEPTION 'Forbidden: Only active Admin or assigned Subject Clerk can route documents.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_proj FROM public.projects WHERE id = v_doc.project_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parent project not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_proj.archived_at IS NOT NULL OR v_proj.pms_status = 'closed' THEN
    RAISE EXCEPTION 'Conflict: Cannot route documents in an archived or closed project.' USING ERRCODE = '23514';
  END IF;

  IF v_doc.document_sequence IS NULL OR v_doc.doc_status IN ('draft', 'cancelled') THEN
    RAISE EXCEPTION 'Only saved, non-cancelled documents with an assigned DOC number can be routed.' USING ERRCODE = '23514';
  END IF;
  IF trim(COALESCE(p_reason_for_routing, '')) = '' THEN
    RAISE EXCEPTION 'reason_for_routing is mandatory.' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.officers o WHERE o.id = p_recipient_officer_id AND o.is_active = TRUE) THEN
    RAISE EXCEPTION 'Recipient officer not found or inactive.' USING ERRCODE = '23514';
  END IF;
  IF p_recipient_designation_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.designations d WHERE d.id = p_recipient_designation_id AND d.is_active = TRUE) THEN
      RAISE EXCEPTION 'Recipient designation not found or inactive.' USING ERRCODE = '23514';
    END IF;
  END IF;

  INSERT INTO public.routing_records (
    project_id, folder_number, document_id, document_reference,
    sender_officer_id, recipient_officer_id, recipient_designation_id,
    reason_for_routing, action_type, status, comments
  ) VALUES (
    v_doc.project_id,
    COALESCE(
      NULLIF(trim(v_proj.active_folder_number), ''),
      NULLIF(trim(v_proj.temporary_folder_number), ''),
      NULLIF(trim(v_proj.project_number), ''),
      v_doc.project_id::text
    ),
    v_doc.id,
    COALESCE(v_doc.document_code, 'DOC-' || lpad(v_doc.document_sequence::text, 3, '0')),
    v_actor, p_recipient_officer_id, p_recipient_designation_id,
    trim(p_reason_for_routing), p_action_type, 'pending', COALESCE(p_comments, '')
  )
  RETURNING id INTO v_routing_id;

  UPDATE public.documents SET doc_status = 'routed', updated_at = NOW() WHERE id = v_doc.id;

  INSERT INTO public.notifications (
    category, urgency, title_si, title_en, body_si, body_en, recipient_officer_id, project_id, document_id
  ) VALUES (
    'document_routed', 'info',
    'ලේඛනයක් යොමු කර ඇත: ' || COALESCE(v_doc.document_code, v_doc.id::text),
    'Document Routed: ' || COALESCE(v_doc.document_code, v_doc.id::text),
    COALESCE(v_doc.document_name, '') || ' — ' || trim(p_reason_for_routing),
    COALESCE(v_doc.document_name, '') || ' — ' || trim(p_reason_for_routing),
    p_recipient_officer_id, v_doc.project_id, v_doc.id
  );

  INSERT INTO public.document_events (
    document_id, project_id, event_type, document_code, reason, metadata, actor_officer_id
  ) VALUES (
    v_doc.id, v_doc.project_id, 'ROUTED', v_doc.document_code, trim(p_reason_for_routing),
    jsonb_build_object('routing_id', v_routing_id, 'recipient_officer_id', p_recipient_officer_id::text, 'action_type', p_action_type),
    v_actor
  );

  INSERT INTO public.audit_logs (
    actor_officer_id, entity_table, entity_id, action, details
  ) VALUES (
    v_actor, 'routing_records', v_routing_id::text, 'ROUTE_DOCUMENT',
    jsonb_build_object('document_id', v_doc.id::text, 'recipient_officer_id', p_recipient_officer_id::text, 'action_type', p_action_type)
  );

  RETURN v_routing_id;
END;
$$;

-- C3. Atomic Complete Routing Action (ALWAYS returns to Subject Officer)
CREATE OR REPLACE FUNCTION public.complete_routing_action_with_audit(
  p_routing_id UUID,
  p_action_type TEXT,
  p_comments TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor BIGINT := public.amc_pms_current_officer_id();
  v_route public.routing_records;
  v_doc public.documents;
  v_proj public.projects;
  v_can_approve BOOLEAN := FALSE;
  v_next_doc_status TEXT;
  v_clean_comments TEXT := trim(COALESCE(p_comments, ''));
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Forbidden: Active officer required.' USING ERRCODE = '42501';
  END IF;
  IF p_routing_id IS NULL THEN
    RAISE EXCEPTION 'p_routing_id is required.' USING ERRCODE = '22023';
  END IF;

  IF p_action_type IS NULL OR p_action_type NOT IN (
    'recommend_and_return',
    'approve_and_return',
    'reject_and_return',
    'return_for_correction',
    'provide_info_and_return',
    'forward_and_return'
  ) THEN
    RAISE EXCEPTION 'Invalid routing action_type.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_route FROM public.routing_records WHERE id = p_routing_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Routing record not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_route.status = 'completed' THEN
    RAISE EXCEPTION 'Conflict: Routing action already completed.' USING ERRCODE = '23514';
  END IF;
  IF NOT (public.amc_pms_is_active_admin() OR v_route.recipient_officer_id = v_actor) THEN
    RAISE EXCEPTION 'Forbidden: Only active Admin or assigned recipient can complete this routing step.' USING ERRCODE = '42501';
  END IF;

  -- Lock document before project (consistent with route_document_with_audit lock order)
  SELECT * INTO v_doc FROM public.documents WHERE id = v_route.document_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Routed document not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_doc.doc_status = 'cancelled' THEN
    RAISE EXCEPTION 'Conflict: Cancelled documents cannot complete routing.' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_proj FROM public.projects WHERE id = v_route.project_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parent project not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_proj.archived_at IS NOT NULL OR v_proj.pms_status = 'closed' THEN
    RAISE EXCEPTION 'Conflict: Cannot complete routing on an archived or closed project.' USING ERRCODE = '23514';
  END IF;

  IF p_action_type = 'approve_and_return' AND NOT public.amc_pms_is_active_admin() THEN
    SELECT COALESCE(d.can_approve, FALSE) INTO v_can_approve
    FROM public.officers o
    LEFT JOIN public.designations d ON d.id = o.designation_id
    WHERE o.id = v_actor;
    IF NOT v_can_approve THEN
      RAISE EXCEPTION 'Forbidden: Designation is authorized to recommend only, not approve.' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_action_type IN ('reject_and_return', 'return_for_correction') AND v_clean_comments = '' THEN
    RAISE EXCEPTION 'Comments/reason are mandatory for rejection or return for correction.' USING ERRCODE = '22023';
  END IF;

  v_next_doc_status := CASE p_action_type
    WHEN 'recommend_and_return' THEN 'recommended'
    WHEN 'approve_and_return' THEN 'approved'
    WHEN 'reject_and_return' THEN 'rejected'
    WHEN 'return_for_correction' THEN 'returned_for_correction'
    ELSE 'saved'
  END;

  UPDATE public.routing_records
  SET action_type = p_action_type,
      status = 'completed',
      outcome = p_action_type,
      comments = v_clean_comments,
      completed_at = NOW(),
      is_read = TRUE,
      returned_to_subject_officer = TRUE
  WHERE id = v_route.id;

  UPDATE public.documents
  SET doc_status = v_next_doc_status,
      updated_at = NOW()
  WHERE id = v_route.document_id;

  IF v_proj.subject_clerk_id IS NOT NULL THEN
    INSERT INTO public.notifications (
      category, urgency, title_si, title_en, body_si, body_en, recipient_officer_id, project_id, document_id
    ) VALUES (
      CASE p_action_type
        WHEN 'approve_and_return' THEN 'approval'
        WHEN 'recommend_and_return' THEN 'recommendation'
        WHEN 'return_for_correction' THEN 'correction'
        ELSE 'returned'
      END,
      CASE WHEN p_action_type IN ('reject_and_return', 'return_for_correction') THEN 'reminder_7d' ELSE 'info' END,
      v_route.document_reference || ' ආපසු එවන ලදී',
      v_route.document_reference || ' returned to Subject Officer',
      COALESCE(NULLIF(v_clean_comments, ''), p_action_type),
      COALESCE(NULLIF(v_clean_comments, ''), p_action_type),
      v_proj.subject_clerk_id, v_route.project_id, v_route.document_id
    );
  END IF;

  INSERT INTO public.document_events (
    document_id, project_id, event_type, document_code, reason, metadata, actor_officer_id
  ) VALUES (
    v_route.document_id, v_route.project_id, 'ROUTING_COMPLETED', v_route.document_reference, v_clean_comments,
    jsonb_build_object('routing_id', v_route.id, 'action_type', p_action_type, 'next_doc_status', v_next_doc_status),
    v_actor
  );

  INSERT INTO public.audit_logs (
    actor_officer_id, entity_table, entity_id, action, details
  ) VALUES (
    v_actor, 'routing_records', v_route.id::text, 'COMPLETE_ROUTING',
    jsonb_build_object('document_id', v_route.document_id::text, 'action_type', p_action_type, 'next_doc_status', v_next_doc_status)
  );
END;
$$;

-- C4. Atomic Voucher Payment -> Append-Only Budget Ledger (preserves Public 35 negative balance allowance!)
CREATE OR REPLACE FUNCTION public.record_voucher_payment_with_ledger(
  p_voucher_id UUID,
  p_paid_date DATE
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor BIGINT := public.amc_pms_current_officer_id();
  v_voucher public.vouchers;
  v_proj_archived TIMESTAMPTZ;
  v_tx_id UUID;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Forbidden: Active officer required.' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.amc_pms_is_active_admin() OR public.amc_pms_current_officer_role() = 'accountant') THEN
    RAISE EXCEPTION 'Forbidden: Only active Admin or Accountant can mark vouchers as paid.' USING ERRCODE = '42501';
  END IF;
  IF p_voucher_id IS NULL THEN
    RAISE EXCEPTION 'p_voucher_id is required.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_voucher FROM public.vouchers WHERE id = p_voucher_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Voucher not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_voucher.payment_status = 'paid' THEN
    RAISE EXCEPTION 'Conflict: Voucher is already marked paid (duplicate deduction prevented).' USING ERRCODE = '23514';
  END IF;
  IF v_voucher.payment_status = 'cancelled' THEN
    RAISE EXCEPTION 'Conflict: Cancelled voucher cannot be paid.' USING ERRCODE = '23514';
  END IF;
  IF v_voucher.expenditure_head_id IS NULL OR trim(COALESCE(v_voucher.financial_year, '')) = '' THEN
    RAISE EXCEPTION 'Voucher must have expenditure_head_id and financial_year before posting payment.' USING ERRCODE = '22023';
  END IF;

  IF v_voucher.project_id IS NOT NULL THEN
    SELECT p.archived_at INTO v_proj_archived FROM public.projects p WHERE p.id = v_voucher.project_id FOR UPDATE;
    IF NOT FOUND OR v_proj_archived IS NOT NULL THEN
      RAISE EXCEPTION 'Conflict: Cannot post payment against an archived or missing project.' USING ERRCODE = '23514';
    END IF;
  END IF;

  -- Lock expenditure_head & allocation row to serialize concurrent postings on the same head/year
  PERFORM 1 FROM public.expenditure_heads WHERE id = v_voucher.expenditure_head_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Expenditure head not found.' USING ERRCODE = '23514';
  END IF;
  PERFORM 1 FROM public.annual_budget_allocations
  WHERE expenditure_head_id = v_voucher.expenditure_head_id
    AND financial_year = v_voucher.financial_year
  FOR UPDATE;

  -- NOTE: Per existing Public 35 ledger rule (verified in budgetLedger.ts / runTests.ts),
  -- voucher payment is ALLOWED to produce a negative cash balance on an expenditure head.
  INSERT INTO public.budget_transactions (
    financial_year, expenditure_head_id, transaction_type, amount_cents, tx_date,
    description, voucher_id, voucher_number, contract_id, created_by_officer_id
  ) VALUES (
    v_voucher.financial_year, v_voucher.expenditure_head_id, 'VOUCHER_PAYMENT',
    v_voucher.net_payable_cents, COALESCE(p_paid_date, CURRENT_DATE),
    COALESCE(NULLIF(trim(v_voucher.contractor_name), ''), 'Voucher') || ' — ' || v_voucher.voucher_number,
    v_voucher.id, v_voucher.voucher_number, v_voucher.contract_id, v_actor
  )
  RETURNING id INTO v_tx_id;

  UPDATE public.vouchers
  SET payment_status = 'paid',
      paid_date = COALESCE(p_paid_date, CURRENT_DATE),
      updated_at = NOW()
  WHERE id = v_voucher.id;

  INSERT INTO public.audit_logs (
    actor_officer_id, entity_table, entity_id, action, details
  ) VALUES (
    v_actor, 'vouchers', v_voucher.id::text, 'PAY_VOUCHER',
    jsonb_build_object('voucher_number', v_voucher.voucher_number, 'ledger_tx_id', v_tx_id, 'net_payable_cents', v_voucher.net_payable_cents)
  );

  RETURN v_tx_id;
END;
$$;

-- C5. Atomic Paid Voucher Reversal -> Append-Only VOUCHER_REVERSAL
CREATE OR REPLACE FUNCTION public.reverse_voucher_payment_with_ledger(
  p_voucher_id UUID,
  p_reversal_date DATE,
  p_reason TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor BIGINT := public.amc_pms_current_officer_id();
  v_voucher public.vouchers;
  v_proj_archived TIMESTAMPTZ;
  v_tx_id UUID;
  v_reason TEXT := trim(COALESCE(p_reason, ''));
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Forbidden: Active officer required.' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.amc_pms_is_active_admin() OR public.amc_pms_current_officer_role() = 'accountant') THEN
    RAISE EXCEPTION 'Forbidden: Only active Admin or Accountant can reverse paid vouchers.' USING ERRCODE = '42501';
  END IF;
  IF p_voucher_id IS NULL THEN
    RAISE EXCEPTION 'p_voucher_id is required.' USING ERRCODE = '22023';
  END IF;
  IF v_reason = '' THEN
    RAISE EXCEPTION 'Reversal reason is mandatory.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_voucher FROM public.vouchers WHERE id = p_voucher_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Voucher not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_voucher.payment_status <> 'paid' THEN
    RAISE EXCEPTION 'Conflict: Only paid vouchers can be reversed.' USING ERRCODE = '23514';
  END IF;
  IF v_voucher.expenditure_head_id IS NULL OR trim(COALESCE(v_voucher.financial_year, '')) = '' THEN
    RAISE EXCEPTION 'Paid voucher must have expenditure_head_id and financial_year to post reversal ledger entry.' USING ERRCODE = '22023';
  END IF;

  IF v_voucher.project_id IS NOT NULL THEN
    SELECT p.archived_at INTO v_proj_archived FROM public.projects p WHERE p.id = v_voucher.project_id FOR UPDATE;
    IF NOT FOUND OR v_proj_archived IS NOT NULL THEN
      RAISE EXCEPTION 'Conflict: Cannot reverse voucher against an archived or missing project.' USING ERRCODE = '23514';
    END IF;
  END IF;

  -- Lock expenditure_head & allocation row in the same order as record_voucher_payment_with_ledger
  PERFORM 1 FROM public.expenditure_heads WHERE id = v_voucher.expenditure_head_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Expenditure head not found.' USING ERRCODE = '23514';
  END IF;
  PERFORM 1 FROM public.annual_budget_allocations
  WHERE expenditure_head_id = v_voucher.expenditure_head_id
    AND financial_year = v_voucher.financial_year
  FOR UPDATE;

  INSERT INTO public.budget_transactions (
    financial_year, expenditure_head_id, transaction_type, amount_cents, tx_date,
    description, voucher_id, voucher_number, contract_id, created_by_officer_id
  ) VALUES (
    v_voucher.financial_year, v_voucher.expenditure_head_id, 'VOUCHER_REVERSAL',
    v_voucher.net_payable_cents, COALESCE(p_reversal_date, CURRENT_DATE),
    'Reversal: ' || v_reason,
    v_voucher.id, v_voucher.voucher_number, v_voucher.contract_id, v_actor
  )
  RETURNING id INTO v_tx_id;

  UPDATE public.vouchers
  SET payment_status = 'cancelled',
      updated_at = NOW()
  WHERE id = v_voucher.id;

  INSERT INTO public.audit_logs (
    actor_officer_id, entity_table, entity_id, action, details
  ) VALUES (
    v_actor, 'vouchers', v_voucher.id::text, 'REVERSE_VOUCHER',
    jsonb_build_object('voucher_number', v_voucher.voucher_number, 'reversal_tx_id', v_tx_id, 'reason', v_reason)
  );

  RETURN v_tx_id;
END;
$$;

-- C6. Atomic Contract Registration + History + Audit
CREATE OR REPLACE FUNCTION public.register_contract_with_history(
  p_project_id BIGINT,
  p_project_number TEXT,
  p_project_name TEXT,
  p_expenditure_head_id UUID,
  p_financial_year TEXT,
  p_contractor_name TEXT,
  p_initial_allocation_cents BIGINT,
  p_contract_amount_cents BIGINT,
  p_contract_date DATE,
  p_description TEXT DEFAULT ''
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor BIGINT := public.amc_pms_current_officer_id();
  v_proj RECORD;
  v_head_active BOOLEAN;
  v_contract_id UUID;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Forbidden: Active officer required.' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.amc_pms_is_active_admin() OR (p_project_id IS NOT NULL AND public.amc_pms_is_assigned_subject_clerk(p_project_id))) THEN
    RAISE EXCEPTION 'Forbidden: Only active Admin or assigned Subject Clerk can register contracts.' USING ERRCODE = '42501';
  END IF;

  IF p_expenditure_head_id IS NULL THEN
    RAISE EXCEPTION 'expenditure_head_id is required.' USING ERRCODE = '22023';
  END IF;
  IF trim(COALESCE(p_project_number, '')) = '' OR trim(COALESCE(p_project_name, '')) = ''
     OR trim(COALESCE(p_financial_year, '')) = '' OR trim(COALESCE(p_contractor_name, '')) = '' THEN
    RAISE EXCEPTION 'project_number, project_name, financial_year, and contractor_name are required.' USING ERRCODE = '22023';
  END IF;
  IF p_contract_amount_cents IS NULL OR p_contract_amount_cents < 0
     OR (p_initial_allocation_cents IS NOT NULL AND p_initial_allocation_cents < 0) THEN
    RAISE EXCEPTION 'Contract and allocation amounts must be non-negative.' USING ERRCODE = '22023';
  END IF;

  IF p_project_id IS NOT NULL THEN
    SELECT id, archived_at, pms_status INTO v_proj FROM public.projects WHERE id = p_project_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Project not found.' USING ERRCODE = 'P0002';
    END IF;
    IF v_proj.archived_at IS NOT NULL OR v_proj.pms_status = 'closed' THEN
      RAISE EXCEPTION 'Conflict: Cannot register contract on an archived or closed project.' USING ERRCODE = '23514';
    END IF;
  END IF;

  SELECT is_active INTO v_head_active FROM public.expenditure_heads WHERE id = p_expenditure_head_id;
  IF NOT FOUND OR v_head_active IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Expenditure head not found or inactive.' USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.contracts (
    project_id, project_number, project_name, expenditure_head_id, financial_year,
    contractor_name, initial_allocation_cents, contract_amount_cents, contract_date, status, description
  ) VALUES (
    p_project_id, trim(p_project_number), trim(p_project_name), p_expenditure_head_id, trim(p_financial_year),
    trim(p_contractor_name), p_initial_allocation_cents, p_contract_amount_cents,
    COALESCE(p_contract_date, CURRENT_DATE), 'active', COALESCE(p_description, '')
  )
  RETURNING id INTO v_contract_id;

  INSERT INTO public.contract_history (
    contract_id, financial_year, expenditure_head_id, action_type,
    previous_amount_cents, new_amount_cents, delta_commitment_cents,
    effective_date, reason, created_by_officer_id
  ) VALUES (
    v_contract_id, trim(p_financial_year), p_expenditure_head_id, 'REGISTERED',
    0, p_contract_amount_cents, p_contract_amount_cents,
    COALESCE(p_contract_date, CURRENT_DATE), 'Initial contract registration', v_actor
  );

  INSERT INTO public.audit_logs (
    actor_officer_id, entity_table, entity_id, action, details
  ) VALUES (
    v_actor, 'contracts', v_contract_id::text, 'REGISTER_CONTRACT',
    jsonb_build_object('project_number', trim(p_project_number), 'contract_amount_cents', p_contract_amount_cents)
  );

  RETURN v_contract_id;
END;
$$;

-- C7. Atomic Contract Modification + Append-Only History + Audit
CREATE OR REPLACE FUNCTION public.update_contract_with_history(
  p_contract_id UUID,
  p_action_type TEXT,
  p_new_amount_cents BIGINT,
  p_new_status TEXT,
  p_effective_date DATE,
  p_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor BIGINT := public.amc_pms_current_officer_id();
  v_contract public.contracts;
  v_proj RECORD;
  v_reason TEXT := trim(COALESCE(p_reason, ''));
  v_next_amount BIGINT;
  v_next_status TEXT;
  v_delta BIGINT;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Forbidden: Active officer required.' USING ERRCODE = '42501';
  END IF;
  IF p_contract_id IS NULL THEN
    RAISE EXCEPTION 'p_contract_id is required.' USING ERRCODE = '22023';
  END IF;
  IF v_reason = '' THEN
    RAISE EXCEPTION 'Modification reason is mandatory.' USING ERRCODE = '22023';
  END IF;
  IF p_action_type IS NULL OR p_action_type NOT IN ('AMOUNT_INCREASED', 'AMOUNT_DECREASED', 'CANCELLED', 'REACTIVATED', 'DETAILS_UPDATED') THEN
    RAISE EXCEPTION 'Invalid contract_history action_type.' USING ERRCODE = '22023';
  END IF;
  IF p_new_status IS NOT NULL AND p_new_status NOT IN ('active', 'completed', 'cancelled') THEN
    RAISE EXCEPTION 'Invalid contract status.' USING ERRCODE = '22023';
  END IF;
  IF p_new_amount_cents IS NOT NULL AND p_new_amount_cents < 0 THEN
    RAISE EXCEPTION 'Contract amount must be non-negative.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_contract FROM public.contracts WHERE id = p_contract_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Contract not found.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT (public.amc_pms_is_active_admin() OR (v_contract.project_id IS NOT NULL AND public.amc_pms_is_assigned_subject_clerk(v_contract.project_id))) THEN
    RAISE EXCEPTION 'Forbidden: Only active Admin or assigned Subject Clerk can modify contracts.' USING ERRCODE = '42501';
  END IF;

  IF v_contract.project_id IS NOT NULL THEN
    SELECT id, archived_at, pms_status INTO v_proj FROM public.projects WHERE id = v_contract.project_id FOR UPDATE;
    IF NOT FOUND OR v_proj.archived_at IS NOT NULL OR v_proj.pms_status = 'closed' THEN
      RAISE EXCEPTION 'Conflict: Cannot modify contracts on an archived or closed project.' USING ERRCODE = '23514';
    END IF;
  END IF;

  v_next_amount := COALESCE(p_new_amount_cents, v_contract.contract_amount_cents);
  v_next_status := COALESCE(
    p_new_status,
    CASE
      WHEN p_action_type = 'CANCELLED' THEN 'cancelled'
      WHEN p_action_type = 'REACTIVATED' THEN 'active'
      ELSE v_contract.status
    END
  );

  IF p_action_type = 'CANCELLED' AND v_next_status <> 'cancelled' THEN
    RAISE EXCEPTION 'CANCELLED action_type requires cancelled contract status.' USING ERRCODE = '22023';
  END IF;
  IF p_action_type = 'REACTIVATED' AND v_next_status <> 'active' THEN
    RAISE EXCEPTION 'REACTIVATED action_type requires active contract status.' USING ERRCODE = '22023';
  END IF;
  IF p_action_type = 'AMOUNT_INCREASED' AND v_next_amount < v_contract.contract_amount_cents THEN
    RAISE EXCEPTION 'AMOUNT_INCREASED requires new amount >= previous contract amount.' USING ERRCODE = '22023';
  END IF;
  IF p_action_type = 'AMOUNT_DECREASED' AND v_next_amount > v_contract.contract_amount_cents THEN
    RAISE EXCEPTION 'AMOUNT_DECREASED requires new amount <= previous contract amount.' USING ERRCODE = '22023';
  END IF;

  v_delta := v_next_amount - v_contract.contract_amount_cents;

  UPDATE public.contracts
  SET contract_amount_cents = v_next_amount,
      status = v_next_status,
      updated_at = NOW()
  WHERE id = v_contract.id;

  INSERT INTO public.contract_history (
    contract_id, financial_year, expenditure_head_id, action_type,
    previous_amount_cents, new_amount_cents, delta_commitment_cents,
    effective_date, reason, created_by_officer_id
  ) VALUES (
    v_contract.id, v_contract.financial_year, v_contract.expenditure_head_id, p_action_type,
    v_contract.contract_amount_cents, v_next_amount,
    v_delta, COALESCE(p_effective_date, CURRENT_DATE), v_reason, v_actor
  );

  INSERT INTO public.audit_logs (
    actor_officer_id, entity_table, entity_id, action, details
  ) VALUES (
    v_actor, 'contracts', v_contract.id::text, 'UPDATE_CONTRACT',
    jsonb_build_object('action_type', p_action_type, 'status', v_next_status, 'delta_cents', v_delta, 'reason', v_reason)
  );
END;
$$;

-- C8. Atomic Append-Only Agreement Amendment (never alters original agreement terms!)
CREATE OR REPLACE FUNCTION public.save_agreement_amendment_with_audit(
  p_agreement_id UUID,
  p_amendment_number TEXT,
  p_amendment_date DATE,
  p_amendment_time TEXT,
  p_description TEXT,
  p_reason TEXT,
  p_revised_amount_cents BIGINT DEFAULT NULL,
  p_revised_completion_months INTEGER DEFAULT NULL,
  p_revised_completion_days INTEGER DEFAULT NULL,
  p_revised_completion_date DATE DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor BIGINT := public.amc_pms_current_officer_id();
  v_agr public.agreements;
  v_proj RECORD;
  v_amendment_id UUID;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Forbidden: Active officer required.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.amc_pms_is_active_admin() THEN
    RAISE EXCEPTION 'Forbidden: Only active Admin can record agreement amendments.' USING ERRCODE = '42501';
  END IF;
  IF p_agreement_id IS NULL THEN
    RAISE EXCEPTION 'p_agreement_id is required.' USING ERRCODE = '22023';
  END IF;

  IF trim(COALESCE(p_amendment_number, '')) = '' OR trim(COALESCE(p_description, '')) = '' OR trim(COALESCE(p_reason, '')) = '' THEN
    RAISE EXCEPTION 'amendment_number, description, and reason are mandatory.' USING ERRCODE = '22023';
  END IF;
  IF p_amendment_date IS NULL THEN
    RAISE EXCEPTION 'amendment_date is required.' USING ERRCODE = '22023';
  END IF;
  IF (p_revised_amount_cents IS NOT NULL AND p_revised_amount_cents < 0)
     OR (p_revised_completion_months IS NOT NULL AND p_revised_completion_months < 0)
     OR (p_revised_completion_days IS NOT NULL AND p_revised_completion_days < 0) THEN
    RAISE EXCEPTION 'Revised amount and completion durations must be non-negative.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_agr FROM public.agreements WHERE id = p_agreement_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Agreement not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_agr.status = 'terminated' THEN
    RAISE EXCEPTION 'Conflict: Terminated agreements cannot be amended.' USING ERRCODE = '23514';
  END IF;

  IF v_agr.project_id IS NOT NULL THEN
    SELECT id, archived_at, pms_status INTO v_proj FROM public.projects WHERE id = v_agr.project_id FOR UPDATE;
    IF NOT FOUND OR v_proj.archived_at IS NOT NULL OR v_proj.pms_status = 'closed' THEN
      RAISE EXCEPTION 'Conflict: Cannot amend agreements for an archived or closed project.' USING ERRCODE = '23514';
    END IF;
  END IF;

  INSERT INTO public.agreement_amendments (
    agreement_id, original_file_number, amendment_number, amendment_date, amendment_time,
    description, reason, previous_amount_cents, revised_amount_cents,
    revised_completion_months, revised_completion_days, revised_completion_date,
    created_by_officer_id
  ) VALUES (
    v_agr.id, v_agr.file_number, trim(p_amendment_number), p_amendment_date, COALESCE(p_amendment_time, ''),
    trim(p_description), trim(p_reason), v_agr.contract_amount_cents, p_revised_amount_cents,
    p_revised_completion_months, p_revised_completion_days, p_revised_completion_date,
    v_actor
  )
  RETURNING id INTO v_amendment_id;

  UPDATE public.agreements
  SET status = 'amended',
      updated_at = NOW()
  WHERE id = v_agr.id;

  INSERT INTO public.audit_logs (
    actor_officer_id, entity_table, entity_id, action, details
  ) VALUES (
    v_actor, 'agreement_amendments', v_amendment_id::text, 'CREATE_AMENDMENT',
    jsonb_build_object('agreement_id', v_agr.id, 'original_file_number', v_agr.file_number, 'amendment_number', trim(p_amendment_number))
  );

  RETURN v_amendment_id;
END;
$$;

-- C9. Atomic Weekly Saturday Entry Upsert + Direct Physical Progress Sync + Audit
--     Security: Active Admin & assigned Subject Clerk may also update manual_financial_progress_cents;
--     assigned TO / ATO may ONLY update physical completion percentage (never financial progress).
CREATE OR REPLACE FUNCTION public.upsert_weekly_saturday_entry_with_audit(
  p_project_id BIGINT,
  p_saturday_date DATE,
  p_completion_percent NUMERIC(5,2),
  p_manual_financial_progress_cents BIGINT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor BIGINT := public.amc_pms_current_officer_id();
  v_can_edit_financial BOOLEAN := FALSE;
  v_proj RECORD;
  v_entry_id UUID;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Forbidden: Active officer required.' USING ERRCODE = '42501';
  END IF;
  IF p_project_id IS NULL OR p_project_id <= 0 THEN
    RAISE EXCEPTION 'A valid positive integer p_project_id is required.' USING ERRCODE = '22023';
  END IF;

  v_can_edit_financial := (
    public.amc_pms_is_active_admin()
    OR public.amc_pms_is_assigned_subject_clerk(p_project_id)
  );

  IF NOT (v_can_edit_financial OR public.amc_pms_is_assigned_technical_officer(p_project_id)) THEN
    RAISE EXCEPTION 'Forbidden: Only active Admin or assigned Subject Clerk / TO / ATO can update Saturday progress.' USING ERRCODE = '42501';
  END IF;

  IF p_manual_financial_progress_cents IS NOT NULL AND NOT v_can_edit_financial THEN
    RAISE EXCEPTION 'Forbidden: Technical Officers / ATOs may only update physical completion percentage on assigned projects, not manual financial progress.'
      USING ERRCODE = '42501';
  END IF;

  IF p_saturday_date IS NULL THEN
    RAISE EXCEPTION 'saturday_date is required.' USING ERRCODE = '22023';
  END IF;
  IF p_completion_percent IS NULL OR p_completion_percent < 0 OR p_completion_percent > 100 THEN
    RAISE EXCEPTION 'completion_percent must be between 0 and 100.' USING ERRCODE = '22023';
  END IF;
  IF p_manual_financial_progress_cents IS NOT NULL AND p_manual_financial_progress_cents < 0 THEN
    RAISE EXCEPTION 'manual_financial_progress_cents must be non-negative.' USING ERRCODE = '22023';
  END IF;

  SELECT id, archived_at, pms_status INTO v_proj FROM public.projects WHERE id = p_project_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Project not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_proj.archived_at IS NOT NULL OR v_proj.pms_status = 'closed' THEN
    RAISE EXCEPTION 'Conflict: Cannot update Saturday progress on an archived or closed project.' USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.weekly_saturday_entries (
    project_id, saturday_date, completion_percent, entered_by_officer_id
  ) VALUES (
    p_project_id, p_saturday_date, p_completion_percent, v_actor
  )
  ON CONFLICT (project_id, saturday_date) DO UPDATE
    SET completion_percent = EXCLUDED.completion_percent,
        entered_by_officer_id = EXCLUDED.entered_by_officer_id,
        updated_at = NOW()
  RETURNING id INTO v_entry_id;

  UPDATE public.projects
  SET physical_progress_percent = p_completion_percent,
      manual_financial_progress_cents = CASE
        WHEN v_can_edit_financial THEN COALESCE(p_manual_financial_progress_cents, manual_financial_progress_cents)
        ELSE manual_financial_progress_cents
      END,
      pms_status = CASE WHEN p_completion_percent >= 100 AND pms_status = 'active' THEN 'completed' ELSE pms_status END,
      updated_at = NOW()
  WHERE id = p_project_id;

  INSERT INTO public.audit_logs (
    actor_officer_id, entity_table, entity_id, action, details
  ) VALUES (
    v_actor, 'weekly_saturday_entries', v_entry_id::text, 'UPSERT_SATURDAY_PROGRESS',
    jsonb_build_object(
      'project_id', p_project_id::text,
      'saturday_date', p_saturday_date,
      'completion_percent', p_completion_percent,
      'manual_financial_progress_cents', CASE WHEN v_can_edit_financial THEN p_manual_financial_progress_cents ELSE NULL END
    )
  );

  RETURN v_entry_id;
END;
$$;

-- -----------------------------------------------------------------------------
-- D. Explicit Least-Privilege Function EXECUTE Permissions (Self-Contained)
--    • Internal sequence helper & Edge Function RPCs: service_role ONLY.
--    • Client-callable module RPCs: authenticated ONLY.
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.amc_pms_next_sequence_code_internal(TEXT, TEXT, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.amc_pms_next_sequence_code_internal(TEXT, TEXT, TEXT, INTEGER) TO service_role;

REVOKE ALL ON FUNCTION public.amc_pms_create_officer_with_audit(BIGINT, TEXT, TEXT, TEXT, TEXT, UUID, UUID, BOOLEAN, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.amc_pms_create_officer_with_audit(BIGINT, TEXT, TEXT, TEXT, TEXT, UUID, UUID, BOOLEAN, TEXT, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.amc_pms_finalize_document_upload_with_audit(BIGINT, BIGINT, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, UUID, UUID, TEXT, INTEGER, BOOLEAN, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.amc_pms_finalize_document_upload_with_audit(BIGINT, BIGINT, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, UUID, UUID, TEXT, INTEGER, BOOLEAN, JSONB) TO service_role;

REVOKE ALL ON FUNCTION public.amc_pms_replace_document_with_audit(BIGINT, BIGINT, TEXT, TEXT, BIGINT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.amc_pms_replace_document_with_audit(BIGINT, BIGINT, TEXT, TEXT, BIGINT, TEXT, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.amc_pms_cancel_document_with_audit(BIGINT, BIGINT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.amc_pms_cancel_document_with_audit(BIGINT, BIGINT, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.amc_pms_delete_draft_document_with_audit(BIGINT, BIGINT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.amc_pms_delete_draft_document_with_audit(BIGINT, BIGINT) TO service_role;

REVOKE ALL ON FUNCTION public.promote_project_to_agreement_number(BIGINT, UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.promote_project_to_agreement_number(BIGINT, UUID, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.route_document_with_audit(BIGINT, BIGINT, UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.route_document_with_audit(BIGINT, BIGINT, UUID, TEXT, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.complete_routing_action_with_audit(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_routing_action_with_audit(UUID, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.record_voucher_payment_with_ledger(UUID, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_voucher_payment_with_ledger(UUID, DATE) TO authenticated;

REVOKE ALL ON FUNCTION public.reverse_voucher_payment_with_ledger(UUID, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reverse_voucher_payment_with_ledger(UUID, DATE, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.register_contract_with_history(BIGINT, TEXT, TEXT, UUID, TEXT, TEXT, BIGINT, BIGINT, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_contract_with_history(BIGINT, TEXT, TEXT, UUID, TEXT, TEXT, BIGINT, BIGINT, DATE, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.update_contract_with_history(UUID, TEXT, BIGINT, TEXT, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_contract_with_history(UUID, TEXT, BIGINT, TEXT, DATE, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.save_agreement_amendment_with_audit(UUID, TEXT, DATE, TEXT, TEXT, TEXT, BIGINT, INTEGER, INTEGER, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_agreement_amendment_with_audit(UUID, TEXT, DATE, TEXT, TEXT, TEXT, BIGINT, INTEGER, INTEGER, DATE) TO authenticated;

REVOKE ALL ON FUNCTION public.upsert_weekly_saturday_entry_with_audit(BIGINT, DATE, NUMERIC, BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_weekly_saturday_entry_with_audit(BIGINT, DATE, NUMERIC, BIGINT) TO authenticated;

COMMIT;
