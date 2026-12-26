import {
  BudgetHeadSummary,
  BudgetLedgerSnapshot,
  BudgetTransaction,
  ContractedProject,
  ContractSummary,
  ExpenditureHead,
} from '../types/budget';
import { VoucherRecord } from '../types/voucher';

export function deriveFinancialYear(voucherDate?: string, explicitYear?: string): string {
  const cleanedExplicit = (explicitYear ?? '').trim();
  if (/^\d{4}$/.test(cleanedExplicit)) {
    return cleanedExplicit;
  }
  const dateMatch = /^(\d{4})/.exec((voucherDate ?? '').trim());
  if (dateMatch) {
    return dateMatch[1];
  }
  return new Date().getFullYear().toString();
}

export function getAvailableFinancialYears(
  snapshot: BudgetLedgerSnapshot,
  vouchers: VoucherRecord[] = []
): string[] {
  const years = new Set<string>([new Date().getFullYear().toString()]);
  for (const a of snapshot.allocations) {
    if (/^\d{4}$/.test(a.financialYear)) years.add(a.financialYear);
  }
  for (const tx of snapshot.transactions) {
    if (/^\d{4}$/.test(tx.financialYear)) years.add(tx.financialYear);
  }
  for (const c of snapshot.contracts ?? []) {
    if (/^\d{4}$/.test(c.financialYear)) years.add(c.financialYear);
  }
  for (const ch of snapshot.contractHistory ?? []) {
    if (/^\d{4}$/.test(ch.financialYear)) years.add(ch.financialYear);
  }
  for (const v of vouchers) {
    const y = deriveFinancialYear(v.voucherDate, v.financialYear);
    if (/^\d{4}$/.test(y)) years.add(y);
  }
  return Array.from(years).sort((a, b) => b.localeCompare(a));
}

export function sortHeadsHierarchically(heads: ExpenditureHead[]): ExpenditureHead[] {
  const byId = new Map(heads.map((h) => [h.id, h]));
  const roots = heads
    .filter((h) => !h.parentHeadId || !byId.has(h.parentHeadId))
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));

  const childrenByParent = new Map<string, ExpenditureHead[]>();
  for (const h of heads) {
    if (h.parentHeadId && byId.has(h.parentHeadId)) {
      const list = childrenByParent.get(h.parentHeadId) ?? [];
      list.push(h);
      childrenByParent.set(h.parentHeadId, list);
    }
  }
  for (const list of childrenByParent.values()) {
    list.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  }

  const ordered: ExpenditureHead[] = [];
  const visited = new Set<string>();

  const visit = (node: ExpenditureHead) => {
    if (visited.has(node.id)) return;
    visited.add(node.id);
    ordered.push(node);
    const children = childrenByParent.get(node.id) ?? [];
    for (const child of children) {
      visit(child);
    }
  };

  for (const root of roots) {
    visit(root);
  }
  for (const h of heads) {
    visit(h);
  }
  return ordered;
}

export function computeContractPaidCents(
  transactions: BudgetTransaction[],
  contract: Pick<ContractedProject, 'id' | 'financialYear' | 'expenditureHeadId'>
): number {
  let net = 0;
  for (const tx of transactions) {
    if (
      tx.contractId !== contract.id ||
      tx.financialYear !== contract.financialYear ||
      tx.expenditureHeadId !== contract.expenditureHeadId
    ) {
      continue;
    }
    if (tx.type === 'VOUCHER_PAYMENT') net += tx.amountCents;
    else if (tx.type === 'VOUCHER_REVERSAL') net -= tx.amountCents;
  }
  return Math.max(0, net);
}

export function computeContractSummary(
  contract: ContractedProject,
  snapshot: Pick<BudgetLedgerSnapshot, 'heads' | 'transactions'>
): ContractSummary {
  const head = snapshot.heads.find((h) => h.id === contract.expenditureHeadId);
  const paidCents = computeContractPaidCents(snapshot.transactions, contract);
  const initialAllocationCents = contract.initialAllocationCents ?? contract.contractAmountCents;
  const contractAmountCents = contract.contractAmountCents;
  const remainingUnpaidCents =
    contract.status === 'cancelled' ? 0 : Math.max(0, contract.contractAmountCents - paidCents);
  const effectiveCommittedCents =
    contract.status === 'cancelled' ? paidCents : contract.contractAmountCents;
  const availableBalanceCents =
    contract.status === 'cancelled' ? 0 : Math.max(0, initialAllocationCents - paidCents);

  return {
    contract,
    head,
    initialAllocationCents,
    contractAmountCents,
    paidCents,
    remainingUnpaidCents,
    effectiveCommittedCents,
    availableBalanceCents,
  };
}

export function computeContractSummariesForYear(
  snapshot: BudgetLedgerSnapshot,
  financialYear: string
): ContractSummary[] {
  return (snapshot.contracts ?? [])
    .filter((c) => c.financialYear === financialYear)
    .map((c) => computeContractSummary(c, snapshot))
    .sort((a, b) =>
      (b.contract.contractDate + b.contract.createdAt).localeCompare(
        a.contract.contractDate + a.contract.createdAt
      )
    );
}

export function computeHeadBudgetSummary(
  snapshot: BudgetLedgerSnapshot,
  financialYear: string,
  headId: string
): BudgetHeadSummary | null {
  const head = snapshot.heads.find((h) => h.id === headId);
  if (!head) return null;

  const parentHead = head.parentHeadId
    ? snapshot.heads.find((h) => h.id === head.parentHeadId)
    : undefined;

  const allocation = snapshot.allocations.find(
    (a) => a.financialYear === financialYear && a.expenditureHeadId === headId
  );
  const initialAllocationCents = allocation ? allocation.initialAllocationCents : 0;

  let additionalFundsCents = 0;
  let transferredInCents = 0;
  let transferredOutCents = 0;
  let totalPaidCents = 0;
  let totalReversedCents = 0;
  let hasTx = false;

  for (const tx of snapshot.transactions) {
    if (tx.financialYear !== financialYear || tx.expenditureHeadId !== headId) continue;
    hasTx = true;
    switch (tx.type) {
      case 'ADDITIONAL_FUNDS':
        additionalFundsCents += tx.amountCents;
        break;
      case 'TRANSFER_IN':
        transferredInCents += tx.amountCents;
        break;
      case 'TRANSFER_OUT':
        transferredOutCents += tx.amountCents;
        break;
      case 'VOUCHER_PAYMENT':
        totalPaidCents += tx.amountCents;
        break;
      case 'VOUCHER_REVERSAL':
        totalReversedCents += tx.amountCents;
        break;
      case 'INITIAL_ALLOCATION_SET':
        break;
    }
  }

  const totalAvailableAllocationCents =
    initialAllocationCents + additionalFundsCents + transferredInCents - transferredOutCents;
  const totalPaidExpenditureCents = totalPaidCents - totalReversedCents;
  const remainingBalanceCents = totalAvailableAllocationCents - totalPaidExpenditureCents;

  // Contracted commitments & free available balance math (zero double counting)
  const headContracts = (snapshot.contracts ?? []).filter(
    (c) => c.financialYear === financialYear && c.expenditureHeadId === headId
  );
  let totalContractedAmountCents = 0;
  let contractedPaidCents = 0;
  let remainingUnpaidContractedCents = 0;

  for (const c of headContracts) {
    const cs = computeContractSummary(c, snapshot);
    totalContractedAmountCents += cs.effectiveCommittedCents;
    contractedPaidCents += cs.paidCents;
    remainingUnpaidContractedCents += cs.remainingUnpaidCents;
  }

  const uncommittedPaidCents = totalPaidExpenditureCents - contractedPaidCents;
  const freeAvailableBalanceCents =
    totalAvailableAllocationCents - totalPaidExpenditureCents - remainingUnpaidContractedCents;

  return {
    head,
    parentHead,
    financialYear,
    initialAllocationCents,
    additionalFundsCents,
    transferredInCents,
    transferredOutCents,
    totalAvailableAllocationCents,
    totalPaidExpenditureCents,
    remainingBalanceCents,
    totalContractedAmountCents,
    contractedPaidCents,
    remainingUnpaidContractedCents,
    uncommittedPaidCents,
    freeAvailableBalanceCents,
    hasActivity: Boolean(allocation) || hasTx || headContracts.length > 0,
  };
}

export function computeAnnualBudgetSummaries(
  snapshot: BudgetLedgerSnapshot,
  financialYear: string
): BudgetHeadSummary[] {
  const orderedHeads = sortHeadsHierarchically(snapshot.heads);
  return orderedHeads
    .map((h) => computeHeadBudgetSummary(snapshot, financialYear, h.id))
    .filter((s): s is BudgetHeadSummary => s !== null);
}

/**
 * Computes the net recorded expenditure per (financialYear, expenditureHeadId, contractId)
 * for a voucher and appends only immutable delta/reversal transactions so editing/reopening
 * never double-deducts, changing contract links updates contract paid/unpaid totals, and
 * cancelling/reversing restores the exact balance while preserving full history.
 */
export function reconcileVoucherTransactions(
  existingTransactions: BudgetTransaction[],
  voucher: Pick<
    VoucherRecord,
    | 'id'
    | 'voucherNumber'
    | 'voucherDate'
    | 'paidDate'
    | 'financialYear'
    | 'expenditureHeadId'
    | 'contractId'
    | 'paymentStatus'
    | 'contractorName'
  > &
    Partial<Pick<VoucherRecord, 'projectNumber'>>,
  voucherTotalCents: number,
  nowIso: string = new Date().toISOString()
): { transactions: BudgetTransaction[]; changed: boolean } {
  const netByBucket = new Map<string, number>();

  for (const tx of existingTransactions) {
    if (tx.voucherId !== voucher.id) continue;
    if (tx.type !== 'VOUCHER_PAYMENT' && tx.type !== 'VOUCHER_REVERSAL') continue;
    const key = `${tx.financialYear}::${tx.expenditureHeadId}::${tx.contractId ?? ''}`;
    const prev = netByBucket.get(key) ?? 0;
    const next = tx.type === 'VOUCHER_PAYMENT' ? prev + tx.amountCents : prev - tx.amountCents;
    netByBucket.set(key, next);
  }

  const shouldBePaid =
    voucher.paymentStatus === 'paid' &&
    Boolean(voucher.expenditureHeadId) &&
    voucherTotalCents > 0;

  const targetYear = deriveFinancialYear(voucher.voucherDate, voucher.financialYear);
  const targetHeadId = voucher.expenditureHeadId ?? '';
  const targetContractId = voucher.contractId ?? '';
  const targetKey = shouldBePaid ? `${targetYear}::${targetHeadId}::${targetContractId}` : null;
  const effectiveDate = voucher.paidDate || voucher.voucherDate || nowIso.slice(0, 10);

  const appended: BudgetTransaction[] = [];
  let targetAlreadyMatched = false;

  const mkId = (suffix: string) =>
    `btx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${suffix}`;

  for (const [key, currentNet] of netByBucket.entries()) {
    if (currentNet === 0) continue;

    if (targetKey && key === targetKey && currentNet === voucherTotalCents) {
      targetAlreadyMatched = true;
      continue;
    }

    const [bucketYear, bucketHeadId, bucketContractId] = key.split('::');
    const voucherRef = voucher.voucherNumber || voucher.projectNumber || voucher.id;
    if (currentNet > 0) {
      appended.push({
        id: mkId(`rev-${appended.length}`),
        financialYear: bucketYear,
        expenditureHeadId: bucketHeadId,
        type: 'VOUCHER_REVERSAL',
        amountCents: currentNet,
        date: effectiveDate,
        description:
          voucher.paymentStatus === 'cancelled'
            ? `Cancelled / Reversed voucher ${voucherRef}`
            : `Voucher updated / reassigned (${voucherRef})`,
        voucherId: voucher.id,
        voucherNumber: voucher.voucherNumber || undefined,
        contractId: bucketContractId || undefined,
        createdAt: nowIso,
      });
    }
  }

  if (shouldBePaid && !targetAlreadyMatched) {
    const voucherRef = voucher.voucherNumber || voucher.projectNumber || voucher.id;
    appended.push({
      id: mkId(`pay-${appended.length}`),
      financialYear: targetYear,
      expenditureHeadId: targetHeadId,
      type: 'VOUCHER_PAYMENT',
      amountCents: voucherTotalCents,
      date: effectiveDate,
      description: `Paid voucher ${voucherRef}${
        voucher.contractorName ? ` — ${voucher.contractorName}` : ''
      }`,
      voucherId: voucher.id,
      voucherNumber: voucher.voucherNumber || undefined,
      contractId: targetContractId || undefined,
      createdAt: nowIso,
    });
  }

  if (appended.length === 0) {
    return { transactions: existingTransactions, changed: false };
  }

  return {
    transactions: [...existingTransactions, ...appended],
    changed: true,
  };
}
