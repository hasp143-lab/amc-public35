// =============================================================================
// STAGING-ONLY DRAFT v4: supabase/functions-staging/delete-project-document/index.ts
// Target Staging Project Ref : hltxgalcobupxrblzsig (AMC Unified System - Staging)
// DO NOT deploy to Production (wfwwjfmykuiwhezczrty).
//
// Environment variables required at Staging deploy time (keep values blank in repo):
//   - SUPABASE_URL
//   - SUPABASE_ANON_KEY
//   - SERVICE_ROLE_KEY (or Supabase runtime default SUPABASE_SERVICE_ROLE_KEY)
//   - ALLOWED_ORIGINS (REQUIRED for browser calls; comma-separated exact origins)
//
// v4 upgrades (requires migrations 20261218_001 through 20261218_005):
//   1. Checks `.error` on EVERY immutability/reference pre-check (agreements,
//      vouchers, routing_records, payment_certificates) using `.limit(1)`. If ANY
//      query fails, aborts immediately with HTTP 500 preserving document and PDF.
//   2. Atomic DB transactions (service_role ONLY):
//      - `cancel` mode: calls `public.amc_pms_cancel_document_with_audit`
//        (status update + `document_events` + `audit_logs` in ONE transaction;
//        never deletes or reuses DOC-001 sequence numbers).
//      - `delete` mode (unnumbered, unreferenced drafts only): calls
//        `public.amc_pms_delete_draft_document_with_audit` (re-checks locks &
//        references under FOR UPDATE, deletes DB row + `document_events` +
//        `audit_logs` in ONE transaction). Storage PDF is removed ONLY AFTER
//        the atomic DB transaction commits.
//   3. Preserves BIGINT string IDs, `storage_bucket === 'project_documents'`,
//      and fail-closed CORS.
// =============================================================================

import { createClient } from 'npm:@supabase/supabase-js@2';

const BUCKET_NAME = 'project_documents';
const PG_BIGINT_MAX = 9223372036854775807n;

function getCorsConfig(req: Request): { headers: Record<string, string>; originAllowed: boolean } {
  const origin = (req.headers.get('origin') ?? '').trim();
  const allowList = (Deno.env.get('ALLOWED_ORIGINS') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const baseHeaders: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, DELETE, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };

  if (!origin) return { headers: baseHeaders, originAllowed: true };
  if (allowList.length > 0 && allowList.includes(origin)) {
    return { headers: { ...baseHeaders, 'Access-Control-Allow-Origin': origin }, originAllowed: true };
  }
  return { headers: baseHeaders, originAllowed: false };
}

function jsonResponse(body: Record<string, unknown>, status: number, corsHeaders: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function parsePositiveBigIntString(raw: unknown): string | null {
  const str = String(raw ?? '').trim();
  if (!/^[1-9]\d{0,18}$/.test(str)) return null;
  const val = BigInt(str);
  return val >= 1n && val <= PG_BIGINT_MAX ? str : null;
}

Deno.serve(async (req: Request) => {
  const cors = getCorsConfig(req);
  if (req.method === 'OPTIONS') {
    return cors.originAllowed
      ? new Response('ok', { headers: cors.headers })
      : jsonResponse({ error: 'Forbidden: Origin not in ALLOWED_ORIGINS.' }, 403, cors.headers);
  }
  if (!cors.originAllowed) {
    return jsonResponse({ error: 'Forbidden: Origin not in ALLOWED_ORIGINS.' }, 403, cors.headers);
  }
  if (req.method !== 'POST' && req.method !== 'DELETE') {
    return jsonResponse({ error: 'Method not allowed. Use POST or DELETE.' }, 405, cors.headers);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim();
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')?.trim();
  const serviceRoleKey =
    Deno.env.get('SERVICE_ROLE_KEY')?.trim() || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim();
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ error: 'Server configuration missing required environment bindings.' }, 500, cors.headers);
  }

  // 1. Validate caller JWT via anon client
  const authHeader = req.headers.get('authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Unauthorized: Missing or malformed Bearer token.' }, 401, cors.headers);
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    return jsonResponse({ error: 'Unauthorized: Empty Bearer token.' }, 401, cors.headers);
  }
  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

  const { data: userData, error: userErr } = await userClient.auth.getUser(token);
  if (userErr || !userData?.user) {
    return jsonResponse({ error: 'Unauthorized: Invalid or expired access token.' }, 401, cors.headers);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 2. Verify active officer
  const { data: caller, error: callerErr } = await adminClient
    .from('officers')
    .select('id, role, role_code, is_active, can_upload')
    .eq('auth_user_id', userData.user.id)
    .maybeSingle();

  if (callerErr || !caller || caller.is_active !== true) {
    return jsonResponse({ error: 'Forbidden: Active officer account required.' }, 403, cors.headers);
  }

  const callerIdStr = String(caller.id);
  const callerRoleRaw = String(caller.role ?? '').trim().toLowerCase();
  const callerRoleCodeRaw = String(caller.role_code ?? '').trim().toLowerCase();
  const isActiveAdmin = callerRoleRaw === 'admin' || callerRoleCodeRaw === 'admin';
  const callerRole = callerRoleCodeRaw || callerRoleRaw;

  let payload: Record<string, unknown>;
  try {
    payload = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400, cors.headers);
  }

  const documentId = parsePositiveBigIntString(payload.document_id);
  if (!documentId) {
    return jsonResponse({ error: 'A valid positive integer document_id is required.' }, 400, cors.headers);
  }

  const rawMode = payload.mode === undefined ? 'delete' : typeof payload.mode === 'string' ? payload.mode.trim().toLowerCase() : '';
  if (rawMode !== 'cancel' && rawMode !== 'delete') {
    return jsonResponse({ error: "mode must be 'delete' or 'cancel'." }, 400, cors.headers);
  }
  const mode = rawMode;
  const cancelReason = typeof payload.cancel_reason === 'string' ? payload.cancel_reason.trim() : '';

  // 3. Load document & parent project
  const { data: doc, error: docErr } = await adminClient
    .from('documents')
    .select('id, project_id, file_path, doc_status, cancel_reason, updated_at, document_sequence, document_code, linked_agreement_id, linked_voucher_id, is_release_voucher, storage_bucket')
    .eq('id', documentId)
    .maybeSingle();

  if (docErr) {
    return jsonResponse({ error: 'Failed to load document record; original document and PDF preserved.' }, 500, cors.headers);
  }
  if (!doc) {
    return jsonResponse({ error: 'Document not found.' }, 404, cors.headers);
  }
  if (doc.storage_bucket && String(doc.storage_bucket) !== BUCKET_NAME) {
    return jsonResponse({ error: 'Conflict: Document does not belong to project_documents bucket.' }, 409, cors.headers);
  }

  const docProjectIdStr = String(doc.project_id);
  const { data: project, error: projErr } = await adminClient
    .from('projects')
    .select('id, archived_at, pms_status, subject_clerk_id, closure_release_voucher_doc_id')
    .eq('id', docProjectIdStr)
    .maybeSingle();

  if (projErr) {
    return jsonResponse({ error: 'Failed to load parent project; original document and PDF preserved.' }, 500, cors.headers);
  }
  if (!project) {
    return jsonResponse({ error: 'Parent project not found.' }, 404, cors.headers);
  }
  if (project.archived_at !== null) {
    return jsonResponse({ error: 'Conflict: Cannot modify documents in an archived project.' }, 409, cors.headers);
  }
  if (project.pms_status === 'closed') {
    return jsonResponse({ error: 'Conflict: Cannot delete or cancel documents in a closed project.' }, 409, cors.headers);
  }

  const isAssignedClerk =
    callerRole === 'subject_officer' &&
    project.subject_clerk_id !== null &&
    String(project.subject_clerk_id) === callerIdStr;

  if (!isActiveAdmin && !(caller.can_upload === true && isAssignedClerk)) {
    return jsonResponse(
      { error: 'Forbidden: Only active administrators or the assigned Subject Clerk can remove this document.' },
      403,
      cors.headers,
    );
  }

  // 4. Immutability guards (fail closed on ANY query error)
  if (
    doc.is_release_voucher === true ||
    (project.closure_release_voucher_doc_id !== null && String(project.closure_release_voucher_doc_id) === documentId)
  ) {
    return jsonResponse({ error: 'Conflict: Release voucher PDFs are immutable and cannot be deleted or cancelled.' }, 409, cors.headers);
  }

  const [agRef, vRef, routeRef, payRef] = await Promise.all([
    adminClient.from('agreements').select('id, status').eq('signed_pdf_document_id', documentId).limit(1),
    adminClient.from('vouchers').select('id, payment_status').eq('pdf_document_id', documentId).limit(1),
    adminClient.from('routing_records').select('id').eq('document_id', documentId).limit(1),
    adminClient.from('payment_certificates').select('id, status').eq('document_id', documentId).limit(1),
  ]);

  if (agRef.error || vRef.error || routeRef.error || payRef.error) {
    return jsonResponse(
      {
        error: 'Failed to complete immutability reference checks; operation aborted and original document/PDF preserved.',
        failed_checks: {
          agreements: Boolean(agRef.error),
          vouchers: Boolean(vRef.error),
          routing_records: Boolean(routeRef.error),
          payment_certificates: Boolean(payRef.error),
        },
      },
      500,
      cors.headers,
    );
  }

  const hasLockedAgreement =
    Array.isArray(agRef.data) &&
    agRef.data.some((row) => ['signed', 'amended', 'terminated'].includes(String(row.status)));
  if (hasLockedAgreement) {
    return jsonResponse({ error: 'Conflict: Signed agreement PDFs are immutable and cannot be deleted or cancelled.' }, 409, cors.headers);
  }

  const hasPaidVoucher =
    Array.isArray(vRef.data) && vRef.data.some((row) => String(row.payment_status) === 'paid');
  if (hasPaidVoucher) {
    return jsonResponse({ error: 'Conflict: Paid voucher PDFs are immutable and cannot be deleted or cancelled.' }, 409, cors.headers);
  }

  const hasLockedPayCert =
    Array.isArray(payRef.data) && payRef.data.some((row) => ['approved', 'paid'].includes(String(row.status)));
  if (hasLockedPayCert) {
    return jsonResponse(
      { error: 'Conflict: Documents linked to approved or paid payment certificates are immutable.' },
      409,
      cors.headers,
    );
  }

  if (
    mode === 'delete' &&
    ((Array.isArray(routeRef.data) && routeRef.data.length > 0) ||
      (Array.isArray(payRef.data) && payRef.data.length > 0) ||
      (Array.isArray(agRef.data) && agRef.data.length > 0) ||
      (Array.isArray(vRef.data) && vRef.data.length > 0))
  ) {
    return jsonResponse(
      { error: 'Conflict: Linked or routed documents cannot be hard-deleted; use cancel mode instead.' },
      409,
      cors.headers,
    );
  }

  // 5. Soft-cancel flow: single atomic transaction (never deletes or reuses DOC-001 number)
  if (mode === 'cancel') {
    if (!cancelReason) {
      return jsonResponse({ error: 'cancel_reason is mandatory when cancelling a document.' }, 400, cors.headers);
    }
    const { data: cancelledDoc, error: cancelRpcErr } = await adminClient.rpc('amc_pms_cancel_document_with_audit', {
      p_actor_officer_id: callerIdStr,
      p_document_id: documentId,
      p_cancel_reason: cancelReason,
    });
    if (cancelRpcErr || !cancelledDoc) {
      const status =
        cancelRpcErr?.code === '42501'
          ? 403
          : cancelRpcErr?.code === 'P0002'
            ? 404
            : cancelRpcErr?.code === '23514'
              ? 409
              : cancelRpcErr?.code === '22023'
                ? 400
                : 500;
      return jsonResponse(
        { error: 'Atomic cancel + audit failed; original document and PDF preserved.', audit_logged: false },
        status,
        cors.headers,
      );
    }
    return jsonResponse(
      {
        status: 'cancelled',
        document: { ...cancelledDoc, id: documentId, project_id: docProjectIdStr },
        audit_logged: true,
      },
      200,
      cors.headers,
    );
  }

  // 6. Hard-delete flow: single atomic transaction (DB delete + document_events + audit_logs)
  //    Storage PDF is removed ONLY AFTER the atomic DB transaction commits!
  const { data: deletedFilePath, error: delRpcErr } = await adminClient.rpc('amc_pms_delete_draft_document_with_audit', {
    p_actor_officer_id: callerIdStr,
    p_document_id: documentId,
  });

  if (delRpcErr) {
    const status =
      delRpcErr.code === '42501'
        ? 403
        : delRpcErr.code === 'P0002'
          ? 404
          : delRpcErr.code === '23514'
            ? 409
            : 500;
    return jsonResponse(
      { error: 'Atomic draft delete + audit failed; document and Storage PDF preserved intact.', audit_logged: false },
      status,
      cors.headers,
    );
  }

  const filePath = typeof deletedFilePath === 'string' && deletedFilePath.trim().length > 0 ? deletedFilePath : null;
  let storageCleanupPending = false;
  if (filePath) {
    const { error: rmErr } = await adminClient.storage.from(BUCKET_NAME).remove([filePath]);
    if (rmErr) {
      storageCleanupPending = true;
    }
  }

  return jsonResponse(
    {
      status: 'deleted',
      document_id: documentId,
      audit_logged: true,
      storage_cleanup_pending: storageCleanupPending,
    },
    200,
    cors.headers,
  );
});
