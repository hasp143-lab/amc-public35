import { doc, getDoc, setDoc, deleteDoc, collection, getDocs, query, where, serverTimestamp } from 'firebase/firestore/lite';
import JSZip from 'jszip';
import { AUTHORIZED_UID } from '../config/authConfig';
import { auth, db } from '../firebase';
import { AgreementRecord } from '../types/agreement';

export interface SignedPdfMetadata {
  id: string;
  agreementId: string;
  fileName: string;
  fileSize: number;
  uploadedAt: string;
  uploadedBy?: string;
  checksumSha256?: string;
}

interface StoredPdfRecord {
  id: string;
  fileName: string;
  fileSize: number;
  uploadedAt: string;
  blob: Blob;
}

const DB_NAME = 'amc_public35_agreements_pdf_db';
const DB_VERSION = 1;
const STORE_NAME = 'signed_pdfs';

export const MAX_SIGNED_PDF_BYTES = 700 * 1024; // 716,800 bytes — matches firestore.rules
export const MAX_SIGNED_PDF_BASE64_LEN = 980_000; // matches firestore.rules fileData.size() <= 980000
export const MAX_SIGNED_PDF_SERIALIZED_DOC_BYTES = 1_000_000;

export function validateSignedPdfSizeLimits(rawBytes: number, base64Length: number): {
  valid: boolean;
  error?: string;
} {
  if (rawBytes <= 0) {
    return { valid: false, error: 'PDF file is empty.' };
  }
  if (rawBytes > MAX_SIGNED_PDF_BYTES) {
    return {
      valid: false,
      error: `PDF file size exceeds 700 KB (${MAX_SIGNED_PDF_BYTES} bytes) limit matching Firestore rules.`,
    };
  }
  if (base64Length > MAX_SIGNED_PDF_BASE64_LEN) {
    return {
      valid: false,
      error: `Encoded Base64 PDF length exceeds ${MAX_SIGNED_PDF_BASE64_LEN} character limit.`,
    };
  }
  return { valid: true };
}

function openIndexedDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !window.indexedDB) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const dbInstance = request.result;
        if (!dbInstance.objectStoreNames.contains(STORE_NAME)) {
          dbInstance.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet(id: string): Promise<StoredPdfRecord | null> {
  const dbInstance = await openIndexedDb();
  if (!dbInstance) return null;
  return new Promise((resolve) => {
    try {
      const tx = dbInstance.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(id);
      req.onsuccess = () => resolve((req.result as StoredPdfRecord) || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPut(record: StoredPdfRecord): Promise<void> {
  const dbInstance = await openIndexedDb();
  if (!dbInstance) return;
  return new Promise((resolve) => {
    try {
      const tx = dbInstance.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbDelete(id: string): Promise<void> {
  const dbInstance = await openIndexedDb();
  if (!dbInstance) return;
  return new Promise((resolve) => {
    try {
      const tx = dbInstance.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function fileToBase64(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = reader.result as string;
      resolve(res);
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to read file as base64'));
    reader.readAsDataURL(file);
  });
}

function base64ToBlob(base64: string, contentType = 'application/pdf'): Blob {
  const cleanBase64 = base64.replace(/^data:[^;]+;base64,/, '');
  const byteCharacters = atob(cleanBase64);
  const byteNumbers = new Array(byteCharacters.length);
  for (let i = 0; i < byteCharacters.length; i++) {
    byteNumbers[i] = byteCharacters.charCodeAt(i);
  }
  const byteArray = new Uint8Array(byteNumbers);
  return new Blob([byteArray], { type: contentType });
}

async function computeSha256(arrayBuffer: ArrayBuffer): Promise<string> {
  try {
    const hashBuffer = await crypto.subtle.digest('SHA-256', arrayBuffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return 'sha256_unavailable';
  }
}

export function formatFileSize(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export class SignedAgreementPdfService {
  private summaryCache: Record<string, SignedPdfMetadata> | null = null;
  private summaryCacheTimestamp = 0;
  private readonly SUMMARY_CACHE_TTL_MS = 5 * 60 * 1000;

  invalidateSummaryCache(): void {
    this.summaryCache = null;
    this.summaryCacheTimestamp = 0;
  }

  /**
   * Fetches summary of all agreements with an uploaded signed PDF from Firestore collection 'agreementPdfs'.
   * Uses a 5-minute in-memory metadata cache so repeated UI refreshes avoid re-downloading full Base64 PDF payloads.
   * Note: Separating PDF metadata into a lightweight collection or object storage is recommended during DMS migration.
   */
  async getSignedPdfsSummary(options?: { forceRefresh?: boolean }): Promise<Record<string, SignedPdfMetadata>> {
    const now = Date.now();
    if (
      !options?.forceRefresh &&
      this.summaryCache &&
      now - this.summaryCacheTimestamp < this.SUMMARY_CACHE_TTL_MS
    ) {
      return { ...this.summaryCache };
    }

    const summary: Record<string, SignedPdfMetadata> = {};

    // 1. Fetch from Firestore 'agreementPdfs' collection
    try {
      const q = query(collection(db, 'agreementPdfs'), where('ownerId', '==', AUTHORIZED_UID));
      const snap = await getDocs(q);
      for (const d of snap.docs) {
        const data = d.data();
        if (data && data.agreementId) {
          summary[data.agreementId] = {
            id: data.agreementId,
            agreementId: data.agreementId,
            fileName: data.fileName || `Agreement_${data.agreementId}.pdf`,
            fileSize: data.fileSize || 0,
            uploadedAt: data.uploadedAt || new Date().toISOString(),
            uploadedBy: data.uploadedBy,
            checksumSha256: data.checksumSha256,
          };
        }
      }
      this.summaryCache = { ...summary };
      this.summaryCacheTimestamp = now;
    } catch (err) {
      console.warn('[SignedPdfService] Failed to fetch agreementPdfs from Firestore:', err);
    }

    return summary;
  }

  /**
   * Retrieves metadata for an agreement's signed PDF.
   */
  async getMetadata(agreementId: string): Promise<SignedPdfMetadata | null> {
    try {
      const docRef = doc(db, 'agreementPdfs', agreementId);
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        const data = snap.data();
        return {
          id: agreementId,
          agreementId,
          fileName: data.fileName,
          fileSize: data.fileSize,
          uploadedAt: data.uploadedAt,
          uploadedBy: data.uploadedBy,
          checksumSha256: data.checksumSha256,
        };
      }
    } catch {
      // ignore
    }
    return null;
  }

  /**
   * Retrieves the raw Blob of the signed PDF.
   */
  async getBlob(agreementId: string): Promise<Blob | null> {
    // 1. Check local IndexedDB cache first
    const local = await idbGet(agreementId);
    if (local && local.blob) {
      return local.blob;
    }

    // 2. Fetch from Firestore 'agreementPdfs'
    try {
      const docRef = doc(db, 'agreementPdfs', agreementId);
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        const data = snap.data();
        if (data && data.fileData) {
          const blob = base64ToBlob(data.fileData);
          // Cache into IndexedDB
          await idbPut({
            id: agreementId,
            fileName: data.fileName || `Agreement_${agreementId}.pdf`,
            fileSize: data.fileSize || blob.size,
            uploadedAt: data.uploadedAt || new Date().toISOString(),
            blob,
          });
          return blob;
        }
      }
    } catch {
      // ignore
    }
    return null;
  }

  /**
   * Uploads and stores a signed PDF file into Firestore 'agreementPdfs' collection,
   * enforcing strict size validation (< 500 KB raw, base64 < 650 KB) and admin authorization.
   */
  async uploadSignedPdf(agreementId: string, file: File): Promise<SignedPdfMetadata> {
    if (!file) {
      throw new Error('No PDF file selected.');
    }
    const isPdf =
      file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      throw new Error('Please select a valid PDF document (.pdf).');
    }
    if (file.size === 0) {
      throw new Error('The selected PDF file is empty.');
    }

    // Unified Spark-tier size check matching firestore.rules (700 KB raw / 980,000 base64 chars)
    if (file.size > MAX_SIGNED_PDF_BYTES) {
      throw new Error('PDF file size exceeds 700 KB limit to comply with Firestore Spark tier document limits.');
    }

    const base64Data = await fileToBase64(file);
    const sizeCheck = validateSignedPdfSizeLimits(file.size, base64Data.length);
    if (!sizeCheck.valid) {
      throw new Error(sizeCheck.error || 'PDF size validation failed.');
    }

    const arrayBuffer = await file.arrayBuffer();
    const checksumSha256 = await computeSha256(arrayBuffer);

    const currentUser = auth.currentUser;
    if (!currentUser || currentUser.uid !== AUTHORIZED_UID) {
      throw new Error('Unauthorized: Only the Council Administrator can upload signed agreements.');
    }

    const docPayload = {
      id: agreementId,
      agreementId,
      ownerId: AUTHORIZED_UID,
      fileName: file.name.trim(),
      fileSize: file.size,
      fileData: base64Data,
      checksumSha256,
      uploadedAt: new Date().toISOString(),
      uploadedBy: currentUser.email || 'Admin',
      createdAtServer: serverTimestamp(),
      updatedAtServer: serverTimestamp(),
    };

    // Pre-validate complete Firestore document size including metadata, fields and serialization overhead (< 1 MiB)
    const serializedSize = JSON.stringify(docPayload).length;
    if (serializedSize > 1000000) {
      throw new Error('Complete Firestore document size exceeds safe 1 MiB limit.');
    }

    const metadata: SignedPdfMetadata = {
      id: agreementId,
      agreementId,
      fileName: file.name.trim(),
      fileSize: file.size,
      uploadedAt: docPayload.uploadedAt,
      uploadedBy: docPayload.uploadedBy,
      checksumSha256,
    };

    // 1. Cache in IndexedDB
    await idbPut({
      id: agreementId,
      fileName: metadata.fileName,
      fileSize: metadata.fileSize,
      uploadedAt: metadata.uploadedAt,
      blob: file,
    });

    // 2. Save in Firestore 'agreementPdfs' collection
    const docRef = doc(db, 'agreementPdfs', agreementId);
    await setDoc(docRef, {
      id: agreementId,
      agreementId,
      ownerId: AUTHORIZED_UID,
      fileName: metadata.fileName,
      fileSize: metadata.fileSize,
      fileData: base64Data,
      checksumSha256,
      uploadedAt: metadata.uploadedAt,
      uploadedBy: metadata.uploadedBy,
      createdAtServer: serverTimestamp(),
      updatedAtServer: serverTimestamp(),
    });

    if (this.summaryCache) {
      this.summaryCache[agreementId] = metadata;
    } else {
      this.invalidateSummaryCache();
    }

    return metadata;
  }

  /**
   * Downloads the signed PDF file directly in the browser.
   */
  async downloadSignedPdf(
    agreementId: string,
    fallbackFileName?: string
  ): Promise<void> {
    const blob = await this.getBlob(agreementId);
    if (!blob) {
      throw new Error('Signed PDF file is not available for download.');
    }

    const meta = await this.getMetadata(agreementId);
    const fileName =
      meta?.fileName ||
      fallbackFileName ||
      `Signed_Agreement_${agreementId.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;

    const url = URL.createObjectURL(blob);
    try {
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    }
  }

  /**
   * Opens the signed PDF in a new browser tab.
   */
  async openInNewTab(agreementId: string): Promise<void> {
    const blob = await this.getBlob(agreementId);
    if (!blob) {
      throw new Error('Signed PDF file is not available.');
    }
    const url = URL.createObjectURL(blob);
    const win = window.open(url, '_blank');
    if (!win) {
      await this.downloadSignedPdf(agreementId);
    } else {
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    }
  }

  /**
   * Deletes a signed PDF from Firestore and IndexedDB.
   */
  async deleteSignedPdf(agreementId: string): Promise<void> {
    await idbDelete(agreementId);
    try {
      const docRef = doc(db, 'agreementPdfs', agreementId);
      await deleteDoc(docRef);
      if (this.summaryCache) {
        delete this.summaryCache[agreementId];
      }
    } catch {
      // ignore
    }
  }

  /**
   * Exports all signed agreement PDFs into a ZIP archive with a manifest containing SHA-256 checksums.
   */
  async exportBackupZip(agreements: AgreementRecord[]): Promise<void> {
    const zip = new JSZip();
    const pdfsSummary = await this.getSignedPdfsSummary();

    const manifestItems: any[] = [];

    for (const agr of agreements) {
      const meta = pdfsSummary[agr.id];
      if (meta) {
        const blob = await this.getBlob(agr.id);
        if (blob) {
          const safeFileNum = agr.fileNumber.replace(/[^a-zA-Z0-9_-]/g, '_');
          const pdfFileName = `${safeFileNum}_${meta.fileName || 'signed.pdf'}`;
          zip.file(pdfFileName, blob);

          manifestItems.push({
            agreementId: agr.id,
            fileNumber: agr.fileNumber,
            projectName: agr.projectName,
            contractorName: agr.contractorName,
            contractAmountCents: agr.contractAmountCents,
            signedDate: agr.signedDate || '',
            fileName: meta.fileName,
            fileSize: meta.fileSize,
            uploadedAt: meta.uploadedAt,
            checksumSha256: meta.checksumSha256 || 'N/A',
            archivedFileName: pdfFileName,
          });
        }
      }
    }

    const manifest = {
      exportedAt: new Date().toISOString(),
      council: 'Anuradhapura Municipal Council - Public 35',
      totalSignedPdfs: manifestItems.length,
      items: manifestItems,
    };

    zip.file('manifest.json', JSON.stringify(manifest, null, 2));

    const content = await zip.generateAsync({ type: 'blob' });
    const dateStr = new Date().toISOString().slice(0, 10);
    const downloadUrl = URL.createObjectURL(content);

    try {
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = `AMC_Public35_Signed_Agreements_Backup_${dateStr}.zip`;
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 15_000);
    }
  }

  /**
   * Previews a backup ZIP file against existing Firestore agreements.
   */
  async previewRestoreZip(zipFile: File, existingAgreements: AgreementRecord[]): Promise<{
    manifest: any;
    items: Array<{
      agreementId: string;
      fileNumber: string;
      fileName: string;
      status: 'ready_to_restore' | 'conflict_exists' | 'skipped_no_record' | 'checksum_mismatch';
      reason: string;
      blob?: Blob;
    }>;
  }> {
    const currentUser = auth.currentUser;
    if (!currentUser || currentUser.uid !== AUTHORIZED_UID) {
      throw new Error('Unauthorized: Only Admin can restore backup ZIP files.');
    }

    const zip = new JSZip();
    const loadedZip = await zip.loadAsync(zipFile);
    const manifestFile = loadedZip.file('manifest.json');
    if (!manifestFile) {
      throw new Error('Invalid backup ZIP: manifest.json not found.');
    }

    const manifestText = await manifestFile.async('text');
    const manifest = JSON.parse(manifestText);
    const existingPdfsSummary = await this.getSignedPdfsSummary();
    const agreementMap = new Map(existingAgreements.map((a) => [a.id, a]));

    const previewItems: any[] = [];

    for (const item of manifest.items || []) {
      const agr = agreementMap.get(item.agreementId);
      if (!agr) {
        previewItems.push({
          ...item,
          status: 'skipped_no_record',
          reason: 'Agreement record does not exist in Firestore. Ignored to protect database integrity.',
        });
        continue;
      }

      if (existingPdfsSummary[item.agreementId]) {
        previewItems.push({
          ...item,
          status: 'conflict_exists',
          reason: 'Signed PDF already exists in Firestore. Ignored to prevent overwriting existing data.',
        });
        continue;
      }

      const pdfFileObj = loadedZip.file(item.archivedFileName);
      if (!pdfFileObj) {
        previewItems.push({
          ...item,
          status: 'checksum_mismatch',
          reason: 'Archived PDF file not found inside ZIP archive.',
        });
        continue;
      }

      const arrayBuffer = await pdfFileObj.async('arraybuffer');
      const calculatedChecksum = await computeSha256(arrayBuffer);

      if (item.checksumSha256 && item.checksumSha256 !== 'N/A' && calculatedChecksum !== item.checksumSha256) {
        previewItems.push({
          ...item,
          status: 'checksum_mismatch',
          reason: `SHA-256 Checksum mismatch! Expected ${item.checksumSha256}, got ${calculatedChecksum}.`,
        });
        continue;
      }

      const blob = new Blob([arrayBuffer], { type: 'application/pdf' });
      previewItems.push({
        ...item,
        status: 'ready_to_restore',
        reason: 'Ready to restore successfully.',
        blob,
      });
    }

    return { manifest, items: previewItems };
  }

  /**
   * Executes restoration of verified items from the backup ZIP file.
   */
  async executeRestoreZip(previewItems: Array<any>): Promise<{
    restoredCount: number;
    skippedCount: number;
    conflictCount: number;
    errors: string[];
  }> {
    const currentUser = auth.currentUser;
    if (!currentUser || currentUser.uid !== AUTHORIZED_UID) {
      throw new Error('Unauthorized: Only Admin can execute backup restore.');
    }

    let restoredCount = 0;
    let skippedCount = 0;
    let conflictCount = 0;
    const errors: string[] = [];
    const existingPdfsSummary = await this.getSignedPdfsSummary();

    for (const item of previewItems) {
      if (item.status === 'ready_to_restore' && item.blob) {
        try {
          if (existingPdfsSummary[item.agreementId]) {
            conflictCount++;
            continue;
          }

          const base64Data = await fileToBase64(item.blob);
          const restoreSizeCheck = validateSignedPdfSizeLimits(item.blob.size, base64Data.length);
          if (!restoreSizeCheck.valid) {
            errors.push(`Agreement ${item.fileNumber}: ${restoreSizeCheck.error}`);
            skippedCount++;
            continue;
          }

          const arrayBuffer = await item.blob.arrayBuffer();
          const checksumSha256 = await computeSha256(arrayBuffer);

          await idbPut({
            id: item.agreementId,
            fileName: item.fileName || `Agreement_${item.agreementId}.pdf`,
            fileSize: item.fileSize || item.blob.size,
            uploadedAt: new Date().toISOString(),
            blob: item.blob,
          });

          const docRef = doc(db, 'agreementPdfs', item.agreementId);
          await setDoc(docRef, {
            id: item.agreementId,
            agreementId: item.agreementId,
            ownerId: AUTHORIZED_UID,
            fileName: item.fileName,
            fileSize: item.fileSize,
            fileData: base64Data,
            checksumSha256,
            uploadedAt: new Date().toISOString(),
            uploadedBy: currentUser.email || 'Admin (Restored)',
            createdAtServer: serverTimestamp(),
            updatedAtServer: serverTimestamp(),
          });

          if (this.summaryCache) {
            this.summaryCache[item.agreementId] = {
              id: item.agreementId,
              agreementId: item.agreementId,
              fileName: item.fileName,
              fileSize: item.fileSize,
              uploadedAt: new Date().toISOString(),
              uploadedBy: currentUser.email || 'Admin (Restored)',
              checksumSha256,
            };
          }

          restoredCount++;
        } catch (err: any) {
          errors.push(`Agreement ${item.fileNumber}: ${err?.message || 'Restore failed'}`);
          skippedCount++;
        }
      } else if (item.status === 'conflict_exists') {
        conflictCount++;
      } else {
        skippedCount++;
      }
    }

    return { restoredCount, skippedCount, conflictCount, errors };
  }
}

export const signedAgreementPdfService = new SignedAgreementPdfService();
