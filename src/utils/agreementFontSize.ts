export const AGREEMENT_FONT_SIZE_MIN = 10.0;
export const AGREEMENT_FONT_SIZE_MAX = 16.0;
export const AGREEMENT_FONT_SIZE_STEP = 0.25;
export const DEFAULT_AGREEMENT_FONT_SIZE_PX = 13.2;
export const AGREEMENT_FONT_SIZE_STORAGE_KEY = 'amc_public35_agreement_font_size_px';

const FONT_SIZE_CLASS_MAP: Record<string, string> = {
  '10': 'agreement-fs-1000',
  '10.25': 'agreement-fs-1025',
  '10.5': 'agreement-fs-1050',
  '10.75': 'agreement-fs-1075',
  '11': 'agreement-fs-1100',
  '11.25': 'agreement-fs-1125',
  '11.5': 'agreement-fs-1150',
  '11.75': 'agreement-fs-1175',
  '12': 'agreement-fs-1200',
  '12.25': 'agreement-fs-1225',
  '12.5': 'agreement-fs-1250',
  '12.75': 'agreement-fs-1275',
  '13': 'agreement-fs-1300',
  '13.25': 'agreement-fs-1325',
  '13.5': 'agreement-fs-1350',
  '13.75': 'agreement-fs-1375',
  '14': 'agreement-fs-1400',
  '14.25': 'agreement-fs-1425',
  '14.5': 'agreement-fs-1450',
  '14.75': 'agreement-fs-1475',
  '15': 'agreement-fs-1500',
  '15.25': 'agreement-fs-1525',
  '15.5': 'agreement-fs-1550',
  '15.75': 'agreement-fs-1575',
  '16': 'agreement-fs-1600',
};

export function isDefaultAgreementFontSizePx(fontSizePx: number): boolean {
  return Number.isFinite(fontSizePx) && Math.abs(fontSizePx - DEFAULT_AGREEMENT_FONT_SIZE_PX) < 0.001;
}

export function normalizeAgreementFontSizePx(value: unknown): number {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.trim()) : NaN;
  if (!Number.isFinite(parsed)) {
    return DEFAULT_AGREEMENT_FONT_SIZE_PX;
  }
  if (isDefaultAgreementFontSizePx(parsed)) {
    return DEFAULT_AGREEMENT_FONT_SIZE_PX;
  }
  const clamped = Math.min(AGREEMENT_FONT_SIZE_MAX, Math.max(AGREEMENT_FONT_SIZE_MIN, parsed));
  const stepsFromMin = Math.round((clamped - AGREEMENT_FONT_SIZE_MIN) / AGREEMENT_FONT_SIZE_STEP);
  const snapped = Number((AGREEMENT_FONT_SIZE_MIN + stepsFromMin * AGREEMENT_FONT_SIZE_STEP).toFixed(2));
  return Math.min(AGREEMENT_FONT_SIZE_MAX, Math.max(AGREEMENT_FONT_SIZE_MIN, snapped));
}

export function formatAgreementFontSizePx(fontSizePx: number): string {
  const normalized = normalizeAgreementFontSizePx(fontSizePx);
  if (isDefaultAgreementFontSizePx(normalized)) {
    return '13.2px';
  }
  return `${normalized.toFixed(2)}px`;
}

export function getAgreementFontSizeClassName(fontSizePx: number): string {
  const normalized = normalizeAgreementFontSizePx(fontSizePx);
  if (isDefaultAgreementFontSizePx(normalized)) {
    return '';
  }
  return FONT_SIZE_CLASS_MAP[String(normalized)] ?? '';
}

export function readStoredAgreementFontSizePx(
  storage?: Pick<Storage, 'getItem'> | null
): number {
  try {
    const target =
      storage !== undefined
        ? storage
        : typeof localStorage !== 'undefined'
          ? localStorage
          : null;
    if (!target) return DEFAULT_AGREEMENT_FONT_SIZE_PX;
    const saved = target.getItem(AGREEMENT_FONT_SIZE_STORAGE_KEY);
    if (saved === null || saved.trim() === '') {
      return DEFAULT_AGREEMENT_FONT_SIZE_PX;
    }
    return normalizeAgreementFontSizePx(saved);
  } catch {
    return DEFAULT_AGREEMENT_FONT_SIZE_PX;
  }
}

export function saveStoredAgreementFontSizePx(
  fontSizePx: number,
  storage?: Pick<Storage, 'setItem'> | null
): number {
  const normalized = normalizeAgreementFontSizePx(fontSizePx);
  try {
    const target =
      storage !== undefined
        ? storage
        : typeof localStorage !== 'undefined'
          ? localStorage
          : null;
    if (target) {
      target.setItem(AGREEMENT_FONT_SIZE_STORAGE_KEY, String(normalized));
    }
  } catch {
    // Ignore storage write errors in restricted contexts
  }
  return normalized;
}

export function resetStoredAgreementFontSizePx(
  storage?: Pick<Storage, 'removeItem'> | null
): number {
  try {
    const target =
      storage !== undefined
        ? storage
        : typeof localStorage !== 'undefined'
          ? localStorage
          : null;
    if (target) {
      target.removeItem(AGREEMENT_FONT_SIZE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
  return DEFAULT_AGREEMENT_FONT_SIZE_PX;
}
