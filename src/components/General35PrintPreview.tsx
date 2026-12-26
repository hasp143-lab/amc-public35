import { ArrowLeft, Download, ExternalLink, Eye, FileText, Info, Printer, ShieldAlert, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import general35PdfUrl from '../assets/forms/general35.pdf';
import general35Page1Img from '../assets/forms/general35_p1.png';
import general35Page2Img from '../assets/forms/general35_p2.png';
import { TranslationStrings } from '../i18n/translations';
import { UserRole } from '../config/authConfig';
import { AgreementRecord } from '../types/agreement';
import { ContractedProject, ExpenditureHead } from '../types/budget';
import { General35LayoutConfig, Language, VoucherRecord } from '../types/voucher';
import { resolveVoucherExpenseDescriptionHead } from '../utils/agreementVoucherIntegration';
import {
  calculateBasisPoints,
  calculateVoucherFinancials,
  formatCents,
  parseLkrInputToCents,
  splitCentsForVoucherColumns,
  SSCL_BASIS_POINTS,
  VAT_BASIS_POINTS,
} from '../utils/currency';
import { centsToEnglishRupeesAndCentsParts } from '../utils/englishNumberToWords';
import { buildPagesPdfBlob, exportVoucherPagesToPdf } from '../utils/pdfExport';
import {
  computePrintTaxDisplayFlags,
  PrintTaxDisplayMode,
  readStoredTaxDisplayMode,
  saveStoredTaxDisplayMode,
} from '../utils/printTaxDisplay';
import { centsToSinhalaRupeesAndCentsParts } from '../utils/sinhalaNumberToWords';

interface General35PrintPreviewProps {
  voucher: VoucherRecord;
  layoutConfig: General35LayoutConfig;
  heads?: ExpenditureHead[];
  contracts?: ContractedProject[];
  agreements?: AgreementRecord[];
  lang: Language;
  t: TranslationStrings;
  userRole?: UserRole;
  onBackToEditor: () => void;
  onBackToRegistry?: () => void;
}

type SideFilter = 'both' | 'front' | 'reverse';

function splitTextAcrossBlanks(text: string, maxCharsLine1: number): [string, string] {
  const cleaned = text.trim().replace(/\s+/g, ' ');
  if (cleaned.length <= maxCharsLine1) {
    return [cleaned, ''];
  }
  const slice = cleaned.slice(0, maxCharsLine1 + 1);
  const lastSpace = slice.lastIndexOf(' ');
  if (lastSpace > 4) {
    return [cleaned.slice(0, lastSpace).trim(), cleaned.slice(lastSpace + 1).trim()];
  }
  return [cleaned.slice(0, maxCharsLine1).trim(), cleaned.slice(maxCharsLine1).trim()];
}

export function General35PrintPreview({
  voucher,
  layoutConfig,
  heads = [],
  contracts = [],
  agreements = [],
  lang,
  t,
  userRole = 'admin',
  onBackToEditor,
  onBackToRegistry,
}: General35PrintPreviewProps) {
  const isOfficer = userRole === 'officer';
  const [sideFilter, setSideFilter] = useState<SideFilter>('both');
  const [taxDisplayMode, setTaxDisplayMode] = useState<PrintTaxDisplayMode>(() =>
    readStoredTaxDisplayMode()
  );
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [printBlockedAlert, setPrintBlockedAlert] = useState(false);
  const [preparingPrintFallback, setPreparingPrintFallback] = useState(false);
  const [printFallbackUrl, setPrintFallbackUrl] = useState<string | null>(null);
  const [printNotice, setPrintNotice] = useState<string | null>(null);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    return () => {
      if (printFallbackUrl) {
        URL.revokeObjectURL(printFallbackUrl);
      }
    };
  }, [printFallbackUrl]);

  useEffect(() => {
    setPrintNotice(null);
    setPrintFallbackUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, [taxDisplayMode, sideFilter, voucher.id, voucher.updatedAt]);

  const handleTaxDisplayModeChange = (mode: PrintTaxDisplayMode) => {
    setTaxDisplayMode(mode);
    saveStoredTaxDisplayMode(mode);
  };

  useEffect(() => {
    if (!isOfficer) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        e.stopPropagation();
        setPrintBlockedAlert(true);
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOfficer]);

  const singleSheetRef = useRef<HTMLDivElement | null>(null);

  const calc = useMemo(() => calculateVoucherFinancials(voucher, lang), [voucher, lang]);

  const fontClass =
    layoutConfig.printFontStyle === 'serif' ? 'font-sinhala-serif' : 'font-sinhala-sans';

  const safePdfFileName = `${(voucher.projectNumber || voucher.voucherNumber || 'General35').replace(/[^a-zA-Z0-9_-]/g, '_')}_General35.pdf`;

  const iframeBlockedPrintNotice =
    lang === 'si'
      ? 'මෙම Preview කවුළුව තුළ Browser Print Dialog අවහිර කර ඇති බැවින් මුද්‍රණයට සූදානම් A4 PDF ලියවිල්ල සකසන ලදී. පහත බොත්තමෙන් නව ටැබයකින් විවෘත කර මුද්‍රණය (Ctrl+P) කරන්න හෝ PDF බාගන්න.'
      : 'The embedded preview frame blocked the native Print Dialog. A print-ready A4 PDF has been prepared below — open it in a new tab to print (Ctrl+P) or download it.';

  const preparePrintFallbackPdf = async (sheetEl: HTMLDivElement) => {
    setPreparingPrintFallback(true);
    setExportError(null);
    try {
      const blob = await buildPagesPdfBlob([sheetEl], { autoPrint: true });
      const nextUrl = URL.createObjectURL(blob);
      setPrintFallbackUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return nextUrl;
      });
      setPrintNotice(iframeBlockedPrintNotice);
    } catch (err) {
      setExportError(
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
    if (!singleSheetRef.current) return;
    setExportError(null);

    const sheetEl = singleSheetRef.current;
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
      // Blocked or disallowed in embedded context; handled below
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
          void preparePrintFallbackPdf(sheetEl);
        }
      }
    }, 300);
  };

  const handleExportPdf = async () => {
    setExportError(null);
    setIsExporting(true);
    try {
      const elements: HTMLElement[] = [];
      if (singleSheetRef.current) {
        elements.push(singleSheetRef.current);
      }
      await exportVoucherPagesToPdf(elements, safePdfFileName);
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : lang === 'si'
            ? 'PDF සැකසීමේදී දෝෂයක් ඇතිවිය.'
            : 'Failed to export PDF.'
      );
    } finally {
      setIsExporting(false);
    }
  };

  const grossCols = splitCentsForVoucherColumns(calc.grossCents);
  const ssclCols = splitCentsForVoucherColumns(calc.ssclCents);
  const vatCols = splitCentsForVoucherColumns(calc.vatCents);

  const frontTotalCents = Math.max(0, calc.grossWithTaxesCents);
  const frontTotalCols = splitCentsForVoucherColumns(frontTotalCents);

  const safeNetCents = Math.max(0, calc.netPayableCents);
  const netCols = splitCentsForVoucherColumns(safeNetCents);

  const frontSiParts = useMemo(
    () => centsToSinhalaRupeesAndCentsParts(frontTotalCents),
    [frontTotalCents]
  );
  const frontEnParts = useMemo(
    () => centsToEnglishRupeesAndCentsParts(frontTotalCents),
    [frontTotalCents]
  );

  const siParts = useMemo(() => centsToSinhalaRupeesAndCentsParts(safeNetCents), [safeNetCents]);
  const enParts = useMemo(() => centsToEnglishRupeesAndCentsParts(safeNetCents), [safeNetCents]);

  const [frontSiLine1, frontSiLine2] = useMemo(
    () => splitTextAcrossBlanks(frontSiParts.rupeesWords, 18),
    [frontSiParts.rupeesWords]
  );
  const [frontEnLine1, frontEnLine2] = useMemo(
    () => splitTextAcrossBlanks(frontEnParts.rupeesWords, 64),
    [frontEnParts.rupeesWords]
  );
  const [revSiLine1, revSiLine2] = useMemo(
    () => splitTextAcrossBlanks(siParts.rupeesWords, 40),
    [siParts.rupeesWords]
  );

  const yearTwoDigits = useMemo(() => {
    const m = /^(\d{4})/.exec(voucher.voucherDate || '');
    return m ? m[1].slice(2) : '';
  }, [voucher.voucherDate]);

  const stationText = useMemo(() => {
    const rawStation = (voucher.station || '').trim();
    if (
      !rawStation ||
      rawStation === 'මහ නගර සභාව' ||
      rawStation === 'මහා නගර සභාව' ||
      rawStation === 'මහ නගර සභාව — මහ නගර සභාව' ||
      rawStation === 'ගිණුම් හා මුදල් අංශය' ||
      rawStation === 'අනුරාධපුර (Anuradhapura)' ||
      rawStation === 'අනුරාධපුර (Anuradhapura) — මහ නගර සභාව'
    ) {
      return 'අනුරාධපුර මහා නගර සභාව';
    }
    return rawStation;
  }, [voucher.station]);

  // Expense Description (වැය විස්තරය / වියදම් විස්තරය / Debit Particulars):
  // Displays the linked Expenditure Head (never Project Name or Project Number).
  const expenseDescriptionText = useMemo(() => {
    return resolveVoucherExpenseDescriptionHead(voucher, heads, contracts, agreements);
  }, [
    voucher.expenditureHeadId,
    voucher.contractId,
    voucher.projectNumber,
    voucher.voteHead,
    voucher.objectCode,
    heads,
    contracts,
    agreements,
  ]);

  const authorityRefText = useMemo(() => {
    return [voucher.projectNumber, voucher.warrantRef].filter(Boolean).join('\n');
  }, [voucher.projectNumber, voucher.warrantRef]);

  const authorityNoText = useMemo(() => {
    return [voucher.voteHead, voucher.projectNumber].filter(Boolean).join(' / ');
  }, [voucher.voteHead, voucher.projectNumber]);

  const mainParticularsItem = useMemo(
    () => (voucher.lineItems ?? []).find((li) => li.isMainParticulars),
    [voucher.lineItems]
  );

  const mainParticularsEntry = useMemo(() => {
    if (!mainParticularsItem) return null;
    const parsed = parseLkrInputToCents(mainParticularsItem.amountInput ?? '', true);
    const amountCents = parsed.valid && !parsed.isEmpty ? parsed.cents : 0;
    const hasAmount = parsed.valid && !parsed.isEmpty && amountCents > 0;
    if (!hasAmount) return null;
    const itemTaxable = !mainParticularsItem.isTaxExempt;
    const ssclCents =
      itemTaxable && voucher.enableSscl
        ? calculateBasisPoints(amountCents, SSCL_BASIS_POINTS)
        : 0;
    const vatBasisCents =
      voucher.taxBasis === 'vat_on_gross_plus_sscl' ? amountCents + ssclCents : amountCents;
    const vatCents =
      itemTaxable && voucher.enableVat
        ? calculateBasisPoints(vatBasisCents, VAT_BASIS_POINTS)
        : 0;
    return {
      item: mainParticularsItem,
      hasAmount,
      itemTaxable,
      amountCents,
      ssclBasisCents: itemTaxable ? amountCents : 0,
      vatBasisCents: itemTaxable ? vatBasisCents : 0,
      ssclCents,
      vatCents,
      amountCols: splitCentsForVoucherColumns(amountCents),
      ssclCols: splitCentsForVoucherColumns(ssclCents),
      vatCols: splitCentsForVoucherColumns(vatCents),
    };
  }, [mainParticularsItem, voucher.enableSscl, voucher.enableVat, voucher.taxBasis]);

  const validLineItems = useMemo(
    () =>
      (voucher.lineItems ?? []).filter(
        (li) =>
          !li.isMainParticulars &&
          ((li.description ?? '').trim() || (li.amountInput ?? '').trim())
      ),
    [voucher.lineItems]
  );

  const itemizedEntries = useMemo(() => {
    return validLineItems.map((li) => {
      const parsed = parseLkrInputToCents(li.amountInput ?? '', true);
      const amountCents = parsed.valid && !parsed.isEmpty ? parsed.cents : 0;
      const hasAmount = parsed.valid && !parsed.isEmpty && amountCents > 0;
      const itemTaxable = hasAmount && !li.isTaxExempt;
      const ssclCents =
        itemTaxable && voucher.enableSscl
          ? calculateBasisPoints(amountCents, SSCL_BASIS_POINTS)
          : 0;
      const vatBasisCents =
        voucher.taxBasis === 'vat_on_gross_plus_sscl' ? amountCents + ssclCents : amountCents;
      const vatCents =
        itemTaxable && voucher.enableVat
          ? calculateBasisPoints(vatBasisCents, VAT_BASIS_POINTS)
          : 0;
      return {
        item: li,
        hasAmount,
        itemTaxable,
        amountCents,
        ssclBasisCents: itemTaxable ? amountCents : 0,
        vatBasisCents: itemTaxable ? vatBasisCents : 0,
        ssclCents,
        vatCents,
        amountCols: splitCentsForVoucherColumns(amountCents),
        ssclCols: splitCentsForVoucherColumns(ssclCents),
        vatCols: splitCentsForVoucherColumns(vatCents),
      };
    });
  }, [validLineItems, voucher.enableSscl, voucher.enableVat, voucher.taxBasis]);

  const hasSubItemAmounts = useMemo(
    () => itemizedEntries.some((entry) => entry.hasAmount),
    [itemizedEntries]
  );

  const hasMainParticularsAmount = Boolean(mainParticularsEntry?.hasAmount);
  const hasAnyItemizedAmounts = hasMainParticularsAmount || hasSubItemAmounts;

  const itemizedSumCents = useMemo(
    () =>
      (mainParticularsEntry?.amountCents ?? 0) +
      itemizedEntries.reduce((sum, entry) => sum + entry.amountCents, 0),
    [mainParticularsEntry, itemizedEntries]
  );

  const { showInlinePerItemTax, showSummarySsclRow, showSummaryVatRow } =
    computePrintTaxDisplayFlags({
      taxDisplayMode,
      enableSscl: voucher.enableSscl,
      enableVat: voucher.enableVat,
      ssclCents: calc.ssclCents,
      vatCents: calc.vatCents,
    });
  const showLowerSummary =
    (hasAnyItemizedAmounts && itemizedSumCents !== calc.grossCents) ||
    showSummarySsclRow ||
    showSummaryVatRow;

  const reversePayeeName = useMemo(() => {
    return (
      (voucher.payeeReceiptName || voucher.contractorName || '').trim() ||
      (lang === 'si' ? 'ගෙවීම් ලබන්නා' : 'Payee')
    );
  }, [voucher.payeeReceiptName, voucher.contractorName, lang]);

  const showOfficialTemplate = layoutConfig.showFormBorders;

  const renderPage1 = () => (
    <div
      style={{
        width: '210mm',
        height: '297mm',
        minHeight: '297mm',
        position: 'relative',
        overflow: 'hidden',
        backgroundColor: '#ffffff',
        color: '#000000',
      }}
      className={fontClass}
    >
      {showOfficialTemplate && (
        <img
          src={general35Page1Img}
          alt="Official Sri Lanka Form General 35 Front Page"
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'fill',
            pointerEvents: 'none',
            userSelect: 'none',
          }}
        />
      )}

      {/* Voucher No. — intentionally kept completely blank (assigned by Accounts Division) */}
      <div
        data-testid="general35-voucher-number"
        style={{
          position: 'absolute',
          top: '26.20%',
          left: '59.55%',
          width: '14.65%',
          height: '2.10%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '0 2px',
          textAlign: 'center',
        }}
        className="font-mono-tabular font-bold leading-none text-[#000000]"
      />

      {/* Cheque No. */}
      <div
        style={{
          position: 'absolute',
          top: '29.40%',
          left: '59.55%',
          width: '14.65%',
          height: '2.08%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '0 2px',
          textAlign: 'center',
        }}
        className="font-mono-tabular leading-none text-[#000000]"
      >
        <span
          style={{
            fontSize: (voucher.chequeNumber || '').length > 14 ? '8.5px' : '10px',
            fontWeight: 700,
          }}
        >
          {voucher.chequeNumber}
        </span>
        {voucher.chequeDate && (
          <span style={{ fontSize: '7px', marginTop: '1px', color: '#1e293b' }}>
            {voucher.chequeDate}
          </span>
        )}
      </div>

      {/* Station */}
      <div
        data-testid="general35-station"
        style={{
          position: 'absolute',
          top: '31.95%',
          left: '26.20%',
          width: '47.20%',
          height: '1.78%',
          display: 'flex',
          alignItems: 'flex-end',
          fontSize: '9px',
          lineHeight: 1.05,
          fontWeight: 600,
          overflow: 'hidden',
          whiteSpace: 'nowrap',
          textOverflow: 'ellipsis',
        }}
      >
        {stationText}
      </div>

      {/* Expense Description (වැය විස්තරය / Debit Particulars) */}
      <div
        data-testid="general35-expense-description"
        style={{
          position: 'absolute',
          top: '33.72%',
          left: '35.50%',
          width: '38.15%',
          height: '1.76%',
          display: 'flex',
          alignItems: 'flex-end',
          fontSize:
            expenseDescriptionText.length > 90
              ? '7.5px'
              : expenseDescriptionText.length > 70
              ? '8.25px'
              : expenseDescriptionText.length > 45
              ? '9px'
              : '10px',
          lineHeight: 1.05,
          fontWeight: 600,
          overflow: 'hidden',
          whiteSpace: 'nowrap',
          textOverflow: 'ellipsis',
        }}
        title={expenseDescriptionText}
      >
        {expenseDescriptionText}
      </div>

      {/* PAYABLE TO */}
      <div
        style={{
          position: 'absolute',
          top: '35.55%',
          left: '19.60%',
          width: '37.00%',
          height: '1.80%',
          display: 'flex',
          alignItems: 'flex-end',
          fontSize: (voucher.contractorName || '').length > 48 ? '8px' : '9px',
          lineHeight: 1.05,
          fontWeight: 700,
          overflow: 'hidden',
          whiteSpace: 'nowrap',
          textOverflow: 'ellipsis',
        }}
        title={voucher.contractorName}
      >
        {voucher.contractorName}
      </div>

      {/* Main 5-Column Ruled Table Body */}
      <div
        style={{
          position: 'absolute',
          top: '44.85%',
          left: '12.10%',
          width: '69.38%',
          height: '9.65%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
        }}
      >
        <div
          style={{
            flex: '1 1 auto',
            minHeight: 0,
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            gap: '2px',
          }}
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '11.69% 50.12% 13.61% 18.72% 5.87%',
              alignItems: 'start',
            }}
          >
            <div
              style={{
                padding: '2.5px 4px',
                fontSize: '8.5px',
                lineHeight: 1.2,
              }}
              className="font-mono-tabular"
            >
              <div>{voucher.voucherDate}</div>
            </div>

            <div
              style={{
                padding: '2.5px 5px',
                fontSize: '8px',
                lineHeight: 1.2,
                overflow: 'hidden',
              }}
            >
              <div
                data-testid="general35-particulars"
                className="whitespace-pre-wrap break-words"
              >
                {voucher.paymentParticulars}
              </div>

              {(voucher.contractorAddress ||
                voucher.contractorRegOrNic ||
                voucher.contractorVatReg) && (
                <div
                  style={{
                    fontSize: '7px',
                    lineHeight: 1.15,
                    color: '#1e293b',
                    marginTop: '2px',
                  }}
                >
                  {[
                    voucher.contractorAddress,
                    voucher.contractorRegOrNic ? `Reg/NIC: ${voucher.contractorRegOrNic}` : '',
                    voucher.contractorVatReg ? `VAT: ${voucher.contractorVatReg}` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              )}

              {!hasSubItemAmounts && validLineItems.length > 0 && (
                <div
                  style={{
                    marginTop: '2px',
                    paddingTop: '1px',
                    borderTop: '0.5px dashed #94a3b8',
                    fontSize: '7px',
                    lineHeight: 1.15,
                  }}
                >
                  {validLineItems.map((li) => (
                    <div key={li.id} className="truncate">
                      {li.dateOrRef ? `${li.dateOrRef}: ` : ''}
                      {li.description}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {mainParticularsEntry ? (
              <div
                style={{
                  gridColumn: '3 / 6',
                  paddingTop: '2.5px',
                  fontSize: '8px',
                  lineHeight: 1.2,
                }}
              >
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '35.63% 49.00% 15.37%',
                    alignItems: 'baseline',
                    fontSize: '9.5px',
                  }}
                >
                  <div />
                  <div
                    style={{ padding: '0 5px', textAlign: 'right', fontWeight: 700 }}
                    className="font-mono-tabular"
                  >
                    {mainParticularsEntry.amountCols.rupees}
                  </div>
                  <div
                    style={{ padding: '0 4px', textAlign: 'right', fontWeight: 700 }}
                    className="font-mono-tabular"
                  >
                    {mainParticularsEntry.amountCols.cents}
                  </div>
                </div>

                {showInlinePerItemTax &&
                  voucher.enableSscl &&
                  mainParticularsEntry.itemTaxable && (
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '35.63% 49.00% 15.37%',
                        alignItems: 'baseline',
                        fontSize: '8.25px',
                      }}
                      title={`SSCL (Basis: ${formatCents(mainParticularsEntry.ssclBasisCents)})`}
                    >
                      <div
                        style={{ padding: '0.5px 4px', textAlign: 'right' }}
                        className="font-mono-tabular"
                      >
                        SSCL 2.5%
                      </div>
                      <div
                        style={{ padding: '0.5px 5px', textAlign: 'right', fontWeight: 600 }}
                        className="font-mono-tabular"
                      >
                        {mainParticularsEntry.ssclCols.rupees}
                      </div>
                      <div
                        style={{ padding: '0.5px 4px', textAlign: 'right', fontWeight: 600 }}
                        className="font-mono-tabular"
                      >
                        {mainParticularsEntry.ssclCols.cents}
                      </div>
                    </div>
                  )}

                {showInlinePerItemTax &&
                  voucher.enableVat &&
                  mainParticularsEntry.itemTaxable && (
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '35.63% 49.00% 15.37%',
                        alignItems: 'baseline',
                        fontSize: '8.25px',
                      }}
                      title={`VAT (Basis: ${formatCents(mainParticularsEntry.vatBasisCents)})`}
                    >
                      <div
                        style={{ padding: '0.5px 4px', textAlign: 'right' }}
                        className="font-mono-tabular"
                      >
                        VAT 18%
                      </div>
                      <div
                        style={{ padding: '0.5px 5px', textAlign: 'right', fontWeight: 600 }}
                        className="font-mono-tabular"
                      >
                        {mainParticularsEntry.vatCols.rupees}
                      </div>
                      <div
                        style={{ padding: '0.5px 4px', textAlign: 'right', fontWeight: 600 }}
                        className="font-mono-tabular"
                      >
                        {mainParticularsEntry.vatCols.cents}
                      </div>
                    </div>
                  )}
              </div>
            ) : !hasSubItemAmounts ? (
              <div
                style={{
                  gridColumn: '3 / 6',
                  paddingTop: '2.5px',
                  fontSize: '8px',
                  lineHeight: 1.2,
                }}
              >
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '35.63% 49.00% 15.37%',
                    alignItems: 'baseline',
                    fontSize: '9.5px',
                  }}
                >
                  <div />
                  <div
                    style={{ padding: '0 5px', textAlign: 'right', fontWeight: 700 }}
                    className="font-mono-tabular"
                  >
                    {grossCols.rupees}
                  </div>
                  <div
                    style={{ padding: '0 4px', textAlign: 'right', fontWeight: 700 }}
                    className="font-mono-tabular"
                  >
                    {grossCols.cents}
                  </div>
                </div>

                {showInlinePerItemTax && voucher.enableSscl && (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '35.63% 49.00% 15.37%',
                      alignItems: 'baseline',
                      fontSize: '8.25px',
                    }}
                    title={`SSCL (Basis: ${formatCents(calc.ssclBasisCents)})`}
                  >
                    <div
                      style={{ padding: '0.5px 4px', textAlign: 'right' }}
                      className="font-mono-tabular"
                    >
                      SSCL 2.5%
                    </div>
                    <div
                      style={{ padding: '0.5px 5px', textAlign: 'right', fontWeight: 600 }}
                      className="font-mono-tabular"
                    >
                      {ssclCols.rupees}
                    </div>
                    <div
                      style={{ padding: '0.5px 4px', textAlign: 'right', fontWeight: 600 }}
                      className="font-mono-tabular"
                    >
                      {ssclCols.cents}
                    </div>
                  </div>
                )}

                {showInlinePerItemTax && voucher.enableVat && (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '35.63% 49.00% 15.37%',
                      alignItems: 'baseline',
                      fontSize: '8.25px',
                    }}
                    title={`VAT (Basis: ${formatCents(calc.vatBasisCents)})`}
                  >
                    <div
                      style={{ padding: '0.5px 4px', textAlign: 'right' }}
                      className="font-mono-tabular"
                    >
                      VAT 18%
                    </div>
                    <div
                      style={{ padding: '0.5px 5px', textAlign: 'right', fontWeight: 600 }}
                      className="font-mono-tabular"
                    >
                      {vatCols.rupees}
                    </div>
                    <div
                      style={{ padding: '0.5px 4px', textAlign: 'right', fontWeight: 600 }}
                      className="font-mono-tabular"
                    >
                      {vatCols.cents}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div style={{ gridColumn: '3 / 6' }} />
            )}
          </div>

          {hasSubItemAmounts &&
            itemizedEntries.map((entry) => (
              <div
                key={entry.item.id}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '11.69% 50.12% 13.61% 18.72% 5.87%',
                  alignItems: 'start',
                  fontSize: '7.5px',
                  lineHeight: 1.18,
                  borderTop: '0.5px dashed #cbd5e1',
                  paddingTop: '1px',
                }}
              >
                <div
                  style={{ padding: '0.5px 4px', color: '#334155' }}
                  className="font-mono-tabular truncate"
                  title={entry.item.dateOrRef}
                >
                  {entry.item.dateOrRef}
                </div>
                <div style={{ padding: '0.5px 5px' }} className="break-words">
                  {entry.item.description}
                </div>
                <div style={{ gridColumn: '3 / 6' }}>
                  {entry.hasAmount && (
                    <>
                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: '35.63% 49.00% 15.37%',
                          alignItems: 'baseline',
                          fontSize: '9.25px',
                        }}
                      >
                        <div />
                        <div
                          style={{ padding: '0 5px', textAlign: 'right', fontWeight: 700 }}
                          className="font-mono-tabular"
                        >
                          {entry.amountCols.rupees}
                        </div>
                        <div
                          style={{ padding: '0 4px', textAlign: 'right', fontWeight: 700 }}
                          className="font-mono-tabular"
                        >
                          {entry.amountCols.cents}
                        </div>
                      </div>
                      {showInlinePerItemTax &&
                        voucher.enableSscl &&
                        entry.itemTaxable && (
                          <div
                            style={{
                              display: 'grid',
                              gridTemplateColumns: '35.63% 49.00% 15.37%',
                              alignItems: 'baseline',
                              fontSize: '8px',
                            }}
                            title={`SSCL (Basis: ${formatCents(entry.ssclBasisCents)})`}
                          >
                            <div
                              style={{ padding: '0.5px 4px', textAlign: 'right' }}
                              className="font-mono-tabular"
                            >
                              SSCL 2.5%
                            </div>
                            <div
                              style={{ padding: '0.5px 5px', textAlign: 'right', fontWeight: 600 }}
                              className="font-mono-tabular"
                            >
                              {entry.ssclCols.rupees}
                            </div>
                            <div
                              style={{ padding: '0.5px 4px', textAlign: 'right', fontWeight: 600 }}
                              className="font-mono-tabular"
                            >
                              {entry.ssclCols.cents}
                            </div>
                          </div>
                        )}
                      {showInlinePerItemTax &&
                        voucher.enableVat &&
                        entry.itemTaxable && (
                          <div
                            style={{
                              display: 'grid',
                              gridTemplateColumns: '35.63% 49.00% 15.37%',
                              alignItems: 'baseline',
                              fontSize: '8px',
                            }}
                            title={`VAT (Basis: ${formatCents(entry.vatBasisCents)})`}
                          >
                            <div
                              style={{ padding: '0.5px 4px', textAlign: 'right' }}
                              className="font-mono-tabular"
                            >
                              VAT 18%
                            </div>
                            <div
                              style={{ padding: '0.5px 5px', textAlign: 'right', fontWeight: 600 }}
                              className="font-mono-tabular"
                            >
                              {entry.vatCols.rupees}
                            </div>
                            <div
                              style={{ padding: '0.5px 4px', textAlign: 'right', fontWeight: 600 }}
                              className="font-mono-tabular"
                            >
                              {entry.vatCols.cents}
                            </div>
                          </div>
                        )}
                    </>
                  )}
                </div>
              </div>
            ))}
        </div>

        {showLowerSummary && (
          <div
            style={{
              fontSize: '7.5px',
              lineHeight: 1.18,
              borderTop: '0.75px dotted #64748b',
              paddingTop: '1.5px',
              flexShrink: 0,
            }}
          >
            {hasAnyItemizedAmounts && itemizedSumCents !== calc.grossCents && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '11.69% 50.12% 13.61% 18.72% 5.87%',
                  alignItems: 'baseline',
                  fontSize: '9.25px',
                }}
              >
                <div />
                <div style={{ padding: '0.5px 5px', fontWeight: 600, fontSize: '8px' }}>
                  දළ මුදල / Gross Amount
                </div>
                <div />
                <div
                  style={{ padding: '0.5px 5px', textAlign: 'right', fontWeight: 700 }}
                  className="font-mono-tabular"
                >
                  {grossCols.rupees}
                </div>
                <div
                  style={{ padding: '0.5px 4px', textAlign: 'right', fontWeight: 700 }}
                  className="font-mono-tabular"
                >
                  {grossCols.cents}
                </div>
              </div>
            )}

            {showSummarySsclRow && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '11.69% 50.12% 13.61% 18.72% 5.87%',
                  alignItems: 'baseline',
                  fontSize: '8.25px',
                }}
                title={`SSCL (Basis: ${formatCents(calc.ssclBasisCents)})`}
              >
                <div />
                <div style={{ padding: '0.5px 5px', textAlign: 'right', fontWeight: 600 }}>
                  {layoutConfig.printLanguage === 'en'
                    ? 'SSCL 2.5% (Total)'
                    : 'SSCL 2.5% (එකතුව)'}
                </div>
                <div />
                <div
                  style={{ padding: '0.5px 5px', textAlign: 'right', fontWeight: 600 }}
                  className="font-mono-tabular"
                >
                  {ssclCols.rupees}
                </div>
                <div
                  style={{ padding: '0.5px 4px', textAlign: 'right', fontWeight: 600 }}
                  className="font-mono-tabular"
                >
                  {ssclCols.cents}
                </div>
              </div>
            )}

            {showSummaryVatRow && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '11.69% 50.12% 13.61% 18.72% 5.87%',
                  alignItems: 'baseline',
                  fontSize: '8.25px',
                }}
                title={`VAT (Basis: ${formatCents(calc.vatBasisCents)})`}
              >
                <div />
                <div style={{ padding: '0.5px 5px', textAlign: 'right', fontWeight: 600 }}>
                  {layoutConfig.printLanguage === 'en'
                    ? 'VAT 18% (Total)'
                    : 'VAT 18% (එකතුව)'}
                </div>
                <div />
                <div
                  style={{ padding: '0.5px 5px', textAlign: 'right', fontWeight: 600 }}
                  className="font-mono-tabular"
                >
                  {vatCols.rupees}
                </div>
                <div
                  style={{ padding: '0.5px 4px', textAlign: 'right', fontWeight: 600 }}
                  className="font-mono-tabular"
                >
                  {vatCols.cents}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {authorityRefText && (
        <div
          style={{
            position: 'absolute',
            top: '54.70%',
            left: '45.80%',
            width: '8.95%',
            height: '2.65%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            textAlign: 'right',
            fontSize: '7.5px',
            lineHeight: 1.15,
            fontWeight: 600,
            paddingRight: '3px',
            whiteSpace: 'pre-line',
          }}
          className="font-mono-tabular"
        >
          {authorityRefText}
        </div>
      )}

      {/* Total Amount Rs. */}
      <div
        style={{
          position: 'absolute',
          top: '57.70%',
          left: '64.55%',
          width: '12.75%',
          height: '3.80%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-end',
          paddingRight: '6px',
          fontSize: '11.5px',
          fontWeight: 700,
        }}
        className="font-mono-tabular"
      >
        {frontTotalCols.rupees}
      </div>

      {/* Total Amount cts. */}
      <div
        style={{
          position: 'absolute',
          top: '57.70%',
          left: '77.50%',
          width: '3.88%',
          height: '3.80%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: '11.5px',
          fontWeight: 700,
        }}
        className="font-mono-tabular"
      >
        {frontTotalCols.cents}
      </div>

      {/* Front Certification — Sinhala Rupees */}
      <div
        style={{
          position: 'absolute',
          top: '62.20%',
          left: '62.10%',
          width: '19.40%',
          height: '1.45%',
          display: 'flex',
          alignItems: 'flex-end',
          fontSize: frontSiLine1.length > 17 ? '7.5px' : '8.5px',
          lineHeight: 1,
          fontWeight: 600,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
        }}
      >
        {frontSiLine1}
      </div>

      {frontSiLine2 && (
        <div
          style={{
            position: 'absolute',
            top: '63.95%',
            left: '12.60%',
            width: '66.50%',
            height: '1.25%',
            display: 'flex',
            alignItems: 'flex-end',
            fontSize: frontSiLine2.length > 75 ? '7.5px' : '8.5px',
            lineHeight: 1,
            fontWeight: 600,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
          }}
        >
          {frontSiLine2}
        </div>
      )}

      {/* Front Certification — Sinhala Cents */}
      <div
        style={{
          position: 'absolute',
          top: '65.45%',
          left: '14.80%',
          width: '13.00%',
          height: '1.40%',
          display: 'flex',
          alignItems: 'flex-end',
          fontSize: '8.5px',
          lineHeight: 1,
          fontWeight: 600,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
        }}
      >
        {frontSiParts.centsWords} ({frontSiParts.centsPadded})
      </div>

      {/* Front Certification — Tamil Rupees & Cents */}
      <div
        style={{
          position: 'absolute',
          top: '70.25%',
          left: '62.80%',
          width: '18.60%',
          height: '1.25%',
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'center',
          fontSize: '8.5px',
          lineHeight: 1,
          fontWeight: 600,
        }}
        className="font-mono-tabular"
      >
        {frontTotalCols.rupees}/=
      </div>
      <div
        style={{
          position: 'absolute',
          top: '71.95%',
          left: '42.50%',
          width: '20.80%',
          height: '1.28%',
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'center',
          fontSize: '8.5px',
          lineHeight: 1,
          fontWeight: 600,
        }}
        className="font-mono-tabular"
      >
        {frontTotalCols.cents}
      </div>

      {/* Front Certification — English Rupees */}
      <div
        style={{
          position: 'absolute',
          top: '75.80%',
          left: '22.90%',
          width: '58.50%',
          height: '1.25%',
          display: 'flex',
          alignItems: 'flex-end',
          fontSize: frontEnLine1.length > 60 ? '7.5px' : '8.5px',
          lineHeight: 1,
          fontWeight: 600,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
        }}
      >
        {frontEnLine1}
      </div>

      {frontEnLine2 && (
        <div
          style={{
            position: 'absolute',
            top: '77.42%',
            left: '12.25%',
            width: '69.00%',
            height: '1.25%',
            display: 'flex',
            alignItems: 'flex-end',
            fontSize: '8.5px',
            lineHeight: 1,
            fontWeight: 600,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
          }}
        >
          {frontEnLine2}
        </div>
      )}

      {/* Front Certification — English Cents */}
      <div
        style={{
          position: 'absolute',
          top: '79.10%',
          left: '33.10%',
          width: '46.20%',
          height: '1.28%',
          display: 'flex',
          alignItems: 'flex-end',
          fontSize: '8.5px',
          lineHeight: 1,
          fontWeight: 600,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
        }}
      >
        {frontEnParts.centsWords} ({frontEnParts.centsPadded})
      </div>

      {/* Front Bottom Date */}
      <div
        style={{
          position: 'absolute',
          top: '82.85%',
          left: '21.40%',
          width: '15.20%',
          height: '1.45%',
          display: 'flex',
          alignItems: 'flex-end',
          fontSize: '9px',
          lineHeight: 1,
          fontWeight: 600,
        }}
        className="font-mono-tabular"
      >
        {voucher.voucherDate}
      </div>
    </div>
  );

  const renderPage2 = () => (
    <div
      style={{
        width: '210mm',
        height: '297mm',
        minHeight: '297mm',
        position: 'relative',
        overflow: 'hidden',
        backgroundColor: '#ffffff',
        color: '#000000',
      }}
      className={fontClass}
    >
      {showOfficialTemplate && (
        <img
          src={general35Page2Img}
          alt="Official Sri Lanka Form General 35 Reverse Page"
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'fill',
            pointerEvents: 'none',
            userSelect: 'none',
          }}
        />
      )}

      <div
        style={{
          position: 'absolute',
          top: '5.5%',
          left: '18.80%',
          width: '69.00%',
          maxHeight: '20.0%',
          fontSize: '8.2px',
          lineHeight: 1.24,
          color: '#0f172a',
          overflow: 'hidden',
        }}
      >
        {(voucher.chequeNumber || voucher.voucherDate) && (
          <div className="flex flex-wrap justify-end gap-2 font-mono-tabular text-[8.2px] font-semibold pb-1">
            <span>
              {voucher.chequeNumber ? `Cheque No: ${voucher.chequeNumber}` : ''}
              {voucher.voucherDate
                ? `${voucher.chequeNumber ? ' · ' : ''}Date: ${voucher.voucherDate}`
                : ''}
            </span>
          </div>
        )}

        <div
          style={{
            border: '0.75px solid #475569',
            padding: '4px 8px',
            backgroundColor: 'rgba(255, 255, 255, 0.96)',
          }}
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 22px 94px',
              columnGap: '4px',
              rowGap: '1.5px',
              alignItems: 'baseline',
              fontSize: '8.2px',
              lineHeight: 1.22,
              color: '#000000',
            }}
          >
            <div
              style={{
                minWidth: 0,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                fontWeight: 600,
              }}
              title={reversePayeeName}
            >
              {reversePayeeName}
            </div>
            <div className="font-mono-tabular font-semibold" style={{ textAlign: 'left' }}>
              Rs.
            </div>
            <div className="font-mono-tabular font-semibold" style={{ textAlign: 'right' }}>
              {formatCents(calc.netPayableCents)}
            </div>

            <div
              style={{
                minWidth: 0,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {lang === 'si'
                ? `රඳවා ගැනීම (${calc.retentionPercentDisplay}%)`
                : `Retention (${calc.retentionPercentDisplay}%)`}
            </div>
            <div className="font-mono-tabular" style={{ textAlign: 'left' }}>
              Rs.
            </div>
            <div className="font-mono-tabular" style={{ textAlign: 'right' }}>
              {formatCents(calc.retentionCents)}
            </div>

            {calc.additionalWithholdings.map((item) => {
              const labelText =
                item.reason.trim() ||
                (lang === 'si' ? 'වෙනත් රඳවා ගැනීම' : 'Additional Withholding');
              const displayLabel =
                item.method === 'percentage' && item.percentDisplay
                  ? `${labelText} (${item.percentDisplay}%)`
                  : labelText;
              return (
                <div key={item.id} style={{ display: 'contents' }}>
                  <div
                    style={{
                      minWidth: 0,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                    title={displayLabel}
                  >
                    {displayLabel}
                  </div>
                  <div className="font-mono-tabular" style={{ textAlign: 'left' }}>
                    Rs.
                  </div>
                  <div className="font-mono-tabular" style={{ textAlign: 'right' }}>
                    {formatCents(item.amountCents)}
                  </div>
                </div>
              );
            })}

            <div
              style={{
                minWidth: 0,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                fontWeight: 700,
                paddingTop: '2px',
                borderTop: '0.75px solid #334155',
              }}
            >
              මුළු එකතුව
            </div>
            <div
              className="font-mono-tabular font-bold"
              style={{
                textAlign: 'left',
                paddingTop: '2px',
                borderTop: '0.75px solid #334155',
              }}
            >
              Rs.
            </div>
            <div
              className="font-mono-tabular font-bold"
              style={{
                textAlign: 'right',
                paddingTop: '2px',
                borderTop: '0.75px solid #334155',
              }}
            >
              {formatCents(calc.grossWithTaxesCents)}
            </div>
          </div>
        </div>

        {!calc.paymentDistributionBalanced && (
          <div className="mt-1 text-[7.5px] font-semibold text-red-700">
            {t.paymentDistributionBalanceWarning}
          </div>
        )}

        {voucher.reverseNotes && (
          <div className="mt-1 text-[7.5px] leading-tight whitespace-pre-wrap text-slate-800">
            <strong>{lang === 'si' ? 'සටහන:' : 'Note:'}</strong> {voucher.reverseNotes}
          </div>
        )}
      </div>

      {/* Sinhala Receipt — Rupees Line 1 */}
      <div
        style={{
          position: 'absolute',
          top: '26.85%',
          left: '42.30%',
          width: '45.40%',
          height: '1.40%',
          display: 'flex',
          alignItems: 'flex-end',
          fontSize: revSiLine1.length > 38 ? '8px' : '9px',
          lineHeight: 1,
          fontWeight: 600,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
        }}
      >
        {revSiLine1}
      </div>

      {revSiLine2 && (
        <div
          style={{
            position: 'absolute',
            top: '28.65%',
            left: '18.90%',
            width: '49.40%',
            height: '1.40%',
            display: 'flex',
            alignItems: 'flex-end',
            fontSize: revSiLine2.length > 48 ? '8px' : '9px',
            lineHeight: 1,
            fontWeight: 600,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
          }}
        >
          {revSiLine2}
        </div>
      )}

      {/* Sinhala Receipt — Cents */}
      <div
        style={{
          position: 'absolute',
          top: '28.65%',
          left: '71.35%',
          width: '16.40%',
          height: '1.40%',
          display: 'flex',
          alignItems: 'flex-end',
          fontSize: '8.5px',
          lineHeight: 1,
          fontWeight: 600,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
        }}
      >
        {siParts.centsWords} ({siParts.centsPadded})
      </div>

      {/* Tamil Receipt — Rupees */}
      <div
        style={{
          position: 'absolute',
          top: '35.95%',
          left: '21.30%',
          width: '42.00%',
          height: '1.38%',
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'center',
          fontSize: '9px',
          lineHeight: 1,
          fontWeight: 600,
        }}
        className="font-mono-tabular"
      >
        {netCols.rupees}/=
      </div>

      {/* Tamil Receipt — Cents */}
      <div
        style={{
          position: 'absolute',
          top: '35.95%',
          left: '67.40%',
          width: '20.20%',
          height: '1.38%',
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'center',
          fontSize: '9px',
          lineHeight: 1,
          fontWeight: 600,
        }}
        className="font-mono-tabular"
      >
        {netCols.cents}
      </div>

      {/* English Receipt — Rupees */}
      <div
        style={{
          position: 'absolute',
          top: '42.90%',
          left: '35.00%',
          width: '52.80%',
          height: '1.38%',
          display: 'flex',
          alignItems: 'flex-end',
          fontSize: enParts.rupeesWords.length > 60 ? '7.5px' : '8.5px',
          lineHeight: 1,
          fontWeight: 600,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
        }}
      >
        {enParts.rupeesWords}
      </div>

      {/* English Receipt — Cents */}
      <div
        style={{
          position: 'absolute',
          top: '45.00%',
          left: '22.90%',
          width: '19.80%',
          height: '1.40%',
          display: 'flex',
          alignItems: 'flex-end',
          fontSize: '8.5px',
          lineHeight: 1,
          fontWeight: 600,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
        }}
      >
        {enParts.centsWords} ({enParts.centsPadded})
      </div>

      {/* Payee Receipt Name & Stamp Note */}
      {(voucher.payeeReceiptName || voucher.stampDutyNote) && (
        <div
          style={{
            position: 'absolute',
            top: '62.60%',
            left: '48.00%',
            width: '40.00%',
            fontSize: '7.5px',
            lineHeight: 1.2,
            textAlign: 'center',
            color: '#1e293b',
          }}
        >
          {voucher.payeeReceiptName && (
            <div className="font-semibold">({voucher.payeeReceiptName})</div>
          )}
          {voucher.stampDutyNote && <div>{voucher.stampDutyNote}</div>}
        </div>
      )}

      {/* General/Special Warrant No. */}
      {voucher.warrantRef && (
        <div
          style={{
            position: 'absolute',
            top: '74.75%',
            left: '30.80%',
            width: '21.80%',
            height: '1.40%',
            display: 'flex',
            alignItems: 'flex-end',
            fontSize: '8.5px',
            lineHeight: 1,
            fontWeight: 600,
            overflow: 'hidden',
            whiteSpace: 'nowrap',
          }}
          className="font-mono-tabular"
        >
          {voucher.warrantRef}
        </div>
      )}

      {voucher.warrantRef && yearTwoDigits && (
        <div
          style={{
            position: 'absolute',
            top: '74.75%',
            left: '56.10%',
            width: '4.40%',
            height: '1.40%',
            display: 'flex',
            alignItems: 'flex-end',
            fontSize: '8.5px',
            lineHeight: 1,
            fontWeight: 600,
          }}
          className="font-mono-tabular"
        >
          {yearTwoDigits}
        </div>
      )}

      {/* Authority No. */}
      {authorityNoText && (
        <div
          style={{
            position: 'absolute',
            top: '85.95%',
            left: '24.60%',
            width: '22.00%',
            height: '1.40%',
            display: 'flex',
            alignItems: 'flex-end',
            fontSize: authorityNoText.length > 26 ? '7.5px' : '8.5px',
            lineHeight: 1,
            fontWeight: 600,
            overflow: 'hidden',
            whiteSpace: 'nowrap',
            textOverflow: 'ellipsis',
          }}
          className="font-mono-tabular"
          title={authorityNoText}
        >
          {authorityNoText}
        </div>
      )}

      {authorityNoText && yearTwoDigits && (
        <div
          style={{
            position: 'absolute',
            top: '85.95%',
            left: '50.00%',
            width: '11.50%',
            height: '1.40%',
            display: 'flex',
            alignItems: 'flex-end',
            fontSize: '8.5px',
            lineHeight: 1,
            fontWeight: 600,
          }}
          className="font-mono-tabular"
        >
          {yearTwoDigits}
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-200/70 pb-12 print:min-h-0 print:bg-white print:pb-0">
      {/* Screen Toolbar (Hidden on Print, normal flow so TopBar never overlaps controls) */}
      <div className="no-print relative z-20 bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={isOfficer && onBackToRegistry ? onBackToRegistry : onBackToEditor}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{isOfficer ? (lang === 'si' ? 'වවුචර් ලේඛනයට' : 'Back to Registry') : t.backToEditor}</span>
            </button>
            <h1 className="text-sm sm:text-base font-bold text-[#0F2942] hidden sm:block">
              {t.previewTitle}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Tax Print Display Mode Selector */}
            <div
              className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-300"
              role="group"
              aria-label={t.taxDisplayModeLabel}
              title={t.taxDisplayModeLabel}
            >
              <span className="px-1.5 text-[11px] font-semibold text-slate-600 hidden md:inline">
                {t.taxDisplayModeLabel}:
              </span>
              <button
                type="button"
                data-testid="tax-display-per-item"
                aria-pressed={taxDisplayMode === 'per_item'}
                onClick={() => handleTaxDisplayModeChange('per_item')}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  taxDisplayMode === 'per_item'
                    ? 'bg-[#0F2942] text-white shadow-xs'
                    : 'bg-white text-slate-700 hover:bg-slate-50 border border-slate-200'
                }`}
              >
                {t.taxDisplayPerItem}
              </button>
              <button
                type="button"
                data-testid="tax-display-summary-total"
                aria-pressed={taxDisplayMode === 'summary_total'}
                onClick={() => handleTaxDisplayModeChange('summary_total')}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  taxDisplayMode === 'summary_total'
                    ? 'bg-[#0F2942] text-white shadow-xs'
                    : 'bg-white text-slate-700 hover:bg-slate-50 border border-slate-200'
                }`}
              >
                {t.taxDisplaySummaryTotal}
              </button>
            </div>

            {/* Side Selector */}
            <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200">
              <button
                type="button"
                onClick={() => setSideFilter('both')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  sideFilter === 'both'
                    ? 'bg-white text-[#0F2942] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.viewBothSides}
              </button>
              <button
                type="button"
                onClick={() => setSideFilter('front')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  sideFilter === 'front'
                    ? 'bg-white text-[#0F2942] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.viewFrontOnly}
              </button>
              <button
                type="button"
                onClick={() => setSideFilter('reverse')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  sideFilter === 'reverse'
                    ? 'bg-white text-[#0F2942] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.viewReverseOnly}
              </button>
            </div>

            {isOfficer ? (
              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-amber-50 text-amber-900 border border-amber-200">
                <Eye className="w-3.5 h-3.5 text-amber-700" />
                <span>{lang === 'si' ? 'නිරීක්ෂණ මාදිලිය · මුද්‍රණය/බාගත කිරීම පරිපාලක සඳහා පමණි' : 'View-Only Preview · Print & Download are Admin-Only'}</span>
              </div>
            ) : (
              <>
                <a
                  href={general35PdfUrl}
                  download="General35_Official_H022255.pdf"
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 border border-slate-300 rounded-lg hover:bg-slate-200 transition-colors"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>{t.downloadOfficialPdf}</span>
                </a>

                <button
                  type="button"
                  data-testid="print-a4-button"
                  disabled={preparingPrintFallback}
                  onClick={handlePrint}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0F2942] bg-white border border-[#0F2942] rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>
                    {preparingPrintFallback
                      ? lang === 'si'
                        ? 'මුද්‍රණය සකසමින්...'
                        : 'Preparing Print...'
                      : t.printA4Btn}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={isExporting}
                  onClick={handleExportPdf}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163a5c] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isExporting ? t.exportingPdf : t.exportPdfBtn}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {printNotice && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-2.5">
            <div className="bg-amber-50 border border-amber-300 text-amber-950 px-4 py-2.5 rounded-lg text-xs flex flex-wrap items-center justify-between gap-3">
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
                      download={safePdfFileName}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-[#0F2942] bg-amber-300 hover:bg-amber-200 rounded-md transition-colors shadow-xs"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{t.exportPdfBtn}</span>
                    </a>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setPrintNotice(null)}
                  aria-label="Dismiss notice"
                  className="p-1 text-amber-800 hover:text-amber-950 rounded cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {printBlockedAlert && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-2">
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg flex items-center justify-between gap-3 text-xs text-red-800">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
                <span>{lang === 'si' ? 'මුද්‍රණ හෝ බාගත කිරීමේ පහසුකම් නිලධාරී පිවිසුම සඳහා සීමා කර ඇත. මෙම පහසුකම් පරිපාලක (Admin) සඳහා පමණි.' : 'Printing and downloading are restricted for Officer accounts. Only Administrators may print or export records.'}</span>
              </div>
              <button
                type="button"
                onClick={() => setPrintBlockedAlert(false)}
                className="text-red-600 hover:text-red-900 font-bold px-1.5 py-0.5"
              >
                ✕
              </button>
            </div>
          </div>
        )}

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-2.5 flex items-start gap-2 text-xs text-slate-600">
          <Info className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
          <span>{t.previewVerifyNotice}</span>
        </div>

        {exportError && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-2">
            <p className="text-xs text-red-700 font-medium">{exportError}</p>
          </div>
        )}
      </div>

      {/* Printable A4 Pages Container */}
      <div className="print-only-container max-w-full overflow-x-auto py-6 px-3 sm:px-6 print:p-0 flex flex-col items-center">
        <div className="space-y-2 print:space-y-0">
          <div className="no-print text-xs font-semibold text-slate-600 px-1">
            {sideFilter === 'both' ? t.viewBothSides : sideFilter === 'front' ? t.frontSideLabel : t.reverseSideLabel} · Form General 35 · Full-Width Single A4 Sheet (210mm × 297mm)
          </div>

          <div
            ref={singleSheetRef}
            style={{
              width: '210mm',
              height: '297mm',
              minHeight: '297mm',
              maxHeight: '297mm',
              position: 'relative',
              overflow: 'hidden',
              backgroundColor: '#ffffff',
              color: '#000000',
              display: 'flex',
              flexDirection: 'column',
            }}
            className={`a4-sheet shadow-md print:shadow-none ${fontClass}`}
          >
            {sideFilter === 'both' ? (
              <>
                {/* Upper Half: Page 1 (Enlarged horizontally to use full printable width, half height) */}
                <div
                  style={{
                    width: '210mm',
                    height: '148.5mm',
                    maxHeight: '148.5mm',
                    position: 'relative',
                    overflow: 'hidden',
                    backgroundColor: '#ffffff',
                    borderBottom: '0.75px solid #334155',
                  }}
                >
                  <div
                    style={{
                      width: '210mm',
                      height: '297mm',
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      transform: 'scale(1.16, 0.5)',
                      transformOrigin: 'center top',
                    }}
                  >
                    {renderPage1()}
                  </div>
                </div>

                {/* Lower Half: Page 2 (Enlarged horizontally to use full printable width, half height) */}
                <div
                  style={{
                    width: '210mm',
                    height: '148.5mm',
                    maxHeight: '148.5mm',
                    position: 'relative',
                    overflow: 'hidden',
                    backgroundColor: '#ffffff',
                  }}
                >
                  <div
                    style={{
                      width: '210mm',
                      height: '297mm',
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      transform: 'scale(1.16, 0.5)',
                      transformOrigin: 'center top',
                    }}
                  >
                    {renderPage2()}
                  </div>
                </div>
              </>
            ) : sideFilter === 'front' ? (
              <div
                style={{
                  width: '210mm',
                  height: '297mm',
                  position: 'relative',
                  overflow: 'hidden',
                  backgroundColor: '#ffffff',
                }}
              >
                {renderPage1()}
              </div>
            ) : (
              <div
                style={{
                  width: '210mm',
                  height: '297mm',
                  position: 'relative',
                  overflow: 'hidden',
                  backgroundColor: '#ffffff',
                }}
              >
                {renderPage2()}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
