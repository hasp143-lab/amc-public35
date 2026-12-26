import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore/lite';
import { AUTHORIZED_UID } from '../config/authConfig';
import { db } from '../firebase';
import {
  AnnualBudgetAllocation,
  BudgetLedgerSnapshot,
  BudgetTransaction,
  ContractedProject,
  ContractHistoryAction,
  ContractHistoryEntry,
  ExpenditureHead,
  FundTransferInput,
} from '../types/budget';
import { VoucherRecord } from '../types/voucher';
import { computeContractPaidCents, reconcileVoucherTransactions } from '../utils/budgetLedger';
import { handleFirestoreError, OperationType } from '../utils/firestoreErrors';
import { chunkOperationsForFirestore } from '../utils/migrationUtils';
import {
  normalizeAllocation,
  normalizeContract,
  normalizeContractHistory,
  normalizeHead,
  normalizeTransaction,
  SaveContractInput,
} from './budgetRepository';
import {
  isFirestoreOfflineError,
  RestBatchWrite,
  restCommitWrites,
  restListOwnedDocuments,
} from './firestoreRestFallback';
import { requireAuthorizedUid, stripUndefinedDeep } from './firestoreVoucherRepository';

const COL_HEADS = 'expenditureHeads';
const COL_ALLOCATIONS = 'annualAllocations';
const COL_TRANSACTIONS = 'budgetTransactions';
const COL_CONTRACTS = 'contractedProjects';
const COL_CONTRACT_HISTORY = 'contractHistory';

class FirestoreBudgetRepository {
  private mutationQueue: Promise<unknown> = Promise.resolve();

  /**
   * Serializes same-session budget mutations so rapid clicks or concurrent
   * voucher saves cannot read stale ledger snapshots and double-deduct funds.
   * Note: Multi-device strict locking requires server transactions in the central DMS.
   */
  private runSerialized<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.mutationQueue.then(fn, fn);
    this.mutationQueue = result.catch(() => undefined);
    return result;
  }

  async getSnapshot(): Promise<BudgetLedgerSnapshot> {
    requireAuthorizedUid(OperationType.LIST, 'budget');
    const targetOwnerId = AUTHORIZED_UID;
    const buildSnapshotFromRaw = (
      rawHeads: Array<{ id: string; data: Record<string, unknown> }>,
      rawAlloc: Array<{ id: string; data: Record<string, unknown> }>,
      rawTx: Array<{ id: string; data: Record<string, unknown> }>,
      rawContracts: Array<{ id: string; data: Record<string, unknown> }>,
      rawHistory: Array<{ id: string; data: Record<string, unknown> }>
    ): BudgetLedgerSnapshot => {
      const heads = rawHeads
        .map((d) => normalizeHead({ ...d.data, id: d.id }))
        .filter((x): x is ExpenditureHead => x !== null);

      const allocations = rawAlloc
        .map((d) => normalizeAllocation({ ...d.data, id: d.id }))
        .filter((x): x is AnnualBudgetAllocation => x !== null);

      const transactions = rawTx
        .map((d) => normalizeTransaction({ ...d.data, id: d.id }))
        .filter((x): x is BudgetTransaction => x !== null)
        .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));

      const contracts = rawContracts
        .map((d) => normalizeContract({ ...d.data, id: d.id }))
        .filter((x): x is ContractedProject => x !== null);

      const contractHistory = rawHistory
        .map((d) => normalizeContractHistory({ ...d.data, id: d.id }))
        .filter((x): x is ContractHistoryEntry => x !== null)
        .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));

      return {
        heads,
        allocations,
        transactions,
        contracts,
        contractHistory,
      };
    };

    const loadViaRest = async () => {
      const [rawHeads, rawAlloc, rawTx, rawContracts, rawHistory] = await Promise.all([
        restListOwnedDocuments(COL_HEADS, targetOwnerId, 5000),
        restListOwnedDocuments(COL_ALLOCATIONS, targetOwnerId, 5000),
        restListOwnedDocuments(COL_TRANSACTIONS, targetOwnerId, 10000),
        restListOwnedDocuments(COL_CONTRACTS, targetOwnerId, 5000),
        restListOwnedDocuments(COL_CONTRACT_HISTORY, targetOwnerId, 10000),
      ]);
      return buildSnapshotFromRaw(rawHeads, rawAlloc, rawTx, rawContracts, rawHistory);
    };

    try {
      const [headsSnap, allocSnap, txSnap, contractsSnap, historySnap] = await Promise.all([
        getDocs(query(collection(db, COL_HEADS), where('ownerId', '==', targetOwnerId), limit(5000))),
        getDocs(query(collection(db, COL_ALLOCATIONS), where('ownerId', '==', targetOwnerId), limit(5000))),
        getDocs(query(collection(db, COL_TRANSACTIONS), where('ownerId', '==', targetOwnerId), limit(10000))),
        getDocs(query(collection(db, COL_CONTRACTS), where('ownerId', '==', targetOwnerId), limit(5000))),
        getDocs(query(collection(db, COL_CONTRACT_HISTORY), where('ownerId', '==', targetOwnerId), limit(10000))),
      ]);

      return buildSnapshotFromRaw(
        headsSnap.docs.map((d) => ({ id: d.id, data: d.data() })),
        allocSnap.docs.map((d) => ({ id: d.id, data: d.data() })),
        txSnap.docs.map((d) => ({ id: d.id, data: d.data() })),
        contractsSnap.docs.map((d) => ({ id: d.id, data: d.data() })),
        historySnap.docs.map((d) => ({ id: d.id, data: d.data() }))
      );
    } catch (error) {
      if (isFirestoreOfflineError(error)) {
        try {
          return await loadViaRest();
        } catch (restError) {
          handleFirestoreError(restError, OperationType.LIST, 'budget');
        }
      }
      handleFirestoreError(error, OperationType.LIST, 'budget');
    }
  }

  async saveExpenditureHead(input: {
    id?: string;
    code: string;
    name: string;
    parentHeadId?: string | null;
    notes?: string;
  }): Promise<BudgetLedgerSnapshot> {
    const uid = requireAuthorizedUid(OperationType.WRITE, COL_HEADS);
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
    const existing = input.id ? snapshot.heads.find((h) => h.id === input.id) : undefined;

    const restWrites: RestBatchWrite[] = [];

    try {
      const batch = writeBatch(db);
      let updatedHeads: ExpenditureHead[];

      if (existing) {
        const ref = doc(db, COL_HEADS, existing.id);
        const updateFields = {
          code,
          name,
          parentHeadId,
          notes,
          updatedAt: now,
        };
        batch.update(ref, {
          ...updateFields,
          updatedAtServer: serverTimestamp(),
        });
        restWrites.push({
          kind: 'update',
          collectionName: COL_HEADS,
          docId: existing.id,
          data: updateFields,
          updateFieldPaths: Object.keys(updateFields),
        });
        updatedHeads = snapshot.heads.map((h) =>
          h.id === existing.id
            ? { ...h, code, name, parentHeadId, notes, updatedAt: now }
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
        const ref = doc(db, COL_HEADS, newHead.id);
        const createData = {
          ...stripUndefinedDeep({ ...newHead }),
          ownerId: uid,
        };
        batch.set(ref, {
          ...createData,
          createdAtServer: serverTimestamp(),
          updatedAtServer: serverTimestamp(),
        });
        restWrites.push({
          kind: 'create',
          collectionName: COL_HEADS,
          docId: newHead.id,
          data: createData,
        });
        updatedHeads = [...snapshot.heads, newHead];
      }

      try {
        await batch.commit();
      } catch (commitError) {
        if (isFirestoreOfflineError(commitError)) {
          await restCommitWrites(restWrites);
        } else {
          throw commitError;
        }
      }
      return {
        ...snapshot,
        heads: updatedHeads,
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, COL_HEADS);
    }
  }

  async toggleExpenditureHeadActive(
    headId: string,
    isActive: boolean
  ): Promise<BudgetLedgerSnapshot> {
    const path = `${COL_HEADS}/${headId}`;
    requireAuthorizedUid(OperationType.UPDATE, path);
    const snapshot = await this.getSnapshot();
    const now = new Date().toISOString();

    try {
      const batch = writeBatch(db);
      const updateFields = {
        isActive,
        updatedAt: now,
      };
      batch.update(doc(db, COL_HEADS, headId), {
        ...updateFields,
        updatedAtServer: serverTimestamp(),
      });
      try {
        await batch.commit();
      } catch (commitError) {
        if (isFirestoreOfflineError(commitError)) {
          await restCommitWrites([
            {
              kind: 'update',
              collectionName: COL_HEADS,
              docId: headId,
              data: updateFields,
              updateFieldPaths: Object.keys(updateFields),
            },
          ]);
        } else {
          throw commitError;
        }
      }

      return {
        ...snapshot,
        heads: snapshot.heads.map((h) =>
          h.id === headId ? { ...h, isActive, updatedAt: now } : h
        ),
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  async setInitialAllocation(
    financialYear: string,
    expenditureHeadId: string,
    initialAllocationCents: number,
    date: string = new Date().toISOString().slice(0, 10),
    description: string = ''
  ): Promise<BudgetLedgerSnapshot> {
    const uid = requireAuthorizedUid(OperationType.WRITE, COL_ALLOCATIONS);
    const snapshot = await this.getSnapshot();
    const now = new Date().toISOString();
    const safeCents = Math.max(0, Math.round(initialAllocationCents));

    const existingAlloc = snapshot.allocations.find(
      (a) => a.financialYear === financialYear && a.expenditureHeadId === expenditureHeadId
    );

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

    try {
      const batch = writeBatch(db);
      const restWrites: RestBatchWrite[] = [];
      let updatedAllocations: AnnualBudgetAllocation[];

      if (existingAlloc) {
        const updateFields = {
          initialAllocationCents: safeCents,
          updatedAt: now,
        };
        batch.update(doc(db, COL_ALLOCATIONS, existingAlloc.id), {
          ...updateFields,
          updatedAtServer: serverTimestamp(),
        });
        restWrites.push({
          kind: 'update',
          collectionName: COL_ALLOCATIONS,
          docId: existingAlloc.id,
          data: updateFields,
          updateFieldPaths: Object.keys(updateFields),
        });
        updatedAllocations = snapshot.allocations.map((a) =>
          a.id === existingAlloc.id
            ? { ...a, initialAllocationCents: safeCents, updatedAt: now }
            : a
        );
      } else {
        const createdAlloc: AnnualBudgetAllocation = {
          id: `alloc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          financialYear,
          expenditureHeadId,
          initialAllocationCents: safeCents,
          createdAt: now,
          updatedAt: now,
        };
        const allocData = {
          ...createdAlloc,
          ownerId: uid,
        };
        batch.set(doc(db, COL_ALLOCATIONS, createdAlloc.id), {
          ...allocData,
          createdAtServer: serverTimestamp(),
          updatedAtServer: serverTimestamp(),
        });
        restWrites.push({
          kind: 'create',
          collectionName: COL_ALLOCATIONS,
          docId: createdAlloc.id,
          data: allocData,
        });
        updatedAllocations = [...snapshot.allocations, createdAlloc];
      }

      const txData = {
        ...stripUndefinedDeep({ ...tx }),
        ownerId: uid,
      };
      batch.set(doc(db, COL_TRANSACTIONS, tx.id), {
        ...txData,
        createdAtServer: serverTimestamp(),
        updatedAtServer: serverTimestamp(),
      });
      restWrites.push({
        kind: 'create',
        collectionName: COL_TRANSACTIONS,
        docId: tx.id,
        data: txData,
      });

      try {
        await batch.commit();
      } catch (commitError) {
        if (isFirestoreOfflineError(commitError)) {
          await restCommitWrites(restWrites);
        } else {
          throw commitError;
        }
      }
      return {
        ...snapshot,
        allocations: updatedAllocations,
        transactions: [...snapshot.transactions, tx],
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, COL_ALLOCATIONS);
    }
  }

  async addAdditionalFunds(
    financialYear: string,
    expenditureHeadId: string,
    amountCents: number,
    date: string,
    description: string
  ): Promise<BudgetLedgerSnapshot> {
    const uid = requireAuthorizedUid(OperationType.CREATE, COL_TRANSACTIONS);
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

    try {
      const txData = {
        ...stripUndefinedDeep({ ...tx }),
        ownerId: uid,
      };
      const batch = writeBatch(db);
      batch.set(doc(db, COL_TRANSACTIONS, tx.id), {
        ...txData,
        createdAtServer: serverTimestamp(),
        updatedAtServer: serverTimestamp(),
      });
      try {
        await batch.commit();
      } catch (commitError) {
        if (isFirestoreOfflineError(commitError)) {
          await restCommitWrites([
            {
              kind: 'create',
              collectionName: COL_TRANSACTIONS,
              docId: tx.id,
              data: txData,
            },
          ]);
        } else {
          throw commitError;
        }
      }
      return {
        ...snapshot,
        transactions: [...snapshot.transactions, tx],
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `${COL_TRANSACTIONS}/${tx.id}`);
    }
  }

  async transferFunds(input: FundTransferInput): Promise<BudgetLedgerSnapshot> {
    return this.runSerialized(async () => {
    const uid = requireAuthorizedUid(OperationType.CREATE, COL_TRANSACTIONS);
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

    try {
      const batch = writeBatch(db);
      const restWrites: RestBatchWrite[] = [];
      for (const tx of [outTx, inTx]) {
        const txData = {
          ...stripUndefinedDeep({ ...tx }),
          ownerId: uid,
        };
        batch.set(doc(db, COL_TRANSACTIONS, tx.id), {
          ...txData,
          createdAtServer: serverTimestamp(),
          updatedAtServer: serverTimestamp(),
        });
        restWrites.push({
          kind: 'create',
          collectionName: COL_TRANSACTIONS,
          docId: tx.id,
          data: txData,
        });
      }
      try {
        await batch.commit();
      } catch (commitError) {
        if (isFirestoreOfflineError(commitError)) {
          await restCommitWrites(restWrites);
        } else {
          throw commitError;
        }
      }
      return {
        ...snapshot,
        transactions: [...snapshot.transactions, outTx, inTx],
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, COL_TRANSACTIONS);
    }
    });
  }

  async saveContract(input: SaveContractInput): Promise<BudgetLedgerSnapshot> {
    const uid = requireAuthorizedUid(OperationType.WRITE, COL_CONTRACTS);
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

    try {
      const batch = writeBatch(db);

      if (!existing) {
        const contractId = `cnt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const created: ContractedProject = {
          id: contractId,
          projectNumber,
          projectName,
          expenditureHeadId,
          financialYear,
          contractorName,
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

        batch.set(doc(db, COL_CONTRACTS, created.id), {
          ...created,
          ownerId: uid,
          createdAtServer: serverTimestamp(),
          updatedAtServer: serverTimestamp(),
        });
        batch.set(doc(db, COL_CONTRACT_HISTORY, historyEntry.id), {
          ...historyEntry,
          ownerId: uid,
          createdAtServer: serverTimestamp(),
          updatedAtServer: serverTimestamp(),
        });
        try {
          await batch.commit();
        } catch (commitError) {
          if (isFirestoreOfflineError(commitError)) {
            await restCommitWrites([
              {
                kind: 'create',
                collectionName: COL_CONTRACTS,
                docId: created.id,
                data: { ...created, ownerId: uid },
              },
              {
                kind: 'create',
                collectionName: COL_CONTRACT_HISTORY,
                docId: historyEntry.id,
                data: { ...historyEntry, ownerId: uid },
              },
            ]);
          } else {
            throw commitError;
          }
        }

        return {
          ...snapshot,
          contracts: [...snapshot.contracts, created],
          contractHistory: [...snapshot.contractHistory, historyEntry],
        };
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

      const updateContractFields = {
        projectNumber: updated.projectNumber,
        projectName: updated.projectName,
        expenditureHeadId: updated.expenditureHeadId,
        financialYear: updated.financialYear,
        contractorName: updated.contractorName,
        contractAmountCents: updated.contractAmountCents,
        contractDate: updated.contractDate,
        status: updated.status,
        description: updated.description,
        updatedAt: now,
      };

      batch.update(doc(db, COL_CONTRACTS, updated.id), {
        ...updateContractFields,
        updatedAtServer: serverTimestamp(),
      });
      batch.set(doc(db, COL_CONTRACT_HISTORY, historyEntry.id), {
        ...historyEntry,
        ownerId: uid,
        createdAtServer: serverTimestamp(),
        updatedAtServer: serverTimestamp(),
      });
      try {
        await batch.commit();
      } catch (commitError) {
        if (isFirestoreOfflineError(commitError)) {
          await restCommitWrites([
            {
              kind: 'update',
              collectionName: COL_CONTRACTS,
              docId: updated.id,
              data: updateContractFields,
              updateFieldPaths: Object.keys(updateContractFields),
            },
            {
              kind: 'create',
              collectionName: COL_CONTRACT_HISTORY,
              docId: historyEntry.id,
              data: { ...historyEntry, ownerId: uid },
            },
          ]);
        } else {
          throw commitError;
        }
      }

      return {
        ...snapshot,
        contracts: snapshot.contracts.map((c) => (c.id === updated.id ? updated : c)),
        contractHistory: [...snapshot.contractHistory, historyEntry],
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, COL_CONTRACTS);
    }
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
    return this.runSerialized(async () => {
    const uid = requireAuthorizedUid(OperationType.CREATE, COL_TRANSACTIONS);
    const snapshot = await this.getSnapshot();
    const { transactions, changed } = reconcileVoucherTransactions(
      snapshot.transactions,
      voucher,
      voucherTotalCents
    );
    if (!changed) {
      return snapshot;
    }

    const appendedTransactions = transactions.slice(snapshot.transactions.length);
    try {
      const chunks = chunkOperationsForFirestore(appendedTransactions);
      let useRest = false;
      for (const chunk of chunks) {
        if (!useRest) {
          const batch = writeBatch(db);
          for (const tx of chunk) {
            batch.set(doc(db, COL_TRANSACTIONS, tx.id), {
              ...stripUndefinedDeep({ ...tx }),
              ownerId: uid,
              createdAtServer: serverTimestamp(),
              updatedAtServer: serverTimestamp(),
            });
          }
          try {
            await batch.commit();
            continue;
          } catch (commitError) {
            if (!isFirestoreOfflineError(commitError)) {
              throw commitError;
            }
            useRest = true;
          }
        }
        await restCommitWrites(
          chunk.map((tx) => ({
            kind: 'create',
            collectionName: COL_TRANSACTIONS,
            docId: tx.id,
            data: {
              ...stripUndefinedDeep({ ...tx }),
              ownerId: uid,
            },
          }))
        );
      }
      return {
        ...snapshot,
        transactions,
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, COL_TRANSACTIONS);
    }
    });
  }
}

export const firestoreBudgetRepository = new FirestoreBudgetRepository();
