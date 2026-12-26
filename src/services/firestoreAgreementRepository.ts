import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore/lite';
import { AUTHORIZED_UID, AUTHORIZED_USERNAME } from '../config/authConfig';
import { auth, db } from '../firebase';
import {
  AgreementAmendment,
  AgreementCounterState,
  AgreementRecord,
  AgreementStatus,
  CommissionerSettings,
  TrustedServerTime,
} from '../types/agreement';
import {
  formatAgreementFileNumber,
  findNextAvailableSequence,
  getExistingFileNumberSet,
  getHighestOfficialSequenceForYear,
  isDuplicateAgreementFileNumber,
  isLegacyPaddedFileNumber,
  resolveAgreementAllocation,
  resolveCounterBaselineSequence,
} from '../utils/agreementNumbering';
import { handleFirestoreError, OperationType } from '../utils/firestoreErrors';
import { isFirestoreOfflineError, restGetDocument, restListOwnedDocuments } from './firestoreRestFallback';
import { requireAuthorizedUid, stripUndefinedDeep } from './firestoreVoucherRepository';

const AGREEMENTS_COLLECTION = 'agreements';
const COUNTERS_COLLECTION = 'agreementCounters';
const AMENDMENTS_COLLECTION = 'agreementAmendments';
const SETTINGS_COLLECTION = 'agreementSettings';

export const DEFAULT_COMMISSIONER_NAME = 'නුපේ හේවගේ රෝයි නිශාන්ත';
export const DEFAULT_COMMISSIONER_POSITION = 'නාගරික කොමසාරිස්';

export function formatFileNumber(seq: number, year: string): string {
  return formatAgreementFileNumber(seq, year);
}

function formatDateInSriLanka(date: Date): TrustedServerTime {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const map: Record<string, string> = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }

  const year = map.year || String(date.getUTCFullYear());
  const month = map.month || '01';
  const day = map.day || '01';
  const hour = map.hour === '24' ? '00' : (map.hour || '00');
  const minute = map.minute || '00';
  const second = map.second || '00';

  return {
    year,
    date: `${year}-${month}-${day}`,
    time: `${hour}:${minute}:${second}`,
    isoUtc: date.toISOString(),
  };
}

export class FirestoreAgreementRepository {
  /**
   * Fetches trusted server time in Sri Lanka Standard Time (Asia/Colombo, UTC+05:30).
   * Never trusts the user's local computer clock.
   */
  async getTrustedSriLankaTime(): Promise<TrustedServerTime> {
    try {
      const res = await fetch('/api/server-time', {
        method: 'GET',
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
      });
      if (res.ok) {
        const data = (await res.json()) as Partial<TrustedServerTime>;
        if (data.year && data.date && data.time && data.isoUtc) {
          return {
            year: data.year,
            date: data.date,
            time: data.time,
            isoUtc: data.isoUtc,
          };
        }
      }
    } catch {
      // Fallback to Firestore serverTimestamp probe below
    }

    const uid = auth.currentUser?.uid;
    if (uid === AUTHORIZED_UID) {
      try {
        const clockRef = doc(db, SETTINGS_COLLECTION, 'serverClock');
        await setDoc(clockRef, {
          id: 'serverClock',
          ownerId: uid,
          updatedAt: 'server_clock_probe',
          updatedAtServer: serverTimestamp(),
        });
        const snap = await getDoc(clockRef);
        const ts = snap.data()?.updatedAtServer;
        if (ts && typeof ts.toDate === 'function') {
          return formatDateInSriLanka(ts.toDate());
        }
      } catch {
        // Fallback to HTTP Date header check below
      }
    }

    // Read HTTP Date header from Firestore test/connection endpoint (also server-issued)
    try {
      const res = await fetch('/', { method: 'HEAD', cache: 'no-store' });
      const dateHeader = res.headers.get('Date');
      if (dateHeader) {
        const parsed = new Date(dateHeader);
        if (!Number.isNaN(parsed.getTime())) {
          return formatDateInSriLanka(parsed);
        }
      }
    } catch {
      // Ignore
    }

    throw new Error('Unable to verify trusted server time. Please check your network connection.');
  }

  async listAgreements(): Promise<AgreementRecord[]> {
    requireAuthorizedUid(OperationType.LIST, AGREEMENTS_COLLECTION);
    const targetOwnerId = AUTHORIZED_UID;

    const normalizeAgreement = (id: string, data: Record<string, unknown>): AgreementRecord => ({
      id,
      contractId: (data.contractId as string) || undefined,
      fileNumber: (data.fileNumber as string) || '',
      agreementDate: (data.agreementDate as string) || '',
      financialYear: (data.financialYear as string) || '',
      expenditureHeadId: (data.expenditureHeadId as string) || '',
      projectNumber: (data.projectNumber as string) || '',
      projectName: (data.projectName as string) || '',
      contractorName: (data.contractorName as string) || '',
      contractorAddress: (data.contractorAddress as string) || '',
      contractAmountCents: Number(data.contractAmountCents) || 0,
      maintenancePeriodMonths: Number(data.maintenancePeriodMonths) || 0,
      maintenancePeriodDays: Number(data.maintenancePeriodDays) || 0,
      completionPeriodMonths: Number(data.completionPeriodMonths) || 0,
      completionPeriodDays: Number(data.completionPeriodDays) || 0,
      commissionerName: (data.commissionerName as string) || DEFAULT_COMMISSIONER_NAME,
      commissionerPosition: (data.commissionerPosition as string) || DEFAULT_COMMISSIONER_POSITION,
      status: (data.status as AgreementStatus) || 'draft',
      signedDate: (data.signedDate as string) || undefined,
      notes: (data.notes as string) || '',
      amendments: Array.isArray(data.amendments) ? (data.amendments as AgreementAmendment[]) : [],
      createdAt: (data.createdAt as string) || '',
      updatedAt: (data.updatedAt as string) || '',
    });

    try {
      const q = query(
        collection(db, AGREEMENTS_COLLECTION),
        where('ownerId', '==', targetOwnerId),
        limit(1000)
      );
      const snap = await getDocs(q);
      return snap.docs
        .map((d) => normalizeAgreement(d.id, d.data()))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    } catch (error) {
      if (isFirestoreOfflineError(error)) {
        try {
          const raw = await restListOwnedDocuments(AGREEMENTS_COLLECTION, targetOwnerId, 1000);
          return raw
            .map((d) => normalizeAgreement(d.id, d.data))
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        } catch (restErr) {
          handleFirestoreError(restErr, OperationType.LIST, AGREEMENTS_COLLECTION);
        }
      }
      handleFirestoreError(error, OperationType.LIST, AGREEMENTS_COLLECTION);
    }
  }

  async listAmendments(): Promise<AgreementAmendment[]> {
    requireAuthorizedUid(OperationType.LIST, AMENDMENTS_COLLECTION);
    const targetOwnerId = AUTHORIZED_UID;

    const normalizeAmendment = (id: string, data: Record<string, unknown>): AgreementAmendment => ({
      id,
      agreementId: (data.agreementId as string) || '',
      originalFileNumber: (data.originalFileNumber as string) || '',
      amendmentNumber: (data.amendmentNumber as string) || '',
      amendmentDate: (data.amendmentDate as string) || '',
      amendmentTime: (data.amendmentTime as string) || '',
      description: (data.description as string) || '',
      reason: (data.reason as string) || '',
      previousAmountCents: Number(data.previousAmountCents) || 0,
      revisedAmountCents:
        data.revisedAmountCents !== undefined && data.revisedAmountCents !== null
          ? Number(data.revisedAmountCents)
          : undefined,
      revisedCompletionMonths:
        data.revisedCompletionMonths !== undefined && data.revisedCompletionMonths !== null
          ? Number(data.revisedCompletionMonths)
          : undefined,
      revisedCompletionDays:
        data.revisedCompletionDays !== undefined && data.revisedCompletionDays !== null
          ? Number(data.revisedCompletionDays)
          : undefined,
      revisedCompletionDate: (data.revisedCompletionDate as string) || undefined,
      createdByUid: (data.createdByUid as string) || '',
      createdByEmail: (data.createdByEmail as string) || '',
      createdByName: (data.createdByName as string) || AUTHORIZED_USERNAME,
      createdAt: (data.createdAt as string) || '',
    });

    try {
      const q = query(
        collection(db, AMENDMENTS_COLLECTION),
        where('ownerId', '==', targetOwnerId),
        limit(2000)
      );
      const snap = await getDocs(q);
      return snap.docs
        .map((d) => normalizeAmendment(d.id, d.data()))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    } catch (error) {
      if (isFirestoreOfflineError(error)) {
        try {
          const raw = await restListOwnedDocuments(AMENDMENTS_COLLECTION, targetOwnerId, 2000);
          return raw
            .map((d) => normalizeAmendment(d.id, d.data))
            .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        } catch (restErr) {
          handleFirestoreError(restErr, OperationType.LIST, AMENDMENTS_COLLECTION);
        }
      }
      handleFirestoreError(error, OperationType.LIST, AMENDMENTS_COLLECTION);
    }
  }

  async getCounterState(
    yearOverride?: string,
    existingAgreementsOverride?: AgreementRecord[]
  ): Promise<AgreementCounterState> {
    const uid = requireAuthorizedUid(OperationType.GET, COUNTERS_COLLECTION);
    const serverTime = yearOverride ? null : await this.getTrustedSriLankaTime();
    const year = yearOverride || serverTime!.year;
    const counterDocId = `${uid}_${year}`;
    const counterRef = doc(db, COUNTERS_COLLECTION, counterDocId);

    try {
      const readCounterDoc = async (): Promise<Record<string, unknown> | null> => {
        try {
          const snap = await getDoc(counterRef);
          return snap.exists() ? snap.data() : null;
        } catch (err) {
          if (isFirestoreOfflineError(err)) {
            return await restGetDocument(COUNTERS_COLLECTION, counterDocId);
          }
          throw err;
        }
      };

      const [counterData, existingAgreements] = await Promise.all([
        readCounterDoc(),
        existingAgreementsOverride ? Promise.resolve(existingAgreementsOverride) : this.listAgreements(),
      ]);

      const highestOfficialSeq = getHighestOfficialSequenceForYear(year, existingAgreements);
      const rawLastSequence = counterData ? Number(counterData.lastSequence) || 0 : 0;
      const rawLastFileNumber = counterData ? (counterData.lastFileNumber as string) || '' : '';
      const rawInitialSetupDone = counterData ? Boolean(counterData.initialSetupDone) : false;

      const baselineLastSequence = resolveCounterBaselineSequence({
        counterExists: Boolean(counterData),
        counterLastSequence: rawLastSequence,
        counterLastFileNumber: rawLastFileNumber,
        counterInitialSetupDone: rawInitialSetupDone,
        highestOfficialSeq,
      });

      const nextSequence = findNextAvailableSequence(
        baselineLastSequence + 1,
        year,
        existingAgreements
      );

      return {
        year,
        lastSequence: baselineLastSequence,
        lastFileNumber: isLegacyPaddedFileNumber(rawLastFileNumber) ? '' : rawLastFileNumber,
        initialSetupDone: rawInitialSetupDone || baselineLastSequence > 0,
        nextSequence,
        nextFileNumber: formatFileNumber(nextSequence, year),
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `${COUNTERS_COLLECTION}/${counterDocId}`);
    }
  }

  /**
   * Allows Admin to set or adjust the next starting agreement sequence number
   * at any time without modifying existing agreements.
   */
  async setNextSequenceNumber(nextSequenceNumber: number): Promise<AgreementCounterState> {
    const uid = requireAuthorizedUid(OperationType.WRITE, COUNTERS_COLLECTION);
    if (!Number.isInteger(nextSequenceNumber) || nextSequenceNumber < 1) {
      throw new Error('Next starting agreement number must be a whole number (1 or greater).');
    }

    const serverTime = await this.getTrustedSriLankaTime();
    const year = serverTime.year;
    const counterDocId = `${uid}_${year}`;
    const counterRef = doc(db, COUNTERS_COLLECTION, counterDocId);
    const lockRef = doc(db, COUNTERS_COLLECTION, `${uid}_${year}_seq_${nextSequenceNumber}`);
    const targetFileNumber = formatFileNumber(nextSequenceNumber, year);

    const existingAgreements = await this.listAgreements();
    if (isDuplicateAgreementFileNumber(targetFileNumber, existingAgreements)) {
      throw new Error(
        `DUPLICATE_FILE_NUMBER: Agreement file number ${targetFileNumber} already exists. Please choose an unused starting number.`
      );
    }

    const newLastSequence = nextSequenceNumber - 1;

    try {
      await runTransaction(db, async (tx) => {
        const [snap, lockSnap] = await Promise.all([tx.get(counterRef), tx.get(lockRef)]);
        if (lockSnap.exists()) {
          throw new Error(
            `DUPLICATE_FILE_NUMBER: Agreement file number ${targetFileNumber} has already been used. Please choose an unused starting number.`
          );
        }

        const payload = {
          ownerId: uid,
          year,
          lastSequence: newLastSequence,
          lastFileNumber: '',
          initialSetupDone: true,
          updatedAt: serverTime.isoUtc,
          updatedAtServer: serverTimestamp(),
        };

        if (snap.exists()) {
          tx.update(counterRef, payload);
        } else {
          tx.set(counterRef, payload);
        }
      });

      return {
        year,
        lastSequence: newLastSequence,
        lastFileNumber: '',
        initialSetupDone: true,
        nextSequence: nextSequenceNumber,
        nextFileNumber: targetFileNumber,
      };
    } catch (error) {
      if (error instanceof Error && error.message.includes('DUPLICATE_FILE_NUMBER')) {
        throw error;
      }
      handleFirestoreError(error, OperationType.WRITE, `${COUNTERS_COLLECTION}/${counterDocId}`);
    }
  }

  /**
   * Atomically allocates the agreement file number for the trusted Sri Lankan
   * calendar year inside a Firestore transaction, creates an immutable per-sequence
   * lock document, updates the year counter, and creates the new draft agreement.
   * Concurrent calls cannot overwrite or produce duplicate file numbers.
   */
  async createAgreement(
    input: Omit<AgreementRecord, 'id' | 'fileNumber' | 'financialYear' | 'status' | 'createdAt' | 'updatedAt'>,
    options?: {
      requestedSequence?: number;
      isManualSequence?: boolean;
    }
  ): Promise<AgreementRecord> {
    const uid = requireAuthorizedUid(OperationType.WRITE, AGREEMENTS_COLLECTION);
    const serverTime = await this.getTrustedSriLankaTime();
    const year = serverTime.year;
    const nowIso = serverTime.isoUtc;

    const existingAgreements = await this.listAgreements();
    const existingFileNumbers = getExistingFileNumberSet(existingAgreements);
    const highestOfficialSeq = getHighestOfficialSequenceForYear(year, existingAgreements);

    const agreementId = `agr-${year}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const agreementRef = doc(db, AGREEMENTS_COLLECTION, agreementId);
    const counterRef = doc(db, COUNTERS_COLLECTION, `${uid}_${year}`);

    try {
      const createdRecord = await runTransaction(db, async (tx) => {
        const counterSnap = await tx.get(counterRef);
        const counterExists = counterSnap.exists();
        const rawLast = counterExists ? Number(counterSnap.data().lastSequence) || 0 : 0;
        const rawLastFile = counterExists
          ? String(counterSnap.data().lastFileNumber || '')
          : '';
        const rawInitialSetupDone = counterExists
          ? Boolean(counterSnap.data().initialSetupDone)
          : false;

        let chosenSequence = 0;
        let fileNumber = '';
        let lockRef = doc(db, COUNTERS_COLLECTION, `${uid}_${year}_seq_1`);

        if (options?.isManualSequence) {
          const allocation = resolveAgreementAllocation({
            year,
            counterExists,
            counterLastSequence: rawLast,
            counterLastFileNumber: rawLastFile,
            counterInitialSetupDone: rawInitialSetupDone,
            highestOfficialSeq,
            existingFileNumbers,
            isLockedSeq: () => false,
            requestedSequence: options.requestedSequence,
            isManualSequence: true,
          });
          lockRef = doc(db, COUNTERS_COLLECTION, `${uid}_${year}_seq_${allocation.sequence}`);
          const lockSnap = await tx.get(lockRef);
          if (lockSnap.exists()) {
            throw new Error(
              `DUPLICATE_FILE_NUMBER: Agreement file number ${allocation.fileNumber} already exists. Please choose another sequence number.`
            );
          }
          chosenSequence = allocation.sequence;
          fileNumber = allocation.fileNumber;
        } else {
          const lockedInTx = new Set<number>();
          let allocated = false;
          for (let attempt = 0; attempt < 50; attempt++) {
            const candidate = resolveAgreementAllocation({
              year,
              counterExists,
              counterLastSequence: rawLast,
              counterLastFileNumber: rawLastFile,
              counterInitialSetupDone: rawInitialSetupDone,
              highestOfficialSeq,
              existingFileNumbers,
              isLockedSeq: (seq) => lockedInTx.has(seq),
              requestedSequence: options?.requestedSequence,
              isManualSequence: false,
            });
            const candidateLockRef = doc(
              db,
              COUNTERS_COLLECTION,
              `${uid}_${year}_seq_${candidate.sequence}`
            );
            const lockSnap = await tx.get(candidateLockRef);
            if (!lockSnap.exists()) {
              chosenSequence = candidate.sequence;
              fileNumber = candidate.fileNumber;
              lockRef = candidateLockRef;
              allocated = true;
              break;
            }
            lockedInTx.add(candidate.sequence);
          }
          if (!allocated) {
            throw new Error(
              'Unable to allocate a unique agreement file number due to concurrent updates. Please try again.'
            );
          }
        }

        const newRecord: AgreementRecord = {
          ...input,
          id: agreementId,
          fileNumber,
          financialYear: year,
          status: 'draft',
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        const agreementPayload = {
          ...stripUndefinedDeep({ ...newRecord }),
          ownerId: uid,
          createdAtServer: serverTimestamp(),
          updatedAtServer: serverTimestamp(),
        };

        const counterPayload = {
          ownerId: uid,
          year,
          lastSequence: chosenSequence,
          lastFileNumber: fileNumber,
          initialSetupDone: true,
          updatedAt: nowIso,
          updatedAtServer: serverTimestamp(),
        };

        const lockPayload = {
          ownerId: uid,
          year,
          lastSequence: chosenSequence,
          lastFileNumber: fileNumber,
          initialSetupDone: true,
          updatedAt: nowIso,
          updatedAtServer: serverTimestamp(),
        };

        tx.set(lockRef, lockPayload);
        if (counterSnap.exists()) {
          tx.update(counterRef, counterPayload);
        } else {
          tx.set(counterRef, counterPayload);
        }
        tx.set(agreementRef, agreementPayload);

        return newRecord;
      });

      return createdRecord;
    } catch (error) {
      if (
        error instanceof Error &&
        (error.message.includes('DUPLICATE_FILE_NUMBER') ||
          error.message.includes('INVALID_SEQUENCE') ||
          error.message.includes('concurrent updates'))
      ) {
        throw error;
      }
      handleFirestoreError(error, OperationType.WRITE, `${AGREEMENTS_COLLECTION}/${agreementId}`);
    }
  }

  /**
   * Updates an existing draft agreement (or finalizes a draft to 'signed').
   * Strictly refuses to modify signed/amended/terminated agreements or change fileNumber.
   */
  async updateDraftAgreement(record: AgreementRecord): Promise<AgreementRecord> {
    const path = `${AGREEMENTS_COLLECTION}/${record.id}`;
    requireAuthorizedUid(OperationType.WRITE, path);
    const serverTime = await this.getTrustedSriLankaTime();
    const docRef = doc(db, AGREEMENTS_COLLECTION, record.id);

    try {
      const snap = await getDoc(docRef);
      if (!snap.exists()) {
        throw new Error('Agreement record was not found in Firestore.');
      }
      const existingData = snap.data();
      if (existingData.status !== 'draft') {
        throw new Error(
          'SIGNED_AGREEMENT_IMMUTABLE: Signed agreements cannot be edited directly. Create a separate Amendment instead.'
        );
      }

      const nextStatus: AgreementStatus = record.status === 'signed' ? 'signed' : 'draft';
      const signedDate =
        nextStatus === 'signed' ? record.signedDate || serverTime.date : undefined;

      const shouldClearContractId = Boolean(existingData.contractId) && !record.contractId;

      const updateFields = stripUndefinedDeep({
        contractId: record.contractId,
        agreementDate: record.agreementDate,
        expenditureHeadId: record.expenditureHeadId,
        projectNumber: record.projectNumber,
        projectName: record.projectName,
        contractorName: record.contractorName,
        contractorAddress: record.contractorAddress,
        contractAmountCents: record.contractAmountCents,
        maintenancePeriodMonths: record.maintenancePeriodMonths ?? 0,
        maintenancePeriodDays: record.maintenancePeriodDays ?? 0,
        completionPeriodMonths: record.completionPeriodMonths ?? 0,
        completionPeriodDays: record.completionPeriodDays ?? 0,
        commissionerName: record.commissionerName,
        commissionerPosition: record.commissionerPosition,
        status: nextStatus,
        signedDate,
        notes: record.notes ?? '',
        updatedAt: serverTime.isoUtc,
      });

      await updateDoc(docRef, {
        ...updateFields,
        ...(shouldClearContractId ? { contractId: deleteField() } : {}),
        updatedAtServer: serverTimestamp(),
      });

      return {
        ...record,
        contractId: record.contractId || undefined,
        fileNumber: existingData.fileNumber as string,
        financialYear: existingData.financialYear as string,
        createdAt: existingData.createdAt as string,
        status: nextStatus,
        signedDate,
        updatedAt: serverTime.isoUtc,
      };
    } catch (error) {
      if (error instanceof Error && error.message.includes('SIGNED_AGREEMENT_IMMUTABLE')) {
        throw error;
      }
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  async deleteDraftAgreement(id: string): Promise<void> {
    const path = `${AGREEMENTS_COLLECTION}/${id}`;
    requireAuthorizedUid(OperationType.DELETE, path);
    const docRef = doc(db, AGREEMENTS_COLLECTION, id);

    try {
      const snap = await getDoc(docRef);
      if (!snap.exists()) return;
      if (snap.data().status !== 'draft') {
        throw new Error('Signed agreements are immutable and cannot be deleted.');
      }
      await deleteDoc(docRef);
    } catch (error) {
      if (error instanceof Error && error.message.includes('immutable')) {
        throw error;
      }
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }

  /**
   * Creates an immutable amendment document linked to a signed original agreement.
   * Never mutates the signed original agreement document.
   */
  async addAmendment(
    agreementId: string,
    input: {
      description: string;
      reason: string;
      revisedAmountCents?: number;
      revisedCompletionMonths?: number;
      revisedCompletionDays?: number;
      revisedCompletionDate?: string;
    }
  ): Promise<AgreementAmendment> {
    const uid = requireAuthorizedUid(OperationType.WRITE, AMENDMENTS_COLLECTION);
    const agreementRef = doc(db, AGREEMENTS_COLLECTION, agreementId);

    try {
      const agreementSnap = await getDoc(agreementRef);
      if (!agreementSnap.exists()) {
        throw new Error('Signed agreement not found in Firestore.');
      }
      const agreementData = agreementSnap.data();
      if (agreementData.status !== 'signed' && agreementData.status !== 'amended') {
        throw new Error('Amendments can only be created for signed agreements.');
      }

      const existingAmendments = (await this.listAmendments()).filter(
        (a) => a.agreementId === agreementId
      );
      const nextNum = existingAmendments.length + 1;
      const serverTime = await this.getTrustedSriLankaTime();
      const amendmentId = `amd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      const adminEmail = auth.currentUser?.email || 'samantha@amc-public35.local';
      const adminName = `${AUTHORIZED_USERNAME} (${adminEmail})`;

      const amendmentRecord: AgreementAmendment = {
        id: amendmentId,
        agreementId,
        originalFileNumber: (agreementData.fileNumber as string) || '',
        amendmentNumber: `AMD-${String(nextNum).padStart(2, '0')}`,
        amendmentDate: serverTime.date,
        amendmentTime: serverTime.time,
        description: input.description.trim(),
        reason: input.reason.trim(),
        previousAmountCents: Number(agreementData.contractAmountCents) || 0,
        revisedAmountCents: input.revisedAmountCents,
        revisedCompletionMonths: input.revisedCompletionMonths,
        revisedCompletionDays: input.revisedCompletionDays,
        revisedCompletionDate: input.revisedCompletionDate,
        createdByUid: uid,
        createdByEmail: adminEmail,
        createdByName: adminName,
        createdAt: serverTime.isoUtc,
      };

      const payload = {
        ...stripUndefinedDeep({ ...amendmentRecord }),
        ownerId: uid,
        createdAtServer: serverTimestamp(),
        updatedAtServer: serverTimestamp(),
      };

      await setDoc(doc(db, AMENDMENTS_COLLECTION, amendmentId), payload);
      return amendmentRecord;
    } catch (error) {
      if (error instanceof Error && error.message.includes('signed')) {
        throw error;
      }
      handleFirestoreError(error, OperationType.WRITE, AMENDMENTS_COLLECTION);
    }
  }

  async getCommissionerSettings(): Promise<CommissionerSettings> {
    const path = `${SETTINGS_COLLECTION}/commissioner`;
    requireAuthorizedUid(OperationType.GET, path);
    try {
      const snap = await getDoc(doc(db, SETTINGS_COLLECTION, 'commissioner'));
      if (!snap.exists()) {
        return {
          name: DEFAULT_COMMISSIONER_NAME,
          position: DEFAULT_COMMISSIONER_POSITION,
        };
      }
      const data = snap.data();
      return {
        name: (data.commissionerName as string) || DEFAULT_COMMISSIONER_NAME,
        position: (data.commissionerPosition as string) || DEFAULT_COMMISSIONER_POSITION,
      };
    } catch (error) {
      if (isFirestoreOfflineError(error)) {
        const restData = await restGetDocument(SETTINGS_COLLECTION, 'commissioner');
        if (!restData) {
          return {
            name: DEFAULT_COMMISSIONER_NAME,
            position: DEFAULT_COMMISSIONER_POSITION,
          };
        }
        return {
          name: (restData.commissionerName as string) || DEFAULT_COMMISSIONER_NAME,
          position: (restData.commissionerPosition as string) || DEFAULT_COMMISSIONER_POSITION,
        };
      }
      handleFirestoreError(error, OperationType.GET, path);
    }
  }

  async saveCommissionerSettings(settings: CommissionerSettings): Promise<CommissionerSettings> {
    const path = `${SETTINGS_COLLECTION}/commissioner`;
    const uid = requireAuthorizedUid(OperationType.WRITE, path);
    const serverTime = await this.getTrustedSriLankaTime();
    const cleaned: CommissionerSettings = {
      name: settings.name.trim() || DEFAULT_COMMISSIONER_NAME,
      position: settings.position.trim() || DEFAULT_COMMISSIONER_POSITION,
    };

    try {
      await setDoc(doc(db, SETTINGS_COLLECTION, 'commissioner'), {
        id: 'commissioner',
        ownerId: uid,
        commissionerName: cleaned.name,
        commissionerPosition: cleaned.position,
        updatedAt: serverTime.isoUtc,
        updatedAtServer: serverTimestamp(),
      });
      return cleaned;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }
}

export const firestoreAgreementRepository = new FirestoreAgreementRepository();
