import { AlertTriangle, Printer, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { TranslationStrings } from '../../i18n/translations';
import { BudgetLedgerSnapshot, BudgetTransactionType } from '../../types/budget';
import {
  computeAnnualBudgetSummaries,
  computeContractSummariesForYear,
} from '../../utils/budgetLedger';
import { formatCents } from '../../utils/currency';

interface BudgetSummaryReportsProps {
  snapshot: BudgetLedgerSnapshot;
  financialYear: string;
  availableYears: string[];
  onYearChange: (year: string) => void;
  t: TranslationStrings;
}

type PrintSectionMode = 'both' | 'summary' | 'contracts' | 'transactions';

export function BudgetSummaryReports({
  snapshot,
  financialYear,
  availableYears,
  onYearChange,
  t,
}: BudgetSummaryReportsProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [includeInactive, setIncludeInactive] = useState(true);
  const [txTypeFilter, setTxTypeFilter] = useState<'all' | BudgetTransactionType>('all');
  const [txHeadFilter, setTxHeadFilter] = useState<string>('all');
  const [printMode, setPrintMode] = useState<PrintSectionMode>('both');

  const headMap = useMemo(() => new Map(snapshot.heads.map((h) => [h.id, h])), [snapshot.heads]);

  const yearOptions = useMemo(() => {
    const base = new Set(availableYears);
    base.add(financialYear);
    return Array.from(base).sort((a, b) => b.localeCompare(a));
  }, [availableYears, financialYear]);

  const allSummaries = useMemo(
    () => computeAnnualBudgetSummaries(snapshot, financialYear),
    [snapshot, financialYear]
  );

  const filteredSummaries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allSummaries.filter((row) => {
      if (!includeInactive && !row.head.isActive && !row.hasActivity) return false;
      if (!q) return true;
      return (
        row.head.code.toLowerCase().includes(q) ||
        row.head.name.toLowerCase().includes(q) ||
        (row.parentHead
          ? `${row.parentHead.code} ${row.parentHead.name}`.toLowerCase().includes(q)
          : false)
      );
    });
  }, [allSummaries, searchQuery, includeInactive]);

  const totals = useMemo(() => {
    return filteredSummaries.reduce(
      (acc, r) => ({
        initial: acc.initial + r.initialAllocationCents,
        additional: acc.additional + r.additionalFundsCents,
        transferIn: acc.transferIn + r.transferredInCents,
        transferOut: acc.transferOut + r.transferredOutCents,
        available: acc.available + r.totalAvailableAllocationCents,
        paid: acc.paid + r.totalPaidExpenditureCents,
        remaining: acc.remaining + r.remainingBalanceCents,
        contracted: acc.contracted + r.totalContractedAmountCents,
        unpaidCommitted: acc.unpaidCommitted + r.remainingUnpaidContractedCents,
        freeAvailable: acc.freeAvailable + r.freeAvailableBalanceCents,
      }),
      {
        initial: 0,
        additional: 0,
        transferIn: 0,
        transferOut: 0,
        available: 0,
        paid: 0,
        remaining: 0,
        contracted: 0,
        unpaidCommitted: 0,
        freeAvailable: 0,
      }
    );
  }, [filteredSummaries]);

  const contractSummaries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return computeContractSummariesForYear(snapshot, financialYear).filter((cs) => {
      if (!q) return true;
      return (
        cs.contract.projectName.toLowerCase().includes(q) ||
        cs.contract.projectNumber.toLowerCase().includes(q) ||
        cs.contract.contractorName.toLowerCase().includes(q) ||
        (cs.head ? `${cs.head.code} ${cs.head.name}`.toLowerCase().includes(q) : false)
      );
    });
  }, [snapshot, financialYear, searchQuery]);

  const contractTotals = useMemo(() => {
    return contractSummaries.reduce(
      (acc, cs) => ({
        contracted: acc.contracted + cs.contract.contractAmountCents,
        paid: acc.paid + cs.paidCents,
        unpaid: acc.unpaid + cs.remainingUnpaidCents,
      }),
      { contracted: 0, paid: 0, unpaid: 0 }
    );
  }, [contractSummaries]);

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return snapshot.transactions
      .filter((tx) => {
        if (tx.financialYear !== financialYear) return false;
        if (txTypeFilter !== 'all' && tx.type !== txTypeFilter) return false;
        if (txHeadFilter !== 'all' && tx.expenditureHeadId !== txHeadFilter) return false;
        if (!q) return true;
        const head = headMap.get(tx.expenditureHeadId);
        return (
          tx.description.toLowerCase().includes(q) ||
          (tx.voucherNumber ?? '').toLowerCase().includes(q) ||
          (head ? `${head.code} ${head.name}`.toLowerCase().includes(q) : false)
        );
      })
      .sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));
  }, [snapshot.transactions, financialYear, txTypeFilter, txHeadFilter, searchQuery, headMap]);

  const getTxTypeLabel = (type: BudgetTransactionType): string => {
    switch (type) {
      case 'INITIAL_ALLOCATION_SET':
        return t.txTypeInitial;
      case 'ADDITIONAL_FUNDS':
        return t.txTypeAdditional;
      case 'TRANSFER_IN':
        return t.txTypeTransferIn;
      case 'TRANSFER_OUT':
        return t.txTypeTransferOut;
      case 'VOUCHER_PAYMENT':
        return t.txTypeVoucherPay;
      case 'VOUCHER_REVERSAL':
        return t.txTypeVoucherRev;
    }
  };

  const handlePrint = (mode: PrintSectionMode) => {
    setPrintMode(mode);
    setTimeout(() => {
      window.print();
    }, 50);
  };

  return (
    <div className="space-y-6 budget-report-print">
      {/* Printable Municipal Header (Visible in Print) */}
      <div className="hidden print:block border-b-2 border-slate-900 pb-3 mb-4">
        <div className="text-lg font-bold text-slate-900">{t.councilFull}</div>
        <div className="text-sm font-semibold text-slate-800">
          {printMode === 'transactions'
            ? t.txHistoryTitle
            : printMode === 'contracts'
              ? t.projectContractsReportTitle
              : t.summarySectionTitle}{' '}
          · {t.financialYearLabel}: {financialYear}
        </div>
        <div className="text-xs text-slate-600 mt-1">
          {new Date().toISOString().slice(0, 10)}
        </div>
      </div>

      {/* Controls & Print Actions (Hidden on Print) */}
      <section className="no-print bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-[#0F2942]">{t.summarySectionTitle}</h2>
            <p className="text-xs text-slate-600 mt-0.5">{t.summarySectionSubtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handlePrint('summary')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163a5c] transition-colors whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{t.printBudgetReportBtn}</span>
            </button>
            <button
              type="button"
              onClick={() => handlePrint('contracts')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0F2942] bg-white border border-[#0F2942] rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{t.printContractsReportBtn}</span>
            </button>
            <button
              type="button"
              onClick={() => handlePrint('transactions')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0F2942] bg-white border border-[#0F2942] rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{t.printTxReportBtn}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center pt-2 border-t border-slate-100">
          <div className="md:col-span-3">
            <label htmlFor="report-year" className="block text-xs font-medium text-slate-600 mb-1">
              {t.financialYearLabel}
            </label>
            <select
              id="report-year"
              value={financialYear}
              onChange={(e) => onYearChange(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono-tabular font-semibold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-5">
            <label htmlFor="report-search" className="block text-xs font-medium text-slate-600 mb-1">
              {t.headSearchPlaceholder}
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="report-search"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.headSearchPlaceholder}
                className="w-full pl-9 pr-8 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          <div className="md:col-span-4 flex items-end pt-4">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={includeInactive}
                onChange={(e) => setIncludeInactive(e.target.checked)}
                className="w-4 h-4 accent-[#0F2942]"
              />
              <span>{t.showAllHeadsLabel}</span>
            </label>
          </div>
        </div>
      </section>

      {/* Annual Budget Summary Table */}
      <section
        className={`bg-white border border-slate-200 rounded-xl overflow-hidden ${
          printMode === 'transactions' || printMode === 'contracts' ? 'print:hidden' : ''
        }`}
      >
        <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[#0F2942]">
            {t.summarySectionTitle} · {financialYear}
          </h3>
        </div>

        {filteredSummaries.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-600">{t.emptyHeadsTitle}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-700">
                  <th className="py-2.5 px-3">{t.colHeadCode}</th>
                  <th className="py-2.5 px-3">{t.colHeadName}</th>
                  <th className="py-2.5 px-3 text-right">{t.colInitialAlloc}</th>
                  <th className="py-2.5 px-3 text-right">{t.colAdditionalFunds}</th>
                  <th className="py-2.5 px-3 text-right">{t.colTransferIn}</th>
                  <th className="py-2.5 px-3 text-right">{t.colTransferOut}</th>
                  <th className="py-2.5 px-3 text-right">{t.colTotalAvailable}</th>
                  <th className="py-2.5 px-3 text-right">{t.colPaidExpenditure}</th>
                  <th className="py-2.5 px-3 text-right">{t.colRemainingBalance}</th>
                  <th className="py-2.5 px-3 text-right">{t.colTotalContracted}</th>
                  <th className="py-2.5 px-3 text-right">{t.colUnpaidCommitted}</th>
                  <th className="py-2.5 px-3 text-right">{t.colFreeAvailable}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredSummaries.map((row) => {
                  const isNegative = row.remainingBalanceCents < 0;
                  const isFreeNegative = row.freeAvailableBalanceCents < 0;
                  return (
                    <tr
                      key={row.head.id}
                      className={`hover:bg-slate-50/70 ${isNegative || isFreeNegative ? 'bg-red-50/35' : ''}`}
                    >
                      <td className="py-2.5 px-3 whitespace-nowrap font-mono-tabular font-semibold text-[#0F2942]">
                        {row.parentHead ? `↳ ${row.head.code}` : row.head.code}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className={row.parentHead ? 'pl-3 font-medium text-slate-900' : 'font-semibold text-slate-900'}>
                          {row.head.name}
                        </div>
                        {!row.head.isActive && (
                          <div className="text-[11px] text-slate-500">{t.inactiveStatusLabel}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap font-mono-tabular">
                        {formatCents(row.initialAllocationCents)}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap font-mono-tabular">
                        {formatCents(row.additionalFundsCents)}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap font-mono-tabular text-emerald-700">
                        {formatCents(row.transferredInCents)}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap font-mono-tabular text-amber-800">
                        {formatCents(row.transferredOutCents)}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap font-mono-tabular font-semibold text-[#0F2942]">
                        {formatCents(row.totalAvailableAllocationCents)}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap font-mono-tabular">
                        {formatCents(row.totalPaidExpenditureCents)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right whitespace-nowrap font-mono-tabular font-semibold ${
                          isNegative ? 'text-red-700' : 'text-[#0F2942]'
                        }`}
                      >
                        <div>{formatCents(row.remainingBalanceCents)}</div>
                        {isNegative && (
                          <div className="inline-flex items-center gap-1 text-[10px] font-semibold text-red-700">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span>{t.negativeBalanceTag}</span>
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap font-mono-tabular">
                        {formatCents(row.totalContractedAmountCents)}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap font-mono-tabular text-amber-800">
                        {formatCents(row.remainingUnpaidContractedCents)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right whitespace-nowrap font-mono-tabular font-bold ${
                          isFreeNegative ? 'text-red-700' : 'text-emerald-700'
                        }`}
                      >
                        <div>{formatCents(row.freeAvailableBalanceCents)}</div>
                        {isFreeNegative && (
                          <div className="inline-flex items-center gap-1 text-[10px] font-semibold text-red-700">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span>{t.negativeBalanceTag}</span>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-slate-100 border-t-2 border-slate-300 font-bold text-[#0F2942]">
                  <td className="py-3 px-3" colSpan={2}>
                    {t.totalsRowLabel} ({financialYear})
                  </td>
                  <td className="py-3 px-3 text-right whitespace-nowrap font-mono-tabular">
                    {formatCents(totals.initial)}
                  </td>
                  <td className="py-3 px-3 text-right whitespace-nowrap font-mono-tabular">
                    {formatCents(totals.additional)}
                  </td>
                  <td className="py-3 px-3 text-right whitespace-nowrap font-mono-tabular">
                    {formatCents(totals.transferIn)}
                  </td>
                  <td className="py-3 px-3 text-right whitespace-nowrap font-mono-tabular">
                    {formatCents(totals.transferOut)}
                  </td>
                  <td className="py-3 px-3 text-right whitespace-nowrap font-mono-tabular">
                    {formatCents(totals.available)}
                  </td>
                  <td className="py-3 px-3 text-right whitespace-nowrap font-mono-tabular">
                    {formatCents(totals.paid)}
                  </td>
                  <td
                    className={`py-3 px-3 text-right whitespace-nowrap font-mono-tabular ${
                      totals.remaining < 0 ? 'text-red-700' : 'text-[#0F2942]'
                    }`}
                  >
                    {formatCents(totals.remaining)}
                  </td>
                  <td className="py-3 px-3 text-right whitespace-nowrap font-mono-tabular">
                    {formatCents(totals.contracted)}
                  </td>
                  <td className="py-3 px-3 text-right whitespace-nowrap font-mono-tabular text-amber-800">
                    {formatCents(totals.unpaidCommitted)}
                  </td>
                  <td
                    className={`py-3 px-3 text-right whitespace-nowrap font-mono-tabular ${
                      totals.freeAvailable < 0 ? 'text-red-700' : 'text-emerald-700'
                    }`}
                  >
                    {formatCents(totals.freeAvailable)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      {/* Project-Wise Contracted Commitments Report */}
      <section
        className={`bg-white border border-slate-200 rounded-xl overflow-hidden ${
          printMode === 'summary' || printMode === 'transactions' ? 'print:hidden' : ''
        }`}
      >
        <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[#0F2942]">
            {t.projectContractsReportTitle} · {financialYear} ({contractSummaries.length})
          </h3>
        </div>

        {contractSummaries.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-600">{t.emptyContractsText}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-700">
                  <th className="py-2.5 px-3">{t.contractDateLabel}</th>
                  <th className="py-2.5 px-3">{t.contractProjectNameLabel}</th>
                  <th className="py-2.5 px-3">{t.colHeadCode}</th>
                  <th className="py-2.5 px-3">{t.contractContractorLabel}</th>
                  <th className="py-2.5 px-3">{t.contractStatusLabel}</th>
                  <th className="py-2.5 px-3 text-right">{t.contractAmountLabel}</th>
                  <th className="py-2.5 px-3 text-right">{t.contractPaidCol}</th>
                  <th className="py-2.5 px-3 text-right">{t.contractUnpaidCol}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {contractSummaries.map((cs) => {
                  const c = cs.contract;
                  const statusLabel =
                    c.status === 'cancelled'
                      ? t.contractStatusCancelled
                      : c.status === 'completed'
                        ? t.contractStatusCompleted
                        : t.contractStatusActive;
                  return (
                    <tr key={c.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3 whitespace-nowrap font-mono-tabular text-slate-700">
                        {c.contractDate}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-900">
                        {c.projectNumber ? `${c.projectNumber} · ` : ''}
                        {c.projectName}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap font-mono-tabular font-semibold text-[#0F2942]">
                        {cs.head ? `${cs.head.code} — ${cs.head.name}` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-slate-800">{c.contractorName || '—'}</td>
                      <td className="py-2.5 px-3 whitespace-nowrap">{statusLabel}</td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap font-mono-tabular">
                        {formatCents(c.contractAmountCents)}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap font-mono-tabular text-emerald-700">
                        {formatCents(cs.paidCents)}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap font-mono-tabular font-semibold text-[#0F2942]">
                        {formatCents(cs.remainingUnpaidCents)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-slate-100 border-t-2 border-slate-300 font-bold text-[#0F2942]">
                  <td className="py-3 px-3" colSpan={5}>
                    {t.totalsRowLabel} ({financialYear})
                  </td>
                  <td className="py-3 px-3 text-right whitespace-nowrap font-mono-tabular">
                    {formatCents(contractTotals.contracted)}
                  </td>
                  <td className="py-3 px-3 text-right whitespace-nowrap font-mono-tabular text-emerald-700">
                    {formatCents(contractTotals.paid)}
                  </td>
                  <td className="py-3 px-3 text-right whitespace-nowrap font-mono-tabular">
                    {formatCents(contractTotals.unpaid)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      {/* Detailed Transaction History (Permanent Ledger) */}
      <section
        className={`bg-white border border-slate-200 rounded-xl overflow-hidden ${
          printMode === 'summary' || printMode === 'contracts' ? 'print:hidden' : ''
        }`}
      >
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-[#0F2942]">
            {t.txHistoryTitle} · {financialYear}
          </h3>

          <div className="no-print flex flex-wrap items-center gap-2">
            <select
              value={txHeadFilter}
              onChange={(e) => setTxHeadFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
            >
              <option value="all">{t.selectHeadLabel}</option>
              {allSummaries.map((s) => (
                <option key={s.head.id} value={s.head.id}>
                  {s.head.code} — {s.head.name}
                </option>
              ))}
            </select>

            <select
              value={txTypeFilter}
              onChange={(e) => setTxTypeFilter(e.target.value as 'all' | BudgetTransactionType)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
            >
              <option value="all">{t.txFilterAllTypes}</option>
              <option value="INITIAL_ALLOCATION_SET">{t.txTypeInitial}</option>
              <option value="ADDITIONAL_FUNDS">{t.txTypeAdditional}</option>
              <option value="TRANSFER_IN">{t.txTypeTransferIn}</option>
              <option value="TRANSFER_OUT">{t.txTypeTransferOut}</option>
              <option value="VOUCHER_PAYMENT">{t.txTypeVoucherPay}</option>
              <option value="VOUCHER_REVERSAL">{t.txTypeVoucherRev}</option>
            </select>
          </div>
        </div>

        {filteredTransactions.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-600">{t.noTransactionsText}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-700">
                  <th className="py-2.5 px-3">{t.colDate}</th>
                  <th className="py-2.5 px-3">{t.colHeadCode}</th>
                  <th className="py-2.5 px-3">{t.colHeadName}</th>
                  <th className="py-2.5 px-3">Type</th>
                  <th className="py-2.5 px-3">{t.transferDescLabel}</th>
                  <th className="py-2.5 px-3 text-right">Amount (LKR)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredTransactions.map((tx) => {
                  const head = headMap.get(tx.expenditureHeadId);
                  const isOutflow = tx.type === 'TRANSFER_OUT' || tx.type === 'VOUCHER_PAYMENT';
                  const isReversalOrInflow =
                    tx.type === 'ADDITIONAL_FUNDS' ||
                    tx.type === 'TRANSFER_IN' ||
                    tx.type === 'VOUCHER_REVERSAL';
                  return (
                    <tr key={tx.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3 whitespace-nowrap font-mono-tabular text-slate-700">
                        {tx.date}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap font-mono-tabular font-semibold text-[#0F2942]">
                        {head?.code ?? '—'}
                      </td>
                      <td className="py-2.5 px-3 text-slate-900">{head?.name ?? '—'}</td>
                      <td className="py-2.5 px-3 whitespace-nowrap font-medium text-slate-700">
                        {getTxTypeLabel(tx.type)}
                      </td>
                      <td className="py-2.5 px-3 text-slate-700">
                        {tx.description}
                        {tx.voucherNumber ? ` (${tx.voucherNumber})` : ''}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right whitespace-nowrap font-mono-tabular font-semibold ${
                          isOutflow
                            ? 'text-red-700'
                            : isReversalOrInflow
                              ? 'text-emerald-700'
                              : 'text-slate-800'
                        }`}
                      >
                        {isOutflow ? '-' : isReversalOrInflow ? '+' : ''}
                        {formatCents(tx.amountCents)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
