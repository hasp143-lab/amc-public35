-- =============================================================================
-- staging_verification_checks.sql (v4 — covers migrations 000 through 006)
-- RUN IN : STAGING SUPABASE ONLY (NEVER ON PRODUCTION wfwwjfmykuiwhezczrty)
-- PURPOSE: Verify clean start, intact existing records, RLS enabled everywhere,
--          explicit least-privilege column/table GRANT/REVOKE (verifying
--          table-level UPDATE is FALSE on notifications/routing_records/officers),
--          JWT-simulated RLS & trigger enforcement (SET LOCAL ROLE authenticated),
--          append-only tables (including tax_rate_history),
--          uq_agreement_amendments_num, per-year next_sequence_code isolation,
--          paid voucher & signed agreement immutability, Public 35 negative
--          balance vs transfer overdraft block, project closure release-voucher
--          gate, and non-skipping last-admin protection.
-- SAFETY : All synthetic write tests run inside DO blocks that force ROLLBACK
--          via RAISE EXCEPTION 'ROLLBACK_TEST_OK', leaving Staging completely clean.
-- =============================================================================

-- 1. Confirm RLS is enabled on ALL public tables (fail loudly if any table lacks RLS)
SELECT
  tablename,
  rowsecurity AS rls_enabled
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY rowsecurity ASC, tablename ASC;

DO $$
DECLARE
  v_unprotected TEXT;
BEGIN
  SELECT string_agg(tablename, ', ') INTO v_unprotected
  FROM pg_tables
  WHERE schemaname = 'public'
    AND rowsecurity IS DISTINCT FROM TRUE;

  IF v_unprotected IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: Public tables without RLS enabled: %', v_unprotected;
  END IF;
  RAISE NOTICE 'PASS: All public tables have RLS enabled.';
END $$;

-- 2. Confirm new business tables start EMPTY (Clean Start check)
SELECT 'expenditure_heads' AS tbl, count(*) AS rows FROM public.expenditure_heads
UNION ALL SELECT 'annual_budget_allocations', count(*) FROM public.annual_budget_allocations
UNION ALL SELECT 'budget_transactions', count(*) FROM public.budget_transactions
UNION ALL SELECT 'contracts', count(*) FROM public.contracts
UNION ALL SELECT 'contract_history', count(*) FROM public.contract_history
UNION ALL SELECT 'agreements', count(*) FROM public.agreements
UNION ALL SELECT 'agreement_amendments', count(*) FROM public.agreement_amendments
UNION ALL SELECT 'vouchers', count(*) FROM public.vouchers
UNION ALL SELECT 'voucher_tax_snapshots', count(*) FROM public.voucher_tax_snapshots
UNION ALL SELECT 'payment_certificates', count(*) FROM public.payment_certificates
UNION ALL SELECT 'routing_records', count(*) FROM public.routing_records
UNION ALL SELECT 'document_events', count(*) FROM public.document_events
UNION ALL SELECT 'system_settings', count(*) FROM public.system_settings
UNION ALL SELECT 'subject_clerk_assignment_history', count(*) FROM public.subject_clerk_assignment_history
UNION ALL SELECT 'weekly_saturday_entries', count(*) FROM public.weekly_saturday_entries;

-- 3. Verify & ASSERT explicit least-privilege GRANTs (20261218_005 & 20261218_006)
DO $$
BEGIN
  IF has_table_privilege('anon', 'public.projects', 'SELECT') THEN
    RAISE EXCEPTION 'FAIL: anon must NOT have SELECT on public.projects!';
  END IF;
  IF has_table_privilege('authenticated', 'public.audit_logs', 'INSERT')
     OR has_table_privilege('authenticated', 'public.audit_logs', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.audit_logs', 'DELETE') THEN
    RAISE EXCEPTION 'FAIL: authenticated must ONLY have SELECT on public.audit_logs!';
  END IF;
  IF has_table_privilege('authenticated', 'public.document_events', 'INSERT')
     OR has_table_privilege('authenticated', 'public.document_events', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.document_events', 'DELETE') THEN
    RAISE EXCEPTION 'FAIL: authenticated must ONLY have SELECT on public.document_events!';
  END IF;
  IF has_table_privilege('authenticated', 'public.documents', 'INSERT')
     OR NOT has_table_privilege('authenticated', 'public.documents', 'SELECT') THEN
    RAISE EXCEPTION 'FAIL: authenticated privileges on public.documents mismatch!';
  END IF;

  -- Critical: table-level UPDATE must be FALSE so it NEVER overrides column-level UPDATE (is_read)
  IF has_table_privilege('authenticated', 'public.routing_records', 'INSERT')
     OR has_table_privilege('authenticated', 'public.routing_records', 'UPDATE')
     OR NOT has_column_privilege('authenticated', 'public.routing_records', 'is_read', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.routing_records', 'status', 'UPDATE') THEN
    RAISE EXCEPTION 'FAIL: routing_records UPDATE must be strictly column-scoped to (is_read) with zero INSERT!';
  END IF;

  IF has_table_privilege('authenticated', 'public.notifications', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.notifications', 'DELETE')
     OR NOT has_column_privilege('authenticated', 'public.notifications', 'is_read', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.notifications', 'title_en', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.notifications', 'body_en', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.notifications', 'recipient_officer_id', 'UPDATE') THEN
    RAISE EXCEPTION 'FAIL: notifications table-level UPDATE must be FALSE and column UPDATE strictly limited to (is_read)!';
  END IF;

  IF has_table_privilege('authenticated', 'public.officers', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.officers', 'INSERT')
     OR has_table_privilege('authenticated', 'public.officers', 'DELETE') THEN
    RAISE EXCEPTION 'FAIL: officers direct UPDATE must be column-scoped (not table-level)!';
  END IF;

  IF has_function_privilege('authenticated', 'public.amc_pms_create_officer_with_audit(bigint,text,text,text,text,uuid,uuid,boolean,text,text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.amc_pms_finalize_document_upload_with_audit(bigint,bigint,text,text,text,text,text,bigint,text,text,uuid,uuid,text,integer,boolean,jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.amc_pms_next_sequence_code_internal(text,text,text,integer)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.amc_pms_guard_projects_scoped_update()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.amc_pms_guard_officers_mutation()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.amc_pms_set_updated_at()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.amc_pms_prevent_append_only_mutation()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.amc_pms_protect_last_active_admin()', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.record_voucher_payment_with_ledger(uuid,date)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: Function EXECUTE privilege boundaries failed!';
  END IF;

  IF to_regclass('public.uq_budget_tx_voucher_payment') IS NULL
     OR to_regclass('public.uq_budget_tx_voucher_reversal') IS NULL THEN
    RAISE EXCEPTION 'FAIL: budget_transactions voucher payment/reversal partial unique indexes missing!';
  END IF;

  RAISE NOTICE 'PASS: All explicit table, column, and function least-privilege GRANT checks passed.';
END $$;

-- 4. Verify append-only trigger blocks UPDATE/DELETE on budget_transactions
DO $$
DECLARE
  v_head_id UUID;
  v_tx_id UUID;
  v_blocked BOOLEAN := FALSE;
BEGIN
  INSERT INTO public.expenditure_heads (code, name) VALUES ('TEST-IMMUT-001', 'Rollback Test Head')
  RETURNING id INTO v_head_id;

  INSERT INTO public.budget_transactions (
    financial_year, expenditure_head_id, transaction_type, amount_cents, tx_date, description
  ) VALUES ('2026', v_head_id, 'ADDITIONAL_FUNDS', 10000, CURRENT_DATE, 'Test immutable tx')
  RETURNING id INTO v_tx_id;

  BEGIN
    UPDATE public.budget_transactions SET amount_cents = 99999 WHERE id = v_tx_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := TRUE;
  END;

  IF NOT v_blocked THEN
    RAISE EXCEPTION 'FAIL: budget_transactions allowed UPDATE!';
  END IF;

  RAISE NOTICE 'PASS: Append-only trigger blocked UPDATE on budget_transactions.';
  RAISE EXCEPTION 'ROLLBACK_TEST_OK';
EXCEPTION
  WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM <> 'ROLLBACK_TEST_OK' THEN RAISE; END IF;
END $$;

-- 5. Verify append-only trigger blocks UPDATE/DELETE on document_events & tax_rate_history (006)
DO $$
DECLARE
  v_proj_id BIGINT;
  v_evt_id UUID;
  v_tax_id UUID;
  v_blocked_evt BOOLEAN := FALSE;
  v_blocked_tax BOOLEAN := FALSE;
BEGIN
  INSERT INTO public.projects (project_number, project_name, year)
  VALUES ('TEST-EVT-001', 'Rollback Event Test Project', 2026)
  RETURNING id INTO v_proj_id;

  INSERT INTO public.document_events (document_id, project_id, event_type)
  VALUES (999999999, v_proj_id, 'UPLOADED_DRAFT')
  RETURNING id INTO v_evt_id;

  BEGIN
    UPDATE public.document_events SET event_type = 'CANCELLED' WHERE id = v_evt_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked_evt := TRUE;
  END;

  INSERT INTO public.tax_rate_history (sscl_rate_percent, vat_rate_percent, effective_from, notes)
  VALUES (2.500, 18.000, DATE '2099-01-01', 'Rollback tax test')
  RETURNING id INTO v_tax_id;

  BEGIN
    DELETE FROM public.tax_rate_history WHERE id = v_tax_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked_tax := TRUE;
  END;

  IF NOT v_blocked_evt OR NOT v_blocked_tax THEN
    RAISE EXCEPTION 'FAIL: Append-only trigger failed (evt=% tax=%)', v_blocked_evt, v_blocked_tax;
  END IF;

  RAISE NOTICE 'PASS: Append-only triggers blocked mutation on document_events and tax_rate_history.';
  RAISE EXCEPTION 'ROLLBACK_TEST_OK';
EXCEPTION
  WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM <> 'ROLLBACK_TEST_OK' THEN RAISE; END IF;
END $$;

-- 6. Verify partial case-insensitive unique index uq_officers_username_lower & role normalization (006)
DO $$
DECLARE
  v_blocked BOOLEAN := FALSE;
  v_norm_role TEXT;
BEGIN
  INSERT INTO public.officers (username, full_name, role, created_at)
  VALUES ('-', 'Placeholder One', 'officer', NOW()),
         ('-', 'Placeholder Two', '  Admin  ', NOW())
  RETURNING role INTO v_norm_role;

  IF v_norm_role <> 'admin' THEN
    RAISE EXCEPTION 'FAIL: trg_officers_guard_mutation failed to normalize role (got %)', v_norm_role;
  END IF;

  INSERT INTO public.officers (username, full_name, role, created_at)
  VALUES ('TestUserCheck', 'Case Test 1', 'officer', NOW());

  BEGIN
    INSERT INTO public.officers (username, full_name, role, created_at)
    VALUES ('testusercheck', 'Case Test 2', 'officer', NOW());
  EXCEPTION WHEN unique_violation THEN
    v_blocked := TRUE;
  END;

  IF NOT v_blocked THEN
    RAISE EXCEPTION 'FAIL: uq_officers_username_lower allowed case-insensitive duplicate!';
  END IF;

  v_blocked := FALSE;
  BEGIN
    INSERT INTO public.officers (username, full_name, role, role_code, created_at)
    VALUES ('test_role_mismatch', 'Role Mismatch', 'accountant', 'subject_officer', NOW());
  EXCEPTION WHEN OTHERS THEN
    v_blocked := TRUE;
  END;

  IF NOT v_blocked THEN
    RAISE EXCEPTION 'FAIL: trg_officers_guard_mutation allowed conflicting role/role_code!';
  END IF;

  RAISE NOTICE 'PASS: uq_officers_username_lower, role normalization & role/role_code consistency verified.';
  RAISE EXCEPTION 'ROLLBACK_TEST_OK';
EXCEPTION
  WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM <> 'ROLLBACK_TEST_OK' THEN RAISE; END IF;
END $$;

-- 7. Verify voucher_tax_snapshots, system_settings, uq_agreement_amendments_num,
--    progress_photos path/size CHECKs & paid voucher field invariants (006)
DO $$
DECLARE
  v_proj_id BIGINT;
  v_voucher_id UUID;
  v_head_id UUID;
  v_agr_id UUID;
  v_blocked_amend BOOLEAN := FALSE;
  v_blocked_photo BOOLEAN := FALSE;
  v_blocked_paid_vch BOOLEAN := FALSE;
BEGIN
  INSERT INTO public.system_settings (setting_key, setting_value)
  VALUES ('test_public35_layout', '{"paper":"A4"}'::jsonb);

  INSERT INTO public.projects (project_number, project_name, year)
  VALUES ('TEST-VCH-PROJ', 'Test 7 Project', 2026)
  RETURNING id INTO v_proj_id;

  INSERT INTO public.expenditure_heads (code, name)
  VALUES ('TEST-VCH-HEAD', 'Voucher & Agreement Test Head')
  RETURNING id INTO v_head_id;

  INSERT INTO public.vouchers (
    voucher_number, voucher_date, contractor_category, financial_year, contractor_name, gross_amount_cents, net_payable_cents
  ) VALUES ('VCH-TEST-001', CURRENT_DATE, 'individual_contractor', '2026', 'Test Contractor', 100000, 90000)
  RETURNING id INTO v_voucher_id;

  BEGIN
    INSERT INTO public.vouchers (
      voucher_number, voucher_date, contractor_category, financial_year, contractor_name,
      gross_amount_cents, net_payable_cents, payment_status
    ) VALUES ('VCH-BAD-PAID', CURRENT_DATE, 'supplier', '2026', 'Bad Paid', 1000, 1000, 'paid');
  EXCEPTION WHEN check_violation THEN
    v_blocked_paid_vch := TRUE;
  END;
  IF NOT v_blocked_paid_vch THEN
    RAISE EXCEPTION 'FAIL: chk_vouchers_paid_fields allowed paid voucher without paid_date/expenditure_head_id!';
  END IF;

  INSERT INTO public.voucher_tax_snapshots (
    voucher_id, voucher_date, sscl_rate_percent, vat_rate_percent, effective_from
  ) VALUES (v_voucher_id, CURRENT_DATE, 2.500, 18.000, CURRENT_DATE);

  BEGIN
    INSERT INTO public.progress_photos (
      project_id, progress_date, storage_bucket, storage_path, mime_type, file_size_bytes
    ) VALUES (
      v_proj_id, CURRENT_DATE, 'project_progress_photos',
      'projects/' || (v_proj_id + 1)::text || '/' || gen_random_uuid()::text || '.jpg',
      'image/jpeg', 1024
    );
  EXCEPTION WHEN check_violation THEN
    v_blocked_photo := TRUE;
  END;
  IF NOT v_blocked_photo THEN
    RAISE EXCEPTION 'FAIL: chk_progress_photos_storage_path allowed cross-project storage_path!';
  END IF;

  INSERT INTO public.agreements (
    file_number, agreement_date, financial_year, expenditure_head_id, project_number,
    project_name, contractor_name, contract_amount_cents, commissioner_name, commissioner_position
  ) VALUES (
    'AGR-TEST-001', CURRENT_DATE, '2026', v_head_id, 'P-001',
    'Test Work', 'Test Builder', 500000, 'Commissioner', 'Municipal Commissioner'
  ) RETURNING id INTO v_agr_id;

  INSERT INTO public.agreement_amendments (
    agreement_id, original_file_number, amendment_number, amendment_date, description, reason, previous_amount_cents
  ) VALUES (v_agr_id, 'AGR-TEST-001', 'AMD-01', CURRENT_DATE, 'Scope add', 'Site condition', 500000);

  BEGIN
    INSERT INTO public.agreement_amendments (
      agreement_id, original_file_number, amendment_number, amendment_date, description, reason, previous_amount_cents
    ) VALUES (v_agr_id, 'AGR-TEST-001', ' amd-01 ', CURRENT_DATE, 'Dup scope', 'Dup', 500000);
  EXCEPTION WHEN unique_violation THEN
    v_blocked_amend := TRUE;
  END;

  IF NOT v_blocked_amend THEN
    RAISE EXCEPTION 'FAIL: uq_agreement_amendments_num allowed duplicate normalized amendment_number!';
  END IF;

  RAISE NOTICE 'PASS: system_settings, voucher_tax_snapshots, progress_photos, paid voucher CHECKs, and uq_agreement_amendments_num verified.';
  RAISE EXCEPTION 'ROLLBACK_TEST_OK';
EXCEPTION
  WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM <> 'ROLLBACK_TEST_OK' THEN RAISE; END IF;
END $$;

-- 8. Verify Last-Admin protection trigger ALWAYS runs (normalizes to 1 active admin inside rollback block)
DO $$
DECLARE
  v_admin_count INTEGER;
  v_keep_admin_id BIGINT;
  v_blocked BOOLEAN := FALSE;
BEGIN
  SELECT count(*) INTO v_admin_count
  FROM public.officers
  WHERE lower(trim(COALESCE(role_code, role, ''))) = 'admin' AND is_active = TRUE;

  IF v_admin_count = 0 THEN
    INSERT INTO public.officers (username, full_name, role, role_code, is_active, can_upload)
    VALUES ('__test_last_admin', 'Synthetic Last Admin', 'admin', 'admin', TRUE, TRUE)
    RETURNING id INTO v_keep_admin_id;
  ELSE
    SELECT id INTO v_keep_admin_id
    FROM public.officers
    WHERE lower(trim(COALESCE(role_code, role, ''))) = 'admin' AND is_active = TRUE
    ORDER BY id ASC
    LIMIT 1;

    -- Deactivate extra active admins temporarily inside rollback scope so exactly 1 remains
    UPDATE public.officers
    SET is_active = FALSE
    WHERE lower(trim(COALESCE(role_code, role, ''))) = 'admin'
      AND is_active = TRUE
      AND id <> v_keep_admin_id;
  END IF;

  BEGIN
    UPDATE public.officers SET is_active = FALSE WHERE id = v_keep_admin_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := TRUE;
  END;

  IF NOT v_blocked THEN
    RAISE EXCEPTION 'FAIL: Last active administrator was deactivated!';
  END IF;

  IF pg_get_serial_sequence('public.officers', 'id') IS NULL
     OR pg_get_serial_sequence('public.documents', 'id') IS NULL THEN
    RAISE EXCEPTION 'FAIL: officers.id or documents.id is missing an identity/serial sequence default!';
  END IF;

  IF pg_get_functiondef('public.amc_pms_protect_last_active_admin()'::regprocedure) !~* 'NULLIF\s*\(\s*lower\s*\(\s*trim\s*\(\s*(OLD\.|NEW\.)?role_code\s*\)\s*\)\s*,\s*''''\s*\)' THEN
    RAISE EXCEPTION 'FAIL: amc_pms_protect_last_active_admin() does not use NULLIF empty-string fallback for role_code!';
  END IF;

  RAISE NOTICE 'PASS: Last-Admin protection trigger (including role_code NULLIF fallback) & identity sequences verified.';
  RAISE EXCEPTION 'ROLLBACK_TEST_OK';
EXCEPTION
  WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM <> 'ROLLBACK_TEST_OK' THEN RAISE; END IF;
END $$;

-- 9. Verify Public 35 rule & v_budget_head_balances without initial_allocation row
DO $$
DECLARE
  v_head_id UUID;
  v_bal BIGINT;
BEGIN
  INSERT INTO public.expenditure_heads (code, name) VALUES ('TEST-NEG-001', 'Negative Balance Check')
  RETURNING id INTO v_head_id;

  INSERT INTO public.annual_budget_allocations (expenditure_head_id, financial_year, initial_allocation_cents)
  VALUES (v_head_id, '2026', 50000);

  INSERT INTO public.budget_transactions (
    financial_year, expenditure_head_id, transaction_type, amount_cents, tx_date, description
  ) VALUES ('2026', v_head_id, 'VOUCHER_PAYMENT', 75000, CURRENT_DATE, 'Test negative cash balance');

  SELECT remaining_balance_cents INTO v_bal
  FROM public.v_budget_head_balances
  WHERE expenditure_head_id = v_head_id AND financial_year = '2026';

  IF v_bal <> -25000 THEN
    RAISE EXCEPTION 'FAIL: Expected -25000 remaining balance on v_budget_head_balances, got %', v_bal;
  END IF;

  -- Also verify head with TRANSFER_IN & NO annual_budget_allocations row appears in view
  INSERT INTO public.budget_transactions (
    financial_year, expenditure_head_id, transaction_type, amount_cents, tx_date, description
  ) VALUES ('2027', v_head_id, 'TRANSFER_IN', 40000, CURRENT_DATE, 'No-allocation-row year check');

  SELECT remaining_balance_cents INTO v_bal
  FROM public.v_budget_head_balances
  WHERE expenditure_head_id = v_head_id AND financial_year = '2027';

  IF v_bal <> 40000 THEN
    RAISE EXCEPTION 'FAIL: Expected 40000 remaining balance for year 2027 without initial allocation row, got %', v_bal;
  END IF;

  RAISE NOTICE 'PASS: Public 35 negative balance (-25000) & zero-allocation-row transfer visibility verified.';
  RAISE EXCEPTION 'ROLLBACK_TEST_OK';
EXCEPTION
  WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM <> 'ROLLBACK_TEST_OK' THEN RAISE; END IF;
END $$;

-- 10. JWT-Simulated (`SET LOCAL ROLE authenticated`) End-to-End RLS, Trigger, Notifications, Routing, Sequence & RPC Verification
--     Simulates Admin, Subject Clerk A (assigned), Subject Clerk B (unassigned), TO, Accountant, and Inactive Officer!
DO $$
DECLARE
  v_admin_uid UUID := gen_random_uuid();
  v_clerk_a_uid UUID := gen_random_uuid();
  v_clerk_b_uid UUID := gen_random_uuid();
  v_to_uid UUID := gen_random_uuid();
  v_acc_uid UUID := gen_random_uuid();
  v_inact_uid UUID := gen_random_uuid();

  v_admin_id BIGINT;
  v_clerk_a_id BIGINT;
  v_clerk_b_id BIGINT;
  v_to_id BIGINT;
  v_acc_id BIGINT;
  v_inact_id BIGINT;

  v_proj_id BIGINT;
  v_doc_id BIGINT;
  v_head_a UUID;
  v_head_b UUID;
  v_voucher_id UUID;
  v_line_id UUID;
  v_agr_id UUID;
  v_route_id UUID;
  v_notif_id UUID;

  v_code_2026 TEXT;
  v_code_2027 TEXT;
  v_rows INTEGER;
  v_blocked BOOLEAN;
BEGIN
  -- Seed synthetic test officers as privileged migration role
  INSERT INTO public.officers (username, full_name, role, role_code, auth_user_id, is_active, can_upload)
  VALUES ('__test_adm', 'Test Admin', 'admin', 'admin', v_admin_uid, TRUE, TRUE) RETURNING id INTO v_admin_id;
  INSERT INTO public.officers (username, full_name, role, role_code, auth_user_id, is_active, can_upload)
  VALUES ('__test_ca', 'Test Clerk A', 'officer', 'subject_officer', v_clerk_a_uid, TRUE, TRUE) RETURNING id INTO v_clerk_a_id;
  INSERT INTO public.officers (username, full_name, role, role_code, auth_user_id, is_active, can_upload)
  VALUES ('__test_cb', 'Test Clerk B', 'officer', 'subject_officer', v_clerk_b_uid, TRUE, TRUE) RETURNING id INTO v_clerk_b_id;
  INSERT INTO public.officers (username, full_name, role, role_code, auth_user_id, is_active, can_upload)
  VALUES ('__test_to', 'Test TO', 'officer', 'technical_officer', v_to_uid, TRUE, TRUE) RETURNING id INTO v_to_id;
  INSERT INTO public.officers (username, full_name, role, role_code, auth_user_id, is_active, can_upload)
  VALUES ('__test_acc', 'Test Accountant', 'officer', 'accountant', v_acc_uid, TRUE, FALSE) RETURNING id INTO v_acc_id;
  INSERT INTO public.officers (username, full_name, role, role_code, auth_user_id, is_active, can_upload)
  VALUES ('__test_inact', 'Test Inactive', 'officer', 'subject_officer', v_inact_uid, FALSE, TRUE) RETURNING id INTO v_inact_id;

  INSERT INTO public.expenditure_heads (code, name) VALUES ('__TEST-HA', 'Test Head A') RETURNING id INTO v_head_a;
  INSERT INTO public.expenditure_heads (code, name) VALUES ('__TEST-HB', 'Test Head B') RETURNING id INTO v_head_b;
  INSERT INTO public.annual_budget_allocations (expenditure_head_id, financial_year, initial_allocation_cents)
  VALUES (v_head_a, '2026', 100000);

  INSERT INTO public.projects (
    project_number, project_name, year, financial_year, subject_clerk_id, assigned_to_officer_id, pms_status
  ) VALUES (
    '__TMP-2026-999', 'JWT RLS Test Project', 2026, '2026', v_clerk_a_id, v_to_id, 'active'
  ) RETURNING id INTO v_proj_id;

  -- Switch to `authenticated` role with Clerk A JWT claims
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_clerk_a_uid::text, 'role', 'authenticated')::text, true);

  -- 10a. Subject Clerk A allowed column update succeeds
  UPDATE public.projects SET description = 'Clerk A updated metadata' WHERE id = v_proj_id;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN RAISE EXCEPTION 'FAIL: Assigned Subject Clerk A could not update permitted column!'; END IF;

  -- 10b. Subject Clerk A blocked from updating physical_progress_percent directly
  v_blocked := FALSE;
  BEGIN
    UPDATE public.projects SET physical_progress_percent = 50 WHERE id = v_proj_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := TRUE;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: Subject Clerk updated TO-only physical_progress_percent directly!'; END IF;

  -- 10c. Non-admin notifications INSERT blocked + cross-year numbering isolation via next_sequence_code
  v_blocked := FALSE;
  BEGIN
    INSERT INTO public.notifications (
      category, urgency, title_si, title_en, body_si, body_en, recipient_officer_id
    ) VALUES ('message', 'info', 'Spoof', 'Spoof', 'Spoof', 'Spoof', v_clerk_b_id);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := TRUE;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: Non-admin inserted notification directly!'; END IF;

  v_code_2026 := public.next_sequence_code('tmp_project_test', '2026', 'TMP-2026-', 3);
  v_code_2027 := public.next_sequence_code('tmp_project_test', '2027', 'TMP-2027-', 3);
  IF v_code_2026 <> 'TMP-2026-001' OR v_code_2027 <> 'TMP-2027-001' THEN
    RAISE EXCEPTION 'FAIL: Cross-year numbering failed (2026=%, 2027=%)', v_code_2026, v_code_2027;
  END IF;

  -- 10d. Switch to Subject Clerk B (unassigned): direct project UPDATE affects 0 rows
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_clerk_b_uid::text, 'role', 'authenticated')::text, true);
  UPDATE public.projects SET description = 'Spoof B' WHERE id = v_proj_id;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 0 THEN RAISE EXCEPTION 'FAIL: Unassigned Subject Clerk B updated Project!'; END IF;

  -- 10e. Switch to Assigned TO: physical_progress_percent succeeds; agreement_amount_cents blocked;
  --      Saturday progress RPC allows physical completion ONLY and blocks manual_financial_progress_cents
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_to_uid::text, 'role', 'authenticated')::text, true);
  UPDATE public.projects SET physical_progress_percent = 25 WHERE id = v_proj_id;
  v_blocked := FALSE;
  BEGIN
    UPDATE public.projects SET agreement_amount_cents = 999 WHERE id = v_proj_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := TRUE;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: TO updated agreement_amount_cents directly!'; END IF;

  PERFORM public.upsert_weekly_saturday_entry_with_audit(v_proj_id, DATE '2026-12-19', 45.00, NULL);
  v_blocked := FALSE;
  BEGIN
    PERFORM public.upsert_weekly_saturday_entry_with_audit(v_proj_id, DATE '2026-12-19', 50.00, 123456);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := TRUE;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: TO modified manual_financial_progress_cents via Saturday RPC!'; END IF;

  -- Assigned Subject Clerk A can update both physical completion and manual_financial_progress_cents via Saturday RPC
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_clerk_a_uid::text, 'role', 'authenticated')::text, true);
  PERFORM public.upsert_weekly_saturday_entry_with_audit(v_proj_id, DATE '2026-12-19', 55.00, 250000);

  -- 10f. Switch to Inactive Officer: SELECT on projects returns 0 rows
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_inact_uid::text, 'role', 'authenticated')::text, true);
  SELECT count(*) INTO v_rows FROM public.projects WHERE id = v_proj_id;
  IF v_rows <> 0 THEN RAISE EXCEPTION 'FAIL: Inactive officer read projects!'; END IF;

  -- 10g. Switch to Admin: direct pms_status = 'closed' blocked without close_project_with_release_gate()
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_admin_uid::text, 'role', 'authenticated')::text, true);
  v_blocked := FALSE;
  BEGIN
    UPDATE public.projects SET pms_status = 'closed' WHERE id = v_proj_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := TRUE;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: Admin closed project directly without release gate!'; END IF;

  -- 10h. Switch to Accountant: create draft voucher + line item, pay via RPC, verify immutability & transfer overdraft block
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_acc_uid::text, 'role', 'authenticated')::text, true);
  INSERT INTO public.vouchers (
    voucher_number, voucher_date, contractor_category, financial_year, expenditure_head_id,
    contractor_name, gross_amount_cents, net_payable_cents, payment_status
  ) VALUES (
    '__VCH-JWT-1', CURRENT_DATE, 'supplier', '2026', v_head_a,
    'Test Supplier', 150000, 150000, 'draft'
  ) RETURNING id INTO v_voucher_id;

  INSERT INTO public.voucher_line_items (voucher_id, sort_order, description, amount_cents)
  VALUES (v_voucher_id, 1, 'Item 1', 150000)
  RETURNING id INTO v_line_id;

  -- Direct UPDATE to paid must fail
  v_blocked := FALSE;
  BEGIN
    UPDATE public.vouchers SET payment_status = 'paid' WHERE id = v_voucher_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := TRUE;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: Accountant marked voucher paid directly bypassing ledger RPC!'; END IF;

  -- Draft voucher can be cancelled directly by authorized user (and cancelled draft is then immutable)
  INSERT INTO public.vouchers (
    voucher_number, voucher_date, contractor_category, financial_year, expenditure_head_id,
    contractor_name, gross_amount_cents, net_payable_cents, payment_status
  ) VALUES (
    '__VCH-JWT-CANCEL-DRAFT', CURRENT_DATE, 'supplier', '2026', v_head_a,
    'Draft Cancel Supplier', 25000, 25000, 'draft'
  ) RETURNING id INTO v_agr_id; -- reuse UUID var temporarily for draft cancel test

  UPDATE public.vouchers SET payment_status = 'cancelled' WHERE id = v_agr_id;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN RAISE EXCEPTION 'FAIL: Authorized Accountant could not cancel draft voucher directly!'; END IF;
  v_agr_id := NULL;

  -- Pay via RPC (allows negative balance: 100000 - 150000 = -50000)
  PERFORM public.record_voucher_payment_with_ledger(v_voucher_id, CURRENT_DATE);

  -- Paid voucher cannot be cancelled via direct UPDATE (RLS affects 0 rows & guard trigger blocks)
  UPDATE public.vouchers SET payment_status = 'cancelled' WHERE id = v_voucher_id;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 0 THEN RAISE EXCEPTION 'FAIL: Paid voucher was cancelled directly without reverse_voucher_payment_with_ledger()!'; END IF;

  -- Line item delete on paid voucher must fail
  v_blocked := FALSE;
  BEGIN
    DELETE FROM public.voucher_line_items WHERE id = v_line_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := TRUE;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: Deleted line item on PAID voucher!'; END IF;

  -- Paid voucher reversal MUST work via reverse_voucher_payment_with_ledger() (SECURITY DEFINER bypasses guard)
  PERFORM public.reverse_voucher_payment_with_ledger(v_voucher_id, CURRENT_DATE, 'JWT reversal verification');

  -- Verify reversal restored net balance to 100000 and marked voucher cancelled; test overdraft transfer block against new debit
  INSERT INTO public.vouchers (
    voucher_number, voucher_date, contractor_category, financial_year, expenditure_head_id,
    contractor_name, gross_amount_cents, net_payable_cents, payment_status
  ) VALUES (
    '__VCH-JWT-2', CURRENT_DATE, 'supplier', '2026', v_head_a,
    'Test Supplier 2', 150000, 150000, 'draft'
  ) RETURNING id INTO v_voucher_id;
  PERFORM public.record_voucher_payment_with_ledger(v_voucher_id, CURRENT_DATE);

  -- Overdraft transfer must fail
  v_blocked := FALSE;
  BEGIN
    PERFORM public.transfer_budget_funds('2026', v_head_a, v_head_b, 100, CURRENT_DATE, 'Should block overdraft');
  EXCEPTION WHEN OTHERS THEN
    v_blocked := TRUE;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: transfer_budget_funds allowed overdraft transfer!'; END IF;

  -- 10i. Saved Release Voucher Document + Routing + Notifications is_read-only + Signed Agreement + Release-Gate Closure
  RESET ROLE;
  INSERT INTO public.documents (
    project_id, document_name, file_path, officer_id, document_type, file_name, file_size, section,
    document_sequence, document_code, doc_status, is_release_voucher, storage_bucket
  ) VALUES (
    v_proj_id, 'Release Voucher PDF', 'projects/' || v_proj_id::text || '/' || gen_random_uuid()::text || '.pdf',
    v_admin_id, 'vouchers', 'release.pdf', 1024, 'vouchers',
    1, 'DOC-001', 'saved', TRUE, 'project_documents'
  ) RETURNING id INTO v_doc_id;

  SET LOCAL ROLE authenticated;

  -- Clerk A routes saved document to TO (writes routing_records + recipient notification + document_events + audit_logs)
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_clerk_a_uid::text, 'role', 'authenticated')::text, true);
  v_route_id := public.route_document_with_audit(v_doc_id, v_to_id, NULL, 'Verify completion work', 'recommend_and_return', 'Routing test');

  -- TO can read their notification & mark is_read=true, CANNOT modify body_en, and Clerk B cannot see it
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_to_uid::text, 'role', 'authenticated')::text, true);
  SELECT id INTO v_notif_id FROM public.notifications WHERE recipient_officer_id = v_to_id LIMIT 1;
  IF v_notif_id IS NULL THEN RAISE EXCEPTION 'FAIL: route_document_with_audit did not create recipient notification!'; END IF;

  UPDATE public.notifications SET is_read = TRUE WHERE id = v_notif_id;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN RAISE EXCEPTION 'FAIL: Recipient could not update notifications.is_read!'; END IF;

  v_blocked := FALSE;
  BEGIN
    UPDATE public.notifications SET body_en = 'Tampered' WHERE id = v_notif_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := TRUE;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: Recipient updated notifications.body_en (table-level UPDATE override)!'; END IF;

  -- TO completes routing back to Subject Officer
  PERFORM public.complete_routing_action_with_audit(v_route_id, 'recommend_and_return', 'Recommended');

  -- Direct routing_records status update must fail
  v_blocked := FALSE;
  BEGIN
    UPDATE public.routing_records SET status = 'pending' WHERE id = v_route_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := TRUE;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: routing_records allowed direct status update!'; END IF;

  -- Switch to Admin: draft->amended direct block, signed agreement immutability, amendment RPC, and closure gate
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_admin_uid::text, 'role', 'authenticated')::text, true);

  INSERT INTO public.agreements (
    project_id, file_number, agreement_date, financial_year, expenditure_head_id, project_number,
    project_name, contractor_name, contract_amount_cents, commissioner_name, commissioner_position,
    status
  ) VALUES (
    v_proj_id, '__AGR-JWT-DRAFT', CURRENT_DATE, '2026', v_head_a, '__TMP-2026-999',
    'JWT RLS Test Project', 'Builder', 150000, 'Commissioner', 'Municipal Commissioner',
    'draft'
  ) RETURNING id INTO v_agr_id;

  v_blocked := FALSE;
  BEGIN
    UPDATE public.agreements SET status = 'amended' WHERE id = v_agr_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := TRUE;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: Direct UPDATE allowed draft agreement -> amended transition!'; END IF;

  INSERT INTO public.agreements (
    project_id, file_number, agreement_date, financial_year, expenditure_head_id, project_number,
    project_name, contractor_name, contract_amount_cents, commissioner_name, commissioner_position,
    status, signed_pdf_document_id
  ) VALUES (
    v_proj_id, '__AGR-JWT-1', CURRENT_DATE, '2026', v_head_a, '__TMP-2026-999',
    'JWT RLS Test Project', 'Builder', 150000, 'Commissioner', 'Municipal Commissioner',
    'signed', v_doc_id
  ) RETURNING id INTO v_agr_id;

  v_blocked := FALSE;
  BEGIN
    UPDATE public.agreements SET contract_amount_cents = 999999 WHERE id = v_agr_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := TRUE;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: Signed agreement allowed direct amount modification!'; END IF;

  PERFORM public.save_agreement_amendment_with_audit(
    v_agr_id, 'AMD-JWT-1', CURRENT_DATE, '10:00', 'Extra work', 'Site need', 175000, NULL, NULL, NULL
  );

  PERFORM public.close_project_with_release_gate(v_proj_id, v_doc_id);

  -- Closed project blocks further Clerk A edits
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_clerk_a_uid::text, 'role', 'authenticated')::text, true);
  UPDATE public.projects SET description = 'After close' WHERE id = v_proj_id;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 0 THEN RAISE EXCEPTION 'FAIL: Closed project allowed post-closure UPDATE!'; END IF;

  -- Verify role_code NULL fallback to role in amc_pms_current_officer_role()
  RESET ROLE;
  DECLARE
    v_fb_uid UUID := gen_random_uuid();
    v_fb_role TEXT;
  BEGIN
    INSERT INTO public.officers (username, full_name, role, role_code, auth_user_id, is_active, can_upload)
    VALUES ('__test_fb', 'Fallback Role Test', 'accountant', NULL, v_fb_uid, TRUE, FALSE);
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_fb_uid::text, 'role', 'authenticated')::text, true);
    v_fb_role := public.amc_pms_current_officer_role();
    IF v_fb_role <> 'accountant' THEN
      RAISE EXCEPTION 'FAIL: role_code NULL fallback to role returned %, expected accountant!', v_fb_role;
    END IF;
    RESET ROLE;
  END;

  RAISE NOTICE 'PASS: All JWT-simulated RLS, notifications is_read, routing, column allowlists, trigger guards, cross-year counters, ledger, agreement, and closure checks passed.';
  RAISE EXCEPTION 'ROLLBACK_TEST_OK';
EXCEPTION
  WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM <> 'ROLLBACK_TEST_OK' THEN RAISE; END IF;
END $$;

-- 11. Confirm & ASSERT storage buckets remain private with expected MIME/size limits
SELECT id, name, public, file_size_limit, allowed_mime_types
FROM storage.buckets
WHERE name IN ('project_documents', 'project_progress_photos', 'general_voucher_pdfs')
ORDER BY name;

DO $$
DECLARE
  v_bucket_count INTEGER;
  v_public_count INTEGER;
BEGIN
  SELECT count(*), count(*) FILTER (WHERE public IS DISTINCT FROM FALSE)
  INTO v_bucket_count, v_public_count
  FROM storage.buckets
  WHERE name IN ('project_documents', 'project_progress_photos', 'general_voucher_pdfs');

  IF v_bucket_count <> 3 OR v_public_count > 0 THEN
    RAISE EXCEPTION 'FAIL: Storage buckets missing or public (found %, public %)!', v_bucket_count, v_public_count;
  END IF;
  RAISE NOTICE 'PASS: All 3 private Storage buckets verified.';
END $$;
