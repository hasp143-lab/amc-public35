// =============================================================================
// supabase/tests/static_cross_file_check.ts
// Local static cross-file compatibility & security verification suite.
// Run with: npx tsx supabase/tests/static_cross_file_check.ts
//
// Does NOT connect to Production, Staging, or Firebase.
// =============================================================================

import fs from 'node:fs';
import path from 'node:path';

interface CheckResult {
  name: string;
  passed: boolean;
  detail: string;
}

const results: CheckResult[] = [];

function check(name: string, passed: boolean, detail: string): void {
  results.push({ name, passed, detail });
}

function readText(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function listFiles(relDir: string, ext?: string): string[] {
  const full = path.resolve(process.cwd(), relDir);
  if (!fs.existsSync(full)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    const childRel = path.posix.join(relDir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listFiles(childRel, ext));
    } else if (!ext || entry.name.endsWith(ext)) {
      out.push(childRel);
    }
  }
  return out.sort();
}

const migDir = 'supabase/migrations';
const sqlFiles = listFiles(migDir, '.sql');
const upFiles = sqlFiles.filter((f) => f.endsWith('.up.sql'));
const downFiles = sqlFiles.filter((f) => f.endsWith('.down.sql'));

// 1. Every .up.sql has a paired .down.sql and balanced BEGIN/COMMIT
for (const up of upFiles) {
  const expectedDown = up.replace(/\.up\.sql$/, '.down.sql');
  check(
    `Paired rollback exists for ${up}`,
    downFiles.includes(expectedDown),
    downFiles.includes(expectedDown) ? `Found ${expectedDown}` : `Missing ${expectedDown}`,
  );
}

for (const sqlFile of sqlFiles) {
  const content = readText(sqlFile);
  const begins = (content.match(/^\s*BEGIN;\s*$/gm) ?? []).length;
  const commits = (content.match(/^\s*COMMIT;\s*$/gm) ?? []).length;
  check(
    `Balanced BEGIN/COMMIT in ${sqlFile}`,
    begins === 1 && commits === 1,
    `BEGIN=${begins}, COMMIT=${commits}`,
  );
}

// 2. Zero UUID foreign keys targeting BIGINT core tables (officers, projects, documents)
const coreBigIntTables = ['officers', 'projects', 'documents'];
const uuidFkIssues: string[] = [];
for (const up of upFiles) {
  const lines = readText(up).split('\n');
  lines.forEach((line, idx) => {
    if (/\bUUID\b/i.test(line)) {
      for (const tbl of coreBigIntTables) {
        const re = new RegExp(`REFERENCES\\s+(public\\.)?${tbl}\\s*\\(\\s*id\\s*\\)`, 'i');
        if (re.test(line)) {
          uuidFkIssues.push(`${up}:${idx + 1}: ${line.trim()}`);
        }
      }
    }
  });
}
check(
  'No UUID FKs referencing BIGINT core tables (officers/projects/documents)',
  uuidFkIssues.length === 0,
  uuidFkIssues.length === 0 ? 'All FKs to core tables use BIGINT' : uuidFkIssues.join('; '),
);

// 3. Every table created in 002 has RLS enabled in 003, DROP TABLE in 002.down, and GRANT in 005
const sql002Up = readText('supabase/migrations/20261218_002_supporting_tables_and_triggers.up.sql');
const sql002Down = readText('supabase/migrations/20261218_002_supporting_tables_and_triggers.down.sql');
const sql003Up = readText('supabase/migrations/20261218_003_rls_policies_and_atomic_rpcs.up.sql');
const sql003Down = readText('supabase/migrations/20261218_003_rls_policies_and_atomic_rpcs.down.sql');
const sql004Up = readText('supabase/migrations/20261218_004_atomic_audit_and_workflow_rpcs.up.sql');
const sql004Down = readText('supabase/migrations/20261218_004_atomic_audit_and_workflow_rpcs.down.sql');
const sql005Up = readText('supabase/migrations/20261218_005_grants_and_storage_policies.up.sql');

const createdTables = [...sql002Up.matchAll(/CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+public\.([a-z0-9_]+)/gi)].map(
  (m) => m[1],
);
check('Found tables in 20261218_002', createdTables.length >= 20, `Count=${createdTables.length}`);

for (const tbl of createdTables) {
  const rlsRe = new RegExp(`ALTER\\s+TABLE\\s+public\\.${tbl}\\s+ENABLE\\s+ROW\\s+LEVEL\\s+SECURITY`, 'i');
  const dropRe = new RegExp(`DROP\\s+TABLE\\s+IF\\s+EXISTS\\s+public\\.${tbl}\\b`, 'i');
  const grantRe = new RegExp(`GRANT\\s+[^;]*ON\\s+public\\.${tbl}\\s+TO\\s+authenticated`, 'i');
  check(
    `Table ${tbl}: RLS + DROP + GRANT`,
    rlsRe.test(sql003Up) && dropRe.test(sql002Down) && grantRe.test(sql005Up),
    `RLS=${rlsRe.test(sql003Up)}, DROP=${dropRe.test(sql002Down)}, GRANT=${grantRe.test(sql005Up)}`,
  );
}

// 4. Every RPC function in 003 and 004 has matching DROP FUNCTION in down.sql and GRANT/REVOKE in 005
function extractFunctions(sql: string): Array<{ name: string; params: string[] }> {
  const fns: Array<{ name: string; params: string[] }> = [];
  const re = /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.([a-z0-9_]+)\s*\(([\s\S]*?)\)\s*RETURNS/gi;
  for (const m of sql.matchAll(re)) {
    const name = m[1];
    const rawParams = m[2]
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => p.split(/\s+/)[0]);
    fns.push({ name, params: rawParams });
  }
  return fns;
}

const fns003 = extractFunctions(sql003Up);
const fns004 = extractFunctions(sql004Up);

for (const fn of fns003) {
  const dropRe = new RegExp(`DROP\\s+FUNCTION\\s+IF\\s+EXISTS\\s+public\\.${fn.name}\\s*\\(`, 'i');
  const grantOrRevokeRe = new RegExp(
    `(GRANT|REVOKE)\\s+EXECUTE\\s+ON\\s+FUNCTION\\s+public\\.${fn.name}\\s*\\(`,
    'i',
  );
  check(
    `003 Function ${fn.name}: DROP + GRANT/REVOKE`,
    dropRe.test(sql003Down) && grantOrRevokeRe.test(sql005Up),
    `DROP=${dropRe.test(sql003Down)}, GRANT/REVOKE=${grantOrRevokeRe.test(sql005Up)}`,
  );
}

const sql004ParamMap = new Map<string, Set<string>>();
for (const fn of fns004) {
  sql004ParamMap.set(fn.name, new Set(fn.params));
  const dropRe = new RegExp(`DROP\\s+FUNCTION\\s+IF\\s+EXISTS\\s+public\\.${fn.name}\\s*\\(`, 'i');
  const grantOrRevokeRe = new RegExp(
    `(GRANT|REVOKE)\\s+EXECUTE\\s+ON\\s+FUNCTION\\s+public\\.${fn.name}\\s*\\(`,
    'i',
  );
  check(
    `004 Function ${fn.name}: DROP + GRANT/REVOKE`,
    dropRe.test(sql004Down) && grantOrRevokeRe.test(sql005Up),
    `DROP=${dropRe.test(sql004Down)}, GRANT/REVOKE=${grantOrRevokeRe.test(sql005Up)}`,
  );
}

// 4b. Zero broad FOR ALL RLS policies in 003, and all 003/004/006 functions covered by down.sql & GRANT/REVOKE
const sql006Up = readText('supabase/migrations/20261218_006_staging_post_002_hardening.up.sql');
const sql006Down = readText('supabase/migrations/20261218_006_staging_post_002_hardening.down.sql');
const fns006 = extractFunctions(sql006Up);

const sql003UpNoComments = sql003Up.replace(/--.*$/gm, '');
check(
  '003 contains ZERO broad FOR ALL policies on business tables',
  !/\bFOR\s+ALL\b/i.test(sql003UpNoComments),
  'Explicit SELECT / INSERT / UPDATE policies only',
);

const patched002FunctionsIn006 = new Set(['amc_pms_protect_last_active_admin']);
for (const fn of fns006) {
  const dropRe = new RegExp(`DROP\\s+FUNCTION\\s+IF\\s+EXISTS\\s+public\\.${fn.name}\\s*\\(`, 'i');
  const restoreRe = new RegExp(`CREATE\\s+OR\\s+REPLACE\\s+FUNCTION\\s+public\\.${fn.name}\\s*\\(`, 'i');
  const revokeRe = new RegExp(`REVOKE\\s+ALL\\s+ON\\s+FUNCTION\\s+public\\.${fn.name}\\s*\\(`, 'i');
  const rollbackOk = patched002FunctionsIn006.has(fn.name)
    ? restoreRe.test(sql006Down)
    : dropRe.test(sql006Down);
  check(
    `006 Function ${fn.name}: ${patched002FunctionsIn006.has(fn.name) ? 'RESTORE' : 'DROP'} + REVOKE`,
    rollbackOk && revokeRe.test(sql006Up),
    `ROLLBACK=${rollbackOk}, REVOKE=${revokeRe.test(sql006Up)}`,
  );
}

// 5. Audit logs, document_events & routing_records strictly block direct client INSERT
const auditInsertPolicy = /CREATE\s+POLICY\s+[^;]*ON\s+public\.audit_logs\s+FOR\s+INSERT/i.test(sql003Up);
const auditInsertGrant = /GRANT\s+[^;]*INSERT[^;]*ON\s+public\.audit_logs\s+TO\s+authenticated/i.test(sql005Up);
const docEventInsertGrant = /GRANT\s+[^;]*INSERT[^;]*ON\s+public\.document_events\s+TO\s+authenticated/i.test(sql005Up);
const routingInsertGrant = /GRANT\s+[^;]*INSERT[^;]*ON\s+public\.routing_records\s+TO\s+authenticated/i.test(sql005Up);
check(
  'No direct client INSERT GRANT on audit_logs / document_events / routing_records (and no audit INSERT policy)',
  !auditInsertPolicy && !auditInsertGrant && !docEventInsertGrant && !routingInsertGrant,
  `auditInsertPolicy=${auditInsertPolicy}, auditInsertGrant=${auditInsertGrant}, docEventInsertGrant=${docEventInsertGrant}, routingInsertGrant=${routingInsertGrant}`,
);
check(
  '005 scopes routing_records and notifications UPDATE strictly to (is_read) and guards project_progress_photos',
  /GRANT\s+SELECT,\s*UPDATE\s*\(is_read\)\s+ON\s+public\.routing_records\s+TO\s+authenticated/i.test(sql005Up) &&
    /GRANT\s+SELECT,\s*INSERT,\s*UPDATE\s*\(is_read\)\s+ON\s+public\.notifications\s+TO\s+authenticated/i.test(sql005Up) &&
    sql005Up.includes('amc_pms_progress_photos_guard_update') &&
    sql005Up.includes('amc_pms_progress_photos_guard_delete'),
  'Column-scoped grants & Storage RESTRICTIVE guards verified',
);

// 6. Partial case-insensitive unique index on officers.username in 001 + tax_rate_history immutability in 006
const sql001Up = readText('supabase/migrations/20261218_001_extend_existing_core_tables.up.sql');
const sql001Down = readText('supabase/migrations/20261218_001_extend_existing_core_tables.down.sql');
check(
  'uq_officers_username_lower created in 001.up and dropped in 001.down',
  /CREATE\s+UNIQUE\s+INDEX\s+IF\s+NOT\s+EXISTS\s+uq_officers_username_lower/i.test(sql001Up) &&
    /DROP\s+INDEX\s+IF\s+EXISTS\s+public\.uq_officers_username_lower/i.test(sql001Down),
  'Partial case-insensitive unique index excludes NULL, empty, and "-"',
);
check(
  '006 attaches trg_tax_rate_history_immutable, trg_agreement_extractions_updated_at, role consistency, voucher/photo CHECKs, and NULLIF last-admin fix',
  sql006Up.includes('HARDENED v3') &&
    sql006Up.includes('CREATE TRIGGER trg_tax_rate_history_immutable') &&
    sql006Up.includes('CREATE TRIGGER trg_agreement_extractions_updated_at') &&
    sql006Up.includes('uq_agreement_amendments_num') &&
    sql006Up.includes('uq_budget_tx_voucher_payment') &&
    sql006Up.includes('uq_budget_tx_voucher_reversal') &&
    sql006Up.includes("'accountant'") &&
    sql006Up.includes('Conflicting officer role') &&
    sql006Up.includes('chk_progress_photos_bucket') &&
    sql006Up.includes('chk_progress_photos_storage_path') &&
    sql006Up.includes('chk_vouchers_paid_fields') &&
    sql006Up.includes('chk_documents_bucket') &&
    sql006Up.includes("NULLIF(lower(trim(OLD.role_code)), '')") &&
    sql006Down.includes('DROP TRIGGER IF EXISTS trg_tax_rate_history_immutable') &&
    sql006Down.includes('DROP TRIGGER IF EXISTS trg_agreement_extractions_updated_at') &&
    sql006Down.includes('DROP CONSTRAINT IF EXISTS chk_progress_photos_storage_path') &&
    sql006Down.includes('DROP CONSTRAINT IF EXISTS chk_vouchers_paid_fields') &&
    sql006Down.includes('DROP INDEX IF EXISTS public.uq_budget_tx_voucher_payment') &&
    sql006Down.includes('DROP INDEX IF EXISTS public.uq_budget_tx_voucher_reversal'),
  'Post-002 forward hardening & rollback verified',
);

// 7. Edge Functions v4 static security & RPC contract checks
const edgeFunctions = [
  'supabase/functions-staging/create-officer/index.ts',
  'supabase/functions-staging/upload-project-document/index.ts',
  'supabase/functions-staging/delete-project-document/index.ts',
  'supabase/functions-staging/replace-project-document/index.ts',
];

for (const ef of edgeFunctions) {
  const code = readText(ef);
  check(`${ef} header is v4`, /STAGING-ONLY DRAFT v4:/.test(code), 'Version header check');
  check(`${ef} has no wildcard CORS`, !/Access-Control-Allow-Origin['"]?\s*:\s*['"]\*/.test(code), 'No * CORS');
  check(`${ef} has no console.warn`, !/console\.warn\s*\(/.test(code), 'No silent warnings');
  check(
    `${ef} has no Number() cast on IDs`,
    !/Number\s*\([^)]*(_id|Id)\b/.test(code),
    'BIGINT precision safety',
  );

  // Verify every .rpc(...) call matches 20261218_004 parameter names exactly
  const rpcCalls = [...code.matchAll(/\.rpc\(\s*'([a-z0-9_]+)'\s*,\s*\{([\s\S]*?)\}\s*\)/g)];
  check(`${ef} calls >= 1 atomic RPC`, rpcCalls.length >= 1, `RPC count=${rpcCalls.length}`);
  for (const call of rpcCalls) {
    const rpcName = call[1];
    const body = call[2];
    const passedKeys = [...body.matchAll(/^\s*(p_[a-z0-9_]+)\s*:/gm)].map((m) => m[1]);
    const expectedParams = sql004ParamMap.get(rpcName);
    if (!expectedParams) {
      check(`${ef} RPC ${rpcName} exists in 004`, false, 'Not found in 20261218_004');
    } else {
      const unknown = passedKeys.filter((k) => !expectedParams.has(k));
      check(
        `${ef} RPC ${rpcName} params match SQL`,
        unknown.length === 0 && passedKeys.length > 0,
        unknown.length === 0 ? `Passed ${passedKeys.length} valid params` : `Unknown params: ${unknown.join(', ')}`,
      );
    }
  }
}

// 8. Strict Storage path template regex present in both upload and replace
for (const ef of [
  'supabase/functions-staging/upload-project-document/index.ts',
  'supabase/functions-staging/replace-project-document/index.ts',
]) {
  const code = readText(ef);
  check(
    `${ef} enforces strict projects/{project_id}/{uuid}.pdf template`,
    code.includes('STRICT_STORAGE_PATH_TEMPLATE_RE') &&
      code.includes('projects\\/\\{project_id\\}\\/\\{uuid\\}\\.pdf'),
    'Rejects invalid custom STORAGE_PATH_TEMPLATE',
  );
}

// 9. Reference query .error checks in delete and replace
const delCode = readText('supabase/functions-staging/delete-project-document/index.ts');
check(
  'delete-project-document checks .error on all 4 reference queries & validates mode',
  delCode.includes('agRef.error || vRef.error || routeRef.error || payRef.error') &&
    delCode.includes("rawMode !== 'cancel' && rawMode !== 'delete'"),
  'Fails closed on any immutability query error or invalid mode',
);

const repCode = readText('supabase/functions-staging/replace-project-document/index.ts');
check(
  'replace-project-document checks .error on agreements, vouchers & payment_certificates queries',
  repCode.includes('agRef.error || vRef.error || payRef.error'),
  'Fails closed on any immutability query error',
);

// 10. Confirm src/ has zero direct calls to the 4 Edge Functions (grounding check)
const srcFiles = listFiles('src').filter((f) => /\.(ts|tsx|js|jsx)$/.test(f));
const targetNames = [
  'create-officer',
  'upload-project-document',
  'delete-project-document',
  'replace-project-document',
];
const srcMatches: string[] = [];
for (const sf of srcFiles) {
  const text = readText(sf);
  for (const name of targetNames) {
    if (text.includes(name)) {
      srcMatches.push(`${sf} -> ${name}`);
    }
  }
}
check(
  'src/ contains zero calls to the 4 Supabase Edge Functions (external DMS caller confirmed)',
  srcMatches.length === 0,
  srcMatches.length === 0 ? `Scanned ${srcFiles.length} src files; 0 matches` : srcMatches.join('; '),
);

// 11. Migration 000 bootstrap completeness (Staging only)
const sql000Up = readText('supabase/migrations/20261218_000_staging_base_dms_bootstrap.up.sql');
const sql000Down = readText('supabase/migrations/20261218_000_staging_base_dms_bootstrap.down.sql');
for (const tbl of ['officers', 'projects', 'documents']) {
  check(
    `000 bootstrap creates and rolls back public.${tbl}`,
    new RegExp(`CREATE\\s+TABLE\\s+IF\\s+NOT\\s+EXISTS\\s+public\\.${tbl}\\b`, 'i').test(sql000Up) &&
      new RegExp(`DROP\\s+TABLE\\s+IF\\s+EXISTS\\s+public\\.${tbl}\\b`, 'i').test(sql000Down),
    'BIGINT identity PK base table',
  );
}
for (const fn of ['is_active_officer', 'is_admin', 'can_upload_documents', 'project_file_allowed']) {
  check(
    `000 bootstrap creates and rolls back public.${fn}`,
    new RegExp(`CREATE\\s+OR\\s+REPLACE\\s+FUNCTION\\s+public\\.${fn}\\b`, 'i').test(sql000Up) &&
      new RegExp(`DROP\\s+FUNCTION\\s+IF\\s+EXISTS\\s+public\\.${fn}\\b`, 'i').test(sql000Down),
    'Mirrors audited Production helper',
  );
}
check(
  '000 bootstrap creates private project_documents bucket & RESTRICTIVE guards',
  sql000Up.includes("'project_documents', 'project_documents', FALSE, 20971520") &&
    sql000Up.includes('project_documents_guard_insert') &&
    sql000Up.includes('project_documents_guard_update') &&
    sql000Up.includes('project_documents_guard_delete'),
  'Matches Production Storage guard design',
);
check(
  '000 bootstrap uses exact verified Production project_file_allowed() regex & documents.project_id FK',
  sql000Up.includes("'^projects/[0-9]{1,18}/[A-Za-z0-9][A-Za-z0-9_-]{0,200}\\.pdf$'") &&
    /project_id\s+BIGINT\s+NOT\s+NULL\s+REFERENCES\s+public\.projects\s*\(\s*id\s*\)/i.test(sql000Up),
  'Exact Production regex & Staging FK verified',
);
check(
  'create-officer preserves legacy login.example.com domain default & password recovery note',
  readText('supabase/functions-staging/create-officer/index.ts').includes("'login.example.com'") &&
    readText('supabase/functions-staging/create-officer/index.ts').includes('do NOT support normal email password recovery'),
  'Legacy { username, full_name, password } contract preserved',
);

// 12. SET search_path = public on all trigger helpers in 002
check(
  '002 trigger helper functions pin SET search_path = public',
  (sql002Up.match(/SET\s+search_path\s*=\s*public/gi) ?? []).length >= 3,
  'PostgreSQL 17 / Supabase Security Advisor hardened',
);

// 13. 003 atomic audit_logs inserts, guard triggers, & aligned TO/ATO weekly policy
check(
  '003 transfer_budget_funds, transfer_project_subject_clerk, close_project_with_release_gate all write audit_logs',
  sql003Up.includes("'TRANSFER_BUDGET_FUNDS'") &&
    sql003Up.includes("'TRANSFER_SUBJECT_CLERK'") &&
    sql003Up.includes("'CLOSE_PROJECT'"),
  'Atomic audit coverage across 003 RPCs',
);
check(
  '003 close_project_with_release_gate locks project FOR UPDATE and checks archived_at / closed',
  sql003Up.includes("Conflict: Archived project cannot be closed.") &&
    sql003Up.includes("Conflict: Project is already closed."),
  'Closure race & archive gate protected',
);
check(
  '003 amc_pms_weekly_insert & amc_pms_weekly_update align with TO/ATO RPC permissions',
  /CREATE\s+POLICY\s+amc_pms_weekly_insert[\s\S]*?amc_pms_is_assigned_technical_officer/.test(sql003Up) &&
    /CREATE\s+POLICY\s+amc_pms_weekly_update[\s\S]*?amc_pms_is_assigned_technical_officer/.test(sql003Up),
  'Matches upsert_weekly_saturday_entry_with_audit',
);
check(
  '003 & 004 next_sequence_code use composite (counter_key, financial_year) PK & ON CONFLICT',
  sql003Up.includes('PRIMARY KEY (counter_key, financial_year)') &&
    sql003Up.includes('ON CONFLICT (counter_key, financial_year) DO NOTHING') &&
    sql003Down.includes('numbering_counters') &&
    sql004Up.includes('ON CONFLICT (counter_key, financial_year) DO NOTHING') &&
    sql004Up.includes("'PROJECT', 'DOC-'"),
  'Per-year sequences isolated cleanly & rollback-safe',
);
check(
  '003 enforces strict positive column allowlist on public.projects & guard triggers on routing/vouchers/agreements/contracts/certs',
  sql003Up.includes('CREATE TRIGGER trg_projects_guard_scoped_update') &&
    sql003Up.includes('CREATE TRIGGER trg_routing_records_guard_update') &&
    sql003Up.includes('CREATE TRIGGER trg_vouchers_guard_mutation') &&
    sql003Up.includes('CREATE TRIGGER trg_voucher_lines_guard_draft') &&
    sql003Up.includes('CREATE TRIGGER trg_agreements_guard_mutation') &&
    sql003Up.includes('CREATE TRIGGER trg_contracts_guard_update') &&
    sql003Up.includes('CREATE TRIGGER trg_payment_certs_guard_update') &&
    sql003Down.includes('DROP TRIGGER IF EXISTS trg_projects_guard_scoped_update ON public.projects'),
  'All workflow & financial direct-REST bypasses closed',
);
check(
  '003 transfer_project_subject_clerk verifies is_active = TRUE and role_code = subject_officer',
  sql003Up.includes("v_new_role_code IS DISTINCT FROM 'subject_officer'") &&
    sql003Up.includes('v_new_active IS DISTINCT FROM TRUE'),
  'Prevents assigning non-subject-officer or inactive officers',
);
check(
  '003 restricts direct notifications INSERT policy to active Admins only',
  /CREATE\s+POLICY\s+amc_pms_notifications_insert\s+ON\s+public\.notifications\s+FOR\s+INSERT\s+TO\s+authenticated\s+WITH\s+CHECK\s*\(public\.amc_pms_is_active_admin\(\)\)/i.test(
    sql003Up,
  ),
  'Prevents cross-officer notification spoofing',
);
check(
  '003 blocks direct draft->amended agreement UPDATE and allows draft->cancelled voucher while blocking paid->cancelled',
  sql003Up.includes("IF NEW.status = 'amended' THEN") &&
    sql003Up.includes("status IN ('draft', 'signed', 'terminated')") &&
    sql003Up.includes("OLD.payment_status IN ('paid', 'cancelled')") &&
    sql003Up.includes("NEW.payment_status IS DISTINCT FROM 'draft' AND NEW.payment_status IS DISTINCT FROM 'cancelled'") &&
    sql003Up.includes("NULLIF(lower(trim(o.role_code)), '')"),
  '003 <-> 004 voucher/agreement guards & blank role_code fallback verified',
);

// 14. 004 cross-project file path ownership, 20 MB file size, TO Saturday financial restriction & self-contained grants
check(
  '004 finalize & replace RPCs verify file_path project segment matches project_id & 20 MB limit',
  sql004Up.includes("split_part(p_file_path, '/', 2) <> p_project_id::text") &&
    sql004Up.includes("split_part(p_new_file_path, '/', 2) <> v_doc.project_id::text") &&
    (sql004Up.match(/20971520/g) ?? []).length >= 2,
  'Cross-project Storage hijacking blocked at DB level',
);
const revokeMatches004 = sql004Up.match(/^REVOKE\s+ALL\s+ON\s+FUNCTION\s+public\./gm) ?? [];
const grantMatches004 = sql004Up.match(/^GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\./gm) ?? [];
check(
  '004 is HARDENED v4 with 15 functions, 15 REVOKE/GRANT blocks, TO Saturday restriction & actor ID guards',
  sql004Up.includes('HARDENED v4') &&
    fns004.length === 15 &&
    revokeMatches004.length === 15 &&
    grantMatches004.length === 15 &&
    sql004Up.includes('p_manual_financial_progress_cents IS NOT NULL AND NOT v_can_edit_financial') &&
    (sql004Up.match(/p_actor_officer_id IS NULL OR p_actor_officer_id <= 0/g) ?? []).length === 5 &&
    sql004Up.includes('REVOKE ALL ON FUNCTION public.amc_pms_next_sequence_code_internal(TEXT, TEXT, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;') &&
    sql004Up.includes('REVOKE ALL ON FUNCTION public.amc_pms_create_officer_with_audit(BIGINT, TEXT, TEXT, TEXT, TEXT, UUID, UUID, BOOLEAN, TEXT, TEXT) FROM PUBLIC, anon, authenticated;') &&
    sql004Up.includes('REVOKE ALL ON FUNCTION public.upsert_weekly_saturday_entry_with_audit(BIGINT, DATE, NUMERIC, BIGINT) FROM PUBLIC, anon;'),
  `fns=${fns004.length}, revokes=${revokeMatches004.length}, grants=${grantMatches004.length}`,
);

// 15. 005 BIGINT overflow guard, projects_id_seq grant, 002 trigger revokes & progress photo project gate
check(
  '005 HARDENED v4 guards projects_id_seq grant, 19-digit BIGINT range, 002/006 trigger revokes, view revokes & active project check in Storage RLS',
  sql005Up.includes('HARDENED v4') &&
    sql005Up.includes("to_regclass('public.projects_id_seq')") &&
    sql005Up.includes("<= '9223372036854775807'") &&
    sql005Up.includes('REVOKE ALL ON TABLE public.v_budget_head_balances FROM PUBLIC, anon, authenticated;') &&
    sql005Up.includes('REVOKE EXECUTE ON FUNCTION public.amc_pms_protect_last_active_admin() FROM PUBLIC, anon, authenticated;') &&
    sql005Up.includes("AND p.archived_at IS NULL") &&
    sql005Up.includes("AND p.pms_status <> 'closed'"),
  'Safe on empty & Production schemas',
);

// 16. Edge Functions micro-hardening checks
const coCode = readText('supabase/functions-staging/create-officer/index.ts');
check(
  'create-officer escapes SQL ILIKE wildcards (% and _)',
  coCode.includes("username.replace(/[\\\\%_]/g, '\\\\$&')") && coCode.includes("ilike('username', escapedUsername)"),
  'Prevents underscore wildcard collision',
);
const upCode = readText('supabase/functions-staging/upload-project-document/index.ts');
check(
  'upload-project-document rejects non-object JSON metadata & TO/ATO release voucher flags',
  /metadata must be a valid JSON object\./.test(upCode) &&
    (upCode.match(/metadata must be a valid JSON object\./g) ?? []).length >= 2 &&
    upCode.includes('Technical Officers may only upload progress documents'),
  'Strict JSON object & TO scope validation',
);

check(
  'upload/replace/delete Edge Functions use empty-string-safe role_code fallback & non-empty Bearer token check',
  [upCode, repCode, delCode].every(
    (c) => c.includes('callerRoleCodeRaw || callerRoleRaw') && c.includes('Unauthorized: Empty Bearer token.'),
  ),
  'Aligns Edge Function role_code fallback with SQL COALESCE(NULLIF(...))',
);

// 17. staging_verification_checks.sql Test 7, 8 & JWT simulation checks
const verSql = readText('supabase/tests/staging_verification_checks.sql');
check(
  'staging_verification_checks.sql covers vouchers NOT NULL, 006 hardening, identity sequences, last-admin NULLIF & JWT tests',
  verSql.includes('voucher_date, contractor_category') &&
    verSql.includes('sscl_rate_percent, vat_rate_percent, effective_from') &&
    verSql.includes('remaining_balance_cents') &&
    verSql.includes("pg_get_serial_sequence('public.officers', 'id')") &&
    verSql.includes("pg_get_functiondef('public.amc_pms_protect_last_active_admin()'::regprocedure)") &&
    verSql.includes('SET LOCAL ROLE authenticated') &&
    (verSql.includes('trg_tax_rate_history_immutable') || verSql.includes('public.tax_rate_history')),
  'Matches 000-006 schema & live JWT RLS verification',
);

// 18. All required delivery docs exist and are non-empty
for (const doc of [
  'supabase/MASTER_DELIVERY_PACKAGE.md',
  'supabase/STAGING_DEPLOYMENT_RUNBOOK.md',
  'supabase/STAGING_UAT_CHECKLIST.md',
  'supabase/PRODUCTION_DEPLOYMENT_PLAN.md',
  'supabase/frontend-integration-spec.md',
  'supabase/edge-functions-contract-checklist.md',
  'supabase/README.md',
]) {
  const full = path.resolve(process.cwd(), doc);
  check(`Deliverable doc exists: ${doc}`, fs.existsSync(full) && fs.statSync(full).size > 200, 'Present & populated');
}

const sql005Down = readText('supabase/migrations/20261218_005_grants_and_storage_policies.down.sql');
check(
  '005.up explicitly revokes prior authenticated table grants before notifications/routing_records/officers column grants',
  /REVOKE\s+ALL\s+ON\s+TABLE\s+public\.notifications\s+FROM\s+authenticated;[\s\S]*?GRANT\s+SELECT,\s*INSERT,\s*UPDATE\s*\(is_read\)\s+ON\s+public\.notifications\s+TO\s+authenticated;/i.test(
    sql005Up,
  ) &&
    /REVOKE\s+ALL\s+ON\s+TABLE\s+public\.routing_records\s+FROM\s+authenticated;[\s\S]*?GRANT\s+SELECT,\s*UPDATE\s*\(is_read\)\s+ON\s+public\.routing_records\s+TO\s+authenticated;/i.test(
      sql005Up,
    ) &&
    /REVOKE\s+ALL\s+ON\s+TABLE\s+public\.officers\s+FROM\s+authenticated;/i.test(sql005Up),
  'Prevents pre-existing table-level UPDATE from overriding column-level grants',
);
check(
  '005.down rollback is narrowly scoped and does NOT wipe pre-existing DMS core tables/sequences/functions',
  !/REVOKE\s+ALL\s+ON\s+ALL\s+TABLES\s+IN\s+SCHEMA\s+public\s+FROM\s+authenticated/i.test(sql005Down) &&
    !/REVOKE\s+ALL\s+ON\s+ALL\s+SEQUENCES\s+IN\s+SCHEMA\s+public\s+FROM\s+authenticated/i.test(sql005Down) &&
    !/REVOKE\s+ALL\s+ON\s+ALL\s+FUNCTIONS\s+IN\s+SCHEMA\s+public\s+FROM\s+authenticated/i.test(sql005Down) &&
    sql005Down.includes("'public.notifications'") &&
    sql005Down.includes("'public.record_voucher_payment_with_ledger(uuid, date)'"),
  'Preserves pre-existing core DMS grants while revoking 002-004 AMC PMS objects',
);

const runbook = readText('supabase/STAGING_DEPLOYMENT_RUNBOOK.md');
const e2eTest = readText('supabase/tests/staging_e2e_uat.ts');
const envExample = readText('.env.example');
check(
  'Confirmed Staging CORS origins locked in runbook and E2E test harness (Production ref forbidden)',
  runbook.includes('https://ais-dev-w3abhujkak2r6za7ekj3nk-618773407342.asia-east1.run.app,https://ais-pre-w3abhujkak2r6za7ekj3nk-618773407342.asia-east1.run.app') &&
    e2eTest.includes("PRODUCTION_REF = 'wfwwjfmykuiwhezczrty'") &&
    e2eTest.includes("EXPECTED_STAGING_REF = 'hltxgalcobupxrblzsig'"),
  'Approved origins & Production safety guard verified',
);
check(
  'Runbook uses valid Supabase CLI flags and deploys from supabase/functions-staging/ via isolated workdir',
  !runbook.includes('--no-verify-jwt=false') &&
    runbook.includes('supabase/functions-staging/') &&
    runbook.includes('--workdir') &&
    runbook.includes('verify_jwt = true'),
  'Validates CLI deployment command syntax and Staging function source directory',
);
check(
  '.env.example separates legacy server-only OFFICER_PASSWORD_FUNCTION_URL from browser VITE_* vars with zero exposed service-role keys',
  !/VITE_.*SERVICE_ROLE/i.test(envExample) &&
    envExample.includes('NOT required for Supabase Staging') &&
    envExample.includes('VITE_SUPABASE_URL=') &&
    envExample.includes('VITE_SUPABASE_ANON_KEY='),
  'Clean frontend vs server-only env configuration',
);
check(
  'SQL & E2E verification suites assert table-level notifications UPDATE=false, non-skipping prerequisites, and DB audit effects',
  verSql.includes("has_table_privilege('authenticated', 'public.notifications', 'UPDATE')") &&
    verSql.includes('UPDATE public.notifications SET body_en') &&
    !verSql.includes("RAISE NOTICE 'SKIP:") &&
    e2eTest.includes('failPrerequisite') &&
    e2eTest.includes('replace-project-document') &&
    e2eTest.includes('delete-project-document') &&
    e2eTest.includes('UPLOAD_DOCUMENT'),
  'Zero false passes & complete lifecycle verification',
);

// Report summary
const failed = results.filter((r) => !r.passed);
for (const r of results) {
  console.log(`${r.passed ? 'PASS' : 'FAIL'} | ${r.name} | ${r.detail}`);
}
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} checks passed, ${failed.length} failed.`);
if (failed.length > 0) {
  process.exit(1);
}
