import { BudgetLedgerSnapshot } from '../types/budget';
import { General35LayoutConfig, VoucherRecord } from '../types/voucher';

export const SAFE_FIRESTORE_BATCH_LIMIT = 400; // Safely under Firestore's 500-op hard limit
export const SAFE_FIRESTORE_BATCH_BYTES = 5 * 1024 * 1024; // Safely under Firestore's 10 MiB limit

export interface BackupCounts {
  vouchers: number;
  layoutConfigs: number;
  expenditureHeads: number;
  annualAllocations: number;
  budgetTransactions: number;
  contractedProjects: number;
  contractHistory: number;
  total: number;
}

export interface LocalBackupSnapshot {
  exportedAt: string;
  source: 'browser_localStorage';
  vouchers: VoucherRecord[];
  layoutConfig: General35LayoutConfig | null;
  budget: BudgetLedgerSnapshot;
  counts: BackupCounts;
}

export interface CategoryVerificationSummary {
  category: keyof Omit<BackupCounts, 'total'>;
  beforeCount: number;
  afterCloudCount: number;
  missingIds: string[];
  matchedNewlyMigratedCount: number;
  mismatchedIds: string[];
  preExistingDifferentCount: number;
}

export interface MigrationVerificationReport {
  verifiedAt: string;
  allCountsPreserved: boolean;
  allIdsPresent: boolean;
  allContentsMatch: boolean;
  localStoragePreservedUntouched: boolean;
  categories: CategoryVerificationSummary[];
}

/**
 * Excludes sample/demo vouchers (isDemo === true) so demonstration data is
 * never migrated to Cloud Firestore while preserving localStorage untouched.
 */
export function excludeDemoVouchers(vouchers: VoucherRecord[]): {
  nonDemoVouchers: VoucherRecord[];
  excludedDemoCount: number;
} {
  const nonDemoVouchers: VoucherRecord[] = [];
  let excludedDemoCount = 0;

  for (const voucher of vouchers) {
    if (voucher.isDemo) {
      excludedDemoCount += 1;
    } else {
      nonDemoVouchers.push(voucher);
    }
  }

  return { nonDemoVouchers, excludedDemoCount };
}

export function computeBackupCounts(
  vouchers: VoucherRecord[],
  layoutConfig: General35LayoutConfig | null,
  budget: BudgetLedgerSnapshot
): BackupCounts {
  const layoutConfigs = layoutConfig ? 1 : 0;
  const total =
    vouchers.length +
    layoutConfigs +
    budget.heads.length +
    budget.allocations.length +
    budget.transactions.length +
    budget.contracts.length +
    budget.contractHistory.length;

  return {
    vouchers: vouchers.length,
    layoutConfigs,
    expenditureHeads: budget.heads.length,
    annualAllocations: budget.allocations.length,
    budgetTransactions: budget.transactions.length,
    contractedProjects: budget.contracts.length,
    contractHistory: budget.contractHistory.length,
    total,
  };
}

/**
 * Splits items into batches adhering strictly to both operation-count (<= 400)
 * and approximate byte-size limits so > 500 documents upload reliably.
 */
export function chunkOperationsForFirestore<T>(
  items: T[],
  maxOps: number = SAFE_FIRESTORE_BATCH_LIMIT,
  maxBytes: number = SAFE_FIRESTORE_BATCH_BYTES,
  estimateBytes: (item: T) => number = defaultEstimateBytes
): T[][] {
  if (items.length === 0) return [];
  const safeMaxOps = Math.max(1, Math.min(450, Math.floor(maxOps)));
  const batches: T[][] = [];
  let currentBatch: T[] = [];
  let currentBytes = 0;

  for (const item of items) {
    const itemBytes = estimateBytes(item);
    if (
      currentBatch.length >= safeMaxOps ||
      (currentBatch.length > 0 && currentBytes + itemBytes > maxBytes)
    ) {
      batches.push(currentBatch);
      currentBatch = [];
      currentBytes = 0;
    }
    currentBatch.push(item);
    currentBytes += itemBytes;
  }

  if (currentBatch.length > 0) {
    batches.push(currentBatch);
  }
  return batches;
}

function defaultEstimateBytes(item: unknown): number {
  try {
    return JSON.stringify(item).length * 2 + 128;
  } catch {
    return 2048;
  }
}

/**
 * Filters pending items so any document ID already present in Firestore is skipped.
 * Guarantees idempotent, resumable uploads without overwriting cloud edits or
 * creating duplicates.
 */
export function selectMissingMigrationItems<T extends { id: string }>(
  localItems: T[],
  existingCloudIds: ReadonlySet<string>
): { pending: T[]; skippedExistingCount: number } {
  const seenLocalIds = new Set<string>();
  const pending: T[] = [];
  let skippedExistingCount = 0;

  for (const item of localItems) {
    if (!item || typeof item.id !== 'string' || !item.id) continue;
    if (seenLocalIds.has(item.id)) continue;
    seenLocalIds.add(item.id);

    if (existingCloudIds.has(item.id)) {
      skippedExistingCount += 1;
    } else {
      pending.push(item);
    }
  }

  return { pending, skippedExistingCount };
}

const FIRESTORE_SERVER_META_KEYS = new Set([
  'ownerId',
  'createdAtServer',
  'updatedAtServer',
]);

/**
 * Strips undefined values and Firestore-managed metadata fields before comparing
 * original local records with retrieved Firestore documents.
 */
export function normalizeForContentComparison(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map(normalizeForContentComparison);
  }
  const source = value as Record<string, unknown>;
  const sortedKeys = Object.keys(source)
    .filter((key) => !FIRESTORE_SERVER_META_KEYS.has(key) && source[key] !== undefined)
    .sort();
  const result: Record<string, unknown> = {};
  for (const key of sortedKeys) {
    result[key] = normalizeForContentComparison(source[key]);
  }
  return result;
}

export function canonicalDeepEqual(a: unknown, b: unknown): boolean {
  return deepEqualsNormalized(
    normalizeForContentComparison(a),
    normalizeForContentComparison(b)
  );
}

function deepEqualsNormalized(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null) return a === b;
  if (typeof a !== typeof b) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) return false;
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!deepEqualsNormalized(a[i], b[i])) return false;
    }
    return true;
  }
  if (typeof a === 'object' && typeof b === 'object') {
    const recA = a as Record<string, unknown>;
    const recB = b as Record<string, unknown>;
    const keysA = Object.keys(recA);
    const keysB = Object.keys(recB);
    if (keysA.length !== keysB.length) return false;
    for (const key of keysA) {
      if (!Object.prototype.hasOwnProperty.call(recB, key)) return false;
      if (!deepEqualsNormalized(recA[key], recB[key])) return false;
    }
    return true;
  }
  return false;
}

export function verifyCategoryRecords<T extends { id: string }>(
  category: keyof Omit<BackupCounts, 'total'>,
  localItems: T[],
  cloudItems: T[],
  preExistingCloudIds: ReadonlySet<string> = new Set()
): CategoryVerificationSummary {
  const cloudById = new Map<string, T>();
  for (const docItem of cloudItems) {
    cloudById.set(docItem.id, docItem);
  }

  const missingIds: string[] = [];
  const mismatchedIds: string[] = [];
  let matchedNewlyMigratedCount = 0;
  let preExistingDifferentCount = 0;

  for (const localItem of localItems) {
    const cloudMatch = cloudById.get(localItem.id);
    if (!cloudMatch) {
      missingIds.push(localItem.id);
      continue;
    }

    if (canonicalDeepEqual(localItem, cloudMatch)) {
      matchedNewlyMigratedCount += 1;
    } else if (preExistingCloudIds.has(localItem.id)) {
      // Cloud record pre-existed and was intentionally preserved untouched
      preExistingDifferentCount += 1;
    } else {
      mismatchedIds.push(localItem.id);
    }
  }

  return {
    category,
    beforeCount: localItems.length,
    afterCloudCount: cloudItems.length,
    missingIds,
    matchedNewlyMigratedCount,
    mismatchedIds,
    preExistingDifferentCount,
  };
}
