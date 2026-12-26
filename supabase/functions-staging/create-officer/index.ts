// =============================================================================
// STAGING-ONLY DRAFT v4: supabase/functions-staging/create-officer/index.ts
// Target Staging Project Ref : hltxgalcobupxrblzsig (AMC Unified System - Staging)
// DO NOT deploy to Production (wfwwjfmykuiwhezczrty).
//
// Environment variables required at Staging deploy time (keep values blank in repo):
//   - SUPABASE_URL
//   - SUPABASE_ANON_KEY
//   - SERVICE_ROLE_KEY (or Supabase runtime default SUPABASE_SERVICE_ROLE_KEY)
//   - ALLOWED_ORIGINS (REQUIRED for browser calls; comma-separated exact origins)
//   - OFFICER_AUTH_EMAIL_DOMAIN (OPTIONAL; defaults to verified legacy domain
//     'login.example.com' so `{ username, full_name, password }` works unchanged
//     and creates `username@login.example.com`. NOTE: synthetic email addresses
//     do NOT support normal email password recovery — admins must reset passwords.)
//
// v4 upgrades (requires migrations 20261218_000 through 20261218_005 on Staging):
//   1. Atomic DB transaction: calls `public.amc_pms_create_officer_with_audit`
//      (service_role ONLY) so `public.officers` INSERT + mandatory `audit_logs`
//      INSERT commit or roll back together in ONE PostgreSQL transaction.
//      If the RPC fails, attempts Auth user rollback and returns HTTP 409/403/500.
//   2. Preserves verified Production legacy contract `{ username, full_name, password }`
//      creating `<username>@login.example.com` (overridable via
//      `OFFICER_AUTH_EMAIL_DOMAIN`), and also accepts explicit `email` when supplied.
//   3. Enforces case-insensitive `username` uniqueness (backed by partial unique
//      index `uq_officers_username_lower` in 20261218_001).
//   4. Enforces active admin caller (`is_active === true AND lower(role) === 'admin'`),
//      `chk_officers_admin_role_sync`, active `designation_id`, BIGINT string IDs,
//      and fail-closed CORS.
// =============================================================================

import { createClient } from 'npm:@supabase/supabase-js@2';

const VALID_ROLE_CODES = new Set([
  'admin',
  'subject_officer',
  'technical_officer',
  'assistant_technical_officer',
  'municipal_engineer',
  'accountant',
  'commissioner',
  'mayor',
  'planning_officer',
  'viewer',
]);

const USERNAME_RE = /^[a-zA-Z0-9._-]{3,40}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i;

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

  if (!origin) {
    return { headers: baseHeaders, originAllowed: true };
  }
  if (allowList.length > 0 && allowList.includes(origin)) {
    return {
      headers: { ...baseHeaders, 'Access-Control-Allow-Origin': origin },
      originAllowed: true,
    };
  }
  return { headers: baseHeaders, originAllowed: false };
}

function jsonResponse(body: Record<string, unknown>, status: number, corsHeaders: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function pickString(payload: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const val = payload[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return '';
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

  // 2. Verify caller is an ACTIVE Administrator (fixes deactivated-admin bypass)
  const { data: caller, error: callerErr } = await adminClient
    .from('officers')
    .select('id, role, role_code, is_active')
    .eq('auth_user_id', userData.user.id)
    .maybeSingle();

  if (callerErr || !caller || caller.is_active !== true) {
    return jsonResponse({ error: 'Forbidden: Active officer account required.' }, 403, cors.headers);
  }
  const callerRoleStr = String(caller.role ?? '').trim().toLowerCase();
  const callerRoleCodeStr = String(caller.role_code ?? '').trim().toLowerCase();
  if (callerRoleStr !== 'admin' && callerRoleCodeStr !== 'admin') {
    return jsonResponse({ error: 'Forbidden: Only active administrators can create officers.' }, 403, cors.headers);
  }

  // 3. Parse request (accepts legacy username/full_name/password AND optional email/camelCase fields)
  let payload: Record<string, unknown>;
  try {
    payload = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400, cors.headers);
  }

  const providedEmail = pickString(payload, 'email').toLowerCase();
  const providedUsername = pickString(payload, 'username');
  const password = typeof payload.password === 'string' ? payload.password : '';
  const fullName = pickString(payload, 'full_name', 'displayName');
  const rawRole = (pickString(payload, 'role') || 'officer').toLowerCase();
  const rawRoleCodeStr = pickString(payload, 'role_code', 'roleCode').toLowerCase();
  const rawRoleCode = rawRoleCodeStr.length > 0 ? rawRoleCodeStr : null;
  const designationIdStr = pickString(payload, 'designation_id', 'designationId');
  const designationId = designationIdStr.length > 0 ? designationIdStr : null;
  const canUpload = Boolean(payload.can_upload ?? payload.canUpload ?? false);
  const rawLang = pickString(payload, 'preferred_language', 'preferredLanguage').toLowerCase();
  const preferredLanguage = rawLang === 'en' ? 'en' : 'si';

  let authEmail = '';
  let emailSource: 'provided' | 'derived_from_username' = 'provided';
  let username = providedUsername.toLowerCase();

  if (providedEmail.length > 0) {
    if (!EMAIL_RE.test(providedEmail)) {
      return jsonResponse({ error: 'Provided email address is invalid.' }, 400, cors.headers);
    }
    authEmail = providedEmail;
    emailSource = 'provided';
    if (!username) {
      username = providedEmail.split('@')[0].trim().toLowerCase();
    }
  } else {
    // Legacy DMS frontend contract: username + full_name + password (no email field)
    if (!providedUsername || !USERNAME_RE.test(providedUsername)) {
      return jsonResponse(
        { error: 'Either a valid email address or a username (3-40 chars: letters, digits, ., _, -) is required.' },
        400,
        cors.headers,
      );
    }
    const authEmailDomain = (Deno.env.get('OFFICER_AUTH_EMAIL_DOMAIN') ?? 'login.example.com').trim().toLowerCase();
    if (!authEmailDomain || !DOMAIN_RE.test(authEmailDomain)) {
      return jsonResponse(
        {
          error: 'Server configuration error: OFFICER_AUTH_EMAIL_DOMAIN is invalid.',
        },
        500,
        cors.headers,
      );
    }
    username = providedUsername.toLowerCase();
    authEmail = `${username}@${authEmailDomain}`;
    emailSource = 'derived_from_username';
  }

  if (!username || username === '-' || !USERNAME_RE.test(username)) {
    return jsonResponse(
      { error: 'Resolved username must be 3-40 characters (letters, digits, ., _, -) and not "-".' },
      400,
      cors.headers,
    );
  }

  if (password.length < 8) {
    return jsonResponse({ error: 'Password must be at least 8 characters long.' }, 400, cors.headers);
  }
  if (!fullName) {
    return jsonResponse({ error: 'full_name (or displayName) is required.' }, 400, cors.headers);
  }
  if (rawRole !== 'admin' && rawRole !== 'officer') {
    return jsonResponse({ error: "role must be 'admin' or 'officer'." }, 400, cors.headers);
  }
  if (rawRoleCode !== null && !VALID_ROLE_CODES.has(rawRoleCode)) {
    return jsonResponse({ error: 'Unsupported role_code value.' }, 400, cors.headers);
  }
  if (rawRoleCode !== null && (rawRole === 'admin') !== (rawRoleCode === 'admin')) {
    return jsonResponse(
      { error: "role and role_code mismatch: 'admin' must match on both fields." },
      400,
      cors.headers,
    );
  }

  // Check username uniqueness explicitly (backed by partial unique index uq_officers_username_lower).
  // Escape ILIKE wildcards (\\, %, _) so underscores in usernames never act as single-char wildcards.
  const escapedUsername = username.replace(/[\\%_]/g, '\\$&');
  const { data: existingUsername, error: usernameCheckErr } = await adminClient
    .from('officers')
    .select('id')
    .ilike('username', escapedUsername)
    .limit(1);

  if (usernameCheckErr) {
    return jsonResponse({ error: 'Failed to verify username availability; operation aborted.' }, 500, cors.headers);
  }
  if (existingUsername && existingUsername.length > 0) {
    return jsonResponse({ error: 'Conflict: An officer with this username already exists.' }, 409, cors.headers);
  }

  if (designationId !== null) {
    if (!isUuid(designationId)) {
      return jsonResponse({ error: 'designation_id must be a valid UUID.' }, 400, cors.headers);
    }
    const { data: desig, error: desigErr } = await adminClient
      .from('designations')
      .select('id, is_active')
      .eq('id', designationId)
      .maybeSingle();
    if (desigErr) {
      return jsonResponse({ error: 'Failed to verify designation_id; operation aborted.' }, 500, cors.headers);
    }
    if (!desig || desig.is_active !== true) {
      return jsonResponse({ error: 'designation_id not found or inactive.' }, 400, cors.headers);
    }
  }

  // 4. Create Auth user
  const { data: createdAuth, error: createAuthErr } = await adminClient.auth.admin.createUser({
    email: authEmail,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName, username },
  });

  if (createAuthErr || !createdAuth?.user?.id) {
    const status = createAuthErr?.message?.toLowerCase().includes('already') ? 409 : 400;
    return jsonResponse({ error: createAuthErr?.message || 'Failed to create auth user.' }, status, cors.headers);
  }

  const newAuthUserId = createdAuth.user.id;

  // 5. Atomic officers insert + mandatory audit_logs insert inside ONE PostgreSQL transaction
  const { data: newOfficer, error: rpcErr } = await adminClient.rpc('amc_pms_create_officer_with_audit', {
    p_actor_officer_id: String(caller.id),
    p_username: username,
    p_full_name: fullName,
    p_role: rawRole,
    p_role_code: rawRoleCode,
    p_designation_id: designationId,
    p_auth_user_id: newAuthUserId,
    p_can_upload: rawRole === 'admin' ? true : canUpload,
    p_preferred_language: preferredLanguage,
    p_email_source: emailSource,
  });

  if (rpcErr || !newOfficer) {
    const { error: authRollbackErr } = await adminClient.auth.admin.deleteUser(newAuthUserId);
    const status =
      rpcErr?.code === '23505'
        ? 409
        : rpcErr?.code === '42501'
          ? 403
          : rpcErr?.code === '22023' || rpcErr?.code === '23503'
            ? 400
            : 500;
    return jsonResponse(
      {
        error: 'Atomic officer creation + audit log failed; auth user rollback attempted.',
        audit_logged: false,
        auth_rolled_back: !authRollbackErr,
      },
      status,
      cors.headers,
    );
  }

  const officerIdStr = String(newOfficer.id);
  return jsonResponse(
    {
      officer: { ...newOfficer, id: officerIdStr },
      email_source: emailSource,
      audit_logged: true,
    },
    201,
    cors.headers,
  );
});
