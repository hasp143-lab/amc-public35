import { AlertTriangle, ArrowRightLeft, CheckCircle2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { TranslationStrings } from '../../i18n/translations';
import { BudgetLedgerSnapshot, FundTransferInput } from '../../types/budget';
import { Language } from '../../types/voucher';
import { computeHeadBudgetSummary, sortHeadsHierarchically } from '../../utils/budgetLedger';
import { formatCents, parseLkrInputToCents } from '../../utils/currency';

interface FundTransferManagerProps {
  snapshot: BudgetLedgerSnapshot;
  financialYear: string;
  availableYears: string[];
  onYearChange: (year: string) => void;
  lang: Language;
  t: TranslationStrings;
  onTransfer: (input: FundTransferInput) => Promise<void>;
}

export function FundTransferManager({
  snapshot,
  financialYear,
  availableYears,
  onYearChange,
  lang,
  t,
  onTransfer,
}: FundTransferManagerProps) {
  const orderedHeads = useMemo(() => sortHeadsHierarchically(snapshot.heads), [snapshot.heads]);
  const headMap = useMemo(() => new Map(snapshot.heads.map((h) => [h.id, h])), [snapshot.heads]);

  const [fromHeadId, setFromHeadId] = useState('');
  const [toHeadId, setToHeadId] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [transferDate, setTransferDate] = useState(new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState('');

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  const yearOptions = useMemo(() => {
    const base = new Set(availableYears);
    const current = new Date().getFullYear();
    for (let y = current - 2; y <= current + 2; y++) {
      base.add(String(y));
    }
    base.add(financialYear);
    return Array.from(base).sort((a, b) => b.localeCompare(a));
  }, [availableYears, financialYear]);

  const sourceSummary = useMemo(
    () => (fromHeadId ? computeHeadBudgetSummary(snapshot, financialYear, fromHeadId) : null),
    [snapshot, financialYear, fromHeadId]
  );
  const destSummary = useMemo(
    () => (toHeadId ? computeHeadBudgetSummary(snapshot, financialYear, toHeadId) : null),
    [snapshot, financialYear, toHeadId]
  );

  const parsedAmount = useMemo(() => parseLkrInputToCents(amountInput, false), [amountInput]);
  const projectedSourceBalanceCents =
    sourceSummary && parsedAmount.valid ? sourceSummary.remainingBalanceCents - parsedAmount.cents : null;

  const isSourceInsufficient = Boolean(
    sourceSummary &&
      (sourceSummary.remainingBalanceCents <= 0 ||
        (projectedSourceBalanceCents !== null && projectedSourceBalanceCents < 0))
  );

  // Build single-row permanent transfer history from paired TRANSFER_OUT / TRANSFER_IN entries
  const transferHistory = useMemo(() => {
    const outTxs = snapshot.transactions
      .filter((tx) => tx.financialYear === financialYear && tx.type === 'TRANSFER_OUT')
      .sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));

    return outTxs.map((tx) => ({
      id: tx.transferId || tx.id,
      date: tx.date,
      fromHead: headMap.get(tx.expenditureHeadId),
      toHead: tx.counterpartyHeadId ? headMap.get(tx.counterpartyHeadId) : undefined,
      amountCents: tx.amountCents,
      description: tx.description,
      createdAt: tx.createdAt,
    }));
  }, [snapshot.transactions, financialYear, headMap]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSavedNotice(false);

    if (!fromHeadId || !toHeadId) {
      setErrorMsg(`${t.fromHeadLabel} & ${t.toHeadLabel}`);
      return;
    }
    if (fromHeadId === toHeadId) {
      setErrorMsg(t.sameHeadTransferError);
      return;
    }
    if (!parsedAmount.valid || parsedAmount.cents <= 0) {
      setErrorMsg(
        lang === 'si'
          ? parsedAmount.errorSi || 'වලංගු මාරු මුදලක් ඇතුළත් කරන්න.'
          : parsedAmount.errorEn || 'Enter a valid transfer amount.'
      );
      return;
    }

    await onTransfer({
      financialYear,
      fromExpenditureHeadId: fromHeadId,
      toExpenditureHeadId: toHeadId,
      amountCents: parsedAmount.cents,
      date: transferDate,
      description: description.trim(),
    });

    setAmountInput('');
    setDescription('');
    setSavedNotice(true);
  };

  return (
    <div className="space-y-6">
      {/* Transfer Entry Form */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-base font-bold text-[#0F2942]">{t.transfersSectionTitle}</h2>
            <p className="text-xs text-slate-600 mt-0.5">{t.transfersSectionSubtitle}</p>
          </div>
          {savedNotice && (
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{t.transferSavedToast}</span>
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

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-2">
              <label
                htmlFor="trf-year"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                {t.financialYearLabel}
              </label>
              <select
                id="trf-year"
                value={financialYear}
                onChange={(e) => {
                  onYearChange(e.target.value);
                  setSavedNotice(false);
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

            <div className="md:col-span-5">
              <label
                htmlFor="trf-from"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                {t.fromHeadLabel} *
              </label>
              <select
                id="trf-from"
                value={fromHeadId}
                onChange={(e) => {
                  setFromHeadId(e.target.value);
                  setSavedNotice(false);
                }}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
              >
                <option value="">{t.selectHeadPlaceholder}</option>
                {orderedHeads.map((h) => {
                  const s = computeHeadBudgetSummary(snapshot, financialYear, h.id);
                  return (
                    <option key={h.id} value={h.id}>
                      {h.code} — {h.name}
                      {s ? ` [Bal: LKR ${formatCents(s.remainingBalanceCents)}]` : ''}
                    </option>
                  );
                })}
              </select>
              {sourceSummary && (
                <div
                  className={`mt-1 text-xs font-mono-tabular ${
                    sourceSummary.remainingBalanceCents < 0 ? 'text-red-700 font-semibold' : 'text-slate-600'
                  }`}
                >
                  {t.currentBalanceLabel}: LKR {formatCents(sourceSummary.remainingBalanceCents)}
                  {projectedSourceBalanceCents !== null && (
                    <span>
                      {' '}
                      → LKR {formatCents(projectedSourceBalanceCents)}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="md:col-span-5">
              <label
                htmlFor="trf-to"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                {t.toHeadLabel} *
              </label>
              <select
                id="trf-to"
                value={toHeadId}
                onChange={(e) => {
                  setToHeadId(e.target.value);
                  setSavedNotice(false);
                }}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
              >
                <option value="">{t.selectHeadPlaceholder}</option>
                {orderedHeads.map((h) => {
                  const s = computeHeadBudgetSummary(snapshot, financialYear, h.id);
                  return (
                    <option key={h.id} value={h.id}>
                      {h.code} — {h.name}
                      {s ? ` [Bal: LKR ${formatCents(s.remainingBalanceCents)}]` : ''}
                    </option>
                  );
                })}
              </select>
              {destSummary && (
                <div className="mt-1 text-xs font-mono-tabular text-slate-600">
                  {t.currentBalanceLabel}: LKR {formatCents(destSummary.remainingBalanceCents)}
                  {parsedAmount.valid && parsedAmount.cents > 0 && (
                    <span>
                      {' '}
                      → LKR {formatCents(destSummary.remainingBalanceCents + parsedAmount.cents)}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {isSourceInsufficient && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg flex items-start gap-2 text-xs text-amber-950">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>{t.transferInsufficientNotice}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
            <div className="md:col-span-3">
              <label
                htmlFor="trf-amount"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                {t.transferAmountLabel} *
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono-tabular font-semibold text-slate-500">
                  LKR
                </span>
                <input
                  id="trf-amount"
                  type="text"
                  inputMode="decimal"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder="0.00"
                  className="w-full pl-12 pr-3 py-2 text-sm font-mono-tabular text-right bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                />
              </div>
            </div>

            <div className="md:col-span-3">
              <label
                htmlFor="trf-date"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                {t.transferDateLabel}
              </label>
              <input
                id="trf-date"
                type="date"
                value={transferDate}
                onChange={(e) => setTransferDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
              />
            </div>

            <div className="md:col-span-6">
              <label
                htmlFor="trf-desc"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                {t.transferDescLabel}
              </label>
              <input
                id="trf-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163a5c] transition-colors"
            >
              <ArrowRightLeft className="w-4 h-4" />
              <span>{t.saveTransferBtn}</span>
            </button>
          </div>
        </form>
      </section>

      {/* Permanent Transfer History */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200">
          <h3 className="text-sm font-bold text-[#0F2942]">
            {t.transferHistoryTitle} ({financialYear})
          </h3>
        </div>

        {transferHistory.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-600">{t.noTransfersText}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">{t.transferDateLabel}</th>
                  <th className="py-3 px-4">{t.fromHeadLabel}</th>
                  <th className="py-3 px-4">{t.toHeadLabel}</th>
                  <th className="py-3 px-4">{t.transferDescLabel}</th>
                  <th className="py-3 px-4 text-right">{t.transferAmountLabel}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {transferHistory.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/80">
                    <td className="py-3 px-4 whitespace-nowrap font-mono-tabular text-xs text-slate-700">
                      {item.date}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <span className="font-mono-tabular font-semibold text-slate-900">
                        {item.fromHead?.code ?? '—'}
                      </span>{' '}
                      <span className="text-slate-600">{item.fromHead?.name ?? ''}</span>
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <span className="font-mono-tabular font-semibold text-slate-900">
                        {item.toHead?.code ?? '—'}
                      </span>{' '}
                      <span className="text-slate-600">{item.toHead?.name ?? ''}</span>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700">{item.description || '—'}</td>
                    <td className="py-3 px-4 text-right whitespace-nowrap font-mono-tabular font-semibold text-[#0F2942]">
                      {formatCents(item.amountCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
