/**
 * Deterministic Syllable-Cluster Converter: Sinhala Unicode -> Legacy AMALEE / AM_Amalee Encoding
 * Verified against UCSC LTRL AMALEE mapping (s_dlm-u1.xml) and the binary cmap(3,1) tables
 * of /public/fonts/AMALEE.TTF and /public/fonts/am_amaleethin.ttf.
 *
 * Non-Sinhala characters (English text, digits 0-9, punctuation, whitespace) are preserved
 * in separate segments so they render in the original Latin/Unicode font without glyph corruption.
 */

export interface AmaleeTextSegment {
  text: string;
  isAmalee: boolean;
}

const SINHALA_RUN_RE = /([\u0D80-\u0DFF\u200C\u200D]+)/g;
const SINHALA_CHAR_RE = /[\u0D80-\u0DFF]/;

const CONSONANTS = new Set<string>([
  'ක', 'ඛ', 'ග', 'ඝ', 'ඞ', 'ඟ',
  'ච', 'ඡ', 'ජ', 'ඣ', 'ඤ', 'ඥ',
  'ට', 'ඨ', 'ඩ', 'ඪ', 'ණ', 'ඬ',
  'ත', 'ථ', 'ද', 'ධ', 'න', 'ඳ',
  'ප', 'ඵ', 'බ', 'භ', 'ම', 'ඹ',
  'ය', 'ර', 'ල', 'ව', 'ශ', 'ෂ',
  'ස', 'හ', 'ළ', 'ෆ',
]);

const BASE_AMALEE_MAP: Record<string, string> = {
  'ක': 'l',
  'ඛ': 'L',
  'ග': '.',
  'ඝ': '>',
  'ඟ': 'Õ',
  'ච': 'p',
  'ඡ': 'P',
  'ජ': 'c',
  'ඣ': 'CO',
  'ඤ': '[',
  'ඥ': '{',
  'ට': 'g',
  'ඨ': 'G',
  'ඩ': 'v',
  'ඪ': 'V',
  'ණ': 'K',
  'ඬ': 'Ë',
  'ත': ';',
  'ථ': ':',
  'ද': 'o',
  'ධ': 'O',
  'න': 'k',
  'ඳ': '|',
  'ප': 'm',
  'ඵ': 'M',
  'බ': 'n',
  'භ': 'N',
  'ම': 'u',
  'ඹ': 'U',
  'ය': 'h',
  'ර': 'r',
  'ල': ',',
  'ව': 'j',
  'ශ': 'Y',
  'ෂ': 'I',
  'ස': 'i',
  'හ': 'y',
  'ළ': '<',
  'ෆ': '*',
  'ක්\u200dෂ': 'Ì',
};

const INDEP_VOWEL_AMALEE_MAP: Record<string, string> = {
  'අ': 'w',
  'ආ': 'wd',
  'ඇ': 'we',
  'ඈ': 'wE',
  'ඉ': 'b',
  'ඊ': 'B',
  'උ': 'W',
  'ඌ': 'W!',
  'ඍ': 'R',
  'එ': 't',
  'ඒ': 'ta',
  'ඓ': 'ft',
  'ඔ': 'T',
  'ඕ': '´',
  'ඖ': 'T!',
};

const VOWEL_SIGN_SUFFIX: Record<string, string> = {
  '': '',
  'ා': 'd',
  'ැ': 'e',
  'ෑ': 'E',
  'ි': 's',
  'ී': 'S',
  'ු': 'q',
  'ූ': 'Q',
  'ෘ': 'D',
  'ෲ': 'DD',
  'ෟ': '!',
  '්': 'a',
};

const SPLIT_VOWEL_SIGNS = new Set<string>(['ෙ', 'ේ', 'ෛ', 'ො', 'ෝ', 'ෞ']);
const ALL_VOWEL_SIGNS = new Set<string>([
  'ා', 'ැ', 'ෑ', 'ි', 'ී', 'ු', 'ූ', 'ෘ', 'ෲ', 'ෟ', '්',
  'ෙ', 'ේ', 'ෛ', 'ො', 'ෝ', 'ෞ',
]);

/**
 * Exact precomposed / ligature glyph mappings verified in AMALEE.TTF & am_amaleethin.ttf cmap(3,1).
 * Includes fixes for UCSC s_dlm-u1.xml omissions/ambiguities (e.g. දූ -> ¥, ඳි -> ¢, ඳී -> £, ථි -> :s, ඪි -> Vs).
 */
const PRECOMPOSED_SYLLABLE_MAP: Record<string, string> = {
  // ක / ක්‍ෂ
  'කු': 'l=',
  'කූ': 'l+',
  'ක්\u200dෂ': 'Ì',
  'ක්\u200dෂෙ': 'fÌ',
  'ක්\u200dෂේ': 'fÌa',
  'ක්\u200dෂො': 'fÌd',
  'ක්\u200dෂෝ': 'fÌda',
  'ක්\u200dෂ්\u200dය': 'fÌH',
  'ක්\u200dෂ්\u200dයෙ': 'fÌH',
  'ක්\u200dෂ්\u200dයො': 'fÌHd',
  'ක්\u200dෂ්\u200dයෝ': 'fÌHda',
  'ක්\u200dෂ්\u200dරො': 'fÌ%d',
  'ක්\u200dෂ්\u200dරෝ': 'fÌ%da',

  // ඛ
  'ඛ්': 'Ä',
  'ඛි': 'Å',
  'ඛී': 'Ç',
  'ඛේ': 'fÄ',

  // ග / ඟ
  'ගු': '.=',
  'ගූ': '.+',
  'ඟෙ': 'fÕ',
  'ඟේ': 'fÕa',
  'ඟො': 'fÕd',
  'ඟෝ': 'fÕda',

  // ඞ
  'ඞ්': 'û',
  'ඞී': 'ü',

  // ච / ඡ / ජ / ඤ
  'ච්': 'É',
  'චි': 'Ñ',
  'චී': 'Ö',
  'චේ': 'fÉ',
  'ඡ්': 'þ',
  'ඡි': 'ý',
  'ඡී': 'PS',
  'ඡේ': 'fPa',
  'ජ්': 'ca',
  'ජි': 'cs',
  'ජී': 'cS',
  'ජේ': 'fca',
  'ඤු': '[Œ',

  // ට / ඨ / ඩ / ඪ / ඬ
  'ට්': 'Ü',
  'ටි': 'á',
  'ටී': 'à',
  'ටේ': 'fÜ',
  'ඨි': 'Gs',
  'ඨී': 'GS',
  'ඩ්': 'â',
  'ඩි': 'ä',
  'ඩී': 'ã',
  'ඩේ': 'fâ',
  'ඩ්\u200dරේ': 'fâ%',
  'ඪි': 'Vs',
  'ඪී': 'VS',
  'ඪේ': 'fVa',
  'ඬ්': 'å',
  'ඬි': 'ç',
  'ඬී': 'é',
  'ඬේ': 'få',

  // ත / ථ / ද / ධ / ඳ
  'තු': ';=',
  'තූ': ';+',
  'ථි': ':s',
  'ථී': ':S',
  'දි': 'os',
  'දී': 'oS',
  'දු': 'ÿ',
  'දූ': '¥',
  'දැ': '±',
  'ද්\u200dය': 'oH',
  'ද්\u200dර': 'ø',
  'ද්\u200dරෙ': 'fø',
  'ද්\u200dරේ': 'føa',
  'ද්\u200dරො': 'fød',
  'ද්\u200dරෝ': 'føda',
  'ධ්': 'è',
  'ධි': 'ê',
  'ධී': 'ë',
  'ධේ': 'fè',
  'ධ්\u200dරේ': 'fè%',
  'ඳි': '¢',
  'ඳී': '£',
  'ඳු': '|=',
  'ඳූ': '÷',

  // ඵ / බ / ම / ඹ / ව
  'ඵි': 'Ú',
  'ඵී': 'Ý',
  'බ්': 'í',
  'බි': 'ì',
  'බී': 'î',
  'බේ': 'fí',
  'බ්\u200dරේ': 'fí%',
  'ම්': 'ï',
  'මි': 'ñ',
  'මී': 'ó',
  'මේ': 'fï',
  'ඹ්': 'ò',
  'ඹි': 'ô',
  'ඹී': 'ö',
  'ඹේ': 'fò',
  'ව්': 'õ',
  'වි': 'ú',
  'වී': 'ù',
  'වේ': 'fõ',

  // ර / ල / ළ
  'ර්': '¾',
  'රි': 'ß',
  'රී': 'Í',
  'රු': 're',
  'රූ': 'rE',
  'රැ': '/',
  'රෑ': '?',
  'රේ': 'f¾',
  'ලු': 'Æ',
  'ලූ': '¨',
  'ළු': 'ˆ',

  // ශ
  'ශ්\u200dරේ': 'fY%a',
};

const REPAYA_SPECIAL_MAP: Record<string, string> = {
  'ණ': '“',
  'ය': 'h_',
};

/**
 * Converts a pure Sinhala Unicode run into legacy AMALEE character sequence.
 */
export function convertSinhalaUnicodeToAmalee(input: string): string {
  if (!input) return '';

  const out: string[] = [];
  let i = 0;
  const n = input.length;

  while (i < n) {
    const ch = input[i];

    // Independent Sinhala vowels
    if (ch in INDEP_VOWEL_AMALEE_MAP) {
      out.push(INDEP_VOWEL_AMALEE_MAP[ch]);
      i += 1;
      continue;
    }

    // Anusvara (ං) and Visarga (ඃ)
    if (ch === 'ං') {
      out.push('x');
      i += 1;
      continue;
    }
    if (ch === 'ඃ') {
      out.push('#');
      i += 1;
      continue;
    }

    // Consonant syllable cluster
    if (CONSONANTS.has(ch)) {
      let hasRepaya = false;
      let consonant = ch;

      // Detect Repaya prefix: ර + ් + ZWJ + <next_consonant>
      if (
        consonant === 'ර' &&
        i + 3 < n &&
        input[i + 1] === '\u0DCA' &&
        input[i + 2] === '\u200D' &&
        CONSONANTS.has(input[i + 3])
      ) {
        hasRepaya = true;
        i += 3;
        consonant = input[i];
      }

      let base = consonant;
      let j = i + 1;
      let hasRakaransaya = false;
      let hasYansaya = false;

      // Detect medial conjuncts with ZWJ: ක්‍ෂ (ksha), ්‍ර (rakaransaya), ්‍ය (yansaya)
      if (j + 2 < n && input[j] === '\u0DCA' && input[j + 1] === '\u200D') {
        const medial = input[j + 2];
        if (base === 'ක' && medial === 'ෂ') {
          base = 'ක්\u200dෂ';
          j += 3;
          // Check optional rakaransaya/yansaya after ක්‍ෂ
          if (j + 2 < n && input[j] === '\u0DCA' && input[j + 1] === '\u200D') {
            if (input[j + 2] === 'ර') {
              hasRakaransaya = true;
              j += 3;
            } else if (input[j + 2] === 'ය') {
              hasYansaya = true;
              j += 3;
            }
          }
        } else if (medial === 'ර') {
          hasRakaransaya = true;
          j += 3;
        } else if (medial === 'ය') {
          hasYansaya = true;
          j += 3;
        }
      }

      // Optional trailing vowel sign or hal-kirima (්)
      let vowelSign = '';
      if (j < n && ALL_VOWEL_SIGNS.has(input[j])) {
        vowelSign = input[j];
        j += 1;
      }

      const logicalSyllable =
        base +
        (hasRakaransaya ? '\u0DCA\u200Dර' : '') +
        (hasYansaya ? '\u0DCA\u200Dය' : '') +
        vowelSign;

      let amaleeGlyph = '';

      if (hasRepaya && !hasRakaransaya && !hasYansaya && vowelSign === '' && base in REPAYA_SPECIAL_MAP) {
        amaleeGlyph = REPAYA_SPECIAL_MAP[base];
      } else if (logicalSyllable in PRECOMPOSED_SYLLABLE_MAP) {
        amaleeGlyph = PRECOMPOSED_SYLLABLE_MAP[logicalSyllable];
      } else if (base in BASE_AMALEE_MAP) {
        const baseCode = BASE_AMALEE_MAP[base];
        const medialCode = hasRakaransaya ? '%' : hasYansaya ? 'H' : '';

        if (vowelSign === '') {
          amaleeGlyph = baseCode + medialCode;
        } else if (!SPLIT_VOWEL_SIGNS.has(vowelSign)) {
          amaleeGlyph = baseCode + medialCode + (VOWEL_SIGN_SUFFIX[vowelSign] ?? '');
        } else {
          // Split vowel signs place kombuva ('f' or 'ff') BEFORE the base + medial cluster
          if (vowelSign === 'ෙ') {
            amaleeGlyph = `f${baseCode}${medialCode}`;
          } else if (vowelSign === 'ෛ') {
            amaleeGlyph = `ff${baseCode}${medialCode}`;
          } else if (vowelSign === 'ො') {
            amaleeGlyph = `f${baseCode}${medialCode}d`;
          } else if (vowelSign === 'ෝ') {
            amaleeGlyph = `f${baseCode}${medialCode}da`;
          } else if (vowelSign === 'ෞ') {
            amaleeGlyph = `f${baseCode}${medialCode}!`;
          } else if (vowelSign === 'ේ') {
            const halForm = !medialCode ? PRECOMPOSED_SYLLABLE_MAP[`${base}්`] : undefined;
            if (halForm) {
              amaleeGlyph = `f${halForm}`;
            } else if (medialCode === '%' && `${base}්` in PRECOMPOSED_SYLLABLE_MAP) {
              amaleeGlyph = `f${PRECOMPOSED_SYLLABLE_MAP[`${base}්`]}%`;
            } else {
              amaleeGlyph = `f${baseCode}${medialCode}a`;
            }
          }
        }
      } else {
        // Fallback for rare Sinhala codepoints not mapped in AMALEE (keep uncorrupted)
        amaleeGlyph = logicalSyllable;
      }

      // Attach general Repaya mark if not handled by a special Repaya ligature
      if (
        hasRepaya &&
        !( !hasRakaransaya && !hasYansaya && vowelSign === '' && base in REPAYA_SPECIAL_MAP )
      ) {
        amaleeGlyph += '_';
      }

      out.push(amaleeGlyph);
      i = j;
      continue;
    }

    // Strip orphan ZWJ/ZWNJ inside Sinhala runs, preserve any other character as-is
    if (ch !== '\u200D' && ch !== '\u200C') {
      out.push(ch);
    }
    i += 1;
  }

  return out.join('');
}

export function containsSinhalaChars(text: string): boolean {
  return SINHALA_CHAR_RE.test(text);
}

/**
 * Splits mixed Unicode text into Sinhala runs (converted to AMALEE encoding) and
 * non-Sinhala runs (English, digits 0-9, punctuation, whitespace kept untouched).
 */
export function segmentAndConvertUnicodeToAmalee(text: string): AmaleeTextSegment[] {
  if (!text) return [];
  const parts = text.split(SINHALA_RUN_RE);
  const segments: AmaleeTextSegment[] = [];

  for (const part of parts) {
    if (!part) continue;
    if (SINHALA_CHAR_RE.test(part)) {
      const converted = convertSinhalaUnicodeToAmalee(part);
      if (converted) {
        segments.push({ text: converted, isAmalee: true });
      }
    } else {
      const cleaned = part.replace(/[\u200C\u200D]/g, '');
      if (cleaned) {
        segments.push({ text: cleaned, isAmalee: false });
      }
    }
  }

  return segments;
}

export function convertUnicodeToAmalee(text: string): string {
  return segmentAndConvertUnicodeToAmalee(text)
    .map((seg) => seg.text)
    .join('');
}
