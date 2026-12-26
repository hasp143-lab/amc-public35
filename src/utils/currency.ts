import {
  AdditionalWithholding,
  ComputedWithholdingLine,
  Language,
  VoucherCalculations,
  VoucherLineItem,
  VoucherRecord,
} from '../types/voucher';
import { centsToEnglishCurrencyWords } from './englishNumberToWords';
import { centsToSinhalaCurrencyWords } from './sinhalaNumberToWords';

export const SSCL_RATE_PERCENT = 2.5;
export const SSCL_BASIS_POINTS = 250; // 2.50% = 250 / 10000
export const VAT_RATE_PERCENT = 18;
export const VAT_BASIS_POINTS = 1800; // 18.00% = 1800 / 10000

export interface ParsedCurrencyResult {
  valid: boolean;
  cents: number;
  isEmpty: boolean;
  errorSi?: string;
  errorEn?: string;
}

/**
 * Strictly parses a user-entered decimal string into exact integer cents
 * without floating-point rounding drift.
 * Never mutates the input string.
 */
export function parseLkrInputToCents(rawInput: string, allowEmpty = true): ParsedCurrencyResult {
  const cleaned = rawInput.replace(/,/g, '').trim();

  if (cleaned === '') {
    if (allowEmpty) {
      return { valid: true, cents: 0, isEmpty: true };
    }
    return {
      valid: false,
      cents: 0,
      isEmpty: true,
      errorSi: 'මුදල ඇතුළත් කිරීම අනිවාර්ය වේ.',
      errorEn: 'Amount is required.',
    };
  }

  if (cleaned.startsWith('-')) {
    return {
      valid: false,
      cents: 0,
      isEmpty: false,
      errorSi: 'ඍණ මුදල් ඇතුළත් කළ නොහැක.',
      errorEn: 'Negative amounts are not allowed.',
    };
  }

  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    return {
      valid: false,
      cents: 0,
      isEmpty: false,
      errorSi: 'වලංගු දශම මුදලක් ඇතුළත් කරන්න (උදා: 125000.50 - ශත ස්ථාන 2ක් දක්වා).',
      errorEn: 'Enter a valid decimal currency amount (up to 2 decimal places, e.g. 125000.50).',
    };
  }

  const [wholePart, fracPart = ''] = cleaned.split('.');
  const wholeCents = Number(wholePart) * 100;
  const paddedFrac = (fracPart + '00').slice(0, 2);
  const fracCents = Number(paddedFrac);

  const totalCents = wholeCents + fracCents;
  if (!Number.isSafeInteger(totalCents) || totalCents > 999_999_999_999) {
    return {
      valid: false,
      cents: 0,
      isEmpty: false,
      errorSi: 'ඇතුළත් කළ මුදල පරාසය ඉක්මවා ඇත.',
      errorEn: 'Entered amount exceeds maximum supported range.',
    };
  }

  return { valid: true, cents: totalCents, isEmpty: false };
}

export interface ParsedPercentResult {
  valid: boolean;
  percent: number;
  basisPoints: number;
  isEmpty: boolean;
  errorSi?: string;
  errorEn?: string;
}

/**
 * Strictly parses a percentage string (0 to 100, up to 2 decimal places).
 */
export function parseRetentionPercent(rawInput: string): ParsedPercentResult {
  const cleaned = rawInput.trim();
  if (cleaned === '') {
    return { valid: true, percent: 0, basisPoints: 0, isEmpty: true };
  }
  if (cleaned.startsWith('-')) {
    return {
      valid: false,
      percent: 0,
      basisPoints: 0,
      isEmpty: false,
      errorSi: 'ඍණ ප්‍රතිශතයක් ඇතුළත් කළ නොහැක.',
      errorEn: 'Negative percentage is not allowed.',
    };
  }
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    return {
      valid: false,
      percent: 0,
      basisPoints: 0,
      isEmpty: false,
      errorSi: 'වලංගු ප්‍රතිශතයක් ඇතුළත් කරන්න (උදා: 10 හෝ 5.5).',
      errorEn: 'Enter a valid percentage (up to 2 decimal places, e.g. 10 or 5.5).',
    };
  }
  const [wholePart, fracPart = ''] = cleaned.split('.');
  const basisPoints = Number(wholePart) * 100 + Number((fracPart + '00').slice(0, 2));
  const percent = basisPoints / 100;
  if (!Number.isFinite(percent) || percent > 100) {
    return {
      valid: false,
      percent: 0,
      basisPoints: 0,
      isEmpty: false,
      errorSi: 'ප්‍රතිශතය 100% නොඉක්මවිය යුතුය.',
      errorEn: 'Percentage cannot exceed 100%.',
    };
  }
  return { valid: true, percent, basisPoints, isEmpty: false };
}

export function formatPercentDisplay(percent: number): string {
  if (!Number.isFinite(percent) || percent <= 0) return '0';
  const rounded = Math.round(percent * 100) / 100;
  return rounded.toFixed(2).replace(/\.?0+$/, '');
}

/**
 * Converts integer cents into an unformatted decimal input string (e.g. "10000.00").
 */
export function centsToDecimalInput(cents: number): string {
  const abs = Math.max(0, Math.round(cents));
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  return `${whole}.${frac.toString().padStart(2, '0')}`;
}

/**
 * Exact integer-cents percentage computation with standard half-up rounding.
 */
export function calculateBasisPoints(amountCents: number, basisPoints: number): number {
  if (amountCents <= 0 || basisPoints <= 0) return 0;
  return Math.floor((amountCents * basisPoints + 5000) / 10000);
}

/**
 * Formats integer cents to Sri Lankan comma-separated LKR display (e.g. "125,450.75").
 */
export function formatCents(cents: number, includeDecimals = true): string {
  const isNegative = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  const wholeStr = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const prefix = isNegative ? '-' : '';
  if (!includeDecimals) {
    return `${prefix}${wholeStr}`;
  }
  return `${prefix}${wholeStr}.${frac.toString().padStart(2, '0')}`;
}

/**
 * Splits integer cents into separate Rupees and Cents strings for General 35 voucher columns.
 */
export function splitCentsForVoucherColumns(cents: number): { rupees: string; cents: string } {
  const abs = Math.max(0, Math.round(cents));
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  return {
    rupees: whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ','),
    cents: frac.toString().padStart(2, '0'),
  };
}

/**
 * Computes all voucher financial totals, taxes, retention, additional withholdings,
 * validation checks, and Sinhala/English words.
 */
export function calculateVoucherFinancials(
  voucher: Pick<
    VoucherRecord,
    | 'grossAmountInput'
    | 'enableSscl'
    | 'enableVat'
    | 'taxBasis'
    | 'retentionAmountInput'
    | 'otherDeductionsInput'
  > & {
    retentionPercentInput?: string;
    otherDeductionsLabel?: string;
    additionalWithholdings?: AdditionalWithholding[];
    lineItems?: VoucherLineItem[];
    nonRetainableAmountInput?: string;
    ssclRatePercent?: number;
    vatRatePercent?: number;
  },
  lang: Language = 'si',
  taxRatesOverride?: { ssclRatePercent: number; vatRatePercent: number }
): VoucherCalculations {
  const effectiveSsclPercent =
    taxRatesOverride && Number.isFinite(taxRatesOverride.ssclRatePercent)
      ? taxRatesOverride.ssclRatePercent
      : typeof voucher.ssclRatePercent === 'number' && Number.isFinite(voucher.ssclRatePercent)
        ? voucher.ssclRatePercent
        : SSCL_RATE_PERCENT;
  const effectiveVatPercent =
    taxRatesOverride && Number.isFinite(taxRatesOverride.vatRatePercent)
      ? taxRatesOverride.vatRatePercent
      : typeof voucher.vatRatePercent === 'number' && Number.isFinite(voucher.vatRatePercent)
        ? voucher.vatRatePercent
        : VAT_RATE_PERCENT;
  const effectiveSsclBps = Math.round(Math.max(0, effectiveSsclPercent) * 100);
  const effectiveVatBps = Math.round(Math.max(0, effectiveVatPercent) * 100);
  const validationErrors: string[] = [];

  const lineItems = Array.isArray(voucher.lineItems) ? voucher.lineItems : [];
  const hasPricedLineItems = lineItems.some((item) => (item.amountInput ?? '').trim() !== '');

  let grossValid = true;
  let grossCents = 0;
  let taxableGrossCents = 0;
  let taxExemptGrossCents = 0;
  let nonRetainableBaseCents = 0;
  let nonRetainableTaxableCents = 0;

  if (hasPricedLineItems) {
    let subItemNum = 0;
    lineItems.forEach((item) => {
      if (!item.isMainParticulars) {
        subItemNum += 1;
      }
      const parsed = parseLkrInputToCents(item.amountInput ?? '', true);
      if (!parsed.valid) {
        grossValid = false;
        if (item.isMainParticulars) {
          validationErrors.push(
            lang === 'si'
              ? `ප්‍රධාන ගෙවීම් විස්තරයේ මුදල: ${parsed.errorSi}`
              : `Main Particulars amount: ${parsed.errorEn}`
          );
        } else {
          validationErrors.push(
            lang === 'si'
              ? `අයිතම ${subItemNum} මුදල: ${parsed.errorSi}`
              : `Line item ${subItemNum} amount: ${parsed.errorEn}`
          );
        }
      } else if (!parsed.isEmpty && parsed.cents > 0) {
        grossCents += parsed.cents;
        if (item.isTaxExempt) {
          taxExemptGrossCents += parsed.cents;
        } else {
          taxableGrossCents += parsed.cents;
        }
        if (item.isNonRetainable) {
          nonRetainableBaseCents += parsed.cents;
          if (!item.isTaxExempt) {
            nonRetainableTaxableCents += parsed.cents;
          }
        }
      }
    });

    if (grossValid && grossCents <= 0) {
      validationErrors.push(
        lang === 'si'
          ? 'දළ මුදල රු. 0.00 ට වඩා වැඩි විය යුතුය.'
          : 'Gross Amount must be greater than LKR 0.00.'
      );
    }
  } else {
    const grossParsed = parseLkrInputToCents(voucher.grossAmountInput, false);
    if (!grossParsed.valid) {
      grossValid = false;
      validationErrors.push(
        lang === 'si'
          ? `දළ මුදල: ${grossParsed.errorSi}`
          : `Gross Amount: ${grossParsed.errorEn}`
      );
    } else if (grossParsed.cents <= 0) {
      validationErrors.push(
        lang === 'si'
          ? 'දළ මුදල රු. 0.00 ට වඩා වැඩි විය යුතුය.'
          : 'Gross Amount must be greater than LKR 0.00.'
      );
    }

    grossCents = grossParsed.valid ? grossParsed.cents : 0;
    taxableGrossCents = grossCents;
    taxExemptGrossCents = 0;

    if (
      !Array.isArray(voucher.lineItems) &&
      voucher.nonRetainableAmountInput &&
      voucher.nonRetainableAmountInput.trim() !== ''
    ) {
      const manualParsed = parseLkrInputToCents(voucher.nonRetainableAmountInput, true);
      if (manualParsed.valid && !manualParsed.isEmpty && manualParsed.cents > 0) {
        nonRetainableBaseCents = manualParsed.cents;
      }
    }
  }

  if (grossValid && nonRetainableBaseCents > grossCents) {
    validationErrors.push(
      lang === 'si'
        ? 'රඳවා ගැනීම නොමැති මුදල දළ මුදල ඉක්මවිය නොහැක.'
        : 'Non-retainable amount cannot exceed gross amount.'
    );
  }

  const retentionPercentParsed = parseRetentionPercent(voucher.retentionPercentInput ?? '');
  if (!retentionPercentParsed.valid) {
    validationErrors.push(
      lang === 'si'
        ? `රඳවා ගැනීමේ ප්‍රතිශතය: ${retentionPercentParsed.errorSi}`
        : `Retention Percentage: ${retentionPercentParsed.errorEn}`
    );
  }

  const retentionParsed = parseLkrInputToCents(voucher.retentionAmountInput, true);
  if (retentionPercentParsed.isEmpty && !retentionParsed.valid) {
    validationErrors.push(
      lang === 'si'
        ? `රඳවා ගැනීමේ මුදල: ${retentionParsed.errorSi}`
        : `Retention Money: ${retentionParsed.errorEn}`
    );
  }

  // SSCL (calculated strictly on taxable items using historical snapshot or current rate)
  const ssclBasisCents = taxableGrossCents;
  const ssclCents = voucher.enableSscl
    ? calculateBasisPoints(ssclBasisCents, effectiveSsclBps)
    : 0;

  // VAT (Direct on taxable gross, or Compound on taxable gross + SSCL)
  const vatBasisCents =
    voucher.taxBasis === 'vat_on_gross_plus_sscl'
      ? taxableGrossCents + ssclCents
      : taxableGrossCents;
  const vatCents = voucher.enableVat ? calculateBasisPoints(vatBasisCents, effectiveVatBps) : 0;

  const totalTaxesCents = ssclCents + vatCents;
  // Original Full Voucher Amount (Total voucher amount = retention-eligible + non-retainable + taxes)
  const grossWithTaxesCents = grossCents + totalTaxesCents;

  // Non-retainable portion (including taxes only if a non-retainable line item is also taxable)
  let nonRetainableTaxesCents = 0;
  if (hasPricedLineItems && nonRetainableTaxableCents > 0 && totalTaxesCents > 0) {
    const nrSscl = voucher.enableSscl
      ? calculateBasisPoints(nonRetainableTaxableCents, effectiveSsclBps)
      : 0;
    const nrVatBasis =
      voucher.taxBasis === 'vat_on_gross_plus_sscl'
        ? nonRetainableTaxableCents + nrSscl
        : nonRetainableTaxableCents;
    const nrVat = voucher.enableVat ? calculateBasisPoints(nrVatBasis, effectiveVatBps) : 0;
    nonRetainableTaxesCents = Math.min(totalTaxesCents, nrSscl + nrVat);
  }
  const nonRetainableCents = nonRetainableBaseCents + nonRetainableTaxesCents;

  // Retention-eligible portion:
  // When no non-retainable amount is entered, retentionEligibleCents equals grossWithTaxesCents.
  // When non-retainable amount is entered, it is excluded from the retention basis.
  const retentionEligibleCents = Math.max(0, grossWithTaxesCents - nonRetainableCents);

  // Retention Amount is calculated ONLY on the retention-eligible amount:
  // retentionEligibleCents × Retention Percentage / 100
  let retentionCents = 0;
  let retentionPercent = 0;
  if (!retentionPercentParsed.isEmpty && retentionPercentParsed.valid) {
    retentionPercent = retentionPercentParsed.percent;
    retentionCents = calculateBasisPoints(retentionEligibleCents, retentionPercentParsed.basisPoints);
  } else if (retentionPercentParsed.isEmpty && retentionParsed.valid) {
    retentionCents = retentionParsed.cents;
    retentionPercent =
      retentionEligibleCents > 0 && retentionCents > 0
        ? Math.round((retentionCents / retentionEligibleCents) * 10000) / 100
        : 0;
  }

  const retentionPercentDisplay = formatPercentDisplay(retentionPercent);

  // Additional Withholdings:
  // Every percentage entry is computed strictly from Original Full Voucher Amount (grossWithTaxesCents).
  // Fixed entries use exact entered LKR amount.
  const computedWithholdings: ComputedWithholdingLine[] = [];
  let allWithholdingsValid = true;

  if (Array.isArray(voucher.additionalWithholdings)) {
    voucher.additionalWithholdings.forEach((entry, idx) => {
      const label =
        entry.reason.trim() ||
        (lang === 'si' ? `අමතර අඩු කිරීම ${idx + 1}` : `Additional Withholding ${idx + 1}`);
      if (entry.method === 'percentage') {
        const pct = parseRetentionPercent(entry.valueInput ?? '');
        if (!pct.valid) {
          allWithholdingsValid = false;
          const err = lang === 'si' ? `${label}: ${pct.errorSi}` : `${label}: ${pct.errorEn}`;
          validationErrors.push(err);
          computedWithholdings.push({
            id: entry.id,
            reason: entry.reason,
            method: 'percentage',
            valueInput: entry.valueInput,
            percentDisplay: '0',
            amountCents: 0,
            valid: false,
            error: lang === 'si' ? pct.errorSi : pct.errorEn,
          });
        } else {
          const amtCents = calculateBasisPoints(grossWithTaxesCents, pct.basisPoints);
          computedWithholdings.push({
            id: entry.id,
            reason: entry.reason,
            method: 'percentage',
            valueInput: entry.valueInput,
            percentDisplay: formatPercentDisplay(pct.percent),
            amountCents: amtCents,
            valid: true,
          });
        }
      } else {
        const amt = parseLkrInputToCents(entry.valueInput ?? '', true);
        if (!amt.valid) {
          allWithholdingsValid = false;
          const err = lang === 'si' ? `${label}: ${amt.errorSi}` : `${label}: ${amt.errorEn}`;
          validationErrors.push(err);
          computedWithholdings.push({
            id: entry.id,
            reason: entry.reason,
            method: 'fixed',
            valueInput: entry.valueInput,
            percentDisplay: '0',
            amountCents: 0,
            valid: false,
            error: lang === 'si' ? amt.errorSi : amt.errorEn,
          });
        } else {
          computedWithholdings.push({
            id: entry.id,
            reason: entry.reason,
            method: 'fixed',
            valueInput: entry.valueInput,
            percentDisplay: '0',
            amountCents: amt.cents,
            valid: true,
          });
        }
      }
    });
  } else {
    // Legacy compatibility for callers/tests passing only otherDeductionsInput
    const otherParsed = parseLkrInputToCents(voucher.otherDeductionsInput ?? '', true);
    if (!otherParsed.valid) {
      allWithholdingsValid = false;
      validationErrors.push(
        lang === 'si'
          ? `වෙනත් අඩු කිරීම්: ${otherParsed.errorSi}`
          : `Other Deductions: ${otherParsed.errorEn}`
      );
    } else if (otherParsed.cents > 0) {
      computedWithholdings.push({
        id: 'legacy-other',
        reason:
          (voucher.otherDeductionsLabel ?? '').trim() ||
          (lang === 'si' ? 'වෙනත් අඩු කිරීම්' : 'Other Deductions'),
        method: 'fixed',
        valueInput: voucher.otherDeductionsInput,
        percentDisplay: '0',
        amountCents: otherParsed.cents,
        valid: true,
      });
    }
  }

  const additionalWithholdingsTotalCents = computedWithholdings.reduce(
    (sum, item) => sum + item.amountCents,
    0
  );
  const otherDeductionsCents = additionalWithholdingsTotalCents;
  const totalDeductionsCents = retentionCents + additionalWithholdingsTotalCents;
  const netPayableCents = grossWithTaxesCents - totalDeductionsCents;

  const paymentDistributionBalanced =
    grossValid &&
    netPayableCents >= 0 &&
    netPayableCents + retentionCents + additionalWithholdingsTotalCents === grossWithTaxesCents;

  if (
    grossValid &&
    retentionPercentParsed.valid &&
    (retentionPercentParsed.isEmpty ? retentionParsed.valid : true) &&
    allWithholdingsValid &&
    netPayableCents < 0
  ) {
    validationErrors.push(
      lang === 'si'
        ? 'රඳවා ගැනීම සහ අමතර අඩු කිරීම්වල එකතුව මුල් වවුචර් මුදල ඉක්මවන බැවින් ගෙවීම් බෙදීම සමතුලිත නොවේ.'
        : 'Total of Retention and Additional Withholdings exceeds Original Full Voucher Amount; payment distribution does not balance.'
    );
  }

  const safeNetForWords = Math.max(0, netPayableCents);

  return {
    grossCents,
    taxableGrossCents,
    taxExemptGrossCents,
    retentionEligibleCents,
    nonRetainableCents,
    ssclRatePercent: effectiveSsclPercent,
    ssclCents,
    ssclBasisCents,
    vatRatePercent: effectiveVatPercent,
    vatCents,
    vatBasisCents,
    totalTaxesCents,
    grossWithTaxesCents,
    retentionPercent,
    retentionPercentDisplay,
    retentionCents,
    additionalWithholdings: computedWithholdings,
    additionalWithholdingsTotalCents,
    otherDeductionsCents,
    totalDeductionsCents,
    netPayableCents,
    paymentDistributionBalanced,
    isValid: validationErrors.length === 0,
    validationErrors,
    netPayableSinhalaWords: centsToSinhalaCurrencyWords(safeNetForWords),
    netPayableEnglishWords: centsToEnglishCurrencyWords(safeNetForWords),
    grossWithTaxesSinhalaWords: centsToSinhalaCurrencyWords(Math.max(0, grossWithTaxesCents)),
  };
}
