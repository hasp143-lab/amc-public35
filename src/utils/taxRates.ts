import type { TaxRateHistoryEntry, VoucherTaxSnapshot } from '../types/unifiedPms';
import { SSCL_RATE_PERCENT, VAT_RATE_PERCENT } from './currency';

export const DEFAULT_TAX_RATE_HISTORY: TaxRateHistoryEntry[] = [
  {
    id: 'tax-rate-default-2024',
    ssclRatePercent: SSCL_RATE_PERCENT, // 2.5%
    vatRatePercent: VAT_RATE_PERCENT, // 18%
    effectiveFrom: '2024-01-01',
    notes: 'Default statutory baseline rates (SSCL 2.5%, VAT 18%) preserved from Public 35 system.',
    createdBy: 'System Baseline',
    createdAt: '2024-01-01T00:00:00.000Z',
  },
];

export interface ResolvedTaxRates {
  ssclRatePercent: number;
  vatRatePercent: number;
  effectiveFrom: string;
  source: 'voucher_snapshot' | 'history_by_date' | 'baseline_default';
}

export function percentToBasisPoints(percent: number): number {
  if (!Number.isFinite(percent) || percent < 0) return 0;
  return Math.round(percent * 100);
}

export function validateTaxRateEntry(input: {
  ssclRatePercent: number;
  vatRatePercent: number;
  effectiveFrom: string;
}): { valid: boolean; errorSi?: string; errorEn?: string } {
  if (!Number.isFinite(input.ssclRatePercent) || input.ssclRatePercent < 0 || input.ssclRatePercent > 100) {
    return {
      valid: false,
      errorSi: 'SSCL බදු ප්‍රතිශතය 0% සිට 100% දක්වා විය යුතුය.',
      errorEn: 'SSCL rate must be between 0% and 100%.',
    };
  }
  if (!Number.isFinite(input.vatRatePercent) || input.vatRatePercent < 0 || input.vatRatePercent > 100) {
    return {
      valid: false,
      errorSi: 'VAT බදු ප්‍රතිශතය 0% සිට 100% දක්වා විය යුතුය.',
      errorEn: 'VAT rate must be between 0% and 100%.',
    };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test((input.effectiveFrom || '').trim())) {
    return {
      valid: false,
      errorSi: 'බලපැවැත්වෙන දිනය YYYY-MM-DD ආකෘතියෙන් ඇතුළත් කරන්න.',
      errorEn: 'Effective-from date must be in YYYY-MM-DD format.',
    };
  }
  return { valid: true };
}

/**
 * Resolves applicable SSCL & VAT rates for a voucher WITHOUT ever retroactively
 * recalculating past vouchers that already have a saved snapshot.
 *
 * Precedence:
 * 1. Explicit snapshot stored on the voucher record itself
 * 2. Stored voucherTaxSnapshots entry captured when the voucher was saved
 * 3. Latest taxRateHistory entry where effectiveFrom <= voucherDate
 * 4. Baseline defaults (SSCL 2.5%, VAT 18%)
 */
export function resolveApplicableTaxRates(params: {
  voucherId?: string;
  voucherDate?: string;
  voucherSsclSnapshot?: number;
  voucherVatSnapshot?: number;
  voucherEffectiveFrom?: string;
  taxRateHistory?: TaxRateHistoryEntry[];
  voucherTaxSnapshots?: Record<string, VoucherTaxSnapshot>;
}): ResolvedTaxRates {
  if (
    typeof params.voucherSsclSnapshot === 'number' &&
    Number.isFinite(params.voucherSsclSnapshot) &&
    typeof params.voucherVatSnapshot === 'number' &&
    Number.isFinite(params.voucherVatSnapshot)
  ) {
    return {
      ssclRatePercent: params.voucherSsclSnapshot,
      vatRatePercent: params.voucherVatSnapshot,
      effectiveFrom: params.voucherEffectiveFrom || params.voucherDate || '2024-01-01',
      source: 'voucher_snapshot',
    };
  }

  if (params.voucherId && params.voucherTaxSnapshots?.[params.voucherId]) {
    const snap = params.voucherTaxSnapshots[params.voucherId];
    return {
      ssclRatePercent: snap.ssclRatePercent,
      vatRatePercent: snap.vatRatePercent,
      effectiveFrom: snap.effectiveFrom,
      source: 'voucher_snapshot',
    };
  }

  const history =
    Array.isArray(params.taxRateHistory) && params.taxRateHistory.length > 0
      ? params.taxRateHistory
      : DEFAULT_TAX_RATE_HISTORY;

  const targetDate = (params.voucherDate || '').trim();
  const sorted = [...history].sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));

  if (/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
    const match = sorted.find((entry) => entry.effectiveFrom <= targetDate);
    if (match) {
      return {
        ssclRatePercent: match.ssclRatePercent,
        vatRatePercent: match.vatRatePercent,
        effectiveFrom: match.effectiveFrom,
        source: 'history_by_date',
      };
    }
  }

  const oldest = sorted[sorted.length - 1];
  if (oldest) {
    return {
      ssclRatePercent: oldest.ssclRatePercent,
      vatRatePercent: oldest.vatRatePercent,
      effectiveFrom: oldest.effectiveFrom,
      source: 'history_by_date',
    };
  }

  return {
    ssclRatePercent: SSCL_RATE_PERCENT,
    vatRatePercent: VAT_RATE_PERCENT,
    effectiveFrom: '2024-01-01',
    source: 'baseline_default',
  };
}
