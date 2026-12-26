export type DmsAdapterMode = 'local' | 'supabase';

export type OfficerRoleCode =
  | 'admin'
  | 'subject_officer'
  | 'technical_officer'
  | 'assistant_technical_officer'
  | 'municipal_engineer'
  | 'accountant'
  | 'commissioner'
  | 'mayor'
  | 'planning_officer'
  | 'viewer';

export interface DesignationEntry {
  id: string;
  titleSi: string;
  titleEn: string;
  roleCode: OfficerRoleCode;
  canApprove: boolean;
  canRecommend: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OfficerDirectoryEntry {
  id: string;
  displayName: string;
  email: string;
  designationId: string;
  roleCode: OfficerRoleCode;
  isActive: boolean;
  firebaseUid?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TaxRateHistoryEntry {
  id: string;
  ssclRatePercent: number;
  vatRatePercent: number;
  effectiveFrom: string; // YYYY-MM-DD
  notes: string;
  createdBy: string;
  createdAt: string;
}

export interface VoucherTaxSnapshot {
  voucherId: string;
  voucherDate: string;
  ssclRatePercent: number;
  vatRatePercent: number;
  effectiveFrom: string;
  capturedAt: string;
}

export type ProjectFolderStatus =
  | 'active'
  | 'delayed'
  | 'completed'
  | 'closed';

export interface ProjectFolderNumberHistory {
  number: string;
  type: 'temporary' | 'permanent_agreement';
  assignedAt: string;
  reason: string;
  agreementId?: string;
}

export interface SubjectClerkAssignmentRecord {
  id: string;
  projectFolderId: string;
  folderNumberAtChange: string;
  previousSubjectOfficerId?: string;
  previousSubjectOfficerName?: string;
  newSubjectOfficerId: string;
  newSubjectOfficerName: string;
  effectiveDate: string; // YYYY-MM-DD
  reason: string;
  changedBy: string;
  changeType: 'initial_assignment' | 'transfer';
  createdAt: string;
}

export interface ProjectFolder {
  id: string;
  activeFolderNumber: string; // Starts as TMP-YYYY-001; promoted to AMC/DD/2/1/6/1/N/YYYY after agreement confirmation
  temporaryFolderNumber: string;
  permanentAgreementNumber?: string;
  agreementId?: string;
  contractId?: string;
  expenditureHeadId?: string;
  financialYear: string;
  workName: string;
  assignedTechnicalOfficerId: string;
  assignedAssistantTechnicalOfficerId: string;
  subjectOfficerId: string;
  subjectOfficerHistory?: SubjectClerkAssignmentRecord[];
  status: ProjectFolderStatus;
  agreementAmountCents?: number;
  agreementDate?: string;
  completionDueDate?: string;
  maintenancePeriodMonths?: number;
  maintenanceEndDate?: string;
  physicalProgressPercent: number; // Entered directly by Technical Officer (never auto-computed)
  manualFinancialProgressTotalCents?: number; // Single total entered by Subject Officer in Weekly Saturday Report
  referenceHistory: ProjectFolderNumberHistory[];
  closureReleaseVoucherDocId?: string;
  closedAt?: string;
  closedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export type ProjectDocumentSection =
  | 'letters'
  | 'estimates'
  | 'fsc'
  | 'agreement'
  | 'vouchers'
  | 'progress'
  | 'bills'
  | 'completion'
  | 'deposits'
  | 'project_file';

export type ProjectDocumentStatus =
  | 'draft'
  | 'saved'
  | 'routed'
  | 'returned_for_correction'
  | 'recommended'
  | 'approved'
  | 'rejected'
  | 'cancelled';

export interface ProjectDocument {
  id: string;
  projectFolderId: string;
  folderNumberAtSave: string;
  section: Exclude<ProjectDocumentSection, 'project_file'>;
  documentNumber?: number; // Sequential per folder — assigned ONLY when saved (never to drafts!)
  documentCode?: string; // Formatted e.g. "DOC-001"
  title: string;
  summary: string;
  status: ProjectDocumentStatus;
  savedAt?: string; // Determines permanent save order
  createdBy: string;
  updatedAt: string;
  // External/linked record pointers (reuses existing modules)
  linkedAgreementId?: string;
  linkedVoucherId?: string;
  // Optional attached file data (stored locally/object storage; never mutates original PDFs)
  attachmentName?: string;
  attachmentMimeType?: string;
  attachmentSize?: number;
  attachmentDataUrl?: string;
  estimatedPageCount: number; // Used for continuous combined project file pagination
  // Section-specific structured payload
  metadata?: {
    estimateNumber?: string;
    estimateDate?: string;
    estimateAmountCents?: number;
    preparerName?: string;

    fscCommitteeDate?: string;
    fscProposalNumber?: string;
    fscReason?: string;
    fscLegalProvisions?: string;
    fscExpenditureHead?: string;
    fscRemainingAllocationCents?: number;
    fscQuotations?: string;
    fscRecommendation?: string;
    fscDecision?: string;
    fscDepartmentHeadSigned?: boolean;
    fscCommissionerAgendaApproved?: boolean;
    fscWorkPath?: 'society_planning' | 'procurement_accounts';

    depositType?: 'cash_deposit' | 'bank_guarantee';
    depositReference?: string;
    depositAmountCents?: number;
    depositBankName?: string;
    depositExpiryDate?: string;

    progressDate?: string;
    progressPercent?: number;
    progressWorkDetails?: string;
    progressPhotoNames?: string[];

    billType?: 'interim' | 'final';
    billAmountCents?: number;
    technicalRecommendedCents?: number;
    deductionsCents?: number;
    deductionsReason?: string;
    retentionCents?: number;
    previousPaymentsCents?: number;
    recommendedPayableCents?: number;
    remainingBalanceCents?: number;

    completionDate?: string;
    completionFinalBillAmountCents?: number;
    completionFinalBillDate?: string;
    completionMaintenanceEndDate?: string;
    completionQualityCertified?: boolean;
    completionPart1ToSigned?: boolean;
    completionPart2SubjectVerified?: boolean;
    completionPart3EngineerRecommended?: boolean;
    completionPart4CommissionerApproved?: boolean;

    isReleaseVoucher?: boolean;
    cancelReason?: string;
  };
}

export type RoutingActionType =
  | 'recommend_and_return'
  | 'approve_and_return'
  | 'reject_and_return'
  | 'return_for_correction'
  | 'provide_info_and_return'
  | 'forward_and_return';

export interface RoutingRecord {
  id: string;
  projectFolderId: string;
  folderNumber: string;
  documentId: string;
  documentReference: string; // e.g. "DOC-003"
  senderOfficerId: string;
  senderLabel: string;
  recipientOfficerId: string;
  recipientDesignationId: string;
  recipientLabel: string;
  reasonForRouting: string;
  actionType: RoutingActionType;
  status: 'pending' | 'completed';
  outcome?: string;
  comments: string;
  createdAt: string;
  completedAt?: string;
  isRead: boolean;
  returnedToSubjectOfficer: boolean; // Always true once completed — no direct officer-to-officer routing
}

export interface SignedAgreementExtraction {
  agreementId: string;
  projectFolderId: string;
  contractorName: string;
  workName: string;
  agreementNumber: string;
  agreementDate: string;
  agreementAmountCents: number;
  completionDueDate: string;
  maintenancePeriodMonths: number;
  depositInfo: string;
  retentionInfo: string;
  otherDetails: string;
  verifiedByHuman: boolean;
  verifiedBy?: string;
  verifiedAt?: string;
  updatedAt: string;
}

export interface WeeklySaturdayEntry {
  id: string;
  projectFolderId: string;
  saturdayDate: string; // YYYY-MM-DD
  completionPercent: number;
  enteredBy: string;
  updatedAt: string;
}

export type NotificationCategory =
  | 'assignment'
  | 'document_routed'
  | 'recommendation'
  | 'approval'
  | 'returned'
  | 'correction'
  | 'message'
  | 'deadline';

export type DeadlineUrgency = 'reminder_14d' | 'reminder_7d' | 'due_today' | 'overdue' | 'info';

export interface NotificationRecord {
  id: string;
  category: NotificationCategory;
  urgency: DeadlineUrgency;
  titleSi: string;
  titleEn: string;
  bodySi: string;
  bodyEn: string;
  recipientOfficerId?: string;
  projectFolderId?: string;
  documentId?: string;
  dateIso: string; // Sri Lankan date YYYY-MM-DD
  isRead: boolean;
  isDerived?: boolean;
  createdAt: string;
}

export interface UnifiedPmsState {
  version: number;
  designations: DesignationEntry[];
  officers: OfficerDirectoryEntry[];
  taxRateHistory: TaxRateHistoryEntry[];
  voucherTaxSnapshots: Record<string, VoucherTaxSnapshot>;
  projectFolders: ProjectFolder[];
  documents: ProjectDocument[];
  routingRecords: RoutingRecord[];
  agreementExtractions: Record<string, SignedAgreementExtraction>;
  weeklySaturdayEntries: WeeklySaturdayEntry[];
  notifications: NotificationRecord[];
  subjectClerkAssignmentHistory: SubjectClerkAssignmentRecord[];
}
