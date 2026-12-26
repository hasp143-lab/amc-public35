// =============================================================================
// supabase/tests/staging_e2e_uat.ts
// Live Staging E2E verification harness for hltxgalcobupxrblzsig (AMC Unified
// System - Staging). Run ONLY after migrations 000-006 and Edge Functions v4 are
// deployed to Staging and all 5 UAT accounts + assigned Test Project 1 exist.
//
// Strict Prerequisite Enforcement (ZERO false passes / ZERO silent skips):
//   Exits with code 2 if any required env var, role assignment, or Test Project
//   prerequisite is missing or misconfigured. Verifies BOTH HTTP responses
//   and resulting database rows (`documents`, `document_events`, `audit_logs`,
//   `notifications`).
//
// Refuses to run if URL points to Production (wfwwjfmykuiwhezczrty).
// Never stores or prints secrets. Pass via environment variables:
//   STAGING_SUPABASE_URL=https://hltxgalcobupxrblzsig.supabase.co
//   STAGING_SUPABASE_ANON_KEY=<staging-anon-key>
//   STAGING_ADMIN_EMAIL=<staging-admin-email>
//   STAGING_ADMIN_PASSWORD=<staging-admin-password>
//   STAGING_CLERK_A_EMAIL=<clerk-a-email>
//   STAGING_CLERK_A_PASSWORD=<clerk-a-password>
//   STAGING_CLERK_B_EMAIL=<clerk-b-email>
//   STAGING_CLERK_B_PASSWORD=<clerk-b-password>
//   STAGING_TO_EMAIL=<to-email>
//   STAGING_TO_PASSWORD=<to-password>
//   STAGING_ACCOUNTANT_EMAIL=<accountant-email>
//   STAGING_ACCOUNTANT_PASSWORD=<accountant-password>
//   STAGING_INACTIVE_EMAIL=<inactive-officer-email>
//   STAGING_INACTIVE_PASSWORD=<inactive-officer-password>
//   STAGING_PROJECT_ID=<existing-active-test-project-id-assigned-to-clerkA-and-TO>
//
// Usage: npx tsx supabase/tests/staging_e2e_uat.ts
// =============================================================================

import assert from 'node:assert/strict';

const PRODUCTION_REF = 'wfwwjfmykuiwhezczrty';
const EXPECTED_STAGING_REF = 'hltxgalcobupxrblzsig';

const APPROVED_ORIGINS = [
  'https://ais-dev-w3abhujkak2r6za7ekj3nk-618773407342.asia-east1.run.app',
  'https://ais-pre-w3abhujkak2r6za7ekj3nk-618773407342.asia-east1.run.app',
];

function failPrerequisite(message: string): never {
  console.error(`PREREQUISITE ERROR (exit 2 — no false pass): ${message}`);
  console.error(`Target project ref MUST be ${EXPECTED_STAGING_REF} (Production ${PRODUCTION_REF} is strictly forbidden).`);
  process.exit(2);
}

function requireEnv(name: string): string {
  const val = (process.env[name] ?? '').trim();
  if (!val) {
    failPrerequisite(`Missing required environment variable ${name}.`);
  }
  return val;
}

async function signInPassword(
  url: string,
  anonKey: string,
  email: string,
  password: string,
  label: string,
): Promise<{ token: string; userId: string }> {
  const res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email, password }),
  });
  const body = (await res.json()) as {
    access_token?: string;
    user?: { id?: string };
    error_description?: string;
  };
  assert.equal(res.status, 200, `${label} Auth sign-in failed (${res.status}): ${body.error_description ?? 'unknown'}`);
  assert.ok(body.access_token && body.user?.id, `${label} missing access_token or user.id`);
  return { token: body.access_token, userId: body.user.id };
}

function makeMinimalPdfBlob(): Blob {
  const minimalPdf = '%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n';
  return new Blob([minimalPdf], { type: 'application/pdf' });
}

async function restGet<T>(url: string, anonKey: string, token: string, path: string): Promise<T[]> {
  const res = await fetch(`${url}/rest/v1/${path}`, {
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${token}`,
    },
  });
  assert.equal(res.status, 200, `REST GET ${path} failed with ${res.status}`);
  return (await res.json()) as T[];
}

async function main(): Promise<void> {
  const url = requireEnv('STAGING_SUPABASE_URL').replace(/\/$/, '');
  if (url.includes(PRODUCTION_REF) || !url.includes(EXPECTED_STAGING_REF)) {
    throw new Error(`SAFETY ABORT: STAGING_SUPABASE_URL must target ${EXPECTED_STAGING_REF}, never ${PRODUCTION_REF}.`);
  }

  const anonKey = requireEnv('STAGING_SUPABASE_ANON_KEY');
  const adminEmail = requireEnv('STAGING_ADMIN_EMAIL');
  const adminPassword = requireEnv('STAGING_ADMIN_PASSWORD');
  const clerkAEmail = requireEnv('STAGING_CLERK_A_EMAIL');
  const clerkAPassword = requireEnv('STAGING_CLERK_A_PASSWORD');
  const clerkBEmail = requireEnv('STAGING_CLERK_B_EMAIL');
  const clerkBPassword = requireEnv('STAGING_CLERK_B_PASSWORD');
  const toEmail = requireEnv('STAGING_TO_EMAIL');
  const toPassword = requireEnv('STAGING_TO_PASSWORD');
  const accountantEmail = requireEnv('STAGING_ACCOUNTANT_EMAIL');
  const accountantPassword = requireEnv('STAGING_ACCOUNTANT_PASSWORD');
  const inactiveEmail = requireEnv('STAGING_INACTIVE_EMAIL');
  const inactivePassword = requireEnv('STAGING_INACTIVE_PASSWORD');
  const testProjectId = requireEnv('STAGING_PROJECT_ID');

  if (!/^[1-9]\d{0,18}$/.test(testProjectId)) {
    failPrerequisite(`STAGING_PROJECT_ID must be a positive BIGINT integer string (got "${testProjectId}").`);
  }

  // 0. Authenticate all required UAT roles and verify live DB prerequisites (project + assignments)
  const adminAuth = await signInPassword(url, anonKey, adminEmail, adminPassword, 'Admin');
  const clerkAAuth = await signInPassword(url, anonKey, clerkAEmail, clerkAPassword, 'ClerkA');
  const clerkBAuth = await signInPassword(url, anonKey, clerkBEmail, clerkBPassword, 'ClerkB');
  const toAuth = await signInPassword(url, anonKey, toEmail, toPassword, 'TO');
  const accountantAuth = await signInPassword(url, anonKey, accountantEmail, accountantPassword, 'Accountant');

  interface OfficerRow {
    id: string;
    username: string;
    role: string;
    role_code: string | null;
    is_active: boolean;
    can_upload: boolean;
    auth_user_id: string;
  }
  const officers = await restGet<OfficerRow>(
    url,
    anonKey,
    adminAuth.token,
    'officers?select=id,username,role,role_code,is_active,can_upload,auth_user_id',
  );
  const byAuthUid = new Map(officers.map((o) => [o.auth_user_id, o]));
  const clerkAOfficer = byAuthUid.get(clerkAAuth.userId);
  const clerkBOfficer = byAuthUid.get(clerkBAuth.userId);
  const toOfficer = byAuthUid.get(toAuth.userId);
  const accountantOfficer = byAuthUid.get(accountantAuth.userId);

  if (!clerkAOfficer?.is_active || clerkAOfficer.role_code !== 'subject_officer' || !clerkAOfficer.can_upload) {
    failPrerequisite('Clerk A must be an active subject_officer with can_upload=true.');
  }
  if (!clerkBOfficer?.is_active || clerkBOfficer.role_code !== 'subject_officer') {
    failPrerequisite('Clerk B must be an active subject_officer.');
  }
  if (!toOfficer?.is_active || !['technical_officer', 'assistant_technical_officer'].includes(toOfficer.role_code ?? '')) {
    failPrerequisite('TO must be an active technical_officer or assistant_technical_officer.');
  }
  if (!accountantOfficer?.is_active || accountantOfficer.role_code !== 'accountant') {
    failPrerequisite('Accountant account must be an active accountant.');
  }

  interface ProjectRow {
    id: string;
    archived_at: string | null;
    pms_status: string;
    subject_clerk_id: string | null;
    assigned_to_officer_id: string | null;
    assigned_ato_officer_id: string | null;
  }
  const projects = await restGet<ProjectRow>(
    url,
    anonKey,
    adminAuth.token,
    `projects?id=eq.${encodeURIComponent(testProjectId)}&select=id,archived_at,pms_status,subject_clerk_id,assigned_to_officer_id,assigned_ato_officer_id`,
  );
  if (projects.length !== 1) {
    failPrerequisite(`STAGING_PROJECT_ID=${testProjectId} does not exist in Staging public.projects.`);
  }
  const proj = projects[0];
  if (proj.archived_at !== null || proj.pms_status === 'closed') {
    failPrerequisite(`STAGING_PROJECT_ID=${testProjectId} must be active and non-archived/non-closed.`);
  }
  if (String(proj.subject_clerk_id) !== String(clerkAOfficer.id)) {
    failPrerequisite(`STAGING_PROJECT_ID=${testProjectId} must have subject_clerk_id=${clerkAOfficer.id} (Clerk A).`);
  }
  if (String(proj.subject_clerk_id) === String(clerkBOfficer.id)) {
    failPrerequisite(`STAGING_PROJECT_ID=${testProjectId} must NOT be assigned to Clerk B.`);
  }
  if (
    String(proj.assigned_to_officer_id) !== String(toOfficer.id) &&
    String(proj.assigned_ato_officer_id) !== String(toOfficer.id)
  ) {
    failPrerequisite(`STAGING_PROJECT_ID=${testProjectId} must assign TO (${toOfficer.id}) as assigned_to/ato_officer_id.`);
  }

  // 1. CORS allowlist & rejection checks across all 4 Staging Edge Functions
  const fns = [
    'create-officer',
    'upload-project-document',
    'delete-project-document',
    'replace-project-document',
  ];

  for (const fn of fns) {
    for (const origin of APPROVED_ORIGINS) {
      const preflight = await fetch(`${url}/functions/v1/${fn}`, {
        method: 'OPTIONS',
        headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' },
      });
      assert.equal(preflight.status, 200, `${fn} rejected approved origin ${origin}`);
      assert.equal(preflight.headers.get('access-control-allow-origin'), origin, `${fn} missing ACAO for ${origin}`);
    }

    const forbidden = await fetch(`${url}/functions/v1/${fn}`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://unauthorized-origin.invalid', 'Access-Control-Request-Method': 'POST' },
    });
    assert.equal(forbidden.status, 403, `${fn} must reject unlisted origin with HTTP 403`);
  }

  // 2. Verify unauthenticated REST query on projects is blocked
  const anonProjRes = await fetch(`${url}/rest/v1/projects?select=id&limit=1`, {
    headers: { apikey: anonKey },
  });
  assert.ok(anonProjRes.status === 401 || anonProjRes.status === 403, `Expected 401/403 for anon, got ${anonProjRes.status}`);

  // 3. Direct INSERT into audit_logs / document_events / routing_records blocked even for Admin
  for (const blockedTable of ['audit_logs', 'document_events', 'routing_records']) {
    const res = await fetch(`${url}/rest/v1/${blockedTable}`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${adminAuth.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ entity_table: 'test', entity_id: '1', action: 'SPOOF' }),
    });
    assert.ok(
      res.status === 401 || res.status === 403,
      `Direct ${blockedTable} INSERT must be denied even for Admin (got ${res.status})`,
    );
  }

  // 4. Notifications table privilege & RLS isolation (non-admin cannot INSERT; recipient can ONLY update is_read)
  const clerkANotifInsert = await fetch(`${url}/rest/v1/notifications`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${clerkAAuth.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      category: 'message',
      urgency: 'info',
      title_si: 'Spoof',
      title_en: 'Spoof',
      body_si: 'Spoof',
      body_en: 'Spoof',
      recipient_officer_id: clerkBOfficer.id,
    }),
  });
  assert.equal(clerkANotifInsert.status, 403, 'Non-admin direct notifications INSERT must fail with 403');

  const adminNotifRes = await fetch(`${url}/rest/v1/notifications`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${adminAuth.token}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify({
      category: 'message',
      urgency: 'info',
      title_si: 'UAT Check',
      title_en: 'UAT Notification Check',
      body_si: 'UAT Body',
      body_en: 'UAT Body',
      recipient_officer_id: clerkAOfficer.id,
      project_id: testProjectId,
    }),
  });
  assert.equal(adminNotifRes.status, 201, `Admin notification INSERT failed (${adminNotifRes.status})`);
  const createdNotifs = (await adminNotifRes.json()) as Array<{ id: string; is_read: boolean }>;
  assert.equal(createdNotifs.length, 1);
  const notifId = createdNotifs[0].id;

  const tamperTitleRes = await fetch(`${url}/rest/v1/notifications?id=eq.${encodeURIComponent(notifId)}`, {
    method: 'PATCH',
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${clerkAAuth.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ title_en: 'Tampered' }),
  });
  assert.equal(tamperTitleRes.status, 403, 'Recipient UPDATE on notifications.title_en must return 403 (table-level UPDATE disabled)');

  const markReadRes = await fetch(`${url}/rest/v1/notifications?id=eq.${encodeURIComponent(notifId)}`, {
    method: 'PATCH',
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${clerkAAuth.token}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify({ is_read: true }),
  });
  assert.equal(markReadRes.status, 200, 'Recipient UPDATE on notifications.is_read must return 200');
  const updatedNotifs = (await markReadRes.json()) as Array<{ is_read: boolean }>;
  assert.equal(updatedNotifs[0]?.is_read, true, 'notifications.is_read DB update did not persist');

  const crossReadNotif = await restGet<{ id: string }>(
    url,
    anonKey,
    clerkBAuth.token,
    `notifications?id=eq.${encodeURIComponent(notifId)}&select=id`,
  );
  assert.equal(crossReadNotif.length, 0, 'Clerk B must not see Clerk A notification');

  // 5. Direct admin project closure without release gate via REST PATCH must fail
  const directCloseRes = await fetch(`${url}/rest/v1/projects?id=eq.${encodeURIComponent(testProjectId)}`, {
    method: 'PATCH',
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${adminAuth.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ pms_status: 'closed' }),
  });
  assert.ok(
    directCloseRes.status === 401 || directCloseRes.status === 403 || directCloseRes.status === 400,
    `Direct REST project closure must be rejected (got ${directCloseRes.status})`,
  );

  // 6. Edge Function `create-officer` role, validation & duplicate guards
  const nonAdminCreate = await fetch(`${url}/functions/v1/create-officer`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${clerkAAuth.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'unauth_test', full_name: 'Unauth Test', password: 'Password123!' }),
  });
  assert.equal(nonAdminCreate.status, 403, 'Non-admin create-officer call must return HTTP 403');

  const dashCreate = await fetch(`${url}/functions/v1/create-officer`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminAuth.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: '-', full_name: 'Invalid Dash', password: 'Password123!' }),
  });
  assert.equal(dashCreate.status, 400, 'create-officer must reject "-" placeholder username with 400');

  if (clerkAOfficer.username && clerkAOfficer.username !== '-') {
    const dupCreate = await fetch(`${url}/functions/v1/create-officer`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminAuth.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: clerkAOfficer.username.toUpperCase(),
        full_name: 'Dup Case Test',
        password: 'Password123!',
      }),
    });
    assert.equal(dupCreate.status, 409, 'Case-insensitive duplicate username must return 409');
  }

  // 7. Reject spoofed PDF, unassigned Clerk B upload, TO bad-section/release-voucher upload, and direct Storage upload
  const spoofForm = new FormData();
  spoofForm.append('project_id', testProjectId);
  spoofForm.append('file', new Blob(['NOT_A_PDF'], { type: 'application/pdf' }), 'spoof.pdf');
  const spoofRes = await fetch(`${url}/functions/v1/upload-project-document`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminAuth.token}` },
    body: spoofForm,
  });
  assert.equal(spoofRes.status, 400, `Expected 400 for spoofed PDF on verified project, got ${spoofRes.status}`);

  const unauthUpload = new FormData();
  unauthUpload.append('project_id', testProjectId);
  unauthUpload.append('section', 'letters');
  unauthUpload.append('doc_status', 'draft');
  unauthUpload.append('file', makeMinimalPdfBlob(), 'clerk_b_unauth.pdf');
  const clerkBUploadRes = await fetch(`${url}/functions/v1/upload-project-document`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${clerkBAuth.token}` },
    body: unauthUpload,
  });
  assert.equal(clerkBUploadRes.status, 403, 'Unassigned Subject Clerk B upload must return HTTP 403');

  const toBadSection = new FormData();
  toBadSection.append('project_id', testProjectId);
  toBadSection.append('section', 'vouchers');
  toBadSection.append('doc_status', 'draft');
  toBadSection.append('file', makeMinimalPdfBlob(), 'to_bad_section.pdf');
  const toBadRes = await fetch(`${url}/functions/v1/upload-project-document`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${toAuth.token}` },
    body: toBadSection,
  });
  assert.equal(toBadRes.status, 403, 'Technical Officer upload to non-progress section must return HTTP 403');

  const toReleaseFlag = new FormData();
  toReleaseFlag.append('project_id', testProjectId);
  toReleaseFlag.append('section', 'progress');
  toReleaseFlag.append('is_release_voucher', 'true');
  toReleaseFlag.append('doc_status', 'draft');
  toReleaseFlag.append('file', makeMinimalPdfBlob(), 'to_release.pdf');
  const toRelRes = await fetch(`${url}/functions/v1/upload-project-document`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${toAuth.token}` },
    body: toReleaseFlag,
  });
  assert.equal(toRelRes.status, 403, 'TO upload with is_release_voucher=true must return HTTP 403');

  const directStorageRes = await fetch(`${url}/storage/v1/object/project_documents/projects/${testProjectId}/direct_bypass.pdf`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${adminAuth.token}`,
      'Content-Type': 'application/pdf',
    },
    body: makeMinimalPdfBlob(),
  });
  assert.ok(
    directStorageRes.status === 400 || directStorageRes.status === 403,
    `Direct client upload to project_documents must be blocked (got ${directStorageRes.status})`,
  );

  // 8. End-to-End Document Lifecycle: Clerk A upload draft -> Replace -> Delete draft + DB/Audit verification
  const uploadForm = new FormData();
  uploadForm.append('project_id', testProjectId);
  uploadForm.append('section', 'letters');
  uploadForm.append('doc_status', 'draft');
  uploadForm.append('document_name', 'UAT Draft Verification PDF');
  uploadForm.append('file', makeMinimalPdfBlob(), 'uat_draft.pdf');
  const uploadRes = await fetch(`${url}/functions/v1/upload-project-document`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${clerkAAuth.token}` },
    body: uploadForm,
  });
  assert.equal(uploadRes.status, 201, `Clerk A draft PDF upload failed (${uploadRes.status})`);
  const uploadJson = (await uploadRes.json()) as {
    document?: { id: string; file_path: string; project_id: string };
    audit_logged?: boolean;
  };
  assert.equal(uploadJson.audit_logged, true);
  assert.ok(uploadJson.document?.id && uploadJson.document?.file_path);
  const createdDocId = uploadJson.document.id;
  const firstFilePath = uploadJson.document.file_path;
  assert.match(firstFilePath, new RegExp(`^projects/${testProjectId}/[0-9a-f-]+\\.pdf$`, 'i'));

  const dbDocs1 = await restGet<{ id: string; file_path: string; doc_status: string }>(
    url,
    anonKey,
    clerkAAuth.token,
    `documents?id=eq.${encodeURIComponent(createdDocId)}&select=id,file_path,doc_status`,
  );
  assert.equal(dbDocs1.length, 1);
  assert.equal(dbDocs1[0].file_path, firstFilePath);
  assert.equal(dbDocs1[0].doc_status, 'draft');

  // Replace draft PDF
  const replaceForm = new FormData();
  replaceForm.append('document_id', createdDocId);
  replaceForm.append('description', 'Replaced in UAT');
  replaceForm.append('file', makeMinimalPdfBlob(), 'uat_draft_v2.pdf');
  const replaceRes = await fetch(`${url}/functions/v1/replace-project-document`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${clerkAAuth.token}` },
    body: replaceForm,
  });
  assert.equal(replaceRes.status, 200, `Clerk A draft PDF replace failed (${replaceRes.status})`);
  const replaceJson = (await replaceRes.json()) as {
    document?: { id: string; file_path: string };
    audit_logged?: boolean;
  };
  assert.equal(replaceJson.audit_logged, true);
  assert.ok(replaceJson.document?.file_path && replaceJson.document.file_path !== firstFilePath);

  // Unassigned Clerk B cannot delete
  const clerkBDelRes = await fetch(`${url}/functions/v1/delete-project-document`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${clerkBAuth.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ document_id: createdDocId, mode: 'delete' }),
  });
  assert.equal(clerkBDelRes.status, 403, 'Clerk B delete attempt must return HTTP 403');

  // Invalid mode rejected
  const badModeRes = await fetch(`${url}/functions/v1/delete-project-document`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${clerkAAuth.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ document_id: createdDocId, mode: 'purge' }),
  });
  assert.equal(badModeRes.status, 400, 'Invalid delete mode must return HTTP 400');

  // Clerk A hard-deletes draft
  const delRes = await fetch(`${url}/functions/v1/delete-project-document`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${clerkAAuth.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ document_id: createdDocId, mode: 'delete' }),
  });
  assert.equal(delRes.status, 200, `Clerk A draft delete failed (${delRes.status})`);
  const delJson = (await delRes.json()) as { status?: string; audit_logged?: boolean };
  assert.equal(delJson.status, 'deleted');
  assert.equal(delJson.audit_logged, true);

  // Confirm DB row deleted + document_events + audit_logs persisted atomically
  const dbDocsAfter = await restGet<{ id: string }>(
    url,
    anonKey,
    adminAuth.token,
    `documents?id=eq.${encodeURIComponent(createdDocId)}&select=id`,
  );
  assert.equal(dbDocsAfter.length, 0, 'Deleted draft document must no longer exist in public.documents');

  const docEvents = await restGet<{ event_type: string }>(
    url,
    anonKey,
    adminAuth.token,
    `document_events?document_id=eq.${encodeURIComponent(createdDocId)}&select=event_type&order=created_at.asc`,
  );
  const eventTypes = docEvents.map((e) => e.event_type);
  assert.ok(eventTypes.includes('UPLOADED_DRAFT'), 'Missing UPLOADED_DRAFT in document_events');
  assert.ok(eventTypes.includes('REPLACED_PDF'), 'Missing REPLACED_PDF in document_events');
  assert.ok(eventTypes.includes('DELETED_DRAFT'), 'Missing DELETED_DRAFT in document_events');

  const docAudits = await restGet<{ action: string }>(
    url,
    anonKey,
    adminAuth.token,
    `audit_logs?entity_table=eq.documents&entity_id=eq.${encodeURIComponent(createdDocId)}&select=action`,
  );
  const actions = docAudits.map((a) => a.action);
  assert.ok(actions.includes('UPLOAD_DOCUMENT'), 'Missing UPLOAD_DOCUMENT in audit_logs');
  assert.ok(actions.includes('REPLACE_DOCUMENT'), 'Missing REPLACE_DOCUMENT in audit_logs');
  assert.ok(actions.includes('DELETE_DRAFT_DOCUMENT'), 'Missing DELETE_DRAFT_DOCUMENT in audit_logs');

  // 9. Accountant role checks (can read budget view; blocked from upload & create-officer)
  await restGet<Record<string, unknown>>(url, anonKey, accountantAuth.token, 'v_budget_head_balances?limit=1');
  const accUploadForm = new FormData();
  accUploadForm.append('project_id', testProjectId);
  accUploadForm.append('section', 'vouchers');
  accUploadForm.append('doc_status', 'draft');
  accUploadForm.append('file', makeMinimalPdfBlob(), 'acc_unauth.pdf');
  const accUploadRes = await fetch(`${url}/functions/v1/upload-project-document`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accountantAuth.token}` },
    body: accUploadForm,
  });
  assert.equal(accUploadRes.status, 403, 'Accountant upload-project-document must return HTTP 403');

  // 10. Inactive officer isolation (0 rows on REST + 403 on Edge Functions)
  const inactiveSignIn = await signInPassword(url, anonKey, inactiveEmail, inactivePassword, 'InactiveOfficer');
  const inactiveProjects = await restGet<{ id: string }>(
    url,
    anonKey,
    inactiveSignIn.token,
    `projects?id=eq.${encodeURIComponent(testProjectId)}&select=id`,
  );
  assert.equal(inactiveProjects.length, 0, 'Inactive officer must receive 0 rows from public.projects');

  const inactiveUpload = new FormData();
  inactiveUpload.append('project_id', testProjectId);
  inactiveUpload.append('file', makeMinimalPdfBlob(), 'inactive.pdf');
  const inactiveUploadRes = await fetch(`${url}/functions/v1/upload-project-document`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${inactiveSignIn.token}` },
    body: inactiveUpload,
  });
  assert.equal(inactiveUploadRes.status, 403, 'Inactive officer Edge Function call must return HTTP 403');

  console.log(
    'PASS: All live Staging E2E checks (CORS, anon denial, notifications is_read-only, create-officer guards, upload->replace->delete + document_events + audit_logs, TO/Accountant/ClerkB/Inactive isolation) verified.',
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
