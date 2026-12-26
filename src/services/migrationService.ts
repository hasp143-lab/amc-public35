import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore/lite';
import { db } from '../firebase';
import {
  AnnualBudgetAllocation,
  BudgetTransaction,
  ContractedProject,
  ContractHistoryEntry,
  ExpenditureHead,
} from '../types/budget';
import { General35LayoutConfig, VoucherRecord } from '../types/voucher';
import { handleFirestoreError, OperationType } from '../utils/firestoreErrors';
import {
  BackupCounts,
  canonicalDeepEqual,
  chunkOperationsForFirestore,
  computeBackupCounts,
  excludeDemoVouchers,
  LocalBackupSnapshot,
  MigrationVerificationReport,
  SAFE_FIRESTORE_BATCH_BYTES,
  SAFE_FIRESTORE_BATCH_LIMIT,
  selectMissingMigrationItems,
  verifyCategoryRecords,
} from '../utils/migrationUtils';
import {
  normalizeAllocation,
  normalizeContract,
  normalizeContractHistory,
  normalizeHead,
  normalizeTransaction,
  readLocalBudgetBackupData,
} from './budgetRepository';
import {
  isFirestoreOfflineError,
  restCommitWrites,
  restGetDocument,
  restListOwnedDocuments,
  restUpsertDocument,
} from './firestoreRestFallback';
import { requireAuthorizedUid, stripUndefinedDeep } from './firestoreVoucherRepository';
import { normalizeLayoutConfig, normalizeVoucherRecord, readLocalVoucherBackupData } from './voucherRepository';

export interface MigrationInspectionResult {
  snapshot: LocalBackupSnapshot;
  hasAnyLocalData: boolean;
  excludedDemoVoucherCount: number;
}

export interface MigrationProgress {
  completedBatches: number;
  totalBatches: number;
  migratedCount: number;
  totalPendingCount: number;
  skippedExistingCount: number;
}

export interface CloudMigrationMetadata {
  id: 'migration';
  status: 'completed';
  migratedCount: number;
  excludedDemoCount: number;
  verifiedAt: string;
}

export interface MigrationExecutionResult {
  migratedCount: number;
  skippedExistingCount: number;
  totalBatches: number;
  verification: MigrationVerificationReport;
  metadata?: CloudMigrationMetadata;
}

type MigrationOperation = {
  collectionName: string;
  docId: string;
  payload: Record<string, unknown>;
};

const COLLECTIONS = {
  vouchers: 'vouchers',
  layoutConfigs: 'layoutConfigs',
  expenditureHeads: 'expenditureHeads',
  annualAllocations: 'annualAllocations',
  budgetTransactions: 'budgetTransactions',
  contractedProjects: 'contractedProjects',
  contractHistory: 'contractHistory',
} as const;

const APP_METADATA_COLLECTION = 'appMetadata';
const MIGRATION_METADATA_DOC_ID = 'migration';

/**
 * Reads all existing browser localStorage records read-only without modifying or deleting anything.
 * Sample/demo vouchers (isDemo === true) are excluded so they are never migrated to Cloud Firestore.
 */
export function inspectLocalStorageBackup(): MigrationInspectionResult {
  const voucherBackup = readLocalVoucherBackupData();
  const { nonDemoVouchers, excludedDemoCount } = excludeDemoVouchers(voucherBackup.vouchers);
  const budgetBackup = readLocalBudgetBackupData();
  const counts = computeBackupCounts(
    nonDemoVouchers,
    voucherBackup.layoutConfig,
    budgetBackup
  );

  const snapshot: LocalBackupSnapshot = {
    exportedAt: new Date().toISOString(),
    source: 'browser_localStorage',
    vouchers: nonDemoVouchers,
    layoutConfig: voucherBackup.layoutConfig,
    budget: budgetBackup,
    counts,
  };

  return {
    snapshot,
    hasAnyLocalData: counts.total > 0,
    excludedDemoVoucherCount: excludedDemoCount,
  };
}

/**
 * Generates and downloads a full JSON backup of all localStorage records prior to migration.
 */
export function downloadFullJsonBackup(snapshot: LocalBackupSnapshot): void {
  const jsonContent = JSON.stringify(snapshot, null, 2);
  const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  anchor.href = url;
  anchor.download = `amc_public35_backup_${stamp}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

async function fetchExistingCloudIds(collectionName: string, uid: string): Promise<Set<string>> {
  try {
    const snap = await getDocs(
      query(collection(db, collectionName), where('ownerId', '==', uid), limit(10000))
    );
    return new Set(snap.docs.map((d) => d.id));
  } catch (error) {
    if (isFirestoreOfflineError(error)) {
      const restDocs = await restListOwnedDocuments(collectionName, uid, 10000);
      return new Set(restDocs.map((d) => d.id));
    }
    throw error;
  }
}

function buildPendingOperations(
  snapshot: LocalBackupSnapshot,
  uid: string,
  existingByCol: Record<keyof typeof COLLECTIONS, Set<string>>
): { operations: MigrationOperation[]; skippedExistingCount: number } {
  const operations: MigrationOperation[] = [];
  let skippedExistingCount = 0;

  const voucherSelection = selectMissingMigrationItems(
    snapshot.vouchers,
    existingByCol.vouchers
  );
  skippedExistingCount += voucherSelection.skippedExistingCount;
  for (const v of voucherSelection.pending) {
    operations.push({
      collectionName: COLLECTIONS.vouchers,
      docId: v.id,
      payload: {
        ...stripUndefinedDeep({ ...v }),
        ownerId: uid,
      },
    });
  }

  if (snapshot.layoutConfig) {
    if (existingByCol.layoutConfigs.has('default')) {
      skippedExistingCount += 1;
    } else {
      operations.push({
        collectionName: COLLECTIONS.layoutConfigs,
        docId: 'default',
        payload: {
          ...stripUndefinedDeep({ ...snapshot.layoutConfig }),
          ownerId: uid,
        },
      });
    }
  }

  const headSelection = selectMissingMigrationItems(
    snapshot.budget.heads,
    existingByCol.expenditureHeads
  );
  skippedExistingCount += headSelection.skippedExistingCount;
  for (const h of headSelection.pending) {
    operations.push({
      collectionName: COLLECTIONS.expenditureHeads,
      docId: h.id,
      payload: {
        ...stripUndefinedDeep({ ...h }),
        ownerId: uid,
      },
    });
  }

  const allocSelection = selectMissingMigrationItems(
    snapshot.budget.allocations,
    existingByCol.annualAllocations
  );
  skippedExistingCount += allocSelection.skippedExistingCount;
  for (const a of allocSelection.pending) {
    operations.push({
      collectionName: COLLECTIONS.annualAllocations,
      docId: a.id,
      payload: {
        ...stripUndefinedDeep({ ...a }),
        ownerId: uid,
      },
    });
  }

  const txSelection = selectMissingMigrationItems(
    snapshot.budget.transactions,
    existingByCol.budgetTransactions
  );
  skippedExistingCount += txSelection.skippedExistingCount;
  for (const tx of txSelection.pending) {
    operations.push({
      collectionName: COLLECTIONS.budgetTransactions,
      docId: tx.id,
      payload: {
        ...stripUndefinedDeep({ ...tx }),
        ownerId: uid,
      },
    });
  }

  const contractSelection = selectMissingMigrationItems(
    snapshot.budget.contracts,
    existingByCol.contractedProjects
  );
  skippedExistingCount += contractSelection.skippedExistingCount;
  for (const c of contractSelection.pending) {
    operations.push({
      collectionName: COLLECTIONS.contractedProjects,
      docId: c.id,
      payload: {
        ...stripUndefinedDeep({ ...c }),
        ownerId: uid,
      },
    });
  }

  const historySelection = selectMissingMigrationItems(
    snapshot.budget.contractHistory,
    existingByCol.contractHistory
  );
  skippedExistingCount += historySelection.skippedExistingCount;
  for (const ch of historySelection.pending) {
    operations.push({
      collectionName: COLLECTIONS.contractHistory,
      docId: ch.id,
      payload: {
        ...stripUndefinedDeep({ ...ch }),
        ownerId: uid,
      },
    });
  }

  return { operations, skippedExistingCount };
}

/**
 * Queries Firestore back and verifies counts, document IDs, and deep record content
 * against the original localStorage backup. Never modifies localStorage.
 */
export async function verifyFirestoreMigration(
  snapshot: LocalBackupSnapshot,
  preExistingIds?: Partial<Record<keyof Omit<BackupCounts, 'total'>, Set<string>>>
): Promise<MigrationVerificationReport> {
  const uid = requireAuthorizedUid(OperationType.LIST, 'migration_verify');

  try {
    const listColRaw = async (collectionName: string): Promise<Array<{ id: string; data: Record<string, unknown> }>> => {
      try {
        const snap = await getDocs(
          query(collection(db, collectionName), where('ownerId', '==', uid), limit(10000))
        );
        return snap.docs.map((d) => ({ id: d.id, data: d.data() }));
      } catch (err) {
        if (isFirestoreOfflineError(err)) {
          return await restListOwnedDocuments(collectionName, uid, 10000);
        }
        throw err;
      }
    };

    const getLayoutRaw = async (): Promise<Record<string, unknown> | null> => {
      try {
        const snap = await getDoc(doc(db, COLLECTIONS.layoutConfigs, 'default'));
        return snap.exists() ? snap.data() : null;
      } catch (err) {
        if (isFirestoreOfflineError(err)) {
          return await restGetDocument(COLLECTIONS.layoutConfigs, 'default');
        }
        throw err;
      }
    };

    const [
      vouchersRaw,
      layoutRaw,
      headsRaw,
      allocRaw,
      txRaw,
      contractsRaw,
      historyRaw,
    ] = await Promise.all([
      listColRaw(COLLECTIONS.vouchers),
      getLayoutRaw(),
      listColRaw(COLLECTIONS.expenditureHeads),
      listColRaw(COLLECTIONS.annualAllocations),
      listColRaw(COLLECTIONS.budgetTransactions),
      listColRaw(COLLECTIONS.contractedProjects),
      listColRaw(COLLECTIONS.contractHistory),
    ]);

    const cloudVouchers = vouchersRaw
      .map((d) => normalizeVoucherRecord({ ...d.data, id: d.id }))
      .filter((x): x is VoucherRecord => x !== null);

    const cloudHeads = headsRaw
      .map((d) => normalizeHead({ ...d.data, id: d.id }))
      .filter((x): x is ExpenditureHead => x !== null);

    const cloudAllocations = allocRaw
      .map((d) => normalizeAllocation({ ...d.data, id: d.id }))
      .filter((x): x is AnnualBudgetAllocation => x !== null);

    const cloudTransactions = txRaw
      .map((d) => normalizeTransaction({ ...d.data, id: d.id }))
      .filter((x): x is BudgetTransaction => x !== null);

    const cloudContracts = contractsRaw
      .map((d) => normalizeContract({ ...d.data, id: d.id }))
      .filter((x): x is ContractedProject => x !== null);

    const cloudHistory = historyRaw
      .map((d) => normalizeContractHistory({ ...d.data, id: d.id }))
      .filter((x): x is ContractHistoryEntry => x !== null);

    const layoutCloudItems: Array<General35LayoutConfig & { id: string }> = layoutRaw
      ? [{ ...normalizeLayoutConfig(layoutRaw), id: 'default' }]
      : [];
    const layoutLocalItems: Array<General35LayoutConfig & { id: string }> = snapshot.layoutConfig
      ? [{ ...snapshot.layoutConfig, id: 'default' }]
      : [];

    const categories = [
      verifyCategoryRecords(
        'vouchers',
        snapshot.vouchers,
        cloudVouchers,
        preExistingIds?.vouchers
      ),
      verifyCategoryRecords(
        'layoutConfigs',
        layoutLocalItems,
        layoutCloudItems,
        preExistingIds?.layoutConfigs
      ),
      verifyCategoryRecords(
        'expenditureHeads',
        snapshot.budget.heads,
        cloudHeads,
        preExistingIds?.expenditureHeads
      ),
      verifyCategoryRecords(
        'annualAllocations',
        snapshot.budget.allocations,
        cloudAllocations,
        preExistingIds?.annualAllocations
      ),
      verifyCategoryRecords(
        'budgetTransactions',
        snapshot.budget.transactions,
        cloudTransactions,
        preExistingIds?.budgetTransactions
      ),
      verifyCategoryRecords(
        'contractedProjects',
        snapshot.budget.contracts,
        cloudContracts,
        preExistingIds?.contractedProjects
      ),
      verifyCategoryRecords(
        'contractHistory',
        snapshot.budget.contractHistory,
        cloudHistory,
        preExistingIds?.contractHistory
      ),
    ];

    const allCountsPreserved = categories.every(
      (c) => c.afterCloudCount >= c.beforeCount
    );
    const allIdsPresent = categories.every((c) => c.missingIds.length === 0);
    const allContentsMatch = categories.every((c) => c.mismatchedIds.length === 0);

    // Double-check localStorage still has the exact same counts & records untouched
    const currentLocal = inspectLocalStorageBackup().snapshot;
    const localStoragePreservedUntouched =
      currentLocal.counts.total === snapshot.counts.total &&
      canonicalDeepEqual(currentLocal.vouchers, snapshot.vouchers) &&
      canonicalDeepEqual(currentLocal.budget, snapshot.budget);

    return {
      verifiedAt: new Date().toISOString(),
      allCountsPreserved,
      allIdsPresent,
      allContentsMatch,
      localStoragePreservedUntouched,
      categories,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'migration_verify');
  }
}

function parseCloudMigrationMetadata(
  data: Record<string, unknown> | null
): CloudMigrationMetadata | null {
  if (!data || data.status !== 'completed') {
    return null;
  }
  return {
    id: 'migration',
    status: 'completed',
    migratedCount:
      typeof data.migratedCount === 'number' && Number.isFinite(data.migratedCount)
        ? Math.max(0, Math.trunc(data.migratedCount))
        : 0,
    excludedDemoCount:
      typeof data.excludedDemoCount === 'number' && Number.isFinite(data.excludedDemoCount)
        ? Math.max(0, Math.trunc(data.excludedDemoCount))
        : 0,
    verifiedAt: typeof data.verifiedAt === 'string' ? data.verifiedAt : '',
  };
}

/**
 * Reads the persisted UID-locked migration completion metadata document from Firestore.
 */
export async function getCloudMigrationMetadata(): Promise<CloudMigrationMetadata | null> {
  const path = `${APP_METADATA_COLLECTION}/${MIGRATION_METADATA_DOC_ID}`;
  requireAuthorizedUid(OperationType.GET, path);

  try {
    const snap = await getDoc(doc(db, APP_METADATA_COLLECTION, MIGRATION_METADATA_DOC_ID));
    if (!snap.exists()) {
      return null;
    }
    return parseCloudMigrationMetadata(snap.data());
  } catch (error) {
    if (isFirestoreOfflineError(error)) {
      try {
        const restData = await restGetDocument(APP_METADATA_COLLECTION, MIGRATION_METADATA_DOC_ID);
        return parseCloudMigrationMetadata(restData);
      } catch (restError) {
        handleFirestoreError(restError, OperationType.GET, path);
      }
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * Persists verified migration completion status to /appMetadata/migration (UID-locked).
 * Never modifies any voucher, budget, or contract records.
 */
export async function saveCloudMigrationMetadata(input: {
  migratedCount: number;
  excludedDemoCount: number;
  verifiedAt: string;
}): Promise<CloudMigrationMetadata> {
  const path = `${APP_METADATA_COLLECTION}/${MIGRATION_METADATA_DOC_ID}`;
  const uid = requireAuthorizedUid(OperationType.WRITE, path);
  const migratedCount = Math.max(0, Math.trunc(input.migratedCount));
  const excludedDemoCount = Math.max(0, Math.trunc(input.excludedDemoCount));
  const verifiedAt = input.verifiedAt.slice(0, 64);

  try {
    const ref = doc(db, APP_METADATA_COLLECTION, MIGRATION_METADATA_DOC_ID);
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        status: 'completed',
        migratedCount,
        excludedDemoCount,
        verifiedAt,
        updatedAtServer: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: MIGRATION_METADATA_DOC_ID,
        ownerId: uid,
        status: 'completed',
        migratedCount,
        excludedDemoCount,
        verifiedAt,
        createdAtServer: serverTimestamp(),
        updatedAtServer: serverTimestamp(),
      });
    }
    return {
      id: 'migration',
      status: 'completed',
      migratedCount,
      excludedDemoCount,
      verifiedAt,
    };
  } catch (error) {
    if (isFirestoreOfflineError(error)) {
      try {
        const existingRest = await restGetDocument(
          APP_METADATA_COLLECTION,
          MIGRATION_METADATA_DOC_ID
        );
        if (existingRest) {
          await restUpsertDocument(
            APP_METADATA_COLLECTION,
            MIGRATION_METADATA_DOC_ID,
            {
              status: 'completed',
              migratedCount,
              excludedDemoCount,
              verifiedAt,
            },
            {
              mode: 'update',
              updateFieldPaths: ['status', 'migratedCount', 'excludedDemoCount', 'verifiedAt'],
            }
          );
        } else {
          await restUpsertDocument(
            APP_METADATA_COLLECTION,
            MIGRATION_METADATA_DOC_ID,
            {
              id: MIGRATION_METADATA_DOC_ID,
              ownerId: uid,
              status: 'completed',
              migratedCount,
              excludedDemoCount,
              verifiedAt,
            },
            { mode: 'create' }
          );
        }
        return {
          id: 'migration',
          status: 'completed',
          migratedCount,
          excludedDemoCount,
          verifiedAt,
        };
      } catch (restError) {
        handleFirestoreError(restError, OperationType.WRITE, path);
      }
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Migrates all browser localStorage records into Cloud Firestore in safe chunked batches
 * (<= 400 writes per batch) without ever overwriting existing cloud documents or deleting localStorage.
 * Safely resumable if interrupted.
 */
export async function migrateLocalDataToFirestore(
  snapshot: LocalBackupSnapshot,
  onProgress?: (progress: MigrationProgress) => void,
  excludedDemoCountOverride?: number
): Promise<MigrationExecutionResult> {
  const uid = requireAuthorizedUid(OperationType.WRITE, 'migration');

  try {
    const [
      existingVouchers,
      existingLayouts,
      existingHeads,
      existingAllocations,
      existingTransactions,
      existingContracts,
      existingHistory,
    ] = await Promise.all([
      fetchExistingCloudIds(COLLECTIONS.vouchers, uid),
      fetchExistingCloudIds(COLLECTIONS.layoutConfigs, uid),
      fetchExistingCloudIds(COLLECTIONS.expenditureHeads, uid),
      fetchExistingCloudIds(COLLECTIONS.annualAllocations, uid),
      fetchExistingCloudIds(COLLECTIONS.budgetTransactions, uid),
      fetchExistingCloudIds(COLLECTIONS.contractedProjects, uid),
      fetchExistingCloudIds(COLLECTIONS.contractHistory, uid),
    ]);

    const existingByCol = {
      vouchers: existingVouchers,
      layoutConfigs: existingLayouts,
      expenditureHeads: existingHeads,
      annualAllocations: existingAllocations,
      budgetTransactions: existingTransactions,
      contractedProjects: existingContracts,
      contractHistory: existingHistory,
    };

    const { operations, skippedExistingCount } = buildPendingOperations(
      snapshot,
      uid,
      existingByCol
    );

    const batches = chunkOperationsForFirestore(
      operations,
      SAFE_FIRESTORE_BATCH_LIMIT,
      SAFE_FIRESTORE_BATCH_BYTES
    );

    let migratedCount = 0;
    onProgress?.({
      completedBatches: 0,
      totalBatches: batches.length,
      migratedCount: 0,
      totalPendingCount: operations.length,
      skippedExistingCount,
    });

    let useRestFallback = false;
    for (let i = 0; i < batches.length; i += 1) {
      const chunk = batches[i];
      if (!useRestFallback) {
        const batch = writeBatch(db);
        for (const op of chunk) {
          batch.set(doc(db, op.collectionName, op.docId), {
            ...op.payload,
            createdAtServer: serverTimestamp(),
            updatedAtServer: serverTimestamp(),
          });
        }
        try {
          await batch.commit();
        } catch (commitError) {
          if (!isFirestoreOfflineError(commitError)) {
            throw commitError;
          }
          useRestFallback = true;
          await restCommitWrites(
            chunk.map((op) => ({
              kind: 'create',
              collectionName: op.collectionName,
              docId: op.docId,
              data: op.payload,
            }))
          );
        }
      } else {
        await restCommitWrites(
          chunk.map((op) => ({
            kind: 'create',
            collectionName: op.collectionName,
            docId: op.docId,
            data: op.payload,
          }))
        );
      }
      migratedCount += chunk.length;
      onProgress?.({
        completedBatches: i + 1,
        totalBatches: batches.length,
        migratedCount,
        totalPendingCount: operations.length,
        skippedExistingCount,
      });
    }

    const verification = await verifyFirestoreMigration(snapshot, existingByCol);
    let metadata: CloudMigrationMetadata | undefined;
    if (
      verification.allCountsPreserved &&
      verification.allIdsPresent &&
      verification.allContentsMatch &&
      verification.localStoragePreservedUntouched
    ) {
      const excludedDemoCount =
        typeof excludedDemoCountOverride === 'number'
          ? excludedDemoCountOverride
          : inspectLocalStorageBackup().excludedDemoVoucherCount;
      metadata = await saveCloudMigrationMetadata({
        migratedCount,
        excludedDemoCount,
        verifiedAt: verification.verifiedAt,
      });
    }

    return {
      migratedCount,
      skippedExistingCount,
      totalBatches: batches.length,
      verification,
      metadata,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'migration');
  }
}
