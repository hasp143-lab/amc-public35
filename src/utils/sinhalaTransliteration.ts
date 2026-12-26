/**
 * Robust Real-Time Sinhala Phonetic Transliteration (Singlish to Sinhala) engine
 * supporting space-triggered word conversion and full phonetic syllabic rules.
 */

const WORD_DICTIONARY: Record<string, string> = {
  'kaanuwa': 'කාණුව',
  'kanuwa': 'කාණුව',
  'idikirima': 'ඉදිකිරීම',
  'awasan': 'අවසන්',
  'billpatha': 'බිල්පත',
  'bill': 'බිල්',
  'patha': 'පත',
  'thathwapalana': 'තත්වපාලන',
  'gasthu': 'ගාස්තු',
  'adala': 'අදාළ',
  'ayathanaye': 'ආයතනයේ',
  'nama': 'නම',
  'vouchers': 'වවුචර්',
  'voucher': 'වවුචර්',
  'karyalayaya': 'කාර්යාලය',
  'kolpata': 'කොන්ත්‍රාත්',
  'gema': 'ගමේ',
  'gamana': 'ගමන',
};

const STANDALONE_VOWELS: Record<string, string> = {
  'aa': 'ආ',
  'a': 'අ',
  'ii': 'ඊ',
  'i': 'ඉ',
  'uu': 'ඌ',
  'u': 'උ',
  'e': 'එ',
  'ee': 'ඒ',
  'oo': 'ඕ',
  'o': 'ඔ',
  'ai': 'ඓ',
  'au': 'ඖ',
  'ae': 'ඇ',
  'aae': 'ඈ',
};

const CONSONANTS: Record<string, string> = {
  'kh': 'ඛ',
  'gh': 'ඝ',
  'ng': 'ඞ',
  'ch': 'ච',
  'jh': 'ජ',
  'ny': 'ඤ',
  'ṭh': 'ඨ',
  'ḍh': 'ඪ',
  'th': 'ත',
  'dh': 'ද',
  'ph': 'ඵ',
  'bh': 'භ',
  'sh': 'ෂ',
  'k': 'ක',
  'g': 'ග',
  'c': 'ච',
  'j': 'ජ',
  't': 'ට',
  'd': 'ඩ',
  'ḍ': 'ඩ',
  'ṇ': 'ණ',
  'nn': 'ණ',
  'n': 'න',
  'p': 'ප',
  'f': 'ෆ',
  'b': 'බ',
  'm': 'ම',
  'y': 'ය',
  'r': 'ර',
  'l': 'ල',
  'll': 'ළ',
  'ḷ': 'ළ',
  'v': 'ව',
  'w': 'ව',
  's': 'ස',
  'h': 'හ',
};

const MEDIAL_VOWELS: Record<string, string> = {
  'aa': 'ා',
  'a': '', // inherent vowel
  'ae': 'ැ',
  'aae': 'ෑ',
  'i': 'ි',
  'ii': 'ී',
  'ee': 'ේ',
  'u': 'ු',
  'uu': 'ූ',
  'e': 'ෙ',
  'ai': 'ෛ',
  'o': 'ො',
  'oo': 'ෝ',
  'au': 'ෞ',
};

export function transliterateSinglishToSinhala(text: string): string {
  if (!text) return '';

  const parts = text.split(/([ \t\n.,\/#!$%\^&\*;:{}=\-_`~()?]+)/);

  return parts.map((part) => {
    if (!part || /^[ \t\n.,\/#!$%\^&\*;:{}=\-_`~()?]+$/.test(part)) {
      return part;
    }

    const lowerPart = part.toLowerCase();
    if (WORD_DICTIONARY[lowerPart]) {
      return WORD_DICTIONARY[lowerPart];
    }

    let result = '';
    let i = 0;
    const len = part.length;

    while (i < len) {
      let matched = false;

      for (const vLen of [3, 2, 1]) {
        if (i + vLen <= len) {
          const sub = part.slice(i, i + vLen).toLowerCase();
          if (STANDALONE_VOWELS[sub] !== undefined) {
            result += STANDALONE_VOWELS[sub];
            i += vLen;
            matched = true;
            break;
          }
        }
      }

      if (matched) continue;

      for (const cLen of [2, 1]) {
        if (i + cLen <= len) {
          const cSub = part.slice(i, i + cLen).toLowerCase();
          if (CONSONANTS[cSub] !== undefined) {
            const cons = CONSONANTS[cSub];
            i += cLen;
            matched = true;

            let vowelMatched = false;
            for (const vLen of [3, 2, 1]) {
              if (i + vLen <= len) {
                const vSub = part.slice(i, i + vLen).toLowerCase();
                if (MEDIAL_VOWELS[vSub] !== undefined) {
                  const modifier = MEDIAL_VOWELS[vSub];
                  result += cons + modifier;
                  i += vLen;
                  vowelMatched = true;
                  break;
                }
              }
            }

            if (!vowelMatched) {
              if (i >= len) {
                result += cons + '්';
              } else {
                const nextChar = part[i].toLowerCase();
                let isNextConsonant = false;
                for (const ck of Object.keys(CONSONANTS)) {
                  if (nextChar === ck[0]) {
                    isNextConsonant = true;
                    break;
                  }
                }
                if (isNextConsonant) {
                  result += cons + '්';
                } else {
                  result += cons;
                }
              }
            }
            break;
          }
        }
      }

      if (!matched) {
        result += part[i];
        i++;
      }
    }

    return result;
  }).join('');
}

export function transliterateLastWord(text: string): string {
  if (!text) return '';
  if (text.endsWith(' ')) return text;

  const lastSpaceIdx = text.lastIndexOf(' ');
  if (lastSpaceIdx === -1) {
    return transliterateSinglishToSinhala(text);
  } else {
    const prefix = text.slice(0, lastSpaceIdx + 1);
    const lastWord = text.slice(lastSpaceIdx + 1);
    return prefix + transliterateSinglishToSinhala(lastWord);
  }
}

/**
 * Transliterates only the word immediately preceding the caret when it contains
 * ASCII Latin letters, preserving the cursor position and text after the caret.
 * Returns null if the token before the caret has no Latin letters so the browser
 * handles Space/Enter natively at the cursor.
 */
export function transliterateWordBeforeCursor(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  separator: ' ' | '\n' | ''
): { nextValue: string; nextCursor: number } | null {
  const safeStart = Math.max(0, Math.min(selectionStart, value.length));
  const safeEnd = Math.max(safeStart, Math.min(selectionEnd, value.length));
  const before = value.slice(0, safeStart);
  const after = value.slice(safeEnd);

  const match = /^([\s\S]*[\s])?([^\s]+)$/.exec(before);
  if (!match || !/[A-Za-z]/.test(match[2])) {
    return null;
  }

  const convertedWord = transliterateSinglishToSinhala(match[2]);
  const nextBefore = (match[1] ?? '') + convertedWord + separator;
  return {
    nextValue: nextBefore + after,
    nextCursor: nextBefore.length,
  };
}
