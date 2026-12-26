/**
 * Converts an integer-cents LKR amount into standard English official currency words.
 */

const ONES = [
  'Zero',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function belowThousandToWords(n: number): string {
  if (n < 20) return ONES[n];
  if (n < 100) {
    const t = Math.floor(n / 10);
    const o = n % 10;
    return o === 0 ? TENS[t] : `${TENS[t]}-${ONES[o]}`;
  }
  const h = Math.floor(n / 100);
  const rem = n % 100;
  return rem === 0 ? `${ONES[h]} Hundred` : `${ONES[h]} Hundred ${belowThousandToWords(rem)}`;
}

export function integerToEnglishWords(num: number): string {
  const n = Math.floor(num);
  if (n === 0) return 'Zero';

  const scales = [
    { value: 1_000_000_000, name: 'Billion' },
    { value: 1_000_000, name: 'Million' },
    { value: 1_000, name: 'Thousand' },
  ];

  let rem = n;
  const parts: string[] = [];

  for (const scale of scales) {
    const count = Math.floor(rem / scale.value);
    if (count > 0) {
      parts.push(`${belowThousandToWords(count)} ${scale.name}`);
      rem = rem % scale.value;
    }
  }

  if (rem > 0) {
    parts.push(belowThousandToWords(rem));
  }

  return parts.join(' ');
}

export function centsToEnglishCurrencyWords(totalCents: number): string {
  if (!Number.isFinite(totalCents) || totalCents < 0) {
    return 'Invalid Amount';
  }
  const rounded = Math.round(totalCents);
  const rupees = Math.floor(rounded / 100);
  const cents = rounded % 100;

  if (rupees === 0 && cents === 0) {
    return 'Sri Lankan Rupees Zero Only';
  }
  if (rupees === 0 && cents > 0) {
    return `Cents ${belowThousandToWords(cents)} Only`;
  }
  const rupeeWords = integerToEnglishWords(rupees);
  if (cents === 0) {
    return `Sri Lankan Rupees ${rupeeWords} Only`;
  }
  return `Sri Lankan Rupees ${rupeeWords} and Cents ${belowThousandToWords(cents)} Only`;
}

/**
 * Returns separate English words for Rupees and Cents for official General 35 form blanks.
 */
export function centsToEnglishRupeesAndCentsParts(totalCents: number): {
  rupeesWords: string;
  centsWords: string;
  centsPadded: string;
} {
  if (!Number.isFinite(totalCents) || totalCents < 0) {
    return { rupeesWords: 'Zero', centsWords: 'Zero', centsPadded: '00' };
  }
  const rounded = Math.round(totalCents);
  const rupees = Math.floor(rounded / 100);
  const cents = rounded % 100;
  return {
    rupeesWords: integerToEnglishWords(rupees),
    centsWords: cents === 0 ? 'Zero' : belowThousandToWords(cents),
    centsPadded: cents.toString().padStart(2, '0'),
  };
}
