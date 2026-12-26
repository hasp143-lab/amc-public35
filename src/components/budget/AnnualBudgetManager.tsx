import { AlertTriangle, CheckCircle2, Plus } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { TranslationStrings } from '../../i18n/translations';
import { BudgetLedgerSnapshot } from '../../types/budget';
import { Language } from '../../types/voucher';
import { computeHeadBudgetSummary, sortHeadsHierarchically } from '../../utils/budgetLedger';
import { centsToDecimalInput, formatCents, parseLkrInputToCents } from '../../utils/currency';

interface AnnualBudgetManagerProps {
  snapshot: BudgetLedgerSnapshot;
  financialYear: string;
  availableYears: string[];
  onYearChange: (year: string) => void;
  lang: Language;
  t: TranslationStrings;
  onSetInitialAllocation: (
    financialYear: string,
    headId: string,
    amountCents: number
  ) => Promise<void>;
  onAddAdditionalFunds: (
    financialYear: string,
    headId: string,
    amountCents: number,
    date: string,
    description: string
  ) => Promise<void>;
}

export function AnnualBudgetManager({
  snapshot,
  financialYear,
  availableYears,
  onYearChange,
  lang,
  t,
  onSetInitialAllocation,
  onAddAdditionalFunds,
}: AnnualBudgetManagerProps) {
  const orderedHeads = useMemo(() => sortHeadsHierarchically(snapshot.heads), [snapshot.heads]);
  const activeHeads = useMemo(() => orderedHeads.filter((h) => h.isActive), [orderedHeads]);

  const [selectedHeadId, setSelectedHeadId] = useState<string>('');
  const [initialAmountInput, setInitialAmountInput] = useState<string>('');
  const [additionalAmountInput, setAdditionalAmountInput] = useState<string>('');
  const [additionalDate, setAdditionalDate] = useState<string>(
    new Date().toISOString().slice(0, 10)
  );
  const [additionalDesc, setAdditionalDesc] = useState<string>('');
  const [customYearInput, setCustomYearInput] = useState<string>('');

  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedHeadId && activeHeads.length > 0) {
      setSelectedHeadId(activeHeads[0].id);
    }
  }, [activeHeads, selectedHeadId]);

  const currentSummary = useMemo(() => {
    if (!selectedHeadId) return null;
    return computeHeadBudgetSummary(snapshot, financialYear, selectedHeadId);
  }, [snapshot, financialYear, selectedHeadId]);

  useEffect(() => {
    if (currentSummary) {
      setInitialAmountInput(
        currentSummary.initialAllocationCents > 0
          ? centsToDecimalInput(currentSummary.initialAllocationCents)
          : ''
      );
    } else {
      setInitialAmountInput('');
    }
  }, [selectedHeadId, financialYear, currentSummary?.initialAllocationCents]);

  const yearOptions = useMemo(() => {
    const base = new Set(availableYears);
    const current = new Date().getFullYear();
    for (let y = current - 2; y <= current + 2; y++) {
      base.add(String(y));
    }
    base.add(financialYear);
    return Array.from(base).sort((a, b) => b.localeCompare(a));
  }, [availableYears, financialYear]);

  const handleApplyCustomYear = () => {
    const trimmed = customYearInput.trim();
    if (/^\d{4}$/.test(trimmed)) {
      onYearChange(trimmed);
      setCustomYearInput('');
    }
  };

  const handleSaveInitial = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setNotice(null);
    if (!selectedHeadId) return;

    const parsed = parseLkrInputToCents(initialAmountInput, true);
    if (!parsed.valid) {
      setErrorMsg(lang === 'si' ? parsed.errorSi ?? '' : parsed.errorEn ?? '');
      return;
    }

    await onSetInitialAllocation(financialYear, selectedHeadId, parsed.cents);
    setNotice(t.allocationSavedToast);
  };

  const handleAddAdditional = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setNotice(null);
    if (!selectedHeadId) return;

    const parsed = parseLkrInputToCents(additionalAmountInput, false);
    if (!parsed.valid || parsed.cents <= 0) {
      setErrorMsg(
        lang === 'si'
          ? parsed.errorSi || 'වලංගු අමතර මුදලක් ඇතුළත් කරන්න.'
          : parsed.errorEn || 'Enter a valid additional amount.'
      );
      return;
    }

    await onAddAdditionalFunds(
      financialYear,
      selectedHeadId,
      parsed.cents,
      additionalDate,
      additionalDesc
    );
    setAdditionalAmountInput('');
    setAdditionalDesc('');
    setNotice(t.additionalFundsToast);
  };

  return (
    <div className="space-y-6">
      {/* Year & Expenditure Head Selector */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-base font-bold text-[#0F2942]">{t.allocationsSectionTitle}</h2>
            <p className="text-xs text-slate-600 mt-0.5">{t.allocationsSectionSubtitle}</p>
          </div>
          {notice && (
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{notice}</span>
            </div>
          )}
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs font-medium text-red-800"
          >
            {errorMsg}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-3">
            <label
              htmlFor="alloc-year"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              {t.financialYearLabel}
            </label>
            <select
              id="alloc-year"
              value={financialYear}
              onChange={(e) => {
                onYearChange(e.target.value);
                setNotice(null);
              }}
              className="w-full px-3 py-2 text-sm font-mono-tabular font-semibold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <div className="flex gap-1.5">
              <input
                type="text"
                inputMode="numeric"
                maxLength={4}
                value={customYearInput}
                onChange={(e) => setCustomYearInput(e.target.value)}
                placeholder="YYYY (e.g. 2027)"
                className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
              />
              <button
                type="button"
                onClick={handleApplyCustomYear}
                disabled={!/^\d{4}$/.test(customYearInput.trim())}
                className="px-3 py-2 text-xs font-semibold text-[#0F2942] bg-slate-100 border border-slate-300 rounded-lg hover:bg-slate-200 disabled:opacity-50 whitespace-nowrap"
              >
                + Year
              </button>
            </div>
          </div>

          <div className="md:col-span-6">
            <label
              htmlFor="alloc-head"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              {t.selectHeadLabel}
            </label>
            <select
              id="alloc-head"
              value={selectedHeadId}
              onChange={(e) => {
                setSelectedHeadId(e.target.value);
                setNotice(null);
                setErrorMsg(null);
              }}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
            >
              <option value="">{t.selectHeadPlaceholder}</option>
              {orderedHeads.map((h) => {
                const s = computeHeadBudgetSummary(snapshot, financialYear, h.id);
                return (
                  <option key={h.id} value={h.id}>
                    {h.code} — {h.name}
                    {!h.isActive ? ` (${t.inactiveStatusLabel})` : ''}
                    {s ? ` [Bal: LKR ${formatCents(s.remainingBalanceCents)}]` : ''}
                  </option>
                );
              })}
            </select>
          </div>
        </div>
      </section>

      {orderedHeads.length === 0 ? (
        <section className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-1.5">
          <h3 className="text-sm font-semibold text-slate-900">{t.emptyHeadsTitle}</h3>
          <p className="text-xs text-slate-600">{t.emptyHeadsDesc}</p>
        </section>
      ) : (
        selectedHeadId &&
        currentSummary && (
          <>
            {/* Live Balance Strip for Selected Head & Year */}
            <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-bold text-[#0F2942]">
                  {financialYear} ·{' '}
                  <span className="font-mono-tabular">{currentSummary.head.code}</span> —{' '}
                  {currentSummary.head.name}
                </div>
                {currentSummary.remainingBalanceCents < 0 && (
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{t.negativeBalanceTag}</span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3 pt-2 border-t border-slate-100 text-xs">
                <div>
                  <div className="text-slate-500">{t.colInitialAlloc}</div>
                  <div className="mt-0.5 font-mono-tabular font-semibold text-slate-900">
                    LKR {formatCents(currentSummary.initialAllocationCents)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">{t.colAdditionalFunds}</div>
                  <div className="mt-0.5 font-mono-tabular font-semibold text-slate-900">
                    LKR {formatCents(currentSummary.additionalFundsCents)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">{t.colTransferIn}</div>
                  <div className="mt-0.5 font-mono-tabular font-semibold text-emerald-700">
                    + {formatCents(currentSummary.transferredInCents)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">{t.colTransferOut}</div>
                  <div className="mt-0.5 font-mono-tabular font-semibold text-amber-700">
                    - {formatCents(currentSummary.transferredOutCents)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">{t.totalAvailableLabel}</div>
                  <div className="mt-0.5 font-mono-tabular font-bold text-[#0F2942]">
                    LKR {formatCents(currentSummary.totalAvailableAllocationCents)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">{t.colPaidExpenditure}</div>
                  <div className="mt-0.5 font-mono-tabular font-semibold text-slate-900">
                    LKR {formatCents(currentSummary.totalPaidExpenditureCents)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">{t.currentBalanceLabel}</div>
                  <div
                    className={`mt-0.5 font-mono-tabular font-bold ${
                      currentSummary.remainingBalanceCents < 0 ? 'text-red-700' : 'text-[#0F2942]'
                    }`}
                  >
                    LKR {formatCents(currentSummary.remainingBalanceCents)}
                  </div>
                </div>
              </div>
            </section>

            {/* Initial Allocation & Additional Funds Forms */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Initial Annual Allocation */}
              <form
                onSubmit={handleSaveInitial}
                className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4"
              >
                <h3 className="text-sm font-bold text-[#0F2942] border-b border-slate-100 pb-2.5">
                  {t.initialAllocationLabel} ({financialYear})
                </h3>
                <div>
                  <label
                    htmlFor="initial-alloc-amount"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    {t.initialAllocationLabel}
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono-tabular font-semibold text-slate-500">
                      LKR
                    </span>
                    <input
                      id="initial-alloc-amount"
                      type="text"
                      inputMode="decimal"
                      value={initialAmountInput}
                      onChange={(e) => setInitialAmountInput(e.target.value)}
                      placeholder="0.00"
                      className="w-full pl-12 pr-3 py-2.5 text-sm font-mono-tabular text-right bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163a5c] transition-colors"
                >
                  {t.saveInitialAllocBtn}
                </button>
              </form>

              {/* Additional Funds */}
              <form
                onSubmit={handleAddAdditional}
                className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4"
              >
                <h3 className="text-sm font-bold text-[#0F2942] border-b border-slate-100 pb-2.5">
                  {t.additionalFundsTitle} ({financialYear})
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="add-funds-amount"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      {t.additionalAmountLabel} *
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono-tabular font-semibold text-slate-500">
                        LKR
                      </span>
                      <input
                        id="add-funds-amount"
                        type="text"
                        inputMode="decimal"
                        value={additionalAmountInput}
                        onChange={(e) => setAdditionalAmountInput(e.target.value)}
                        placeholder="0.00"
                        className="w-full pl-12 pr-3 py-2 text-sm font-mono-tabular text-right bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="add-funds-date"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      {t.additionalDateLabel}
                    </label>
                    <input
                      id="add-funds-date"
                      type="date"
                      value={additionalDate}
                      onChange={(e) => setAdditionalDate(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="add-funds-desc"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    {t.additionalDescLabel}
                  </label>
                  <input
                    id="add-funds-desc"
                    type="text"
                    value={additionalDesc}
                    onChange={(e) => setAdditionalDesc(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                  />
                </div>

                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163a5c] transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  <span>{t.addAdditionalFundsBtn}</span>
                </button>
              </form>
            </div>
          </>
        )
      )}
    </div>
  );
}
