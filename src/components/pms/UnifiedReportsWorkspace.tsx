import { useMemo, useState } from 'react';
import { BarChart3, Download, Printer } from 'lucide-react';
import type { AgreementAmendment, AgreementRecord } from '../../types/agreement';
import type { BudgetLedgerSnapshot } from '../../types/budget';
import type { UnifiedPmsState } from '../../types/unifiedPms';
import type { Language, VoucherRecord } from '../../types/voucher';
import { getAgreementStatusLabel, getEffectiveAgreementStatus } from '../../utils/agreementLifecycle';
import { computeAnnualBudgetSummaries, getAvailableFinancialYears } from '../../utils/budgetLedger';
import { calculateVoucherFinancials, formatCents } from '../../utils/currency';
import { downloadExcelCompatibleCsv } from '../../utils/reportExport';
import { resolveApplicableTaxRates } from '../../utils/taxRates';
import { getSriLankaDateIso } from '../../services/projectFolderService';
import { SubjectClerkReportsView } from './SubjectClerkReportsView';

type ReportTab =
  | 'subject_clerks'
  | 'progress'
  | 'status'
  | 'financial'
  | 'agreements'
  | 'officers'
  | 'heads'
  | 'budget'
  | 'vouchers'
  | 'financial_progress';

interface UnifiedReportsWorkspaceProps {
  lang: Language;
  vouchers: VoucherRecord[];
  agreements: AgreementRecord[];
  amendments?: AgreementAmendment[];
  budgetSnapshot: BudgetLedgerSnapshot;
  pmsState: UnifiedPmsState;
  onOpenProjectFolder: (folderId: string) => void;
}

export function UnifiedReportsWorkspace({
  lang,
  vouchers,
  agreements,
  amendments = [],
  budgetSnapshot,
  pmsState,
  onOpenProjectFolder,
}: UnifiedReportsWorkspaceProps) {
  const [activeReport, setActiveReport] = useState<ReportTab>('subject_clerks');
  const [yearFilter, setYearFilter] = useState<string>(() => getSriLankaDateIso().slice(0, 4));
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [headFilter, setHeadFilter] = useState<string>('all');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [officerFilter, setOfficerFilter] = useState<string>('all');
  const [selectedHeadDrilldown, setSelectedHeadDrilldown] = useState<string | null>(null);

  const availableYears = useMemo(
    () => getAvailableFinancialYears(budgetSnapshot, vouchers),
    [budgetSnapshot, vouchers]
  );

  const getVoucherCalc = (v: VoucherRecord) => {
    const rates = resolveApplicableTaxRates({
      voucherId: v.id,
      voucherDate: v.voucherDate,
      voucherSsclSnapshot: v.ssclRatePercent,
      voucherVatSnapshot: v.vatRatePercent,
      voucherEffectiveFrom: v.taxRateEffectiveFrom,
      taxRateHistory: pmsState.taxRateHistory,
      voucherTaxSnapshots: pmsState.voucherTaxSnapshots,
    });
    return calculateVoucherFinancials(v, lang, rates);
  };

  const filteredVouchers = useMemo(() => {
    return vouchers.filter((v) => {
      if (yearFilter !== 'all' && (v.financialYear || v.voucherDate.slice(0, 4)) !== yearFilter) return false;
      if (dateFrom && v.voucherDate < dateFrom) return false;
      if (dateTo && v.voucherDate > dateTo) return false;
      if (headFilter !== 'all' && v.expenditureHeadId !== headFilter) return false;
      if (projectFilter !== 'all') {
        const folder = pmsState.projectFolders.find((f) => f.id === projectFilter);
        if (folder) {
          const matchesRef =
            v.projectNumber === folder.activeFolderNumber ||
            v.projectNumber === folder.permanentAgreementNumber ||
            v.projectNumber === folder.temporaryFolderNumber;
          if (!matchesRef) return false;
        }
      }
      return true;
    });
  }, [dateFrom, dateTo, headFilter, pmsState.projectFolders, projectFilter, vouchers, yearFilter]);

  const filteredFolders = useMemo(() => {
    return pmsState.projectFolders.filter((f) => {
      if (yearFilter !== 'all' && f.financialYear !== yearFilter) return false;
      if (headFilter !== 'all' && f.expenditureHeadId !== headFilter) return false;
      if (projectFilter !== 'all' && f.id !== projectFilter) return false;
      if (
        officerFilter !== 'all' &&
        f.assignedTechnicalOfficerId !== officerFilter &&
        f.assignedAssistantTechnicalOfficerId !== officerFilter
      ) {
        return false;
      }
      return true;
    });
  }, [headFilter, officerFilter, pmsState.projectFolders, projectFilter, yearFilter]);

  const headSummaries = useMemo(() => {
    const targetYear = yearFilter === 'all' ? getSriLankaDateIso().slice(0, 4) : yearFilter;
    return computeAnnualBudgetSummaries(budgetSnapshot, targetYear).filter(
      (s) => headFilter === 'all' || s.head.id === headFilter
    );
  }, [budgetSnapshot, headFilter, yearFilter]);

  const filteredAgreements = useMemo(() => {
    return agreements.filter((a) => {
      if (yearFilter !== 'all' && a.financialYear !== yearFilter) return false;
      if (headFilter !== 'all' && a.expenditureHeadId !== headFilter) return false;
      if (dateFrom && a.agreementDate < dateFrom) return false;
      if (dateTo && a.agreementDate > dateTo) return false;
      return true;
    });
  }, [agreements, dateFrom, dateTo, headFilter, yearFilter]);

  const reportTabs: Array<{ id: ReportTab; labelSi: string; labelEn: string }> = [
    { id: 'subject_clerks', labelSi: 'විෂය ලිපිකරු වාර්තා', labelEn: 'Subject Clerk Reports' },
    { id: 'progress', labelSi: 'ව්‍යාපෘති ප්‍රගතිය', labelEn: 'Project Progress' },
    { id: 'status', labelSi: 'ව්‍යාපෘති තත්ත්වය', labelEn: 'Project Status' },
    { id: 'financial', labelSi: 'මූල්‍ය තත්ත්වය', labelEn: 'Financial Status' },
    { id: 'agreements', labelSi: 'ගිවිසුම් තත්ත්වය', labelEn: 'Agreement Status' },
    { id: 'officers', labelSi: 'නිලධාරී ප්‍රගතිය', labelEn: 'Officer Progress' },
    { id: 'heads', labelSi: 'වැය ශීර්ෂ වාර්තාව', labelEn: 'Expenditure Heads' },
    { id: 'budget', labelSi: 'අයවැය වාර්තාව', labelEn: 'Budget Report' },
    { id: 'vouchers', labelSi: 'වවුචර් / ගෙවීම්', labelEn: 'Vouchers / Payments' },
    { id: 'financial_progress', labelSi: 'මූල්‍ය ප්‍රගති වාර්තාව', labelEn: 'Financial Progress' },
  ];

  const handleExportCurrentCsv = () => {
    const stamp = getSriLankaDateIso();
    if (activeReport === 'heads' || activeReport === 'budget') {
      downloadExcelCompatibleCsv(
        `AMC_Expenditure_Heads_${stamp}.csv`,
        ['Code', 'Head Name', 'Annual Allocation (Rs.)', 'Spent (Rs.)', 'Remaining (Rs.)', 'Spend %', 'Projects'],
        headSummaries.map((s) => {
          const pct =
            s.totalAvailableAllocationCents > 0
              ? Math.round((s.totalPaidExpenditureCents / s.totalAvailableAllocationCents) * 100)
              : 0;
          const projCount = pmsState.projectFolders.filter(
            (f) => f.expenditureHeadId === s.head.id
          ).length;
          return [
            s.head.code,
            s.head.name,
            formatCents(s.totalAvailableAllocationCents),
            formatCents(s.totalPaidExpenditureCents),
            formatCents(s.remainingBalanceCents),
            `${pct}%`,
            projCount,
          ];
        })
      );
      return;
    }

    if (activeReport === 'vouchers' || activeReport === 'financial_progress') {
      downloadExcelCompatibleCsv(
        `AMC_Vouchers_${stamp}.csv`,
        ['Voucher No', 'Date', 'Project', 'Contractor', 'Status', 'Gross+Tax (Rs.)', 'Retention (Rs.)', 'Net Payable (Rs.)'],
        filteredVouchers.map((v) => {
          const c = getVoucherCalc(v);
          return [
            v.voucherNumber,
            v.voucherDate,
            v.projectName || v.projectNumber,
            v.contractorName,
            v.paymentStatus || 'draft',
            formatCents(c.grossWithTaxesCents),
            formatCents(c.retentionCents),
            formatCents(c.netPayableCents),
          ];
        })
      );
      return;
    }

    downloadExcelCompatibleCsv(
      `AMC_Projects_${stamp}.csv`,
      ['Folder No', 'Work Name', 'Year', 'Status', 'Physical Progress %', 'Agreement Amount (Rs.)'],
      filteredFolders.map((f) => [
        f.activeFolderNumber,
        f.workName,
        f.financialYear,
        f.status,
        `${f.physicalProgressPercent}%`,
        formatCents(f.agreementAmountCents ?? 0),
      ])
    );
  };

  const drilldownData = useMemo(() => {
    if (!selectedHeadDrilldown) return null;
    const head = budgetSnapshot.heads.find((h) => h.id === selectedHeadDrilldown);
    const linkedFolders = pmsState.projectFolders.filter(
      (f) => f.expenditureHeadId === selectedHeadDrilldown
    );
    const linkedContracts = (budgetSnapshot.contracts ?? []).filter(
      (c) => c.expenditureHeadId === selectedHeadDrilldown
    );
    const linkedVouchers = vouchers.filter((v) => v.expenditureHeadId === selectedHeadDrilldown);
    return { head, linkedFolders, linkedContracts, linkedVouchers };
  }, [budgetSnapshot.contracts, budgetSnapshot.heads, pmsState.projectFolders, selectedHeadDrilldown, vouchers]);

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <div className="no-print flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F2942] tracking-tight inline-flex items-center gap-2">
            <BarChart3 className="w-6 h-6 text-[#881337]" />
            <span>{lang === 'si' ? 'ඒකාබද්ධ වාර්තා මධ්‍යස්ථානය' : 'Unified Reports Center'}</span>
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {lang === 'si'
              ? 'දිනය, වර්ෂය, වැය ශීර්ෂය, ව්‍යාපෘතිය සහ නිලධාරී අනුව පෙරා PDF/මුද්‍රණ සහ Excel (CSV) වාර්තා ලබා ගන්න.'
              : 'Filter by date, year, expenditure head, project, or officer with print/PDF and Excel-compatible CSV exports.'}
          </p>
        </div>

        {activeReport !== 'subject_clerks' && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportCurrentCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Excel (CSV)</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] rounded-lg whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{lang === 'si' ? 'මුද්‍රණය / PDF' : 'Print / PDF'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="no-print grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 bg-white border border-slate-200 rounded-xl p-4">
        <label className="text-xs space-y-1">
          <span className="text-slate-500 font-medium">{lang === 'si' ? 'වර්ෂය' : 'Year'}</span>
          <select
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="all">{lang === 'si' ? 'සියල්ල' : 'All'}</option>
            {availableYears.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs space-y-1">
          <span className="text-slate-500 font-medium">{lang === 'si' ? 'සිට (දිනය)' : 'From'}</span>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
          />
        </label>
        <label className="text-xs space-y-1">
          <span className="text-slate-500 font-medium">{lang === 'si' ? 'දක්වා (දිනය)' : 'To'}</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
          />
        </label>
        <label className="text-xs space-y-1">
          <span className="text-slate-500 font-medium">{lang === 'si' ? 'වැය ශීර්ෂය' : 'Exp. Head'}</span>
          <select
            value={headFilter}
            onChange={(e) => setHeadFilter(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="all">{lang === 'si' ? 'සියල්ල' : 'All'}</option>
            {budgetSnapshot.heads.map((h) => (
              <option key={h.id} value={h.id}>
                {h.code} — {h.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs space-y-1">
          <span className="text-slate-500 font-medium">{lang === 'si' ? 'ව්‍යාපෘතිය' : 'Project'}</span>
          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="all">{lang === 'si' ? 'සියල්ල' : 'All'}</option>
            {pmsState.projectFolders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.activeFolderNumber}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs space-y-1">
          <span className="text-slate-500 font-medium">{lang === 'si' ? 'නිලධාරී' : 'Officer'}</span>
          <select
            value={officerFilter}
            onChange={(e) => setOfficerFilter(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="all">{lang === 'si' ? 'සියල්ල' : 'All'}</option>
            {pmsState.officers.map((o) => (
              <option key={o.id} value={o.id}>
                {o.displayName}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Report Tabs */}
      <div className="no-print flex flex-wrap gap-1.5 p-1 bg-slate-200/70 rounded-xl w-fit">
        {reportTabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setActiveReport(tab.id);
              setSelectedHeadDrilldown(null);
            }}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap transition-colors ${
              activeReport === tab.id
                ? 'bg-white text-[#0F2942] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {lang === 'si' ? tab.labelSi : tab.labelEn}
          </button>
        ))}
      </div>

      {/* Report Body */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 overflow-x-auto">
        {activeReport === 'subject_clerks' && (
          <SubjectClerkReportsView
            lang={lang}
            vouchers={vouchers}
            agreements={agreements}
            amendments={amendments}
            pmsState={pmsState}
            yearFilter={yearFilter}
            dateFrom={dateFrom}
            dateTo={dateTo}
            projectFilter={projectFilter}
            clerkFilter={officerFilter}
            onClerkFilterChange={setOfficerFilter}
            onOpenProjectFolder={onOpenProjectFolder}
          />
        )}

        {(activeReport === 'heads' || activeReport === 'budget') && (
          <div className="space-y-4">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-600">
                  <th className="py-2 pr-3 font-semibold">{lang === 'si' ? 'කේතය' : 'Code'}</th>
                  <th className="py-2 pr-3 font-semibold">{lang === 'si' ? 'වැය ශීර්ෂයේ නම' : 'Expenditure Head'}</th>
                  <th className="py-2 pr-3 font-semibold text-right">{lang === 'si' ? 'වාර්ෂික ප්‍රතිපාදන' : 'Annual Allocation'}</th>
                  <th className="py-2 pr-3 font-semibold text-right">{lang === 'si' ? 'වියදම් කළ මුදල' : 'Spent'}</th>
                  <th className="py-2 pr-3 font-semibold text-right">{lang === 'si' ? 'ඉතිරි මුදල' : 'Remaining'}</th>
                  <th className="py-2 pr-3 font-semibold text-right">{lang === 'si' ? 'වියදම් %' : 'Spend %'}</th>
                  <th className="py-2 font-semibold text-right">{lang === 'si' ? 'ව්‍යාපෘති' : 'Projects'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {headSummaries.map((s) => {
                  const pct =
                    s.totalAvailableAllocationCents > 0
                      ? Math.round((s.totalPaidExpenditureCents / s.totalAvailableAllocationCents) * 100)
                      : 0;
                  const projCount = pmsState.projectFolders.filter(
                    (f) => f.expenditureHeadId === s.head.id
                  ).length;
                  return (
                    <tr
                      key={s.head.id}
                      onClick={() => setSelectedHeadDrilldown(s.head.id)}
                      className="hover:bg-slate-50 cursor-pointer"
                    >
                      <td className="py-2.5 pr-3 font-mono font-semibold text-[#0F2942]">{s.head.code}</td>
                      <td className="py-2.5 pr-3 text-slate-800 underline decoration-slate-300 underline-offset-2">
                        {s.head.name}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                        Rs. {formatCents(s.totalAvailableAllocationCents)}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                        Rs. {formatCents(s.totalPaidExpenditureCents)}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums font-semibold">
                        Rs. {formatCents(s.remainingBalanceCents)}
                      </td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{pct}%</td>
                      <td className="py-2.5 text-right tabular-nums">{projCount}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {drilldownData && (
              <div className="border-t border-slate-200 pt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-[#0F2942]">
                    {drilldownData.head?.code} — {drilldownData.head?.name} (
                    {lang === 'si' ? 'අදාළ ව්‍යාපෘති, කොන්ත්‍රාත් සහ ගෙවීම්' : 'Related Projects, Contracts & Payments'})
                  </h3>
                  <button
                    type="button"
                    onClick={() => setSelectedHeadDrilldown(null)}
                    className="text-xs text-slate-500 hover:text-slate-800"
                  >
                    {lang === 'si' ? 'වසන්න' : 'Close'}
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                  <div>
                    <p className="font-semibold text-slate-700 mb-1">
                      {lang === 'si' ? `ව්‍යාපෘති ගොනු (${drilldownData.linkedFolders.length})` : `Project Folders (${drilldownData.linkedFolders.length})`}
                    </p>
                    <ul className="space-y-1 text-slate-600">
                      {drilldownData.linkedFolders.map((f) => (
                        <li key={f.id}>
                          <button
                            type="button"
                            onClick={() => onOpenProjectFolder(f.id)}
                            className="text-[#0F2942] hover:underline font-mono"
                          >
                            {f.activeFolderNumber}
                          </button>{' '}
                          — {f.workName}
                        </li>
                      ))}
                      {drilldownData.linkedFolders.length === 0 && <li>—</li>}
                    </ul>
                  </div>
                  <div>
                    <p className="font-semibold text-slate-700 mb-1">
                      {lang === 'si' ? `කොන්ත්‍රාත් (${drilldownData.linkedContracts.length})` : `Contracts (${drilldownData.linkedContracts.length})`}
                    </p>
                    <ul className="space-y-1 text-slate-600">
                      {drilldownData.linkedContracts.map((c) => (
                        <li key={c.id} className="tabular-nums">
                          {c.projectName} — Rs. {formatCents(c.contractAmountCents)}
                        </li>
                      ))}
                      {drilldownData.linkedContracts.length === 0 && <li>—</li>}
                    </ul>
                  </div>
                  <div>
                    <p className="font-semibold text-slate-700 mb-1">
                      {lang === 'si' ? `වවුචර් ගෙවීම් (${drilldownData.linkedVouchers.length})` : `Voucher Payments (${drilldownData.linkedVouchers.length})`}
                    </p>
                    <ul className="space-y-1 text-slate-600">
                      {drilldownData.linkedVouchers.map((v) => (
                        <li key={v.id} className="tabular-nums">
                          {v.voucherNumber || v.voucherDate} — Rs. {formatCents(getVoucherCalc(v).grossWithTaxesCents)}
                        </li>
                      ))}
                      {drilldownData.linkedVouchers.length === 0 && <li>—</li>}
                    </ul>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {(activeReport === 'vouchers' || activeReport === 'financial' || activeReport === 'financial_progress') && (
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-slate-600">
                <th className="py-2 pr-3 font-semibold">{lang === 'si' ? 'වවුචර් අංකය' : 'Voucher No.'}</th>
                <th className="py-2 pr-3 font-semibold">{lang === 'si' ? 'දිනය' : 'Date'}</th>
                <th className="py-2 pr-3 font-semibold">{lang === 'si' ? 'ව්‍යාපෘතිය' : 'Project'}</th>
                <th className="py-2 pr-3 font-semibold">{lang === 'si' ? 'තත්ත්වය' : 'Status'}</th>
                <th className="py-2 pr-3 font-semibold text-right">{lang === 'si' ? 'මුල් වවුචර් මුදල' : 'Gross + Tax'}</th>
                <th className="py-2 pr-3 font-semibold text-right">{lang === 'si' ? 'රඳවා ගැනීම' : 'Retention'}</th>
                <th className="py-2 font-semibold text-right">{lang === 'si' ? 'ශුද්ධ ගෙවීම' : 'Net Payable'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredVouchers.map((v) => {
                const c = getVoucherCalc(v);
                return (
                  <tr key={v.id}>
                    <td className="py-2 pr-3 font-mono font-semibold text-[#0F2942]">{v.voucherNumber || '—'}</td>
                    <td className="py-2 pr-3 tabular-nums">{v.voucherDate}</td>
                    <td className="py-2 pr-3">{v.projectName || v.projectNumber || '—'}</td>
                    <td className="py-2 pr-3">{v.paymentStatus || 'draft'}</td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums">Rs. {formatCents(c.grossWithTaxesCents)}</td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums">Rs. {formatCents(c.retentionCents)}</td>
                    <td className="py-2 text-right font-mono tabular-nums font-semibold">Rs. {formatCents(c.netPayableCents)}</td>
                  </tr>
                );
              })}
              {filteredVouchers.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    {lang === 'si' ? 'ගැළපෙන වවුචර් වාර්තා නොමැත.' : 'No matching vouchers.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}

        {activeReport === 'agreements' && (
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-slate-600">
                <th className="py-2 pr-3 font-semibold">{lang === 'si' ? 'ගොනු අංකය' : 'File No.'}</th>
                <th className="py-2 pr-3 font-semibold">{lang === 'si' ? 'දිනය' : 'Date'}</th>
                <th className="py-2 pr-3 font-semibold">{lang === 'si' ? 'වැඩ නාමය' : 'Work Name'}</th>
                <th className="py-2 pr-3 font-semibold">{lang === 'si' ? 'කොන්ත්‍රාත්කරු' : 'Contractor'}</th>
                <th className="py-2 pr-3 font-semibold text-right">{lang === 'si' ? 'ගිවිසුම් මුදල' : 'Amount'}</th>
                <th className="py-2 font-semibold text-right">{lang === 'si' ? 'තත්ත්වය' : 'Status'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredAgreements.map((a) => {
                const effStatus = getEffectiveAgreementStatus(a, amendments);
                return (
                  <tr key={a.id}>
                    <td className="py-2 pr-3 font-mono font-semibold text-[#0F2942]">{a.fileNumber}</td>
                    <td className="py-2 pr-3 tabular-nums">{a.agreementDate}</td>
                    <td className="py-2 pr-3">{a.projectName}</td>
                    <td className="py-2 pr-3">{a.contractorName}</td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums">
                      Rs. {formatCents(a.contractAmountCents)}
                    </td>
                    <td className="py-2 text-right font-medium">{getAgreementStatusLabel(effStatus, lang)}</td>
                  </tr>
                );
              })}
              {filteredAgreements.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    {lang === 'si' ? 'ගැළපෙන ගිවිසුම් නොමැත.' : 'No matching agreements.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}

        {(activeReport === 'progress' || activeReport === 'status') && (
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-slate-600">
                <th className="py-2 pr-3 font-semibold">{lang === 'si' ? 'ගොනු අංකය' : 'Folder No.'}</th>
                <th className="py-2 pr-3 font-semibold">{lang === 'si' ? 'වැඩ නාමය' : 'Work Name'}</th>
                <th className="py-2 pr-3 font-semibold">{lang === 'si' ? 'තත්ත්වය' : 'Status'}</th>
                <th className="py-2 pr-3 font-semibold text-right">{lang === 'si' ? 'භෞතික ප්‍රගතිය' : 'Physical %'}</th>
                <th className="py-2 font-semibold text-right">{lang === 'si' ? 'නියමිත දිනය' : 'Due Date'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredFolders.map((f) => (
                <tr key={f.id} onClick={() => onOpenProjectFolder(f.id)} className="hover:bg-slate-50 cursor-pointer">
                  <td className="py-2 pr-3 font-mono font-semibold text-[#0F2942]">{f.activeFolderNumber}</td>
                  <td className="py-2 pr-3">{f.workName}</td>
                  <td className="py-2 pr-3">{f.status}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{f.physicalProgressPercent}%</td>
                  <td className="py-2 text-right tabular-nums">{f.completionDueDate || '—'}</td>
                </tr>
              ))}
              {filteredFolders.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    {lang === 'si' ? 'ව්‍යාපෘති ගොනු නොමැත.' : 'No project folders match filters.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}

        {activeReport === 'officers' && (
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-slate-600">
                <th className="py-2 pr-3 font-semibold">{lang === 'si' ? 'නිලධාරියා' : 'Officer'}</th>
                <th className="py-2 pr-3 font-semibold">{lang === 'si' ? 'තනතුර' : 'Designation'}</th>
                <th className="py-2 pr-3 font-semibold text-right">{lang === 'si' ? 'පවරා ඇති ව්‍යාපෘති' : 'Assigned Projects'}</th>
                <th className="py-2 font-semibold text-right">{lang === 'si' ? 'සාමාන්‍ය ප්‍රගතිය' : 'Avg. Progress'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pmsState.officers.map((o) => {
                const assigned = filteredFolders.filter(
                  (f) => f.assignedTechnicalOfficerId === o.id || f.assignedAssistantTechnicalOfficerId === o.id
                );
                const avg =
                  assigned.length > 0
                    ? Math.round(assigned.reduce((sum, f) => sum + f.physicalProgressPercent, 0) / assigned.length)
                    : 0;
                const des = pmsState.designations.find((d) => d.id === o.designationId);
                return (
                  <tr key={o.id}>
                    <td className="py-2 pr-3 font-semibold text-[#0F2942]">{o.displayName}</td>
                    <td className="py-2 pr-3 text-slate-600">{lang === 'si' ? des?.titleSi : des?.titleEn}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{assigned.length}</td>
                    <td className="py-2 text-right tabular-nums">{avg}%</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </main>
  );
}
