export type AgreementFontFamilyId =
  | 'abhaya'
  | 'iskoola'
  | 'noto-sans-sinhala'
  | 'amalee'
  | 'amalee-thin';

export const DEFAULT_AGREEMENT_FONT_FAMILY: AgreementFontFamilyId = 'abhaya';
export const AGREEMENT_FONT_FAMILY_STORAGE_KEY = 'amc_public35_agreement_font_family';

export interface AgreementFontOption {
  id: AgreementFontFamilyId;
  label: string;
  available: boolean;
  bundledFiles: string[];
  requiresLegacyAmaleeEncoding: boolean;
}

/**
 * Verified font inventory in /public/fonts:
 * - Abhaya Libre: 8 woff2 files (weights 400, 500, 600, 700; latin + sinhala)
 * - Iskoola Pota: Windows built-in Unicode Sinhala system font
 * - Noto Sans Sinhala: 3 woff2 subsets (sinhala, latin-ext, latin; variable wght 400-700) + SIL OFL 1.1 (/fonts/NotoSansSinhala-OFL-1.1.txt)
 * - AMALEE: /public/fonts/AMALEE.TTF (legacy AMALEE encoding, 230 glyphs)
 * - AM_Amalee Thin: /public/fonts/am_amaleethin.ttf (legacy AM_Amalee encoding, 232 glyphs)
 */
export const AGREEMENT_FONT_OPTIONS: AgreementFontOption[] = [
  {
    id: 'abhaya',
    label: 'Abhaya Libre',
    available: true,
    bundledFiles: [
      '/fonts/abhaya-libre-400-sinhala.woff2',
      '/fonts/abhaya-libre-400-latin.woff2',
      '/fonts/abhaya-libre-500-sinhala.woff2',
      '/fonts/abhaya-libre-500-latin.woff2',
      '/fonts/abhaya-libre-600-sinhala.woff2',
      '/fonts/abhaya-libre-600-latin.woff2',
      '/fonts/abhaya-libre-700-sinhala.woff2',
      '/fonts/abhaya-libre-700-latin.woff2',
    ],
    requiresLegacyAmaleeEncoding: false,
  },
  {
    id: 'iskoola',
    label: 'Iskoola Pota',
    available: true,
    bundledFiles: [],
    requiresLegacyAmaleeEncoding: false,
  },
  {
    id: 'noto-sans-sinhala',
    label: 'Noto Sans Sinhala',
    available: true,
    bundledFiles: [
      '/fonts/noto-sans-sinhala-sinhala.woff2',
      '/fonts/noto-sans-sinhala-latin-ext.woff2',
      '/fonts/noto-sans-sinhala-latin.woff2',
    ],
    requiresLegacyAmaleeEncoding: false,
  },
  {
    id: 'amalee',
    label: 'AMALEE',
    available: true,
    bundledFiles: ['/fonts/AMALEE.TTF'],
    requiresLegacyAmaleeEncoding: true,
  },
  {
    id: 'amalee-thin',
    label: 'AM_Amalee Thin',
    available: true,
    bundledFiles: ['/fonts/am_amaleethin.ttf'],
    requiresLegacyAmaleeEncoding: true,
  },
];

export function isAgreementFontAvailable(fontId: AgreementFontFamilyId): boolean {
  return AGREEMENT_FONT_OPTIONS.some((opt) => opt.id === fontId && opt.available);
}

export function isDefaultAgreementFontFamily(fontId: AgreementFontFamilyId): boolean {
  return fontId === DEFAULT_AGREEMENT_FONT_FAMILY;
}

export function isLegacyAmaleeFontFamily(fontId: AgreementFontFamilyId): boolean {
  return fontId === 'amalee' || fontId === 'amalee-thin';
}

export function normalizeAgreementFontFamily(value: unknown): AgreementFontFamilyId {
  if (
    value === 'iskoola' ||
    value === 'noto-sans-sinhala' ||
    value === 'amalee' ||
    value === 'amalee-thin'
  ) {
    return value;
  }
  return DEFAULT_AGREEMENT_FONT_FAMILY;
}

export function getAgreementFontFamilyClassName(fontId: AgreementFontFamilyId): string {
  const normalized = normalizeAgreementFontFamily(fontId);
  if (normalized === 'iskoola') {
    return 'agreement-font-iskoola';
  }
  if (normalized === 'noto-sans-sinhala') {
    return 'agreement-font-noto-sans-sinhala';
  }
  if (normalized === 'amalee') {
    return 'agreement-font-amalee';
  }
  if (normalized === 'amalee-thin') {
    return 'agreement-font-amalee-thin';
  }
  return '';
}

export function formatAgreementFontFamilyLabel(fontId: AgreementFontFamilyId): string {
  const normalized = normalizeAgreementFontFamily(fontId);
  if (normalized === 'iskoola') return 'Iskoola Pota';
  if (normalized === 'noto-sans-sinhala') return 'Noto Sans Sinhala';
  if (normalized === 'amalee') return 'AMALEE';
  if (normalized === 'amalee-thin') return 'AM_Amalee Thin';
  return 'Abhaya Libre';
}

export function readStoredAgreementFontFamily(
  storage?: Pick<Storage, 'getItem'> | null
): AgreementFontFamilyId {
  try {
    const target =
      storage !== undefined
        ? storage
        : typeof localStorage !== 'undefined'
          ? localStorage
          : null;
    if (!target) return DEFAULT_AGREEMENT_FONT_FAMILY;
    const saved = target.getItem(AGREEMENT_FONT_FAMILY_STORAGE_KEY);
    if (!saved) return DEFAULT_AGREEMENT_FONT_FAMILY;
    return normalizeAgreementFontFamily(saved.trim());
  } catch {
    return DEFAULT_AGREEMENT_FONT_FAMILY;
  }
}

export function saveStoredAgreementFontFamily(
  fontId: AgreementFontFamilyId,
  storage?: Pick<Storage, 'setItem'> | null
): AgreementFontFamilyId {
  const normalized = normalizeAgreementFontFamily(fontId);
  try {
    const target =
      storage !== undefined
        ? storage
        : typeof localStorage !== 'undefined'
          ? localStorage
          : null;
    if (target) {
      target.setItem(AGREEMENT_FONT_FAMILY_STORAGE_KEY, normalized);
    }
  } catch {
    // Ignore storage write errors in restricted contexts
  }
  return normalized;
}

export function resetStoredAgreementFontFamily(
  storage?: Pick<Storage, 'removeItem'> | null
): AgreementFontFamilyId {
  try {
    const target =
      storage !== undefined
        ? storage
        : typeof localStorage !== 'undefined'
          ? localStorage
          : null;
    if (target) {
      target.removeItem(AGREEMENT_FONT_FAMILY_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
  return DEFAULT_AGREEMENT_FONT_FAMILY;
}

/**
 * Checks in browser whether a local system font (e.g. 'Iskoola Pota') renders
 * Sinhala glyphs distinctly from generic fallback fonts. Returns null outside DOM.
 */
export function detectLocalSinhalaSystemFont(fontName: string): boolean | null {
  if (typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const sample = 'පොරොන්දු පත්‍රය කොන්ත්‍රාත්කාරයා 123';
    ctx.font = '16px monospace';
    const baseMono = ctx.measureText(sample).width;
    ctx.font = `16px "${fontName}", monospace`;
    const withMono = ctx.measureText(sample).width;
    ctx.font = '16px serif';
    const baseSerif = ctx.measureText(sample).width;
    ctx.font = `16px "${fontName}", serif`;
    const withSerif = ctx.measureText(sample).width;
    return withMono !== baseMono || withSerif !== baseSerif;
  } catch {
    return null;
  }
}
