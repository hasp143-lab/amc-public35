// =============================================================================
// STAGING-ONLY DRAFT v4: supabase/functions-staging/upload-project-document/index.ts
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
//   1. Atomic DB transaction: uploads PDF FIRST, then calls
//      `public.amc_pms_finalize_document_upload_with_audit` (service_role ONLY)
//      to re-verify permissions/gates under FOR UPDATE lock, allocate DOC-001
//      (only when doc_status === 'saved'), insert `documents`, append
//      `document_events`, and insert mandatory `audit_logs` in ONE transaction.
//      Zero burned sequence numbers and zero missing audit logs on failure;
//      Storage PDF cleanup is attempted immediately if the RPC fails.
//   2. Storage path strictly locked to `projects/{project_id}/{uuid}.pdf`; any
//      invalid custom STORAGE_PATH_TEMPLATE is rejected with HTTP 500.
//   3. Preserves BIGINT string IDs, strict %PDF- / 20 MB checks, and fail-closed CORS.
// =============================================================================

import { createClient } from 'npm:@supabase/supabase-js@2';

const BUCKET_NAME = 'project_documents';
const MAX_PDF_BYTES = 20 * 1024 * 1024; // 20,971,520 bytes
const PG_BIGINT_MAX = 9223372036854775807n;
const DEFAULT_STORAGE_PATH_TEMPLATE = 'projects/{project_id}/{uuid}.pdf';
const STRICT_STORAGE_PATH_TEMPLATE_RE = /^projects\/\{project_id\}\/\{uuid\}\.pdf$/;
const STRICT_STORAGE_PATH_RE =
  /^projects\/[1-9]\d{0,18}\/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.pdf$/i;

const VALID_SECTIONS = new Set([
  'letters',
  'estimates',
  'fsc',
  'agreement',
  'vouchers',
  'progress',
  'bills',
  'completion',
  'deposits',
]);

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

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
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

  const projectId = parsePositiveBigIntString(formData.get('project_id'));
  if (!projectId) {
    return jsonResponse({ error: 'A valid positive integer project_id is required.' }, 400, cors.headers);
  }

  const file = formData.get('file');
  if (!(file instanceof File)) {
    return jsonResponse({ error: 'A PDF file field named "file" is required.' }, 400, cors.headers);
  }

  const rawSection = String(formData.get('section') ?? '').trim().toLowerCase();
  const section = rawSection.length > 0 ? rawSection : null;
  if (section !== null && !VALID_SECTIONS.has(section)) {
    return jsonResponse({ error: 'Invalid document section.' }, 400, cors.headers);
  }

  const rawDocStatus = String(formData.get('doc_status') ?? 'draft').trim().toLowerCase();
  if (rawDocStatus !== 'draft' && rawDocStatus !== 'saved') {
    return jsonResponse({ error: "doc_status on upload must be 'draft' or 'saved'." }, 400, cors.headers);
  }

  const documentName = String(formData.get('document_name') ?? '').trim() || sanitizeFileName(file.name);
  const documentType = String(formData.get('document_type') ?? section ?? 'general').trim();
  const description = String(formData.get('description') ?? '').trim();
  const isReleaseVoucher = String(formData.get('is_release_voucher') ?? 'false').toLowerCase() === 'true';

  const rawLinkedAgreement = String(formData.get('linked_agreement_id') ?? '').trim();
  const linkedAgreementId = rawLinkedAgreement.length > 0 ? rawLinkedAgreement : null;
  if (linkedAgreementId !== null && !isUuid(linkedAgreementId)) {
    return jsonResponse({ error: 'linked_agreement_id must be a valid UUID.' }, 400, cors.headers);
  }

  const rawLinkedVoucher = String(formData.get('linked_voucher_id') ?? '').trim();
  const linkedVoucherId = rawLinkedVoucher.length > 0 ? rawLinkedVoucher : null;
  if (linkedVoucherId !== null && !isUuid(linkedVoucherId)) {
    return jsonResponse({ error: 'linked_voucher_id must be a valid UUID.' }, 400, cors.headers);
  }

  const rawPages = parseInt(String(formData.get('estimated_page_count') ?? '1'), 10);
  const estimatedPageCount = Number.isInteger(rawPages) && rawPages >= 1 ? rawPages : 1;

  let metadata: Record<string, unknown> = {};
  const rawMetadata = String(formData.get('metadata') ?? '').trim();
  if (rawMetadata.length > 0) {
    try {
      const parsed = JSON.parse(rawMetadata);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        metadata = parsed as Record<string, unknown>;
      } else {
        return jsonResponse({ error: 'metadata must be a valid JSON object.' }, 400, cors.headers);
      }
    } catch {
      return jsonResponse({ error: 'metadata must be a valid JSON object.' }, 400, cors.headers);
    }
  }

  // 4. Verify project existence, archived/closed gates, and role-scoped write access
  const { data: project, error: projErr } = await adminClient
    .from('projects')
    .select('id, project_number, year, archived_at, pms_status, active_folder_number, temporary_folder_number, subject_clerk_id, assigned_to_officer_id, assigned_ato_officer_id')
    .eq('id', projectId)
    .maybeSingle();

  if (projErr) {
    return jsonResponse({ error: 'Failed to load project record; upload aborted.' }, 500, cors.headers);
  }
  if (!project) {
    return jsonResponse({ error: 'Project not found.' }, 404, cors.headers);
  }
  if (project.archived_at !== null) {
    return jsonResponse({ error: 'Conflict: Cannot upload documents to an archived project.' }, 409, cors.headers);
  }
  if (project.pms_status === 'closed') {
    return jsonResponse({ error: 'Conflict: Cannot upload documents to a closed project.' }, 409, cors.headers);
  }

  const isAssignedClerk =
    callerRole === 'subject_officer' &&
    project.subject_clerk_id !== null &&
    String(project.subject_clerk_id) === callerIdStr;
  const isAssignedToForProgress =
    section === 'progress' &&
    (callerRole === 'technical_officer' || callerRole === 'assistant_technical_officer') &&
    ((project.assigned_to_officer_id !== null && String(project.assigned_to_officer_id) === callerIdStr) ||
      (project.assigned_ato_officer_id !== null && String(project.assigned_ato_officer_id) === callerIdStr));

  if (!isActiveAdmin && !(caller.can_upload === true && (isAssignedClerk || isAssignedToForProgress))) {
    return jsonResponse(
      { error: 'Forbidden: Only active administrators or authorized officers assigned to this project can upload.' },
      403,
      cors.headers,
    );
  }
  if (!isActiveAdmin && !isAssignedClerk && isAssignedToForProgress && (isReleaseVoucher || linkedAgreementId !== null || linkedVoucherId !== null)) {
    return jsonResponse(
      { error: 'Forbidden: Technical Officers may only upload progress documents without release voucher or financial links.' },
      403,
      cors.headers,
    );
  }

  // 5. Strict PDF validation (size, MIME, extension, %PDF- magic bytes) & strict path format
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

  const filePath = buildSafeStoragePath(projectId);
  if (!filePath) {
    return jsonResponse(
      { error: 'Server configuration error: STORAGE_PATH_TEMPLATE must match projects/{project_id}/{uuid}.pdf exactly.' },
      500,
      cors.headers,
    );
  }

  const sha256Checksum = await computeSha256Hex(bytes);

  // 6. Upload PDF to private project_documents bucket (BEFORE consuming any sequence number)
  const { error: uploadErr } = await adminClient.storage
    .from(BUCKET_NAME)
    .upload(filePath, bytes, {
      contentType: 'application/pdf',
      upsert: false,
    });

  if (uploadErr) {
    return jsonResponse({ error: 'Storage upload failed; no document number was consumed.' }, 500, cors.headers);
  }

  // 7. Single atomic DB transaction: permission/gate check + optional DOC-001 sequence
  //    + documents insert + append-only document_events + mandatory audit_logs.
  //    Zero burned DOC-001 numbers and zero missing audit records on failure!
  const { data: finalDoc, error: rpcErr } = await adminClient.rpc('amc_pms_finalize_document_upload_with_audit', {
    p_actor_officer_id: callerIdStr,
    p_project_id: projectId,
    p_document_name: documentName,
    p_file_path: filePath,
    p_document_type: documentType,
    p_description: description,
    p_file_name: safeFileName,
    p_file_size: bytes.byteLength,
    p_section: section,
    p_doc_status: rawDocStatus,
    p_linked_agreement_id: linkedAgreementId,
    p_linked_voucher_id: linkedVoucherId,
    p_sha256_checksum: sha256Checksum,
    p_estimated_page_count: estimatedPageCount,
    p_is_release_voucher: isReleaseVoucher,
    p_metadata: metadata,
  });

  if (rpcErr || !finalDoc) {
    const { error: rmErr } = await adminClient.storage.from(BUCKET_NAME).remove([filePath]);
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
        error: 'Atomic document save + sequence + audit failed; PDF rollback attempted and no document number was consumed.',
        audit_logged: false,
        storage_rolled_back: !rmErr,
      },
      status,
      cors.headers,
    );
  }

  const docIdStr = String(finalDoc.id);
  return jsonResponse(
    {
      document: { ...finalDoc, id: docIdStr, project_id: projectId, officer_id: callerIdStr },
      audit_logged: true,
    },
    201,
    cors.headers,
  );
});
