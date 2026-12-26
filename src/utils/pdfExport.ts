import { getFontEmbedCSS, toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';

export interface PdfBuildOptions {
  autoPrint?: boolean;
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Failed to read font blob'));
    reader.readAsDataURL(blob);
  });
}

async function buildLocalAgreementFontEmbedCss(): Promise<string | undefined> {
  const notoSinhalaRange = 'U+0964-0965, U+0D81-0DF4, U+1CF2, U+200C-200D, U+25CC, U+111E1-111F4';
  const notoLatinExtRange =
    'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF';
  const notoLatinRange =
    'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD';

  const entries = [
    { family: 'Abhaya Libre', weight: 400, url: '/fonts/abhaya-libre-400-sinhala.woff2', format: 'woff2', range: notoSinhalaRange },
    { family: 'Abhaya Libre', weight: 400, url: '/fonts/abhaya-libre-400-latin.woff2', format: 'woff2', range: notoLatinRange },
    { family: 'Abhaya Libre', weight: 500, url: '/fonts/abhaya-libre-500-sinhala.woff2', format: 'woff2', range: notoSinhalaRange },
    { family: 'Abhaya Libre', weight: 500, url: '/fonts/abhaya-libre-500-latin.woff2', format: 'woff2', range: notoLatinRange },
    { family: 'Abhaya Libre', weight: 600, url: '/fonts/abhaya-libre-600-sinhala.woff2', format: 'woff2', range: notoSinhalaRange },
    { family: 'Abhaya Libre', weight: 600, url: '/fonts/abhaya-libre-600-latin.woff2', format: 'woff2', range: notoLatinRange },
    { family: 'Abhaya Libre', weight: 700, url: '/fonts/abhaya-libre-700-sinhala.woff2', format: 'woff2', range: notoSinhalaRange },
    { family: 'Abhaya Libre', weight: 700, url: '/fonts/abhaya-libre-700-latin.woff2', format: 'woff2', range: notoLatinRange },
    { family: 'Noto Sans Sinhala', weight: '400 700', url: '/fonts/noto-sans-sinhala-sinhala.woff2', format: 'woff2', range: notoSinhalaRange },
    { family: 'Noto Sans Sinhala', weight: '400 700', url: '/fonts/noto-sans-sinhala-latin-ext.woff2', format: 'woff2', range: notoLatinExtRange },
    { family: 'Noto Sans Sinhala', weight: '400 700', url: '/fonts/noto-sans-sinhala-latin.woff2', format: 'woff2', range: notoLatinRange },
    { family: 'AMALEE', weight: 400, url: '/fonts/AMALEE.TTF', format: 'truetype' },
    { family: 'AM_Amalee', weight: 400, url: '/fonts/am_amaleethin.ttf', format: 'truetype' },
    { family: 'AM_Amalee Thin', weight: 400, url: '/fonts/am_amaleethin.ttf', format: 'truetype' },
  ];

  const dataUrlPromises = new Map<string, Promise<string>>();
  const loadDataUrl = (url: string): Promise<string> => {
    const existing = dataUrlPromises.get(url);
    if (existing) return existing;
    const promise = (async () => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await blobToDataUrl(await res.blob());
    })();
    dataUrlPromises.set(url, promise);
    return promise;
  };

  try {
    const rules = await Promise.all(
      entries.map(async (entry) => {
        const dataUrl = await loadDataUrl(entry.url);
        const rangePart = entry.range ? ` unicode-range: ${entry.range};` : '';
        return `@font-face { font-family: '${entry.family}'; font-style: normal; font-weight: ${entry.weight}; src: url('${dataUrl}') format('${entry.format}');${rangePart} }`;
      })
    );
    return rules.join('\n');
  } catch {
    return undefined;
  }
}

async function waitForFontsWithTimeout(timeoutMs = 3500): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) {
    return;
  }
  const loadCalls = [
    ...[400, 500, 600, 700].flatMap((w) => [
      document.fonts.load(`${w} 13.2px "Abhaya Libre"`, 'පොරොන්දු'),
      document.fonts.load(`${w} 13.2px "Abhaya Libre"`, 'AMC/01'),
      document.fonts.load(`${w} 13.2px "Noto Sans Sinhala"`, 'පොරොන්දු'),
      document.fonts.load(`${w} 13.2px "Noto Sans Sinhala"`, 'AMC/01'),
    ]),
    document.fonts.load('400 13.2px "AMALEE"', 'fmdfrdkaÿ'),
    document.fonts.load('400 13.2px "AM_Amalee"', 'fmdfrdkaÿ'),
    document.fonts.load('400 13.2px "AM_Amalee Thin"', 'fmdfrdkaÿ'),
  ];
  await Promise.race([
    Promise.allSettled(loadCalls).then(() => document.fonts.ready).catch(() => undefined),
    new Promise<void>((resolve) => {
      window.setTimeout(resolve, timeoutMs);
    }),
  ]);
}

async function resolveFontEmbedCssOnce(sampleElement: HTMLElement, timeoutMs = 4000): Promise<string | undefined> {
  const localCssPromise = buildLocalAgreementFontEmbedCss();
  try {
    const css = await Promise.race([
      getFontEmbedCSS(sampleElement),
      new Promise<undefined>((resolve) => {
        window.setTimeout(() => resolve(undefined), timeoutMs);
      }),
    ]);
    if (
      css &&
      css.includes('Abhaya Libre') &&
      css.includes('Noto Sans Sinhala') &&
      css.includes('AMALEE') &&
      css.includes('AM_Amalee')
    ) {
      return css;
    }
    const localCss = await localCssPromise;
    return [css, localCss].filter(Boolean).join('\n') || undefined;
  } catch {
    return await localCssPromise;
  }
}

/**
 * Renders an array of A4 DOM elements into a portrait A4 PDF Blob.
 * Uses html-to-image (SVG foreignObject rendering) so complex Sinhala Unicode ligatures
 * and embedded self-hosted fonts render identically to the browser preview.
 */
export async function buildPagesPdfBlob(
  elements: HTMLElement[],
  options: PdfBuildOptions = {}
): Promise<Blob> {
  if (elements.length === 0) {
    throw new Error('No printable pages found.');
  }

  // Ensure all local & web Sinhala fonts are ready before capture (with safety timeout)
  await waitForFontsWithTimeout();

  // Compute font embed CSS once across all pages to avoid redundant network fetches per page
  const fontEmbedCSS = await resolveFontEmbedCssOnce(elements[0]);

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  if (options.autoPrint) {
    pdf.autoPrint();
  }

  const primaryPixelRatio = 3;
  const exportTextStyle = {
    fontSynthesis: 'none',
    WebkitFontSmoothing: 'antialiased',
  } as Partial<CSSStyleDeclaration>;

  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (i > 0) {
      pdf.addPage('a4', 'portrait');
    }

    let dataUrl: string;
    try {
      dataUrl = await toPng(el, {
        quality: 1.0,
        pixelRatio: primaryPixelRatio,
        backgroundColor: '#ffffff',
        style: exportTextStyle,
        ...(fontEmbedCSS ? { fontEmbedCSS } : { skipFonts: true }),
      });
    } catch {
      dataUrl = await toPng(el, {
        quality: 1.0,
        pixelRatio: 2,
        backgroundColor: '#ffffff',
        style: exportTextStyle,
        skipFonts: true,
      });
    }

    pdf.addImage(dataUrl, 'PNG', 0, 0, 210, 297, undefined, 'FAST');
  }

  return pdf.output('blob');
}

/**
 * Exports A4 DOM elements into a downloaded multi-page A4 PDF file.
 */
export async function exportVoucherPagesToPdf(
  elements: HTMLElement[],
  filename: string
): Promise<void> {
  const blob = await buildPagesPdfBlob(elements);
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}

/**
 * Exports a single wide report DOM container into a landscape A4 PDF with crisp Sinhala font rendering.
 * Automatically splits tall reports across multiple landscape pages.
 */
export async function exportReportElementToPdf(
  element: HTMLElement,
  filename: string
): Promise<void> {
  await waitForFontsWithTimeout();
  const fontEmbedCSS = await resolveFontEmbedCssOnce(element);
  let dataUrl: string;
  try {
    dataUrl = await toPng(element, {
      quality: 1.0,
      pixelRatio: 2,
      backgroundColor: '#ffffff',
      style: {
        fontSynthesis: 'none',
        WebkitFontSmoothing: 'antialiased',
      } as Partial<CSSStyleDeclaration>,
      ...(fontEmbedCSS ? { fontEmbedCSS } : { skipFonts: true }),
    });
  } catch {
    dataUrl = await toPng(element, {
      quality: 1.0,
      pixelRatio: 1.5,
      backgroundColor: '#ffffff',
      skipFonts: true,
    });
  }

  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Failed to load rendered report image'));
    img.src = dataUrl;
  });

  const pdf = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidthMm = 297;
  const pageHeightMm = 210;
  const marginMm = 8;
  const usableWidthMm = pageWidthMm - marginMm * 2;
  const usableHeightMm = pageHeightMm - marginMm * 2;

  const imgHeightMm = (img.height * usableWidthMm) / Math.max(1, img.width);
  let heightLeftMm = imgHeightMm;
  let offsetY = marginMm;

  pdf.addImage(dataUrl, 'PNG', marginMm, offsetY, usableWidthMm, imgHeightMm, undefined, 'FAST');
  heightLeftMm -= usableHeightMm;

  while (heightLeftMm > 1) {
    pdf.addPage('a4', 'landscape');
    offsetY = marginMm - (imgHeightMm - heightLeftMm);
    pdf.addImage(dataUrl, 'PNG', marginMm, offsetY, usableWidthMm, imgHeightMm, undefined, 'FAST');
    heightLeftMm -= usableHeightMm;
  }

  pdf.save(filename);
}

