import type { AgreementAmendment, AgreementRecord, AgreementStatus } from '../types/agreement';
import type {
  OfficerDirectoryEntry,
  ProjectFolder,
  SubjectClerkAssignmentRecord,
  TaxRateHistoryEntry,
  VoucherTaxSnapshot,
} from '../types/unifiedPms';
import type { Language, VoucherRecord } from '../types/voucher';
import { getEffectiveAgreementStatus } from './agreementLifecycle';
import { calculateVoucherFinancials } from './currency';
import { resolveApplicableTaxRates } from './taxRates';

export type ResponsibilityScope = 'current' | 'including_historical';

export interface ClerkReportFilters {
  yearFilter: string; // 'all' or 'YYYY'
  dateFrom: string; // '' or 'YYYY-MM-DD'
  dateTo: string; // '' or 'YYYY-MM-DD'
  clerkFilter: string; // 'all' or officerId
  projectFilter: string; // 'all' or projectFolderId
  responsibilityScope: ResponsibilityScope;
}

export interface ProjectAgreementDetail {
  agreement: AgreementRecord;
  effectiveStatus: AgreementStatus;
}

export interface ProjectVoucherDetail {
  voucher: VoucherRecord;
  grossWithTaxesCents: number;
  retentionCents: number;
  netPayableCents: number;
  isPaid: boolean;
}

export interface SubjectClerkProjectRow {
  folder: ProjectFolder;
  responsibilityRole: 'current' | 'historical';
  currentSubjectClerkId: string;
  currentSubjectClerkName: string;
  linkedAgreements: ProjectAgreementDetail[];
  signedAgreements: ProjectAgreementDetail[];
  draftAgreements: ProjectAgreementDetail[];
  terminatedAgreements: ProjectAgreementDetail[];
  linkedVouchers: ProjectVoucherDetail[];
  paidVouchers: ProjectVoucherDetail[];
  unpaidOrDraftVouchers: ProjectVoucherDetail[];
  isContracted: boolean;
  projectValueCents: number;
  signedAgreementValueCents: number;
  draftAgreementValueCents: number;
  paidAmountCents: number;
  remainingPayableCents: number;
  physicalProgressPercent: number;
  financialProgressPercent: number;
  transferHistory: SubjectClerkAssignmentRecord[];
}

export interface SubjectClerkSummaryMetrics {
  clerkId: string;
  clerkName: string;
  clerkEmail: string;
  isActive: boolean;
  totalProjects: number;
  currentProjectsCount: number;
  historicalProjectsCount: number;
  totalProjectValueCents: number;
  signedAgreementsCount: number;
  signedAgreementsValueCents: number;
  draftAgreementsCount: number;
  draftAgreementsValueCents: number;
  uncontractedProjectsCount: number;
  paidVouchersCount: number;
  paidVouchersTotalCents: number;
  remainingPayableCents: number;
  activeCount: number;
  completedCount: number;
  delayedCount: number;
  avgPhysicalProgressPercent: number;
  financialProgressPercent: number;
  projects: SubjectClerkProjectRow[];
}

export interface ConsolidatedSubjectClerkReport {
  overall: Omit<
    SubjectClerkSummaryMetrics,
    'clerkId' | 'clerkName' | 'clerkEmail' | 'isActive' | 'currentProjectsCount' | 'historicalProjectsCount'
  >;
  perClerk: SubjectClerkSummaryMetrics[];
  allUniqueProjects: SubjectClerkProjectRow[];
}

function normalizeRef(value?: string | null): string {
  return (value || '').trim().toUpperCase();
}

function getFolderReferenceSet(folder: ProjectFolder): Set<string> {
  const refs = new Set<string>();
  if (folder.activeFolderNumber) refs.add(normalizeRef(folder.activeFolderNumber));
  if (folder.permanentAgreementNumber) refs.add(normalizeRef(folder.permanentAgreementNumber));
  if (folder.temporaryFolderNumber) refs.add(normalizeRef(folder.temporaryFolderNumber));
  for (const hist of folder.referenceHistory || []) {
    if (hist.number) refs.add(normalizeRef(hist.number));
  }
  return refs;
}

function isFolderInDateRange(
  folder: ProjectFolder,
  dateFrom: string,
  dateTo: string
): boolean {
  if (!dateFrom && !dateTo) return true;
  const candidate = (folder.agreementDate || folder.createdAt.slice(0, 10) || '').trim();
  if (!candidate) return true;
  if (dateFrom && candidate < dateFrom) return false;
  if (dateTo && candidate > dateTo) return false;
  return true;
}

function getMergedFolderHistory(
  folder: ProjectFolder,
  globalHistory: SubjectClerkAssignmentRecord[]
): SubjectClerkAssignmentRecord[] {
  const byId = new Map<string, SubjectClerkAssignmentRecord>();
  for (const h of folder.subjectOfficerHistory || []) {
    byId.set(h.id, h);
  }
  for (const h of globalHistory) {
    if (h.projectFolderId === folder.id) {
      byId.set(h.id, h);
    }
  }
  return Array.from(byId.values()).sort((a, b) => {
    const dateCmp = b.effectiveDate.localeCompare(a.effectiveDate);
    if (dateCmp !== 0) return dateCmp;
    return b.createdAt.localeCompare(a.createdAt);
  });
}

function getHistoricalClerkIdsForFolder(
  folder: ProjectFolder,
  mergedHistory: SubjectClerkAssignmentRecord[]
): Set<string> {
  const ids = new Set<string>();
  for (const h of mergedHistory) {
    if (h.previousSubjectOfficerId && h.previousSubjectOfficerId !== folder.subjectOfficerId) {
      ids.add(h.previousSubjectOfficerId);
    }
    if (h.newSubjectOfficerId && h.newSubjectOfficerId !== folder.subjectOfficerId) {
      ids.add(h.newSubjectOfficerId);
    }
  }
  return ids;
}

/**
 * Pure, strictly deduplicated report aggregator for Subject Clerk & Consolidated reports.
 * - Uses ONLY real agreement and voucher records (never invents or guesses values).
 * - Clearly separates signed/amended agreements from draft and terminated agreements.
 * - Deduplicates vouchers by voucher.id so no voucher is EVER double-counted.
 * - Supports both Current Responsibility and Historical Responsibility views.
 */
export function computeSubjectClerkReports(params: {
  folders: ProjectFolder[];
  agreements: AgreementRecord[];
  amendments?: AgreementAmendment[];
  vouchers: VoucherRecord[];
  officers: OfficerDirectoryEntry[];
  assignmentHistory?: SubjectClerkAssignmentRecord[];
  taxRateHistory?: TaxRateHistoryEntry[];
  voucherTaxSnapshots?: Record<string, VoucherTaxSnapshot>;
  lang: Language;
  filters: ClerkReportFilters;
}): ConsolidatedSubjectClerkReport {
  const {
    folders,
    agreements,
    amendments = [],
    vouchers,
    officers,
    assignmentHistory = [],
    taxRateHistory,
    voucherTaxSnapshots,
    lang,
    filters,
  } = params;

  const officerMap = new Map<string, OfficerDirectoryEntry>();
  for (const o of officers) {
    officerMap.set(o.id, o);
  }

  // Pre-compute voucher financials strictly once per voucher id
  const voucherDetailById = new Map<string, ProjectVoucherDetail>();
  for (const v of vouchers) {
    if (voucherDetailById.has(v.id)) continue;
    const rates = resolveApplicableTaxRates({
      voucherId: v.id,
      voucherDate: v.voucherDate,
      voucherSsclSnapshot: v.ssclRatePercent,
      voucherVatSnapshot: v.vatRatePercent,
      voucherEffectiveFrom: v.taxRateEffectiveFrom,
      taxRateHistory,
      voucherTaxSnapshots,
    });
    const calc = calculateVoucherFinancials(v, lang, rates);
    voucherDetailById.set(v.id, {
      voucher: v,
      grossWithTaxesCents: calc.grossWithTaxesCents,
      retentionCents: calc.retentionCents,
      netPayableCents: calc.netPayableCents,
      isPaid: v.paymentStatus === 'paid',
    });
  }

  const matchesVoucherDate = (v: VoucherRecord): boolean => {
    if (filters.dateFrom && v.voucherDate < filters.dateFrom) return false;
    if (filters.dateTo && v.voucherDate > filters.dateTo) return false;
    return true;
  };

  const buildProjectRow = (
    folder: ProjectFolder,
    responsibilityRole: 'current' | 'historical',
    mergedHistory: SubjectClerkAssignmentRecord[]
  ): SubjectClerkProjectRow => {
    const folderRefs = getFolderReferenceSet(folder);

    // Match linked agreements strictly deduplicated by id
    const seenAgreementIds = new Set<string>();
    const linkedAgreements: ProjectAgreementDetail[] = [];
    for (const a of agreements) {
      if (seenAgreementIds.has(a.id)) continue;
      const matchesById = Boolean(folder.agreementId && folder.agreementId === a.id);
      const matchesByRef = Boolean(a.fileNumber && folderRefs.has(normalizeRef(a.fileNumber)));
      if (!matchesById && !matchesByRef) continue;
      seenAgreementIds.add(a.id);
      if (a.fileNumber) folderRefs.add(normalizeRef(a.fileNumber));
      linkedAgreements.push({
        agreement: a,
        effectiveStatus: getEffectiveAgreementStatus(a, amendments),
      });
    }

    const signedAgreements = linkedAgreements.filter(
      (x) => x.effectiveStatus === 'signed' || x.effectiveStatus === 'amended'
    );
    const draftAgreements = linkedAgreements.filter((x) => x.effectiveStatus === 'draft');
    const terminatedAgreements = linkedAgreements.filter(
      (x) => x.effectiveStatus === 'terminated'
    );

    const signedAgreementValueCents = signedAgreements.reduce(
      (sum, x) => sum + (x.agreement.contractAmountCents || 0),
      0
    );
    const draftAgreementValueCents = draftAgreements.reduce(
      (sum, x) => sum + (x.agreement.contractAmountCents || 0),
      0
    );

    // Match linked vouchers strictly deduplicated by voucher.id
    const seenVoucherIds = new Set<string>();
    const linkedVouchers: ProjectVoucherDetail[] = [];
    for (const v of vouchers) {
      if (seenVoucherIds.has(v.id)) continue;
      if (!matchesVoucherDate(v)) continue;
      const voucherRef = normalizeRef(v.projectNumber);
      const matchesFolderRef = Boolean(voucherRef && folderRefs.has(voucherRef));
      const matchesContract = Boolean(folder.contractId && v.contractId === folder.contractId);
      if (!matchesFolderRef && !matchesContract) continue;
      seenVoucherIds.add(v.id);
      const detail = voucherDetailById.get(v.id);
      if (detail) linkedVouchers.push(detail);
    }

    const paidVouchers = linkedVouchers.filter((v) => v.isPaid);
    const unpaidOrDraftVouchers = linkedVouchers.filter((v) => !v.isPaid);
    const paidAmountCents = paidVouchers.reduce((sum, v) => sum + v.grossWithTaxesCents, 0);

    const isContracted = signedAgreements.length > 0;
    const projectValueCents = isContracted
      ? signedAgreementValueCents
      : folder.agreementAmountCents || 0;
    const remainingPayableCents = isContracted
      ? Math.max(0, signedAgreementValueCents - paidAmountCents)
      : 0;
    const financialProgressPercent =
      isContracted && signedAgreementValueCents > 0
        ? Math.round((paidAmountCents / signedAgreementValueCents) * 100)
        : 0;

    const currentOfficer = officerMap.get(folder.subjectOfficerId);
    return {
      folder,
      responsibilityRole,
      currentSubjectClerkId: folder.subjectOfficerId,
      currentSubjectClerkName: currentOfficer?.displayName || folder.subjectOfficerId || '—',
      linkedAgreements,
      signedAgreements,
      draftAgreements,
      terminatedAgreements,
      linkedVouchers,
      paidVouchers,
      unpaidOrDraftVouchers,
      isContracted,
      projectValueCents,
      signedAgreementValueCents,
      draftAgreementValueCents,
      paidAmountCents,
      remainingPayableCents,
      physicalProgressPercent: folder.physicalProgressPercent || 0,
      financialProgressPercent,
      transferHistory: mergedHistory,
    };
  };

  // Apply year/project/date filters to folders
  const baseFolders = folders.filter((f) => {
    if (filters.yearFilter !== 'all' && f.financialYear !== filters.yearFilter) return false;
    if (filters.projectFilter !== 'all' && f.id !== filters.projectFilter) return false;
    if (!isFolderInDateRange(f, filters.dateFrom, filters.dateTo)) return false;
    return true;
  });

  // Collect all relevant Subject Clerk IDs (unlimited)
  const clerkIdSet = new Set<string>();
  for (const o of officers) {
    if (o.roleCode === 'subject_officer') clerkIdSet.add(o.id);
  }
  for (const f of baseFolders) {
    if (f.subjectOfficerId) clerkIdSet.add(f.subjectOfficerId);
    const merged = getMergedFolderHistory(f, assignmentHistory);
    if (filters.responsibilityScope === 'including_historical') {
      for (const hid of getHistoricalClerkIdsForFolder(f, merged)) {
        clerkIdSet.add(hid);
      }
    }
  }

  const clerkIdsToRender =
    filters.clerkFilter !== 'all'
      ? Array.from(new Set([filters.clerkFilter]))
      : Array.from(clerkIdSet);

  const summarizeProjects = (rows: SubjectClerkProjectRow[]) => {
    const seenProjectIds = new Set<string>();
    const uniqueRows: SubjectClerkProjectRow[] = [];
    for (const r of rows) {
      if (seenProjectIds.has(r.folder.id)) continue;
      seenProjectIds.add(r.folder.id);
      uniqueRows.push(r);
    }

    // Deduplicate agreements & vouchers globally inside this summary so nothing is double-counted
    const seenSignedAgrIds = new Set<string>();
    const seenDraftAgrIds = new Set<string>();
    const seenPaidVoucherIds = new Set<string>();

    let signedAgreementsValueCents = 0;
    let draftAgreementsValueCents = 0;
    let paidVouchersTotalCents = 0;
    let totalProjectValueCents = 0;
    let uncontractedProjectsCount = 0;
    let activeCount = 0;
    let completedCount = 0;
    let delayedCount = 0;

    for (const row of uniqueRows) {
      totalProjectValueCents += row.projectValueCents;
      if (!row.isContracted) uncontractedProjectsCount += 1;

      if (row.folder.status === 'active') activeCount += 1;
      else if (row.folder.status === 'completed' || row.folder.status === 'closed')
        completedCount += 1;
      else if (row.folder.status === 'delayed') delayedCount += 1;

      for (const a of row.signedAgreements) {
        if (!seenSignedAgrIds.has(a.agreement.id)) {
          seenSignedAgrIds.add(a.agreement.id);
          signedAgreementsValueCents += a.agreement.contractAmountCents || 0;
        }
      }
      for (const a of row.draftAgreements) {
        if (!seenDraftAgrIds.has(a.agreement.id)) {
          seenDraftAgrIds.add(a.agreement.id);
          draftAgreementsValueCents += a.agreement.contractAmountCents || 0;
        }
      }
      for (const v of row.paidVouchers) {
        if (!seenPaidVoucherIds.has(v.voucher.id)) {
          seenPaidVoucherIds.add(v.voucher.id);
          paidVouchersTotalCents += v.grossWithTaxesCents;
        }
      }
    }

    const remainingPayableCents = Math.max(0, signedAgreementsValueCents - paidVouchersTotalCents);
    const avgPhysicalProgressPercent =
      uniqueRows.length > 0
        ? Math.round(
            uniqueRows.reduce((sum, r) => sum + r.physicalProgressPercent, 0) / uniqueRows.length
          )
        : 0;
    const financialProgressPercent =
      signedAgreementsValueCents > 0
        ? Math.round((paidVouchersTotalCents / signedAgreementsValueCents) * 100)
        : 0;

    return {
      totalProjects: uniqueRows.length,
      totalProjectValueCents,
      signedAgreementsCount: seenSignedAgrIds.size,
      signedAgreementsValueCents,
      draftAgreementsCount: seenDraftAgrIds.size,
      draftAgreementsValueCents,
      uncontractedProjectsCount,
      paidVouchersCount: seenPaidVoucherIds.size,
      paidVouchersTotalCents,
      remainingPayableCents,
      activeCount,
      completedCount,
      delayedCount,
      avgPhysicalProgressPercent,
      financialProgressPercent,
      projects: uniqueRows,
    };
  };

  const perClerk: SubjectClerkSummaryMetrics[] = clerkIdsToRender.map((clerkId) => {
    const officer = officerMap.get(clerkId);
    const rowsForClerk: SubjectClerkProjectRow[] = [];

    for (const folder of baseFolders) {
      const mergedHistory = getMergedFolderHistory(folder, assignmentHistory);
      if (folder.subjectOfficerId === clerkId) {
        rowsForClerk.push(buildProjectRow(folder, 'current', mergedHistory));
      } else if (filters.responsibilityScope === 'including_historical') {
        const histIds = getHistoricalClerkIdsForFolder(folder, mergedHistory);
        if (histIds.has(clerkId)) {
          rowsForClerk.push(buildProjectRow(folder, 'historical', mergedHistory));
        }
      }
    }

    const summary = summarizeProjects(rowsForClerk);
    const currentProjectsCount = rowsForClerk.filter((r) => r.responsibilityRole === 'current').length;
    const historicalProjectsCount = rowsForClerk.filter(
      (r) => r.responsibilityRole === 'historical'
    ).length;

    return {
      clerkId,
      clerkName: officer?.displayName || clerkId,
      clerkEmail: officer?.email || '—',
      isActive: officer?.isActive ?? true,
      currentProjectsCount,
      historicalProjectsCount,
      ...summary,
    };
  });

  // Sort active clerks first, then by name
  perClerk.sort((a, b) => {
    if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
    return a.clerkName.localeCompare(b.clerkName);
  });

  // Overall strictly deduplicated across ALL projects included in the filtered view
  const allRowsFlat: SubjectClerkProjectRow[] = [];
  for (const c of perClerk) {
    allRowsFlat.push(...c.projects);
  }
  // Prefer 'current' role when deduplicating a folder that appears under both current and historical
  const dedupOverallRows = new Map<string, SubjectClerkProjectRow>();
  for (const row of allRowsFlat) {
    const existing = dedupOverallRows.get(row.folder.id);
    if (!existing || (existing.responsibilityRole === 'historical' && row.responsibilityRole === 'current')) {
      dedupOverallRows.set(row.folder.id, row);
    }
  }
  const allUniqueProjects = Array.from(dedupOverallRows.values());
  const overall = summarizeProjects(allUniqueProjects);

  return {
    overall,
    perClerk,
    allUniqueProjects,
  };
}
