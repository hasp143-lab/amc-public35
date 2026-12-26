import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  Printer,
  RotateCcw,
  Save,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { ChangeEvent, Children, cloneElement, isValidElement, ReactNode, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_COMMISSIONER_NAME,
  DEFAULT_COMMISSIONER_POSITION,
} from '../../services/firestoreAgreementRepository';
import { AgreementRecord } from '../../types/agreement';
import { Language } from '../../types/voucher';
import {
  calculateAgreementDelayChargeCents,
  calculateAgreementSecurityDepositCents,
  formatSinhalaAmountWordsForAgreement,
  formatSinhalaDuration,
  formatSinhalaDurationStem,
  parseAgreementSigningDateParts,
} from '../../utils/agreementCalculations';
import {
  AGREEMENT_FONT_OPTIONS,
  AgreementFontFamilyId,
  DEFAULT_AGREEMENT_FONT_FAMILY,
  detectLocalSinhalaSystemFont,
  formatAgreementFontFamilyLabel,
  getAgreementFontFamilyClassName,
  isDefaultAgreementFontFamily,
  isLegacyAmaleeFontFamily,
  normalizeAgreementFontFamily,
  readStoredAgreementFontFamily,
  resetStoredAgreementFontFamily,
  saveStoredAgreementFontFamily,
} from '../../utils/agreementFontFamily';
import {
  AGREEMENT_FONT_SIZE_MAX,
  AGREEMENT_FONT_SIZE_MIN,
  AGREEMENT_FONT_SIZE_STEP,
  DEFAULT_AGREEMENT_FONT_SIZE_PX,
  formatAgreementFontSizePx,
  getAgreementFontSizeClassName,
  normalizeAgreementFontSizePx,
} from '../../utils/agreementFontSize';
import {
  AGREEMENT_MARGIN_BOTTOM_MAX_MM,
  AGREEMENT_MARGIN_BOTTOM_MIN_MM,
  AGREEMENT_MARGIN_SIDE_MAX_MM,
  AGREEMENT_MARGIN_SIDE_MIN_MM,
  AGREEMENT_MARGIN_STEP_MM,
  AGREEMENT_MARGIN_TOP_MAX_MM,
  AGREEMENT_MARGIN_TOP_MIN_MM,
  AgreementLayoutSettings,
  AgreementMarginsMm,
  areAgreementLayoutSettingsEqual,
  DEFAULT_AGREEMENT_LAYOUT_SETTINGS,
  DEFAULT_AGREEMENT_MARGINS_MM,
  formatMarginMm,
  getAgreementMarginClassNames,
  isDefaultAgreementLayoutSettings,
  normalizeMarginMm,
  readStoredAgreementLayoutSettings,
  resetStoredAgreementLayoutSettings,
  saveStoredAgreementLayoutSettings,
} from '../../utils/agreementLayoutSettings';
import { formatCents } from '../../utils/currency';
import { buildPagesPdfBlob, exportVoucherPagesToPdf } from '../../utils/pdfExport';
import { containsSinhalaChars, segmentAndConvertUnicodeToAmalee } from '../../utils/unicodeToAmalee';

interface AgreementSixPageDocumentProps {
  agreement: AgreementRecord;
  lang: Language;
  isAdmin?: boolean;
  onClose: () => void;
}

interface PageLayoutAudit {
  totalPages: number;
  clippedPages: number[];
  footerOverlapPages: number[];
  bottomMarginOverflowPages: number[];
}

function applyAmaleeEncodingToReactNode(node: ReactNode): ReactNode {
  if (typeof node === 'string') {
    if (!containsSinhalaChars(node)) {
      return node;
    }
    const segments = segmentAndConvertUnicodeToAmalee(node);
    return segments.map((seg, idx) =>
      seg.isAmalee ? (
        <span key={idx} className="font-agreement-amalee-run">
          {seg.text}
        </span>
      ) : (
        <span key={idx} className="font-agreement-latin-run">
          {seg.text}
        </span>
      )
    );
  }

  if (isValidElement<{ children?: ReactNode }>(node)) {
    const { children } = node.props;
    if (children === undefined || children === null) {
      return node;
    }
    const transformedChildren = Children.map(children, applyAmaleeEncodingToReactNode);
    return cloneElement(node, undefined, transformedChildren);
  }

  return node;
}

function AgreementPageSheet({
  pageRef,
  className,
  useAmalee,
  children,
}: {
  pageRef: (el: HTMLDivElement | null) => void;
  className: string;
  useAmalee: boolean;
  children: ReactNode;
}) {
  return (
    <div ref={pageRef} className={className}>
      {useAmalee ? Children.map(children, applyAmaleeEncodingToReactNode) : children}
    </div>
  );
}

export function AgreementSixPageDocument({
  agreement,
  lang,
  isAdmin = false,
  onClose,
}: AgreementSixPageDocumentProps) {
  const pageRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [preparingPrintFallback, setPreparingPrintFallback] = useState(false);
  const [fontsReady, setFontsReady] = useState(false);
  const [printNotice, setPrintNotice] = useState<string | null>(null);
  const [printFallbackUrl, setPrintFallbackUrl] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [fontFamilyId, setFontFamilyId] = useState<AgreementFontFamilyId>(() =>
    isAdmin ? readStoredAgreementFontFamily() : DEFAULT_AGREEMENT_FONT_FAMILY
  );
  const [iskoolaDetected, setIskoolaDetected] = useState<boolean | null>(null);
  const [savedLayout, setSavedLayout] = useState<AgreementLayoutSettings>(() =>
    isAdmin ? readStoredAgreementLayoutSettings() : { ...DEFAULT_AGREEMENT_LAYOUT_SETTINGS }
  );
  const [draftLayout, setDraftLayout] = useState<AgreementLayoutSettings>(() =>
    isAdmin ? readStoredAgreementLayoutSettings() : { ...DEFAULT_AGREEMENT_LAYOUT_SETTINGS }
  );
  const [showLayoutPanel, setShowLayoutPanel] = useState<boolean>(true);
  const [layoutSavedNotice, setLayoutSavedNotice] = useState<boolean>(false);
  const [layoutAudit, setLayoutAudit] = useState<PageLayoutAudit>({
    totalPages: 6,
    clippedPages: [],
    footerOverlapPages: [],
    bottomMarginOverflowPages: [],
  });

  useEffect(() => {
    let active = true;
    const markReady = () => {
      if (active) setFontsReady(true);
    };

    if (typeof document !== 'undefined' && document.fonts) {
      const loadFontFaces = [
        ...[400, 500, 600, 700].flatMap((weight) => [
          document.fonts.load(`${weight} 13.2px "Abhaya Libre"`, 'පොරොන්දු'),
          document.fonts.load(`${weight} 13.2px "Abhaya Libre"`, 'AMC/01'),
          document.fonts.load(`${weight} 13.2px "Noto Sans Sinhala"`, 'පොරොන්දු'),
          document.fonts.load(`${weight} 13.2px "Noto Sans Sinhala"`, 'AMC/01'),
          document.fonts.load(`${weight} 13.2px "Noto Serif Sinhala"`, 'පොරොන්දු'),
        ]),
        document.fonts.load('400 13.2px "AMALEE"', 'fmdfrdkaÿ'),
        document.fonts.load('400 13.2px "AM_Amalee"', 'fmdfrdkaÿ'),
        document.fonts.load('400 13.2px "AM_Amalee Thin"', 'fmdfrdkaÿ'),
      ];
      void Promise.allSettled(loadFontFaces)
        .then(() => document.fonts.ready)
        .then(markReady)
        .catch(markReady);
      const timer = window.setTimeout(markReady, 2500);
      return () => {
        active = false;
        window.clearTimeout(timer);
      };
    }
    setFontsReady(true);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (printFallbackUrl) {
        URL.revokeObjectURL(printFallbackUrl);
      }
    };
  }, [printFallbackUrl]);

  useEffect(() => {
    const storedLayout = isAdmin
      ? readStoredAgreementLayoutSettings()
      : { ...DEFAULT_AGREEMENT_LAYOUT_SETTINGS };
    setSavedLayout(storedLayout);
    setDraftLayout(storedLayout);
    setLayoutSavedNotice(false);
    setFontFamilyId(isAdmin ? readStoredAgreementFontFamily() : DEFAULT_AGREEMENT_FONT_FAMILY);
  }, [isAdmin]);

  useEffect(() => {
    if (!layoutSavedNotice) return;
    const timer = window.setTimeout(() => setLayoutSavedNotice(false), 3000);
    return () => window.clearTimeout(timer);
  }, [layoutSavedNotice]);

  const appliedLayout = isAdmin ? draftLayout : DEFAULT_AGREEMENT_LAYOUT_SETTINGS;
  const appliedFontSizePx = appliedLayout.fontSizePx;
  const appliedFontFamily = isAdmin ? fontFamilyId : DEFAULT_AGREEMENT_FONT_FAMILY;
  const hasUnsavedLayoutChanges =
    isAdmin && !areAgreementLayoutSettingsEqual(draftLayout, savedLayout);
  const isDefaultLayout = isDefaultAgreementLayoutSettings(appliedLayout);

  useEffect(() => {
    if (appliedFontFamily === 'iskoola') {
      setIskoolaDetected(detectLocalSinhalaSystemFont('Iskoola Pota'));
    } else {
      setIskoolaDetected(null);
    }
  }, [appliedFontFamily]);

  useEffect(() => {
    setPrintNotice(null);
    setPdfError(null);
    setPrintFallbackUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, [
    appliedFontFamily,
    appliedLayout.fontSizePx,
    appliedLayout.topMm,
    appliedLayout.leftMm,
    appliedLayout.rightMm,
    appliedLayout.bottomPages1To5Mm,
    appliedLayout.bottomPage6Mm,
  ]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let rafId = 0;
    const measureLayout = () => {
      const pages = pageRefs.current.filter(
        (el): el is HTMLDivElement => el !== null && el.isConnected
      );
      const clippedPages: number[] = [];
      const footerOverlapPages: number[] = [];
      const bottomMarginOverflowPages: number[] = [];

      pages.forEach((pageEl, index) => {
        const pageNum = index + 1;
        if (
          pageEl.scrollHeight > pageEl.clientHeight + 1 ||
          pageEl.scrollWidth > pageEl.clientWidth + 1
        ) {
          clippedPages.push(pageNum);
        }
        const contentEl = pageEl.firstElementChild as HTMLElement | null;
        const footerEl = pageEl.lastElementChild as HTMLElement | null;
        if (contentEl && footerEl && contentEl !== footerEl) {
          const contentBottom = contentEl.offsetTop + contentEl.offsetHeight;
          const footerTop = footerEl.offsetTop;
          if (contentBottom > footerTop - 2) {
            footerOverlapPages.push(pageNum);
          }
          const paddingBottomPx = parseFloat(window.getComputedStyle(pageEl).paddingBottom) || 0;
          const safeContentBottomLimit = pageEl.clientHeight - paddingBottomPx;
          if (contentBottom > safeContentBottomLimit + 2) {
            bottomMarginOverflowPages.push(pageNum);
          }
        }
      });

      setLayoutAudit({
        totalPages: pages.length,
        clippedPages,
        footerOverlapPages,
        bottomMarginOverflowPages,
      });
    };

    rafId = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(measureLayout);
    });

    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [
    appliedFontFamily,
    appliedLayout.fontSizePx,
    appliedLayout.topMm,
    appliedLayout.leftMm,
    appliedLayout.rightMm,
    appliedLayout.bottomPages1To5Mm,
    appliedLayout.bottomPage6Mm,
    fontsReady,
    agreement,
  ]);

  const handleAdminFontFamilyChange = (nextFontId: AgreementFontFamilyId) => {
    if (!isAdmin) return;
    const option = AGREEMENT_FONT_OPTIONS.find((item) => item.id === nextFontId);
    if (!option || !option.available) return;
    const normalized = normalizeAgreementFontFamily(nextFontId);
    const saved = saveStoredAgreementFontFamily(normalized);
    setFontFamilyId(saved);
  };

  const handleAdminFontFamilyReset = () => {
    if (!isAdmin) return;
    const defaultFont = resetStoredAgreementFontFamily();
    setFontFamilyId(defaultFont);
  };

  const handleAdminFontSizeChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (!isAdmin) return;
    const nextSize = normalizeAgreementFontSizePx(e.target.value);
    setDraftLayout((prev) => ({
      ...prev,
      fontSizePx: nextSize,
    }));
    setLayoutSavedNotice(false);
  };

  const handleAdminMarginChange = (
    field: keyof AgreementMarginsMm,
    rawValue: number | string
  ) => {
    if (!isAdmin) return;
    const bounds =
      field === 'topMm'
        ? {
            min: AGREEMENT_MARGIN_TOP_MIN_MM,
            max: AGREEMENT_MARGIN_TOP_MAX_MM,
            fallback: DEFAULT_AGREEMENT_MARGINS_MM.topMm,
          }
        : field === 'leftMm' || field === 'rightMm'
          ? {
              min: AGREEMENT_MARGIN_SIDE_MIN_MM,
              max: AGREEMENT_MARGIN_SIDE_MAX_MM,
              fallback:
                field === 'leftMm'
                  ? DEFAULT_AGREEMENT_MARGINS_MM.leftMm
                  : DEFAULT_AGREEMENT_MARGINS_MM.rightMm,
            }
          : {
              min: AGREEMENT_MARGIN_BOTTOM_MIN_MM,
              max: AGREEMENT_MARGIN_BOTTOM_MAX_MM,
              fallback:
                field === 'bottomPages1To5Mm'
                  ? DEFAULT_AGREEMENT_MARGINS_MM.bottomPages1To5Mm
                  : DEFAULT_AGREEMENT_MARGINS_MM.bottomPage6Mm,
            };

    const nextValue = normalizeMarginMm(rawValue, bounds.min, bounds.max, bounds.fallback);
    setDraftLayout((prev) => ({
      ...prev,
      [field]: nextValue,
    }));
    setLayoutSavedNotice(false);
  };

  const handleAdminSaveLayoutSettings = () => {
    if (!isAdmin) return;
    const persisted = saveStoredAgreementLayoutSettings(draftLayout);
    setSavedLayout(persisted);
    setDraftLayout(persisted);
    setLayoutSavedNotice(true);
  };

  const handleAdminResetLayoutSettings = () => {
    if (!isAdmin) return;
    const defaultSettings = resetStoredAgreementLayoutSettings();
    setSavedLayout(defaultSettings);
    setDraftLayout(defaultSettings);
    setLayoutSavedNotice(false);
  };

  const contractAmountNum = formatCents(agreement.contractAmountCents);
  const contractAmountWords = formatSinhalaAmountWordsForAgreement(agreement.contractAmountCents);

  // 1% of contract amount, rounded UP to the next Rs. 100 (10,000 cents)
  const securityDepositCents = calculateAgreementSecurityDepositCents(agreement.contractAmountCents);
  const securityDepositNum = formatCents(securityDepositCents);
  const securityDepositWords = formatSinhalaAmountWordsForAgreement(securityDepositCents);

  // Delay charge = (contract amount / 4000) * 7, rounded to 2 decimal places
  const delayChargeCents = calculateAgreementDelayChargeCents(agreement.contractAmountCents);
  const delayChargeNum = formatCents(delayChargeCents);
  const delayChargeWords = formatSinhalaAmountWordsForAgreement(delayChargeCents);

  const maintenancePeriodStem = formatSinhalaDurationStem(
    agreement.maintenancePeriodMonths,
    agreement.maintenancePeriodDays
  );
  const completionPeriodStem = formatSinhalaDurationStem(
    agreement.completionPeriodMonths,
    agreement.completionPeriodDays
  );
  const completionPeriodStr = formatSinhalaDuration(
    agreement.completionPeriodMonths,
    agreement.completionPeriodDays
  );

  const signingDateParts = parseAgreementSigningDateParts(agreement.agreementDate);
  const commissionerName = agreement.commissionerName || DEFAULT_COMMISSIONER_NAME;
  const commissionerPosition = agreement.commissionerPosition || DEFAULT_COMMISSIONER_POSITION;
  const rawContractorName = agreement.contractorName.trim();
  const contractorBaseName = rawContractorName.replace(/\s*\(සභාපති\s*\/\s*ලේකම්\)\s*$/u, '').trim() || rawContractorName;
  const contractorName = /සභාපති\s*\/\s*ලේකම්/u.test(rawContractorName)
    ? rawContractorName
    : rawContractorName
    ? `${rawContractorName} (සභාපති / ලේකම්)`
    : 'සභාපති / ලේකම්';
  const projectName = agreement.projectName;
  const safeFileName = `Agreement_${agreement.fileNumber.replace(/[^a-zA-Z0-9_-]+/g, '_')}.pdf`;

  const iframeBlockedPrintNotice =
    lang === 'si'
      ? 'මෙම Preview කවුළුව තුළ Browser Print Dialog අවහිර කර ඇති බැවින් මුද්‍රණයට සූදානම් පිටු 6ක PDF ලියවිල්ල සකසන ලදී. පහත බොත්තමෙන් නව ටැබයකින් විවෘත කර මුද්‍රණය (Ctrl+P) කරන්න හෝ PDF බාගන්න.'
      : 'The embedded preview frame blocked the native Print Dialog. A print-ready 6-page A4 PDF has been prepared below — open it in a new tab to print (Ctrl+P) or download it.';

  const setPageRef = (index: number) => (el: HTMLDivElement | null) => {
    pageRefs.current[index] = el;
  };

  const getRenderedPages = () =>
    pageRefs.current.filter((el): el is HTMLDivElement => el !== null && el.isConnected);

  const preparePrintFallbackPdf = async (pages: HTMLDivElement[]) => {
    setPreparingPrintFallback(true);
    try {
      const blob = await buildPagesPdfBlob(pages, { autoPrint: true });
      const nextUrl = URL.createObjectURL(blob);
      setPrintFallbackUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return nextUrl;
      });
      setPrintNotice(iframeBlockedPrintNotice);
    } catch (err) {
      setPdfError(
        err instanceof Error
          ? err.message
          : lang === 'si'
          ? 'මුද්‍රණ PDF සැකසීමේදී දෝෂයක් ඇතිවිය.'
          : 'Unable to prepare printable PDF.'
      );
    } finally {
      setPreparingPrintFallback(false);
    }
  };

  const handlePrint = () => {
    const pages = getRenderedPages();
    if (pages.length !== 6) {
      setPdfError(
        lang === 'si'
          ? 'මුද්‍රණය කිරීමට පෙර පිටු 6ම සම්පූර්ණයෙන් පූරණය විය යුතුය.'
          : 'All 6 pages must finish rendering before printing.'
      );
      return;
    }

    setPdfError(null);

    const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    let printStarted = false;
    const printMedia =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('print')
        : null;

    const markPrintStarted = () => {
      printStarted = true;
      setPrintNotice(null);
    };

    const onMediaChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        markPrintStarted();
      }
    };

    window.addEventListener('beforeprint', markPrintStarted, { once: true });
    printMedia?.addEventListener?.('change', onMediaChange);

    try {
      window.focus();
      window.print();
    } catch {
      // Blocked or disallowed in embedded context; handle below
    }

    const elapsedMs =
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;
    if (elapsedMs > 250) {
      printStarted = true;
    }

    window.setTimeout(() => {
      window.removeEventListener('beforeprint', markPrintStarted);
      printMedia?.removeEventListener?.('change', onMediaChange);
      if (!printStarted) {
        if (printFallbackUrl) {
          setPrintNotice(iframeBlockedPrintNotice);
        } else {
          void preparePrintFallbackPdf(pages);
        }
      }
    }, 300);
  };

  const handleDownloadPdf = async () => {
    const pages = getRenderedPages();
    if (pages.length !== 6) {
      setPdfError(
        lang === 'si'
          ? 'පිටු 6ම සම්පූර්ණයෙන් පූරණය වී නොමැත.'
          : 'All 6 pages must be rendered before PDF export.'
      );
      return;
    }

    setDownloadingPdf(true);
    setPdfError(null);
    try {
      await exportVoucherPagesToPdf(pages, safeFileName);
    } catch (err) {
      setPdfError(
        err instanceof Error
          ? err.message
          : lang === 'si'
          ? 'PDF ගොනුව සැකසීමේදී දෝෂයක් ඇතිවිය.'
          : 'Failed to generate PDF file.'
      );
    } finally {
      setDownloadingPdf(false);
    }
  };

  const useAmaleeEncoding = isLegacyAmaleeFontFamily(appliedFontFamily);
  const fontFamilyOverrideClass = getAgreementFontFamilyClassName(appliedFontFamily);
  const fontSizeOverrideClass = getAgreementFontSizeClassName(appliedFontSizePx);
  const pageOneToFiveMarginClasses = getAgreementMarginClassNames(appliedLayout, false);
  const pageSixMarginClasses = getAgreementMarginClassNames(appliedLayout, true);
  const pageClassName = `agreement-a4-page font-agreement-sinhala ${fontFamilyOverrideClass} ${fontSizeOverrideClass} ${pageOneToFiveMarginClasses} w-[210mm] h-[297mm] bg-white text-slate-900 antialiased pl-[10mm] pr-[10mm] pt-[10mm] pb-[18mm] shadow-2xl relative print:shadow-none overflow-hidden`.replace(/\s+/g, ' ').trim();
  const pageSixClassName = `agreement-a4-page font-agreement-sinhala ${fontFamilyOverrideClass} ${fontSizeOverrideClass} ${pageSixMarginClasses} w-[210mm] h-[297mm] bg-white text-slate-900 antialiased pl-[10mm] pr-[10mm] pt-[10mm] pb-[14mm] shadow-2xl relative print:shadow-none overflow-hidden`.replace(/\s+/g, ' ').trim();
  const footerClassName =
    'absolute bottom-[8.5mm] left-0 right-0 text-center text-[12px] font-medium leading-none pointer-events-none';
  const hasCriticalLayoutIssues =
    layoutAudit.totalPages !== 6 ||
    layoutAudit.clippedPages.length > 0 ||
    layoutAudit.footerOverlapPages.length > 0;
  const hasMarginBreach = layoutAudit.bottomMarginOverflowPages.length > 0;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-xs overflow-y-auto print:static print:inset-auto print:bg-white print:backdrop-blur-none print:overflow-visible">
      {/* Sticky Top Action Bar + Print/Error Banners (No Print) */}
      <div className="no-print sticky top-0 z-40 shadow-md">
        <div className="bg-[#0F2942] text-white px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="font-bold text-sm">
              {lang === 'si' ? 'නිල පිටු 6ක ගිවිසුම් ලියවිල්ල' : 'Official 6-Page Agreement Document'}
            </span>
            <span className="text-xs bg-white/10 px-2.5 py-1 rounded-md text-amber-300 font-mono">
              {agreement.fileNumber}
            </span>
            <span className="text-[11px] bg-white/10 text-slate-200 px-2.5 py-1 rounded-md">
              {lang === 'si'
                ? `සම්පූර්ණ කිරීමේ කාලය (අත්සන් දින ${agreement.agreementDate} සිට): ${completionPeriodStr}`
                : `Completion (from ${agreement.agreementDate}): ${completionPeriodStr}`}
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={downloadingPdf || !fontsReady}
              onClick={() => void handleDownloadPdf()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0F2942] bg-amber-300 hover:bg-amber-200 disabled:opacity-60 rounded-lg transition-colors shadow-xs"
            >
              <Download className="w-4 h-4" />
              <span>
                {downloadingPdf
                  ? lang === 'si'
                    ? 'PDF සකසමින්...'
                    : 'Generating PDF...'
                  : lang === 'si'
                  ? 'PDF බාගන්න'
                  : 'Download PDF'}
              </span>
            </button>
            <button
              type="button"
              disabled={!fontsReady || preparingPrintFallback}
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-lg transition-colors shadow-xs"
            >
              <Printer className="w-4 h-4" />
              <span>
                {!fontsReady
                  ? lang === 'si'
                    ? 'සූදානම් වෙමින්...'
                    : 'Preparing...'
                  : preparingPrintFallback
                  ? lang === 'si'
                    ? 'මුද්‍රණය සකසමින්...'
                    : 'Preparing Print...'
                  : lang === 'si'
                    ? 'මුද්‍රණය කරන්න'
                    : 'Print'}
              </span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-200 hover:text-white bg-white/10 hover:bg-white/20 rounded-lg transition-colors"
            >
              <X className="w-4 h-4" />
              <span>{lang === 'si' ? 'වසන්න' : 'Close'}</span>
            </button>
          </div>
        </div>

        {/* Admin-Only Agreement PDF Layout Settings (Margins, Font Size 10-16px, Font Family, Save & Reset) (No Print) */}
        {isAdmin && (
          <div className="bg-slate-100 border-b border-slate-300 text-slate-800 px-6 py-2.5 space-y-2">
            {/* Row 1: Font Family, Font Size Slider, Save & Reset, Status & Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-3 flex-wrap">
                {/* Admin Font Family Selector */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs font-bold text-[#0F2942] whitespace-nowrap">
                    {lang === 'si' ? 'Font:' : 'Font:'}
                  </span>
                  <div
                    role="group"
                    aria-label={lang === 'si' ? 'ගිවිසුම් PDF අකුරු වර්ගය' : 'Agreement PDF Font Family'}
                    className="inline-flex items-center gap-1 flex-wrap"
                  >
                    {AGREEMENT_FONT_OPTIONS.map((option) => {
                      const isActive = fontFamilyId === option.id;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          onClick={() => handleAdminFontFamilyChange(option.id)}
                          className={`px-2.5 py-1 rounded-md text-xs font-semibold border transition-colors shadow-2xs cursor-pointer ${
                            isActive
                              ? 'bg-[#0F2942] text-white border-[#0F2942]'
                              : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          {option.label}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={handleAdminFontFamilyReset}
                      disabled={isDefaultAgreementFontFamily(fontFamilyId)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed border border-slate-300 rounded-md transition-colors cursor-pointer"
                      title={
                        lang === 'si'
                          ? 'මුල් Font වර්ගය (Abhaya Libre) වෙත Reset කරන්න'
                          : 'Reset to default font (Abhaya Libre)'
                      }
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>{lang === 'si' ? 'මුල් Font' : 'Reset Font'}</span>
                    </button>
                  </div>
                </div>

                {/* Admin Font Size Slider (10.00px - 16.00px, step 0.25px) */}
                <div className="flex items-center gap-2 flex-wrap pl-3 border-l border-slate-300">
                  <label
                    htmlFor="agreement-admin-font-size-slider"
                    className="text-xs font-bold text-[#0F2942] whitespace-nowrap"
                  >
                    {lang === 'si' ? 'අකුරු ප්‍රමාණය:' : 'Font Size:'}
                  </label>
                  <input
                    id="agreement-admin-font-size-slider"
                    type="range"
                    min={AGREEMENT_FONT_SIZE_MIN}
                    max={AGREEMENT_FONT_SIZE_MAX}
                    step={AGREEMENT_FONT_SIZE_STEP}
                    value={draftLayout.fontSizePx}
                    onChange={handleAdminFontSizeChange}
                    aria-label={lang === 'si' ? 'ගිවිසුම් PDF අකුරු ප්‍රමාණය' : 'Agreement PDF Font Size'}
                    className="w-28 accent-[#0F2942] cursor-pointer"
                  />
                  <span className="inline-flex items-center justify-center min-w-[60px] px-2 py-0.5 text-xs font-mono font-bold bg-white border border-slate-300 text-[#0F2942] rounded-md">
                    {formatAgreementFontSizePx(draftLayout.fontSizePx)}
                  </span>
                </div>
              </div>

              {/* Save, Reset, Layout Audit & Collapse Controls */}
              <div className="flex items-center gap-2 flex-wrap">
                {hasUnsavedLayoutChanges && (
                  <span className="text-[11px] font-semibold text-amber-800 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded">
                    {lang === 'si' ? 'සුරැකී නැත' : 'Unsaved'}
                  </span>
                )}
                {layoutSavedNotice && !hasUnsavedLayoutChanges && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 bg-emerald-100 border border-emerald-300 px-2 py-0.5 rounded">
                    <CheckCircle2 className="w-3 h-3" />
                    {lang === 'si' ? 'සැකසුම් සුරකින ලදී' : 'Settings Saved'}
                  </span>
                )}

                <button
                  type="button"
                  onClick={handleAdminSaveLayoutSettings}
                  disabled={!hasUnsavedLayoutChanges}
                  className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors shadow-2xs cursor-pointer"
                  title={
                    lang === 'si'
                      ? 'Margins සහ Font Size ස්ථිරව සුරකින්න'
                      : 'Save Margins and Font Size permanently'
                  }
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{lang === 'si' ? 'සැකසුම් සුරකින්න' : 'Save Settings'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleAdminResetLayoutSettings}
                  disabled={isDefaultLayout && !hasUnsavedLayoutChanges}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed border border-slate-300 rounded-md transition-colors cursor-pointer"
                  title={
                    lang === 'si'
                      ? 'Margins සහ Font Size මුල් Default සැකසුම් වෙත Reset කරන්න'
                      : 'Reset Margins and Font Size to Defaults'
                  }
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{lang === 'si' ? 'මුල් සැකසුමට Reset' : 'Reset Defaults'}</span>
                </button>

                {hasCriticalLayoutIssues ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-800 bg-red-100 border border-red-300 px-2.5 py-0.5 rounded">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    {lang === 'si'
                      ? `පිටු ${layoutAudit.totalPages}/6 · කැපී යාම / Footer ගැටීම: පිටු ${
                          [...new Set([...layoutAudit.clippedPages, ...layoutAudit.footerOverlapPages])].join(', ') || 'පරීක්ෂා කරන්න'
                        }`
                      : `Pages ${layoutAudit.totalPages}/6 · Clipping / Footer Overlap: p.${
                          [...new Set([...layoutAudit.clippedPages, ...layoutAudit.footerOverlapPages])].join(', ') || 'Check'
                        }`}
                  </span>
                ) : hasMarginBreach ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-900 bg-amber-100 border border-amber-300 px-2.5 py-0.5 rounded">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    {lang === 'si'
                      ? `පිටු ${layoutAudit.totalPages}/6 · පහළ Margin සීමාව ඉක්මවයි (පිටු ${layoutAudit.bottomMarginOverflowPages.join(', ')})`
                      : `Pages ${layoutAudit.totalPages}/6 · Bottom margin tight (p.${layoutAudit.bottomMarginOverflowPages.join(', ')})`}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 bg-emerald-100 border border-emerald-300 px-2.5 py-0.5 rounded">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {lang === 'si'
                      ? `පිටු ${layoutAudit.totalPages}/6 · කැපී යාමක් හෝ Footer ගැටීමක් නොමැත`
                      : `Pages ${layoutAudit.totalPages}/6 · No clipping or footer overlap`}
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => setShowLayoutPanel((prev) => !prev)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#0F2942] bg-white hover:bg-slate-50 border border-slate-300 rounded-md transition-colors cursor-pointer"
                  aria-expanded={showLayoutPanel}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>{lang === 'si' ? 'Margins' : 'Margins'}</span>
                  {showLayoutPanel ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            {/* Row 2: Admin Margin Controls in mm (Left, Right, Top, Bottom Pages 1-5, Bottom Page 6) */}
            {showLayoutPanel && (
              <div className="pt-2 border-t border-slate-200 space-y-1.5">
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                  {[
                    {
                      field: 'leftMm' as const,
                      labelSi: 'වම් (Left)',
                      labelEn: 'Left',
                      min: AGREEMENT_MARGIN_SIDE_MIN_MM,
                      max: AGREEMENT_MARGIN_SIDE_MAX_MM,
                      value: draftLayout.leftMm,
                    },
                    {
                      field: 'rightMm' as const,
                      labelSi: 'දකුණු (Right)',
                      labelEn: 'Right',
                      min: AGREEMENT_MARGIN_SIDE_MIN_MM,
                      max: AGREEMENT_MARGIN_SIDE_MAX_MM,
                      value: draftLayout.rightMm,
                    },
                    {
                      field: 'topMm' as const,
                      labelSi: 'ඉහළ (Top)',
                      labelEn: 'Top',
                      min: AGREEMENT_MARGIN_TOP_MIN_MM,
                      max: AGREEMENT_MARGIN_TOP_MAX_MM,
                      value: draftLayout.topMm,
                    },
                    {
                      field: 'bottomPages1To5Mm' as const,
                      labelSi: 'පහළ (පිටු 1–5)',
                      labelEn: 'Bottom (P1–5)',
                      min: AGREEMENT_MARGIN_BOTTOM_MIN_MM,
                      max: AGREEMENT_MARGIN_BOTTOM_MAX_MM,
                      value: draftLayout.bottomPages1To5Mm,
                    },
                    {
                      field: 'bottomPage6Mm' as const,
                      labelSi: 'පහළ (පිටු 6)',
                      labelEn: 'Bottom (P6)',
                      min: AGREEMENT_MARGIN_BOTTOM_MIN_MM,
                      max: AGREEMENT_MARGIN_BOTTOM_MAX_MM,
                      value: draftLayout.bottomPage6Mm,
                    },
                  ].map((ctrl) => (
                    <div
                      key={ctrl.field}
                      className="bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <label
                          htmlFor={`agreement-margin-${ctrl.field}`}
                          className="text-[11px] font-bold text-[#0F2942] truncate"
                        >
                          {lang === 'si' ? ctrl.labelSi : ctrl.labelEn}
                        </label>
                        <span className="text-[11px] font-mono font-bold text-[#0F2942] bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200 whitespace-nowrap">
                          {formatMarginMm(ctrl.value)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            handleAdminMarginChange(ctrl.field, ctrl.value - AGREEMENT_MARGIN_STEP_MM)
                          }
                          disabled={ctrl.value <= ctrl.min}
                          aria-label={`${ctrl.labelEn} -0.5mm`}
                          className="w-5 h-5 inline-flex items-center justify-center text-xs font-bold bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded border border-slate-300 cursor-pointer"
                        >
                          -
                        </button>
                        <input
                          id={`agreement-margin-${ctrl.field}`}
                          type="range"
                          min={ctrl.min}
                          max={ctrl.max}
                          step={AGREEMENT_MARGIN_STEP_MM}
                          value={ctrl.value}
                          onChange={(e) => handleAdminMarginChange(ctrl.field, e.target.value)}
                          aria-label={lang === 'si' ? ctrl.labelSi : ctrl.labelEn}
                          className="w-full accent-[#0F2942] cursor-pointer"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            handleAdminMarginChange(ctrl.field, ctrl.value + AGREEMENT_MARGIN_STEP_MM)
                          }
                          disabled={ctrl.value >= ctrl.max}
                          aria-label={`${ctrl.labelEn} +0.5mm`}
                          className="w-5 h-5 inline-flex items-center justify-center text-xs font-bold bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded border border-slate-300 cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                  <span>
                    <strong>{lang === 'si' ? 'වත්මන් සැකසුම:' : 'Active:'}</strong>{' '}
                    {formatAgreementFontFamilyLabel(appliedFontFamily)} ·{' '}
                    {formatAgreementFontSizePx(appliedFontSizePx)} · T:{formatMarginMm(appliedLayout.topMm)} / L:
                    {formatMarginMm(appliedLayout.leftMm)} / R:{formatMarginMm(appliedLayout.rightMm)} / B(1–5):
                    {formatMarginMm(appliedLayout.bottomPages1To5Mm)} / B(6):
                    {formatMarginMm(appliedLayout.bottomPage6Mm)} · Line Height: 1.33
                  </span>
                  <span className="text-slate-500">
                    {lang === 'si'
                      ? 'Footer ආරක්ෂාව: පිටු අංක පතුලේ 8.5mm හි ස්ථිරව තබා ඇත (අවම පහළ Margin: 12.0 mm).'
                      : 'Footer protection: page numbers locked at bottom 8.5mm (min bottom margin: 12.0 mm).'}
                  </span>
                </div>
              </div>
            )}

            {appliedFontFamily === 'iskoola' && iskoolaDetected === false && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600">
                <span className="inline-flex items-center gap-1 text-amber-800 font-medium">
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                  {lang === 'si'
                    ? 'මෙම උපාංගයේ Iskoola Pota Font ගොනුව හමු නොවීය (Windows මත Iskoola Pota පෙන්වන අතර මෙහි සිංහල Unicode ආරක්ෂිත විකල්ප Font යෙදේ).'
                    : 'Iskoola Pota system font not detected on this device (renders natively on Windows; Unicode fallback active here).'}
                </span>
              </div>
            )}
          </div>
        )}

        {printNotice && (
          <div className="bg-amber-50 border-b border-amber-300 text-amber-950 px-6 py-3 text-xs flex flex-wrap items-center justify-between gap-3">
            <span className="font-medium leading-relaxed">{printNotice}</span>
            <div className="flex items-center gap-2 shrink-0">
              {printFallbackUrl && (
                <>
                  <a
                    href={printFallbackUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md transition-colors shadow-xs"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>
                      {lang === 'si' ? 'නව ටැබයකින් Print / PDF විවෘත කරන්න' : 'Open Print PDF in New Tab'}
                    </span>
                  </a>
                  <a
                    href={printFallbackUrl}
                    download={safeFileName}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-[#0F2942] bg-amber-300 hover:bg-amber-200 rounded-md transition-colors shadow-xs"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{lang === 'si' ? 'PDF බාගන්න' : 'Download PDF'}</span>
                  </a>
                </>
              )}
              <button
                type="button"
                onClick={() => setPrintNotice(null)}
                aria-label="Dismiss notice"
                className="p-1 text-amber-800 hover:text-amber-950 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {pdfError && (
          <div className="bg-red-100 border-b border-red-300 text-red-900 px-6 py-2.5 text-xs font-medium flex items-center justify-between gap-3">
            <span>{pdfError}</span>
            <button
              type="button"
              onClick={() => setPdfError(null)}
              aria-label="Dismiss error"
              className="p-1 text-red-800 hover:text-red-950 rounded"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Document Pages Container */}
      <div className="py-8 px-4 flex flex-col items-center gap-8 print:block print:p-0 print:gap-0">
        {/* ================= PAGE 1 ================= */}
        <AgreementPageSheet pageRef={setPageRef(0)} className={pageClassName} useAmalee={useAmaleeEncoding}>
          <div className="space-y-1.5 text-justify">
            <div className="space-y-1.5 text-left pb-1">
              <p className="text-[13.5px] leading-snug">
                <span className="font-bold">කර්මාන්තය (</span>{' '}
                <span className="font-medium text-[13px]">{projectName}</span>
              </p>
              <p className="text-[13.5px] leading-snug font-bold">
                ගොනු අංකය( <span className="font-bold">{agreement.fileNumber}</span>
              </p>
            </div>

            <h1 className="text-[21px] font-bold text-center py-1.5 tracking-wide">
              පොරොන්දු පත්‍රය
            </h1>

            <p className="indent-[10mm]">
              එක් පාර්ශවයකට (මෙහි මින් පසු අනුරාධපුර මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් යනුවෙන් සඳහන් වන){' '}
              <strong className="font-bold underline decoration-dotted decoration-slate-700 underline-offset-[3px]">
                {commissionerName}
              </strong>{' '}
              නැමති අයත්, එකී. ........................ ඇතුළු අනුරාධපුර මහා නගර සභාවේ වෙනුවෙන් පෙනී සිටින්නාවු හා ක්‍රියා කරන්නා වු අනුරාධපුර මහා නගර සභාවේ{' '}
              <strong className="font-bold underline decoration-dotted decoration-slate-700 underline-offset-[3px]">
                {commissionerName}
              </strong>{' '}
              ප්‍රධාන ධුරය එකී{' '}
              <strong className="font-bold underline decoration-dotted decoration-slate-700 underline-offset-[3px]">
                {commissionerName}
              </strong>{' '}
              ඇවැමෙන් පවත්නා අදහස් කරනු ලබන, අනුරාධපුර මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස්{' '}
              <strong className="font-bold underline decoration-dotted decoration-slate-700 underline-offset-[3px]">
                {commissionerName}
              </strong>{' '}
              සහ අනෙකුත් පාර්ශවයට (මෙහි මින් පසු "කොන්ත්‍රාත්කාරයා" යනුවෙන් සඳහන් වෙන){' '}
              <strong className="font-bold underline decoration-dotted decoration-slate-700 underline-offset-[3px]">
                {contractorName}
              </strong>{' '}
              ක් ඔහු ඇතුළු ඔහුගේ උරුමක්කාර, පොල්මැකාර, අද්මිනිස්ත්‍රාසිකාර බලකාරයනුත් අදහස් කරනු ලබන{' '}
              <strong className="font-bold underline decoration-dotted decoration-slate-700 underline-offset-[3px]">
                {contractorName}
              </strong>{' '}
              පදිංචි ........ ක් ලබන ගිවිසුම් කර ගන්නට යෙදෙන පොරොන්දු පත්‍රයයි.
            </p>

            <p className="indent-[10mm]">
              මෙහි මින්පසු <strong className="font-bold underline">උප ලේඛණයේ</strong> සඳහන් කරනු ලබන ,ප්ලෑන්, සිතියම්, වැඩ විස්තරය, හා රේට් ගනන් පිළිබඳ උප ලේඛණය යන මේවායේ පෙන්නුම් කොට ඇති කර්මාන්ත සම්පුර්ණයෙන් සදා නිම කිරිම පිණිස පුර්වෝක්ත ප්‍රකාර ක්‍රියා කරන්නා වු අනුරාධපුර මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස්/ ලේකම් කොන්ත්‍රාත්කාරයා සමඟ කොන්ත්‍රාත්තුවකට බැඳිමට කැමැත්තෙන් සිටින හෙයින්ද.
            </p>

            <p className="indent-[10mm]">
              (1) කොන්ත්‍රාත්කාරයා විසින් මෙහි මින්පසු "එකී කොන්දේසි" යනුවෙන් අදහස් කරනු ලබන්නා වු මෙහි පහත දැක්වෙන කොන්දේසි හා එකී කර්මාන්තවල වැඩ විස්තරය අනුව හා ඒවාට යටත්වද, කර්මාන්තය කරගෙන යන අතරතුරේදි අනුරාධපුර මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස්/ ලේකම් අවශ්‍යයයි පෙනෙන්නට තිබෙන යම් යම් කොන්දේසි වලට හා නිගමන වලට යටත්වද, එහි කොන්දේසි වල දැක්වෙන වේලාවේදි එකී කොන්දේසි වල ප්‍රකාරයට ගෙවනු ලබන රුපියල්{' '}
              <strong className="font-bold underline decoration-dotted decoration-slate-700 underline-offset-[3px]">
                {contractAmountWords} (රු {contractAmountNum})
              </strong>{' '}
              ක් වු මුදලට සහ හෝ ඒ ඒ අවස්ථාවේ හැටියට මැනීම හෝ තක්සේරු කිරිම හෝ පදනම් කොට ගෙන කොන්ත්‍රාත්කාරයාට යන්ට හිනව තිබෙන යම් මුදලකට එකි කොන්දේසි හා වැඩ විස්තර අනුව දැක්වෙන කර්මාන්ත කරවා සම්පුර්ණ කළ යුතුය.
            </p>

            <p className="indent-[10mm]">
              (2) එකී මුදල වන රුපියල්{' '}
              <strong className="font-bold underline decoration-dotted decoration-slate-700 underline-offset-[3px]">
                {contractAmountWords} (රු {contractAmountNum})
              </strong>{' '}
              හෝ මේ පොරොන්දු පත්‍රය යටතේ ගෙවිය යුතුව තිබෙන වෙනත් යම් මුදලක් වේ නම් ඒ මුදල හෝ එකී කොන්දේසි වල දැක්වෙන ප්‍රකාරයට අනුරාධපුර මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස්/ ලේකම් විසින් කොන්ත්‍රාත්කාරයාට ගෙවිය යුතුය.
            </p>

            <p className="indent-[10mm]">
              (3) එකී කර්මාන්ත මෙන්ම මේ පොරොන්දු පත්‍රයේ ප්‍රකාර නියම කරනු ලබන යම් යම් වැඩිපුර වැඩ අත්හැරිම හා අමුතු කිරිම සතුටුදායක ලෙස සම්පුර්ණ කර දිමෙන් මේ පොරොන්දු පත්‍රයේ අභිප්‍රාවන් විදිවු පරිද්දෙන් නියමිත කලට වේලාවටද ඉෂ්ඨ කිරිම හා සම්පුර්ණ කිරිම පිණිසත් , ඒ කර්මාතය නිම කරනු ලබන දිනයේ සිට{' '}
              <strong className="font-bold underline decoration-dotted decoration-slate-800 underline-offset-[3px] px-1">
                {maintenancePeriodStem}
              </strong>{' '}
              ක කාලපරිච්ඡේදය තුළ එකී සම්පුර්ණ කර්මාන්ත ප්‍රතිසංස්කරණ විරහිතව විධිවු පරිදි නඩත්තු කිරිම පිණිසත් මේ පොරොන්දු පත්‍රයේ විධිවිධාන යටතේ අනුරාධපුර නගර සභාවට අයිතිවාසිකම් කියා සිටිමට ඉඩ ඇති සියලුම මුදල් ඉල්ලිම් නිසි පරිදි ගෙවිම පිණිසත් ඇපයක් වශයෙන් කොන්ත්‍රාත්කාරයා විසින් අනුරාධපුර මහා නගර සභවේ නගරාධිපති/ නාගරික කොමසාරිස්/ ලේකම් නමින් රුපියල්{' '}
              <strong className="font-bold underline decoration-dotted decoration-slate-700 underline-offset-[3px]">
                {securityDepositWords} (රු: {securityDepositNum})
              </strong>{' '}
              ක මුදලක් මෙයින් තැන්පත් කොට එකි මහා නගර සභාවට හා එය ඇවෑමෙන් පවත්වන සභා වලට ඇප උගසක් කොට පවරා මෙයින් භාර දෙන්නට යෙදුනා ඇත.
            </p>

            <p className="indent-[10mm]">
              (4) තමා විසින් මේ පොරොන්දු පත්‍රයේ සඳහන් කරනු ලබන කොන්ත්‍රාත්තුවට විධිවු පරිදි සම්පුර්ණ කර තිබෙනතුරුත් මේ පොරොන්දු පත්‍රය යටතේ පැන නගින සියලුම වගකීම් වලින් විධිවු පරිදි මිදි නිදහස් වී සටිනා තුරුත් කොන්ත්‍රාත්කාරයාට එකී මුදල හෝ එයින් කිසියම් කොටසක් හෝ ගෙවනු ලැබීමට අයිතිවාසිකමක් නැත.
            </p>

            <h2 className="text-[13.5px] font-bold underline text-center pt-2 pb-1">කොන්දේසි</h2>

            <p className="indent-[10mm]">
              (1) කර්මාන්තය සාදා නිමකල යුත්තේ මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස්/ ලේකම් මැනවයි එත්තු වන ලෙසට ඉතාමත් යහපත් ද්‍රව්‍ය වලින් ස්ථිර ලෙසත්, නියම ලෙසත්, කර්මික සම්ප්‍රදායානුකුලත්වයන් ලෙසය.
            </p>

            <p className="indent-[10mm]">
              (2) කර්මාන්තයේ වැඩ කර ගෙන යා යුත්තේ (මෙහි මින්පසු "පරිපාලකවරයා" යනුවෙන් සඳහන් කරනු ලබන ) කර්මික නිලධාරිවරයා හෝ නගර සභාව විසින් බලය පවරනු ලබන යම් නිලධාරියෙකුගේ පෞද්ගලික පාලනය යටතේය. කොන්ත්‍රාත්කාරයා විසින් කර්මාන්තය පිළිබඳ වැඩ කරගෙන යා යුතු අන්දම සම්බනධයෙන් හෝ එවායේ කාර්මික සම්ප්‍රදායය සම්බන්ධයෙන් හෝ පවත්නා සියලුම කරුණු ගැන එකී පරිපාලකවරයාගේ නිගමනයන් හා ආඥාවන් මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම්ගෙන් නිකුත් වු නියමයන් හා ආඥාවන් මෙන් භාරගෙන ක්‍රියාවේ යෙදවිය යුතුය. මෙහි මින්පසු විධිවිධාන සළස්වා තිබෙන ප්‍රකාරයට කර්මාන්ත මැනීමටත් කොන්ත්‍රාත්තුවේ කොන්දේසි වලට / සහ හෝ කර්මාන්ත පිළිබඳ වැඩ විස්තරයට අනුකුල නොවන්නා වු පරිද්දේන් ඇත්තේ යයි තමාට හැගෙන්නා වු යම් කර්මාන්තයක් හෝ යම් යම් ද්‍රව්‍ය කොන්ත්‍රාත් කාරයාට හෝ ඔහුගේ නියෝජිකයාට පෙන්නුම් කිරිමටත්, එබදු කාර්මාන්ත පහත් කිරිමට උසස් කිරිමට හෝ අස් කිරිමට හෝ එබදු ද්‍රව්‍ය භූමි භාගයෙන් ඉවත් කිරිමට හෝ වෙනත් ද්‍රව්‍ය වලින් වෙන් කිරිමට හෝ තෙරිමට අණ කිරිමටත් එකී කර්මාන්තය හා ද්‍රව්‍ය ලකුණු කොට හැඳින්වීමටත් පරිපාලකවරයා බලය තිබේ. කර්මාන්තයේ වැඩ කල යුත්තේ අසවල් අන්දමටයි පරිපාලක වරයා විසින් පෙන්විය යුතුය. පරිපාලකවරයා විසින් එසේ කළයුතු යැයි අණ කළහොත් කොන්ත්‍රාත්කරයා විසින් සියලුම මෙහෙකරුවන් (කුඤ්ඤ) ඉනි උපකරණ හා වෙනත් ද්‍රව්‍යයන් සපයා ගත යුතු වාක් හැර කර්මාන්තයේ වැඩ පෙන්නුම් කිරිම පිණිසත් කරන ලද වැඩ ප්‍රමාණය හා සපයනක ලද ද්‍රව්‍ය කලින් කළ මැනිම පිණිසත් පරිපාලක වරයාගේ උවමනා වන පරිද්දෙන් ඒ කාර්මාන්තය පිළිබඳ සියලුම එළි පෙහෙලි කිරිම් කළයුතු වන්නේය. එකී කර්මාන්තය මේ පොරොන්දු පත්‍රය අත්සන් කල දින සිට{' '}
              <strong className="font-bold underline decoration-dotted decoration-slate-800 underline-offset-[3px] px-1">
                {completionPeriodStem}
              </strong>{' '}
              ක් ඇතුලත සම්පුර්ණ කොට නිම කර මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම්ට භාරදිය යුතු වන්නේය. එහෙත් යහපත් හේතූන් පෙන්වා සිටියහොත් එකී කාල සීමාව දිර්ඝ කල හැකිය.
            </p>
          </div>
          <div className={footerClassName}>1</div>
        </AgreementPageSheet>

        {/* ================= PAGE 2 ================= */}
        <AgreementPageSheet pageRef={setPageRef(1)} className={pageClassName} useAmalee={useAmaleeEncoding}>
          <div className="space-y-1.5 text-justify">
            <p className="indent-[10mm]">
              (4) එකී කාල සීමාව හෝ එකි දිර්ඝ කරන ලද කාල සීමාව හෝ ඇතුලතදි කොන්ත්‍රාත්කාරයා විසින් ඒ කර්මාන්ත සම්පුර්ණ කොට භාරදිම පැහැර හැරියොත්, මේ කොන්ත්‍රාත්තුවේ ගනුදෙනු බේරුම් කිරිමේ අලාභයක් වශයෙන් මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම්ට එසේ අතපසු වන එක් එක් සතිය හෝ ඉන් කොටසක් වෙනුවෙන් රුපියල්{' '}
              <strong className="font-bold underline decoration-dotted decoration-slate-700 underline-offset-[3px]">
                {delayChargeWords} (රු:{delayChargeNum})
              </strong>{' '}
              ගෙවිය යුතුය.
            </p>

            <p className="indent-[10mm]">
              (5) කොන්ත්‍රාත්කාරයා විසින් කර්මාන්තයේ වැඩ ක්‍රම ක්‍රමයෙන් හොඳට කරගෙන නොගියහොත් හෝ සතුටුදායක ලෙස කර්මාන්තයේ වැඩ කිරිම පැහැර හැරියොත්, මේ පොරොන්දු පත්‍රය අවලංගු කරන බවට කල් දි අවලංගු දැන්වීමක් කොට ඕනෑම වෙලාවක මේ පොරොන්දු පත්‍රය අවංලගු කිරිමට මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම්ට බලය තිබේ. එසේ අවලංගු කිරිම නිසා කොන්ත්‍රාත්කාරයාට මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම් ගෙන් කිසිම අලාභයක් අයකර ගැනීමට අයිතිවාසිකමක් නැත. ඒ කොයිහැටි වෙතත් ගණුදෙනු බේරුම් කිරිමේ අලාභ හෝ මේ පොරොන්දු පත්‍රයේ වගන්ති යටතේ තමාට ලැබිය යුතු වෙනත් මුදලක් හෝ අයකර ගැනීමට මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම්ට ඇති අයිතිවාසිකම් එකී අවලංගු කිරිම නිසා මොනම විදියකටවත් අවාසියක් ඇති නොවන්නේය. මේ වගන්ති යටතේ පොරොන්දු පත්‍රය අවලංගු කලහොත් තැන්පත් කරන ලද ඈප මුදල රාජසන්තක වන්නේය.
            </p>

            <p className="indent-[10mm]">
              (6) වෙනත් අන්දමකට විශේෂයෙන් විධිවිධාන සලස්වා තිබෙනොත් මිස නැත්නම් එකී කර්මාන්තය පිළිබඳ වැඩ විස්තර වල වැරදි හෝ අඩුලුහුඬුකම් හෝ ඇතිවිය හැකි සියලුම පාඩු කොන්ත්‍රාත්කාරයා විසින් භාරගත යුතුය.
            </p>

            <p className="indent-[10mm]">
              (7) තාවකාලික කර්මාන්ත සඳහා හෝ වෙනත් කාරණයක් සඳහා හෝ තමාට අවශ්‍ය විය හැකි ඉඩම් කොන්ත්‍රාත්කාරයා විසින්ම ස්වකීය වියදමින් සපයාගත යුතුවාක් හැර තමා තාවකාලික වශයෙන් නතර වන ඉඩමක භුමි භාගයකට යෑමේ යම් අයිතිවාසිකමක් සඳහා බදු ගෙවිමට හිලව් වශයෙන් යම් වන්දියක් ගෙවිය යුතුව තිබේ නම් ඒ පිළිබඳව සියලු කටයුතු පිළියෙල කොට එකී වන්දි ගෙවිමටද තාවාකාලිකව කර්මාන්තය පිහිටි භූමි භාගයේ හෝ වෙනත් ස්ථානයක පුද්ගලික මාර්ග වලට, අඩි පාරවල් වලට, පටු පාරවල් වලට, ඉවුරු වලට, කරත්ත පාරවල් වලට කුඹුරු වලට, ගෙවතු වලට, වැටකොටු වලට හා අගල් වලට හෝ ඉඩම් හෝ ඕනෑම අන්දමක දේවල් වලට කරන ලද අලාභ වහාම ප්‍රතිසංස්කරණය කොට යථා පරිදි හරි ගැස්සිමද කොන්ත්‍රාත්කාරයා විසින් කළ යුතුය. එකී මාර්ග අඩි පාරවල් ඇලදොල හා අගල් යන මේවා බඩු බාහිරාදියෙන් අවහිර නොකොට තබාගත යුතුයි.
            </p>

            <p className="indent-[10mm]">
              (8) කර්මාන්ත සම්බන්ධයෙන් කොන්ත්‍රාත්කාරයා විසින් කළයුතු යම් වැඩක් පිළිබඳව ඕනෑම අඥාපනතක සඳහන් විධිවිධාන වලට හැම අතින්ම එකඟවන ලෙස තමාගේ වියදමින් කටයුතු කිරිමට කොන්ත්‍රාත්කාරයා වග බලාගත යුතුවාක් හැර යම් නගර සභාවකින් හෝ මහා මාර්ග බල මණ්ඩලයකින් හෝ නීති ප්‍රකාර පනවනු ලබන සියලුම නියමයන්ද ඉෂ්ඨ කළ යුතුය. එකී මණ්ඩල වලට ගෙවිය යුතු යම් ගාස්තුවක් වේ නම් ඒ සියලුම ගාස්තුද ඔහු විසින් ගෙවිය යුතුය.
            </p>

            <p className="indent-[10mm]">
              (9) කර්මාන්තය කරගෙන යනු ලබන්නා වු හෝ කර්මාන්තයේ වැඩ කෙරෙමින් පවත්නාවු හෝ සුළු කාල සීමාව තුල වැටවල්, යාම, ඊම වලක්වන මුරපොල, පහන්, මුරකරුවන් හා අවශ්‍ය වෙනත් පුර්වෝපායෙන් සැපයීමෙන් සතුන්ගේ හා දේපළවල ආරක්ෂාව සඳහා පුලුවන් සෑම පිළිවෙලක්ම යෙදිය යුතුවාක් හැර එබදු පුර්වෝපාය වලින් හෝ පුර්වෝපායයන් පැහැර හැරිමෙන් හෝ පැන නැගිය හැකි සියලුම අලාභ වලටද කොන්ත්‍රාත්කාරයා වග කිව යුතුයි.
            </p>

            <p className="indent-[10mm]">
              (10) එසේ කල යුතුයයි මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම් විසින් නියම කරනු ලැබු විට ආණ්ඩුව සන්තකව හෝ වෙනත් අය සතුවු දේපල වලින් කොන්ත්‍රාත්කාරයා විසින් තමා සැදු වැඩපොලවල් සියල්ල ඉවත් කොට සියලුම තවකාලික පාරවල් හා මාර්ග සටහන් අස්කර කොන්ත්‍රාත් ගත් කර්මාන්තය සඳහා තමා විසින් පාවිච්චි කරන්නට යෙදුනාවු හෝ පාවිච්චි කරන්නට අදහස් කලාවු යන්ත්‍රෝපකරණ හා කර්මාන්තයේ වැඩ නිම කොට ඉතුරුවු සියළුම ද්‍රව්‍ය ඉවත් කොට එක් එක් තාවකාලික ගොඩනැගිල්ල හෝ පාර පිහිටි භූමි භාගය හෝ භූමි භාග මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම් සතුටුදායකයයි එත්තු යන පරිදි මට්ටම් කොට එකී භූමි භාගයේ හෝ භූමි භාග තමා කොන්ත්‍රාත් යන්නට මත්තෙන් තිබුනාත් මෙන්ම පවතින ලෙස පිළියෙල කළ යුතුයි. මෙසේ කරන තුරු මෙහි මින් පසු සඳශන් කරනු ලබන අවසන් සහතිකය නිකුත් කරනු නොලැබේ.
            </p>

            <p className="indent-[10mm]">
              (11) කොන්ත්‍රාත් කාරයා විසින් තමාගේ වියදමෙන්ම මෙහි මින්පසු සඳහන් කරනු ලබන අවසාන සහතිකය නිකුත් කල දින සිට{' '}
              <strong className="font-bold underline decoration-dotted decoration-slate-800 underline-offset-[3px] px-1">
                {completionPeriodStem}
              </strong>{' '}
              ක් ඇතුලතදී වැඩපල අවසන් කොට ඉතුරුවු සියළුම ද්‍රව්‍ය සුන්බුන් හා කුණුරොඩු අදිය ඉවත් කළ යුතුවාක් හැර මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම් විසින් කරන ලද ප්‍රකාරයට එකී කර්මාන්ත හා ඒ අවට භූමි භාගය එළි පෙහෙලි කොට ශුද්ධ පවිත්‍රව තබාගෙන අවසානයේදි එසේ කිරිමට සැලැස්විය යුතුය.
            </p>

            <p className="indent-[10mm]">
              (12) වෙනත් යම් විදියකට සඳහන් කර තිබුනොත් මිස නැත්නම් තමා විසින්ම කළ යුතුව තිබෙන තාවකාලික වුවාක් මෙන් ස්ථිරවුද නොයෙකුත් කර්මාන්ත විධිවු පරිදි සෑදිමට අවශ්‍ය වන්නාවු එක් එක් වර්ගයේ හා සියලුම වර්ගවල කම්කරුවන්, කරත්ත කුලී, බඩු එහා මෙහා ඇදීම, අවිආයුධ, ආම්පන්න, යන්ත්‍රෝපකරණ, මෙවලම් හා ද්‍රව්‍ය කොන්ත්‍රාත්කාරයා විසින් තම වියදමින්ම සැපයිය යුතුවාක් හැර එකී කර්මාන්තය විධිවු පරිදි සෑදීම හා ආරක්ෂා කිරිම සඳහා, පමණක් නොව එකී කර්මාන්තය අසල පිහිටි වෙනත් යම් යම් කර්මාන්ත, ගොඩනැගිලි හෝ වෙනත් ඕනෑම අන්දමක දේවල් වල ආරක්ෂාවන් සඳහා උවමනා වන්නාවුද. ආණ්ඩුවෙන් හෝ නගර සභාවෙන් නියම කරනු ලබන්නා වුද සියලුම කවුලු, සැටරින්, පලංචි, වේදිකා, දැවදඬු, කුරුපා කරු (අතින් ක්‍රියා කරන්නාවුත් යන්ත්‍රාදියෙන් ක්‍රියා කරන්නාවුත්) පොම්ප, වැටවල් හා දැන්වීම්, දවල් කාලයේ මෙන්ම රාත්‍රි කාලයේ මුර කිරිම හා අලෝක කිරිම යන මේවා සැපයීම, සවි කිරිම හා නඩත්තු කිරිම කල යුතුය. එසේ කිරිමට උවමනාවී එසේ කල යුතුය කියා අණ කරනු ලැබු විට කොන්ත්‍රාත්කාරයා විසින් එකී කවුලු, සැටරින්, පලංචි වේදිකා ලෑලි දැවදඬු. කුරුපා කරු (අතින් ක්‍රියා කරන්නාවුත් යන්ත්‍ර සුත්‍ර බලයෙන් ක්‍රියා කරන්නාවුත්) පොම්ප, වැටවල් හා දැන්වීම ආදි සියල්ල හෝ එයින් යම් යම් දේවල් පමණක් හෝ උගුල්ලා ඉවත් කල යුතුවාක් හැර මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම් සතුටුදායකයැයි පෙර තිබු දේවල් යථා පරිදි සකස් කොට ඒ කර්මාන්තය පටන් ගැනීමට කලින් ඒ ප්‍රදේශය තිබුනු විදියට තිබෙන සේ එවා සම්පුර්ණයෙන්ම සංස්කරණය කල යුතුවන්නේය.
            </p>

            <p className="indent-[10mm]">
              (13) කර්මාන්තයේ වැඩ පිළිබඳ තත්වය ඒ ඒ වැඩ වර්ගය අනුව ඉස්තරම් විය යුතුවාක් හැර මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම්ට සතුටුදායකයයි එත්තු යන තරමටම ඒ ඒ වැඩ නිර්මලව හා සර්ව සම්පුර්ණව කරන ලද්දේ විය යුතුය.
            </p>
          </div>
          <div className={footerClassName}>2</div>
        </AgreementPageSheet>

        {/* ================= PAGE 3 ================= */}
        <AgreementPageSheet pageRef={setPageRef(2)} className={pageClassName} useAmalee={useAmaleeEncoding}>
          <div className="space-y-1.5 text-justify">
            <p className="indent-[10mm]">
              තමාගේ කල්පනාවේ හැටියට සතුටුදායක ලෙස කර තිබෙන්නාවු හෝ හරි හැටි සාදා නැත්තාවු හෝ කර්මාන්තවල යම් කොටසක් හෝ යම් යම් කොටස් කොන්ත්‍රාත්කාරයා ලවා ඔහුගේම වියදමින් මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම්ට සතුටුදායකයයි එත්තු යන අන්දමට කඩා දැමීමට, අමුතු කිරිමට හෝ නැවත සෑදීමට සැලැස්විය හැකිය. මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම් ගෙන් ලියවිල්ලකින් වු ආඥාවක් ලැබී දවස් හතක් ඇතුලතදි කොන්ත්‍රාත්කාරයා විසින් එකී කර්මාන්තය පිළිබඳව එබදු වැරදි හරිගැස්සීම යථා පරිදි ඉෂ්ඨ කරන්නට සිදුවු වියදම් කොන්ත්‍රාත්කාරයාට යන්නට තිබෙන හෝ යා යුතුව තිබෙන්නා වු මුදලකින් කපා අඩුකර ගැනීමට මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම්ට බලය තිබේ. එසේ නැතහොත් මහා නගර සභා විසින් එකී වියදම නඩු මාර්ගයෙන් අයකර ගත හැකිය.
            </p>

            <p className="indent-[10mm]">
              (14) තමා විසින් කරනු ලබන සියලු වැඩවල නිර්දෝෂිතාව ගැනත් කොන්ත්‍රාත්කාරයා විසින් වගකීම යුතුවාක් හැර ඊට වෙනස්ව ක්‍රියා කිරිමෙන් සිදුවන යම් යම් වැරදි ප්‍රමාද දෝෂ හා අලාභ ඉවත් කොට හරිගැස්සීමට හෝ වෙනත් යම් විදියකින් ප්‍රතිශෝධනය කිරිමට හෝ වගබලා ගත යුතුය.
            </p>

            <p className="indent-[10mm]">
              (15) සියලුම කර්මාන්තවල වැඩ කරවිය යුත්තේ මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම්ට සතුටුදායක යයි එත්තු යව ඒ ඒ වර්ගවල හොඳම ද්‍රව්‍ය වලිනි, කර්මාන්ත සම්බන්ධයෙන්වු ඕනෑම වැඩක් සඳහා පාවිච්චි කරන නොයෙකුත් වර්ගවල ද්‍රව්‍ය පිළිබඳ තත්වය හැම අවස්ථාවකදීම තිරණය කළ යුත්තේ මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම් විසිනි. ඔහු විසින් අනුමත නොකරන ලද කිසිම ද්‍රව්‍යයක් පාවිච්චි නොකළ යුතුයි. එබදු කාරණා සම්බන්ධයෙන් ඔහුගේ තීරණය අවසාන තිරණය වන්නේය. එසේ කරන්නට ඕනෑයයි මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම් නියම කළොත් කොන්ත්‍රාත් කාරයා විසින් කර්මාන්ත සඳහා ගෙනෙන ලද ඕනෑම ද්‍රව්‍ය තොගයක් සම්බන්ධයෙන් ඒ ද්‍රව්‍ය අව්‍යාජ අමිශ්‍ර බැව් මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම්ට එත්තු ගැන්විම පිණිස. ඒ ද්‍රව්‍ය නිපදවන කීර්තිමත් වෙළද සමාගමකින් ලබාගත් කුවිතාන්සි වවුචර්, ඉන්වොයිස් සහතික හා වෙනත් ලිපි ලේඛණ ඉදිරිපත් කළ යුතුය.
            </p>

            <p className="indent-[10mm]">
              (16) එකී කර්මාන්තය පිළිබඳවු වැඩ විස්තරයේ සඳහන් වු වර්ග වලට වඩා මොනම විදියකින්වත් බාල වු හෝ ඒවාට විරුද්ධවු හෝ යම් ද්‍රව්‍ය තිබෙන බව මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම්ට පෙනෙන්නට තිබුනොත් එසේ කරන්නට ඕනෑයයි මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම්ගෙන් ලියවිල්ලකින් වු නියමයන් ලත් වහාම කොන්ත්‍රාත්කාරයා විසින් එබදු ද්‍රව්‍ය කර්මාන්ත ගලවා කර්මාන්තයේ භූමි භාගයෙන් ඉවත් කළ යුතුවාත් හැර කොන්ත්‍රාත්කරුගේ මුලු වියදමින් මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම් සෑහිමකට පත්වන අන්දමකට එකී ද්‍රව්‍ය නැවත සපයාගත යුතු වන්නේය.
            </p>

            <p className="indent-[10mm]">
              (17) පරිපාලකවරයාගේ අනුමැතිය නැතිව කිසිම කර්මාන්තයක් හෝ අත්තිවාරමක් වසා දැමීය යුතු නැත. එසේ ලබාගත් අනුමැතිය නැතිව වසා තිබෙන ඕනෑම කර්මාන්තයක් මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම්ට අහිමත වන ප්‍රකාරයට හා වේලාවට විවෘත කර ලබනු ලැබිය හැකිය. ඒ නිසා සිදුවන යම් ප්‍රමාදයක් හෝ අලාභයක් හෝ අතිරේක වැඩක් හෝ වෙනම් ඒ පිළිබඳව සම්පුර්ණ වගකීම හා වියදම් කොන්ත්‍රාත්කාරයා විසින් භාරගත යුතුය.
            </p>

            <p className="indent-[10mm]">
              (18) කොන්ත්‍රාත්තුව අවසාන වන පරිද්දෙන් සම්පුර්ණ කොට පුර්වෝක්ත ප්‍රකාර සියලුම කර්මාන්ත භාරදෙන තුරා කොන්ත්‍රාත්තුවේ කටයුතු සඳහා තමාගේ පාලනයට පැවරි ඇති සියලුම දේපළ හා කර්මාන්ත වල ප්‍රවේශම් හා ආරක්ෂාව සඳහාද කොන්ත්‍රාත්කාරයා විසින් වගකිව යුතු වන්නේය.
            </p>

            <p className="indent-[10mm]">
              (19) මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම් විසින් මෙහි 5 වෙනි කොන්දේසි යටතේ මේ පොරොන්දුව පත්‍රය අවලංගු කරන්නට යෙදුනොත් එකී කර්මාන්ත හෝ එහි යම් කිසි කොටසක් හෝ කොන්ත්‍රාත්කාරයාගේ වියදමින් වෙනත් අයෙකු ලවා කරවිමට ඔහුට බලය තිබෙනවාත් හැර ඒ සඳහා යම් පොරොන්දු පත්‍රයක් යටතේ එකී කර්මාන්තය හෝ එකී යම් කොටසක් හෝ කොන්ත්‍රාත්කාරයා විසින් හෝ කරන ලද්දේ නම් ඔහුට ගෙවිය යුතු මුදලට වඩා වැඩිපුර යම් මුදලක් වියදම් කරන්නට සිදුවුයේ නම් ඒ මුදල් ගණනද මෙහි 4 වන කොන්දේසිය යටතේ තමා විසින් ගෙවන්නට බැඳි තිබෙන යම් අලාභයකට අමතරව කොන්ත්‍රාත්කාරයා විසින් මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම්ට ගෙවිය යුතු වන්නේ ය. තවද වැඩිපුර වියදම් කරන්නට සිදුවු මුදල සම්පුර්ණ වශයෙන් හෝ අඩු වශයෙන් හෝ බේරුම් කිරිමට ඇපයක් ලෙස මෙහි 27 වන වගන්තිය යටතේ ඉතුරු කර ගන්නා ලද යම් මුදලක් වේ නම් ඒ මුදල හෝ කොන්ත්‍රාත්කාරයා විසින් තැන්පත් කරන ලද මුදල හෝ මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම්ට ලබාගත හැකිය.
            </p>

            <p className="indent-[10mm]">
              (20) කොන්ත්‍රාත්කරුවා යම් යම් මෙහෙකරුවෙකු විසින් හෝ ඒ ස්ථානයෙහිම සිට කර්මාන්ත බලා කරවීමට මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම් විසින් ආරක්ෂාව යෙදෙන ලද සේවකයෙකු විසින් හෝ එසේ නැත්නම් එබදු අයෙකු වෙනුවෙන් හෝ කම්කරුවන්ගේ වන්දි ගෙවීම පිළිබඳ ආඥා පනත (117 වැනි පරිච්ඡේදය) යටතේ හෝ එහි නීතිගත සංශෝධිත ව්‍යාවස්ථාවන් යටතේ හෝ කරනු ලබන ඕනෑම වන්දි ඉල්ලීමක් සම්බන්ධයෙන් කොන්ත්‍රාත්කාරයා විසින් මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම් නිදහස් කළ යුතු වන්නේය. කර්මාන්ත කරගෙන යන කාලය තුලදී කම්කරුවන්ගේත් ආරක්ෂාව සඳහා කොන්ත්‍රාත්කාරයා විසින් අවශ්‍ය වු සියලුම නිවේදන, කොඩි, පහන් අදිය සැපයීය යුතුවාක් හැරි ඒ පිළිබඳ වගකිව යුතුද වන්නේය. තවද එකී කර්මාන්තය පාරිපාලනය කොට ඒ ගැන වාර්තා කිරිම පුර්වෝක්ත ප්‍රකාර විධිවු පරිදි පත් කරන ලද නිළධාරියාගේ සියලුම සේවකයින්ට තමාගේ වැඩ පළවල් වලට පැමිණිමටද ඉඩදි ඔවුන්ට උවමනා සියලුම උපකරණ හා ආධාරද කොන්ත්‍රාත්කාරයා විසින් සැපයිය යුතුය.
            </p>

            <p className="indent-[10mm]">
              (21) එකී කර්මාන්තය නිසා හෝ එකී කර්මාන්ත සම්බන්ධවු යම් දෙයක් නිසා හෝ අලාභයකට හානියකට හෝ අනතුරකට භාජනය වන පොදු මාර්ග බඩු බාහිර ද්‍රව්‍ය හෝ දේවල් ගැනද කොන්ත්‍රාත්කාරයා විසින් හෝ නගර සභාව විසින් වෙනත් ප්‍රකාරයකින් හෝ රක්ෂාවකට යොදවා ගෙන තිබෙන අයවලුන්ට හා සතුන්ට සිදුවන සියලුම හදිසි අනතුරු හා උපද්‍රව ගැනද කොන්ත්‍රාත්කාරයා විසින් වගකීව යුතුවාත් හැර එහි ප්‍රතිඵලයක් වශයෙන් පැන නැගෙන්නා වු සියලුම නඩුහබ, අලාභ, අයිතිවාසිකම්, හිමිකම්, ගාස්තු, චෝදනා වියදම් අයකිරිම්, යන ආදිය තෙරුම් කොට හෝ නිරාකරණය කොට, නගර සභාවටත් එහි සියලුම නිලධාරින් හා සේවකයනුත් එබදු ක්‍රියාවලින් බේරා ඒ පිළිබඳ ගෙවිය යුතු වන්දි ආදියෙන් නිදහස් කළයුතු වන්නේය.
            </p>
          </div>
          <div className={footerClassName}>3</div>
        </AgreementPageSheet>

        {/* ================= PAGE 4 ================= */}
        <AgreementPageSheet pageRef={setPageRef(3)} className={pageClassName} useAmalee={useAmaleeEncoding}>
          <div className="space-y-1.5 text-justify">
            <p className="indent-[10mm]">
              කොන්ත්‍රාත්කාරයා විසින් ඉහත සඳහන් කරන ලද යම අනතුරු හෝ අලාභ වෙනුවෙන් වන්දි ගෙවිම් එවා විධිවු ප්‍රකාර බේරුම් කිරිම හෝ ඉහතින් සඳහන් කරන ලද නඩුහබ අලාභ, අයිතිවාසිකම්, හිමිකම්, ගාස්තු, චෝදනා, වියදම් හා අය කිරිම්, බේරුම් කිරිම, නිරාකරණය කිරිම හෝ ගෙවිම පැහැර හැරියොත් මහා නගර සභාව විසින් සුදුසු නිලධාරියෙකුගේ මාර්ගයෙන් සියළුම වන්දි ගෙවිමට හෝ එකි සියලුම නඩුහබ, අලාභ, අයිතිවාසිකම්, හිමිකම්, ගාස්තු, චෝදනා, වියදම් හා අයකිරිම්, බේරුම් කිරිම, හිමිකම් ගාස්තු නිදහස් කිරිම හෝ ගෙවිම් ඉෂ්ඨ කොට ඒ සඳහා ගෙවන්නට යෙදෙන මුදලක් සමගම එසේ කිරිමේදි දරන්නට යෙදුන වියදම්ද මේ පොරොන්දු පත්‍රය යටතේ හෝ වෙනත් අන්දමකින් හෝ කොන්ත්‍රාත්කාරයාට යන්නට තිබෙන්නාවු හෝ යායුතුව තිබෙන්නාවු ඕනෑම මුදලකින් හෝ මුදල් වලින් සහ/හෝ මේ පොරොන්දු පත්‍රයේ 3 වෙනි ගිවිසුම යටතේ කොන්ත්‍රාත්කාරායා විසින් තැන්පත් කරන්නට යෙදුනා වු රුපියල්{' '}
              <strong className="font-bold underline decoration-dotted decoration-slate-700 underline-offset-[3px]">
                {securityDepositWords} (රු: {securityDepositNum})
              </strong>{' '}
              නැමති මුදලෙන් කපා අඩුකර ගැනීමට සහ හෝ නඩු මාර්ගයෙන් කොන්ත්‍රාත්කරුවාගෙන් අයකර ගැනීමට පුලුවන.
            </p>

            <p className="indent-[10mm]">
              (22) මේ පොරොන්දු පත්‍රය යටතේ හෝ වෙනත් විදියකට හෝ මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම්ගෙන් කොන්ත්‍රාත්කාරයාට යායුතුව තිබෙන ඕනෑම මුදල් ගණනක් මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම්ට මේ කොන්ත්‍රාත්තුව යටතේ වන්දි වශයෙන් හෝ අලාභ අයකිරිම වශයෙන් හෝ වෙනත් යම් කාරණයක් නිසා හෝ කොන්ත්‍රාත්කාරයා විසින් ගෙවිය යුතුය තිබෙන යම් මුදල් ගණනක් සම්පුර්ණ වශයෙන් හෝ අඩු වශයෙන් හෝ බේරුම් කිරිම පිණිස ලබාගත හැකි වන්නේය. එසේ නැතහොත් නඩු මාර්ගයෙන් අයකර ගැනීමටද පුලුවන.
            </p>

            <p className="indent-[10mm]">
              (23) (අ) කොන්ත්‍රාත්කාරයා විසින් මේ කොන්ත්‍රාත්තුව කරගෙන යාමේදි රක්ෂාවට යොදා ගත යුත්තේ ලාංකික වු කම්කරුවන් පමණි එහෙත් විශේෂ අවස්ථාවලදි සහකාර පළාත් පාලන කොමසාරිස් වරයාගේ ලියවිල්ලකින් වු අනුමැතිය ලබා ගැනීමෙන් පසු ලාංකික නොවු කම්කරුවන් රක්ෂාවේ යොදවා ගැනීමට ඔහුට අයිතිවාසිකම් තිබේ.
            </p>

            <p className="indent-[10mm]">
              (ආ) මේ කොන්ත්‍රාත්තුව කරගෙන යාමේදි තමාට අලුතෙන් කම්කරුවන් ලබා ගැනීමට උවමනා ඕනෑම විටක කොන්ත්‍රාත්කාරයා විසින් එබදු අළුත් කම්කරුවන් ලබාගත යුත්තේ ආණ්ඩුවේ රැකීරක්ෂා සපයන ආයතනයක් මාර්ගයෙනි. ඒ කොයිහැටි වෙතත් යුක්ති සහගතව කල්පනා කර බලන විට ආණ්ඩුවේ රැකිරක්ෂා ආයතනය මගින් සුදුසුවු අලුත් කම්කරුවන් ලබා ගැනීමට නුපුලුවන්වු විට කම්කරු කොමසාරිස්තුමාගේ ලියවිල්ලකින් ලත් කැමැත්ත ඇතිව ආණ්ඩුවේ රැකීරක්ෂා ආයතනය මාර්ගයෙන් බාහිරවු වෙනත් යම් ක්‍රමයකින් අලුත් කම්කරුවන් රක්ෂාවට බඳවා ගැනීමට කොන්ත්‍රාත්කාරයාට අයිතිවාසිකම් තිබේ.
            </p>

            <p className="indent-[10mm]">
              (ඇ) කම්කරු කොමසාරිස්තුමා විසින් එසේ කල යුතු යයි නියම කරනු ලැබු විට කොන්ත්‍රාත්කාරයා විසින් මේ කොන්ත්‍රාත්තුව යටතේ රක්ෂාවේ යොදාගෙන තිබෙන නොයෙකුත් වර්ගවල කම්කරුවන් පිළිබඳ සම්පුර්ණ තොරතුරු එතුමාට සැපයිය යුතු වන්නේය.
            </p>

            <p className="indent-[10mm]">
              (ඈ) කොන්ත්‍රාත්කාරයා විසින් පළාත් පාලන දෙපාර්තමේන්තුවේ හෝ කම්කරු දෙපාර්තමේන්තුවේ හෝ බලයලත් ඕනෑම නිලධාරියෙකුට මේ කොන්ත්‍රාත්තුව යටතේ රක්ෂාවට යොදා ඇති කම්කරුවන් සම්බන්ධයෙන් වු සියලුම පොත් පත් "චෙක්රොල්", පැමිණමේ ලැයිස්තු, ලිපි ලේඛණ ලබාගෙන පරික්ෂා කිරිමට දිය යුතු වන්නේය.
            </p>

            <div className="space-y-0.5">
              <p className="indent-[10mm]">(ඉ) &nbsp;&nbsp;&nbsp; "ලාංකික" යන පදයට</p>
              <p className="pl-[18mm]">(i) පරම්පරාවෙන් හෝ ලියා පදිංචි කරනු ලැබිමෙන් හෝ ලාංකික පුරවැසියෙකු හෝ</p>
              <p className="pl-[18mm]">
                (ii) තමාගෙත්, තම දෙමව්පියන්ගෙත් එක් කෙනෙකුගේ උප්පත්තිය ලංකාවේ සිදුවුනාවු බ්‍රිතාඤ්ඤ යටතේ වැසියෙකු හෝ
              </p>
              <p className="pl-[18mm]">
                (iii) (11) ඡේදයේ සඳහන් වු කෙනෙකුගෙන් පැවත එන බ්‍රිතාඤ්ඤ යටතේ වැසියෙකු හෝ
              </p>
              <p className="pl-[18mm]">
                (iv) ආරක්ෂාව හා විදේශ කටයුතු අමාත්‍ය කාර්යාංශය මඟින් ලාංකික යයි හිමිකම් ඇත්තකු සේ ලියාපදිංචි කිරිමට පිළිගත යුතු බවට සහතික කරන ලද කෙනෙකු හෝ
              </p>
              <p className="pl-[10mm]">ඇතුලත් වෙනත් හැර ඒ පදයෙන් එබදු අයකු අදහස් කරනු ලැබේ.</p>
            </div>

            <p className="indent-[10mm]">
              (ඊ) මේ වගන්තියේ නියමයන් ඉෂ්ඨ කිරිම පිළිබඳව කොන්ත්‍රාත්කාරයාගේ යම් ප්‍රමාද දෝෂයක් ඇති වුවහොත් එය කොන්ත්‍රාත්තුව කඩ කිරිමක් මෙන් සලකනු ලැබෙනවාත් හැරි ඒ කොන්ත්‍රාත්තුව අවලංගු කරනු ලැබිය හැකිවනු ඇත.
            </p>

            <p className="indent-[10mm]">
              (24) කර්මාන්ත පරිපාලනය කිරිමට කොන්ත්‍රාත්කාරයා විසින් තබන ලද යම්කිසි අයෙකු ගැන හෝ කොන්ත්‍රාත්කාරයා යටතේ සේවයේ නියුක්ත යම්කිසි අයෙකු හෝ අයවලුන් ගැන මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම් හෝ කර්මාන්ත පරිපාලනය කොට ඒ ගැන වාර්තා කිරිමට පුර්වෝක්ත ප්‍රකාර විධිවු පරිදි පත් කරන ලද නිලධාරියා හෝ විරුද්ධ වන්නේ නම් කොන්ත්‍රාත්කාරයා විසින් එකී අය හෝ අයවලුන් එකී කර්මාන්ත වලින් ඉවත් කළයුතු වන්නේය. එබදු අය හෝ අයවලුන් ඉවත් කරන මෙන් ඉල්ලිමේදි මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම් විසින් හෝ එකී කර්මාන්තය පරිපාලනය කොට ඒ ගැන වාර්තා කිරිමට පුර්වෝක්ත ප්‍රකාර විධිවු බලය පවරන ලද නිලධාරියා විසින් හෝ එසේ ඉල්ලීමට හේතුව කවරේදැයි ප්‍රකාශ කිරිමට අවශ්‍ය නැත.
            </p>

            <p className="indent-[10mm]">
              (25) මේ කොන්ත්‍රාත්තුව කරගෙන යන කාලය තුලදී මේ කර්මාන්ත වලින්ම හෝ ඊට සම්බන්ධ හෝ වෙනත් කොන්ත්‍රාත්කාරයා ගෙන් අයවිය යුතුව තිබෙන යම් ණයක් වෙනුවෙන් මුදල් ගෙවීම නතර කරන්නට කියා මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම්ට පිස්කල්තුමාගෙන් නිවේදනයක් ලැබුනොත් ඒ වහාම මේ ගිවිසුම නිශ්ප්‍රභා වි අවසන් වනවාත් හැර ඒ වහාම කොන්ත්‍රාත්කාරයාගේ අතීන් කර්මාන්ත අස් කරවා ගැනීමටද මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම්ට බලය තිබේ. කොන්ත්‍රාත්කාරයාට ගෙවියු යුත්තේ ඉහතින් සඳහන් වගන්තිය යටතේ යම් නියමිත දඩ මුදලක් හෝ බේරුම් කිරිමේ අලාභ වශයෙන් අයවිය යුතුව තිබෙන යම් මුදලක්ද පිස්කල්තුමා විසින් ඉල්ලා සිටින එබදු යම් මුදලක්ද අඩුකොට ගිවිසුම එසේ නිශ්ප්‍රභාවු දිනට කරන ලද වැඩ ප්‍රමාණය සඳහා එකී කර්මාන්ත පරිපාලනය කොට ඒ ගැන වාර්තා කිරිමට පුරවෝක්ත ප්‍රකාර විධිවු පරිදි බලය පවරන ලද නිලධාරියා විසින් ගණන් බලන ලද මුදල පමණකි.
            </p>

            <p className="indent-[10mm]">
              (26) මේ කොන්ත්‍රාත්තුව කරගෙන යන කාලය තුළදි යම්කිසි කාරණයක් නිසා එකි කර්මන්ත පිළිබඳ වැඩ විස්තරය වෙනස් කිරිමට සුදුසු යයි තමාට හැගී යන්නේ නම් මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම්ගේ තනි කැමැත්ත අනුව එව වෙනස් කරනු ලැබිය හැකිය. තවද කර්මාන්තයේ වැඩ කරගෙන යන අතරතුරේදි එකි කර්මාන්තය පිළිබඳ වැඩ විස්තරයට ඇතුළත් නොකර වැඩ සඳහා සැහෙන මිළ ගණන් නියම කිරිමට මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම්ට බලය තිබේ. මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම්ගෙන් ලියවිල්ලකින් වු අවසරය නැතිව කොන්ත්‍රාත්කාරයා විසින් එකී කර්මාන්ත පිළිබඳව වැඩ විස්තරය වෙනස් කලයුතු නැත.
            </p>
          </div>
          <div className={footerClassName}>4</div>
        </AgreementPageSheet>

        {/* ================= PAGE 5 ================= */}
        <AgreementPageSheet pageRef={setPageRef(4)} className={pageClassName} useAmalee={useAmaleeEncoding}>
          <div className="space-y-1.5 text-justify">
            <p className="indent-[10mm]">
              (27) තක්සේරු කරන දින දක්වා ඔහු විසින් කර තිබෙන වැඩ ප්‍රමාණය කිටිටු සාමාන්‍ය වටිනාකමින් සියයට{' '}
              <span className="font-bold underline decoration-dotted decoration-slate-700 underline-offset-[3px] px-2">
                90%
              </span>{' '}
              සරිලන ගණනක මුදලක් කර්මාන්ත කරගෙන යන අතරතුරදි කොන්ත්‍රාත්කාරයාට ගෙවිය හැකිය. එබදු සියළු ගෙවිම් කළ යුත්තේ මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම්තුමා විසින් තමාට සුදුසු යයි කල්පනාව පරිද්දෙන් යම් යම් වග විභාග කිරිමෙන් පසුවය. කර්මාන්තය සතුටුදායක ලෙස සම්පුර්ණ කරනු ලබන තුරු ඉතුරු මුදල ලබාගත යුතුවාක් හැර එය ඔහුට ගෙවිය යුත්තේ අවසාන වරට මුදල් ගෙවිමේදි කොන්ත්‍රාත්තුව යටතේ කොන්ත්‍රාත්කාරයාගෙන් අයවිය යුතු යම් යම් මුදල් කපා අඩු කර ගෙනය.
            </p>

            <p className="indent-[10mm]">
              (28) කොන්ත්‍රාත්කාරයා වෙත භාර දෙන්නව තිබෙන සියලුම දැන්වීම් පුද්ගලික වශයෙන් ඔහු අතට දෙන්ට යෙදුනොත් හෝ ඔහුට ලියුම් ලැබෙන පිළිවෙල වන{' '}
              <strong className="font-bold underline decoration-dotted decoration-slate-700 underline-offset-[3px]">
                {contractorName}
              </strong>{' '}
              ස්ථානයේ තබන්නට යෙදුනොත් හෝ එකී ස්ථානයට තැපැල් කරන්නට යෙදුනොත් හෝ එවා ඔහුට භාර දෙන ලද්දක් මෙන් සැළකිය යුතු වන්නේය.
            </p>

            <p className="indent-[10mm]">
              (29) එකී කර්මාන්තය පිළිබඳ වැඩ විස්තරයෙහි සඳහන් යම් කාරණයක නිම කරන ලද ප්‍රමාණයට වැඩ කරන ලද යම් වැඩ කොටසක් සඳහා වු ගෙවිම ගැන මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම්තුමාට අභිමත වන පරිද්දෙන් සළකා බලනු ලබන්නේ එකී කර්මාන්තය පිළිබඳ වැඩ විස්තරයේ සියලුම කාරනා යටතේ ඕනෑ කරන වැඩ කොටස් ප්‍රමාණ සතුටුදායක ලෙසත් සපයා අවසාන කර තිබුනොත් පමණකි.
            </p>

            <p className="indent-[10mm]">
              (30) නගර සභාව විසින් කර්මාන්ත වලට කලින් ඇතුල්වී හෝ එහි කිසියම් කොටසක් අත්පත් කරගෙන හෝ වැඩට යොදා හෝ ප්‍රයෝජනයට ගෙන හෝ තිබුනේ වී නමුත් මේ පොරොන්දු පත්‍රයේ විධිවිධාන සලස්වා තිබෙන ලද බවට මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම්තුමා විසින් (මෙහි අවසාන සහතිකයයි සඳහන් කරනු ලබන) සහතිකයක් අත්සන් කරන තුරු කොන්ත්‍රාත්තුව සම්පුර්ණ කරන ලද්දේ යැයි සැළකිය යුතු නොවේ. කර්මාන්ත හෝ ද්‍රව්‍ය සම්බන්ධයෙන් වංචා ප්‍රයෝග හා වංචානික රහස් සිදු කරන ලද අවස්ථාවලදි හා යම් ප්‍රමාණවත් පරික්ෂණයකින් හෙලි නොවන තරම් සුක්ෂම ප්‍රමාද දෝෂ හා අඩුපාඩු සිදුවී ඇති අවස්ථාවලදි විනා ප්‍රමාණවත් පරිද්දෙන් එකී කර්මාන්ත කරන ලද බවට හෝ ද්‍රව්‍ය සපයන ලද බවට එකී අවසාන සහතිකය තිරණාත්මක සහතිකය වන්නේය.
            </p>

            <p className="indent-[10mm]">
              (31) එකී කර්මාන්ත සම්පුර්ණ කිරිමට මත්තෙන්{' '}
              <strong className="font-bold underline decoration-dotted decoration-slate-700 underline-offset-[3px]">
                {contractorName}
              </strong>{' '}
              මැරුණොත්/ පිළිබඳ ව්‍යාපාරික ක්‍රියාකාරිත්වය අවසන් වුනොත්/ සමාගමක් වශයෙන් ඇති වගකීමෙන් විනිර්මුක්ත වුවහොත් මෙහි ඊට විරුද්ධව කුමක් සඳහන්ව තිබුනේවි නමුත් ඔහු මැරුණ දිනයේදි එහි ව්‍යාපාරික ක්‍රියාකාරිත්වය අවසන්වු දිනයේදි සමාගමක් වශයෙන් වු වගකීමෙන් මිදි ගිය දිනයේදි නගර සභාවට ගෙවිය යුතුව තිබෙන ඕනෑම මුදලක්{' '}
              <strong className="font-bold underline decoration-dotted decoration-slate-700 underline-offset-[3px]">
                {contractorName}
              </strong>{' '}
              ගේ බුදලයෙන් හෝ නීති ප්‍රකාරව නියෝජිතයාගෙන් අය කර ගැනීමට මහා නගර සභාවට ඇති බලතල හා අයිතිවාසිකම් වලට අවාසියක් නැතුව එකී මරණය ව්‍යාපාරික ක්‍රීයාකාරිත්වය අවසන් වීම / සමාගමක් වශයෙන් වු වගකීමෙන් මිදි යෑම සිදුවුවහාම මේ පොරොන්දු පත්‍රය අවලංගු වන බවටත් ඒ කර්මාන්ත තමාගේම අත් අඩංගුවට ගෙන එක්කෝ එය සම්පුර්ණ කොට නිමි කිරිමට කොන්ත්‍රාත්කාරයන් වශයෙන් වෙනත් අය යෙදවිමට හෝ සම්පුර්ණ කොට නිම කිරිමට කොන්ත්‍රාත්කාරයන් වශයෙන් වෙනත් අය යෙදවිමට හෝ සම්පුර්ණ කොට නිම කිරිමට තමා විසින් කම්කරුවන් ඕවර්සියර්වරුන් හා ද්‍රව්‍ය යොදවා ගැනීමට හෝ මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම්තුමාට අයිතිවාසිකමක් ඇති වන බවටත් විශේෂයෙන් මෙයින් ගිවිස ගනු ලැබේ.
            </p>

            <p className="indent-[10mm]">
              (32) කර්මාන්තයේ වැඩ අවසන් කොට තමාට භාර දුන්නාට පසු මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම්තුමා විසින් නිකුත් කරනු ලබන සම්පුර්ණ කිරිමේ සහතිකය නිකුත් කළාට පසු ඒ එක්කම ඊළඟ{' '}
              <strong className="font-bold underline decoration-dotted decoration-slate-800 underline-offset-[3px] px-1">
                {maintenancePeriodStem}
              </strong>{' '}
              ක කාල සීමාව කොන්ත්‍රාත්කාරයා විසින් කර්මාන්ත නඩත්තු කිරිම අවශ්‍ය විය යුතුවාක් හැර නියම ද්‍රව්‍ය නොදිමෙන් හෝ කර්මාන්ත කිරිමේදි කාර්මික සම්ප්‍රදාය පිළිබඳ දෝෂ සිදුවීමෙන් හෝ හටගත් හේතුන් නිසා ඕනෑම කර්මාන්තයක් හෝ කර්මාන්ත කොටසක් පළුදු සහිත බව පෙනෙන්නට තිබුනොත් එකී කර්මාන්තය හෝ කර්මාන්ත කොටස නැවත සෑදිමට ඔහු බැඳි සිටි. නඩත්තු කිරිමේ කාලය ඇතුලත යුධ ආක්‍රමණ වලින් හා භූමි කම්පා වලින් හැර කර්මාන්තවලට හා ද්‍රව්‍ය වලට ගින්නෙන් පිපිරියාමේ හදිසි අනතුරු වලින් ගංවතුරෙන් හා හැම වර්ගයකම ඉන්ෂුවර් සහතික කළ හැකි සියලුම අනතුරුවලින් සිදුවන්නා වු සියලුම අලාභ ගැන කොන්ත්‍රාත්කාරයා විසින් වගකිව යුතුවාක් හැර එබදු අලාභ හානි වලට තමාගේ වියදමින් වන්දි ගෙවන්නට ඕනෑ යයි නියම කරනු ලැබීමටද යටත් වන්නේය.
            </p>

            <p className="indent-[10mm]">
              (33) කර්මාන්තවල හෝ ඒවායින් යම්කිසි කොටසක වැඩ කරගෙන යන ඕනෑම විටකදී හෝ ඒවා සම්පුර්ණ කරන ලද බවට සහතික කරන ලද දිනට පසුවත් අවසාන සහතිකය නිකුත් කිරිමට පෙරාතුවක් යන මේ කාල සීමා අතර ඕනෑම විටකදි හෝ යම්කිසි ප්‍රතිසංස්කරණ කරන්නට ඕනෑ බැව් සළකා එසේ කළ යුතු බවට මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම්තුමා විසින් දවස් හතරක් කල් දුන්නට පසු කොන්ත්‍රාත්කාරයා විසින් විධිවු සැළකිල්ලෙන් එකී ප්‍රතිසංස්කරණය කිරිම් පැහැර හැරියොත් හෝ කරන්නට බැරියයි කියා සිටියොත් මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම්තුමා විසින් නුවණට හුරුයයි එතුමාට හැගෙන ඕනෑම විදියකට කළ යුතුව තිබෙන ඒ කර්මන්තවල වැඩ කරවා එය කොන්ත්‍රාත්කාරයාගේ ගණනට දමා ඔහුට යායුතුව හෝ යායුතුව තිබෙන්නා වු හෝ ඕනෑම මුදලකින් ඒ සඳහා වු වියදම් කපා අඩුකර, තිබෙන්නා වු හෝ ඕනෑම මුදලකින් ඒ සඳහා වු වියදම් කපා අඩු කරගත හැකිය. එසේ නැතහොත් මහා නගර සභාව විසින් කොන්ත්‍රාත්කාරයාට නඩු පවරා එකී වියදම් අඩු කර ගත හැකිය. මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම්තුමා විසින් අවසාන සහතික නිකුත් කරනු ලබන තුරු ඇප මුදල නතර කරගනු ලැබේ.
            </p>

            <p className="indent-[10mm]">
              (34) මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම්ගේ ලියවිල්ලකින්වු කැමැත්ත ඇතුව මිස නැතිනම් මේ කොන්ත්‍රාත්තුව යටතේ යම් කිසිවෙකුට පැවරිමට කොන්ත්‍රාත්කාරයාට අයිතිවාසිකමක් නැත. තවද ඔහු විසින් තමා වෙනුවෙන් කර්මාන්තය කරගෙන යාමට ආණ්ඩුවේ කොන්ත්‍රාත් පිළිබඳ පොරොන්දු කඩ කරන ලද කොන්ත්‍රාත්කරුවන්ගේ ලැයිස්තුවේ නම සඳහන් කිසිවෙකුට ඇටොර්නි බලයක් නිකුත් නොකල යුතුය.
            </p>
          </div>
          <div className={footerClassName}>5</div>
        </AgreementPageSheet>

        {/* ================= PAGE 6 ================= */}
        <AgreementPageSheet pageRef={setPageRef(5)} className={pageSixClassName} useAmalee={useAmaleeEncoding}>
          <div className="space-y-1.5 text-justify">
            <p className="indent-[10mm]">
              (35) මීට අත්සන් කර ඇති පාර්ශවාකාරයින් අතර යම් බේදයක් හෝ විරෝධයක් පැන නැගුනහොත් එකී මතබේදය හෝ විරෝදය පළාත් පාලන අමාත්‍යංශයේ ලේකම්වරයා වෙත දැනුම්දිය යුතුවාක් හැර මෙහි මින් පසු සටහන් කර ඇති ප්‍රකාරයට මොනම පාර්ශවාකාරයෙකු විසින් වුවද, ඒ පිළිබඳ බේරුම් කිරිමේ වින්ශ්චයක් සඳහා ඉල්ලීමක් කොට තිබුනොත් මිස නැත්නම් එතුමාගේ තිරණය අවසාන තිරණය වන්නේය. නමුත් ලේකම්තුමාගේ තිරණය යම්කිසි පාර්ශවාකාරයකුට දැනුම් දෙනු ලැබු දින සිට දවස් හතක් (7) ඇතුලතදි ඒ පාර්ෂවාකාරයා විසින් ලියිවිල්ලකින් එසේ ඉල්ලිමක් කර සිටියොත් ලේකම්වරයා විසින් මතබේදයට හේතුවු කාරණය ගැන විභාග කොට විනිශ්චයක් දිමට සුදුසු අයෙකු එක් කරනවා ඇත.
            </p>

            <p className="indent-[10mm]">
              නීතිය පිළිබඳ වුවත් ප්‍රශ්තුත කරාණා පිළිබඳ වුවත් එකී යම් අයගේ තීරණය නොහොත් විනිශ්චය අවසාන තිරණය නොහොත් විනිශ්චය වන්නේය. මිට සම්බන්ධවු පාර්ශවකාරයින් විසින් තිරණය හෝ විනිශ්චය පිළිගත යුතුය.
            </p>

            <p className="indent-[10mm]">
              ඊට සාක්ෂියක් වශයෙන් වර්ෂ{' '}
              <strong className="font-bold underline decoration-dotted decoration-slate-800 underline-offset-[3px] px-1.5">
                {signingDateParts.year}
              </strong>{' '}
              ක් වූ{' '}
              <strong className="font-bold underline decoration-dotted decoration-slate-800 underline-offset-[3px] px-1.5">
                {signingDateParts.monthSi}
              </strong>{' '}
              මස{' '}
              <strong className="font-bold underline decoration-dotted decoration-slate-800 underline-offset-[3px] px-1.5">
                {signingDateParts.day}
              </strong>{' '}
              දින එකී කොන්ත්‍රාත්කාරයා විසිනුත් එකී{' '}
              <strong className="font-bold underline decoration-dotted decoration-slate-800 underline-offset-[3px] px-1.5">
                අනුරාධපුර
              </strong>{' '}
              මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම් විසිනුත් මේ පොරොන්දු පත්‍රයට ඔවුන්ගේ අත්සන් තබනු ලැබේ.
            </p>

            {/* Witness & Signature Grid */}
            <div className="pt-3 space-y-5 text-left">
              <p>සාක්ෂි :-</p>
              <div className="grid grid-cols-12 items-end gap-y-5">
                <div className="col-span-7 pr-4 space-y-3.5">
                  <div className="flex items-end gap-1">
                    <span>1</span>
                    <span className="flex-1 border-b border-dotted border-slate-900 h-4" />
                  </div>
                  <div className="pl-3">
                    <span className="block border-b border-dotted border-slate-900 h-4" />
                  </div>
                </div>
                <div className="col-span-5 pl-6 flex flex-col justify-end">
                  <span className="block border-b border-dotted border-slate-900 h-4" />
                </div>

                <div className="col-span-7 pr-4 space-y-3.5">
                  <div className="flex items-end gap-1">
                    <span>2</span>
                    <span className="flex-1 border-b border-dotted border-slate-900 h-4" />
                  </div>
                  <div className="pl-3">
                    <span className="block border-b border-dotted border-slate-900 h-4" />
                  </div>
                </div>
                <div className="col-span-5 pl-6">
                  <span className="block border-b border-dotted border-slate-900 h-4" />
                  <p className="text-center pt-1 text-[10px] font-medium text-slate-700">
                    කොන්ත්‍රාත්කරු
                  </p>
                  <p className="text-center font-semibold leading-snug">{contractorBaseName}</p>
                  <p className="text-center font-bold leading-snug">සභාපති / ලේකම්</p>
                </div>
              </div>

              {/* Commissioner & Municipal Council Lines */}
              <div className="pt-6 space-y-6">
                <div className="w-64">
                  <span className="block border-b border-dotted border-slate-900 h-4" />
                  <p className="text-center pt-1 font-medium">{commissionerPosition}</p>
                </div>
                <div className="grid grid-cols-2 gap-8">
                  <div className="flex items-end gap-1.5">
                    <span className="flex-1 border-b border-dotted border-slate-900 h-4" />
                    <span className="whitespace-nowrap">මහා නගර සභාව</span>
                  </div>
                  <div className="flex items-end gap-1.5">
                    <span className="flex-1 border-b border-dotted border-slate-900 h-4" />
                    <span className="whitespace-nowrap">මහා නගර සභාව</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Work Description Definition */}
            <div className="pt-4 pl-8 space-y-1 text-left">
              <p>මෙහි සඳහන් කරන ලද "වැඩ විස්තර" යන්න.</p>
              <p className="pl-8">(අ) මිට යා කොට ඇති ප්ලෑන්</p>
              <p className="pl-8">(ආ) පහත් දැක්වෙන් වැඩ විස්කර හා රේට් ගණන් පිළිබඳ උප ලේඛන</p>
              <p className="pl-8">
                (ඇ) පොරොන්දු පත්‍රය ඇතුලේ සාමාන්‍යයෙන් දක්වා නොමැත, මේ කර්මාන්තයට පමණක් අදාල පහත දැක්වෙන විශේෂ කොන්දේසිද යන මේවායින් සමත්විත වන්නේය.
              </p>
            </div>

            {/* Office Use & Completion Certificate */}
            <div className="pt-4 space-y-2.5">
              <p className="font-bold underline text-left text-[12px]">කාර්යාලයිය ප්‍රයෝජනය සඳහා</p>
              <p className="font-bold underline text-center text-[12.5px]">
                සම්පුර්ණ කිරිමේ සහතිකයයි.
              </p>

              <div className="pt-1.5">
                <p className="text-right leading-relaxed border-b border-dotted border-slate-900 pb-0.5">
                  <span className="font-semibold">{projectName}</span> කර්මාන්තය
                </p>
                <p className="pt-1.5">
                  20 ............................................................................ වැනි දින, මහා නගර සභාවේ කාර්මික නිලධාරි (සිවිල්) තැන, කොන්ත්‍රාත්කාර සහ පහත අත්සන් කරනු ලබන, මහා නගර සභා නියෝජිතයින්ද සමඟ පරික්ෂා කරන ලද බවත්, මෙම ගිවිසුම් පත්‍රයේ සදහන් වැඩ විස්තර සහ සැලසුම් නියමයන්ට අනුකුලව එම කර්මාන්තය නිසියාකාරව සම්පුර්ණ කර ඇති බවත්, මෙයින් සහතික කරමු.
                </p>
              </div>

              <div className="pt-5 flex justify-between items-baseline text-[11px]">
                <span className="pl-12">කාර්මික නිලධාරි (සිවිල්)</span>
                <span className="pr-2">මහා නගර සභාවේ නගරාධිපති/ නාගරික කොමසාරිස් හා ලේකම්</span>
              </div>

              <div className="pt-4 grid grid-cols-12 items-start gap-4 text-[11px]">
                <div className="col-span-6 space-y-2.5 pt-2">
                  <div className="flex items-end gap-1.5">
                    <span className="whitespace-nowrap">නියෝජිත :- 1.</span>
                    <span className="flex-1 border-b border-dotted border-slate-900 h-4" />
                  </div>
                  <div className="flex items-end gap-1.5">
                    <span className="whitespace-nowrap">නියෝජිත :- 2.</span>
                    <span className="flex-1 border-b border-dotted border-slate-900 h-4" />
                  </div>
                </div>
                <div className="col-span-6 border border-slate-900 px-3 py-2 space-y-2">
                  <div className="flex items-end gap-1.5">
                    <span className="whitespace-nowrap">කොන්ත්‍රාතුව සඳහා ගෙවු මුදල රු</span>
                    <span className="flex-1 border-b border-dotted border-slate-900 h-4" />
                  </div>
                  <div className="flex items-end gap-1.5">
                    <span className="whitespace-nowrap">වවුචර් අංකය</span>
                    <span className="flex-1 border-b border-dotted border-slate-900 h-4" />
                  </div>
                  <div className="flex items-end gap-1.5">
                    <span className="whitespace-nowrap">ලිපිකරුගේ කෙටි අත්සන</span>
                    <span className="flex-1 border-b border-dotted border-slate-900 h-4" />
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div className={footerClassName}>6</div>
        </AgreementPageSheet>
      </div>
    </div>
  );
}
