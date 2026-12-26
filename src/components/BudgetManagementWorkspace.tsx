import { Eye } from 'lucide-react';
import { useMemo, useState } from 'react';
import { TranslationStrings } from '../i18n/translations';
import { UserRole } from '../config/authConfig';
import { SaveContractInput } from '../services/budgetRepository';
import {
  BudgetLedgerSnapshot,
  BudgetSectionTab,
  FundTransferInput,
} from '../types/budget';
import { Language, VoucherRecord } from '../types/voucher';
import { getAvailableFinancialYears } from '../utils/budgetLedger';
import { AnnualBudgetManager } from './budget/AnnualBudgetManager';
import { BudgetSummaryReports } from './budget/BudgetSummaryReports';
import { ContractedProjectsManager } from './budget/ContractedProjectsManager';
import { ExpenditureHeadManager } from './budget/ExpenditureHeadManager';
import { FundTransferManager } from './budget/FundTransferManager';

interface BudgetManagementWorkspaceProps {
  snapshot: BudgetLedgerSnapshot;
  vouchers: VoucherRecord[];
  lang: Language;
  t: TranslationStrings;
  userRole?: UserRole;
  onSaveHead: (input: {
    id?: string;
    code: string;
    name: string;
    parentHeadId?: string | null;
    notes?: string;
  }) => Promise<void>;
  onToggleHeadActive: (headId: string, isActive: boolean) => Promise<void>;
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
  onSaveContract: (input: SaveContractInput) => Promise<void>;
  onCancelContract: (contractId: string, date: string, reason: string) => Promise<void>;
  onTransferFunds: (input: FundTransferInput) => Promise<void>;
}

export function BudgetManagementWorkspace({
  snapshot,
  vouchers,
  lang,
  t,
  userRole = 'admin',
  onSaveHead,
  onToggleHeadActive,
  onSetInitialAllocation,
  onAddAdditionalFunds,
  onSaveContract,
  onCancelContract,
  onTransferFunds,
}: BudgetManagementWorkspaceProps) {
  const isOfficer = userRole === 'officer';
  const [activeTab, setActiveTab] = useState<BudgetSectionTab>('heads');
  const [financialYear, setFinancialYear] = useState<string>(() =>
    new Date().getFullYear().toString()
  );

  const availableYears = useMemo(
    () => getAvailableFinancialYears(snapshot, vouchers),
    [snapshot, vouchers]
  );

  const tabs: Array<{ id: BudgetSectionTab; label: string }> = [
    { id: 'heads', label: t.tabHeads },
    { id: 'allocations', label: t.tabAllocations },
    { id: 'contracts', label: t.tabContracts },
    { id: 'transfers', label: t.tabTransfers },
    { id: 'summary', label: t.tabSummary },
  ];

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <div className="no-print space-y-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F2942] tracking-tight">
            {activeTab === 'heads' && t.headsSectionTitle}
            {activeTab === 'allocations' && t.allocationsSectionTitle}
            {activeTab === 'contracts' && t.contractsSectionTitle}
            {activeTab === 'transfers' && t.transfersSectionTitle}
            {activeTab === 'summary' && t.summarySectionTitle}
          </h1>
          <p className="mt-1 text-sm text-slate-600">{t.councilFull}</p>
        </div>

        {/* Section Tabs */}
        <div
          role="tablist"
          aria-label="Budget Management Sections"
          className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-200/70 rounded-xl w-fit"
        >
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-white text-[#0F2942] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {activeTab === 'heads' && (
        <ExpenditureHeadManager
          heads={snapshot.heads}
          t={t}
          onSaveHead={onSaveHead}
          onToggleActive={onToggleHeadActive}
        />
      )}

      {activeTab === 'allocations' && (
        <AnnualBudgetManager
          snapshot={snapshot}
          financialYear={financialYear}
          availableYears={availableYears}
          onYearChange={setFinancialYear}
          lang={lang}
          t={t}
          onSetInitialAllocation={onSetInitialAllocation}
          onAddAdditionalFunds={onAddAdditionalFunds}
        />
      )}

      {activeTab === 'contracts' && (
        <ContractedProjectsManager
          snapshot={snapshot}
          financialYear={financialYear}
          availableYears={availableYears}
          onYearChange={setFinancialYear}
          lang={lang}
          t={t}
          onSaveContract={onSaveContract}
          onCancelContract={onCancelContract}
        />
      )}

      {activeTab === 'transfers' && (
        <FundTransferManager
          snapshot={snapshot}
          financialYear={financialYear}
          availableYears={availableYears}
          onYearChange={setFinancialYear}
          lang={lang}
          t={t}
          onTransfer={onTransferFunds}
        />
      )}

      {activeTab === 'summary' && (
        <BudgetSummaryReports
          snapshot={snapshot}
          financialYear={financialYear}
          availableYears={availableYears}
          onYearChange={setFinancialYear}
          t={t}
        />
      )}
    </main>
  );
}
