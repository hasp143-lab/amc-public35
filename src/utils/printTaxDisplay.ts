export type PrintTaxDisplayMode = 'per_item' | 'summary_total';

export const TAX_DISPLAY_STORAGE_KEY = 'amc_public35_print_tax_display_mode';

export function readStoredTaxDisplayMode(storage?: Pick<Storage, 'getItem'> | null): PrintTaxDisplayMode {
  try {
    const target =
      storage !== undefined
        ? storage
        : typeof localStorage !== 'undefined'
          ? localStorage
          : null;
    if (!target) return 'per_item';
    const saved = target.getItem(TAX_DISPLAY_STORAGE_KEY);
    return saved === 'summary_total' ? 'summary_total' : 'per_item';
  } catch {
    return 'per_item';
  }
}

export function saveStoredTaxDisplayMode(
  mode: PrintTaxDisplayMode,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  try {
    const target =
      storage !== undefined
        ? storage
        : typeof localStorage !== 'undefined'
          ? localStorage
          : null;
    if (!target) return;
    target.setItem(TAX_DISPLAY_STORAGE_KEY, mode);
  } catch {
    // Ignore storage write errors in restricted contexts
  }
}

export interface PrintTaxDisplayFlags {
  showInlinePerItemTax: boolean;
  showSummarySsclRow: boolean;
  showSummaryVatRow: boolean;
}

export function computePrintTaxDisplayFlags(params: {
  taxDisplayMode: PrintTaxDisplayMode;
  enableSscl: boolean;
  enableVat: boolean;
  ssclCents: number;
  vatCents: number;
}): PrintTaxDisplayFlags {
  const { taxDisplayMode, enableSscl, enableVat, ssclCents, vatCents } = params;
  return {
    showInlinePerItemTax: taxDisplayMode === 'per_item',
    showSummarySsclRow: taxDisplayMode === 'summary_total' && enableSscl && ssclCents > 0,
    showSummaryVatRow: taxDisplayMode === 'summary_total' && enableVat && vatCents > 0,
  };
}
