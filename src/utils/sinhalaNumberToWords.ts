/**
 * Accurate Sinhala Number-to-Words Converter for Sri Lankan Currency (LKR).
 * Uses Sri Lankan standard official grouping: දහස (1,000), ලක්ෂ (100,000), කෝටි (10,000,000).
 */

const UNITS_STANDALONE = [
  'බිංදුව',
  'එක',
  'දෙක',
  'තුන',
  'හතර',
  'පහ',
  'හය',
  'හත',
  'අට',
  'නවය',
];

const TEENS_STANDALONE = [
  'දහය',
  'එකොළහ',
  'දොළහ',
  'දහතුන',
  'දහහතර',
  'පහළොව',
  'දහසය',
  'දහහත',
  'දහඅට',
  'දහනවය',
];

const TENS_EXACT = [
  '',
  'දහය',
  'විස්ස',
  'තිහ',
  'හතළිහ',
  'පනහ',
  'හැට',
  'හැත්තෑව',
  'අසූව',
  'අනූව',
];

const TENS_STEM = [
  '',
  '',
  'විසි',
  'තිස්',
  'හතළිස්',
  'පනස්',
  'හැට',
  'හැත්තෑ',
  'අසූ',
  'අනූ',
];

const HUNDREDS_EXACT = [
  '',
  'සියය',
  'දෙසියය',
  'තුන්සියය',
  'හාරසියය',
  'පන්සියය',
  'හයසියය',
  'හත්සියය',
  'අටසියය',
  'නවසියය',
];

const HUNDREDS_PREFIX = [
  '',
  'එකසිය',
  'දෙසිය',
  'තුන්සිය',
  'හාරසිය',
  'පන්සිය',
  'හයසිය',
  'හත්සිය',
  'අටසිය',
  'නවසිය',
];

// Prefixes used directly before දහස් / ලක්ෂ / කෝටි for digits 1..9
const UNIT_COMPOUND_PREFIX = [
  '',
  'එක්',
  'දෙ',
  'තුන්',
  'හාර',
  'පන්',
  'හය',
  'හත්',
  'අට',
  'නව',
];

// Compound prefixes for 10..19 before දහස් / ලක්ෂ / කෝටි
const TEENS_COMPOUND_PREFIX = [
  'දස',
  'එකොළොස්',
  'දොළොස්',
  'දහතුන්',
  'දහහතර',
  'පහළොස්',
  'දහසය',
  'දහහත්',
  'දහඅට',
  'දහනව',
];

function convertBelow100(n: number): string {
  if (n < 10) return UNITS_STANDALONE[n];
  if (n < 20) return TEENS_STANDALONE[n - 10];
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  if (ones === 0) return TENS_EXACT[tens];
  return `${TENS_STEM[tens]} ${UNITS_STANDALONE[ones]}`;
}

function convertBelow1000(n: number): string {
  if (n < 100) return convertBelow100(n);
  const hundreds = Math.floor(n / 100);
  const rem = n % 100;
  if (rem === 0) return HUNDREDS_EXACT[hundreds];
  return `${HUNDREDS_PREFIX[hundreds]} ${convertBelow100(rem)}`;
}

/**
 * Formats a multiplier (1..99) attached to a major Sinhala scale unit
 * (e.g., දහස්/දහස, ලක්ෂ/ලක්ෂය, කෝටි/කෝටිය).
 */
function formatScaleGroup(
  multiplier: number,
  unitConnecting: string,
  unitFinal: string,
  hasRemainder: boolean,
  spaceBetweenSingleDigitAndUnit = false
): string {
  const unit = hasRemainder ? unitConnecting : unitFinal;

  if (multiplier >= 1 && multiplier <= 9) {
    const prefix = UNIT_COMPOUND_PREFIX[multiplier];
    return spaceBetweenSingleDigitAndUnit ? `${prefix} ${unit}` : `${prefix}${unit}`;
  }

  if (multiplier === 10) {
    return `${TEENS_COMPOUND_PREFIX[0]}${unit}`;
  }

  if (multiplier >= 11 && multiplier <= 19) {
    return `${TEENS_COMPOUND_PREFIX[multiplier - 10]} ${unit}`;
  }

  const tens = Math.floor(multiplier / 10);
  const ones = multiplier % 10;
  if (ones === 0) {
    return `${TENS_STEM[tens]} ${unit}`;
  }
  return `${TENS_STEM[tens]} ${UNIT_COMPOUND_PREFIX[ones]}${unit}`;
}

/**
 * Converts a non-negative integer into Sinhala words.
 */
export function integerToSinhalaWords(num: number): string {
  if (!Number.isFinite(num) || num < 0) {
    throw new Error('Number must be a non-negative finite number');
  }
  const n = Math.floor(num);
  if (n === 0) return UNITS_STANDALONE[0];

  const parts: string[] = [];

  // Crores (10,000,000+)
  const crores = Math.floor(n / 10_000_000);
  let remainder = n % 10_000_000;

  if (crores > 0) {
    if (crores < 100) {
      parts.push(formatScaleGroup(crores, 'කෝටි', 'කෝටිය', remainder > 0));
    } else {
      // Handle 100+ crores recursively
      const croreWords = integerToSinhalaWords(crores);
      parts.push(`${croreWords} ${remainder > 0 ? 'කෝටි' : 'කෝටිය'}`);
    }
  }

  // Lakhs (100,000 .. 9,999,999)
  const lakhs = Math.floor(remainder / 100_000);
  remainder = remainder % 100_000;

  if (lakhs > 0) {
    // Special official style for exact 1 Lakh (100,000): "එක් ලක්ෂය"
    const spaceForOneExact = lakhs === 1 && remainder === 0;
    parts.push(formatScaleGroup(lakhs, 'ලක්ෂ', 'ලක්ෂය', remainder > 0, spaceForOneExact));
  }

  // Thousands (1,000 .. 99,999)
  const thousands = Math.floor(remainder / 1_000);
  remainder = remainder % 1_000;

  if (thousands > 0) {
    parts.push(formatScaleGroup(thousands, 'දහස්', 'දහස', remainder > 0));
  }

  // Below 1,000
  if (remainder > 0) {
    parts.push(convertBelow1000(remainder));
  }

  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * Converts an integer-cents LKR amount into properly spelled official Sinhala currency words.
 * Example: 12545075 cents (Rs. 125,450.75) ->
 * "රුපියල් එක්ලක්ෂ විසි පන්දහස් හාරසිය පනහ සහ ශත හැත්තෑ පහ පමණි"
 */
export function centsToSinhalaCurrencyWords(totalCents: number): string {
  if (!Number.isFinite(totalCents) || totalCents < 0) {
    return 'වලංගු නොවන මුදලකි';
  }
  const roundedCents = Math.round(totalCents);
  const rupees = Math.floor(roundedCents / 100);
  const cents = roundedCents % 100;

  if (rupees === 0 && cents === 0) {
    return 'රුපියල් බිංදුව පමණි';
  }

  if (rupees === 0 && cents > 0) {
    return `ශත ${convertBelow100(cents)} පමණි`;
  }

  const rupeeWords = integerToSinhalaWords(rupees);

  if (cents === 0) {
    return `රුපියල් ${rupeeWords} පමණි`;
  }

  const centWords = convertBelow100(cents);
  return `රුපියල් ${rupeeWords} සහ ශත ${centWords} පමණි`;
}

/**
 * Returns separate Sinhala words for Rupees and Cents so they can be placed
 * directly into the printed official General 35 "රුපියල් .... කුත් / ශත ...." blanks.
 */
export function centsToSinhalaRupeesAndCentsParts(totalCents: number): {
  rupeesWords: string;
  centsWords: string;
  centsPadded: string;
} {
  if (!Number.isFinite(totalCents) || totalCents < 0) {
    return { rupeesWords: 'බිංදුව', centsWords: 'බිංදුව', centsPadded: '00' };
  }
  const roundedCents = Math.round(totalCents);
  const rupees = Math.floor(roundedCents / 100);
  const cents = roundedCents % 100;
  return {
    rupeesWords: integerToSinhalaWords(rupees),
    centsWords: cents === 0 ? 'බිංදුව' : convertBelow100(cents),
    centsPadded: cents.toString().padStart(2, '0'),
  };
}
