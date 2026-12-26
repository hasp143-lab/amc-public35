import { useMemo, useRef, useState } from 'react';
import {
  Download,
  FileDown,
  FolderOpen,
  History,
  Printer,
  Users,
  X,
} from 'lucide-react';
import type { AgreementAmendment, AgreementRecord } from '../../types/agreement';
import type { UnifiedPmsState } from '../../types/unifiedPms';
import type { Language, VoucherRecord } from '../../types/voucher';
import { getAgreementStatusLabel } from '../../utils/agreementLifecycle';
import { formatCents } from '../../utils/currency';
import { exportReportElementToPdf } from '../../utils/pdfExport';
import { downloadExcelCompatibleCsv } from '../../utils/reportExport';
import {
  computeSubjectClerkReports,
  ResponsibilityScope,
  SubjectClerkProjectRow,
} from '../../utils/subjectClerkReports';
import { getSriLankaDateIso } from '../../services/projectFolderService';

interface SubjectClerkReportsViewProps {
  lang: Language;
  vouchers: VoucherRecord[];
  agreements: AgreementRecord[];
  amendments?: AgreementAmendment[];
  pmsState: UnifiedPmsState;
  yearFilter: string;
  dateFrom: string;
  dateTo: string;
  projectFilter: string;
  clerkFilter?: string;
  onClerkFilterChange?: (clerkId: string) => void;
  onOpenProjectFolder: (folderId: string) => void;
}

export function SubjectClerkReportsView({
  lang,
  vouchers,
  agreements,
  amendments = [],
  pmsState,
  yearFilter,
  dateFrom,
  dateTo,
  projectFilter,
  clerkFilter,
  onClerkFilterChange,
  onOpenProjectFolder,
}: SubjectClerkReportsViewProps) {
  const [internalClerkId, setInternalClerkId] = useState<string>('all');
  const selectedClerkId = clerkFilter ?? internalClerkId;
  const setSelectedClerkId = (id: string) => {
    setInternalClerkId(id);
    onClerkFilterChange?.(id);
  };
  const [responsibilityScope, setResponsibilityScope] =
    useState<ResponsibilityScope>('current');
  const [selectedProjectRow, setSelectedProjectRow] =
    useState<SubjectClerkProjectRow | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const printableRef = useRef<HTMLDivElement | null>(null);

  const report = useMemo(
    () =>
      computeSubjectClerkReports({
        folders: pmsState.projectFolders,
        agreements,
        amendments,
        vouchers,
        officers: pmsState.officers,
        assignmentHistory: pmsState.subjectClerkAssignmentHistory || [],
        taxRateHistory: pmsState.taxRateHistory,
        voucherTaxSnapshots: pmsState.voucherTaxSnapshots,
        lang,
        filters: {
          yearFilter,
          dateFrom,
          dateTo,
          clerkFilter: selectedClerkId,
          projectFilter,
          responsibilityScope,
        },
      }),
    [
      agreements,
      amendments,
      dateFrom,
      dateTo,
      lang,
      pmsState.officers,
      pmsState.projectFolders,
      pmsState.subjectClerkAssignmentHistory,
      pmsState.taxRateHistory,
      pmsState.voucherTaxSnapshots,
      projectFilter,
      responsibilityScope,
      selectedClerkId,
      vouchers,
      yearFilter,
    ]
  );

  // Separate list of ALL clerk tabs so switching between clerks and overall is instant
  const allClerkTabs = useMemo(
    () =>
      computeSubjectClerkReports({
        folders: pmsState.projectFolders,
        agreements,
        amendments,
        vouchers,
        officers: pmsState.officers,
        assignmentHistory: pmsState.subjectClerkAssignmentHistory || [],
        taxRateHistory: pmsState.taxRateHistory,
        voucherTaxSnapshots: pmsState.voucherTaxSnapshots,
        lang,
        filters: {
          yearFilter,
          dateFrom,
          dateTo,
          clerkFilter: 'all',
          projectFilter,
          responsibilityScope,
        },
      }).perClerk,
    [
      agreements,
      amendments,
      dateFrom,
      dateTo,
      lang,
      pmsState.officers,
      pmsState.projectFolders,
      pmsState.subjectClerkAssignmentHistory,
      pmsState.taxRateHistory,
      pmsState.voucherTaxSnapshots,
      projectFilter,
      responsibilityScope,
      vouchers,
      yearFilter,
    ]
  );

  const activeSummary =
    selectedClerkId === 'all' ? report.overall : report.perClerk[0] || report.overall;
  const activeClerkLabel =
    selectedClerkId === 'all'
      ? lang === 'si'
        ? 'සමස්ත වාර්තාව (සියලු විෂය ලිපිකරුවන්)'
        : 'Consolidated Overall Report (All Subject Clerks)'
      : report.perClerk[0]?.clerkName || selectedClerkId;

  const handleExportExcelCsv = () => {
    const stamp = getSriLankaDateIso();
    const safeSlug =
      selectedClerkId === 'all'
        ? 'Overall'
        : (report.perClerk[0]?.clerkName || 'Clerk').replace(/[^a-zA-Z0-9_-]+/g, '_');

    downloadExcelCompatibleCsv(
      `AMC_SubjectClerk_Report_${safeSlug}_${stamp}.csv`,
      [
        'Project Folder',
        'Work Name',
        'Current Subject Clerk',
        'Responsibility',
        'Status',
        'Contracted?',
        'Signed Agreements',
        'Signed Agreement Value (Rs.)',
        'Draft Agreements',
        'Draft Agreement Value (Rs.)',
        'Paid Vouchers Count',
        'Paid Amount (Rs.)',
        'Remaining Payable (Rs.)',
        'Physical Progress %',
        'Financial Progress %',
      ],
      activeSummary.projects.map((row) => [
        row.folder.activeFolderNumber,
        row.folder.workName,
        row.currentSubjectClerkName,
        row.responsibilityRole === 'current' ? 'Current' : 'Historical',
        row.folder.status,
        row.isContracted ? 'Yes' : 'Not Yet',
        row.signedAgreements.length,
        formatCents(row.signedAgreementValueCents),
        row.draftAgreements.length,
        formatCents(row.draftAgreementValueCents),
        row.paidVouchers.length,
        formatCents(row.paidAmountCents),
        formatCents(row.remainingPayableCents),
        `${row.physicalProgressPercent}%`,
        `${row.financialProgressPercent}%`,
      ])
    );
  };

  const handleExportPdf = async () => {
    if (!printableRef.current || exportingPdf) return;
    setPdfError(null);
    setExportingPdf(true);
    try {
      const stamp = getSriLankaDateIso();
      const safeSlug =
        selectedClerkId === 'all'
          ? 'Overall'
          : (report.perClerk[0]?.clerkName || 'Clerk').replace(/[^a-zA-Z0-9_-]+/g, '_');
      await exportReportElementToPdf(
        printableRef.current,
        `AMC_SubjectClerk_Report_${safeSlug}_${stamp}.pdf`
      );
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : String(err));
    } finally {
      setExportingPdf(false);
    }
  };

  const statusLabel = (status: string) => {
    switch (status) {
      case 'active':
        return lang === 'si' ? 'ක්‍රියාත්මකයි' : 'Active';
      case 'delayed':
        return lang === 'si' ? 'ප්‍රමාදයි' : 'Delayed';
      case 'completed':
      case 'closed':
        return lang === 'si' ? 'අවසන් කළ' : 'Completed';
      default:
        return status;
    }
  };

  return (
    <div className="space-y-5">
      {/* Controls & Clerk Switcher */}
      <div className="no-print space-y-3 border-b border-slate-200 pb-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 mr-1">
              <Users className="w-4 h-4 text-[#881337]" />
              <span>{lang === 'si' ? 'වාර්තා දසුන:' : 'View:'}</span>
            </span>
            <button
              type="button"
              onClick={() => {
                setSelectedClerkId('all');
                setSelectedProjectRow(null);
              }}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                selectedClerkId === 'all'
                  ? 'bg-[#0F2942] text-white border-[#0F2942]'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              {lang === 'si' ? 'සමස්ත වාර්තාව' : 'Consolidated Overall'}
            </button>
            {allClerkTabs.map((clerk) => (
              <button
                key={clerk.clerkId}
                type="button"
                onClick={() => {
                  setSelectedClerkId(clerk.clerkId);
                  setSelectedProjectRow(null);
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                  selectedClerkId === clerk.clerkId
                    ? 'bg-[#881337] text-white border-[#881337]'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                {clerk.clerkName}
                {!clerk.isActive
                  ? lang === 'si'
                    ? ' (අක්‍රීය)'
                    : ' (Inactive)'
                  : ''}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportExcelCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Excel (CSV)</span>
            </button>
            <button
              type="button"
              disabled={exportingPdf}
              onClick={() => void handleExportPdf()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg disabled:opacity-60"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>
                {exportingPdf
                  ? lang === 'si'
                    ? 'PDF සකසමින්...'
                    : 'Generating...'
                  : 'PDF'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] rounded-lg"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{lang === 'si' ? 'මුද්‍රණය' : 'Print'}</span>
            </button>
          </div>
        </div>

        {/* Responsibility Scope Switch */}
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="inline-flex items-center gap-1 text-slate-600 font-medium">
            <History className="w-3.5 h-3.5 text-slate-500" />
            <span>{lang === 'si' ? 'වගකීම් පරාසය:' : 'Responsibility Scope:'}</span>
          </span>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="radio"
              name="respScope"
              checked={responsibilityScope === 'current'}
              onChange={() => setResponsibilityScope('current')}
            />
            <span>{lang === 'si' ? 'වර්තමාන වගකීම පමණි' : 'Current Responsibility Only'}</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="radio"
              name="respScope"
              checked={responsibilityScope === 'including_historical'}
              onChange={() => setResponsibilityScope('including_historical')}
            />
            <span>
              {lang === 'si'
                ? 'වර්තමාන + අතීත වගකීම් (මාරු කළ ඒවා ඇතුළුව)'
                : 'Current + Historical (Including Transferred)'}
            </span>
          </label>
        </div>

        {pdfError && (
          <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
            {pdfError}
          </p>
        )}
      </div>

      {/* Printable Report Area */}
      <div ref={printableRef} className="space-y-5 bg-white">
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 border-b border-slate-200 pb-3">
          <div>
            <h2 className="text-lg font-bold text-[#0F2942]">{activeClerkLabel}</h2>
            <p className="text-xs text-slate-600">
              {lang === 'si'
                ? 'අනුරාධපුර මහා නගර සභාව · සැබෑ ගිවිසුම් සහ වවුචර් දත්ත මත පදනම්ව (එකම වවුචරයක් දෙවරක් ගණනය නොකෙරේ)'
                : 'Anuradhapura Municipal Council · Real agreement & voucher records only (strictly deduplicated)'}
            </p>
          </div>
          <div className="text-xs text-slate-500 tabular-nums">
            {lang === 'si' ? 'වර්ෂය:' : 'Year:'}{' '}
            <span className="font-semibold text-slate-700">
              {yearFilter === 'all' ? (lang === 'si' ? 'සියල්ල' : 'All') : yearFilter}
            </span>
            {(dateFrom || dateTo) && (
              <>
                {' · '}
                {dateFrom || '…'} → {dateTo || '…'}
              </>
            )}
          </div>
        </div>

        {/* 8 Required KPI Summary Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/60">
            <p className="text-slate-500 font-medium">
              {lang === 'si' ? '1. මුළු ව්‍යාපෘති ගණන' : '1. Total Projects'}
            </p>
            <p className="text-xl font-bold text-[#0F2942] tabular-nums mt-1">
              {activeSummary.totalProjects}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              {lang === 'si'
                ? `ක්‍රියාත්මක: ${activeSummary.activeCount} · අවසන්: ${activeSummary.completedCount} · ප්‍රමාද: ${activeSummary.delayedCount}`
                : `Active: ${activeSummary.activeCount} · Done: ${activeSummary.completedCount} · Delayed: ${activeSummary.delayedCount}`}
            </p>
          </div>

          <div className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/60">
            <p className="text-slate-500 font-medium">
              {lang === 'si' ? '2. සමස්ත ව්‍යාපෘති වටිනාකම' : '2. Total Project Value'}
            </p>
            <p className="text-lg font-bold font-mono text-[#0F2942] tabular-nums mt-1">
              Rs. {formatCents(activeSummary.totalProjectValueCents)}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              {lang === 'si'
                ? `ගිවිසුම්ගත නොවූ: ${activeSummary.uncontractedProjectsCount}`
                : `Not Yet Contracted: ${activeSummary.uncontractedProjectsCount}`}
            </p>
          </div>

          <div className="border border-emerald-200 rounded-xl p-3.5 bg-emerald-50/40">
            <p className="text-emerald-800 font-medium">
              {lang === 'si'
                ? '3. අත්සන් කළ ගිවිසුම්'
                : '3. Signed Agreements'}
            </p>
            <p className="text-lg font-bold font-mono text-emerald-900 tabular-nums mt-1">
              {activeSummary.signedAgreementsCount} · Rs.{' '}
              {formatCents(activeSummary.signedAgreementsValueCents)}
            </p>
            <p className="text-[11px] text-amber-800 mt-0.5 tabular-nums">
              {lang === 'si'
                ? `කෙටුම්පත් (වෙන්කර): ${activeSummary.draftAgreementsCount} (Rs. ${formatCents(activeSummary.draftAgreementsValueCents)})`
                : `Draft (separate): ${activeSummary.draftAgreementsCount} (Rs. ${formatCents(activeSummary.draftAgreementsValueCents)})`}
            </p>
          </div>

          <div className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/60">
            <p className="text-slate-500 font-medium">
              {lang === 'si' ? '4. ගෙවූ මුළු මුදල (වවුචර්)' : '4. Paid via Vouchers'}
            </p>
            <p className="text-lg font-bold font-mono text-[#0F2942] tabular-nums mt-1">
              Rs. {formatCents(activeSummary.paidVouchersTotalCents)}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              {lang === 'si'
                ? `ගෙවූ වවුචර්: ${activeSummary.paidVouchersCount}`
                : `Paid Vouchers: ${activeSummary.paidVouchersCount}`}
            </p>
          </div>

          <div className="border border-rose-200 rounded-xl p-3.5 bg-rose-50/40">
            <p className="text-rose-800 font-medium">
              {lang === 'si' ? '5. ගෙවීමට ඉතිරි මුදල' : '5. Remaining Payable'}
            </p>
            <p className="text-lg font-bold font-mono text-[#881337] tabular-nums mt-1">
              Rs. {formatCents(activeSummary.remainingPayableCents)}
            </p>
            <p className="text-[11px] text-slate-600 mt-0.5">
              {lang === 'si'
                ? 'අත්සන් කළ ගිවිසුම් වටිනාකම - ගෙවූ මුදල'
                : 'Signed Agreement Value − Paid Amount'}
            </p>
          </div>

          <div className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/60">
            <p className="text-slate-500 font-medium">
              {lang === 'si' ? '6. ගිවිසුම්ගත නොවූ ව්‍යාපෘති' : '6. Uncontracted Projects'}
            </p>
            <p className="text-xl font-bold text-amber-800 tabular-nums mt-1">
              {activeSummary.uncontractedProjectsCount}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {lang === 'si' ? 'අත්සන් කළ ගිවිසුම් නොමැති ගොනු' : 'Folders without signed agreement'}
            </p>
          </div>

          <div className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/60">
            <p className="text-slate-500 font-medium">
              {lang === 'si' ? '7. භෞතික ප්‍රගතිය (සාමාන්‍ය)' : '7. Physical Progress (Avg)'}
            </p>
            <p className="text-xl font-bold text-[#0F2942] tabular-nums mt-1">
              {activeSummary.avgPhysicalProgressPercent}%
            </p>
          </div>

          <div className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/60">
            <p className="text-slate-500 font-medium">
              {lang === 'si' ? '8. මූල්‍ය ප්‍රගතිය' : '8. Financial Progress'}
            </p>
            <p className="text-xl font-bold text-[#0F2942] tabular-nums mt-1">
              {activeSummary.financialProgressPercent}%
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {lang === 'si' ? 'ගෙවූ / අත්සන් කළ ගිවිසුම් %' : 'Paid / Signed Agreement %'}
            </p>
          </div>
        </div>

        {/* Consolidated Per-Clerk Breakdown Table (shown in Overall view) */}
        {selectedClerkId === 'all' && report.perClerk.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-sm font-bold text-[#0F2942]">
              {lang === 'si'
                ? 'විෂය ලිපිකරු අනුව සංසන්දනාත්මක සාරාංශය'
                : 'Summary by Subject Clerk'}
            </h3>
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="bg-slate-50">
                  <tr className="border-b border-slate-200 text-slate-600">
                    <th className="py-2.5 px-3 font-semibold">{lang === 'si' ? 'විෂය ලිපිකරු' : 'Subject Clerk'}</th>
                    <th className="py-2.5 px-2 font-semibold text-right">{lang === 'si' ? 'ව්‍යාපෘති' : 'Projects'}</th>
                    <th className="py-2.5 px-2 font-semibold text-right">{lang === 'si' ? 'අත්සන් ගිවිසුම්' : 'Signed Agr.'}</th>
                    <th className="py-2.5 px-2 font-semibold text-right">{lang === 'si' ? 'කෙටුම්පත්' : 'Draft'}</th>
                    <th className="py-2.5 px-2 font-semibold text-right">{lang === 'si' ? 'ගිවිසුම්ගත නොවූ' : 'Uncontracted'}</th>
                    <th className="py-2.5 px-2 font-semibold text-right">{lang === 'si' ? 'ගිවිසුම් වටිනාකම' : 'Agreement Value'}</th>
                    <th className="py-2.5 px-2 font-semibold text-right">{lang === 'si' ? 'ගෙවූ මුදල' : 'Paid'}</th>
                    <th className="py-2.5 px-2 font-semibold text-right">{lang === 'si' ? 'ඉතිරි මුදල' : 'Remaining'}</th>
                    <th className="py-2.5 px-2 font-semibold text-right">{lang === 'si' ? 'භෞතික %' : 'Phys %'}</th>
                    <th className="py-2.5 px-3 font-semibold text-right">{lang === 'si' ? 'මූල්‍ය %' : 'Fin %'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.perClerk.map((clerk) => (
                    <tr
                      key={clerk.clerkId}
                      onClick={() => {
                        setSelectedClerkId(clerk.clerkId);
                        setSelectedProjectRow(null);
                      }}
                      className="hover:bg-slate-50 cursor-pointer"
                    >
                      <td className="py-2 px-3 font-semibold text-[#0F2942] underline decoration-slate-300 underline-offset-2">
                        {clerk.clerkName}
                        {!clerk.isActive && (
                          <span className="ml-1.5 text-[10px] text-slate-500 font-normal">
                            ({lang === 'si' ? 'අක්‍රීය' : 'Inactive'})
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-2 text-right tabular-nums">
                        {clerk.totalProjects}
                      </td>
                      <td className="py-2 px-2 text-right tabular-nums">
                        {clerk.signedAgreementsCount}
                      </td>
                      <td className="py-2 px-2 text-right tabular-nums text-amber-800">
                        {clerk.draftAgreementsCount}
                      </td>
                      <td className="py-2 px-2 text-right tabular-nums">
                        {clerk.uncontractedProjectsCount}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">
                        Rs. {formatCents(clerk.signedAgreementsValueCents)}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">
                        Rs. {formatCents(clerk.paidVouchersTotalCents)}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold text-[#881337]">
                        Rs. {formatCents(clerk.remainingPayableCents)}
                      </td>
                      <td className="py-2 px-2 text-right tabular-nums">
                        {clerk.avgPhysicalProgressPercent}%
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums">
                        {clerk.financialProgressPercent}%
                      </td>
                    </tr>
                  ))}
                  {/* Overall Deduplicated Total Row */}
                  <tr className="bg-slate-100/80 font-bold text-[#0F2942] border-t-2 border-slate-300">
                    <td className="py-2.5 px-3">
                      {lang === 'si' ? 'සමස්ත එකතුව (Deduplicated)' : 'Overall Total (Deduplicated)'}
                    </td>
                    <td className="py-2.5 px-2 text-right tabular-nums">{report.overall.totalProjects}</td>
                    <td className="py-2.5 px-2 text-right tabular-nums">{report.overall.signedAgreementsCount}</td>
                    <td className="py-2.5 px-2 text-right tabular-nums text-amber-900">{report.overall.draftAgreementsCount}</td>
                    <td className="py-2.5 px-2 text-right tabular-nums">{report.overall.uncontractedProjectsCount}</td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                      Rs. {formatCents(report.overall.signedAgreementsValueCents)}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                      Rs. {formatCents(report.overall.paidVouchersTotalCents)}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#881337]">
                      Rs. {formatCents(report.overall.remainingPayableCents)}
                    </td>
                    <td className="py-2.5 px-2 text-right tabular-nums">
                      {report.overall.avgPhysicalProgressPercent}%
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">
                      {report.overall.financialProgressPercent}%
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Detailed Project List (clickable for Agreements / Vouchers / Payments drill-down) */}
        <div className="space-y-2">
          <h3 className="text-sm font-bold text-[#0F2942]">
            {lang === 'si'
              ? 'ව්‍යාපෘති විස්තර (ගිවිසුම් හා වවුචර් බැලීමට ව්‍යාපෘතියක් ක්ලික් කරන්න)'
              : 'Project Details (Click any project to inspect agreements, vouchers & payments)'}
          </h3>
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-slate-50">
                <tr className="border-b border-slate-200 text-slate-600">
                  <th className="py-2 px-3 font-semibold">{lang === 'si' ? 'ගොනු අංකය' : 'Folder No.'}</th>
                  <th className="py-2 px-2 font-semibold">{lang === 'si' ? 'වැඩ නාමය' : 'Work Name'}</th>
                  <th className="py-2 px-2 font-semibold">{lang === 'si' ? 'විෂය ලිපිකරු' : 'Subject Clerk'}</th>
                  <th className="py-2 px-2 font-semibold">{lang === 'si' ? 'තත්ත්වය' : 'Status'}</th>
                  <th className="py-2 px-2 font-semibold text-right">{lang === 'si' ? 'අත්සන් / කෙටුම්පත්' : 'Signed / Draft'}</th>
                  <th className="py-2 px-2 font-semibold text-right">{lang === 'si' ? 'ගිවිසුම් වටිනාකම' : 'Agreement Value'}</th>
                  <th className="py-2 px-2 font-semibold text-right">{lang === 'si' ? 'ගෙවූ මුදල' : 'Paid'}</th>
                  <th className="py-2 px-2 font-semibold text-right">{lang === 'si' ? 'ඉතිරි මුදල' : 'Remaining'}</th>
                  <th className="py-2 px-3 font-semibold text-right">{lang === 'si' ? 'භෞතික / මූල්‍ය' : 'Phys / Fin'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activeSummary.projects.map((row) => (
                  <tr
                    key={`${row.folder.id}-${row.responsibilityRole}`}
                    onClick={() => setSelectedProjectRow(row)}
                    className={`hover:bg-slate-50 cursor-pointer ${
                      selectedProjectRow?.folder.id === row.folder.id ? 'bg-slate-100/80' : ''
                    }`}
                  >
                    <td className="py-2 px-3 font-mono font-semibold text-[#0F2942] whitespace-nowrap">
                      {row.folder.activeFolderNumber}
                    </td>
                    <td className="py-2 px-2 text-slate-800">{row.folder.workName}</td>
                    <td className="py-2 px-2 text-slate-600 whitespace-nowrap">
                      {row.currentSubjectClerkName}
                      {row.responsibilityRole === 'historical' && (
                        <span className="ml-1 text-[10px] font-semibold text-amber-800">
                          ({lang === 'si' ? 'අතීත වගකීම' : 'Historical'})
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-2 whitespace-nowrap">{statusLabel(row.folder.status)}</td>
                    <td className="py-2 px-2 text-right tabular-nums whitespace-nowrap">
                      <span className="text-emerald-800 font-semibold">
                        {row.signedAgreements.length}
                      </span>{' '}
                      /{' '}
                      <span className="text-amber-700">{row.draftAgreements.length}</span>
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                      {row.isContracted
                        ? `Rs. ${formatCents(row.signedAgreementValueCents)}`
                        : lang === 'si'
                          ? 'ගිවිසුම්ගත නැත'
                          : 'Uncontracted'}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                      Rs. {formatCents(row.paidAmountCents)}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold text-[#881337] whitespace-nowrap">
                      Rs. {formatCents(row.remainingPayableCents)}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap">
                      {row.physicalProgressPercent}% / {row.financialProgressPercent}%
                    </td>
                  </tr>
                ))}
                {activeSummary.projects.length === 0 && (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-slate-500">
                      {lang === 'si'
                        ? 'තෝරාගත් පෙරහන් සඳහා සැබෑ ව්‍යාපෘති ගොනු නොමැත. (අනුමාන හෝ පරීක්ෂණ අගයන් නොපෙන්වයි.)'
                        : 'No real project folders match the current filters. (No placeholder or guessed values shown.)'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Project Drill-down Panel (Agreements, Vouchers, Payments & Assignment History) */}
        {selectedProjectRow && (
          <div className="border-2 border-[#0F2942]/20 bg-slate-50/50 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <h4 className="text-sm font-bold text-[#0F2942]">
                  {selectedProjectRow.folder.activeFolderNumber} —{' '}
                  {selectedProjectRow.folder.workName}
                </h4>
                <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
                  {lang === 'si'
                    ? `ගිවිසුම් වටිනාකම: Rs. ${formatCents(selectedProjectRow.signedAgreementValueCents)} · ගෙවූ මුදල: Rs. ${formatCents(selectedProjectRow.paidAmountCents)} · ඉතිරි මුදල: Rs. ${formatCents(selectedProjectRow.remainingPayableCents)}`
                    : `Agreement Value: Rs. ${formatCents(selectedProjectRow.signedAgreementValueCents)} · Paid: Rs. ${formatCents(selectedProjectRow.paidAmountCents)} · Remaining: Rs. ${formatCents(selectedProjectRow.remainingPayableCents)}`}
                </p>
              </div>
              <div className="no-print flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpenProjectFolder(selectedProjectRow.folder.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#0F2942] rounded-lg"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>{lang === 'si' ? 'ගොනුව විවෘත කරන්න' : 'Open Folder'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedProjectRow(null)}
                  className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg border border-slate-300 bg-white"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
              {/* Linked Agreements (Signed vs Draft clearly separated) */}
              <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-2">
                <h5 className="font-bold text-[#0F2942]">
                  {lang === 'si'
                    ? `ගිවිසුම් (${selectedProjectRow.linkedAgreements.length})`
                    : `Agreements (${selectedProjectRow.linkedAgreements.length})`}
                </h5>
                {selectedProjectRow.linkedAgreements.length === 0 ? (
                  <p className="text-slate-500">
                    {lang === 'si'
                      ? 'සම්බන්ධ කළ ගිවිසුම් නොමැත (තවමත් ගිවිසුම්ගත නැත).'
                      : 'No linked agreements yet (uncontracted).'}
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100 space-y-1.5">
                    {selectedProjectRow.linkedAgreements.map(({ agreement, effectiveStatus }) => (
                      <li key={agreement.id} className="pt-1.5 first:pt-0">
                        <p className="font-mono font-semibold text-[#0F2942]">
                          {agreement.fileNumber}
                        </p>
                        <p className="text-slate-600">{agreement.contractorName}</p>
                        <p className="flex justify-between tabular-nums">
                          <span
                            className={`font-semibold ${
                              effectiveStatus === 'draft'
                                ? 'text-amber-700'
                                : effectiveStatus === 'terminated'
                                  ? 'text-rose-700'
                                  : 'text-emerald-800'
                            }`}
                          >
                            {getAgreementStatusLabel(effectiveStatus, lang)}
                          </span>
                          <span className="font-mono">
                            Rs. {formatCents(agreement.contractAmountCents)}
                          </span>
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Linked Vouchers & Payments */}
              <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-2">
                <h5 className="font-bold text-[#0F2942]">
                  {lang === 'si'
                    ? `වවුචර් සහ ගෙවීම් (${selectedProjectRow.linkedVouchers.length})`
                    : `Vouchers & Payments (${selectedProjectRow.linkedVouchers.length})`}
                </h5>
                {selectedProjectRow.linkedVouchers.length === 0 ? (
                  <p className="text-slate-500">
                    {lang === 'si' ? 'සම්බන්ධ කළ වවුචර් නොමැත.' : 'No linked vouchers.'}
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100 space-y-1.5">
                    {selectedProjectRow.linkedVouchers.map((vd) => (
                      <li key={vd.voucher.id} className="pt-1.5 first:pt-0">
                        <p className="flex justify-between">
                          <span className="font-mono font-semibold text-[#0F2942]">
                            {vd.voucher.voucherNumber || '—'}
                          </span>
                          <span className="tabular-nums text-slate-500">
                            {vd.voucher.voucherDate}
                          </span>
                        </p>
                        <p className="flex justify-between tabular-nums">
                          <span
                            className={`font-semibold ${
                              vd.isPaid ? 'text-emerald-800' : 'text-amber-700'
                            }`}
                          >
                            {vd.isPaid
                              ? lang === 'si'
                                ? 'ගෙවා ඇත (Paid)'
                                : 'Paid'
                              : vd.voucher.paymentStatus || 'draft'}
                          </span>
                          <span className="font-mono">
                            Rs. {formatCents(vd.grossWithTaxesCents)}
                          </span>
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Responsibility Transfer History */}
              <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-2">
                <h5 className="font-bold text-[#0F2942]">
                  {lang === 'si'
                    ? `වගකීම් ඉතිහාසය (${selectedProjectRow.transferHistory.length})`
                    : `Responsibility History (${selectedProjectRow.transferHistory.length})`}
                </h5>
                {selectedProjectRow.transferHistory.length === 0 ? (
                  <p className="text-slate-500">
                    {lang === 'si'
                      ? `වර්තමාන විෂය ලිපිකරු: ${selectedProjectRow.currentSubjectClerkName}`
                      : `Current Subject Clerk: ${selectedProjectRow.currentSubjectClerkName}`}
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100 space-y-1.5">
                    {selectedProjectRow.transferHistory.map((h) => (
                      <li key={h.id} className="pt-1.5 first:pt-0">
                        <p className="tabular-nums text-slate-500 font-medium">
                          {h.effectiveDate} · {h.changedBy}
                        </p>
                        <p className="text-slate-800">
                          {h.previousSubjectOfficerName
                            ? `${h.previousSubjectOfficerName} → `
                            : ''}
                          <span className="font-semibold">{h.newSubjectOfficerName}</span>
                        </p>
                        <p className="text-slate-600">{h.reason}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
