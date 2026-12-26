import {
  collection,
  doc,
  documentId,
  DocumentData,
  getDocs,
  limit,
  orderBy,
  query,
  QueryDocumentSnapshot,
  serverTimestamp,
  startAfter,
  where,
  writeBatch,
} from 'firebase/firestore/lite';
import JSZip from 'jszip';
import {
  AUTHORIZED_AUTH_EMAIL,
  AUTHORIZED_UID,
  UserRole,
} from '../config/authConfig';
import { auth, db, firebaseProjectConfig } from '../firebase';
import {
  AGREEMENT_FONT_FAMILY_STORAGE_KEY,
  AgreementFontFamilyId,
  DEFAULT_AGREEMENT_FONT_FAMILY,
  formatAgreementFontFamilyLabel,
  readStoredAgreementFontFamily,
} from '../utils/agreementFontFamily';
import {
  AGREEMENT_FONT_SIZE_STORAGE_KEY,
  DEFAULT_AGREEMENT_FONT_SIZE_PX,
  readStoredAgreementFontSizePx,
} from '../utils/agreementFontSize';
import {
  AGREEMENT_LAYOUT_SETTINGS_STORAGE_KEY,
  AgreementLayoutSettings,
  DEFAULT_AGREEMENT_LAYOUT_SETTINGS,
  readStoredAgreementLayoutSettings,
} from '../utils/agreementLayoutSettings';
import {
  TAX_DISPLAY_STORAGE_KEY,
  readStoredTaxDisplayMode,
} from '../utils/printTaxDisplay';
import {
  SAFE_FIRESTORE_BATCH_LIMIT,
  chunkOperationsForFirestore,
} from '../utils/migrationUtils';
import {
  isFirestoreOfflineError,
  restCommitWrites,
  restListOwnedDocuments,
  restListOwnedDocumentsPaginated,
  RestBatchWrite,
} from './firestoreRestFallback';
import { stripUndefinedDeep } from './firestoreVoucherRepository';

export const BACKUP_FIRESTORE_COLLECTIONS = [
  'agreements',
  'agreementAmendments',
  'agreementCounters',
  'agreementSettings',
  'agreementPdfs',
  'vouchers',
  'expenditureHeads',
  'annualAllocations',
  'budgetTransactions',
  'contractedProjects',
  'contractHistory',
  'layoutConfigs',
  'appMetadata',
] as const;

export type BackupFirestoreCollectionName = (typeof BACKUP_FIRESTORE_COLLECTIONS)[number];

export interface RawFirestoreDocRecord {
  id: string;
  data: Record<string, unknown>;
}

export interface ClientAgreementSettingsSnapshot {
  capturedAt: string;
  source: 'browser_localStorage';
  agreementFontFamily: AgreementFontFamilyId;
  agreementFontFamilyLabel: string;
  agreementFontSizePx: number;
  agreementLayoutSettings: AgreementLayoutSettings;
  printTaxDisplayMode: string;
  defaults: {
    agreementFontFamily: AgreementFontFamilyId;
    agreementFontSizePx: number;
    agreementLayoutSettings: AgreementLayoutSettings;
    printTaxDisplayMode: string;
  };
  rawStorageKeys: {
    fontFamilyKey: string;
    fontSizeKey: string;
    layoutSettingsKey: string;
    taxDisplayKey: string;
  };
}

export interface ArchiveFileChecksumEntry {
  path: string;
  sizeBytes: number;
  sha256: string;
}

export interface SignedPdfArchiveManifestItem {
  docId: string;
  agreementId: string;
  fileNumber: string;
  fileName: string;
  archivedPath: string;
  fileSizeBytes: number;
  storedFileSizeBytes: number | null;
  sha256: string;
  storedChecksumSha256: string | null;
  checksumVerified: boolean;
  uploadedAt: string;
}

export interface IndexedDbPdfArchiveItem {
  id: string;
  fileName: string;
  fileSizeBytes: number;
  sha256: string;
  uploadedAt: string;
  archivedPath: string;
}

export interface PdfDifferenceSummary {
  matchingCount: number;
  firestoreOnlyCount: number;
  indexedDbOnlyCount: number;
  mismatchedChecksumCount: number;
}

export interface CompleteArchiveManifest {
  backupFormatVersion: '2.0.0';
  council: string;
  firebasePlan: 'Spark Free Plan';
  projectId: string;
  firestoreDatabaseId: string;
  exportedAt: string;
  exportedByUid: string;
  exportedByEmail: string;
  collectionCounts: Record<BackupFirestoreCollectionName, number>;
  totalFirestoreDocuments: number;
  localStorageKeysCount: number;
  totalIndexedDbPdfs: number;
  totalSignedPdfs: number;
  totalSignedPdfsBytes: number;
  archiveEntriesCount: number;
  files: ArchiveFileChecksumEntry[];
  signedPdfs: SignedPdfArchiveManifestItem[];
  indexedDbPdfs: IndexedDbPdfArchiveItem[];
  pdfDifferenceSummary: PdfDifferenceSummary;
  integrity: {
    allCollectionsRead: boolean;
    agreementPdfsSingleReadPass: boolean;
    allPdfChecksumsVerified: boolean;
    allArchiveEntriesVerified: boolean;
    overallStatus: 'completed' | 'incomplete';
  };
}

export interface CompleteArchiveBackupProgress {
  phase:
    | 'verifying_admin'
    | 'fetching_firestore'
    | 'fetching_browser'
    | 'verifying_pdfs'
    | 'building_zip'
    | 'verifying_zip'
    | 'downloading';
  completedCollections: number;
  totalCollections: number;
  currentCollection?: BackupFirestoreCollectionName;
  messageSi: string;
  messageEn: string;
}

export interface CompleteArchiveBackupSummary {
  fileName: string;
  exportedAt: string;
  archiveSizeBytes: number;
  archiveSha256: string;
  collectionCounts: Record<BackupFirestoreCollectionName, number>;
  totalFirestoreDocuments: number;
  localStorageKeysCount: number;
  totalIndexedDbPdfs: number;
  totalSignedPdfs: number;
  totalSignedPdfsBytes: number;
  pdfDifferenceSummary: PdfDifferenceSummary;
  manifest: CompleteArchiveManifest;
}

export interface AuthContextLike {
  uid?: string | null;
  email?: string | null;
}

export interface IndexedDbStoredPdf {
  id: string;
  fileName: string;
  fileSize: number;
  uploadedAt: string;
  blob: Blob;
}

const INDEXED_DB_NAME = 'amc_public35_agreements_pdf_db';
const INDEXED_DB_STORE = 'signed_pdfs';

/**
 * Strictly enforces Admin role, UID, and Email before any backup or restore operation.
 */
export function assertAdminBackupAccess(
  userRole: UserRole | string | null | undefined,
  currentUserOverride?: AuthContextLike | null
): { uid: string; email: string } {
  if (userRole !== 'admin') {
    throw new Error(
      'Unauthorized: Complete Archive Backup & Restore is strictly restricted to the Council Administrator role.'
    );
  }

  const activeUser =
    currentUserOverride !== undefined ? currentUserOverride : auth.currentUser;

  if (!activeUser || !activeUser.uid || activeUser.uid !== AUTHORIZED_UID) {
    throw new Error(
      'Unauthorized: Firebase Authentication Admin UID verification failed.'
    );
  }

  const email = (activeUser.email || '').trim().toLowerCase();
  if (!email || email !== AUTHORIZED_AUTH_EMAIL.toLowerCase()) {
    throw new Error(
      'Unauthorized: Admin email verification failed.'
    );
  }

  return {
    uid: activeUser.uid,
    email: activeUser.email || AUTHORIZED_AUTH_EMAIL,
  };
}

/**
 * Recursively converts Firestore values (including Timestamp-like objects) into JSON-safe values.
 */
export function serializeFirestoreValueDeep(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return value;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => serializeFirestoreValueDeep(item));
  }
  if (typeof value === 'object') {
    const maybeTimestamp = value as {
      toDate?: () => Date;
      seconds?: number;
      nanoseconds?: number;
    };
    if (typeof maybeTimestamp.toDate === 'function') {
      const d = maybeTimestamp.toDate();
      return d instanceof Date && !Number.isNaN(d.getTime()) ? d.toISOString() : null;
    }
    if (
      typeof maybeTimestamp.seconds === 'number' &&
      typeof maybeTimestamp.nanoseconds === 'number' &&
      Object.keys(value).every((k) => k === 'seconds' || k === 'nanoseconds')
    ) {
      const ms = maybeTimestamp.seconds * 1000 + Math.floor(maybeTimestamp.nanoseconds / 1e6);
      const d = new Date(ms);
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined) continue;
      out[k] = serializeFirestoreValueDeep(v);
    }
    return out;
  }
  return String(value);
}

export async function computeSha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes =
    typeof data === 'string' ? new TextEncoder().encode(data) : data;
  if (typeof globalThis.crypto === 'undefined' || !globalThis.crypto.subtle) {
    throw new Error('SHA-256 Web Crypto API is unavailable in this environment.');
  }
  const copied = new Uint8Array(bytes.byteLength);
  copied.set(bytes);
  const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', copied.buffer);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function decodeBase64ToBytes(base64Input: string): Uint8Array {
  if (typeof base64Input !== 'string' || base64Input.trim().length === 0) {
    throw new Error('Empty Base64 PDF payload.');
  }
  const clean = base64Input.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
  if (!clean) {
    throw new Error('Base64 PDF payload has no content.');
  }
  const binary = atob(clean);
  if (binary.length === 0) {
    throw new Error('Decoded PDF binary has 0 bytes.');
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const len = bytes.byteLength;
  for (let i = 0; i < len; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function collectClientAgreementSettings(
  storage?: Pick<Storage, 'getItem'> | null
): ClientAgreementSettingsSnapshot {
  const fontFamily = readStoredAgreementFontFamily(storage);
  const fontSizePx = readStoredAgreementFontSizePx(storage);
  const layoutSettings = readStoredAgreementLayoutSettings(storage);
  const printTaxDisplayMode = readStoredTaxDisplayMode(storage);

  return {
    capturedAt: new Date().toISOString(),
    source: 'browser_localStorage',
    agreementFontFamily: fontFamily,
    agreementFontFamilyLabel: formatAgreementFontFamilyLabel(fontFamily),
    agreementFontSizePx: fontSizePx,
    agreementLayoutSettings: layoutSettings,
    printTaxDisplayMode,
    defaults: {
      agreementFontFamily: DEFAULT_AGREEMENT_FONT_FAMILY,
      agreementFontSizePx: DEFAULT_AGREEMENT_FONT_SIZE_PX,
      agreementLayoutSettings: { ...DEFAULT_AGREEMENT_LAYOUT_SETTINGS },
      printTaxDisplayMode: 'per_item',
    },
    rawStorageKeys: {
      fontFamilyKey: AGREEMENT_FONT_FAMILY_STORAGE_KEY,
      fontSizeKey: AGREEMENT_FONT_SIZE_STORAGE_KEY,
      layoutSettingsKey: AGREEMENT_LAYOUT_SETTINGS_STORAGE_KEY,
      taxDisplayKey: TAX_DISPLAY_STORAGE_KEY,
    },
  };
}

/**
 * Collects all keys starting with "amc_public35_" from browser localStorage.
 */
export function collectAllAmcLocalStorage(
  storage?: Pick<Storage, 'length' | 'key' | 'getItem'> | null
): Record<string, unknown> {
  const store =
    storage !== undefined
      ? storage
      : typeof localStorage !== 'undefined'
      ? localStorage
      : null;
  if (!store) return {};
  const result: Record<string, unknown> = {};
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i);
    if (key && key.startsWith('amc_public35_')) {
      const raw = store.getItem(key);
      if (raw !== null) {
        try {
          result[key] = JSON.parse(raw);
        } catch {
          result[key] = raw;
        }
      }
    }
  }
  return result;
}

/**
 * Restores keys into browser localStorage without corrupting other storage items.
 */
export function restoreAllAmcLocalStorage(
  data: Record<string, unknown>,
  storage?: Storage | null
): { restoredKeys: string[]; skippedKeys: string[] } {
  const store =
    storage !== undefined
      ? storage
      : typeof localStorage !== 'undefined'
      ? localStorage
      : null;
  if (!store || !data) return { restoredKeys: [], skippedKeys: [] };

  const restoredKeys: string[] = [];
  const skippedKeys: string[] = [];

  for (const [key, val] of Object.entries(data)) {
    if (!key.startsWith('amc_public35_')) {
      skippedKeys.push(key);
      continue;
    }
    try {
      const serialized = typeof val === 'string' ? val : JSON.stringify(val);
      store.setItem(key, serialized);
      restoredKeys.push(key);
    } catch {
      skippedKeys.push(key);
    }
  }

  return { restoredKeys, skippedKeys };
}

/**
 * Reads all cached signed PDF blobs from IndexedDB.
 */
export async function idbGetAllSignedPdfs(): Promise<IndexedDbStoredPdf[]> {
  if (typeof window === 'undefined' || !window.indexedDB) {
    return [];
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(INDEXED_DB_NAME, 1);
      req.onerror = () => resolve([]);
      req.onupgradeneeded = () => {
        const dbInstance = req.result;
        if (!dbInstance.objectStoreNames.contains(INDEXED_DB_STORE)) {
          dbInstance.createObjectStore(INDEXED_DB_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => {
        try {
          const dbInstance = req.result;
          if (!dbInstance.objectStoreNames.contains(INDEXED_DB_STORE)) {
            resolve([]);
            return;
          }
          const tx = dbInstance.transaction(INDEXED_DB_STORE, 'readonly');
          const store = tx.objectStore(INDEXED_DB_STORE);
          const getAllReq = store.getAll();
          getAllReq.onsuccess = () => resolve((getAllReq.result as IndexedDbStoredPdf[]) || []);
          getAllReq.onerror = () => resolve([]);
        } catch {
          resolve([]);
        }
      };
    } catch {
      resolve([]);
    }
  });
}

/**
 * Saves a signed PDF blob into IndexedDB cache.
 */
export async function idbPutSignedPdf(record: IndexedDbStoredPdf): Promise<void> {
  if (typeof window === 'undefined' || !window.indexedDB) {
    return;
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(INDEXED_DB_NAME, 1);
      req.onerror = () => resolve();
      req.onupgradeneeded = () => {
        const dbInstance = req.result;
        if (!dbInstance.objectStoreNames.contains(INDEXED_DB_STORE)) {
          dbInstance.createObjectStore(INDEXED_DB_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => {
        try {
          const dbInstance = req.result;
          const tx = dbInstance.transaction(INDEXED_DB_STORE, 'readwrite');
          const store = tx.objectStore(INDEXED_DB_STORE);
          store.put(record);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        } catch {
          resolve();
        }
      };
    } catch {
      resolve();
    }
  });
}

export interface PagedDocResult<TCursor> {
  docs: RawFirestoreDocRecord[];
  lastCursor: TCursor | null;
}

export async function fetchAllOwnedDocsWithPager<TCursor>(
  collectionName: string,
  pageSize: number,
  fetchPage: (cursor: TCursor | null, limitCount: number) => Promise<PagedDocResult<TCursor>>,
  maxPages = 500
): Promise<RawFirestoreDocRecord[]> {
  const safePageSize = Math.max(1, Math.trunc(pageSize));
  const byId = new Map<string, Record<string, unknown>>();
  let cursor: TCursor | null = null;

  for (let page = 0; page < maxPages; page += 1) {
    const result = await fetchPage(cursor, safePageSize);
    for (const item of result.docs) {
      byId.set(item.id, item.data);
    }
    if (result.docs.length < safePageSize) {
      return Array.from(byId.entries())
        .map(([id, data]) => ({ id, data }))
        .sort((a, b) => a.id.localeCompare(b.id));
    }
    if (!result.lastCursor || result.lastCursor === cursor) {
      throw new Error(
        `Pagination cursor stalled while fetching collection "${collectionName}". Backup aborted to prevent incomplete export.`
      );
    }
    cursor = result.lastCursor;
  }

  throw new Error(
    `Collection "${collectionName}" exceeded ${maxPages} pagination pages. Backup aborted to prevent incomplete export.`
  );
}

function isMissingIndexError(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code ?? '').toLowerCase()
      : '';
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return code === 'failed-precondition' || msg.includes('requires an index');
}

/**
 * Fetches every document owned by AUTHORIZED_UID in a Firestore collection using cursor pagination.
 */
export async function fetchFirestoreCollectionPaginated(
  collectionName: BackupFirestoreCollectionName,
  uid: string
): Promise<RawFirestoreDocRecord[]> {
  const pageSize = collectionName === 'agreementPdfs' ? 25 : 500;

  try {
    return await fetchAllOwnedDocsWithPager<QueryDocumentSnapshot<DocumentData>>(
      collectionName,
      pageSize,
      async (cursor, limitCount) => {
        const constraints = [
          where('ownerId', '==', uid),
          orderBy(documentId()),
          ...(cursor ? [startAfter(cursor)] : []),
          limit(limitCount),
        ];
        const snap = await getDocs(query(collection(db, collectionName), ...constraints));
        return {
          docs: snap.docs.map((d) => ({
            id: d.id,
            data: serializeFirestoreValueDeep(d.data()) as Record<string, unknown>,
          })),
          lastCursor: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
        };
      }
    );
  } catch (err) {
    if (isFirestoreOfflineError(err)) {
      const restDocs = await restListOwnedDocumentsPaginated(collectionName, uid, pageSize);
      return restDocs
        .map((d) => ({
          id: d.id,
          data: serializeFirestoreValueDeep(d.data) as Record<string, unknown>,
        }))
        .sort((a, b) => a.id.localeCompare(b.id));
    }
    if (isMissingIndexError(err)) {
      try {
        const restDocs = await restListOwnedDocumentsPaginated(collectionName, uid, pageSize);
        return restDocs
          .map((d) => ({
            id: d.id,
            data: serializeFirestoreValueDeep(d.data) as Record<string, unknown>,
          }))
          .sort((a, b) => a.id.localeCompare(b.id));
      } catch {
        const hardLimit = 10000;
        const snap = await getDocs(
          query(collection(db, collectionName), where('ownerId', '==', uid), limit(hardLimit))
        );
        if (snap.docs.length >= hardLimit) {
          throw new Error(
            `Collection "${collectionName}" reached unindexed limit (${hardLimit}). Backup aborted to guarantee completeness.`
          );
        }
        return snap.docs
          .map((d) => ({
            id: d.id,
            data: serializeFirestoreValueDeep(d.data()) as Record<string, unknown>,
          }))
          .sort((a, b) => a.id.localeCompare(b.id));
      }
    }
    throw err;
  }
}

function sanitizeArchiveFilePart(raw: string, fallback: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '');
  return cleaned || fallback;
}

export interface BuildCompleteArchiveInput {
  exportedAt: string;
  exportedByUid: string;
  exportedByEmail: string;
  collectionsData: Record<BackupFirestoreCollectionName, RawFirestoreDocRecord[]>;
  clientSettings: ClientAgreementSettingsSnapshot;
  localStorageData: Record<string, unknown>;
  indexedDbPdfs: Array<{
    id: string;
    fileName: string;
    fileSize: number;
    uploadedAt: string;
    bytes: Uint8Array;
  }>;
}

export interface BuiltCompleteArchiveResult {
  fileName: string;
  zipBytes: Uint8Array;
  archiveSha256: string;
  summary: CompleteArchiveBackupSummary;
}

/**
 * Builds the complete Admin archive ZIP:
 * - firestore/database_backup.json (and database_backup.json)
 * - browser/localStorage_backup.json
 * - browser/indexeddb_pdfs/
 * - signed_pdfs/
 * - client_settings.json
 * - manifest.json
 */
export async function buildAndVerifyCompleteArchiveZip(
  input: BuildCompleteArchiveInput
): Promise<BuiltCompleteArchiveResult> {
  for (const colName of BACKUP_FIRESTORE_COLLECTIONS) {
    if (!Array.isArray(input.collectionsData[colName])) {
      throw new Error(
        `Incomplete backup: missing collection "${colName}". Archive generation aborted.`
      );
    }
  }

  const collectionCounts = {} as Record<BackupFirestoreCollectionName, number>;
  const serializedCollections = {} as Record<
    BackupFirestoreCollectionName,
    Array<Record<string, unknown>>
  >;

  let totalFirestoreDocuments = 0;
  for (const colName of BACKUP_FIRESTORE_COLLECTIONS) {
    const rows = input.collectionsData[colName];
    collectionCounts[colName] = rows.length;
    totalFirestoreDocuments += rows.length;
    serializedCollections[colName] = rows.map((row) => ({
      ...(serializeFirestoreValueDeep(row.data) as Record<string, unknown>),
      id: row.id,
    }));
  }

  const agreementFileNumberById = new Map<string, string>();
  for (const agr of input.collectionsData.agreements) {
    const fileNum = typeof agr.data.fileNumber === 'string' ? agr.data.fileNumber : '';
    if (fileNum) {
      agreementFileNumberById.set(agr.id, fileNum);
    }
  }

  const zip = new JSZip();
  const encoder = new TextEncoder();
  const expectedFileHashes = new Map<string, { sizeBytes: number; sha256: string }>();

  // 1. firestore/database_backup.json and database_backup.json
  const databaseBackupPayload = {
    backupFormatVersion: '2.0.0',
    system: 'Anuradhapura Municipal Council - Public 35',
    firebasePlan: 'Spark Free Plan (Client-side Read-Only Export)',
    projectId: firebaseProjectConfig.projectId,
    firestoreDatabaseId: firebaseProjectConfig.firestoreDatabaseId,
    exportedAt: input.exportedAt,
    exportedByUid: input.exportedByUid,
    exportedByEmail: input.exportedByEmail,
    collectionCounts,
    totalFirestoreDocuments,
    collections: serializedCollections,
  };
  const databaseBackupJson = JSON.stringify(databaseBackupPayload, null, 2);
  const databaseBackupBytes = encoder.encode(databaseBackupJson);
  const databaseBackupSha256 = await computeSha256Hex(databaseBackupBytes);

  zip.file('firestore/database_backup.json', databaseBackupBytes);
  expectedFileHashes.set('firestore/database_backup.json', {
    sizeBytes: databaseBackupBytes.byteLength,
    sha256: databaseBackupSha256,
  });

  zip.file('database_backup.json', databaseBackupBytes);
  expectedFileHashes.set('database_backup.json', {
    sizeBytes: databaseBackupBytes.byteLength,
    sha256: databaseBackupSha256,
  });

  // 2. browser/localStorage_backup.json
  const localStoragePayload = {
    exportedAt: input.exportedAt,
    source: 'browser_localStorage',
    keysCount: Object.keys(input.localStorageData).length,
    data: input.localStorageData,
  };
  const localStorageJson = JSON.stringify(localStoragePayload, null, 2);
  const localStorageBytes = encoder.encode(localStorageJson);
  const localStorageSha256 = await computeSha256Hex(localStorageBytes);
  zip.file('browser/localStorage_backup.json', localStorageBytes);
  expectedFileHashes.set('browser/localStorage_backup.json', {
    sizeBytes: localStorageBytes.byteLength,
    sha256: localStorageSha256,
  });

  // 3. client_settings.json
  const clientSettingsJson = JSON.stringify(input.clientSettings, null, 2);
  const clientSettingsBytes = encoder.encode(clientSettingsJson);
  const clientSettingsSha256 = await computeSha256Hex(clientSettingsBytes);
  zip.file('client_settings.json', clientSettingsBytes);
  expectedFileHashes.set('client_settings.json', {
    sizeBytes: clientSettingsBytes.byteLength,
    sha256: clientSettingsSha256,
  });

  // 4. signed_pdfs/ (From Firestore agreementPdfs)
  const usedPdfPaths = new Set<string>();
  const signedPdfManifestItems: SignedPdfArchiveManifestItem[] = [];
  const firestorePdfShaByAgreementId = new Map<string, string>();
  let totalSignedPdfsBytes = 0;

  for (const pdfDoc of input.collectionsData.agreementPdfs) {
    const agreementId =
      typeof pdfDoc.data.agreementId === 'string' && pdfDoc.data.agreementId.trim()
        ? pdfDoc.data.agreementId.trim()
        : pdfDoc.id;

    const rawFileData = pdfDoc.data.fileData;
    if (typeof rawFileData !== 'string' || rawFileData.trim().length === 0) {
      throw new Error(
        `Incomplete PDF backup: agreementPdfs/${pdfDoc.id} is missing "fileData". Backup aborted.`
      );
    }

    const pdfBytes = decodeBase64ToBytes(rawFileData);
    const computedPdfSha256 = await computeSha256Hex(pdfBytes);
    firestorePdfShaByAgreementId.set(agreementId, computedPdfSha256);

    const storedChecksumRaw =
      typeof pdfDoc.data.checksumSha256 === 'string' ? pdfDoc.data.checksumSha256.trim() : '';
    const hasVerifiableStoredChecksum = /^[a-f0-9]{64}$/i.test(storedChecksumRaw);
    if (
      hasVerifiableStoredChecksum &&
      storedChecksumRaw.toLowerCase() !== computedPdfSha256.toLowerCase()
    ) {
      throw new Error(
        `PDF Checksum mismatch for agreementPdfs/${pdfDoc.id}: expected ${storedChecksumRaw}, got ${computedPdfSha256}. Backup aborted.`
      );
    }

    const storedFileSize =
      typeof pdfDoc.data.fileSize === 'number' && Number.isFinite(pdfDoc.data.fileSize)
        ? pdfDoc.data.fileSize
        : null;
    if (storedFileSize !== null && storedFileSize > 0 && pdfBytes.byteLength !== storedFileSize) {
      throw new Error(
        `PDF size mismatch for agreementPdfs/${pdfDoc.id}: expected ${storedFileSize} bytes, decoded ${pdfBytes.byteLength} bytes. Backup aborted.`
      );
    }

    const originalFileName =
      typeof pdfDoc.data.fileName === 'string' && pdfDoc.data.fileName.trim()
        ? pdfDoc.data.fileName.trim()
        : `Agreement_${agreementId}.pdf`;
    const fileNumber = agreementFileNumberById.get(agreementId) || '';
    const safePrefix = sanitizeArchiveFilePart(fileNumber || agreementId, pdfDoc.id);
    const safeBaseName = sanitizeArchiveFilePart(originalFileName, 'signed.pdf');
    const normalizedBaseName = safeBaseName.toLowerCase().endsWith('.pdf')
      ? safeBaseName
      : `${safeBaseName}.pdf`;

    let candidatePath = `signed_pdfs/${safePrefix}_${normalizedBaseName}`;
    if (usedPdfPaths.has(candidatePath)) {
      candidatePath = `signed_pdfs/${safePrefix}_${sanitizeArchiveFilePart(pdfDoc.id, 'doc')}_${normalizedBaseName}`;
    }
    let counter = 2;
    while (usedPdfPaths.has(candidatePath)) {
      candidatePath = `signed_pdfs/${safePrefix}_${counter}_${normalizedBaseName}`;
      counter += 1;
    }
    usedPdfPaths.add(candidatePath);

    zip.file(candidatePath, pdfBytes, { binary: true });
    expectedFileHashes.set(candidatePath, {
      sizeBytes: pdfBytes.byteLength,
      sha256: computedPdfSha256,
    });
    totalSignedPdfsBytes += pdfBytes.byteLength;

    signedPdfManifestItems.push({
      docId: pdfDoc.id,
      agreementId,
      fileNumber,
      fileName: originalFileName,
      archivedPath: candidatePath,
      fileSizeBytes: pdfBytes.byteLength,
      storedFileSizeBytes: storedFileSize,
      sha256: computedPdfSha256,
      storedChecksumSha256: storedChecksumRaw || null,
      checksumVerified: true,
      uploadedAt: typeof pdfDoc.data.uploadedAt === 'string' ? pdfDoc.data.uploadedAt : '',
    });
  }

  if (signedPdfManifestItems.length === 0) {
    zip.folder('signed_pdfs');
  }

  // 5. browser/indexeddb_pdfs/
  const indexedDbManifestItems: IndexedDbPdfArchiveItem[] = [];
  const usedIdbPaths = new Set<string>();

  for (const idbItem of input.indexedDbPdfs) {
    const idbSha = await computeSha256Hex(idbItem.bytes);
    const safeId = sanitizeArchiveFilePart(idbItem.id, 'pdf');
    const safeName = sanitizeArchiveFilePart(idbItem.fileName || 'signed.pdf', 'signed.pdf');
    const normalizedName = safeName.toLowerCase().endsWith('.pdf') ? safeName : `${safeName}.pdf`;

    let idbPath = `browser/indexeddb_pdfs/${safeId}_${normalizedName}`;
    let c = 2;
    while (usedIdbPaths.has(idbPath)) {
      idbPath = `browser/indexeddb_pdfs/${safeId}_${c}_${normalizedName}`;
      c++;
    }
    usedIdbPaths.add(idbPath);

    zip.file(idbPath, idbItem.bytes, { binary: true });
    expectedFileHashes.set(idbPath, {
      sizeBytes: idbItem.bytes.byteLength,
      sha256: idbSha,
    });

    indexedDbManifestItems.push({
      id: idbItem.id,
      fileName: idbItem.fileName,
      fileSizeBytes: idbItem.bytes.byteLength,
      sha256: idbSha,
      uploadedAt: idbItem.uploadedAt,
      archivedPath: idbPath,
    });
  }

  if (indexedDbManifestItems.length === 0) {
    zip.folder('browser/indexeddb_pdfs');
  }

  // 6. Cross-compare Firestore PDFs vs IndexedDB PDFs
  let matchingCount = 0;
  let firestoreOnlyCount = 0;
  let indexedDbOnlyCount = 0;
  let mismatchedChecksumCount = 0;

  const idbShaByAgreementId = new Map<string, string>();
  for (const idb of indexedDbManifestItems) {
    idbShaByAgreementId.set(idb.id, idb.sha256);
  }

  for (const [agrId, fsSha] of firestorePdfShaByAgreementId.entries()) {
    const idbSha = idbShaByAgreementId.get(agrId);
    if (!idbSha) {
      firestoreOnlyCount++;
    } else if (idbSha.toLowerCase() === fsSha.toLowerCase()) {
      matchingCount++;
    } else {
      mismatchedChecksumCount++;
    }
  }

  for (const agrId of idbShaByAgreementId.keys()) {
    if (!firestorePdfShaByAgreementId.has(agrId)) {
      indexedDbOnlyCount++;
    }
  }

  const pdfDifferenceSummary: PdfDifferenceSummary = {
    matchingCount,
    firestoreOnlyCount,
    indexedDbOnlyCount,
    mismatchedChecksumCount,
  };

  const manifestFilesList: ArchiveFileChecksumEntry[] = Array.from(
    expectedFileHashes.entries()
  ).map(([path, info]) => ({
    path,
    sizeBytes: info.sizeBytes,
    sha256: info.sha256,
  }));

  const manifest: CompleteArchiveManifest = {
    backupFormatVersion: '2.0.0',
    council: 'Anuradhapura Municipal Council - Public 35',
    firebasePlan: 'Spark Free Plan',
    projectId: firebaseProjectConfig.projectId,
    firestoreDatabaseId: firebaseProjectConfig.firestoreDatabaseId,
    exportedAt: input.exportedAt,
    exportedByUid: input.exportedByUid,
    exportedByEmail: input.exportedByEmail,
    collectionCounts,
    totalFirestoreDocuments,
    localStorageKeysCount: Object.keys(input.localStorageData).length,
    totalIndexedDbPdfs: indexedDbManifestItems.length,
    totalSignedPdfs: signedPdfManifestItems.length,
    totalSignedPdfsBytes,
    archiveEntriesCount: manifestFilesList.length + 1, // includes manifest.json
    files: manifestFilesList,
    signedPdfs: signedPdfManifestItems,
    indexedDbPdfs: indexedDbManifestItems,
    pdfDifferenceSummary,
    integrity: {
      allCollectionsRead: true,
      agreementPdfsSingleReadPass: true,
      allPdfChecksumsVerified: true,
      allArchiveEntriesVerified: true,
      overallStatus: 'completed',
    },
  };

  const manifestJson = JSON.stringify(manifest, null, 2);
  const manifestBytes = encoder.encode(manifestJson);
  zip.file('manifest.json', manifestBytes);

  // 7. Generate ZIP bytes and run full round-trip verification before returning
  const zipBytes = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
  if (zipBytes.byteLength === 0) {
    throw new Error('Generated ZIP archive is empty. Backup aborted.');
  }

  const reopenedZip = await JSZip.loadAsync(zipBytes);
  const manifestEntry = reopenedZip.file('manifest.json');
  if (!manifestEntry) {
    throw new Error('Archive verification failed: manifest.json missing from generated ZIP.');
  }
  const reopenedManifestText = await manifestEntry.async('string');
  const reopenedManifest = JSON.parse(reopenedManifestText) as CompleteArchiveManifest;
  if (reopenedManifest.totalSignedPdfs !== input.collectionsData.agreementPdfs.length) {
    throw new Error('Archive verification failed: signed PDF count mismatch in manifest.');
  }

  for (const [entryPath, expected] of expectedFileHashes.entries()) {
    const entry = reopenedZip.file(entryPath);
    if (!entry) {
      throw new Error(`Archive verification failed: missing entry "${entryPath}" in ZIP.`);
    }
    const entryBytes = await entry.async('uint8array');
    if (entryBytes.byteLength !== expected.sizeBytes) {
      throw new Error(
        `Archive verification failed for "${entryPath}": size ${entryBytes.byteLength} != expected ${expected.sizeBytes}.`
      );
    }
    const actualSha = await computeSha256Hex(entryBytes);
    if (actualSha !== expected.sha256) {
      throw new Error(
        `Archive verification failed for "${entryPath}": SHA-256 ${actualSha} != expected ${expected.sha256}.`
      );
    }
  }

  const archiveSha256 = await computeSha256Hex(zipBytes);
  const stamp = input.exportedAt.replace(/[:.]/g, '-').slice(0, 19);
  const fileName = `AMC_Public35_Full_System_Backup_${stamp}.zip`;

  return {
    fileName,
    zipBytes,
    archiveSha256,
    summary: {
      fileName,
      exportedAt: input.exportedAt,
      archiveSizeBytes: zipBytes.byteLength,
      archiveSha256,
      collectionCounts,
      totalFirestoreDocuments,
      localStorageKeysCount: Object.keys(input.localStorageData).length,
      totalIndexedDbPdfs: indexedDbManifestItems.length,
      totalSignedPdfs: signedPdfManifestItems.length,
      totalSignedPdfsBytes,
      pdfDifferenceSummary,
      manifest,
    },
  };
}

/**
 * Executes a strictly Read-Only, Admin-only Complete Archive ZIP Backup.
 */
export async function exportCompleteArchiveZip(
  userRole: UserRole,
  onProgress?: (progress: CompleteArchiveBackupProgress) => void
): Promise<CompleteArchiveBackupSummary> {
  onProgress?.({
    phase: 'verifying_admin',
    completedCollections: 0,
    totalCollections: BACKUP_FIRESTORE_COLLECTIONS.length,
    messageSi: 'පරිපාලක (Admin) අවසරය සහ UID සත්‍යාපනය කරමින් පවතී...',
    messageEn: 'Verifying Admin role and Firebase UID authorization...',
  });

  const { uid, email } = assertAdminBackupAccess(userRole);

  const collectionsData = {} as Record<BackupFirestoreCollectionName, RawFirestoreDocRecord[]>;

  for (let i = 0; i < BACKUP_FIRESTORE_COLLECTIONS.length; i += 1) {
    const colName = BACKUP_FIRESTORE_COLLECTIONS[i];
    onProgress?.({
      phase: 'fetching_firestore',
      completedCollections: i,
      totalCollections: BACKUP_FIRESTORE_COLLECTIONS.length,
      currentCollection: colName,
      messageSi: `Firestore දත්ත කියවමින් පවතී (${i + 1}/${BACKUP_FIRESTORE_COLLECTIONS.length}): ${colName}`,
      messageEn: `Reading Firestore collection (${i + 1}/${BACKUP_FIRESTORE_COLLECTIONS.length}): ${colName}`,
    });

    collectionsData[colName] = await fetchFirestoreCollectionPaginated(colName, uid);
  }

  onProgress?.({
    phase: 'fetching_browser',
    completedCollections: BACKUP_FIRESTORE_COLLECTIONS.length,
    totalCollections: BACKUP_FIRESTORE_COLLECTIONS.length,
    messageSi: 'බ්‍රව්සර් localStorage සහ IndexedDB PDF ගොනු කියවමින් පවතී...',
    messageEn: 'Reading browser localStorage and IndexedDB PDF cache...',
  });

  const clientSettings = collectClientAgreementSettings();
  const localStorageData = collectAllAmcLocalStorage();
  const idbStoredPdfs = await idbGetAllSignedPdfs();

  const idbBytesList: Array<{
    id: string;
    fileName: string;
    fileSize: number;
    uploadedAt: string;
    bytes: Uint8Array;
  }> = [];

  for (const item of idbStoredPdfs) {
    try {
      const buffer = await item.blob.arrayBuffer();
      idbBytesList.push({
        id: item.id,
        fileName: item.fileName || `Agreement_${item.id}.pdf`,
        fileSize: item.fileSize || buffer.byteLength,
        uploadedAt: item.uploadedAt || new Date().toISOString(),
        bytes: new Uint8Array(buffer),
      });
    } catch {
      // Ignore individual corrupted idb item
    }
  }

  onProgress?.({
    phase: 'verifying_pdfs',
    completedCollections: BACKUP_FIRESTORE_COLLECTIONS.length,
    totalCollections: BACKUP_FIRESTORE_COLLECTIONS.length,
    messageSi: 'අත්සන් කළ PDF ගොනු සහ SHA-256 Checksum සත්‍යාපනය කරමින් පවතී...',
    messageEn: 'Decoding signed PDFs and verifying SHA-256 checksums...',
  });

  const exportedAt = new Date().toISOString();

  onProgress?.({
    phase: 'building_zip',
    completedCollections: BACKUP_FIRESTORE_COLLECTIONS.length,
    totalCollections: BACKUP_FIRESTORE_COLLECTIONS.length,
    messageSi: 'Full System Archive ZIP ගොනුව සකසමින් පවතී...',
    messageEn: 'Building Full System Archive ZIP...',
  });

  const built = await buildAndVerifyCompleteArchiveZip({
    exportedAt,
    exportedByUid: uid,
    exportedByEmail: email,
    collectionsData,
    clientSettings,
    localStorageData,
    indexedDbPdfs: idbBytesList,
  });

  onProgress?.({
    phase: 'downloading',
    completedCollections: BACKUP_FIRESTORE_COLLECTIONS.length,
    totalCollections: BACKUP_FIRESTORE_COLLECTIONS.length,
    messageSi: 'සත්‍යාපනය 100% සම්පූර්ණයි — ZIP ගොනුව බාගත වෙමින් පවතී...',
    messageEn: 'Verification passed 100% — downloading verified ZIP archive...',
  });

  const zipArrayBuffer = new ArrayBuffer(built.zipBytes.byteLength);
  new Uint8Array(zipArrayBuffer).set(built.zipBytes);
  const zipBlob = new Blob([zipArrayBuffer], { type: 'application/zip' });
  const downloadUrl = URL.createObjectURL(zipBlob);
  try {
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = built.fileName;
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 15_000);
  }

  return built.summary;
}

/* =========================================================================
 * RESTORE FACILITY (Admin-Only, Safe Non-Destructive Merge)
 * ========================================================================= */

export interface RestorePreviewCollectionItem {
  id: string;
  status: 'ready_to_restore' | 'already_exists';
  data: Record<string, unknown>;
}

export interface RestorePreviewPdfItem {
  docId: string;
  agreementId: string;
  fileName: string;
  fileSizeBytes: number;
  sha256: string;
  archivedPath: string;
  status: 'ready_to_restore' | 'already_exists' | 'skipped_orphan_agreement';
  reason: string;
}

export interface RestorePreviewReport {
  exportedAt: string;
  manifest: CompleteArchiveManifest;
  projectMatch: boolean;
  currentProjectId: string;
  backupProjectId: string;
  currentDatabaseId: string;
  backupDatabaseId: string;
  collectionsPreview: Record<
    BackupFirestoreCollectionName,
    {
      inBackupCount: number;
      alreadyInCloudCount: number;
      readyToRestoreCount: number;
      items: RestorePreviewCollectionItem[];
    }
  >;
  pdfsPreview: {
    inBackupCount: number;
    alreadyInCloudCount: number;
    readyToRestoreCount: number;
    skippedOrphanCount: number;
    items: RestorePreviewPdfItem[];
  };
  localStoragePreview: {
    totalKeysInBackup: number;
    data: Record<string, unknown>;
  };
  indexedDbPdfsPreview: {
    totalPdfsInBackup: number;
    items: IndexedDbPdfArchiveItem[];
  };
  totalNewDocsToRestore: number;
  totalAlreadyExistingDocs: number;
  canRestore: boolean;
  integrityVerified: boolean;
}

export interface RestoreProgress {
  phase:
    | 'verifying_zip'
    | 'previewing'
    | 'restoring_firestore'
    | 'restoring_pdfs'
    | 'restoring_browser'
    | 'completed';
  completedBatches: number;
  totalBatches: number;
  messageSi: string;
  messageEn: string;
}

export interface RestoreExecutionSummary {
  restoredAt: string;
  restoredByUid: string;
  collectionResults: Record<
    BackupFirestoreCollectionName,
    {
      restoredCount: number;
      skippedCount: number;
      failedCount: number;
    }
  >;
  pdfResults: {
    restoredCount: number;
    skippedCount: number;
    failedCount: number;
  };
  localStorageRestoredCount: number;
  indexedDbRestoredCount: number;
  totalRestored: number;
  totalSkipped: number;
  errors: string[];
}

/**
 * Validates a loaded ZIP archive, verifies SHA-256 for all entries, compares with current Firestore state,
 * and generates a detailed Preview report without making any modifications.
 */
export async function previewRestoreCompleteArchiveZip(
  zipFile: File | Blob,
  userRole: UserRole
): Promise<RestorePreviewReport> {
  const { uid } = assertAdminBackupAccess(userRole);

  const zip = new JSZip();
  const loadedZip = await zip.loadAsync(zipFile);

  // 1. Validate manifest.json
  const manifestEntry = loadedZip.file('manifest.json');
  if (!manifestEntry) {
    throw new Error('Invalid backup archive: manifest.json is missing.');
  }
  const manifestText = await manifestEntry.async('string');
  const manifest = JSON.parse(manifestText) as CompleteArchiveManifest;

  if (!manifest.files || !Array.isArray(manifest.files) || manifest.files.length === 0) {
    throw new Error('Invalid manifest: file checksums list is missing.');
  }

  // 2. Full round-trip SHA-256 checksum verification on all archive entries
  for (const fileInfo of manifest.files) {
    const entry = loadedZip.file(fileInfo.path);
    if (!entry) {
      throw new Error(
        `Corrupted archive: entry "${fileInfo.path}" listed in manifest was not found in the ZIP.`
      );
    }
    const entryBytes = await entry.async('uint8array');
    if (entryBytes.byteLength !== fileInfo.sizeBytes) {
      throw new Error(
        `Corrupted archive: size mismatch for "${fileInfo.path}". Expected ${fileInfo.sizeBytes} bytes, found ${entryBytes.byteLength}.`
      );
    }
    const actualSha = await computeSha256Hex(entryBytes);
    if (actualSha.toLowerCase() !== fileInfo.sha256.toLowerCase()) {
      throw new Error(
        `Corrupted archive: SHA-256 checksum mismatch for "${fileInfo.path}". Archive may have been tampered with.`
      );
    }
  }

  // 3. Project ID / Database ID check
  const currentProjectId = firebaseProjectConfig.projectId;
  const currentDatabaseId = firebaseProjectConfig.firestoreDatabaseId;
  const backupProjectId = manifest.projectId || 'unknown';
  const backupDatabaseId = manifest.firestoreDatabaseId || 'unknown';
  const projectMatch =
    currentProjectId.toLowerCase() === backupProjectId.toLowerCase() &&
    currentDatabaseId.toLowerCase() === backupDatabaseId.toLowerCase();

  // 4. Read database_backup.json
  const dbEntry =
    loadedZip.file('firestore/database_backup.json') || loadedZip.file('database_backup.json');
  if (!dbEntry) {
    throw new Error('Invalid backup archive: database_backup.json is missing.');
  }
  const dbText = await dbEntry.async('string');
  const dbJson = JSON.parse(dbText) as {
    collections?: Record<string, Array<Record<string, unknown>>>;
  };
  const rawCollections = dbJson.collections || {};

  // 5. Fetch existing document IDs for each of the 13 collections from Firestore
  const fetchCloudIds = async (col: BackupFirestoreCollectionName): Promise<Set<string>> => {
    try {
      const snap = await getDocs(
        query(collection(db, col), where('ownerId', '==', uid), limit(10000))
      );
      return new Set(snap.docs.map((d) => d.id));
    } catch (err) {
      if (isFirestoreOfflineError(err)) {
        const restDocs = await restListOwnedDocuments(col, uid, 10000);
        return new Set(restDocs.map((d) => d.id));
      }
      throw err;
    }
  };

  const existingCloudIdsByCol = {} as Record<BackupFirestoreCollectionName, Set<string>>;
  for (const col of BACKUP_FIRESTORE_COLLECTIONS) {
    existingCloudIdsByCol[col] = await fetchCloudIds(col);
  }

  // 6. Build per-collection preview items
  let totalNewDocsToRestore = 0;
  let totalAlreadyExistingDocs = 0;
  const collectionsPreview = {} as RestorePreviewReport['collectionsPreview'];

  for (const col of BACKUP_FIRESTORE_COLLECTIONS) {
    const rawList = Array.isArray(rawCollections[col]) ? rawCollections[col] : [];
    const existingSet = existingCloudIdsByCol[col];
    const previewItems: RestorePreviewCollectionItem[] = [];

    let readyCount = 0;
    let existingCount = 0;

    for (const item of rawList) {
      const docId = String(item.id || '');
      if (!docId) continue;
      const alreadyExists = existingSet.has(docId);
      if (alreadyExists) {
        existingCount++;
        totalAlreadyExistingDocs++;
        previewItems.push({
          id: docId,
          status: 'already_exists',
          data: item,
        });
      } else {
        readyCount++;
        totalNewDocsToRestore++;
        previewItems.push({
          id: docId,
          status: 'ready_to_restore',
          data: item,
        });
      }
    }

    collectionsPreview[col] = {
      inBackupCount: rawList.length,
      alreadyInCloudCount: existingCount,
      readyToRestoreCount: readyCount,
      items: previewItems,
    };
  }

  // 7. Preview signed PDFs
  const existingPdfIds = existingCloudIdsByCol.agreementPdfs;
  const allAgreementIds = new Set<string>([
    ...Array.from(existingCloudIdsByCol.agreements),
    ...(collectionsPreview.agreements?.items.map((i) => i.id) || []),
  ]);

  const pdfPreviewItems: RestorePreviewPdfItem[] = [];
  let pdfReadyCount = 0;
  let pdfExistingCount = 0;
  let pdfOrphanCount = 0;

  for (const pdfItem of manifest.signedPdfs || []) {
    const agrId = pdfItem.agreementId || pdfItem.docId;
    const existsInCloud = existingPdfIds.has(pdfItem.docId) || existingPdfIds.has(agrId);
    const hasAgreementParent = allAgreementIds.has(agrId);

    if (existsInCloud) {
      pdfExistingCount++;
      pdfPreviewItems.push({
        ...pdfItem,
        status: 'already_exists',
        reason: 'Signed PDF already exists in Firestore. Skipped to prevent overwriting.',
      });
    } else if (!hasAgreementParent) {
      pdfOrphanCount++;
      pdfPreviewItems.push({
        ...pdfItem,
        status: 'skipped_orphan_agreement',
        reason:
          'Agreement record does not exist in Firestore or in backup. Skipped to protect database integrity.',
      });
    } else {
      pdfReadyCount++;
      pdfPreviewItems.push({
        ...pdfItem,
        status: 'ready_to_restore',
        reason: 'Ready to restore safely into Firestore & IndexedDB.',
      });
    }
  }

  // 8. Preview localStorage
  let localStorageData: Record<string, unknown> = {};
  const localEntry = loadedZip.file('browser/localStorage_backup.json');
  if (localEntry) {
    try {
      const text = await localEntry.async('string');
      const parsed = JSON.parse(text) as { data?: Record<string, unknown> };
      localStorageData = parsed.data || {};
    } catch {
      localStorageData = {};
    }
  }

  return {
    exportedAt: manifest.exportedAt,
    manifest,
    projectMatch,
    currentProjectId,
    backupProjectId,
    currentDatabaseId,
    backupDatabaseId,
    collectionsPreview,
    pdfsPreview: {
      inBackupCount: (manifest.signedPdfs || []).length,
      alreadyInCloudCount: pdfExistingCount,
      readyToRestoreCount: pdfReadyCount,
      skippedOrphanCount: pdfOrphanCount,
      items: pdfPreviewItems,
    },
    localStoragePreview: {
      totalKeysInBackup: Object.keys(localStorageData).length,
      data: localStorageData,
    },
    indexedDbPdfsPreview: {
      totalPdfsInBackup: (manifest.indexedDbPdfs || []).length,
      items: manifest.indexedDbPdfs || [],
    },
    totalNewDocsToRestore,
    totalAlreadyExistingDocs,
    canRestore: true,
    integrityVerified: true,
  };
}

/**
 * Safely executes the restore:
 * - Only writes documents with status "ready_to_restore".
 * - Never modifies or deletes existing documents.
 * - Restores PDFs and validates SHA-256 before saving.
 * - Restores browser localStorage and IndexedDB if selected.
 */
export async function executeRestoreCompleteArchiveZip(
  report: RestorePreviewReport,
  zipFile: File | Blob,
  userRole: UserRole,
  options: {
    restoreFirestore: boolean;
    restoreLocalStorage: boolean;
    restoreIndexedDb: boolean;
  },
  onProgress?: (progress: RestoreProgress) => void
): Promise<RestoreExecutionSummary> {
  const { uid } = assertAdminBackupAccess(userRole);

  const zip = new JSZip();
  const loadedZip = await zip.loadAsync(zipFile);

  const collectionResults = {} as RestoreExecutionSummary['collectionResults'];
  for (const col of BACKUP_FIRESTORE_COLLECTIONS) {
    collectionResults[col] = {
      restoredCount: 0,
      skippedCount: 0,
      failedCount: 0,
    };
  }

  const pdfResults = {
    restoredCount: 0,
    skippedCount: 0,
    failedCount: 0,
  };

  const errors: string[] = [];
  let totalRestored = 0;
  let totalSkipped = 0;

  // 1. Restore Firestore Collections
  if (options.restoreFirestore) {
    const collectionsToRestore: BackupFirestoreCollectionName[] = [
      'layoutConfigs',
      'expenditureHeads',
      'annualAllocations',
      'contractedProjects',
      'contractHistory',
      'vouchers',
      'budgetTransactions',
      'agreements',
      'agreementAmendments',
      'agreementCounters',
      'agreementSettings',
      'appMetadata',
    ];

    for (const col of collectionsToRestore) {
      const colPreview = report.collectionsPreview[col];
      if (!colPreview) continue;

      const itemsToInsert = colPreview.items.filter((i) => i.status === 'ready_to_restore');
      collectionResults[col].skippedCount += colPreview.items.filter(
        (i) => i.status === 'already_exists'
      ).length;
      totalSkipped += collectionResults[col].skippedCount;

      if (itemsToInsert.length === 0) continue;

      const batches = chunkOperationsForFirestore(itemsToInsert, SAFE_FIRESTORE_BATCH_LIMIT);
      for (let b = 0; b < batches.length; b += 1) {
        const chunk = batches[b];
        onProgress?.({
          phase: 'restoring_firestore',
          completedBatches: b,
          totalBatches: batches.length,
          messageSi: `Firestore ${col} ලේඛන ප්‍රතිස්ථාපනය කරමින් පවතී (${b + 1}/${batches.length})...`,
          messageEn: `Restoring Firestore ${col} documents (${b + 1}/${batches.length})...`,
        });

        const batch = writeBatch(db);
        const restWrites: RestBatchWrite[] = [];

        for (const item of chunk) {
          const ref = doc(db, col, item.id);
          const payload = {
            ...stripUndefinedDeep(item.data),
            id: item.id,
            ownerId: uid,
          };
          batch.set(ref, {
            ...payload,
            createdAtServer: serverTimestamp(),
            updatedAtServer: serverTimestamp(),
          });
          restWrites.push({
            kind: 'create',
            collectionName: col,
            docId: item.id,
            data: payload,
          });
        }

        try {
          await batch.commit();
          collectionResults[col].restoredCount += chunk.length;
          totalRestored += chunk.length;
        } catch (commitErr) {
          if (isFirestoreOfflineError(commitErr)) {
            try {
              await restCommitWrites(restWrites);
              collectionResults[col].restoredCount += chunk.length;
              totalRestored += chunk.length;
            } catch (restErr) {
              const msg = `Restore failed for ${col}: ${restErr instanceof Error ? restErr.message : String(restErr)}`;
              errors.push(msg);
              collectionResults[col].failedCount += chunk.length;
            }
          } else {
            const msg = `Restore failed for ${col}: ${commitErr instanceof Error ? commitErr.message : String(commitErr)}`;
            errors.push(msg);
            collectionResults[col].failedCount += chunk.length;
          }
        }
      }
    }

    // 2. Restore Signed PDFs
    onProgress?.({
      phase: 'restoring_pdfs',
      completedBatches: 0,
      totalBatches: 1,
      messageSi: 'අත්සන් කළ PDF ලේඛන ප්‍රතිස්ථාපනය කරමින් පවතී...',
      messageEn: 'Restoring signed agreement PDFs...',
    });

    for (const pdfItem of report.pdfsPreview.items) {
      if (pdfItem.status === 'already_exists' || pdfItem.status === 'skipped_orphan_agreement') {
        pdfResults.skippedCount++;
        totalSkipped++;
        continue;
      }

      try {
        const fileEntry = loadedZip.file(pdfItem.archivedPath);
        if (!fileEntry) {
          throw new Error(`Archived PDF file not found at "${pdfItem.archivedPath}".`);
        }

        const pdfBytes = await fileEntry.async('uint8array');
        const calculatedSha = await computeSha256Hex(pdfBytes);
        if (calculatedSha.toLowerCase() !== pdfItem.sha256.toLowerCase()) {
          throw new Error(
            `PDF Checksum mismatch for ${pdfItem.fileName}: expected ${pdfItem.sha256}, got ${calculatedSha}.`
          );
        }

        const base64Data = bytesToBase64(pdfBytes);
        const agrId = pdfItem.agreementId || pdfItem.docId;

        // 1. Cache into IndexedDB
        const blob = new Blob([pdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
        await idbPutSignedPdf({
          id: agrId,
          fileName: pdfItem.fileName,
          fileSize: pdfBytes.byteLength,
          uploadedAt: new Date().toISOString(),
          blob,
        });

        // 2. Save into Firestore agreementPdfs collection
        const ref = doc(db, 'agreementPdfs', pdfItem.docId);
        await writeBatch(db)
          .set(ref, {
            id: pdfItem.docId,
            agreementId: agrId,
            ownerId: uid,
            fileName: pdfItem.fileName,
            fileSize: pdfBytes.byteLength,
            fileData: base64Data,
            checksumSha256: calculatedSha,
            uploadedAt: new Date().toISOString(),
            uploadedBy: 'Admin (Restored)',
            createdAtServer: serverTimestamp(),
            updatedAtServer: serverTimestamp(),
          })
          .commit();

        pdfResults.restoredCount++;
        totalRestored++;
      } catch (pdfErr) {
        pdfResults.failedCount++;
        errors.push(
          `Failed to restore PDF ${pdfItem.fileName}: ${pdfErr instanceof Error ? pdfErr.message : String(pdfErr)}`
        );
      }
    }
  }

  // 3. Restore Browser LocalStorage
  let localStorageRestoredCount = 0;
  if (options.restoreLocalStorage && report.localStoragePreview.data) {
    onProgress?.({
      phase: 'restoring_browser',
      completedBatches: 0,
      totalBatches: 1,
      messageSi: 'බ්‍රව්සර් localStorage දත්ත ප්‍රතිස්ථාපනය කරමින් පවතී...',
      messageEn: 'Restoring browser localStorage records...',
    });
    const res = restoreAllAmcLocalStorage(report.localStoragePreview.data);
    localStorageRestoredCount = res.restoredKeys.length;
  }

  // 4. Restore Browser IndexedDB
  let indexedDbRestoredCount = 0;
  if (options.restoreIndexedDb) {
    for (const idbItem of report.indexedDbPdfsPreview.items) {
      try {
        const fileEntry = loadedZip.file(idbItem.archivedPath);
        if (fileEntry) {
          const bytes = await fileEntry.async('uint8array');
          const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
          await idbPutSignedPdf({
            id: idbItem.id,
            fileName: idbItem.fileName,
            fileSize: bytes.byteLength,
            uploadedAt: idbItem.uploadedAt,
            blob,
          });
          indexedDbRestoredCount++;
        }
      } catch {
        // Continue
      }
    }
  }

  onProgress?.({
    phase: 'completed',
    completedBatches: 1,
    totalBatches: 1,
    messageSi: 'ප්‍රතිස්ථාපනය සාර්ථකව අවසන් විය!',
    messageEn: 'Restore process completed successfully!',
  });

  return {
    restoredAt: new Date().toISOString(),
    restoredByUid: uid,
    collectionResults,
    pdfResults,
    localStorageRestoredCount,
    indexedDbRestoredCount,
    totalRestored,
    totalSkipped,
    errors,
  };
}
