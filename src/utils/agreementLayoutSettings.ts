import {
  DEFAULT_AGREEMENT_FONT_SIZE_PX,
  normalizeAgreementFontSizePx,
  readStoredAgreementFontSizePx,
  resetStoredAgreementFontSizePx,
  saveStoredAgreementFontSizePx,
} from './agreementFontSize';

export interface AgreementMarginsMm {
  topMm: number;
  leftMm: number;
  rightMm: number;
  bottomPages1To5Mm: number;
  bottomPage6Mm: number;
}

export interface AgreementLayoutSettings extends AgreementMarginsMm {
  fontSizePx: number;
}

export const AGREEMENT_MARGIN_SIDE_MIN_MM = 5.0;
export const AGREEMENT_MARGIN_SIDE_MAX_MM = 30.0;
export const AGREEMENT_MARGIN_TOP_MIN_MM = 5.0;
export const AGREEMENT_MARGIN_TOP_MAX_MM = 30.0;
export const AGREEMENT_MARGIN_BOTTOM_MIN_MM = 12.0;
export const AGREEMENT_MARGIN_BOTTOM_MAX_MM = 35.0;
export const AGREEMENT_MARGIN_STEP_MM = 0.5;

export const DEFAULT_AGREEMENT_MARGINS_MM: Readonly<AgreementMarginsMm> = {
  topMm: 10.0,
  leftMm: 10.0,
  rightMm: 10.0,
  bottomPages1To5Mm: 18.0,
  bottomPage6Mm: 14.0,
};

export const DEFAULT_AGREEMENT_LAYOUT_SETTINGS: Readonly<AgreementLayoutSettings> = {
  ...DEFAULT_AGREEMENT_MARGINS_MM,
  fontSizePx: DEFAULT_AGREEMENT_FONT_SIZE_PX,
};

export const AGREEMENT_LAYOUT_SETTINGS_STORAGE_KEY = 'amc_public35_agreement_layout_settings';

export function normalizeMarginMm(
  value: unknown,
  minMm: number,
  maxMm: number,
  fallbackMm: number
): number {
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value.trim())
        : NaN;

  if (!Number.isFinite(parsed)) {
    return fallbackMm;
  }

  const clamped = Math.min(maxMm, Math.max(minMm, parsed));
  const steps = Math.round((clamped - minMm) / AGREEMENT_MARGIN_STEP_MM);
  const snapped = Number((minMm + steps * AGREEMENT_MARGIN_STEP_MM).toFixed(1));
  return Math.min(maxMm, Math.max(minMm, snapped));
}

export function normalizeAgreementLayoutSettings(
  value: Partial<AgreementLayoutSettings> | null | undefined
): AgreementLayoutSettings {
  const src = value ?? {};
  return {
    topMm: normalizeMarginMm(
      src.topMm,
      AGREEMENT_MARGIN_TOP_MIN_MM,
      AGREEMENT_MARGIN_TOP_MAX_MM,
      DEFAULT_AGREEMENT_MARGINS_MM.topMm
    ),
    leftMm: normalizeMarginMm(
      src.leftMm,
      AGREEMENT_MARGIN_SIDE_MIN_MM,
      AGREEMENT_MARGIN_SIDE_MAX_MM,
      DEFAULT_AGREEMENT_MARGINS_MM.leftMm
    ),
    rightMm: normalizeMarginMm(
      src.rightMm,
      AGREEMENT_MARGIN_SIDE_MIN_MM,
      AGREEMENT_MARGIN_SIDE_MAX_MM,
      DEFAULT_AGREEMENT_MARGINS_MM.rightMm
    ),
    bottomPages1To5Mm: normalizeMarginMm(
      src.bottomPages1To5Mm,
      AGREEMENT_MARGIN_BOTTOM_MIN_MM,
      AGREEMENT_MARGIN_BOTTOM_MAX_MM,
      DEFAULT_AGREEMENT_MARGINS_MM.bottomPages1To5Mm
    ),
    bottomPage6Mm: normalizeMarginMm(
      src.bottomPage6Mm,
      AGREEMENT_MARGIN_BOTTOM_MIN_MM,
      AGREEMENT_MARGIN_BOTTOM_MAX_MM,
      DEFAULT_AGREEMENT_MARGINS_MM.bottomPage6Mm
    ),
    fontSizePx:
      src.fontSizePx !== undefined
        ? normalizeAgreementFontSizePx(src.fontSizePx)
        : DEFAULT_AGREEMENT_FONT_SIZE_PX,
  };
}

export function areAgreementLayoutSettingsEqual(
  a: AgreementLayoutSettings,
  b: AgreementLayoutSettings
): boolean {
  return (
    Math.abs(a.topMm - b.topMm) < 0.001 &&
    Math.abs(a.leftMm - b.leftMm) < 0.001 &&
    Math.abs(a.rightMm - b.rightMm) < 0.001 &&
    Math.abs(a.bottomPages1To5Mm - b.bottomPages1To5Mm) < 0.001 &&
    Math.abs(a.bottomPage6Mm - b.bottomPage6Mm) < 0.001 &&
    Math.abs(a.fontSizePx - b.fontSizePx) < 0.001
  );
}

export function isDefaultAgreementLayoutSettings(settings: AgreementLayoutSettings): boolean {
  return areAgreementLayoutSettingsEqual(
    normalizeAgreementLayoutSettings(settings),
    DEFAULT_AGREEMENT_LAYOUT_SETTINGS
  );
}

export function formatMarginMm(valueMm: number): string {
  return `${valueMm.toFixed(1)} mm`;
}

function toMarginToken(valueMm: number): string {
  return String(Math.round(valueMm * 10));
}

export function getAgreementMarginClassNames(
  margins: AgreementMarginsMm,
  isPageSix: boolean
): string {
  const normalized = normalizeAgreementLayoutSettings(margins);
  const classes: string[] = [];

  if (Math.abs(normalized.topMm - DEFAULT_AGREEMENT_MARGINS_MM.topMm) >= 0.001) {
    classes.push(`agreement-pt-${toMarginToken(normalized.topMm)}`);
  }
  if (Math.abs(normalized.leftMm - DEFAULT_AGREEMENT_MARGINS_MM.leftMm) >= 0.001) {
    classes.push(`agreement-pl-${toMarginToken(normalized.leftMm)}`);
  }
  if (Math.abs(normalized.rightMm - DEFAULT_AGREEMENT_MARGINS_MM.rightMm) >= 0.001) {
    classes.push(`agreement-pr-${toMarginToken(normalized.rightMm)}`);
  }

  const targetBottom = isPageSix ? normalized.bottomPage6Mm : normalized.bottomPages1To5Mm;
  const defaultBottom = isPageSix
    ? DEFAULT_AGREEMENT_MARGINS_MM.bottomPage6Mm
    : DEFAULT_AGREEMENT_MARGINS_MM.bottomPages1To5Mm;

  if (Math.abs(targetBottom - defaultBottom) >= 0.001) {
    classes.push(`agreement-pb-${toMarginToken(targetBottom)}`);
  }

  return classes.join(' ');
}

export function readStoredAgreementLayoutSettings(
  storage?: Pick<Storage, 'getItem'> | null
): AgreementLayoutSettings {
  try {
    const target =
      storage !== undefined
        ? storage
        : typeof localStorage !== 'undefined'
          ? localStorage
          : null;
    if (!target) {
      return { ...DEFAULT_AGREEMENT_LAYOUT_SETTINGS };
    }

    const raw = target.getItem(AGREEMENT_LAYOUT_SETTINGS_STORAGE_KEY);
    if (!raw || raw.trim() === '') {
      const legacyFontSizePx = readStoredAgreementFontSizePx(target);
      return normalizeAgreementLayoutSettings({ fontSizePx: legacyFontSizePx });
    }

    const parsed = JSON.parse(raw) as Partial<AgreementLayoutSettings>;
    return normalizeAgreementLayoutSettings(parsed);
  } catch {
    return { ...DEFAULT_AGREEMENT_LAYOUT_SETTINGS };
  }
}

export function saveStoredAgreementLayoutSettings(
  settings: Partial<AgreementLayoutSettings>,
  storage?: Pick<Storage, 'setItem'> | null
): AgreementLayoutSettings {
  const normalized = normalizeAgreementLayoutSettings(settings);
  try {
    const target =
      storage !== undefined
        ? storage
        : typeof localStorage !== 'undefined'
          ? localStorage
          : null;
    if (target) {
      target.setItem(AGREEMENT_LAYOUT_SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
      saveStoredAgreementFontSizePx(normalized.fontSizePx, target);
    }
  } catch {
    // Ignore storage write errors in restricted contexts
  }
  return normalized;
}

export function resetStoredAgreementLayoutSettings(
  storage?: Pick<Storage, 'removeItem'> | null
): AgreementLayoutSettings {
  try {
    const target =
      storage !== undefined
        ? storage
        : typeof localStorage !== 'undefined'
          ? localStorage
          : null;
    if (target) {
      target.removeItem(AGREEMENT_LAYOUT_SETTINGS_STORAGE_KEY);
      resetStoredAgreementFontSizePx(target);
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
  return { ...DEFAULT_AGREEMENT_LAYOUT_SETTINGS };
}
