import { Download, Printer, X } from 'lucide-react';
import { useRef, useState } from 'react';
import {
  DEFAULT_COMMISSIONER_NAME,
  DEFAULT_COMMISSIONER_POSITION,
} from '../../services/firestoreAgreementRepository';
import { AgreementAmendment, AgreementRecord } from '../../types/agreement';
import { Language } from '../../types/voucher';
import { formatSinhalaDuration } from '../../utils/agreementCalculations';
import { formatCents } from '../../utils/currency';
import { exportVoucherPagesToPdf } from '../../utils/pdfExport';
import { centsToSinhalaCurrencyWords } from '../../utils/sinhalaNumberToWords';

interface AgreementAmendmentDocumentProps {
  agreement: AgreementRecord;
  amendment: AgreementAmendment;
  lang: Language;
  onClose: () => void;
}

export function AgreementAmendmentDocument({
  agreement,
  amendment,
  lang,
  onClose,
}: AgreementAmendmentDocumentProps) {
  const pageRef = useRef<HTMLDivElement | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const commissionerName = agreement.commissionerName || DEFAULT_COMMISSIONER_NAME;
  const commissionerPosition = agreement.commissionerPosition || DEFAULT_COMMISSIONER_POSITION;

  const originalAmountCents = amendment.previousAmountCents || agreement.contractAmountCents;
  const originalAmountWords = centsToSinhalaCurrencyWords(originalAmountCents);
  const revisedAmountWords =
    amendment.revisedAmountCents !== undefined
      ? centsToSinhalaCurrencyWords(amendment.revisedAmountCents)
      : null;

  const hasRevisedCompletion =
    (amendment.revisedCompletionMonths !== undefined && amendment.revisedCompletionMonths > 0) ||
    (amendment.revisedCompletionDays !== undefined && amendment.revisedCompletionDays > 0);

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadPdf = async () => {
    if (!pageRef.current) return;
    setDownloadingPdf(true);
    setPdfError(null);
    try {
      const safeFile = (amendment.originalFileNumber || agreement.fileNumber).replace(
        /[^a-zA-Z0-9_-]+/g,
        '_'
      );
      const safeAmd = amendment.amendmentNumber.replace(/[^a-zA-Z0-9_-]+/g, '_');
      await exportVoucherPagesToPdf([pageRef.current], `Amendment_${safeFile}_${safeAmd}.pdf`);
    } catch (err) {
      setPdfError(
        err instanceof Error
          ? err.message
          : lang === 'si'
          ? 'PDF ගොනුව සැකසීමේදී දෝෂයක් ඇතිවිය.'
          : 'Failed to generate Amendment PDF.'
      );
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-900/80 backdrop-blur-xs overflow-y-auto print:bg-white print:static print:overflow-visible">
      {/* Top Action Bar (No Print) */}
      <div className="no-print sticky top-0 z-40 bg-[#0F2942] text-white px-6 py-3 flex flex-wrap items-center justify-between gap-3 shadow-md">
        <div className="flex items-center gap-3">
          <span className="font-bold text-sm">
            {lang === 'si' ? 'අතිරේක ගිවිසුම් ලියවිල්ල (Amendment)' : 'Agreement Amendment Document'}
          </span>
          <span className="text-xs bg-white/10 px-2.5 py-1 rounded-md text-amber-300 font-mono">
            {amendment.originalFileNumber || agreement.fileNumber} · {amendment.amendmentNumber}
          </span>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            disabled={downloadingPdf}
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
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors shadow-xs"
          >
            <Printer className="w-4 h-4" />
            <span>{lang === 'si' ? 'මුද්‍රණය කරන්න' : 'Print'}</span>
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

      {pdfError && (
        <div className="no-print mx-auto mt-3 px-4 py-2 bg-red-100 border border-red-300 text-red-900 rounded-lg text-xs font-medium">
          {pdfError}
        </div>
      )}

      {/* Single A4 Amendment Sheet */}
      <div className="flex-1 py-8 px-4 flex flex-col items-center print:p-0">
        <div
          ref={pageRef}
          className="agreement-a4-page w-[210mm] min-h-[297mm] bg-white text-slate-900 p-[20mm] shadow-2xl relative print:shadow-none"
        >
          <div className="text-center space-y-1.5 pb-5 border-b-2 border-slate-900">
            <h1 className="text-lg font-bold tracking-tight">අනුරාධපුර මහ නගර සභාව</h1>
            <h2 className="text-base font-bold text-slate-800">
              අතිරේක ගිවිසුම / ගිවිසුම් සංශෝධන ලියවිල්ල ({amendment.amendmentNumber})
            </h2>
            <p className="text-xs font-mono text-slate-600">
              මුල් ගොනු අංකය: {amendment.originalFileNumber || agreement.fileNumber}
            </p>
          </div>

          <div className="py-6 space-y-4 text-xs leading-relaxed text-justify">
            <p>
              <strong>{agreement.agreementDate}</strong> දිනැති අංක{' '}
              <strong className="font-mono">{amendment.originalFileNumber || agreement.fileNumber}</strong>{' '}
              දරන මුල් ගිවිසුමට අනුබද්ධව, <strong>{amendment.amendmentDate}</strong> දින (වේලාව:{' '}
              <strong>{amendment.amendmentTime || '-'}</strong>) අනුරාධපුර මහ නගර සභාව නියෝජනය කරමින්{' '}
              {commissionerPosition} <strong>{commissionerName}</strong> සහ කොන්ත්‍රාත්කරු / සමිතිය වන{' '}
              <strong>{agreement.contractorName}</strong> අතර මෙම අතිරේක සංශෝධනය වාර්තා කරන ලදී.
            </p>

            <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
              <h3 className="font-bold text-slate-900">මුල් ගිවිසුම් තොරතුරු (වෙනස් නොකළ මුල් වාර්තාව):</h3>
              <p><strong>මුල් ගොනු අංකය:</strong> {amendment.originalFileNumber || agreement.fileNumber}</p>
              <p><strong>මුල් අත්සන් කළ දිනය:</strong> {agreement.agreementDate}</p>
              <p><strong>ව්‍යාපෘති නාමය:</strong> {agreement.projectName}</p>
              <p><strong>කොන්ත්‍රාත්කරු / සමිතිය:</strong> {agreement.contractorName}</p>
              <p>
                <strong>මුල් ගිවිසුම් මුදල:</strong> රු. {formatCents(originalAmountCents)} ({originalAmountWords})
              </p>
            </div>

            <div className="p-4 bg-blue-50/50 border border-blue-200 rounded-lg space-y-2.5">
              <h3 className="font-bold text-blue-950">සංශෝධන විස්තර:</h3>
              <p><strong>සංශෝධන අංකය:</strong> {amendment.amendmentNumber}</p>
              <p><strong>සංශෝධිත දිනය හා වේලාව:</strong> {amendment.amendmentDate} {amendment.amendmentTime}</p>
              <p><strong>විස්තරය:</strong> {amendment.description}</p>
              <p><strong>හේතුව / අනුමැතිය:</strong> {amendment.reason}</p>
              {amendment.revisedAmountCents !== undefined && (
                <p>
                  <strong>සංශෝධිත ගිවිසුම් මුදල:</strong> රු. {formatCents(amendment.revisedAmountCents)}{' '}
                  ({revisedAmountWords})
                </p>
              )}
              {hasRevisedCompletion && (
                <p>
                  <strong>සංශෝධිත සම්පූර්ණ කළ යුතු කාලය:</strong>{' '}
                  {formatSinhalaDuration(
                    amendment.revisedCompletionMonths,
                    amendment.revisedCompletionDays
                  )}
                </p>
              )}
              <p>
                <strong>සටහන් කළ වගකිවයුතු පරිපාලක:</strong> {amendment.createdByName || 'samantha'}
              </p>
            </div>

            <p className="pt-2">
              මුල් ගිවිසුමේ අනෙකුත් සියලුම කොන්දේසි නොවෙනස්ව වලංගු වන අතර, මෙම අතිරේක ගිවිසුම මුල් ගිවිසුමේ අංගයක් ලෙස සලකනු ලැබේ.
            </p>

            <div className="grid grid-cols-2 gap-12 pt-14">
              <div className="space-y-12">
                <div className="space-y-0.5">
                  <p className="font-bold text-slate-900">{commissionerName}</p>
                  <p className="text-slate-600">{commissionerPosition}</p>
                  <p className="text-slate-600">අනුරාධපුර මහ නගර සභාව</p>
                </div>
                <div className="border-t border-slate-900 pt-2">
                  <p className="font-semibold">{commissionerPosition} අත්සන</p>
                </div>
              </div>

              <div className="space-y-12">
                <div className="space-y-0.5">
                  <p className="font-bold text-slate-900">කොන්ත්‍රාත්කරු / සමිතිය වෙනුවෙන්</p>
                  <p className="font-semibold text-slate-800">{agreement.contractorName}</p>
                  <p className="text-[11px] text-slate-600">{agreement.contractorAddress}</p>
                </div>
                <div className="border-t border-slate-900 pt-2">
                  <p className="font-semibold">කොන්ත්‍රාත්කරුගේ / සමිතියේ අත්සන</p>
                </div>
              </div>
            </div>
          </div>

          <div className="absolute bottom-[20mm] left-[20mm] right-[20mm] flex justify-between text-[11px] text-slate-500 border-t border-slate-300 pt-3">
            <span>අනුරාධපුර මහ නගර සභාව · {amendment.originalFileNumber || agreement.fileNumber}</span>
            <span className="font-bold">{amendment.amendmentNumber}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
