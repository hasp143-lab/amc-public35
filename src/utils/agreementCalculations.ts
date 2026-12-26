import { integerToSinhalaWords } from './sinhalaNumberToWords';

/**
 * Pure financial and duration calculation helpers for AMC Agreements.
 * Uses exact integer-cent arithmetic to prevent floating-point rounding drift.
 */

/**
 * Security Deposit = 1% of contract amount, rounded UP to the next Rs. 100 (10,000 cents).
 * Example:
 *  - Rs. 2,500,000.00 (250,000,000 cents) -> 1% = Rs. 25,000.00 -> Rs. 25,000.00 (2,500,000 cents)
 *  - Rs. 10,001.00 (1,000,100 cents) -> 1% = Rs. 100.01 -> rounded UP to next Rs. 100 -> Rs. 200.00 (20,000 cents)
 */
export function calculateAgreementSecurityDepositCents(contractAmountCents: number): number {
  if (!Number.isFinite(contractAmountCents) || contractAmountCents <= 0) return 0;
  const normalized = Math.round(contractAmountCents);
  const blocksOf100Rs = Math.floor((normalized + 999_999) / 1_000_000);
  return blocksOf100Rs * 10_000;
}

/**
 * Delay Charge per day = (contract amount / 4000) * 7, rounded to 2 decimal places (integer cents).
 * Example:
 *  - Rs. 2,500,000.00 (250,000,000 cents) -> (2,500,000 / 4000) * 7 = Rs. 4,375.00 (437,500 cents)
 */
export function calculateAgreementDelayChargeCents(contractAmountCents: number): number {
  if (!Number.isFinite(contractAmountCents) || contractAmountCents <= 0) return 0;
  const normalized = Math.round(contractAmountCents);
  return Math.floor((normalized * 7 + 2000) / 4000);
}

/**
 * Formats a duration consisting of months, days, or both in official Sinhala phrasing.
 */
export function formatSinhalaDuration(months?: number, days?: number): string {
  const m = Math.max(0, Math.floor(months || 0));
  const d = Math.max(0, Math.floor(days || 0));
  if (m > 0 && d > 0) return `මාස ${m} ක් සහ දින ${d} ක්`;
  if (m > 0) return `මාස ${m} ක්`;
  if (d > 0) return `දින ${d} ක්`;
  return 'දින 0 ක්';
}

/**
 * Formats a duration stem without trailing 'ක්' so it fits verbatim inside
 * the official 6-page PDF slots preceding 'ක කාලපරිච්ඡේදය' and 'ක කාල සීමාව'.
 */
export function formatSinhalaDurationStem(months?: number, days?: number): string {
  const m = Math.max(0, Math.floor(months || 0));
  const d = Math.max(0, Math.floor(days || 0));
  if (m > 0 && d > 0) return `මාස ${m} සහ දින ${d}`;
  if (m > 0) return `මාස ${m}`;
  if (d > 0) return `දින ${d}`;
  return 'දින 0';
}

/**
 * Formats an integer-cent amount into Sinhala words without leading "රුපියල් " or trailing " පමණි"
 * because the official 6-page agreement template prints static "රුපියල්" before the blank.
 */
export function formatSinhalaAmountWordsForAgreement(totalCents: number): string {
  if (!Number.isFinite(totalCents) || totalCents < 0) {
    return 'බිංදුව';
  }
  const roundedCents = Math.round(totalCents);
  const rupees = Math.floor(roundedCents / 100);
  const cents = roundedCents % 100;

  const rupeeWords = integerToSinhalaWords(rupees);
  if (cents === 0) {
    return rupeeWords;
  }
  const centWords = integerToSinhalaWords(cents);
  return `${rupeeWords} සහ ශත ${centWords}`;
}

const SINHALA_MONTHS = [
  'ජනවාරි',
  'පෙබරවාරි',
  'මාර්තු',
  'අප්‍රේල්',
  'මැයි',
  'ජූනි',
  'ජූලි',
  'අගෝස්තු',
  'සැප්තැම්බර්',
  'ඔක්තෝබර්',
  'නොවැම්බර්',
  'දෙසැම්බර්',
];

/**
 * Parses a YYYY-MM-DD signing date string into { year, monthSi, day } for the Page 6 execution clause.
 */
export function parseAgreementSigningDateParts(dateStr: string): {
  year: string;
  monthSi: string;
  day: string;
} {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dateStr || '').trim());
  if (!match) {
    return {
      year: dateStr || '....',
      monthSi: '............',
      day: '....',
    };
  }
  const monthIdx = parseInt(match[2], 10) - 1;
  return {
    year: match[1],
    monthSi: SINHALA_MONTHS[monthIdx] || match[2],
    day: match[3],
  };
}

/**
 * Formats a duration consisting of months, days, or both in English phrasing.
 */
export function formatEnglishDuration(months?: number, days?: number): string {
  const m = Math.max(0, Math.floor(months || 0));
  const d = Math.max(0, Math.floor(days || 0));
  const mLabel = m === 1 ? '1 month' : `${m} months`;
  const dLabel = d === 1 ? '1 day' : `${d} days`;
  if (m > 0 && d > 0) return `${mLabel} and ${dLabel}`;
  if (m > 0) return mLabel;
  if (d > 0) return dLabel;
  return '0 days';
}
