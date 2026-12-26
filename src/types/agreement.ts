export type AgreementStatus = 'draft' | 'signed' | 'amended' | 'terminated';

export interface AgreementAmendment {
  id: string;
  agreementId: string;
  originalFileNumber: string;
  amendmentNumber: string;
  amendmentDate: string;
  amendmentTime: string;
  description: string;
  reason: string;
  previousAmountCents: number;
  revisedAmountCents?: number;
  revisedCompletionMonths?: number;
  revisedCompletionDays?: number;
  revisedCompletionDate?: string;
  createdByUid: string;
  createdByEmail: string;
  createdByName: string;
  createdAt: string;
}

export interface AgreementRecord {
  id: string;
  contractId?: string; // Optional link to ContractedProject
  fileNumber: string; // Format: AMC/DD/2/1/6/1/1/2026 (configurable unpadded sequence)
  agreementDate: string;
  financialYear: string;
  expenditureHeadId: string;
  projectNumber: string;
  projectName: string;
  contractorName: string; // Society / contractor name (populated in all 5 occurrences)
  contractorAddress: string;
  contractAmountCents: number;

  // Periods
  maintenancePeriodMonths?: number;
  maintenancePeriodDays?: number;
  completionPeriodMonths?: number;
  completionPeriodDays?: number;

  // Commissioner (historical snapshot per agreement, default "නුපේ හේවගේ රෝයි නිශාන්ත")
  commissionerName: string;
  commissionerPosition: string;

  status: AgreementStatus;
  signedDate?: string;
  notes?: string;
  amendments?: AgreementAmendment[];
  createdAt: string;
  updatedAt: string;
}

export interface AgreementCounterState {
  year: string;
  lastSequence: number;
  lastFileNumber: string;
  initialSetupDone: boolean;
  nextSequence: number;
  nextFileNumber: string;
}

export interface CommissionerSettings {
  name: string;
  position: string;
}

export interface TrustedServerTime {
  year: string;
  date: string;
  time: string;
  isoUtc: string;
}
