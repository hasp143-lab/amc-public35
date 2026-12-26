import { AgreementRecord } from '../types/agreement';
import { ContractedProject, ExpenditureHead } from '../types/budget';
import { ContractorCategory, VoucherRecord } from '../types/voucher';
import { deriveFinancialYear, sortHeadsHierarchically } from './budgetLedger';

export interface ResolvedHeadHierarchy {
  mainHead?: ExpenditureHead;
  subhead?: ExpenditureHead;
  mainHeadId: string;
  subheadId: string;
}

export interface VoucherAgreementValidationResult {
  valid: boolean;
  agreement?: AgreementRecord;
  errorSi?: string;
  errorEn?: string;
}

export function normalizeAgreementFileNumber(value?: string): string {
  return (value ?? '').trim().replace(/\s+/g, '').toLowerCase();
}

export function getMainExpenditureHeads(
  heads: ExpenditureHead[],
  includeIds: string[] = []
): ExpenditureHead[] {
  const byId = new Map(heads.map((h) => [h.id, h]));
  const includeSet = new Set(includeIds.filter(Boolean));
  return heads
    .filter((h) => {
      const isRoot = !h.parentHeadId || !byId.has(h.parentHeadId);
      return isRoot && (h.isActive || includeSet.has(h.id));
    })
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
}

export function getSubheadsForParent(
  heads: ExpenditureHead[],
  parentHeadId: string,
  includeIds: string[] = []
): ExpenditureHead[] {
  if (!parentHeadId) return [];
  const byId = new Map(heads.map((h) => [h.id, h]));
  const includeSet = new Set(includeIds.filter(Boolean));
  const ordered = sortHeadsHierarchically(heads);

  const isDescendantOfParent = (head: ExpenditureHead): boolean => {
    if (!head.parentHeadId) return false;
    let cursor: string | null = head.parentHeadId;
    const visited = new Set<string>([head.id]);
    while (cursor) {
      if (cursor === parentHeadId) return true;
      if (visited.has(cursor)) return false;
      visited.add(cursor);
      cursor = byId.get(cursor)?.parentHeadId ?? null;
    }
    return false;
  };

  return ordered.filter(
    (h) => isDescendantOfParent(h) && (h.isActive || includeSet.has(h.id))
  );
}

export function resolveHeadAndSubhead(
  heads: ExpenditureHead[],
  expenditureHeadId?: string
): ResolvedHeadHierarchy {
  if (!expenditureHeadId) {
    return { mainHead: undefined, subhead: undefined, mainHeadId: '', subheadId: '' };
  }
  const byId = new Map(heads.map((h) => [h.id, h]));
  const target = byId.get(expenditureHeadId);
  if (!target) {
    return { mainHead: undefined, subhead: undefined, mainHeadId: '', subheadId: '' };
  }

  let root = target;
  const visited = new Set<string>([target.id]);
  while (root.parentHeadId && byId.has(root.parentHeadId) && !visited.has(root.parentHeadId)) {
    visited.add(root.parentHeadId);
    root = byId.get(root.parentHeadId)!;
  }

  if (root.id !== target.id) {
    return {
      mainHead: root,
      subhead: target,
      mainHeadId: root.id,
      subheadId: target.id,
    };
  }

  return {
    mainHead: target,
    subhead: undefined,
    mainHeadId: target.id,
    subheadId: '',
  };
}

export function formatResolvedHeadDisplay(
  heads: ExpenditureHead[],
  expenditureHeadId?: string
): string {
  const { mainHead, subhead } = resolveHeadAndSubhead(heads, expenditureHeadId);
  if (mainHead && subhead) {
    return `${mainHead.code} (${mainHead.name}) → ${subhead.code} (${subhead.name})`;
  }
  if (mainHead) {
    return `${mainHead.code} (${mainHead.name})`;
  }
  return '';
}

export function deriveVoucherClassificationFromHead(
  heads: ExpenditureHead[],
  expenditureHeadId?: string
): { voteHead: string; objectCode: string } {
  const { mainHead, subhead } = resolveHeadAndSubhead(heads, expenditureHeadId);
  if (mainHead && subhead) {
    return {
      voteHead: `${mainHead.code} (${mainHead.name})`,
      objectCode: subhead.code,
    };
  }
  if (mainHead) {
    return {
      voteHead: `${mainHead.code} (${mainHead.name})`,
      objectCode: '',
    };
  }
  return { voteHead: '', objectCode: '' };
}

export function inferContractorCategory(
  contractorName: string,
  fallback: ContractorCategory = 'contractor_institution'
): ContractorCategory {
  const lower = contractorName.toLowerCase();
  if (
    lower.includes('සමිතිය') ||
    lower.includes('සමිති') ||
    lower.includes('සංවිධානය') ||
    lower.includes('සංගමය') ||
    lower.includes('society') ||
    lower.includes('samithi') ||
    lower.includes('cbo') ||
    lower.includes('association')
  ) {
    return 'community_society';
  }
  if (
    lower.includes('pvt') ||
    lower.includes('ltd') ||
    lower.includes('limited') ||
    lower.includes('සමාගම') ||
    lower.includes('company') ||
    lower.includes('constructions') ||
    lower.includes('engineering')
  ) {
    return 'contractor_institution';
  }
  return fallback;
}

export function findAgreementByFileNumber(
  agreements: AgreementRecord[],
  fileNumber?: string
): AgreementRecord | undefined {
  const target = normalizeAgreementFileNumber(fileNumber);
  if (!target) return undefined;
  return agreements.find((a) => normalizeAgreementFileNumber(a.fileNumber) === target);
}

export function findLinkedAgreementForVoucher(
  voucher: Pick<VoucherRecord, 'projectNumber'>,
  agreements: AgreementRecord[]
): AgreementRecord | undefined {
  return findAgreementByFileNumber(agreements, voucher.projectNumber);
}

export function resolveContractForAgreement(
  agreement: AgreementRecord,
  contracts: ContractedProject[] = []
): ContractedProject | undefined {
  if (!contracts.length || !agreement.contractId) return undefined;
  return contracts.find((c) => c.id === agreement.contractId);
}

/**
 * Resolves the Expenditure Head display text for the General 35 "Expense Description"
 * (වැය විස්තරය / වියදම් විස්තරය / Debit Particulars) field from existing voucher,
 * contracted project, or agreement records — never using projectName or projectNumber.
 */
export function resolveVoucherExpenseDescriptionHead(
  voucher: Pick<
    VoucherRecord,
    'expenditureHeadId' | 'contractId' | 'projectNumber' | 'voteHead' | 'objectCode'
  >,
  heads: ExpenditureHead[] = [],
  contracts: ContractedProject[] = [],
  agreements: AgreementRecord[] = []
): string {
  const linkedContract = voucher.contractId
    ? contracts.find((c) => c.id === voucher.contractId)
    : undefined;
  const linkedAgreement = findLinkedAgreementForVoucher(voucher, agreements);
  const agreementContract = linkedAgreement
    ? resolveContractForAgreement(linkedAgreement, contracts)
    : undefined;

  const effectiveHeadId =
    (voucher.expenditureHeadId || '').trim() ||
    (linkedContract?.expenditureHeadId || '').trim() ||
    (agreementContract?.expenditureHeadId || '').trim() ||
    (linkedAgreement?.expenditureHeadId || '').trim();

  if (effectiveHeadId && heads.length > 0) {
    const resolvedDisplay = formatResolvedHeadDisplay(heads, effectiveHeadId);
    if (resolvedDisplay) {
      return resolvedDisplay;
    }
  }

  const voteHead = (voucher.voteHead || '').trim();
  const objectCode = (voucher.objectCode || '').trim();
  if (voteHead && objectCode && !voteHead.includes(objectCode)) {
    return `${voteHead} → ${objectCode}`;
  }
  if (voteHead) {
    return voteHead;
  }
  if (objectCode) {
    return objectCode;
  }
  return '';
}

/**
 * Populates voucher metadata from a matched Agreement (and its existing linked
 * allocated project/work). Inserts only the plain project/work name into
 * paymentParticulars ("විස්තරය") when blank (or when switching unmodified
 * auto-inserted project names), without any prefix/label, and never fills
 * contractAmountCents into voucher amounts.
 */
export function applyAgreementToVoucher(
  voucher: VoucherRecord,
  agreement: AgreementRecord,
  heads: ExpenditureHead[],
  contracts: ContractedProject[] = [],
  options?: { previousAutoProjectName?: string }
): VoucherRecord {
  const linkedContract = resolveContractForAgreement(agreement, contracts);
  const effectiveHeadId = linkedContract?.expenditureHeadId || agreement.expenditureHeadId;
  const hasAgrHead = Boolean(effectiveHeadId);
  const { voteHead, objectCode } = hasAgrHead
    ? deriveVoucherClassificationFromHead(heads, effectiveHeadId)
    : { voteHead: voucher.voteHead, objectCode: voucher.objectCode ?? '' };

  const nextContractId = linkedContract?.id ?? agreement.contractId;

  const nextFinancialYear =
    linkedContract?.financialYear && /^\d{4}$/.test(linkedContract.financialYear.trim())
      ? linkedContract.financialYear.trim()
      : agreement.financialYear && /^\d{4}$/.test(agreement.financialYear.trim())
        ? agreement.financialYear.trim()
        : deriveFinancialYear(voucher.voucherDate, voucher.financialYear);

  const nextProjectName = (
    linkedContract?.projectName ||
    agreement.projectName ||
    voucher.projectName ||
    ''
  ).trim();

  const currentParticulars = voucher.paymentParticulars ?? '';
  const prevAuto = (options?.previousAutoProjectName ?? '').trim();
  let nextPaymentParticulars = currentParticulars;
  if (nextProjectName) {
    if (!currentParticulars.trim()) {
      nextPaymentParticulars = nextProjectName;
    } else if (prevAuto && currentParticulars.trim() === prevAuto) {
      nextPaymentParticulars = nextProjectName;
    }
  }

  return {
    ...voucher,
    projectName: nextProjectName || voucher.projectName,
    contractorName:
      agreement.contractorName || linkedContract?.contractorName || voucher.contractorName,
    contractorAddress: agreement.contractorAddress ?? voucher.contractorAddress,
    contractorCategory:
      agreement.contractorName || linkedContract?.contractorName
        ? inferContractorCategory(
            agreement.contractorName || linkedContract?.contractorName || '',
            voucher.contractorCategory
          )
        : voucher.contractorCategory,
    expenditureHeadId: effectiveHeadId || voucher.expenditureHeadId,
    voteHead,
    objectCode,
    contractId: nextContractId,
    financialYear: nextFinancialYear,
    paymentParticulars: nextPaymentParticulars,
    // Never fill contractAmountCents into voucher amount fields:
    grossAmountInput: voucher.grossAmountInput,
    lineItems: voucher.lineItems,
  };
}

export function validateVoucherAgreementConsistency(
  voucher: Pick<VoucherRecord, 'projectNumber' | 'contractId' | 'expenditureHeadId'>,
  agreements: AgreementRecord[],
  heads: ExpenditureHead[] = [],
  contracts: ContractedProject[] = []
): VoucherAgreementValidationResult {
  const agreement = findLinkedAgreementForVoucher(voucher, agreements);
  if (!agreement) {
    return { valid: true };
  }

  const linkedContract = resolveContractForAgreement(agreement, contracts);
  const expectedHeadId = linkedContract?.expenditureHeadId || agreement.expenditureHeadId;

  if (expectedHeadId && voucher.expenditureHeadId !== expectedHeadId) {
    const expectedDisplay =
      formatResolvedHeadDisplay(heads, expectedHeadId) || expectedHeadId;
    return {
      valid: false,
      agreement,
      errorSi: `මෙම වවුචරය ගිවිසුම් ගොනු අංකය (${agreement.fileNumber}) සමඟ සම්බන්ධ වී ඇති බැවින් ගිවිසුමේ සඳහන් වැය ශීර්ෂය සහ උප ශීර්ෂය (${expectedDisplay}) ම භාවිතා කළ යුතුය. වෙනත් වැය ශීර්ෂයකින් සුරැකිය නොහැක.`,
      errorEn: `This voucher is linked to agreement ${agreement.fileNumber} and must use its exact expenditure head & subhead (${expectedDisplay}). Saving with a different expenditure classification is not allowed.`,
    };
  }

  if (linkedContract && voucher.contractId !== linkedContract.id) {
    return {
      valid: false,
      agreement,
      errorSi: `මෙම වවුචරය ගිවිසුම් ගොනු අංකය (${agreement.fileNumber}) සමඟ සම්බන්ධ වී ඇති බැවින් එම ගිවිසුමට අදාළ ව්‍යාපෘතිය (${linkedContract.projectName}) ම භාවිතා කළ යුතුය.`,
      errorEn: `This voucher is linked to agreement ${agreement.fileNumber} and must stay linked to its allocated project (${linkedContract.projectName}).`,
    };
  }

  return { valid: true, agreement };
}
