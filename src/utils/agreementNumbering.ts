import type { AgreementRecord } from '../types/agreement';

export const AGREEMENT_FILE_PREFIX = 'AMC/DD/2/1/6/1';

const LEGACY_PADDED_FILE_NUMBER_REGEX = /^AMC\/DD\/2\/1\/6\/1\/0[0-9]+\/[0-9]{4}$/i;
const POSITIVE_INT_STRING_REGEX = /^[1-9][0-9]*$/;
const YEAR_REGEX = /^[0-9]{4}$/;

export function normalizeAgreementFileNumberKey(value?: string): string {
  return (value ?? '').trim().replace(/\s+/g, '').toLowerCase();
}

export function isLegacyPaddedFileNumber(fileNumber?: string): boolean {
  return LEGACY_PADDED_FILE_NUMBER_REGEX.test((fileNumber ?? '').trim());
}

export function formatAgreementFileNumber(seq: number, year: string): string {
  if (!Number.isInteger(seq) || seq < 1) {
    throw new Error('Agreement sequence number must be a positive integer (1 or greater).');
  }
  const cleanYear = year.trim();
  if (!YEAR_REGEX.test(cleanYear)) {
    throw new Error('Agreement year must be a valid 4-digit year.');
  }
  return `${AGREEMENT_FILE_PREFIX}/${seq}/${cleanYear}`;
}

export function parseAgreementSequenceInput(value: string | number): number | null {
  const raw = String(value ?? '').trim();
  if (!POSITIVE_INT_STRING_REGEX.test(raw)) {
    return null;
  }
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return null;
  }
  return parsed;
}

export function resolveEffectiveLastSequence(
  counterLastSequence: number,
  counterLastFileNumber: string
): number {
  const safeLast = Number.isFinite(counterLastSequence)
    ? Math.max(0, Math.trunc(counterLastSequence))
    : 0;

  // Legacy zero-padded test agreements (e.g. AMC/DD/2/1/6/1/001/2026) must not
  // determine the starting sequence for official unpadded agreements.
  if (counterLastFileNumber && isLegacyPaddedFileNumber(counterLastFileNumber)) {
    return 0;
  }

  return safeLast;
}

export function parseOfficialSequenceFromFileNumber(
  fileNumber: string | undefined,
  year: string
): number | null {
  const trimmed = (fileNumber ?? '').trim();
  const cleanYear = year.trim();
  if (!YEAR_REGEX.test(cleanYear)) return null;
  const regex = new RegExp(`^AMC\\/DD\\/2\\/1\\/6\\/1\\/([1-9][0-9]*)\\/${cleanYear}$`, 'i');
  const match = regex.exec(trimmed);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : null;
}

export function getHighestOfficialSequenceForYear(
  year: string,
  agreements: Array<Pick<AgreementRecord, 'fileNumber' | 'financialYear' | 'id'>>
): number {
  let highest = 0;
  for (const agr of agreements) {
    if (agr.financialYear && agr.financialYear !== year) continue;
    const parsed = parseOfficialSequenceFromFileNumber(agr.fileNumber, year);
    if (parsed !== null && parsed > highest) {
      highest = parsed;
    }
  }
  return highest;
}

export function resolveCounterBaselineSequence(params: {
  counterExists: boolean;
  counterLastSequence: number;
  counterLastFileNumber: string;
  counterInitialSetupDone: boolean;
  highestOfficialSeq: number;
}): number {
  const effectiveLast = resolveEffectiveLastSequence(
    params.counterLastSequence,
    params.counterLastFileNumber
  );

  // Explicit Admin sequence configuration (lastFileNumber === '' and initialSetupDone === true)
  // takes precedence so Admin can set or adjust the next starting number anytime.
  if (
    params.counterExists &&
    params.counterLastFileNumber === '' &&
    params.counterInitialSetupDone
  ) {
    return effectiveLast;
  }

  // Otherwise use the higher of the tracked official counter sequence and the
  // highest official unpadded agreement sequence present for the year (ignoring
  // legacy zero-padded test agreements such as 001).
  return Math.max(effectiveLast, params.highestOfficialSeq);
}

export function getExistingFileNumberSet(
  agreements: Array<Pick<AgreementRecord, 'fileNumber' | 'id'>>,
  excludeAgreementId?: string
): Set<string> {
  const set = new Set<string>();
  for (const agr of agreements) {
    if (excludeAgreementId && agr.id === excludeAgreementId) continue;
    const key = normalizeAgreementFileNumberKey(agr.fileNumber);
    if (key) set.add(key);
  }
  return set;
}

export function isDuplicateAgreementFileNumber(
  fileNumber: string,
  agreements: Array<Pick<AgreementRecord, 'fileNumber' | 'id'>>,
  excludeAgreementId?: string
): boolean {
  const target = normalizeAgreementFileNumberKey(fileNumber);
  if (!target) return false;
  return getExistingFileNumberSet(agreements, excludeAgreementId).has(target);
}

export function findNextAvailableSequence(
  startFromSeq: number,
  year: string,
  existingAgreements: Array<Pick<AgreementRecord, 'fileNumber' | 'id'>>
): number {
  const existingSet = getExistingFileNumberSet(existingAgreements);
  let seq = Number.isInteger(startFromSeq) && startFromSeq >= 1 ? startFromSeq : 1;
  let guard = 0;
  while (guard < 10000) {
    const candidate = normalizeAgreementFileNumberKey(formatAgreementFileNumber(seq, year));
    if (!existingSet.has(candidate)) {
      return seq;
    }
    seq += 1;
    guard += 1;
  }
  throw new Error('Unable to find an available agreement sequence number.');
}

export interface AgreementAllocationInput {
  year: string;
  counterExists?: boolean;
  counterLastSequence: number;
  counterLastFileNumber: string;
  counterInitialSetupDone?: boolean;
  highestOfficialSeq?: number;
  existingFileNumbers: Set<string>;
  isLockedSeq: (seq: number) => boolean;
  requestedSequence?: number;
  isManualSequence?: boolean;
  maxProbeAttempts?: number;
}

export interface AgreementAllocationResult {
  sequence: number;
  fileNumber: string;
}

export function resolveAgreementAllocation(
  input: AgreementAllocationInput
): AgreementAllocationResult {
  const maxProbes = input.maxProbeAttempts ?? 500;

  if (input.isManualSequence) {
    const requested = input.requestedSequence;
    if (requested === undefined || !Number.isInteger(requested) || requested < 1) {
      throw new Error('INVALID_SEQUENCE: Agreement sequence number must be a positive integer.');
    }
    const fileNumber = formatAgreementFileNumber(requested, input.year);
    const key = normalizeAgreementFileNumberKey(fileNumber);
    if (input.existingFileNumbers.has(key) || input.isLockedSeq(requested)) {
      throw new Error(
        `DUPLICATE_FILE_NUMBER: Agreement file number ${fileNumber} already exists. Please choose another sequence number.`
      );
    }
    return {
      sequence: requested,
      fileNumber,
    };
  }

  const effectiveLast = resolveCounterBaselineSequence({
    counterExists: input.counterExists ?? (input.counterLastSequence > 0 || input.counterLastFileNumber !== ''),
    counterLastSequence: input.counterLastSequence,
    counterLastFileNumber: input.counterLastFileNumber,
    counterInitialSetupDone: input.counterInitialSetupDone ?? (input.counterLastSequence > 0),
    highestOfficialSeq: input.highestOfficialSeq ?? 0,
  });
  const baseNext = effectiveLast + 1;
  let seq =
    input.requestedSequence !== undefined &&
    Number.isInteger(input.requestedSequence) &&
    input.requestedSequence >= 1
      ? Math.max(baseNext, input.requestedSequence)
      : baseNext;

  for (let i = 0; i < maxProbes; i++) {
    const fileNumber = formatAgreementFileNumber(seq, input.year);
    const key = normalizeAgreementFileNumberKey(fileNumber);
    if (!input.existingFileNumbers.has(key) && !input.isLockedSeq(seq)) {
      return {
        sequence: seq,
        fileNumber,
      };
    }
    seq += 1;
  }

  throw new Error('Unable to allocate a unique agreement file number after multiple attempts.');
}
