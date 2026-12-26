import { DEFAULT_LAYOUT_CONFIG, DEMO_VOUCHERS } from '../data/demoVouchers';
import {
  AdditionalWithholding,
  General35LayoutConfig,
  VoucherRecord,
  WithholdingMethod,
} from '../types/voucher';
import { parseLkrInputToCents } from '../utils/currency';

/**
 * Storage abstraction layer designed so localStorage can be swapped for
 * Firebase / Cloud SQL / REST API without touching UI components.
 */
export interface VoucherRepository {
  listVouchers(): Promise<VoucherRecord[]>;
  getVoucherById(id: string): Promise<VoucherRecord | null>;
  saveVoucher(voucher: VoucherRecord): Promise<VoucherRecord>;
  deleteVoucher(id: string): Promise<void>;
  restoreDemoData(): Promise<VoucherRecord[]>;
  clearDemoData(): Promise<VoucherRecord[]>;
  getLayoutConfig(): Promise<General35LayoutConfig>;
  saveLayoutConfig(config: General35LayoutConfig): Promise<General35LayoutConfig>;
  resetLayoutConfig(): Promise<General35LayoutConfig>;
}

const STORAGE_KEY_VOUCHERS = 'amc_public35_vouchers_v1';
const STORAGE_KEY_DEMO_INITIALIZED = 'amc_public35_demo_init_v1';
const STORAGE_KEY_LAYOUT_CONFIG = 'amc_public35_layout_config_v1';

function asString(val: unknown, fallback = ''): string {
  return typeof val === 'string' ? val : fallback;
}

export function normalizeVoucherRecord(raw: unknown): VoucherRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const now = new Date().toISOString();
  const validCategories = new Set([
    'community_society',
    'contractor_institution',
    'individual_contractor',
    'supplier',
  ]);
  const category =
    typeof r.contractorCategory === 'string' && validCategories.has(r.contractorCategory)
      ? (r.contractorCategory as VoucherRecord['contractorCategory'])
      : 'contractor_institution';

  const taxBasis =
    r.taxBasis === 'vat_on_gross_plus_sscl' ? 'vat_on_gross_plus_sscl' : 'direct_on_gross';

  const seenLineIds = new Set<string>();
  const lineItems = Array.isArray(r.lineItems)
    ? r.lineItems
        .filter((li): li is Record<string, unknown> => Boolean(li && typeof li === 'object'))
        .map((li, idx) => {
          let lineId = asString(li.id, `li-${idx}`);
          while (seenLineIds.has(lineId)) {
            lineId = `${lineId}-${idx}`;
          }
          seenLineIds.add(lineId);
          return {
            id: lineId,
            dateOrRef: asString(li.dateOrRef),
            description: asString(li.description),
            amountInput: asString(li.amountInput),
            isNonRetainable: Boolean(li.isNonRetainable),
            isTaxExempt: Boolean(li.isTaxExempt),
            ...(li.isMainParticulars ? { isMainParticulars: true } : {}),
          };
        })
    : [];

  let additionalWithholdings: AdditionalWithholding[] = [];
  let legacyOtherDeductionsInput = asString(r.otherDeductionsInput);
  let legacyOtherDeductionsLabel = asString(r.otherDeductionsLabel);

  if (Array.isArray(r.additionalWithholdings)) {
    const seenWhIds = new Set<string>();
    additionalWithholdings = r.additionalWithholdings
      .filter((wh): wh is Record<string, unknown> => Boolean(wh && typeof wh === 'object'))
      .map((wh, idx) => {
        let whId = asString(wh.id, `wh-${idx}`);
        while (seenWhIds.has(whId)) {
          whId = `${whId}-${idx}`;
        }
        seenWhIds.add(whId);
        const method: WithholdingMethod = wh.method === 'percentage' ? 'percentage' : 'fixed';
        return {
          id: whId,
          reason: asString(wh.reason),
          method,
          valueInput: asString(wh.valueInput),
        };
      });
  } else {
    const legacyParsed = parseLkrInputToCents(legacyOtherDeductionsInput, true);
    if (legacyParsed.valid && legacyParsed.cents > 0) {
      additionalWithholdings = [
        {
          id: 'wh-legacy-1',
          reason: legacyOtherDeductionsLabel.trim() || 'වෙනත් අඩු කිරීම් / Other Deductions',
          method: 'fixed',
          valueInput: legacyOtherDeductionsInput,
        },
      ];
      legacyOtherDeductionsInput = '';
      legacyOtherDeductionsLabel = '';
    }
  }

  return {
    id: asString(r.id, `voucher-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`),
    isDemo: Boolean(r.isDemo),
    voucherNumber: asString(r.voucherNumber),
    voucherDate: asString(r.voucherDate, now.slice(0, 10)),
    chequeNumber: asString(r.chequeNumber),
    chequeDate: asString(r.chequeDate),
    projectNumber: asString(r.projectNumber),
    projectName: asString(r.projectName),
    voteHead: asString(r.voteHead),
    objectCode: typeof r.objectCode === 'string' ? r.objectCode : '',
    department: asString(r.department),
    station: (() => {
      const raw = typeof r.station === 'string' ? r.station.trim() : '';
      if (
        !raw ||
        raw === 'මහ නගර සභාව' ||
        raw === 'මහා නගර සභාව' ||
        raw === 'ගිණුම් හා මුදල් අංශය'
      ) {
        return 'අනුරාධපුර මහා නගර සභාව';
      }
      return raw.replace(/ගිණුම් හා මුදල් අංශය/g, 'අනුරාධපුර මහා නගර සභාව');
    })(),
    warrantRef: typeof r.warrantRef === 'string' ? r.warrantRef : '',
    contractorCategory: category,
    contractorName: asString(r.contractorName),
    contractorAddress: asString(r.contractorAddress),
    contractorRegOrNic: asString(r.contractorRegOrNic),
    contractorVatReg: asString(r.contractorVatReg),
    paymentParticulars: asString(r.paymentParticulars),
    lineItems,
    grossAmountInput: asString(r.grossAmountInput),
    enableSscl: Boolean(r.enableSscl),
    enableVat: Boolean(r.enableVat),
    taxBasis,
    retentionPercentInput: asString(r.retentionPercentInput),
    retentionAmountInput: asString(r.retentionAmountInput),
    additionalWithholdings,
    otherDeductionsInput: legacyOtherDeductionsInput,
    otherDeductionsLabel: legacyOtherDeductionsLabel,
    reverseNotes: asString(r.reverseNotes),
    payeeReceiptName: asString(r.payeeReceiptName),
    stampDutyNote: asString(r.stampDutyNote),
    expenditureHeadId:
      typeof r.expenditureHeadId === 'string' && r.expenditureHeadId
        ? r.expenditureHeadId
        : undefined,
    contractId: typeof r.contractId === 'string' && r.contractId ? r.contractId : undefined,
    financialYear:
      typeof r.financialYear === 'string' && r.financialYear ? r.financialYear : undefined,
    paymentStatus:
      r.paymentStatus === 'paid' || r.paymentStatus === 'cancelled' || r.paymentStatus === 'draft'
        ? r.paymentStatus
        : 'draft',
    paidDate: typeof r.paidDate === 'string' && r.paidDate ? r.paidDate : undefined,
    createdAt: asString(r.createdAt, now),
    updatedAt: asString(r.updatedAt, asString(r.createdAt, now)),
  };
}

export function deduplicateVouchersById(items: VoucherRecord[]): VoucherRecord[] {
  const byId = new Map<string, VoucherRecord>();
  for (const item of items) {
    const existing = byId.get(item.id);
    if (!existing) {
      byId.set(item.id, item);
    } else if ((item.updatedAt || '').localeCompare(existing.updatedAt || '') >= 0) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values());
}

export function normalizeLayoutConfig(raw: unknown): General35LayoutConfig {
  if (!raw || typeof raw !== 'object') return DEFAULT_LAYOUT_CONFIG;
  const r = raw as Partial<General35LayoutConfig>;
  const departmentSinhala =
    r.departmentSinhala === 'ගිණුම් හා මුදල් අංශය'
      ? 'මහ නගර සභාව'
      : r.departmentSinhala ?? DEFAULT_LAYOUT_CONFIG.departmentSinhala;
  return {
    ...DEFAULT_LAYOUT_CONFIG,
    ...r,
    departmentSinhala,
    frontSignatureLabels: Array.isArray(r.frontSignatureLabels)
      ? r.frontSignatureLabels
      : DEFAULT_LAYOUT_CONFIG.frontSignatureLabels,
    reverseSignatureLabels: Array.isArray(r.reverseSignatureLabels)
      ? r.reverseSignatureLabels
      : DEFAULT_LAYOUT_CONFIG.reverseSignatureLabels,
  };
}

class LocalStorageVoucherRepository implements VoucherRepository {
  private memoryVouchersFallback: VoucherRecord[] | null = null;
  private memoryConfigFallback: General35LayoutConfig | null = null;

  private readVouchersRaw(): VoucherRecord[] {
    try {
      const initialized = localStorage.getItem(STORAGE_KEY_DEMO_INITIALIZED);
      const raw = localStorage.getItem(STORAGE_KEY_VOUCHERS);

      if (!initialized && !raw) {
        try {
          localStorage.setItem(STORAGE_KEY_VOUCHERS, JSON.stringify(DEMO_VOUCHERS));
          localStorage.setItem(STORAGE_KEY_DEMO_INITIALIZED, 'true');
        } catch {
          // Ignore storage write errors in restricted contexts
        }
        return [...DEMO_VOUCHERS];
      }

      if (!raw) return this.memoryVouchersFallback ? [...this.memoryVouchersFallback] : [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const normalized = parsed
        .map(normalizeVoucherRecord)
        .filter((v): v is VoucherRecord => v !== null);
      const deduped = deduplicateVouchersById(normalized);
      if (deduped.length !== normalized.length) {
        this.writeVouchersRaw(deduped);
      }
      return deduped;
    } catch {
      return this.memoryVouchersFallback
        ? deduplicateVouchersById(this.memoryVouchersFallback)
        : [...DEMO_VOUCHERS];
    }
  }

  private writeVouchersRaw(vouchers: VoucherRecord[]): void {
    const deduped = deduplicateVouchersById(vouchers);
    this.memoryVouchersFallback = deduped;
    try {
      localStorage.setItem(STORAGE_KEY_VOUCHERS, JSON.stringify(deduped));
      localStorage.setItem(STORAGE_KEY_DEMO_INITIALIZED, 'true');
    } catch {
      // Keep in-memory copy if localStorage is unavailable/full
    }
  }

  async listVouchers(): Promise<VoucherRecord[]> {
    const items = this.readVouchersRaw();
    return items.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  }

  async getVoucherById(id: string): Promise<VoucherRecord | null> {
    const items = this.readVouchersRaw();
    return items.find((v) => v.id === id) ?? null;
  }

  async saveVoucher(voucher: VoucherRecord): Promise<VoucherRecord> {
    const items = this.readVouchersRaw();
    const now = new Date().toISOString();
    const normalized = normalizeVoucherRecord(voucher) ?? voucher;
    const recordToSave: VoucherRecord = {
      ...normalized,
      updatedAt: now,
      createdAt: normalized.createdAt || now,
    };

    const existingIdx = items.findIndex((v) => v.id === recordToSave.id);
    if (existingIdx >= 0) {
      items[existingIdx] = recordToSave;
    } else {
      items.unshift(recordToSave);
    }

    this.writeVouchersRaw(items);
    return recordToSave;
  }

  async deleteVoucher(id: string): Promise<void> {
    const items = this.readVouchersRaw().filter((v) => v.id !== id);
    this.writeVouchersRaw(items);
  }

  async restoreDemoData(): Promise<VoucherRecord[]> {
    const current = this.readVouchersRaw();
    const nonDemo = current.filter((v) => !v.isDemo);
    const existingIds = new Set(nonDemo.map((v) => v.id));
    const safeDemos = DEMO_VOUCHERS.map((demo, idx) => {
      if (!existingIds.has(demo.id)) {
        existingIds.add(demo.id);
        return demo;
      }
      let candidateId = `${demo.id}-restored-${Date.now()}-${idx}`;
      while (existingIds.has(candidateId)) {
        candidateId = `${candidateId}-x`;
      }
      existingIds.add(candidateId);
      return { ...demo, id: candidateId };
    });
    const merged = deduplicateVouchersById([...safeDemos, ...nonDemo]);
    this.writeVouchersRaw(merged);
    return merged.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  }

  async clearDemoData(): Promise<VoucherRecord[]> {
    const nonDemo = this.readVouchersRaw().filter((v) => !v.isDemo);
    this.writeVouchersRaw(nonDemo);
    return nonDemo.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  }

  async getLayoutConfig(): Promise<General35LayoutConfig> {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_LAYOUT_CONFIG);
      if (!raw) return this.memoryConfigFallback ?? DEFAULT_LAYOUT_CONFIG;
      const parsed = JSON.parse(raw);
      return normalizeLayoutConfig(parsed);
    } catch {
      return this.memoryConfigFallback ?? DEFAULT_LAYOUT_CONFIG;
    }
  }

  async saveLayoutConfig(config: General35LayoutConfig): Promise<General35LayoutConfig> {
    const normalized = normalizeLayoutConfig(config);
    this.memoryConfigFallback = normalized;
    try {
      localStorage.setItem(STORAGE_KEY_LAYOUT_CONFIG, JSON.stringify(normalized));
    } catch {
      // Keep in-memory copy if localStorage is unavailable/full
    }
    return normalized;
  }

  async resetLayoutConfig(): Promise<General35LayoutConfig> {
    this.memoryConfigFallback = DEFAULT_LAYOUT_CONFIG;
    try {
      localStorage.setItem(STORAGE_KEY_LAYOUT_CONFIG, JSON.stringify(DEFAULT_LAYOUT_CONFIG));
    } catch {
      // Ignore storage write errors in restricted contexts
    }
    return DEFAULT_LAYOUT_CONFIG;
  }
}

export interface LocalVoucherBackupData {
  vouchers: VoucherRecord[];
  hasSavedVouchersKey: boolean;
  layoutConfig: General35LayoutConfig | null;
  hasSavedLayoutKey: boolean;
}

/**
 * Strictly read-only inspection of existing browser localStorage voucher records
 * and layout configuration. Never modifies, seeds, or clears localStorage.
 */
export function readLocalVoucherBackupData(): LocalVoucherBackupData {
  let vouchers: VoucherRecord[] = [];
  let hasSavedVouchersKey = false;
  let layoutConfig: General35LayoutConfig | null = null;
  let hasSavedLayoutKey = false;

  try {
    const rawVouchers = localStorage.getItem(STORAGE_KEY_VOUCHERS);
    if (rawVouchers !== null) {
      hasSavedVouchersKey = true;
      const parsed = JSON.parse(rawVouchers);
      if (Array.isArray(parsed)) {
        vouchers = deduplicateVouchersById(
          parsed
            .map(normalizeVoucherRecord)
            .filter((v): v is VoucherRecord => v !== null)
        );
      }
    }
  } catch {
    vouchers = [];
  }

  try {
    const rawConfig = localStorage.getItem(STORAGE_KEY_LAYOUT_CONFIG);
    if (rawConfig !== null) {
      hasSavedLayoutKey = true;
      layoutConfig = normalizeLayoutConfig(JSON.parse(rawConfig));
    }
  } catch {
    layoutConfig = null;
  }

  return {
    vouchers,
    hasSavedVouchersKey,
    layoutConfig,
    hasSavedLayoutKey,
  };
}

export const voucherRepository: VoucherRepository = new LocalStorageVoucherRepository();
