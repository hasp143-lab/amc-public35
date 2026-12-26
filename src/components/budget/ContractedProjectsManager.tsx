import { AlertTriangle, Ban, CheckCircle2, Edit3, Plus, Search, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { TranslationStrings } from '../../i18n/translations';
import { SaveContractInput } from '../../services/budgetRepository';
import {
  BudgetLedgerSnapshot,
  ContractedProject,
  ContractHistoryAction,
  ContractStatus,
} from '../../types/budget';
import { Language } from '../../types/voucher';
import {
  computeContractSummariesForYear,
  computeHeadBudgetSummary,
  sortHeadsHierarchically,
} from '../../utils/budgetLedger';
import { centsToDecimalInput, formatCents, parseLkrInputToCents } from '../../utils/currency';

interface ContractedProjectsManagerProps {
  snapshot: BudgetLedgerSnapshot;
  financialYear: string;
  availableYears: string[];
  onYearChange: (year: string) => void;
  lang: Language;
  t: TranslationStrings;
  onSaveContract: (input: SaveContractInput) => Promise<void>;
  onCancelContract: (contractId: string, date: string, reason: string) => Promise<void>;
}

export function ContractedProjectsManager({
  snapshot,
  financialYear,
  availableYears,
  onYearChange,
  lang,
  t,
  onSaveContract,
  onCancelContract,
}: ContractedProjectsManagerProps) {
  const orderedHeads = useMemo(() => sortHeadsHierarchically(snapshot.heads), [snapshot.heads]);
  const headMap = useMemo(() => new Map(snapshot.heads.map((h) => [h.id, h])), [snapshot.heads]);
  const contractMap = useMemo(
    () => new Map((snapshot.contracts ?? []).map((c) => [c.id, c])),
    [snapshot.contracts]
  );

  const [selectedHeadId, setSelectedHeadId] = useState<string>('');
  const [editingContractId, setEditingContractId] = useState<string | null>(null);
  const [projectNumber, setProjectNumber] = useState('');
  const [projectName, setProjectName] = useState('');
  const [contractorName, setContractorName] = useState('');
  const [contractAmountInput, setContractAmountInput] = useState('');
  const [contractDate, setContractDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [status, setStatus] = useState<ContractStatus>('active');
  const [description, setDescription] = useState('');
  const [adjustmentDate, setAdjustmentDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [adjustmentReason, setAdjustmentReason] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [listHeadFilter, setListHeadFilter] = useState<string>('all');
  const [cancelTargetId, setCancelTargetId] = useState<string | null>(null);
  const [cancelDate, setCancelDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [cancelReason, setCancelReason] = useState('');

  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedHeadId && orderedHeads.length > 0) {
      const firstActive = orderedHeads.find((h) => h.isActive) ?? orderedHeads[0];
      setSelectedHeadId(firstActive.id);
    }
  }, [orderedHeads, selectedHeadId]);

  const yearOptions = useMemo(() => {
    const base = new Set(availableYears);
    const current = new Date().getFullYear();
    for (let y = current - 2; y <= current + 2; y++) {
      base.add(String(y));
    }
    base.add(financialYear);
    return Array.from(base).sort((a, b) => b.localeCompare(a));
  }, [availableYears, financialYear]);

  const headSummary = useMemo(() => {
    if (!selectedHeadId) return null;
    return computeHeadBudgetSummary(snapshot, financialYear, selectedHeadId);
  }, [snapshot, financialYear, selectedHeadId]);

  const allYearContracts = useMemo(
    () => computeContractSummariesForYear(snapshot, financialYear),
    [snapshot, financialYear]
  );

  const filteredContracts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allYearContracts.filter((cs) => {
      if (listHeadFilter !== 'all' && cs.contract.expenditureHeadId !== listHeadFilter) {
        return false;
      }
      if (!q) return true;
      return (
        cs.contract.projectName.toLowerCase().includes(q) ||
        cs.contract.projectNumber.toLowerCase().includes(q) ||
        cs.contract.contractorName.toLowerCase().includes(q) ||
        (cs.head ? `${cs.head.code} ${cs.head.name}`.toLowerCase().includes(q) : false)
      );
    });
  }, [allYearContracts, listHeadFilter, searchQuery]);

  const yearHistory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (snapshot.contractHistory ?? [])
      .filter((entry) => {
        if (entry.financialYear !== financialYear) return false;
        if (listHeadFilter !== 'all' && entry.expenditureHeadId !== listHeadFilter) return false;
        if (!q) return true;
        const c = contractMap.get(entry.contractId);
        const h = headMap.get(entry.expenditureHeadId);
        return (
          entry.reason.toLowerCase().includes(q) ||
          (c
            ? `${c.projectNumber} ${c.projectName} ${c.contractorName}`.toLowerCase().includes(q)
            : false) ||
          (h ? `${h.code} ${h.name}`.toLowerCase().includes(q) : false)
        );
      })
      .sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));
  }, [snapshot.contractHistory, financialYear, listHeadFilter, searchQuery, contractMap, headMap]);

  const resetForm = () => {
    setEditingContractId(null);
    setProjectNumber('');
    setProjectName('');
    setContractorName('');
    setContractAmountInput('');
    setContractDate(new Date().toISOString().slice(0, 10));
    setStatus('active');
    setDescription('');
    setAdjustmentDate(new Date().toISOString().slice(0, 10));
    setAdjustmentReason('');
  };

  const handleStartEdit = (contract: ContractedProject) => {
    setEditingContractId(contract.id);
    setSelectedHeadId(contract.expenditureHeadId);
    setProjectNumber(contract.projectNumber);
    setProjectName(contract.projectName);
    setContractorName(contract.contractorName);
    setContractAmountInput(centsToDecimalInput(contract.contractAmountCents));
    setContractDate(contract.contractDate);
    setStatus(contract.status);
    setDescription(contract.description);
    setAdjustmentDate(new Date().toISOString().slice(0, 10));
    setAdjustmentReason('');
    setNotice(null);
    setErrorMsg(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setErrorMsg(null);

    if (!selectedHeadId) {
      setErrorMsg(
        lang === 'si' ? 'කරුණාකර වැය ශීර්ෂයක් තෝරන්න.' : 'Please select an expenditure head.'
      );
      return;
    }

    if (!projectName.trim()) {
      setErrorMsg(
        lang === 'si' ? 'ව්‍යාපෘති නාමය අනිවාර්ය වේ.' : 'Project name is required.'
      );
      return;
    }

    const parsedAmount = parseLkrInputToCents(contractAmountInput, false);
    if (!parsedAmount.valid || parsedAmount.cents <= 0) {
      setErrorMsg(
        lang === 'si'
          ? parsedAmount.errorSi || 'වලංගු ගිවිසුම් මුදලක් ඇතුළත් කරන්න.'
          : parsedAmount.errorEn || 'Enter a valid contract amount.'
      );
      return;
    }

    await onSaveContract({
      id: editingContractId ?? undefined,
      projectNumber,
      projectName,
      expenditureHeadId: selectedHeadId,
      financialYear,
      contractorName,
      contractAmountCents: parsedAmount.cents,
      contractDate,
      status,
      description,
      adjustmentDate: editingContractId ? adjustmentDate : contractDate,
      adjustmentReason: editingContractId ? adjustmentReason : '',
    });

    resetForm();
    setNotice(t.contractSavedToast);
  };

  const handleConfirmCancel = async (contractId: string) => {
    setNotice(null);
    setErrorMsg(null);
    await onCancelContract(contractId, cancelDate, cancelReason);
    if (editingContractId === contractId) {
      resetForm();
    }
    setCancelTargetId(null);
    setCancelReason('');
    setNotice(t.contractCancelledToast);
  };

  const getStatusBadge = (s: ContractStatus) => {
    if (s === 'cancelled') {
      return (
        <span className="inline-flex px-2 py-0.5 rounded text-[11px] font-semibold bg-red-50 text-red-700 border border-red-200">
          {t.contractStatusCancelled}
        </span>
      );
    }
    if (s === 'completed') {
      return (
        <span className="inline-flex px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
          {t.contractStatusCompleted}
        </span>
      );
    }
    return (
      <span className="inline-flex px-2 py-0.5 rounded text-[11px] font-semibold bg-blue-50 text-blue-800 border border-blue-200">
        {t.contractStatusActive}
      </span>
    );
  };

  const getActionLabel = (action: ContractHistoryAction): string => {
    switch (action) {
      case 'REGISTERED':
        return t.contractActionRegistered;
      case 'AMOUNT_INCREASED':
        return t.contractActionIncreased;
      case 'AMOUNT_DECREASED':
        return t.contractActionDecreased;
      case 'CANCELLED':
        return t.contractActionCancelled;
      case 'REACTIVATED':
        return t.contractActionReactivated;
      case 'DETAILS_UPDATED':
        return t.contractActionUpdated;
    }
  };

  return (
    <div className="space-y-6">
      {/* Header + Financial Year & Expenditure Head Selector */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-base font-bold text-[#0F2942]">{t.contractsSectionTitle}</h2>
            <p className="text-xs text-slate-600 mt-0.5">{t.contractsSectionSubtitle}</p>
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
              htmlFor="contract-year"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              {t.financialYearLabel}
            </label>
            <select
              id="contract-year"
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

          <div className="md:col-span-9">
            <label
              htmlFor="contract-head-select"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              {t.selectHeadLabel}
            </label>
            <select
              id="contract-head-select"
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
                    {s ? ` [${t.colFreeAvailable}: LKR ${formatCents(s.freeAvailableBalanceCents)}]` : ''}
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
        <>
          {/* Live Head Commitment Breakdown Strip */}
          {headSummary && (
            <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-bold text-[#0F2942]">
                  {financialYear} ·{' '}
                  <span className="font-mono-tabular">{headSummary.head.code}</span> —{' '}
                  {headSummary.head.name}
                </div>
                {headSummary.freeAvailableBalanceCents <= 0 && (
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>{t.negativeFreeBalanceWarning}</span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-2 border-t border-slate-100 text-xs">
                <div>
                  <div className="text-slate-500">{t.totalAvailableLabel}</div>
                  <div className="mt-0.5 font-mono-tabular font-bold text-[#0F2942]">
                    LKR {formatCents(headSummary.totalAvailableAllocationCents)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">{t.colTotalContracted}</div>
                  <div className="mt-0.5 font-mono-tabular font-semibold text-slate-900">
                    LKR {formatCents(headSummary.totalContractedAmountCents)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">{t.contractedPaidLabel}</div>
                  <div className="mt-0.5 font-mono-tabular font-semibold text-slate-900">
                    LKR {formatCents(headSummary.contractedPaidCents)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">{t.colPaidExpenditure}</div>
                  <div className="mt-0.5 font-mono-tabular font-semibold text-slate-900">
                    LKR {formatCents(headSummary.totalPaidExpenditureCents)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">{t.unpaidCommitmentsLabel}</div>
                  <div className="mt-0.5 font-mono-tabular font-bold text-amber-800">
                    LKR {formatCents(headSummary.remainingUnpaidContractedCents)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">{t.freeAvailableLabel}</div>
                  <div
                    className={`mt-0.5 font-mono-tabular font-bold ${
                      headSummary.freeAvailableBalanceCents < 0
                        ? 'text-red-700'
                        : 'text-emerald-700'
                    }`}
                  >
                    LKR {formatCents(headSummary.freeAvailableBalanceCents)}
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Register / Edit Contracted Project Form */}
          <form
            onSubmit={handleSubmit}
            className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-[#0F2942]">
                {editingContractId ? t.editContractTitle : t.registerContractTitle} ({financialYear})
              </h3>
              {editingContractId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-xs font-semibold text-slate-600 hover:text-slate-900 px-2.5 py-1 border border-slate-300 rounded-lg"
                >
                  {t.cancelEditBtn}
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
              <div className="md:col-span-3">
                <label
                  htmlFor="contract-proj-no"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {t.contractProjectNumberLabel}
                </label>
                <input
                  id="contract-proj-no"
                  type="text"
                  value={projectNumber}
                  onChange={(e) => setProjectNumber(e.target.value)}
                  placeholder="PRJ/2026/01"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                />
              </div>

              <div className="md:col-span-5">
                <label
                  htmlFor="contract-proj-name"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {t.contractProjectNameLabel} *
                </label>
                <input
                  id="contract-proj-name"
                  type="text"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  required
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                />
              </div>

              <div className="md:col-span-4">
                <label
                  htmlFor="contract-contractor"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {t.contractContractorLabel}
                </label>
                <input
                  id="contract-contractor"
                  type="text"
                  value={contractorName}
                  onChange={(e) => setContractorName(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                />
              </div>

              <div className="md:col-span-4">
                <label
                  htmlFor="contract-amount"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {t.contractAmountLabel} *
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono-tabular font-semibold text-slate-500">
                    LKR
                  </span>
                  <input
                    id="contract-amount"
                    type="text"
                    inputMode="decimal"
                    value={contractAmountInput}
                    onChange={(e) => setContractAmountInput(e.target.value)}
                    placeholder="0.00"
                    required
                    className="w-full pl-12 pr-3 py-2 text-sm font-mono-tabular text-right bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                  />
                </div>
              </div>

              <div className="md:col-span-3">
                <label
                  htmlFor="contract-date"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {t.contractDateLabel}
                </label>
                <input
                  id="contract-date"
                  type="date"
                  value={contractDate}
                  onChange={(e) => setContractDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                />
              </div>

              <div className="md:col-span-2">
                <label
                  htmlFor="contract-status"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {t.contractStatusLabel}
                </label>
                <select
                  id="contract-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as ContractStatus)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                >
                  <option value="active">{t.contractStatusActive}</option>
                  <option value="completed">{t.contractStatusCompleted}</option>
                  <option value="cancelled">{t.contractStatusCancelled}</option>
                </select>
              </div>

              <div className="md:col-span-3">
                <label
                  htmlFor="contract-desc"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {t.contractDescLabel}
                </label>
                <input
                  id="contract-desc"
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                />
              </div>

              {editingContractId && (
                <>
                  <div className="md:col-span-3">
                    <label
                      htmlFor="contract-adj-date"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      {t.adjustmentDateLabel}
                    </label>
                    <input
                      id="contract-adj-date"
                      type="date"
                      value={adjustmentDate}
                      onChange={(e) => setAdjustmentDate(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                    />
                  </div>
                  <div className="md:col-span-9">
                    <label
                      htmlFor="contract-adj-reason"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      {t.adjustmentReasonLabel}
                    </label>
                    <input
                      id="contract-adj-reason"
                      type="text"
                      value={adjustmentReason}
                      onChange={(e) => setAdjustmentReason(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                    />
                  </div>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163a5c] transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>{t.saveContractBtn}</span>
              </button>
            </div>
          </form>

          {/* Contracted Projects List */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h3 className="text-sm font-bold text-[#0F2942]">
                {t.projectContractsReportTitle} · {financialYear} ({filteredContracts.length})
              </h3>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={t.headSearchPlaceholder}
                    className="pl-8 pr-7 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <select
                  value={listHeadFilter}
                  onChange={(e) => setListHeadFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                >
                  <option value="all">{t.selectHeadLabel} (All)</option>
                  {orderedHeads.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.code} — {h.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {filteredContracts.length === 0 ? (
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
                      <th className="py-2.5 px-3 text-right">{t.colActions}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredContracts.map((cs) => {
                      const c = cs.contract;
                      const isCancelling = cancelTargetId === c.id;
                      return (
                        <tr key={c.id} className="hover:bg-slate-50/70 align-top">
                          <td className="py-2.5 px-3 whitespace-nowrap font-mono-tabular text-slate-700">
                            {c.contractDate}
                          </td>
                          <td className="py-2.5 px-3">
                            {c.projectNumber && (
                              <div className="font-mono-tabular font-semibold text-[#0F2942]">
                                {c.projectNumber}
                              </div>
                            )}
                            <div className="font-semibold text-slate-900">{c.projectName}</div>
                            {c.description && (
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {c.description}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="font-mono-tabular font-semibold text-[#0F2942]">
                              {cs.head?.code ?? '—'}
                            </span>
                            {cs.head && (
                              <div className="text-[11px] text-slate-600">{cs.head.name}</div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-slate-800">{c.contractorName || '—'}</td>
                          <td className="py-2.5 px-3 whitespace-nowrap">{getStatusBadge(c.status)}</td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap font-mono-tabular font-semibold text-slate-900">
                            {formatCents(c.contractAmountCents)}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap font-mono-tabular text-emerald-700 font-semibold">
                            {formatCents(cs.paidCents)}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap font-mono-tabular font-bold text-[#0F2942]">
                            {formatCents(cs.remainingUnpaidCents)}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            {isCancelling ? (
                              <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-left space-y-2 min-w-[230px]">
                                <div className="text-[11px] font-semibold text-red-800">
                                  {t.contractCancelPrompt}
                                </div>
                                <input
                                  type="date"
                                  value={cancelDate}
                                  onChange={(e) => setCancelDate(e.target.value)}
                                  className="w-full px-2 py-1 text-xs font-mono-tabular bg-white border border-red-200 rounded"
                                />
                                <input
                                  type="text"
                                  value={cancelReason}
                                  onChange={(e) => setCancelReason(e.target.value)}
                                  placeholder={t.adjustmentReasonLabel}
                                  className="w-full px-2 py-1 text-xs bg-white border border-red-200 rounded"
                                />
                                <div className="flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleConfirmCancel(c.id)}
                                    className="px-2 py-1 text-[11px] font-semibold bg-red-700 text-white rounded hover:bg-red-800"
                                  >
                                    {t.confirmCancelContractBtn}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setCancelTargetId(null)}
                                    className="px-2 py-1 text-[11px] font-medium bg-white text-slate-700 border border-slate-300 rounded"
                                  >
                                    {t.cancelBtn}
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleStartEdit(c)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#0F2942] bg-slate-100 hover:bg-slate-200 rounded-md"
                                >
                                  <Edit3 className="w-3 h-3" />
                                  <span>{t.actionEdit}</span>
                                </button>
                                {c.status !== 'cancelled' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setCancelTargetId(c.id);
                                      setCancelDate(new Date().toISOString().slice(0, 10));
                                      setCancelReason('');
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-md"
                                  >
                                    <Ban className="w-3 h-3" />
                                    <span>{t.cancelContractBtn}</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Contract Adjustment & Cancellation History */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200">
              <h3 className="text-sm font-bold text-[#0F2942]">
                {t.contractHistoryTitle} · {financialYear}
              </h3>
            </div>

            {yearHistory.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-600">{t.noContractHistoryText}</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-700">
                      <th className="py-2.5 px-3">{t.colDate}</th>
                      <th className="py-2.5 px-3">{t.contractProjectNameLabel}</th>
                      <th className="py-2.5 px-3">{t.colHeadCode}</th>
                      <th className="py-2.5 px-3">{t.contractStatusLabel}</th>
                      <th className="py-2.5 px-3">{t.adjustmentReasonLabel}</th>
                      <th className="py-2.5 px-3 text-right">{t.contractAmountLabel}</th>
                      <th className="py-2.5 px-3 text-right">Δ Commitment</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {yearHistory.map((entry) => {
                      const c = contractMap.get(entry.contractId);
                      const h = headMap.get(entry.expenditureHeadId);
                      return (
                        <tr key={entry.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3 whitespace-nowrap font-mono-tabular text-slate-700">
                            {entry.date}
                          </td>
                          <td className="py-2.5 px-3 font-medium text-slate-900">
                            {c ? `${c.projectNumber ? `${c.projectNumber} · ` : ''}${c.projectName}` : entry.contractId}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap font-mono-tabular font-semibold text-[#0F2942]">
                            {h?.code ?? '—'}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap font-semibold text-slate-700">
                            {getActionLabel(entry.actionType)}
                          </td>
                          <td className="py-2.5 px-3 text-slate-700">{entry.reason}</td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap font-mono-tabular">
                            {entry.previousAmountCents > 0 &&
                            entry.previousAmountCents !== entry.newAmountCents
                              ? `${formatCents(entry.previousAmountCents)} → ${formatCents(entry.newAmountCents)}`
                              : formatCents(entry.newAmountCents)}
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right whitespace-nowrap font-mono-tabular font-semibold ${
                              entry.deltaCommitmentCents < 0
                                ? 'text-emerald-700'
                                : entry.deltaCommitmentCents > 0
                                  ? 'text-amber-800'
                                  : 'text-slate-600'
                            }`}
                          >
                            {entry.deltaCommitmentCents > 0 ? '+' : ''}
                            {formatCents(entry.deltaCommitmentCents)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
