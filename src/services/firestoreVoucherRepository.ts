import {
  collection,
  deleteDoc,
  deleteField,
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
import { AUTHORIZED_UID, OFFICER_UID, PUBLIC_UID } from '../config/authConfig';
import { DEFAULT_LAYOUT_CONFIG, DEMO_VOUCHERS } from '../data/demoVouchers';
import { auth, db } from '../firebase';
import { General35LayoutConfig, VoucherRecord } from '../types/voucher';
import { handleFirestoreError, OperationType } from '../utils/firestoreErrors';
import { chunkOperationsForFirestore } from '../utils/migrationUtils';
import {
  isFirestoreOfflineError,
  RestBatchWrite,
  restCommitWrites,
  restDeleteDocument,
  restGetDocument,
  restListOwnedDocuments,
  restUpsertDocument,
} from './firestoreRestFallback';
import {
  deduplicateVouchersById,
  normalizeLayoutConfig,
  normalizeVoucherRecord,
  VoucherRepository,
} from './voucherRepository';

const VOUCHERS_COLLECTION = 'vouchers';
const LAYOUT_CONFIGS_COLLECTION = 'layoutConfigs';
const DEFAULT_LAYOUT_DOC_ID = 'default';

export function requireAuthorizedUid(operationType: OperationType, path: string): string {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    handleFirestoreError(new Error('User must be authenticated to access Firestore.'), operationType, path);
  }
  const isReadOnly = Boolean((OFFICER_UID && uid === OFFICER_UID) || (PUBLIC_UID && uid === PUBLIC_UID));
  const isAdmin = Boolean(AUTHORIZED_UID && uid === AUTHORIZED_UID);

  if (!isAdmin && !isReadOnly) {
    handleFirestoreError(new Error('Unauthorized account UID.'), operationType, path);
  }

  // Strictly block View-Only users (Officers / Public) from any create/update/delete mutation operation
  if (isReadOnly && operationType !== OperationType.GET && operationType !== OperationType.LIST) {
    handleFirestoreError(
      new Error('Public and Officer users have view-only access. Modification operations are restricted to the Council Administrator.'),
      operationType,
      path
    );
  }

  return uid;
}

export function stripUndefinedDeep<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val === undefined) continue;
    if (Array.isArray(val)) {
      out[key] = val.map((item) =>
        item && typeof item === 'object' && !Array.isArray(item)
          ? stripUndefinedDeep(item as Record<string, unknown>)
          : item
      );
    } else {
      out[key] = val;
    }
  }
  return out;
}

function buildVoucherUpdatePayload(record: VoucherRecord, updatedAt: string): Record<string, unknown> {
  return {
    isDemo: Boolean(record.isDemo),
    voucherNumber: record.voucherNumber,
    voucherDate: record.voucherDate,
    chequeNumber: record.chequeNumber ?? '',
    chequeDate: record.chequeDate ?? '',
    projectNumber: record.projectNumber ?? '',
    projectName: record.projectName ?? '',
    voteHead: record.voteHead ?? '',
    objectCode: record.objectCode ?? '',
    department: record.department ?? '',
    station: record.station ?? '',
    warrantRef: record.warrantRef ?? '',
    contractorCategory: record.contractorCategory,
    contractorName: record.contractorName,
    contractorAddress: record.contractorAddress ?? '',
    contractorRegOrNic: record.contractorRegOrNic ?? '',
    contractorVatReg: record.contractorVatReg ?? '',
    paymentParticulars: record.paymentParticulars,
    lineItems: (record.lineItems ?? []).map((li) => stripUndefinedDeep({ ...li })),
    grossAmountInput: record.grossAmountInput,
    enableSscl: Boolean(record.enableSscl),
    enableVat: Boolean(record.enableVat),
    taxBasis: record.taxBasis,
    retentionPercentInput: record.retentionPercentInput ?? '',
    retentionAmountInput: record.retentionAmountInput ?? '',
    additionalWithholdings: (record.additionalWithholdings ?? []).map((wh) =>
      stripUndefinedDeep({ ...wh })
    ),
    otherDeductionsInput: record.otherDeductionsInput ?? '',
    otherDeductionsLabel: record.otherDeductionsLabel ?? '',
    reverseNotes: record.reverseNotes ?? '',
    payeeReceiptName: record.payeeReceiptName ?? '',
    stampDutyNote: record.stampDutyNote ?? '',
    expenditureHeadId: record.expenditureHeadId ? record.expenditureHeadId : deleteField(),
    contractId: record.contractId ? record.contractId : deleteField(),
    financialYear: record.financialYear ? record.financialYear : deleteField(),
    paymentStatus: record.paymentStatus ?? 'draft',
    paidDate: record.paidDate ? record.paidDate : deleteField(),
    updatedAt,
    updatedAtServer: serverTimestamp(),
  };
}

function pickLayoutConfigFields(config: General35LayoutConfig): General35LayoutConfig {
  return {
    formCodeSinhala: config.formCodeSinhala,
    formCodeEnglish: config.formCodeEnglish,
    councilNameSinhala: config.councilNameSinhala,
    councilNameEnglish: config.councilNameEnglish,
    departmentSinhala: config.departmentSinhala,
    departmentEnglish: config.departmentEnglish,
    printLanguage: config.printLanguage,
    printFontStyle: config.printFontStyle,
    showFormBorders: Boolean(config.showFormBorders),
    marginTopMm: config.marginTopMm,
    marginBottomMm: config.marginBottomMm,
    marginSideMm: config.marginSideMm,
    frontHeadingSinhala: config.frontHeadingSinhala,
    frontHeadingEnglish: config.frontHeadingEnglish,
    frontCertificationTextSi: config.frontCertificationTextSi,
    frontCertificationTextEn: config.frontCertificationTextEn,
    frontSignatureLabels: (config.frontSignatureLabels ?? []).map((slot) => ({
      id: slot.id,
      labelSi: slot.labelSi,
      labelEn: slot.labelEn,
      enabled: Boolean(slot.enabled),
    })),
    reverseHeadingSinhala: config.reverseHeadingSinhala,
    reverseHeadingEnglish: config.reverseHeadingEnglish,
    reverseCertificationTextSi: config.reverseCertificationTextSi,
    reverseCertificationTextEn: config.reverseCertificationTextEn,
    reverseSignatureLabels: (config.reverseSignatureLabels ?? []).map((slot) => ({
      id: slot.id,
      labelSi: slot.labelSi,
      labelEn: slot.labelEn,
      enabled: Boolean(slot.enabled),
    })),
    showReverseFrrNotice: Boolean(config.showReverseFrrNotice ?? true),
    showReversePayeeReceipt: Boolean(config.showReversePayeeReceipt),
    showReverseTaxSchedule: Boolean(config.showReverseTaxSchedule),
    showReverseVoteSummary: Boolean(config.showReverseVoteSummary),
  };
}

class FirestoreVoucherRepository implements VoucherRepository {
  async listVouchers(): Promise<VoucherRecord[]> {
    const path = VOUCHERS_COLLECTION;
    const uid = requireAuthorizedUid(OperationType.LIST, path);
    const targetOwnerId = AUTHORIZED_UID;
    try {
      const q = query(
        collection(db, VOUCHERS_COLLECTION),
        where('ownerId', '==', targetOwnerId),
        limit(5000)
      );
      const snap = await getDocs(q);
      const items = snap.docs
        .map((d) => normalizeVoucherRecord({ ...d.data(), id: d.id }))
        .filter((v): v is VoucherRecord => v !== null);
      return deduplicateVouchersById(items).sort((a, b) =>
        (b.updatedAt || '').localeCompare(a.updatedAt || '')
      );
    } catch (error) {
      if (isFirestoreOfflineError(error)) {
        try {
          const restDocs = await restListOwnedDocuments(VOUCHERS_COLLECTION, targetOwnerId, 5000);
          const items = restDocs
            .map((d) => normalizeVoucherRecord({ ...d.data, id: d.id }))
            .filter((v): v is VoucherRecord => v !== null);
          return deduplicateVouchersById(items).sort((a, b) =>
            (b.updatedAt || '').localeCompare(a.updatedAt || '')
          );
        } catch (restError) {
          handleFirestoreError(restError, OperationType.LIST, path);
        }
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  }

  async getVoucherById(id: string): Promise<VoucherRecord | null> {
    const path = `${VOUCHERS_COLLECTION}/${id}`;
    requireAuthorizedUid(OperationType.GET, path);
    try {
      const snap = await getDoc(doc(db, VOUCHERS_COLLECTION, id));
      if (!snap.exists()) return null;
      return normalizeVoucherRecord({ ...snap.data(), id: snap.id });
    } catch (error) {
      if (isFirestoreOfflineError(error)) {
        try {
          const restData = await restGetDocument(VOUCHERS_COLLECTION, id);
          if (!restData) return null;
          return normalizeVoucherRecord({ ...restData, id });
        } catch (restError) {
          handleFirestoreError(restError, OperationType.GET, path);
        }
      }
      handleFirestoreError(error, OperationType.GET, path);
    }
  }

  async saveVoucher(voucher: VoucherRecord): Promise<VoucherRecord> {
    const now = new Date().toISOString();
    const normalized = normalizeVoucherRecord(voucher) ?? voucher;
    const recordToSave: VoucherRecord = {
      ...normalized,
      updatedAt: now,
      createdAt: normalized.createdAt || now,
    };

    const path = `${VOUCHERS_COLLECTION}/${recordToSave.id}`;
    const uid = requireAuthorizedUid(OperationType.WRITE, path);
    const ref = doc(db, VOUCHERS_COLLECTION, recordToSave.id);

    try {
      const payload = {
        ...stripUndefinedDeep({ ...recordToSave }),
        ownerId: uid,
        createdAtServer: serverTimestamp(),
        updatedAtServer: serverTimestamp(),
      };
      await setDoc(ref, payload, { merge: true });
      return recordToSave;
    } catch (error) {
      if (isFirestoreOfflineError(error)) {
        try {
          const existingRest = await restGetDocument(VOUCHERS_COLLECTION, recordToSave.id);
          if (existingRest) {
            const updateData = stripUndefinedDeep({
              isDemo: Boolean(recordToSave.isDemo),
              voucherNumber: recordToSave.voucherNumber,
              voucherDate: recordToSave.voucherDate,
              chequeNumber: recordToSave.chequeNumber ?? '',
              chequeDate: recordToSave.chequeDate ?? '',
              projectNumber: recordToSave.projectNumber ?? '',
              projectName: recordToSave.projectName ?? '',
              voteHead: recordToSave.voteHead ?? '',
              objectCode: recordToSave.objectCode ?? '',
              department: recordToSave.department ?? '',
              station: recordToSave.station ?? '',
              warrantRef: recordToSave.warrantRef ?? '',
              contractorCategory: recordToSave.contractorCategory,
              contractorName: recordToSave.contractorName,
              contractorAddress: recordToSave.contractorAddress ?? '',
              contractorRegOrNic: recordToSave.contractorRegOrNic ?? '',
              contractorVatReg: recordToSave.contractorVatReg ?? '',
              paymentParticulars: recordToSave.paymentParticulars,
              lineItems: (recordToSave.lineItems ?? []).map((li) => stripUndefinedDeep({ ...li })),
              grossAmountInput: recordToSave.grossAmountInput,
              enableSscl: Boolean(recordToSave.enableSscl),
              enableVat: Boolean(recordToSave.enableVat),
              taxBasis: recordToSave.taxBasis,
              retentionPercentInput: recordToSave.retentionPercentInput ?? '',
              retentionAmountInput: recordToSave.retentionAmountInput ?? '',
              additionalWithholdings: (recordToSave.additionalWithholdings ?? []).map((wh) =>
                stripUndefinedDeep({ ...wh })
              ),
              otherDeductionsInput: recordToSave.otherDeductionsInput ?? '',
              otherDeductionsLabel: recordToSave.otherDeductionsLabel ?? '',
              reverseNotes: recordToSave.reverseNotes ?? '',
              payeeReceiptName: recordToSave.payeeReceiptName ?? '',
              stampDutyNote: recordToSave.stampDutyNote ?? '',
              expenditureHeadId: recordToSave.expenditureHeadId || undefined,
              contractId: recordToSave.contractId || undefined,
              financialYear: recordToSave.financialYear || undefined,
              paymentStatus: recordToSave.paymentStatus ?? 'draft',
              paidDate: recordToSave.paidDate || undefined,
              updatedAt: now,
            });
            await restUpsertDocument(VOUCHERS_COLLECTION, recordToSave.id, updateData, {
              mode: 'update',
              updateFieldPaths: [
                'isDemo', 'voucherNumber', 'voucherDate', 'chequeNumber', 'chequeDate',
                'projectNumber', 'projectName', 'voteHead', 'objectCode', 'department',
                'station', 'warrantRef', 'contractorCategory', 'contractorName',
                'contractorAddress', 'contractorRegOrNic', 'contractorVatReg',
                'paymentParticulars', 'lineItems', 'grossAmountInput', 'enableSscl',
                'enableVat', 'taxBasis', 'retentionPercentInput', 'retentionAmountInput',
                'additionalWithholdings', 'otherDeductionsInput', 'otherDeductionsLabel',
                'reverseNotes', 'payeeReceiptName', 'stampDutyNote', 'expenditureHeadId',
                'contractId', 'financialYear', 'paymentStatus', 'paidDate', 'updatedAt',
              ],
            });
          } else {
            await restUpsertDocument(
              VOUCHERS_COLLECTION,
              recordToSave.id,
              {
                ...stripUndefinedDeep({ ...recordToSave }),
                ownerId: uid,
              },
              { mode: 'create' }
            );
          }
          return recordToSave;
        } catch (restError) {
          handleFirestoreError(restError, OperationType.WRITE, path);
        }
      }
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  async deleteVoucher(id: string): Promise<void> {
    const path = `${VOUCHERS_COLLECTION}/${id}`;
    requireAuthorizedUid(OperationType.DELETE, path);
    try {
      await deleteDoc(doc(db, VOUCHERS_COLLECTION, id));
    } catch (error) {
      if (isFirestoreOfflineError(error)) {
        try {
          await restDeleteDocument(VOUCHERS_COLLECTION, id);
          return;
        } catch (restError) {
          handleFirestoreError(restError, OperationType.DELETE, path);
        }
      }
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }

  async restoreDemoData(): Promise<VoucherRecord[]> {
    const path = VOUCHERS_COLLECTION;
    const uid = requireAuthorizedUid(OperationType.WRITE, path);
    const existing = await this.listVouchers();
    const nonDemo = existing.filter((v) => !v.isDemo);
    const existingIds = new Set(nonDemo.map((v) => v.id));

    const safeDemos = DEMO_VOUCHERS.map((demo, idx) => {
      if (!existingIds.has(demo.id)) {
        existingIds.add(demo.id);
        return normalizeVoucherRecord(demo) ?? demo;
      }
      let candidateId = `${demo.id}-restored-${Date.now()}-${idx}`;
      while (existingIds.has(candidateId)) {
        candidateId = `${candidateId}-x`;
      }
      existingIds.add(candidateId);
      return normalizeVoucherRecord({ ...demo, id: candidateId }) ?? { ...demo, id: candidateId };
    });

    const chunks = chunkOperationsForFirestore(safeDemos);

    try {
      for (const chunk of chunks) {
        const batch = writeBatch(db);
        for (const demoVoucher of chunk) {
          const ref = doc(db, VOUCHERS_COLLECTION, demoVoucher.id);
          const alreadyInCloud = existing.some((v) => v.id === demoVoucher.id);
          if (alreadyInCloud) {
            batch.update(ref, buildVoucherUpdatePayload(demoVoucher, new Date().toISOString()));
          } else {
            batch.set(ref, {
              ...stripUndefinedDeep({ ...demoVoucher }),
              ownerId: uid,
              createdAtServer: serverTimestamp(),
              updatedAtServer: serverTimestamp(),
            });
          }
        }
        await batch.commit();
      }

      return this.listVouchers();
    } catch (error) {
      if (isFirestoreOfflineError(error)) {
        try {
          const now = new Date().toISOString();
          for (const chunk of chunks) {
            const writes: RestBatchWrite[] = chunk.map((demoVoucher) => {
              const alreadyInCloud = existing.some((v) => v.id === demoVoucher.id);
              const clean = stripUndefinedDeep({ ...demoVoucher, updatedAt: now });
              return alreadyInCloud
                ? {
                    kind: 'update',
                    collectionName: VOUCHERS_COLLECTION,
                    docId: demoVoucher.id,
                    data: clean,
                    updateFieldPaths: Object.keys(clean),
                  }
                : {
                    kind: 'create',
                    collectionName: VOUCHERS_COLLECTION,
                    docId: demoVoucher.id,
                    data: { ...clean, ownerId: uid },
                  };
            });
            await restCommitWrites(writes);
          }
          return this.listVouchers();
        } catch (restError) {
          handleFirestoreError(restError, OperationType.WRITE, path);
        }
      }
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  async clearDemoData(): Promise<VoucherRecord[]> {
    const path = VOUCHERS_COLLECTION;
    requireAuthorizedUid(OperationType.DELETE, path);
    const existing = await this.listVouchers();
    const demoIds = existing.filter((v) => v.isDemo).map((v) => v.id);
    const chunks = chunkOperationsForFirestore(demoIds);

    try {
      for (const chunk of chunks) {
        const batch = writeBatch(db);
        for (const id of chunk) {
          batch.delete(doc(db, VOUCHERS_COLLECTION, id));
        }
        await batch.commit();
      }
      return existing
        .filter((v) => !v.isDemo)
        .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    } catch (error) {
      if (isFirestoreOfflineError(error)) {
        try {
          for (const chunk of chunks) {
            await restCommitWrites(
              chunk.map((id) => ({
                kind: 'delete',
                collectionName: VOUCHERS_COLLECTION,
                docId: id,
              }))
            );
          }
          return existing
            .filter((v) => !v.isDemo)
            .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
        } catch (restError) {
          handleFirestoreError(restError, OperationType.DELETE, path);
        }
      }
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }

  async getLayoutConfig(): Promise<General35LayoutConfig> {
    const path = `${LAYOUT_CONFIGS_COLLECTION}/${DEFAULT_LAYOUT_DOC_ID}`;
    requireAuthorizedUid(OperationType.GET, path);
    try {
      const snap = await getDoc(doc(db, LAYOUT_CONFIGS_COLLECTION, DEFAULT_LAYOUT_DOC_ID));
      if (!snap.exists()) return DEFAULT_LAYOUT_CONFIG;
      return pickLayoutConfigFields(normalizeLayoutConfig(snap.data()));
    } catch (error) {
      if (isFirestoreOfflineError(error)) {
        try {
          const restData = await restGetDocument(LAYOUT_CONFIGS_COLLECTION, DEFAULT_LAYOUT_DOC_ID);
          if (!restData) return DEFAULT_LAYOUT_CONFIG;
          return pickLayoutConfigFields(normalizeLayoutConfig(restData));
        } catch (restError) {
          handleFirestoreError(restError, OperationType.GET, path);
        }
      }
      handleFirestoreError(error, OperationType.GET, path);
    }
  }

  async saveLayoutConfig(config: General35LayoutConfig): Promise<General35LayoutConfig> {
    const normalized = pickLayoutConfigFields(normalizeLayoutConfig(config));
    const path = `${LAYOUT_CONFIGS_COLLECTION}/${DEFAULT_LAYOUT_DOC_ID}`;
    const uid = requireAuthorizedUid(OperationType.WRITE, path);
    const ref = doc(db, LAYOUT_CONFIGS_COLLECTION, DEFAULT_LAYOUT_DOC_ID);

    try {
      const existingSnap = await getDoc(ref);
      if (existingSnap.exists()) {
        await updateDoc(ref, {
          ...stripUndefinedDeep({ ...normalized }),
          updatedAtServer: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          ...stripUndefinedDeep({ ...normalized }),
          ownerId: uid,
          createdAtServer: serverTimestamp(),
          updatedAtServer: serverTimestamp(),
        });
      }
      return normalized;
    } catch (error) {
      if (isFirestoreOfflineError(error)) {
        try {
          const existingRest = await restGetDocument(
            LAYOUT_CONFIGS_COLLECTION,
            DEFAULT_LAYOUT_DOC_ID
          );
          const cleanFields = stripUndefinedDeep({ ...normalized });
          if (existingRest) {
            await restUpsertDocument(LAYOUT_CONFIGS_COLLECTION, DEFAULT_LAYOUT_DOC_ID, cleanFields, {
              mode: 'update',
              updateFieldPaths: Object.keys(cleanFields),
            });
          } else {
            await restUpsertDocument(
              LAYOUT_CONFIGS_COLLECTION,
              DEFAULT_LAYOUT_DOC_ID,
              {
                ...cleanFields,
                ownerId: uid,
              },
              { mode: 'create' }
            );
          }
          return normalized;
        } catch (restError) {
          handleFirestoreError(restError, OperationType.WRITE, path);
        }
      }
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  async resetLayoutConfig(): Promise<General35LayoutConfig> {
    return this.saveLayoutConfig(DEFAULT_LAYOUT_CONFIG);
  }
}

export const firestoreVoucherRepository: VoucherRepository = new FirestoreVoucherRepository();
