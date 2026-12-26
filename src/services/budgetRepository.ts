import {
  AnnualBudgetAllocation,
  BudgetLedgerSnapshot,
  BudgetTransaction,
  ContractedProject,
  ContractHistoryAction,
  ContractHistoryEntry,
  ContractStatus,
  ExpenditureHead,
  FundTransferInput,
} from '../types/budget';
import { VoucherRecord } from '../types/voucher';
import { computeContractPaidCents, reconcileVoucherTransactions } from '../utils/budgetLedger';

const STORAGE_KEY_HEADS = 'amc_public35_exp_heads_v1';
const STORAGE_KEY_ALLOCATIONS = 'amc_public35_budget_allocs_v1';
const STORAGE_KEY_TRANSACTIONS = 'amc_public35_budget_txs_v1';
const STORAGE_KEY_CONTRACTS = 'amc_public35_contracts_v1';
const STORAGE_KEY_CONTRACT_HISTORY = 'amc_public35_contract_history_v1';

function asString(val: unknown, fallback = ''): string {
  return typeof val === 'string' ? val : fallback;
}

function asNonNegInt(val: unknown): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n);
}

function asSignedInt(val: unknown): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n);
}

export function normalizeHead(raw: unknown): ExpenditureHead | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = asString(r.id);
  const code = asString(r.code).trim();
  const name = asString(r.name).trim();
  if (!id || !code || !name) return null;
  const now = new Date().toISOString();
  return {
    id,
    code,
    name,
    parentHeadId: typeof r.parentHeadId === 'string' && r.parentHeadId ? r.parentHeadId : null,
    notes: typeof r.notes === 'string' ? r.notes : '',
    isActive: typeof r.isActive === 'boolean' ? r.isActive : true,
    createdAt: asString(r.createdAt, now),
    updatedAt: asString(r.updatedAt, now),
  };
}

export function normalizeAllocation(raw: unknown): AnnualBudgetAllocation | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = asString(r.id);
  const financialYear = asString(r.financialYear).trim();
  const expenditureHeadId = asString(r.expenditureHeadId).trim();
  if (!id || !financialYear || !expenditureHeadId) return null;
  const now = new Date().toISOString();
  return {
    id,
    financialYear,
    expenditureHeadId,
    initialAllocationCents: asNonNegInt(r.initialAllocationCents),
    createdAt: asString(r.createdAt, now),
    updatedAt: asString(r.updatedAt, now),
  };
}

const VALID_TX_TYPES = new Set([
  'INITIAL_ALLOCATION_SET',
  'ADDITIONAL_FUNDS',
  'TRANSFER_OUT',
  'TRANSFER_IN',
  'VOUCHER_PAYMENT',
  'VOUCHER_REVERSAL',
]);

export function normalizeTransaction(raw: unknown): BudgetTransaction | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = asString(r.id);
  const financialYear = asString(r.financialYear).trim();
  const expenditureHeadId = asString(r.expenditureHeadId).trim();
  const type = asString(r.type);
  if (!id || !financialYear || !expenditureHeadId || !VALID_TX_TYPES.has(type)) return null;
  const now = new Date().toISOString();
  return {
    id,
    financialYear,
    expenditureHeadId,
    type: type as BudgetTransaction['type'],
    amountCents: asNonNegInt(r.amountCents),
    date: asString(r.date, now.slice(0, 10)),
    description: asString(r.description),
    voucherId: typeof r.voucherId === 'string' && r.voucherId ? r.voucherId : undefined,
    voucherNumber: typeof r.voucherNumber === 'string' && r.voucherNumber ? r.voucherNumber : undefined,
    contractId: typeof r.contractId === 'string' && r.contractId ? r.contractId : undefined,
    transferId: typeof r.transferId === 'string' && r.transferId ? r.transferId : undefined,
    counterpartyHeadId:
      typeof r.counterpartyHeadId === 'string' && r.counterpartyHeadId
        ? r.counterpartyHeadId
        : undefined,
    createdAt: asString(r.createdAt, now),
  };
}

export function normalizeContract(raw: unknown): ContractedProject | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = asString(r.id);
  const projectName = asString(r.projectName).trim();
  const expenditureHeadId = asString(r.expenditureHeadId).trim();
  const financialYear = asString(r.financialYear).trim();
  if (!id || !projectName || !expenditureHeadId || !financialYear) return null;
  const now = new Date().toISOString();
  const status: ContractStatus =
    r.status === 'completed' || r.status === 'cancelled' || r.status === 'active'
      ? r.status
      : 'active';
  return {
    id,
    projectNumber: asString(r.projectNumber).trim(),
    projectName,
    expenditureHeadId,
    financialYear,
    contractorName: asString(r.contractorName).trim(),
    initialAllocationCents:
      r.initialAllocationCents !== undefined
        ? asNonNegInt(r.initialAllocationCents)
        : asNonNegInt(r.contractAmountCents),
    contractAmountCents: asNonNegInt(r.contractAmountCents),
    contractDate: asString(r.contractDate, now.slice(0, 10)),
    status,
    description: asString(r.description),
    createdAt: asString(r.createdAt, now),
    updatedAt: asString(r.updatedAt, now),
  };
}

const VALID_CONTRACT_ACTIONS = new Set([
  'REGISTERED',
  'AMOUNT_INCREASED',
  'AMOUNT_DECREASED',
  'CANCELLED',
  'REACTIVATED',
  'DETAILS_UPDATED',
]);

export function normalizeContractHistory(raw: unknown): ContractHistoryEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = asString(r.id);
  const contractId = asString(r.contractId).trim();
  const financialYear = asString(r.financialYear).trim();
  const expenditureHeadId = asString(r.expenditureHeadId).trim();
  const actionType = asString(r.actionType);
  if (!id || !contractId || !financialYear || !expenditureHeadId || !VALID_CONTRACT_ACTIONS.has(actionType)) {
    return null;
  }
  const now = new Date().toISOString();
  return {
    id,
    contractId,
    financialYear,
    expenditureHeadId,
    actionType: actionType as ContractHistoryAction,
    previousAmountCents: asNonNegInt(r.previousAmountCents),
    newAmountCents: asNonNegInt(r.newAmountCents),
    deltaCommitmentCents: asSignedInt(r.deltaCommitmentCents),
    date: asString(r.date, now.slice(0, 10)),
    reason: asString(r.reason),
    createdAt: asString(r.createdAt, now),
  };
}

export interface SaveContractInput {
  id?: string;
  projectNumber: string;
  projectName: string;
  expenditureHeadId: string;
  financialYear: string;
  contractorName: string;
  initialAllocationCents?: number;
  contractAmountCents: number;
  contractDate: string;
  status: ContractStatus;
  description: string;
  adjustmentDate?: string;
  adjustmentReason?: string;
}

class LocalStorageBudgetRepository {
  private memorySnapshot: BudgetLedgerSnapshot = {
    heads: [],
    allocations: [],
    transactions: [],
    contracts: [],
    contractHistory: [],
  };

  private readArray<T>(key: string, normalizer: (raw: unknown) => T | null, fallback: T[]): T[] {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return [...fallback];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [...fallback];
      return parsed.map(normalizer).filter((x): x is T => x !== null);
    } catch {
      return [...fallback];
    }
  }

  private writeSnapshot(snapshot: BudgetLedgerSnapshot): void {
    this.memorySnapshot = snapshot;
    try {
      localStorage.setItem(STORAGE_KEY_HEADS, JSON.stringify(snapshot.heads));
      localStorage.setItem(STORAGE_KEY_ALLOCATIONS, JSON.stringify(snapshot.allocations));
      localStorage.setItem(STORAGE_KEY_TRANSACTIONS, JSON.stringify(snapshot.transactions));
      localStorage.setItem(STORAGE_KEY_CONTRACTS, JSON.stringify(snapshot.contracts));
      localStorage.setItem(
        STORAGE_KEY_CONTRACT_HISTORY,
        JSON.stringify(snapshot.contractHistory)
      );
    } catch {
      // Keep in-memory copy if localStorage is unavailable/full
    }
  }

  async getSnapshot(): Promise<BudgetLedgerSnapshot> {
    const heads = this.readArray(STORAGE_KEY_HEADS, normalizeHead, this.memorySnapshot.heads);
    const allocations = this.readArray(
      STORAGE_KEY_ALLOCATIONS,
      normalizeAllocation,
      this.memorySnapshot.allocations
    );
    const transactions = this.readArray(
      STORAGE_KEY_TRANSACTIONS,
      normalizeTransaction,
      this.memorySnapshot.transactions
    );
    const contracts = this.readArray(
      STORAGE_KEY_CONTRACTS,
      normalizeContract,
      this.memorySnapshot.contracts
    );
    const contractHistory = this.readArray(
      STORAGE_KEY_CONTRACT_HISTORY,
      normalizeContractHistory,
      this.memorySnapshot.contractHistory
    );
    const snapshot: BudgetLedgerSnapshot = {
      heads,
      allocations,
      transactions,
      contracts,
      contractHistory,
    };
    this.memorySnapshot = snapshot;
    return snapshot;
  }

  async saveExpenditureHead(input: {
    id?: string;
    code: string;
    name: string;
    parentHeadId?: string | null;
    notes?: string;
  }): Promise<BudgetLedgerSnapshot> {
    const snapshot = await this.getSnapshot();
    const code = input.code.trim();
    const name = input.name.trim();
    const parentHeadId = input.parentHeadId ? input.parentHeadId.trim() : null;
    const notes = (input.notes ?? '').trim();

    if (!code || !name) {
      throw new Error('Expenditure head code and name are required.');
    }

    const duplicateCode = snapshot.heads.find(
      (h) => h.code.toLowerCase() === code.toLowerCase() && h.id !== input.id
    );
    if (duplicateCode) {
      throw new Error(`DUPLICATE_CODE:${duplicateCode.code}`);
    }

    if (input.id && parentHeadId) {
      let cursor: string | null = parentHeadId;
      const visited = new Set<string>([input.id]);
      while (cursor) {
        if (visited.has(cursor)) {
          throw new Error('CIRCULAR_PARENT');
        }
        visited.add(cursor);
        const parent = snapshot.heads.find((h) => h.id === cursor);
        cursor = parent?.parentHeadId ?? null;
      }
    }

    const now = new Date().toISOString();
    let updatedHeads: ExpenditureHead[];

    if (input.id && snapshot.heads.some((h) => h.id === input.id)) {
      updatedHeads = snapshot.heads.map((h) =>
        h.id === input.id
          ? {
              ...h,
              code,
              name,
              parentHeadId,
              notes,
              updatedAt: now,
            }
          : h
      );
    } else {
      const newHead: ExpenditureHead = {
        id: `head-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        code,
        name,
        parentHeadId,
        notes,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };
      updatedHeads = [...snapshot.heads, newHead];
    }

    const nextSnapshot: BudgetLedgerSnapshot = {
      ...snapshot,
      heads: updatedHeads,
    };
    this.writeSnapshot(nextSnapshot);
    return nextSnapshot;
  }

  async toggleExpenditureHeadActive(
    headId: string,
    isActive: boolean
  ): Promise<BudgetLedgerSnapshot> {
    const snapshot = await this.getSnapshot();
    const now = new Date().toISOString();
    const nextSnapshot: BudgetLedgerSnapshot = {
      ...snapshot,
      heads: snapshot.heads.map((h) =>
        h.id === headId ? { ...h, isActive, updatedAt: now } : h
      ),
    };
    this.writeSnapshot(nextSnapshot);
    return nextSnapshot;
  }

  async setInitialAllocation(
    financialYear: string,
    expenditureHeadId: string,
    initialAllocationCents: number,
    date: string = new Date().toISOString().slice(0, 10),
    description: string = ''
  ): Promise<BudgetLedgerSnapshot> {
    const snapshot = await this.getSnapshot();
    const now = new Date().toISOString();
    const safeCents = Math.max(0, Math.round(initialAllocationCents));

    const existingIdx = snapshot.allocations.findIndex(
      (a) => a.financialYear === financialYear && a.expenditureHeadId === expenditureHeadId
    );

    let updatedAllocations: AnnualBudgetAllocation[];
    if (existingIdx >= 0) {
      updatedAllocations = snapshot.allocations.map((a, idx) =>
        idx === existingIdx
          ? { ...a, initialAllocationCents: safeCents, updatedAt: now }
          : a
      );
    } else {
      updatedAllocations = [
        ...snapshot.allocations,
        {
          id: `alloc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          financialYear,
          expenditureHeadId,
          initialAllocationCents: safeCents,
          createdAt: now,
          updatedAt: now,
        },
      ];
    }

    const tx: BudgetTransaction = {
      id: `btx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      financialYear,
      expenditureHeadId,
      type: 'INITIAL_ALLOCATION_SET',
      amountCents: safeCents,
      date,
      description: description.trim() || `Initial annual allocation (${financialYear})`,
      createdAt: now,
    };

    const nextSnapshot: BudgetLedgerSnapshot = {
      ...snapshot,
      allocations: updatedAllocations,
      transactions: [...snapshot.transactions, tx],
    };
    this.writeSnapshot(nextSnapshot);
    return nextSnapshot;
  }

  async addAdditionalFunds(
    financialYear: string,
    expenditureHeadId: string,
    amountCents: number,
    date: string,
    description: string
  ): Promise<BudgetLedgerSnapshot> {
    const snapshot = await this.getSnapshot();
    const safeCents = Math.round(amountCents);
    if (safeCents <= 0) {
      throw new Error('Amount must be greater than 0.');
    }
    const now = new Date().toISOString();
    const tx: BudgetTransaction = {
      id: `btx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      financialYear,
      expenditureHeadId,
      type: 'ADDITIONAL_FUNDS',
      amountCents: safeCents,
      date: date || now.slice(0, 10),
      description: description.trim() || 'Additional budget allocation',
      createdAt: now,
    };

    const nextSnapshot: BudgetLedgerSnapshot = {
      ...snapshot,
      transactions: [...snapshot.transactions, tx],
    };
    this.writeSnapshot(nextSnapshot);
    return nextSnapshot;
  }

  async transferFunds(input: FundTransferInput): Promise<BudgetLedgerSnapshot> {
    const snapshot = await this.getSnapshot();
    const safeCents = Math.round(input.amountCents);
    if (safeCents <= 0) {
      throw new Error('Transfer amount must be greater than 0.');
    }
    if (!input.fromExpenditureHeadId || !input.toExpenditureHeadId) {
      throw new Error('Source and destination expenditure heads are required.');
    }
    if (input.fromExpenditureHeadId === input.toExpenditureHeadId) {
      throw new Error('SAME_HEAD_TRANSFER');
    }

    const now = new Date().toISOString();
    const transferId = `trf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const txDate = input.date || now.slice(0, 10);
    const desc = input.description.trim() || 'Inter-head fund transfer';

    const outTx: BudgetTransaction = {
      id: `btx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-out`,
      financialYear: input.financialYear,
      expenditureHeadId: input.fromExpenditureHeadId,
      type: 'TRANSFER_OUT',
      amountCents: safeCents,
      date: txDate,
      description: desc,
      transferId,
      counterpartyHeadId: input.toExpenditureHeadId,
      createdAt: now,
    };

    const inTx: BudgetTransaction = {
      id: `btx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-in`,
      financialYear: input.financialYear,
      expenditureHeadId: input.toExpenditureHeadId,
      type: 'TRANSFER_IN',
      amountCents: safeCents,
      date: txDate,
      description: desc,
      transferId,
      counterpartyHeadId: input.fromExpenditureHeadId,
      createdAt: now,
    };

    const nextSnapshot: BudgetLedgerSnapshot = {
      ...snapshot,
      transactions: [...snapshot.transactions, outTx, inTx],
    };
    this.writeSnapshot(nextSnapshot);
    return nextSnapshot;
  }

  async saveContract(input: SaveContractInput): Promise<BudgetLedgerSnapshot> {
    const snapshot = await this.getSnapshot();
    const projectName = input.projectName.trim();
    const projectNumber = input.projectNumber.trim();
    const contractorName = input.contractorName.trim();
    const expenditureHeadId = input.expenditureHeadId.trim();
    const financialYear = input.financialYear.trim();
    const safeCents = Math.max(0, Math.round(input.contractAmountCents));

    if (!projectName || !expenditureHeadId || !financialYear || safeCents <= 0) {
      throw new Error('Project name, expenditure head, financial year, and positive amount are required.');
    }

    const now = new Date().toISOString();
    const effectiveDate = input.adjustmentDate || input.contractDate || now.slice(0, 10);

    const existing = input.id
      ? snapshot.contracts.find((c) => c.id === input.id)
      : undefined;

    const initialAllocCents =
      input.initialAllocationCents !== undefined && input.initialAllocationCents > 0
        ? Math.round(input.initialAllocationCents)
        : safeCents;

    if (!existing) {
      const contractId = `cnt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const created: ContractedProject = {
        id: contractId,
        projectNumber,
        projectName,
        expenditureHeadId,
        financialYear,
        contractorName,
        initialAllocationCents: initialAllocCents,
        contractAmountCents: safeCents,
        contractDate: input.contractDate || now.slice(0, 10),
        status: input.status === 'cancelled' ? 'cancelled' : input.status,
        description: input.description.trim(),
        createdAt: now,
        updatedAt: now,
      };
      const initialCommitment = created.status === 'cancelled' ? 0 : safeCents;
      const historyEntry: ContractHistoryEntry = {
        id: `ch-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        contractId,
        financialYear,
        expenditureHeadId,
        actionType: created.status === 'cancelled' ? 'CANCELLED' : 'REGISTERED',
        previousAmountCents: 0,
        newAmountCents: safeCents,
        deltaCommitmentCents: initialCommitment,
        date: effectiveDate,
        reason:
          (input.adjustmentReason ?? '').trim() ||
          `Contract registered (${projectNumber || projectName})`,
        createdAt: now,
      };

      const nextSnapshot: BudgetLedgerSnapshot = {
        ...snapshot,
        contracts: [...snapshot.contracts, created],
        contractHistory: [...snapshot.contractHistory, historyEntry],
      };
      this.writeSnapshot(nextSnapshot);
      return nextSnapshot;
    }

    const paidOnOldBucket = computeContractPaidCents(snapshot.transactions, existing);
    const prevUnpaid =
      existing.status === 'cancelled'
        ? 0
        : Math.max(0, existing.contractAmountCents - paidOnOldBucket);

    const updated: ContractedProject = {
      ...existing,
      projectNumber,
      projectName,
      expenditureHeadId,
      financialYear,
      contractorName,
      contractAmountCents: safeCents,
      contractDate: input.contractDate || existing.contractDate,
      status: input.status,
      description: input.description.trim(),
      updatedAt: now,
    };

    const paidOnNewBucket = computeContractPaidCents(snapshot.transactions, updated);
    const nextUnpaid =
      updated.status === 'cancelled'
        ? 0
        : Math.max(0, updated.contractAmountCents - paidOnNewBucket);

    let actionType: ContractHistoryAction = 'DETAILS_UPDATED';
    if (existing.status !== 'cancelled' && updated.status === 'cancelled') {
      actionType = 'CANCELLED';
    } else if (existing.status === 'cancelled' && updated.status !== 'cancelled') {
      actionType = 'REACTIVATED';
    } else if (updated.contractAmountCents > existing.contractAmountCents) {
      actionType = 'AMOUNT_INCREASED';
    } else if (updated.contractAmountCents < existing.contractAmountCents) {
      actionType = 'AMOUNT_DECREASED';
    }

    const deltaCommitmentCents =
      existing.expenditureHeadId === updated.expenditureHeadId &&
      existing.financialYear === updated.financialYear
        ? nextUnpaid - prevUnpaid
        : nextUnpaid;

    const historyEntry: ContractHistoryEntry = {
      id: `ch-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      contractId: updated.id,
      financialYear: updated.financialYear,
      expenditureHeadId: updated.expenditureHeadId,
      actionType,
      previousAmountCents: existing.contractAmountCents,
      newAmountCents: updated.contractAmountCents,
      deltaCommitmentCents,
      date: effectiveDate,
      reason:
        (input.adjustmentReason ?? '').trim() ||
        (actionType === 'CANCELLED'
          ? 'Contract cancelled; remaining unpaid commitment released'
          : actionType === 'AMOUNT_INCREASED'
            ? 'Contract amount increased'
            : actionType === 'AMOUNT_DECREASED'
              ? 'Contract amount reduced; difference released'
              : 'Contract details updated'),
      createdAt: now,
    };

    const nextSnapshot: BudgetLedgerSnapshot = {
      ...snapshot,
      contracts: snapshot.contracts.map((c) => (c.id === updated.id ? updated : c)),
      contractHistory: [...snapshot.contractHistory, historyEntry],
    };
    this.writeSnapshot(nextSnapshot);
    return nextSnapshot;
  }

  async cancelContract(
    contractId: string,
    date: string,
    reason: string
  ): Promise<BudgetLedgerSnapshot> {
    const snapshot = await this.getSnapshot();
    const existing = snapshot.contracts.find((c) => c.id === contractId);
    if (!existing || existing.status === 'cancelled') {
      return snapshot;
    }
    return this.saveContract({
      id: existing.id,
      projectNumber: existing.projectNumber,
      projectName: existing.projectName,
      expenditureHeadId: existing.expenditureHeadId,
      financialYear: existing.financialYear,
      contractorName: existing.contractorName,
      contractAmountCents: existing.contractAmountCents,
      contractDate: existing.contractDate,
      status: 'cancelled',
      description: existing.description,
      adjustmentDate: date || new Date().toISOString().slice(0, 10),
      adjustmentReason: reason.trim() || 'Contract cancelled',
    });
  }

  async syncVoucherWithBudget(
    voucher: VoucherRecord,
    voucherTotalCents: number
  ): Promise<BudgetLedgerSnapshot> {
    const snapshot = await this.getSnapshot();
    const { transactions, changed } = reconcileVoucherTransactions(
      snapshot.transactions,
      voucher,
      voucherTotalCents
    );
    if (!changed) {
      return snapshot;
    }
    const nextSnapshot: BudgetLedgerSnapshot = {
      ...snapshot,
      transactions,
    };
    this.writeSnapshot(nextSnapshot);
    return nextSnapshot;
  }
}

function readLocalArrayReadOnly<T>(
  key: string,
  normalizer: (raw: unknown) => T | null
): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizer).filter((item): item is T => item !== null);
  } catch {
    return [];
  }
}

/**
 * Strictly read-only inspection of all localStorage budget stores.
 * Never mutates, writes, or clears localStorage.
 */
export function readLocalBudgetBackupData(): BudgetLedgerSnapshot {
  return {
    heads: readLocalArrayReadOnly(STORAGE_KEY_HEADS, normalizeHead),
    allocations: readLocalArrayReadOnly(STORAGE_KEY_ALLOCATIONS, normalizeAllocation),
    transactions: readLocalArrayReadOnly(STORAGE_KEY_TRANSACTIONS, normalizeTransaction),
    contracts: readLocalArrayReadOnly(STORAGE_KEY_CONTRACTS, normalizeContract),
    contractHistory: readLocalArrayReadOnly(
      STORAGE_KEY_CONTRACT_HISTORY,
      normalizeContractHistory
    ),
  };
}

export const budgetRepository = new LocalStorageBudgetRepository();
