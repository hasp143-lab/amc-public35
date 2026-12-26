export type Language = 'si' | 'en';

export type ContractorCategory =
  | 'community_society'
  | 'contractor_institution'
  | 'individual_contractor'
  | 'supplier';

export type TaxCalculationBasis = 'direct_on_gross' | 'vat_on_gross_plus_sscl';

export type VoucherPaymentStatus = 'draft' | 'paid' | 'cancelled';

export type WithholdingMethod = 'percentage' | 'fixed';

export interface AdditionalWithholding {
  id: string;
  reason: string;
  method: WithholdingMethod;
  valueInput: string;
}

export interface ComputedWithholdingLine {
  id: string;
  reason: string;
  method: WithholdingMethod;
  valueInput: string;
  percentDisplay: string;
  amountCents: number;
  valid: boolean;
  error?: string;
}

export interface VoucherLineItem {
  id: string;
  dateOrRef: string;
  description: string;
  amountInput: string;
  isNonRetainable?: boolean;
  isTaxExempt?: boolean;
  isMainParticulars?: boolean;
}

export interface VoucherRecord {
  id: string;
  isDemo?: boolean;
  voucherNumber: string;
  voucherDate: string;
  chequeNumber: string;
  chequeDate: string;
  projectNumber: string;
  projectName: string;
  voteHead: string;
  objectCode?: string;
  department: string;
  station?: string;
  warrantRef?: string;
  contractorCategory: ContractorCategory;
  contractorName: string;
  contractorAddress: string;
  contractorRegOrNic: string;
  contractorVatReg: string;
  paymentParticulars: string;
  lineItems: VoucherLineItem[];
  grossAmountInput: string;
  enableSscl: boolean;
  enableVat: boolean;
  taxBasis: TaxCalculationBasis;
  retentionPercentInput: string;
  retentionAmountInput: string;
  additionalWithholdings?: AdditionalWithholding[];
  otherDeductionsInput: string;
  otherDeductionsLabel: string;
  reverseNotes: string;
  payeeReceiptName: string;
  stampDutyNote: string;
  expenditureHeadId?: string;
  contractId?: string;
  financialYear?: string;
  paymentStatus?: VoucherPaymentStatus;
  paidDate?: string;
  ssclRatePercent?: number;
  vatRatePercent?: number;
  taxRateEffectiveFrom?: string;
  createdAt: string;
  updatedAt: string;
}

export interface VoucherCalculations {
  grossCents: number;
  taxableGrossCents: number;
  taxExemptGrossCents: number;
  retentionEligibleCents: number;
  nonRetainableCents: number;
  ssclRatePercent: number;
  ssclCents: number;
  ssclBasisCents: number;
  vatRatePercent: number;
  vatCents: number;
  vatBasisCents: number;
  totalTaxesCents: number;
  grossWithTaxesCents: number;
  retentionPercent: number;
  retentionPercentDisplay: string;
  retentionCents: number;
  additionalWithholdings: ComputedWithholdingLine[];
  additionalWithholdingsTotalCents: number;
  otherDeductionsCents: number;
  totalDeductionsCents: number;
  netPayableCents: number;
  paymentDistributionBalanced: boolean;
  isValid: boolean;
  validationErrors: string[];
  netPayableSinhalaWords: string;
  netPayableEnglishWords: string;
  grossWithTaxesSinhalaWords: string;
}

export interface SignatureSlotConfig {
  id: string;
  labelSi: string;
  labelEn: string;
  enabled: boolean;
}

export interface General35LayoutConfig {
  formCodeSinhala: string;
  formCodeEnglish: string;
  councilNameSinhala: string;
  councilNameEnglish: string;
  departmentSinhala: string;
  departmentEnglish: string;
  printLanguage: 'si' | 'en' | 'bilingual';
  printFontStyle: 'serif' | 'sans';
  showFormBorders: boolean;
  marginTopMm: number;
  marginBottomMm: number;
  marginSideMm: number;
  frontHeadingSinhala: string;
  frontHeadingEnglish: string;
  frontCertificationTextSi: string;
  frontCertificationTextEn: string;
  frontSignatureLabels: SignatureSlotConfig[];
  reverseHeadingSinhala: string;
  reverseHeadingEnglish: string;
  reverseCertificationTextSi: string;
  reverseCertificationTextEn: string;
  reverseSignatureLabels: SignatureSlotConfig[];
  showReverseFrrNotice?: boolean;
  showReversePayeeReceipt: boolean;
  showReverseTaxSchedule: boolean;
  showReverseVoteSummary: boolean;
}

export type AppView =
  | 'dashboard'
  | 'projects'
  | 'registry'
  | 'editor'
  | 'preview'
  | 'budget'
  | 'agreements'
  | 'weekly'
  | 'reports'
  | 'admin'
  | 'config';
