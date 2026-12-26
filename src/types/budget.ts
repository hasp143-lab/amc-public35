export interface ExpenditureHead {
  id: string;
  code: string;
  name: string;
  parentHeadId: string | null;
  notes?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AnnualBudgetAllocation {
  id: string;
  financialYear: string;
  expenditureHeadId: string;
  initialAllocationCents: number;
  createdAt: string;
  updatedAt: string;
}

export type BudgetTransactionType =
  | 'INITIAL_ALLOCATION_SET'
  | 'ADDITIONAL_FUNDS'
  | 'TRANSFER_OUT'
  | 'TRANSFER_IN'
  | 'VOUCHER_PAYMENT'
  | 'VOUCHER_REVERSAL';

export interface BudgetTransaction {
  id: string;
  financialYear: string;
  expenditureHeadId: string;
  type: BudgetTransactionType;
  amountCents: number;
  date: string;
  description: string;
  voucherId?: string;
  voucherNumber?: string;
  contractId?: string;
  transferId?: string;
  counterpartyHeadId?: string;
  createdAt: string;
}

export type ContractStatus = 'active' | 'completed' | 'cancelled';

export interface ContractedProject {
  id: string;
  projectNumber: string;
  projectName: string;
  expenditureHeadId: string;
  financialYear: string;
  contractorName: string;
  initialAllocationCents?: number;
  contractAmountCents: number;
  contractDate: string;
  status: ContractStatus;
  description: string;
  createdAt: string;
  updatedAt: string;
}

export type ContractHistoryAction =
  | 'REGISTERED'
  | 'AMOUNT_INCREASED'
  | 'AMOUNT_DECREASED'
  | 'CANCELLED'
  | 'REACTIVATED'
  | 'DETAILS_UPDATED';

export interface ContractHistoryEntry {
  id: string;
  contractId: string;
  financialYear: string;
  expenditureHeadId: string;
  actionType: ContractHistoryAction;
  previousAmountCents: number;
  newAmountCents: number;
  deltaCommitmentCents: number;
  date: string;
  reason: string;
  createdAt: string;
}

export interface ContractSummary {
  contract: ContractedProject;
  head?: ExpenditureHead;
  initialAllocationCents: number;
  contractAmountCents: number;
  paidCents: number;
  remainingUnpaidCents: number;
  effectiveCommittedCents: number;
  availableBalanceCents: number;
}

export interface FundTransferInput {
  financialYear: string;
  fromExpenditureHeadId: string;
  toExpenditureHeadId: string;
  amountCents: number;
  date: string;
  description: string;
}

export interface BudgetHeadSummary {
  head: ExpenditureHead;
  parentHead?: ExpenditureHead;
  financialYear: string;
  initialAllocationCents: number;
  additionalFundsCents: number;
  transferredInCents: number;
  transferredOutCents: number;
  totalAvailableAllocationCents: number;
  totalPaidExpenditureCents: number;
  remainingBalanceCents: number;
  totalContractedAmountCents: number;
  contractedPaidCents: number;
  remainingUnpaidContractedCents: number;
  uncommittedPaidCents: number;
  freeAvailableBalanceCents: number;
  hasActivity: boolean;
}

export interface BudgetLedgerSnapshot {
  heads: ExpenditureHead[];
  allocations: AnnualBudgetAllocation[];
  transactions: BudgetTransaction[];
  contracts: ContractedProject[];
  contractHistory: ContractHistoryEntry[];
}

export type BudgetSectionTab = 'heads' | 'allocations' | 'contracts' | 'transfers' | 'summary';
