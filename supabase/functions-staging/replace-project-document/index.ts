// =============================================================================
// STAGING-ONLY DRAFT v4: supabase/functions-staging/replace-project-document/index.ts
// Target Staging Project Ref : hltxgalcobupxrblzsig (AMC Unified System - Staging)
// DO NOT deploy to Production (wfwwjfmykuiwhezczrty).
//
// Environment variables required at Staging deploy time (keep values blank in repo):
//   - SUPABASE_URL
//   - SUPABASE_ANON_KEY
//   - SERVICE_ROLE_KEY (or Supabase runtime default SUPABASE_SERVICE_ROLE_KEY)
//   - ALLOWED_ORIGINS (REQUIRED for browser calls; comma-separated exact origins)
//   - STORAGE_PATH_TEMPLATE (OPTIONAL; defaults to 'projects/{project_id}/{uuid}.pdf'.
//     Any custom value that does not match 'projects/{project_id}/{uuid}.pdf'
//     EXACTLY is rejected with HTTP 500 to guarantee project_file_allowed() compatibility.)
//
// v4 upgrades (requires migrations 20261218_001 through 20261218_005):
//   1. Atomic DB transaction: uploads NEW PDF first to a fresh UUID path, then
//      calls `public.amc_pms_replace_document_with_audit` (service_role ONLY)
//      to re-verify immutability under FOR UPDATE lock, update `documents`,
//      append `document_events`, and insert mandatory `audit_logs` atomically.
//      Previous PDF is removed ONLY AFTER the DB transaction commits; if the
//      RPC fails, the new PDF cleanup is attempted and the original is preserved.
//   2. Storage path strictly locked to `projects/{project_id}/{uuid}.pdf`; any
//      invalid custom STORAGE_PATH_TEMPLATE is rejected with HTTP 500.
//   3. Checks `.error` on EVERY immutability/reference pre-check (agreements and
//      vouchers) using `.limit(1)`. Preserves BIGINT string IDs,
//      `storage_bucket === 'project_documents'`, `document_sequence` /
//      `document_code`, and fail-closed CORS.
// =============================================================================

import { createClient } from 'npm:@supabase/supabase-js@2';

const BUCKET_NAME = 'project_documents';
const MAX_PDF_BYTES = 20 * 1024 * 1024; // 20,971,520 bytes
const PG_BIGINT_MAX = 9223372036854775807n;
const DEFAULT_STORAGE_PATH_TEMPLATE = 'projects/{project_id}/{uuid}.pdf';
const STRICT_STORAGE_PATH_TEMPLATE_RE = /^projects\/\{project_id\}\/\{uuid\}\.pdf$/;
const STRICT_STORAGE_PATH_RE =
  /^projects\/[1-9]\d{0,18}\/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.pdf$/i;
const REPLACEABLE_STATUSES = new Set(['draft', 'returned_for_correction']);

function getCorsConfig(req: Request): { headers: Record<string, string>; originAllowed: boolean } {
  const origin = (req.headers.get('origin') ?? '').trim();
  const allowList = (Deno.env.get('ALLOWED_ORIGINS') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const baseHeaders: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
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

function buildSafeStoragePath(projectId: string): string | null {
  const template = (Deno.env.get('STORAGE_PATH_TEMPLATE') ?? DEFAULT_STORAGE_PATH_TEMPLATE).trim();
  if (!STRICT_STORAGE_PATH_TEMPLATE_RE.test(template)) {
    return null;
  }
  const built = `projects/${projectId}/${crypto.randomUUID()}.pdf`;
  if (!STRICT_STORAGE_PATH_RE.test(built)) {
    return null;
  }
  return built;
}

function hasPdfMagicBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 5 &&
    bytes[0] === 0x25 && // %
    bytes[1] === 0x50 && // P
    bytes[2] === 0x44 && // D
    bytes[3] === 0x46 && // F
    bytes[4] === 0x2d    // -
  );
}

async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function sanitizeFileName(rawName: string): string {
  const base = rawName.split(/[/\\]/).pop() ?? 'document.pdf';
  const cleaned = base.replace(/[^a-zA-Z0-9._\-\u0D80-\u0DFF ]/g, '_').trim();
  return cleaned.length > 0 ? cleaned.slice(0, 180) : 'document.pdf';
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
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed. Use POST.' }, 405, cors.headers);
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

  // 3. Parse multipart form data
  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return jsonResponse({ error: 'Expected multipart/form-data request.' }, 400, cors.headers);
  }

  const documentId = parsePositiveBigIntString(formData.get('document_id'));
  if (!documentId) {
    return jsonResponse({ error: 'A valid positive integer document_id is required.' }, 400, cors.headers);
  }

  const file = formData.get('file');
  if (!(file instanceof File)) {
    return jsonResponse({ error: 'A PDF file field named "file" is required.' }, 400, cors.headers);
  }

  const descriptionRaw = formData.get('description');
  const nextDescription = typeof descriptionRaw === 'string' ? descriptionRaw.trim() : null;

  // 4. Load document & parent project (include previous mutable fields for compensating rollback)
  const { data: doc, error: docErr } = await adminClient
    .from('documents')
    .select('id, project_id, section, file_path, file_name, file_size, mime_type, description, updated_at, storage_bucket, doc_status, document_code, sha256_checksum, is_release_voucher, linked_agreement_id, linked_voucher_id')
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
    .select('id, archived_at, pms_status, subject_clerk_id, assigned_to_officer_id, assigned_ato_officer_id, closure_release_voucher_doc_id')
    .eq('id', docProjectIdStr)
    .maybeSingle();

  if (projErr) {
    return jsonResponse({ error: 'Failed to load parent project; original document and PDF preserved.' }, 500, cors.headers);
  }
  if (!project) {
    return jsonResponse({ error: 'Parent project not found.' }, 404, cors.headers);
  }
  if (project.archived_at !== null) {
    return jsonResponse({ error: 'Conflict: Cannot replace documents in an archived project.' }, 409, cors.headers);
  }
  if (project.pms_status === 'closed') {
    return jsonResponse({ error: 'Conflict: Cannot replace documents in a closed project.' }, 409, cors.headers);
  }

  const isAssignedClerk =
    callerRole === 'subject_officer' &&
    project.subject_clerk_id !== null &&
    String(project.subject_clerk_id) === callerIdStr;
  const isAssignedToForProgress =
    doc.section === 'progress' &&
    (callerRole === 'technical_officer' || callerRole === 'assistant_technical_officer') &&
    ((project.assigned_to_officer_id !== null && String(project.assigned_to_officer_id) === callerIdStr) ||
      (project.assigned_ato_officer_id !== null && String(project.assigned_ato_officer_id) === callerIdStr));

  if (!isActiveAdmin && !(caller.can_upload === true && (isAssignedClerk || isAssignedToForProgress))) {
    return jsonResponse(
      { error: 'Forbidden: Only active administrators or authorized officers assigned to this project can replace.' },
      403,
      cors.headers,
    );
  }

  // 5. Immutability guards (fail closed on ANY query error)
  if (!REPLACEABLE_STATUSES.has(String(doc.doc_status))) {
    return jsonResponse(
      { error: "Conflict: Only 'draft' or 'returned_for_correction' documents may be replaced." },
      409,
      cors.headers,
    );
  }
  if (
    doc.is_release_voucher === true ||
    (project.closure_release_voucher_doc_id !== null && String(project.closure_release_voucher_doc_id) === documentId)
  ) {
    return jsonResponse({ error: 'Conflict: Release voucher PDFs cannot be overwritten.' }, 409, cors.headers);
  }

  const [agRef, vRef, payRef] = await Promise.all([
    adminClient.from('agreements').select('id, status').eq('signed_pdf_document_id', documentId).limit(1),
    adminClient.from('vouchers').select('id, payment_status').eq('pdf_document_id', documentId).limit(1),
    adminClient.from('payment_certificates').select('id, status').eq('document_id', documentId).limit(1),
  ]);

  if (agRef.error || vRef.error || payRef.error) {
    return jsonResponse(
      {
        error: 'Failed to complete immutability reference checks; replacement aborted and original document/PDF preserved.',
        failed_checks: {
          agreements: Boolean(agRef.error),
          vouchers: Boolean(vRef.error),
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
    return jsonResponse({ error: 'Conflict: Signed agreement PDFs are immutable and cannot be replaced.' }, 409, cors.headers);
  }

  const hasPaidVoucher =
    Array.isArray(vRef.data) && vRef.data.some((row) => String(row.payment_status) === 'paid');
  if (hasPaidVoucher) {
    return jsonResponse({ error: 'Conflict: Paid voucher PDFs are immutable and cannot be replaced.' }, 409, cors.headers);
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

  // 6. Strict PDF validation (size, MIME, extension, %PDF- magic bytes) & strict path format
  const safeFileName = sanitizeFileName(file.name);
  if (!safeFileName.toLowerCase().endsWith('.pdf')) {
    return jsonResponse({ error: 'Only .pdf files are allowed in project_documents.' }, 400, cors.headers);
  }
  if (file.type && file.type.toLowerCase() !== 'application/pdf') {
    return jsonResponse({ error: 'Invalid MIME type. Only application/pdf is allowed.' }, 400, cors.headers);
  }
  if (file.size <= 0 || file.size > MAX_PDF_BYTES) {
    return jsonResponse({ error: 'PDF file must be between 1 byte and 20 MB (20,971,520 bytes).' }, 400, cors.headers);
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength <= 0 || bytes.byteLength > MAX_PDF_BYTES) {
    return jsonResponse({ error: 'PDF byte length exceeds 20 MB limit.' }, 400, cors.headers);
  }
  if (!hasPdfMagicBytes(bytes)) {
    return jsonResponse({ error: 'File content is not a valid PDF (%PDF- header missing).' }, 400, cors.headers);
  }

  const newFilePath = buildSafeStoragePath(docProjectIdStr);
  if (!newFilePath) {
    return jsonResponse(
      { error: 'Server configuration error: STORAGE_PATH_TEMPLATE must match projects/{project_id}/{uuid}.pdf exactly.' },
      500,
      cors.headers,
    );
  }

  const newSha256 = await computeSha256Hex(bytes);
  const previousFilePath = doc.file_path;

  // 7. Upload NEW PDF first to a fresh UUID path (never overwrite in place)
  const { error: uploadErr } = await adminClient.storage
    .from(BUCKET_NAME)
    .upload(newFilePath, bytes, {
      contentType: 'application/pdf',
      upsert: false,
    });

  if (uploadErr) {
    return jsonResponse({ error: 'Failed to upload replacement PDF; existing document was not modified.' }, 500, cors.headers);
  }

  // 8. Single atomic DB transaction: lock + re-verify immutability + update documents
  //    + insert append-only document_events + mandatory audit_logs.
  //    Previous PDF is removed ONLY AFTER this transaction commits!
  const { data: rpcRows, error: rpcErr } = await adminClient.rpc('amc_pms_replace_document_with_audit', {
    p_actor_officer_id: callerIdStr,
    p_document_id: documentId,
    p_new_file_path: newFilePath,
    p_new_file_name: safeFileName,
    p_new_file_size: bytes.byteLength,
    p_new_sha256: newSha256,
    p_new_description: nextDescription,
  });

  const rpcRow = Array.isArray(rpcRows) ? rpcRows[0] : rpcRows;
  const updatedDoc = rpcRow?.updated_doc ?? null;
  const dbPreviousPath = rpcRow?.previous_file_path ?? previousFilePath;

  if (rpcErr || !updatedDoc) {
    const { error: rmNewErr } = await adminClient.storage.from(BUCKET_NAME).remove([newFilePath]);
    const status =
      rpcErr?.code === '42501'
        ? 403
        : rpcErr?.code === 'P0002'
          ? 404
          : rpcErr?.code === '23514'
            ? 409
            : rpcErr?.code === '22023'
              ? 400
              : 500;
    return jsonResponse(
      {
        error: 'Atomic replacement + audit failed; original document and PDF preserved.',
        audit_logged: false,
        new_file_rolled_back: !rmNewErr,
      },
      status,
      cors.headers,
    );
  }

  // 9. Remove previous PDF only AFTER the atomic DB transaction succeeded
  let oldFileCleanupPending = false;
  if (dbPreviousPath && dbPreviousPath !== newFilePath) {
    const { error: rmErr } = await adminClient.storage.from(BUCKET_NAME).remove([dbPreviousPath]);
    if (rmErr) {
      oldFileCleanupPending = true;
    }
  }

  return jsonResponse(
    {
      document: { ...updatedDoc, id: documentId, project_id: docProjectIdStr },
      audit_logged: true,
      old_file_cleanup_pending: oldFileCleanupPending,
    },
    200,
    cors.headers,
  );
});
