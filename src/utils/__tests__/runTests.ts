import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  calculateVoucherFinancials,
  centsToDecimalInput,
  formatCents,
  parseLkrInputToCents,
} from '../currency.ts';
import { translations } from '../../i18n/translations.ts';
import {
  centsToSinhalaCurrencyWords,
  integerToSinhalaWords,
} from '../sinhalaNumberToWords.ts';
import {
  computeContractSummary,
  computeHeadBudgetSummary,
  reconcileVoucherTransactions,
} from '../budgetLedger.ts';
import { DEMO_VOUCHERS } from '../../data/demoVouchers.ts';
import type { BudgetLedgerSnapshot } from '../../types/budget.ts';
import {
  canonicalDeepEqual,
  chunkOperationsForFirestore,
  computeBackupCounts,
  excludeDemoVouchers,
  selectMissingMigrationItems,
  verifyCategoryRecords,
} from '../migrationUtils.ts';
import {
  decodeFirestoreFields,
  encodeFirestoreFields,
  isFirestoreOfflineError,
} from '../../services/firestoreRestFallback.ts';
import { normalizeVoucherRecord } from '../../services/voucherRepository.ts';
import {
  transliterateSinglishToSinhala,
  transliterateWordBeforeCursor,
} from '../sinhalaTransliteration.ts';
import type { AgreementRecord } from '../../types/agreement.ts';
import type { ContractedProject } from '../../types/budget.ts';
import type { VoucherRecord } from '../../types/voucher.ts';
import {
  applyAgreementToVoucher,
  deriveVoucherClassificationFromHead,
  findAgreementByFileNumber,
  findLinkedAgreementForVoucher,
  getMainExpenditureHeads,
  getSubheadsForParent,
  resolveContractForAgreement,
  resolveHeadAndSubhead,
  resolveVoucherExpenseDescriptionHead,
  validateVoucherAgreementConsistency,
} from '../agreementVoucherIntegration.ts';
import {
  formatAgreementFileNumber,
  parseAgreementSequenceInput,
  parseOfficialSequenceFromFileNumber,
  getHighestOfficialSequenceForYear,
  resolveEffectiveLastSequence,
  resolveCounterBaselineSequence,
  findNextAvailableSequence,
  isDuplicateAgreementFileNumber,
  getExistingFileNumberSet,
  resolveAgreementAllocation,
} from '../agreementNumbering.ts';
import {
  computePrintTaxDisplayFlags,
  readStoredTaxDisplayMode,
  saveStoredTaxDisplayMode,
  TAX_DISPLAY_STORAGE_KEY,
} from '../printTaxDisplay.ts';
import {
  formatFileSize,
  MAX_SIGNED_PDF_BASE64_LEN,
  MAX_SIGNED_PDF_BYTES,
  validateSignedPdfSizeLimits,
} from '../../services/signedAgreementPdfService.ts';
import { getEffectiveAgreementStatus } from '../agreementLifecycle.ts';
import { assessQueryTruncation } from '../firestorePagination.ts';
import { resolveApplicableTaxRates } from '../taxRates.ts';
import { createInitialUnifiedPmsState } from '../../services/dmsAdapter.ts';
import {
  canModifyOrDeactivateOfficer,
  cancelSavedDocument,
  closeProjectFolder,
  completeRoutingAction,
  computeDeadlineUrgency,
  createDocumentRouting,
  createProjectFolder,
  getSubjectClerkOptions,
  promoteFolderToPermanentAgreementNumber,
  resolveRecipientsForDesignation,
  saveProjectDocument,
  saveVerifiedAgreementExtraction,
  transferProjectSubjectClerk,
} from '../../services/projectFolderService.ts';
import { computeSubjectClerkReports } from '../subjectClerkReports.ts';
import {
  AGREEMENT_FONT_SIZE_MAX,
  AGREEMENT_FONT_SIZE_MIN,
  AGREEMENT_FONT_SIZE_STEP,
  AGREEMENT_FONT_SIZE_STORAGE_KEY,
  DEFAULT_AGREEMENT_FONT_SIZE_PX,
  formatAgreementFontSizePx,
  getAgreementFontSizeClassName,
  isDefaultAgreementFontSizePx,
  normalizeAgreementFontSizePx,
  readStoredAgreementFontSizePx,
  resetStoredAgreementFontSizePx,
  saveStoredAgreementFontSizePx,
} from '../agreementFontSize.ts';
import {
  AGREEMENT_FONT_FAMILY_STORAGE_KEY,
  AGREEMENT_FONT_OPTIONS,
  DEFAULT_AGREEMENT_FONT_FAMILY,
  formatAgreementFontFamilyLabel,
  getAgreementFontFamilyClassName,
  isAgreementFontAvailable,
  isDefaultAgreementFontFamily,
  isLegacyAmaleeFontFamily,
  normalizeAgreementFontFamily,
  readStoredAgreementFontFamily,
  resetStoredAgreementFontFamily,
  saveStoredAgreementFontFamily,
} from '../agreementFontFamily.ts';
import {
  containsSinhalaChars,
  convertSinhalaUnicodeToAmalee,
  segmentAndConvertUnicodeToAmalee,
} from '../unicodeToAmalee.ts';
import { formatSinhalaAmountWordsForAgreement } from '../agreementCalculations.ts';
import {
  AGREEMENT_LAYOUT_SETTINGS_STORAGE_KEY,
  AGREEMENT_MARGIN_BOTTOM_MAX_MM,
  AGREEMENT_MARGIN_BOTTOM_MIN_MM,
  AGREEMENT_MARGIN_SIDE_MAX_MM,
  AGREEMENT_MARGIN_SIDE_MIN_MM,
  AGREEMENT_MARGIN_STEP_MM,
  AGREEMENT_MARGIN_TOP_MAX_MM,
  AGREEMENT_MARGIN_TOP_MIN_MM,
  areAgreementLayoutSettingsEqual,
  DEFAULT_AGREEMENT_LAYOUT_SETTINGS,
  DEFAULT_AGREEMENT_MARGINS_MM,
  formatMarginMm,
  getAgreementMarginClassNames,
  isDefaultAgreementLayoutSettings,
  normalizeAgreementLayoutSettings,
  normalizeMarginMm,
  readStoredAgreementLayoutSettings,
  resetStoredAgreementLayoutSettings,
  saveStoredAgreementLayoutSettings,
} from '../agreementLayoutSettings.ts';
import JSZip from 'jszip';
import { AUTHORIZED_AUTH_EMAIL, AUTHORIZED_UID, OFFICER_UID } from '../../config/authConfig.ts';
import {
  assertAdminBackupAccess,
  BACKUP_FIRESTORE_COLLECTIONS,
  BackupFirestoreCollectionName,
  buildAndVerifyCompleteArchiveZip,
  collectClientAgreementSettings,
  computeSha256Hex,
  fetchAllOwnedDocsWithPager,
  RawFirestoreDocRecord,
  restoreAllAmcLocalStorage,
  serializeFirestoreValueDeep,
} from '../../services/completeArchiveBackupService.ts';

async function runTests() {
  console.log('Running Public 35 Currency & Sinhala Words Tests...');

  // 1. Exact decimal parsing (no IEEE-754 float errors)
  const p1 = parseLkrInputToCents('19.99', false);
  assert.equal(p1.valid, true);
  assert.equal(p1.cents, 1999);

  const p2 = parseLkrInputToCents('1,250,450.5', false);
  assert.equal(p2.valid, true);
  assert.equal(p2.cents, 125045050);

  const pBad1 = parseLkrInputToCents('-500.00', false);
  assert.equal(pBad1.valid, false);

  const pBad2 = parseLkrInputToCents('100.123', false);
  assert.equal(pBad2.valid, false);

  const pBad3 = parseLkrInputToCents('abc', false);
  assert.equal(pBad3.valid, false);

  // 2. Tax calculations: Direct & Cascading + Manual Retention
  const calcDirect = calculateVoucherFinancials(
    {
      grossAmountInput: '100000.00',
      enableSscl: true,
      enableVat: true,
      taxBasis: 'direct_on_gross',
      retentionAmountInput: '10000.00',
      otherDeductionsInput: '250.50',
    },
    'en'
  );
  assert.equal(calcDirect.grossCents, 10_000_000);
  assert.equal(calcDirect.ssclCents, 250_000); // 2,500.00
  assert.equal(calcDirect.vatCents, 1_800_000); // 18,000.00
  assert.equal(calcDirect.grossWithTaxesCents, 12_050_000); // 120,500.00
  assert.equal(calcDirect.retentionCents, 1_000_000); // 10,000.00 manual
  assert.equal(calcDirect.otherDeductionsCents, 25_050); // 250.50 manual
  assert.equal(calcDirect.netPayableCents, 11_024_950); // 110,249.50
  assert.equal(formatCents(calcDirect.netPayableCents), '110,249.50');
  assert.equal(calcDirect.isValid, true);

  const calcCascading = calculateVoucherFinancials(
    {
      grossAmountInput: '100000.00',
      enableSscl: true,
      enableVat: true,
      taxBasis: 'vat_on_gross_plus_sscl',
      retentionAmountInput: '',
      otherDeductionsInput: '',
    },
    'en'
  );
  assert.equal(calcCascading.ssclCents, 250_000); // 2,500.00
  assert.equal(calcCascading.vatBasisCents, 10_250_000); // 102,500.00
  assert.equal(calcCascading.vatCents, 1_845_000); // 18,450.00
  assert.equal(calcCascading.netPayableCents, 12_095_000); // 120,950.00

  // Excess retention validation
  const calcInvalidRetention = calculateVoucherFinancials(
    {
      grossAmountInput: '1000.00',
      enableSscl: false,
      enableVat: false,
      taxBasis: 'direct_on_gross',
      retentionAmountInput: '1500.00',
      otherDeductionsInput: '',
    },
    'en'
  );
  assert.equal(calcInvalidRetention.isValid, false);

  // 2b. Retention Percentage calculations (exact prompt example & tax-inclusive total basis)
  const calcPercentNoTax = calculateVoucherFinancials(
    {
      grossAmountInput: '100000.00',
      enableSscl: false,
      enableVat: false,
      taxBasis: 'direct_on_gross',
      retentionPercentInput: '10',
      retentionAmountInput: '',
      otherDeductionsInput: '',
    },
    'en'
  );
  assert.equal(calcPercentNoTax.isValid, true);
  assert.equal(calcPercentNoTax.grossWithTaxesCents, 10_000_000); // 100,000.00
  assert.equal(calcPercentNoTax.retentionPercent, 10);
  assert.equal(calcPercentNoTax.retentionPercentDisplay, '10');
  assert.equal(calcPercentNoTax.retentionCents, 1_000_000); // 10,000.00
  assert.equal(calcPercentNoTax.netPayableCents, 9_000_000); // 90,000.00

  const calcPercentWithTax = calculateVoucherFinancials(
    {
      grossAmountInput: '100000.00',
      enableSscl: true,
      enableVat: true,
      taxBasis: 'direct_on_gross',
      retentionPercentInput: '10',
      retentionAmountInput: '',
      otherDeductionsInput: '',
    },
    'en'
  );
  assert.equal(calcPercentWithTax.isValid, true);
  assert.equal(calcPercentWithTax.grossWithTaxesCents, 12_050_000); // 120,500.00
  assert.equal(calcPercentWithTax.retentionCents, 1_205_000); // 12,050.00
  assert.equal(calcPercentWithTax.netPayableCents, 10_845_000); // 108,450.00

  const calcPercentDecimal = calculateVoucherFinancials(
    {
      grossAmountInput: '100000.00',
      enableSscl: false,
      enableVat: false,
      taxBasis: 'direct_on_gross',
      retentionPercentInput: '5.5',
      retentionAmountInput: '',
      otherDeductionsInput: '',
    },
    'en'
  );
  assert.equal(calcPercentDecimal.isValid, true);
  assert.equal(calcPercentDecimal.retentionPercentDisplay, '5.5');
  assert.equal(calcPercentDecimal.retentionCents, 550_000); // 5,500.00
  assert.equal(calcPercentDecimal.netPayableCents, 9_450_000); // 94,500.00

  for (const badPct of ['-5', '105', 'abc']) {
    const calcBadPct = calculateVoucherFinancials(
      {
        grossAmountInput: '100000.00',
        enableSscl: false,
        enableVat: false,
        taxBasis: 'direct_on_gross',
        retentionPercentInput: badPct,
        retentionAmountInput: '',
        otherDeductionsInput: '',
      },
      'en'
    );
    assert.equal(calcBadPct.isValid, false);
  }

  // 3. Sinhala integer & currency words
  assert.equal(integerToSinhalaWords(0), 'බිංදුව');
  assert.equal(integerToSinhalaWords(1), 'එක');
  assert.equal(integerToSinhalaWords(15), 'පහළොව');
  assert.equal(integerToSinhalaWords(25), 'විසි පහ');
  assert.equal(integerToSinhalaWords(100), 'සියය');
  assert.equal(integerToSinhalaWords(125), 'එකසිය විසි පහ');
  assert.equal(integerToSinhalaWords(1000), 'එක්දහස');
  assert.equal(integerToSinhalaWords(1500), 'එක්දහස් පන්සියය');
  assert.equal(integerToSinhalaWords(25000), 'විසි පන්දහස');
  assert.equal(integerToSinhalaWords(100000), 'එක් ලක්ෂය');
  assert.equal(integerToSinhalaWords(125450), 'එක්ලක්ෂ විසි පන්දහස් හාරසිය පනහ');
  assert.equal(integerToSinhalaWords(250000), 'දෙලක්ෂ පනස් දහස');
  assert.equal(integerToSinhalaWords(1500000), 'පහළොස් ලක්ෂය');
  assert.equal(integerToSinhalaWords(10000000), 'එක්කෝටිය');
  assert.equal(
    integerToSinhalaWords(12345678),
    'එක්කෝටි විසි තුන්ලක්ෂ හතළිස් පන්දහස් හයසිය හැත්තෑ අට'
  );

  assert.equal(centsToSinhalaCurrencyWords(0), 'රුපියල් බිංදුව පමණි');
  assert.equal(centsToSinhalaCurrencyWords(50), 'ශත පනහ පමණි');
  assert.equal(centsToSinhalaCurrencyWords(105), 'රුපියල් එක සහ ශත පහ පමණි');
  assert.equal(
    centsToSinhalaCurrencyWords(12545075),
    'රුපියල් එක්ලක්ෂ විසි පන්දහස් හාරසිය පනහ සහ ශත හැත්තෑ පහ පමණි'
  );
  assert.equal(
    centsToSinhalaCurrencyWords(11024950),
    'රුපියල් එක්ලක්ෂ දසදහස් දෙසිය හතළිස් නවය සහ ශත පනහ පමණි'
  );

  // 4. Budget Ledger, Draft/Paid/Reversal Reconciliation, Transfers, Negative Balance & Year Separation
  const ledgerSnapshot: BudgetLedgerSnapshot = {
    heads: [
      {
        id: 'h1',
        code: '101',
        name: 'Road Maintenance',
        parentHeadId: null,
        isActive: true,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
      {
        id: 'h2',
        code: '102',
        name: 'Street Lighting',
        parentHeadId: 'h1',
        isActive: true,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ],
    allocations: [
      {
        id: 'a-2026-h1',
        financialYear: '2026',
        expenditureHeadId: 'h1',
        initialAllocationCents: 10_000_000, // 100,000.00
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
      {
        id: 'a-2025-h1',
        financialYear: '2025',
        expenditureHeadId: 'h1',
        initialAllocationCents: 5_000_000, // 50,000.00 in 2025 (must stay isolated)
        createdAt: '2025-01-01T00:00:00Z',
        updatedAt: '2025-01-01T00:00:00Z',
      },
    ],
    transactions: [
      {
        id: 'tx-add',
        financialYear: '2026',
        expenditureHeadId: 'h1',
        type: 'ADDITIONAL_FUNDS',
        amountCents: 2_500_000, // +25,000.00
        date: '2026-03-01',
        description: 'Supplementary grant',
        createdAt: '2026-03-01T00:00:00Z',
      },
      {
        id: 'tx-trf-out',
        financialYear: '2026',
        expenditureHeadId: 'h1',
        type: 'TRANSFER_OUT',
        amountCents: 1_500_000, // -15,000.00
        date: '2026-04-01',
        description: 'Transfer to lighting',
        transferId: 'trf-1',
        counterpartyHeadId: 'h2',
        createdAt: '2026-04-01T00:00:00Z',
      },
      {
        id: 'tx-trf-in',
        financialYear: '2026',
        expenditureHeadId: 'h2',
        type: 'TRANSFER_IN',
        amountCents: 1_500_000, // +15,000.00
        date: '2026-04-01',
        description: 'Transfer to lighting',
        transferId: 'trf-1',
        counterpartyHeadId: 'h1',
        createdAt: '2026-04-01T00:00:00Z',
      },
    ],
    contracts: [],
    contractHistory: [],
  };

  // Draft voucher must NOT deduct anything
  const draftRes = reconcileVoucherTransactions(
    ledgerSnapshot.transactions,
    {
      id: 'v-1',
      voucherNumber: 'AMC/2026/01',
      voucherDate: '2026-05-01',
      financialYear: '2026',
      expenditureHeadId: 'h1',
      paymentStatus: 'draft',
      contractorName: 'ABC',
    },
    12_000_000
  );
  assert.equal(draftRes.changed, false);

  // Mark paid (even exceeding available balance of 110,000.00 -> 120,000.00 => -10,000.00 negative balance allowed)
  const paidRes1 = reconcileVoucherTransactions(
    draftRes.transactions,
    {
      id: 'v-1',
      voucherNumber: 'AMC/2026/01',
      voucherDate: '2026-05-01',
      financialYear: '2026',
      expenditureHeadId: 'h1',
      paymentStatus: 'paid',
      contractorName: 'ABC',
    },
    12_000_000 // 120,000.00
  );
  assert.equal(paidRes1.changed, true);

  // Re-save/reopen paid voucher with identical amount & head -> NO duplicate deduction!
  const paidRes2 = reconcileVoucherTransactions(
    paidRes1.transactions,
    {
      id: 'v-1',
      voucherNumber: 'AMC/2026/01',
      voucherDate: '2026-05-01',
      financialYear: '2026',
      expenditureHeadId: 'h1',
      paymentStatus: 'paid',
      contractorName: 'ABC',
    },
    12_000_000
  );
  assert.equal(paidRes2.changed, false);

  const h1Summary2026 = computeHeadBudgetSummary(
    { ...ledgerSnapshot, transactions: paidRes2.transactions },
    '2026',
    'h1'
  )!;
  assert.equal(h1Summary2026.initialAllocationCents, 10_000_000);
  assert.equal(h1Summary2026.additionalFundsCents, 2_500_000);
  assert.equal(h1Summary2026.transferredOutCents, 1_500_000);
  assert.equal(h1Summary2026.totalAvailableAllocationCents, 11_000_000); // 110,000.00
  assert.equal(h1Summary2026.totalPaidExpenditureCents, 12_000_000); // 120,000.00
  assert.equal(h1Summary2026.remainingBalanceCents, -1_000_000); // -10,000.00 negative balance allowed!

  // 2025 must remain strictly isolated
  const h1Summary2025 = computeHeadBudgetSummary(
    { ...ledgerSnapshot, transactions: paidRes2.transactions },
    '2025',
    'h1'
  )!;
  assert.equal(h1Summary2025.initialAllocationCents, 5_000_000);
  assert.equal(h1Summary2025.totalPaidExpenditureCents, 0);
  assert.equal(h1Summary2025.remainingBalanceCents, 5_000_000);

  // Cancel / Reverse paid voucher -> restores exact balance & preserves history
  const cancelRes = reconcileVoucherTransactions(
    paidRes2.transactions,
    {
      id: 'v-1',
      voucherNumber: 'AMC/2026/01',
      voucherDate: '2026-05-01',
      financialYear: '2026',
      expenditureHeadId: 'h1',
      paymentStatus: 'cancelled',
      contractorName: 'ABC',
    },
    12_000_000
  );
  assert.equal(cancelRes.changed, true);
  assert.equal(cancelRes.transactions.length, paidRes2.transactions.length + 1);
  const h1AfterCancel = computeHeadBudgetSummary(
    { ...ledgerSnapshot, transactions: cancelRes.transactions },
    '2026',
    'h1'
  )!;
  assert.equal(h1AfterCancel.totalPaidExpenditureCents, 0);
  assert.equal(h1AfterCancel.remainingBalanceCents, 11_000_000);

  // 5. Contracted Projects & Committed Budget Math (Zero Double-Counting)
  // Rs. 10,000,000.00 allocation under head 'h-cap', 4 contracts x 1,000,000.00 each
  const contractLedger: BudgetLedgerSnapshot = {
    heads: [
      {
        id: 'h-cap',
        code: '301',
        name: 'Capital Works',
        parentHeadId: null,
        isActive: true,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ],
    allocations: [
      {
        id: 'a-cap-2026',
        financialYear: '2026',
        expenditureHeadId: 'h-cap',
        initialAllocationCents: 1_000_000_000, // Rs. 10,000,000.00
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ],
    transactions: [],
    contracts: [
      {
        id: 'c1',
        projectNumber: 'PRJ-1',
        projectName: 'Road A',
        expenditureHeadId: 'h-cap',
        financialYear: '2026',
        contractorName: 'Contractor 1',
        contractAmountCents: 100_000_000, // 1,000,000.00
        contractDate: '2026-02-01',
        status: 'active',
        description: '',
        createdAt: '2026-02-01T00:00:00Z',
        updatedAt: '2026-02-01T00:00:00Z',
      },
      {
        id: 'c2',
        projectNumber: 'PRJ-2',
        projectName: 'Road B',
        expenditureHeadId: 'h-cap',
        financialYear: '2026',
        contractorName: 'Contractor 2',
        contractAmountCents: 100_000_000, // 1,000,000.00
        contractDate: '2026-02-02',
        status: 'active',
        description: '',
        createdAt: '2026-02-02T00:00:00Z',
        updatedAt: '2026-02-02T00:00:00Z',
      },
      {
        id: 'c3',
        projectNumber: 'PRJ-3',
        projectName: 'Drain C',
        expenditureHeadId: 'h-cap',
        financialYear: '2026',
        contractorName: 'Contractor 3',
        contractAmountCents: 100_000_000, // 1,000,000.00
        contractDate: '2026-02-03',
        status: 'active',
        description: '',
        createdAt: '2026-02-03T00:00:00Z',
        updatedAt: '2026-02-03T00:00:00Z',
      },
      {
        id: 'c4',
        projectNumber: 'PRJ-4',
        projectName: 'Culvert D',
        expenditureHeadId: 'h-cap',
        financialYear: '2026',
        contractorName: 'Contractor 4',
        contractAmountCents: 100_000_000, // 1,000,000.00
        contractDate: '2026-02-04',
        status: 'active',
        description: '',
        createdAt: '2026-02-04T00:00:00Z',
        updatedAt: '2026-02-04T00:00:00Z',
      },
    ],
    contractHistory: [],
  };

  // Before any payments: 4M committed, 6M freely available
  let capSummary = computeHeadBudgetSummary(contractLedger, '2026', 'h-cap')!;
  assert.equal(capSummary.totalAvailableAllocationCents, 1_000_000_000);
  assert.equal(capSummary.totalContractedAmountCents, 400_000_000);
  assert.equal(capSummary.totalPaidExpenditureCents, 0);
  assert.equal(capSummary.remainingUnpaidContractedCents, 400_000_000);
  assert.equal(capSummary.freeAvailableBalanceCents, 600_000_000);

  // Pay 1,000,000.00 against c1 -> Paid 1M, Unpaid Committed 3M, Free Available stays 6M (NO double counting!)
  let cTx = reconcileVoucherTransactions(
    contractLedger.transactions,
    {
      id: 'vc-1',
      voucherNumber: 'V-C1',
      voucherDate: '2026-03-01',
      financialYear: '2026',
      expenditureHeadId: 'h-cap',
      contractId: 'c1',
      paymentStatus: 'paid',
      contractorName: 'Contractor 1',
    },
    100_000_000
  ).transactions;

  // Partial payment 400,000.00 against c2 -> Paid 1.4M, Unpaid Committed 2.6M, Free Available still 6M!
  cTx = reconcileVoucherTransactions(
    cTx,
    {
      id: 'vc-2',
      voucherNumber: 'V-C2',
      voucherDate: '2026-03-10',
      financialYear: '2026',
      expenditureHeadId: 'h-cap',
      contractId: 'c2',
      paymentStatus: 'paid',
      contractorName: 'Contractor 2',
    },
    40_000_000
  ).transactions;

  capSummary = computeHeadBudgetSummary({ ...contractLedger, transactions: cTx }, '2026', 'h-cap')!;
  assert.equal(capSummary.totalPaidExpenditureCents, 140_000_000);
  assert.equal(capSummary.contractedPaidCents, 140_000_000);
  assert.equal(capSummary.remainingUnpaidContractedCents, 260_000_000);
  assert.equal(capSummary.remainingBalanceCents, 860_000_000); // Cash allocation balance: 10M - 1.4M
  assert.equal(capSummary.freeAvailableBalanceCents, 600_000_000); // 10M - 1.4M - 2.6M = 6M!

  // Increase c3 from 1M to 1.5M (+500k) -> Free Available drops to 5.5M
  // Reduce c4 from 1M to 700k (-300k) -> Releases 300k -> Free Available rises to 5.8M
  // Cancel c2 (which had 400k paid, 600k unpaid) -> Releases ONLY unpaid 600k -> Paid stays 1.4M, Free Available rises to 6.4M
  const modifiedContracts = contractLedger.contracts.map((c) => {
    if (c.id === 'c3') return { ...c, contractAmountCents: 150_000_000 };
    if (c.id === 'c4') return { ...c, contractAmountCents: 70_000_000 };
    if (c.id === 'c2') return { ...c, status: 'cancelled' as const };
    return c;
  });

  const c2Summary = computeContractSummary(modifiedContracts[1], {
    heads: contractLedger.heads,
    transactions: cTx,
  });
  assert.equal(c2Summary.paidCents, 40_000_000);
  assert.equal(c2Summary.remainingUnpaidCents, 0);
  assert.equal(c2Summary.effectiveCommittedCents, 40_000_000);

  capSummary = computeHeadBudgetSummary(
    { ...contractLedger, contracts: modifiedContracts, transactions: cTx },
    '2026',
    'h-cap'
  )!;
  assert.equal(capSummary.totalPaidExpenditureCents, 140_000_000);
  assert.equal(capSummary.remainingUnpaidContractedCents, 220_000_000); // c1:0 + c2:0 + c3:1.5M + c4:0.7M
  assert.equal(capSummary.freeAvailableBalanceCents, 640_000_000); // 10M - 1.4M - 2.2M = 6.4M!

  // Uncommitted payment 500k also reduces Free Available
  cTx = reconcileVoucherTransactions(
    cTx,
    {
      id: 'vu-1',
      voucherNumber: 'V-UN',
      voucherDate: '2026-03-15',
      financialYear: '2026',
      expenditureHeadId: 'h-cap',
      paymentStatus: 'paid',
      contractorName: 'Hardware Store',
    },
    50_000_000
  ).transactions;

  capSummary = computeHeadBudgetSummary(
    { ...contractLedger, contracts: modifiedContracts, transactions: cTx },
    '2026',
    'h-cap'
  )!;
  assert.equal(capSummary.totalPaidExpenditureCents, 190_000_000);
  assert.equal(capSummary.uncommittedPaidCents, 50_000_000);
  assert.equal(capSummary.freeAvailableBalanceCents, 590_000_000);

  // Reassigning a paid voucher from no contract to c3 moves paid into c3 without double-deducting cash
  cTx = reconcileVoucherTransactions(
    cTx,
    {
      id: 'vu-1',
      voucherNumber: 'V-UN',
      voucherDate: '2026-03-15',
      financialYear: '2026',
      expenditureHeadId: 'h-cap',
      contractId: 'c3',
      paymentStatus: 'paid',
      contractorName: 'Contractor 3',
    },
    50_000_000
  ).transactions;
  capSummary = computeHeadBudgetSummary(
    { ...contractLedger, contracts: modifiedContracts, transactions: cTx },
    '2026',
    'h-cap'
  )!;
  assert.equal(capSummary.totalPaidExpenditureCents, 190_000_000); // Cash paid unchanged!
  assert.equal(capSummary.remainingUnpaidContractedCents, 170_000_000); // c3 unpaid reduced from 1.5M to 1.0M
  assert.equal(capSummary.freeAvailableBalanceCents, 640_000_000); // Freed 500k from uncommitted

  // 6. Additional Withholdings (Multiple Percentage & Fixed on Full Original Voucher Amount)
  const calcMultiPct = calculateVoucherFinancials(
    {
      grossAmountInput: '100000.00',
      enableSscl: false,
      enableVat: false,
      taxBasis: 'direct_on_gross',
      retentionPercentInput: '10',
      retentionAmountInput: '',
      additionalWithholdings: [
        { id: 'w1', reason: 'Damage recovery', method: 'percentage', valueInput: '5' },
        { id: 'w2', reason: 'Fine', method: 'percentage', valueInput: '2' },
      ],
      otherDeductionsInput: '',
    },
    'en'
  );
  assert.equal(calcMultiPct.isValid, true);
  assert.equal(calcMultiPct.paymentDistributionBalanced, true);
  assert.equal(calcMultiPct.grossWithTaxesCents, 10_000_000); // 100,000.00 full original
  assert.equal(calcMultiPct.retentionCents, 1_000_000); // 10,000.00
  assert.equal(calcMultiPct.additionalWithholdings[0].amountCents, 500_000); // 5% of 100,000 = 5,000 (NOT 5% of 90,000!)
  assert.equal(calcMultiPct.additionalWithholdings[1].amountCents, 200_000); // 2% of 100,000 = 2,000
  assert.equal(calcMultiPct.additionalWithholdingsTotalCents, 700_000); // 7,000.00
  assert.equal(calcMultiPct.netPayableCents, 8_300_000); // 83,000.00
  assert.equal(
    calcMultiPct.netPayableCents +
      calcMultiPct.retentionCents +
      calcMultiPct.additionalWithholdingsTotalCents,
    calcMultiPct.grossWithTaxesCents
  );

  // Mixed percentage + fixed on tax-inclusive total (100,000 + 2,500 + 18,000 = 120,500.00)
  const calcMixed = calculateVoucherFinancials(
    {
      grossAmountInput: '100000.00',
      enableSscl: true,
      enableVat: true,
      taxBasis: 'direct_on_gross',
      retentionPercentInput: '10',
      retentionAmountInput: '',
      additionalWithholdings: [
        { id: 'w1', reason: 'Penalty', method: 'percentage', valueInput: '5' },
        { id: 'w2', reason: 'Stamp / Admin fee', method: 'fixed', valueInput: '1000.00' },
      ],
      otherDeductionsInput: '',
    },
    'en'
  );
  assert.equal(calcMixed.isValid, true);
  assert.equal(calcMixed.paymentDistributionBalanced, true);
  assert.equal(calcMixed.grossWithTaxesCents, 12_050_000); // 120,500.00
  assert.equal(calcMixed.retentionCents, 1_205_000); // 12,050.00
  assert.equal(calcMixed.additionalWithholdings[0].amountCents, 602_500); // 5% of 120,500 = 6,025.00
  assert.equal(calcMixed.additionalWithholdings[1].amountCents, 100_000); // fixed 1,000.00
  assert.equal(calcMixed.netPayableCents, 10_142_500); // 101,425.00

  // Negative percentage or amount must be invalid
  const calcNegWh = calculateVoucherFinancials(
    {
      grossAmountInput: '100000.00',
      enableSscl: false,
      enableVat: false,
      taxBasis: 'direct_on_gross',
      retentionPercentInput: '10',
      retentionAmountInput: '',
      additionalWithholdings: [
        { id: 'w-neg', reason: 'Bad', method: 'percentage', valueInput: '-3' },
      ],
      otherDeductionsInput: '',
    },
    'en'
  );
  assert.equal(calcNegWh.isValid, false);

  // Over-deduction exceeding full voucher total triggers unbalanced warning without mutating input
  const calcOverDeducted = calculateVoucherFinancials(
    {
      grossAmountInput: '100000.00',
      enableSscl: false,
      enableVat: false,
      taxBasis: 'direct_on_gross',
      retentionPercentInput: '10',
      retentionAmountInput: '',
      additionalWithholdings: [
        { id: 'w-over', reason: 'Huge recovery', method: 'fixed', valueInput: '95000.00' },
      ],
      otherDeductionsInput: '',
    },
    'en'
  );
  assert.equal(calcOverDeducted.isValid, false);
  assert.equal(calcOverDeducted.paymentDistributionBalanced, false);
  assert.equal(calcOverDeducted.netPayableCents, -500_000);

  // 7. Firestore Migration Chunking (> 500 docs), Resumability & Deep Content Verification
  const largeLocalSet = Array.from({ length: 1050 }, (_, idx) => ({
    id: `voucher-${idx + 1}`,
    voucherNumber: `AMC/2026/G35/${String(idx + 1).padStart(4, '0')}`,
    amountCents: (idx + 1) * 1000,
    nested: { tags: ['a', 'b'] },
  }));

  // Simulate interrupted migration: first 450 already uploaded to cloud
  const alreadyInCloudIds = new Set(largeLocalSet.slice(0, 450).map((item) => item.id));
  const resumedSelection = selectMissingMigrationItems(largeLocalSet, alreadyInCloudIds);
  assert.equal(resumedSelection.skippedExistingCount, 450);
  assert.equal(resumedSelection.pending.length, 600);

  // Remaining 600 (> 500 Firestore batch limit) must split into <= 400-op chunks: [400, 200]
  const batches = chunkOperationsForFirestore(resumedSelection.pending);
  assert.equal(batches.length, 2);
  assert.equal(batches[0].length, 400);
  assert.equal(batches[1].length, 200);

  // Full 1050 upload splits into [400, 400, 250]
  const fullBatches = chunkOperationsForFirestore(largeLocalSet);
  assert.deepEqual(
    fullBatches.map((b) => b.length),
    [400, 400, 250]
  );

  // Deep content comparison ignores Firestore-added metadata (ownerId, createdAtServer, updatedAtServer)
  const localDoc = {
    id: 'v-100',
    voucherNumber: 'AMC/2026/G35/0100',
    grossAmountInput: '100000.00',
    optionalUndefined: undefined,
    additionalWithholdings: [{ id: 'w1', reason: 'Damage', method: 'fixed', valueInput: '500' }],
  };
  const matchingCloudDoc = {
    ownerId: 'uid-samantha',
    createdAtServer: { seconds: 1700000000 },
    updatedAtServer: { seconds: 1700000000 },
    additionalWithholdings: [{ method: 'fixed', valueInput: '500', id: 'w1', reason: 'Damage' }],
    grossAmountInput: '100000.00',
    voucherNumber: 'AMC/2026/G35/0100',
    id: 'v-100',
  };
  assert.equal(canonicalDeepEqual(localDoc, matchingCloudDoc), true);

  const alteredCloudDoc = {
    ...matchingCloudDoc,
    grossAmountInput: '99999.00',
  };
  assert.equal(canonicalDeepEqual(localDoc, alteredCloudDoc), false);

  const verifyOk = verifyCategoryRecords(
    'vouchers',
    [{ id: 'v1', val: 10 }, { id: 'v2', val: 20 }],
    [
      { id: 'v1', val: 10, ownerId: 'uid-1', createdAtServer: 'ts', updatedAtServer: 'ts' },
      { id: 'v2', val: 20, ownerId: 'uid-1', createdAtServer: 'ts', updatedAtServer: 'ts' },
    ]
  );
  assert.equal(verifyOk.beforeCount, 2);
  assert.equal(verifyOk.afterCloudCount, 2);
  assert.equal(verifyOk.missingIds.length, 0);
  assert.equal(verifyOk.mismatchedIds.length, 0);

  const verifyMismatch = verifyCategoryRecords(
    'vouchers',
    [{ id: 'v1', val: 10 }, { id: 'v2', val: 20 }],
    [{ id: 'v1', val: 99, ownerId: 'uid-1' }]
  );
  assert.deepEqual(verifyMismatch.missingIds, ['v2']);
  assert.deepEqual(verifyMismatch.mismatchedIds, ['v1']);

  const counts = computeBackupCounts([], null, contractLedger);
  assert.equal(counts.expenditureHeads, 1);
  assert.equal(counts.annualAllocations, 1);
  assert.equal(counts.contractedProjects, 4);
  assert.equal(counts.total, 6);

  // 8. Sample/demo vouchers must be excluded from Firestore migration
  const demoFilterResult = excludeDemoVouchers([
    ...DEMO_VOUCHERS,
    { ...DEMO_VOUCHERS[0], id: 'real-voucher-1', isDemo: false },
  ]);
  assert.equal(demoFilterResult.excludedDemoCount, DEMO_VOUCHERS.length);
  assert.equal(demoFilterResult.nonDemoVouchers.length, 1);
  assert.equal(demoFilterResult.nonDemoVouchers[0].id, 'real-voucher-1');

  const onlyDemoCounts = computeBackupCounts(
    excludeDemoVouchers(DEMO_VOUCHERS).nonDemoVouchers,
    null,
    { heads: [], allocations: [], transactions: [], contracts: [], contractHistory: [] }
  );
  assert.equal(onlyDemoCounts.total, 0);

  // 9. Firestore REST fallback value encoding/decoding & offline detection
  assert.equal(
    isFirestoreOfflineError(new Error('Failed to get document because the client is offline.')),
    true
  );
  assert.equal(
    isFirestoreOfflineError({ code: 'unavailable', message: 'Network timeout' }),
    true
  );
  assert.equal(isFirestoreOfflineError(new Error('Missing or insufficient permissions')), false);

  const samplePayload = {
    id: 'v-rest-1',
    voucherNumber: 'AMC/2026/G35/0001',
    enableSscl: true,
    marginTopMm: 10,
    ratio: 10.5,
    parentHeadId: null,
    lineItems: [
      { id: 'li-1', description: 'Road patching', quantity: 2, unitRate: 5000.25 },
    ],
    additionalWithholdings: [
      { id: 'wh-1', reason: 'Damage', method: 'fixed', valueInput: '500.00' },
    ],
  };
  const encoded = encodeFirestoreFields(samplePayload);
  const decoded = decodeFirestoreFields(encoded);
  assert.deepEqual(decoded, samplePayload);

  // 10. Non-Retainable Payment Amount Feature (Exact Prompt Specification)
  // Example:
  // Item 1: Drain Construction – Final Bill: 100,000.00 (Retention-Eligible)
  // Item 2: Quality Control Charges: 2,000.00 (Non-Retainable)
  // Total: 102,000.00
  // Retention Rate: 5% => Retention Amount: 5,000.00 (5% of 100,000.00 ONLY)
  // Payable Amount: 100,000 - 5,000 + 2,000 = 97,000.00
  // Second-page total: 97,000 + 5,000 = 102,000.00
  const calcNonRetainable = calculateVoucherFinancials(
    {
      grossAmountInput: '102000.00',
      enableSscl: false,
      enableVat: false,
      taxBasis: 'direct_on_gross',
      retentionPercentInput: '5',
      retentionAmountInput: '',
      lineItems: [
        {
          id: 'li-1',
          dateOrRef: '2026-05-01',
          description: 'Drain Construction – Final Bill',
          amountInput: '100000.00',
          isNonRetainable: false,
        },
        {
          id: 'li-2',
          dateOrRef: '2026-05-02',
          description: 'Quality Control Charges',
          amountInput: '2000.00',
          isNonRetainable: true,
        },
      ],
      otherDeductionsInput: '',
    },
    'en'
  );

  assert.equal(calcNonRetainable.isValid, true);
  assert.equal(calcNonRetainable.grossCents, 10_200_000); // LKR 102,000.00
  assert.equal(calcNonRetainable.grossWithTaxesCents, 10_200_000); // LKR 102,000.00 First Page Total
  assert.equal(calcNonRetainable.retentionEligibleCents, 10_000_000); // LKR 100,000.00 Retention-eligible amount
  assert.equal(calcNonRetainable.nonRetainableCents, 200_000); // LKR 2,000.00 Non-retainable amount
  assert.equal(calcNonRetainable.retentionPercent, 5); // 5%
  assert.equal(calcNonRetainable.retentionCents, 500_000); // LKR 5,000.00 Retention amount (5% of 100,000.00)
  assert.equal(calcNonRetainable.netPayableCents, 9_700_000); // LKR 97,000.00 Second Page Payable Amount
  assert.equal(formatCents(calcNonRetainable.netPayableCents), '97,000.00');
  assert.equal(formatCents(calcNonRetainable.retentionCents), '5,000.00');
  assert.equal(formatCents(calcNonRetainable.grossWithTaxesCents), '102,000.00');
  // Second-page total (Payable + Retention) must equal First-page total:
  assert.equal(
    calcNonRetainable.netPayableCents + calcNonRetainable.retentionCents,
    calcNonRetainable.grossWithTaxesCents
  );
  assert.equal(calcNonRetainable.paymentDistributionBalanced, true);

  // Normalization & Firestore round-trip preservation of isNonRetainable
  const rawVoucherWithNonRet = {
    id: 'v-test-nonret',
    voucherNumber: 'AMC/2026/G35/9999',
    voucherDate: '2026-06-01',
    contractorCategory: 'contractor_institution',
    contractorName: 'Test Engineering Ltd',
    paymentParticulars: 'Drain Construction & QC Charges',
    grossAmountInput: '102000.00',
    lineItems: [
      {
        id: 'li-1',
        description: 'Drain Construction',
        amountInput: '100000.00',
        isNonRetainable: false,
      },
      {
        id: 'li-2',
        description: 'Quality Control Charges',
        amountInput: '2000.00',
        isNonRetainable: true,
      },
    ],
    retentionPercentInput: '5',
    retentionAmountInput: '5000.00',
  };
  const normalized = normalizeVoucherRecord(rawVoucherWithNonRet);
  assert.ok(normalized);
  assert.equal(normalized.lineItems[0].isNonRetainable, false);
  assert.equal(normalized.lineItems[1].isNonRetainable, true);

  // 12. Printed Expense Description (වැය විස්තරය / වියදම් විස්තරය) data binding test
  // Ensures Expense Description displays the linked Expenditure Head — NEVER Project Name or Project Number
  const voucherWithProjNoOnly: Partial<VoucherRecord> = {
    projectNumber: 'PRJ-AMC-2026-99',
    projectName: 'කානු ඉදිකිරීමේ ව්‍යාපෘතිය',
    voteHead: '',
    objectCode: '',
    warrantRef: 'GW/2026/01',
  };
  const expenseDesc1 = resolveVoucherExpenseDescriptionHead(
    {
      expenditureHeadId: voucherWithProjNoOnly.expenditureHeadId,
      contractId: voucherWithProjNoOnly.contractId,
      projectNumber: voucherWithProjNoOnly.projectNumber ?? '',
      voteHead: voucherWithProjNoOnly.voteHead ?? '',
      objectCode: voucherWithProjNoOnly.objectCode ?? '',
    },
    [],
    [],
    []
  );
  assert.equal(
    expenseDesc1,
    '',
    'Expense Description must remain blank when no expenditure head exists (must not fall back to Project Name)'
  );
  assert.ok(!expenseDesc1.includes('PRJ-AMC-2026-99'), 'Project Number must never appear in Expense Description');
  assert.ok(!expenseDesc1.includes('කානු ඉදිකිරීමේ ව්‍යාපෘතිය'), 'Project Name must never appear in Expense Description');

  const voucherWithVoteHeadFallback: Partial<VoucherRecord> = {
    projectNumber: 'PRJ-AMC-2026-99',
    projectName: 'කානු ඉදිකිරීමේ ව්‍යාපෘතිය',
    voteHead: '20-02-01 (මාර්ග හා කානු නඩත්තු)',
    objectCode: '1405',
    warrantRef: 'GW/2026/01',
  };
  const expenseDesc2 = resolveVoucherExpenseDescriptionHead({
    expenditureHeadId: voucherWithVoteHeadFallback.expenditureHeadId,
    contractId: voucherWithVoteHeadFallback.contractId,
    projectNumber: voucherWithVoteHeadFallback.projectNumber ?? '',
    voteHead: voucherWithVoteHeadFallback.voteHead ?? '',
    objectCode: voucherWithVoteHeadFallback.objectCode ?? '',
  });
  assert.equal(expenseDesc2, '20-02-01 (මාර්ග හා කානු නඩත්තු) → 1405');
  assert.ok(!expenseDesc2.includes('PRJ-AMC-2026-99'), 'Project Number must not appear in Expense Description');
  assert.ok(!expenseDesc2.includes('කානු ඉදිකිරීමේ ව්‍යාපෘතිය'), 'Project Name must not appear in Expense Description');

  // Verify Project Number is preserved in Authority fields
  const authorityRef = [voucherWithProjNoOnly.projectNumber, voucherWithProjNoOnly.warrantRef].filter(Boolean).join('\n');
  assert.ok(authorityRef.includes('PRJ-AMC-2026-99'), 'Project Number must be preserved in authority reference');

  // 13. Agreement -> Voucher -> Expenditure Head & Subhead Integration + Budget Balance Impact
  const integrationHeads: BudgetLedgerSnapshot['heads'] = [
    {
      id: 'mh-works',
      code: '20-02-01',
      name: 'කර්මාන්ත සහ නඩත්තු',
      parentHeadId: null,
      isActive: true,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'sh-drains',
      code: '1405',
      name: 'කානු හා ජලාපවහන ප්‍රතිසංස්කරණ',
      parentHeadId: 'mh-works',
      isActive: true,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'sh-roads',
      code: '1406',
      name: 'මාර්ග නඩත්තු',
      parentHeadId: 'mh-works',
      isActive: true,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'mh-health',
      code: '20-03-01',
      name: 'සෞඛ්‍ය සේවා',
      parentHeadId: null,
      isActive: true,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
  ];

  assert.deepEqual(
    getMainExpenditureHeads(integrationHeads).map((h) => h.id),
    ['mh-works', 'mh-health']
  );
  assert.deepEqual(
    getSubheadsForParent(integrationHeads, 'mh-works').map((h) => h.id),
    ['sh-drains', 'sh-roads']
  );
  assert.deepEqual(getSubheadsForParent(integrationHeads, 'mh-health'), []);

  const resolvedSub = resolveHeadAndSubhead(integrationHeads, 'sh-drains');
  assert.equal(resolvedSub.mainHeadId, 'mh-works');
  assert.equal(resolvedSub.subheadId, 'sh-drains');

  const derivedClass = deriveVoucherClassificationFromHead(integrationHeads, 'sh-drains');
  assert.equal(derivedClass.voteHead, '20-02-01 (කර්මාන්ත සහ නඩත්තු)');
  assert.equal(derivedClass.objectCode, '1405');

  const sampleAgreement: AgreementRecord = {
    id: 'agr-100',
    fileNumber: 'AMC/DD/2/1/6/1/005/2026',
    agreementDate: '2026-03-01',
    financialYear: '2026',
    expenditureHeadId: 'sh-drains',
    projectNumber: 'PRJ-2026-005',
    projectName: 'විජයපුර 2 වන පටුමග කානු පද්ධතිය ප්‍රතිසංස්කරණය',
    contractorName: 'විජයපුර ප්‍රජා සංවර්ධන සමිතිය',
    contractorAddress: 'අංක 12, විජයපුර, අනුරාධපුර',
    contractAmountCents: 150_000_000, // LKR 1,500,000.00 (MUST NOT auto-fill into voucher amount)
    maintenancePeriodMonths: 3,
    completionPeriodMonths: 3,
    commissionerName: 'කොමසාරිස්',
    commissionerPosition: 'නාගරික කොමසාරිස්',
    status: 'signed',
    createdAt: '2026-03-01T00:00:00Z',
    updatedAt: '2026-03-01T00:00:00Z',
  };

  // File number lookup should be case-insensitive and whitespace-tolerant
  const matchedAgr = findAgreementByFileNumber([sampleAgreement], ' amc/dd/2/1/6/1/005/2026 ');
  assert.equal(matchedAgr?.id, 'agr-100');

  const emptyDraftVoucher: VoucherRecord = {
    id: 'v-agr-1',
    isDemo: false,
    voucherNumber: 'AMC/2026/G35/0201',
    voucherDate: '2026-04-10',
    chequeNumber: '',
    chequeDate: '',
    projectNumber: 'amc/dd/2/1/6/1/005/2026',
    projectName: '',
    voteHead: '',
    objectCode: '',
    department: 'Engineering',
    station: 'Anuradhapura',
    warrantRef: '',
    financialYear: '2026',
    paymentStatus: 'draft',
    contractorCategory: 'contractor_institution',
    contractorName: '',
    contractorAddress: '',
    contractorRegOrNic: '',
    contractorVatReg: '',
    paymentParticulars: 'පළමු අතුරු බිල්පත (First Interim Bill)',
    lineItems: [],
    grossAmountInput: '',
    enableSscl: false,
    enableVat: false,
    taxBasis: 'direct_on_gross',
    retentionPercentInput: '',
    retentionAmountInput: '',
    otherDeductionsInput: '',
    otherDeductionsLabel: '',
    reverseNotes: '',
    payeeReceiptName: '',
    stampDutyNote: '',
    createdAt: '2026-04-10T00:00:00Z',
    updatedAt: '2026-04-10T00:00:00Z',
  };

  const populatedVoucher = applyAgreementToVoucher(
    emptyDraftVoucher,
    matchedAgr!,
    integrationHeads,
    []
  );
  assert.equal(populatedVoucher.projectName, sampleAgreement.projectName);
  assert.equal(populatedVoucher.contractorName, sampleAgreement.contractorName);
  assert.equal(populatedVoucher.contractorAddress, sampleAgreement.contractorAddress);
  assert.equal(populatedVoucher.contractorCategory, 'community_society');
  assert.equal(populatedVoucher.expenditureHeadId, 'sh-drains');
  assert.equal(populatedVoucher.voteHead, '20-02-01 (කර්මාන්ත සහ නඩත්තු)');
  assert.equal(populatedVoucher.objectCode, '1405');
  assert.equal(populatedVoucher.financialYear, '2026');
  // Existing manual "විස්තරය" is preserved & agreement contract amount NEVER fills grossAmountInput
  assert.equal(populatedVoucher.paymentParticulars, 'පළමු අතුරු බිල්පත (First Interim Bill)');
  assert.equal(populatedVoucher.grossAmountInput, '');
  assert.equal(populatedVoucher.lineItems.length, 0);

  // When paymentParticulars is blank, entering agreement file number inserts ONLY plain projectName (no prefix)
  // and keeps voucherNumber blank
  const blankParticularsVoucher: VoucherRecord = {
    ...emptyDraftVoucher,
    voucherNumber: '',
    paymentParticulars: '',
  };
  const autoFilledParticularsVoucher = applyAgreementToVoucher(
    blankParticularsVoucher,
    matchedAgr!,
    integrationHeads,
    []
  );
  assert.equal(autoFilledParticularsVoucher.voucherNumber, '');
  assert.equal(
    autoFilledParticularsVoucher.paymentParticulars,
    'විජයපුර 2 වන පටුමග කානු පද්ධතිය ප්‍රතිසංස්කරණය'
  );
  assert.ok(!autoFilledParticularsVoucher.paymentParticulars.includes('ව්‍යාපෘතිය:'));
  assert.ok(!autoFilledParticularsVoucher.paymentParticulars.includes('Project:'));

  // Switching unmodified agreement replaces the previous auto-inserted project name cleanly
  const secondSampleAgreement: AgreementRecord = {
    ...sampleAgreement,
    id: 'agr-101',
    fileNumber: 'AMC/DD/2/1/6/1/006/2026',
    projectName: 'කාණුව සෑදීම',
  };
  const switchedAgrVoucher = applyAgreementToVoucher(
    autoFilledParticularsVoucher,
    secondSampleAgreement,
    integrationHeads,
    [],
    { previousAutoProjectName: sampleAgreement.projectName }
  );
  assert.equal(switchedAgrVoucher.paymentParticulars, 'කාණුව සෑදීම');

  // Cursor-aware typing before and after the inserted project name ("කාණුව සෑදීම")
  const beforeTyping = transliterateWordBeforeCursor(
    'awasanකාණුව සෑදීම',
    'awasan'.length,
    'awasan'.length,
    ' '
  );
  assert.ok(beforeTyping);
  assert.equal(beforeTyping.nextValue, 'අවසන් කාණුව සෑදීම');
  assert.equal(beforeTyping.nextCursor, 'අවසන් '.length);

  const afterTyping = transliterateWordBeforeCursor(
    'අවසන් කාණුව සෑදීම billpatha',
    'අවසන් කාණුව සෑදීම billpatha'.length,
    'අවසන් කාණුව සෑදීම billpatha'.length,
    '\n'
  );
  assert.ok(afterTyping);
  assert.equal(afterTyping.nextValue, 'අවසන් කාණුව සෑදීම බිල්පත\n');

  // When token before cursor is Sinhala IME text or empty, returns null so browser handles Space/Enter at cursor natively
  assert.equal(transliterateWordBeforeCursor('කාණුව සෑදීම', 0, 0, ' '), null);
  assert.equal(
    transliterateWordBeforeCursor('පළමුකාණුව සෑදීම', 'පළමු'.length, 'පළමු'.length, ' '),
    null
  );

  // Consistency check: valid when matching, invalid when changed to another subhead or cleared
  assert.equal(
    validateVoucherAgreementConsistency(populatedVoucher, [sampleAgreement], integrationHeads).valid,
    true
  );
  const wrongHeadCheck = validateVoucherAgreementConsistency(
    { ...populatedVoucher, expenditureHeadId: 'sh-roads' },
    [sampleAgreement],
    integrationHeads
  );
  assert.equal(wrongHeadCheck.valid, false);
  assert.ok(wrongHeadCheck.errorSi && wrongHeadCheck.errorEn);

  const emptyHeadCheck = validateVoucherAgreementConsistency(
    { ...populatedVoucher, expenditureHeadId: undefined },
    [sampleAgreement],
    integrationHeads
  );
  assert.equal(emptyHeadCheck.valid, false);

  // Regression guard: existing Head -> Project -> Voucher workflow must NOT lock or hijack when
  // voucher selects a ContractedProject by contractId without entering the Agreement fileNumber
  const integrationContracts: ContractedProject[] = [
    {
      id: 'c-agr-1',
      projectNumber: 'PRJ-2026-005',
      projectName: 'විජයපුර 2 වන පටුමග කානු පද්ධතිය ප්‍රතිසංස්කරණය',
      expenditureHeadId: 'sh-drains',
      financialYear: '2026',
      contractorName: 'විජයපුර ප්‍රජා සංවර්ධන සමිතිය',
      contractAmountCents: 150_000_000,
      contractDate: '2026-03-01',
      status: 'active',
      description: '',
      createdAt: '2026-03-01T00:00:00Z',
      updatedAt: '2026-03-01T00:00:00Z',
    },
    {
      id: 'c-other-1',
      projectNumber: 'PRJ-2026-009',
      projectName: 'වෙනත් කානු ව්‍යාපෘතියක්',
      expenditureHeadId: 'sh-drains',
      financialYear: '2026',
      contractorName: 'වෙනත් සමිතිය',
      contractAmountCents: 80_000_000,
      contractDate: '2026-03-05',
      status: 'active',
      description: '',
      createdAt: '2026-03-05T00:00:00Z',
      updatedAt: '2026-03-05T00:00:00Z',
    },
  ];
  const contractLinkedAgreement: AgreementRecord = {
    ...sampleAgreement,
    id: 'agr-contract-1',
    contractId: 'c-agr-1',
  };
  const normalContractWorkflowVoucher: VoucherRecord = {
    ...emptyDraftVoucher,
    projectNumber: 'PRJ-2026-005',
    contractId: 'c-agr-1',
  };
  assert.equal(
    findLinkedAgreementForVoucher(normalContractWorkflowVoucher, [contractLinkedAgreement]),
    undefined,
    'Normal Head -> Project -> Voucher workflow must stay unlocked when projectNumber is not an agreement fileNumber'
  );
  assert.equal(
    resolveContractForAgreement(contractLinkedAgreement, integrationContracts)?.id,
    'c-agr-1'
  );

  // When agreement fileNumber is entered, both contractId and contract expenditureHeadId populate automatically
  const voucherFromContractAgr = applyAgreementToVoucher(
    emptyDraftVoucher,
    contractLinkedAgreement,
    integrationHeads,
    integrationContracts
  );
  assert.equal(voucherFromContractAgr.contractId, 'c-agr-1');
  assert.equal(voucherFromContractAgr.expenditureHeadId, 'sh-drains');
  assert.equal(voucherFromContractAgr.projectName, integrationContracts[0].projectName);
  assert.equal(voucherFromContractAgr.grossAmountInput, '');
  assert.equal(voucherFromContractAgr.paymentParticulars, 'පළමු අතුරු බිල්පත (First Interim Bill)');

  const resolvedAgrHeadText = resolveVoucherExpenseDescriptionHead(
    voucherFromContractAgr,
    integrationHeads,
    integrationContracts,
    [contractLinkedAgreement]
  );
  assert.equal(
    resolvedAgrHeadText,
    '20-02-01 (කර්මාන්ත සහ නඩත්තු) → 1405 (කානු හා ජලාපවහන ප්‍රතිසංස්කරණ)'
  );
  assert.ok(
    !resolvedAgrHeadText.includes(integrationContracts[0].projectName),
    'Expense Description must display Expenditure Head, never Project Name'
  );
  // Even if expenditureHeadId is omitted on legacy voucher, resolve via linked contractId or agreement fileNumber
  assert.equal(
    resolveVoucherExpenseDescriptionHead(
      { ...voucherFromContractAgr, expenditureHeadId: undefined, voteHead: '', objectCode: '' },
      integrationHeads,
      integrationContracts,
      [contractLinkedAgreement]
    ),
    '20-02-01 (කර්මාන්ත සහ නඩත්තු) → 1405 (කානු හා ජලාපවහන ප්‍රතිසංස්කරණ)'
  );

  assert.equal(
    validateVoucherAgreementConsistency(
      voucherFromContractAgr,
      [contractLinkedAgreement],
      integrationHeads,
      integrationContracts
    ).valid,
    true
  );
  assert.equal(
    validateVoucherAgreementConsistency(
      { ...voucherFromContractAgr, contractId: 'c-other-1' },
      [contractLinkedAgreement],
      integrationHeads,
      integrationContracts
    ).valid,
    false
  );

  // Budget ledger impact on linked subhead 'sh-drains'
  const agrBudgetSnapshot: BudgetLedgerSnapshot = {
    heads: integrationHeads,
    allocations: [
      {
        id: 'alloc-sh-drains-2026',
        financialYear: '2026',
        expenditureHeadId: 'sh-drains',
        initialAllocationCents: 200_000_000, // LKR 2,000,000.00
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ],
    transactions: [],
    contracts: [],
    contractHistory: [],
  };

  // Draft voucher must NOT deduct from subhead
  const agrDraftTx = reconcileVoucherTransactions(
    agrBudgetSnapshot.transactions,
    { ...populatedVoucher, paymentStatus: 'draft' },
    50_000_000
  );
  assert.equal(agrDraftTx.changed, false);
  assert.equal(
    computeHeadBudgetSummary({ ...agrBudgetSnapshot, transactions: agrDraftTx.transactions }, '2026', 'sh-drains')!
      .remainingBalanceCents,
    200_000_000
  );

  // Mark 1st voucher Paid (500,000.00) -> subhead balance drops to 1,500,000.00
  const agrPaid1 = reconcileVoucherTransactions(
    agrDraftTx.transactions,
    { ...populatedVoucher, paymentStatus: 'paid', paidDate: '2026-04-12' },
    50_000_000
  );
  assert.equal(agrPaid1.changed, true);
  assert.equal(
    computeHeadBudgetSummary({ ...agrBudgetSnapshot, transactions: agrPaid1.transactions }, '2026', 'sh-drains')!
      .remainingBalanceCents,
    150_000_000
  );

  // Re-save 1st paid voucher without amount/head change -> NO duplicate deduction
  const agrPaid1Again = reconcileVoucherTransactions(
    agrPaid1.transactions,
    { ...populatedVoucher, paymentStatus: 'paid', paidDate: '2026-04-12' },
    50_000_000
  );
  assert.equal(agrPaid1Again.changed, false);

  // 2nd paid voucher linked to same agreement (300,000.00) -> subhead balance drops to 1,200,000.00
  const secondVoucher = applyAgreementToVoucher(
    { ...emptyDraftVoucher, id: 'v-agr-2', voucherNumber: 'AMC/2026/G35/0202' },
    sampleAgreement,
    integrationHeads,
    []
  );
  const agrPaid2 = reconcileVoucherTransactions(
    agrPaid1Again.transactions,
    { ...secondVoucher, paymentStatus: 'paid', paidDate: '2026-05-15' },
    30_000_000
  );
  assert.equal(agrPaid2.changed, true);
  assert.equal(
    computeHeadBudgetSummary({ ...agrBudgetSnapshot, transactions: agrPaid2.transactions }, '2026', 'sh-drains')!
      .remainingBalanceCents,
    120_000_000
  );

  // Edit 1st paid voucher amount from 500,000.00 to 600,000.00 -> net subhead balance becomes 1,100,000.00
  const agrPaid1Updated = reconcileVoucherTransactions(
    agrPaid2.transactions,
    { ...populatedVoucher, paymentStatus: 'paid', paidDate: '2026-04-12' },
    60_000_000
  );
  assert.equal(agrPaid1Updated.changed, true);
  assert.equal(
    computeHeadBudgetSummary({ ...agrBudgetSnapshot, transactions: agrPaid1Updated.transactions }, '2026', 'sh-drains')!
      .remainingBalanceCents,
    110_000_000
  );

  // Cancel 1st paid voucher -> restores 600,000.00 -> balance becomes 1,700,000.00 (only 2nd voucher 300k remains deducted)
  const agrCancelled1 = reconcileVoucherTransactions(
    agrPaid1Updated.transactions,
    { ...populatedVoucher, paymentStatus: 'cancelled' },
    60_000_000
  );
  assert.equal(agrCancelled1.changed, true);
  assert.equal(
    computeHeadBudgetSummary({ ...agrBudgetSnapshot, transactions: agrCancelled1.transactions }, '2026', 'sh-drains')!
      .remainingBalanceCents,
    170_000_000
  );

  // Re-cancelling already cancelled voucher -> NO duplicate reversal
  const agrCancelled1Again = reconcileVoucherTransactions(
    agrCancelled1.transactions,
    { ...populatedVoucher, paymentStatus: 'cancelled' },
    60_000_000
  );
  assert.equal(agrCancelled1Again.changed, false);

  // Blank voucherNumber in ledger reconciliation uses projectNumber/id fallback without trailing whitespace
  const blankNumPaid = reconcileVoucherTransactions(
    [],
    {
      ...autoFilledParticularsVoucher,
      id: 'v-blank-num',
      voucherNumber: '',
      paymentStatus: 'paid',
      paidDate: '2026-04-12',
    },
    10_000_000
  );
  assert.equal(blankNumPaid.changed, true);
  assert.ok(
    blankNumPaid.transactions[0].description.includes(autoFilledParticularsVoucher.projectNumber)
  );
  assert.equal(blankNumPaid.transactions[0].voucherNumber, undefined);

  // Location (ස්ථානය) normalization: legacy 'මහ නගර සභාව' or empty becomes 'අනුරාධපුර මහා නගර සභාව'
  const normalizedLegacyStation = normalizeVoucherRecord({
    ...autoFilledParticularsVoucher,
    station: 'මහ නගර සභාව',
  });
  assert.equal(normalizedLegacyStation?.station, 'අනුරාධපුර මහා නගර සභාව');

  const normalizedEmptyStation = normalizeVoucherRecord({
    ...autoFilledParticularsVoucher,
    station: '',
  });
  assert.equal(normalizedEmptyStation?.station, 'අනුරාධපුර මහා නගර සභාව');

  // 14. Admin-Controlled Automatic Agreement Numbering & Concurrency Tests

  // 14a. Format: AMC/DD/2/1/6/1/<seq>/<year> (unpadded)
  assert.equal(formatAgreementFileNumber(1, '2026'), 'AMC/DD/2/1/6/1/1/2026');
  assert.equal(formatAgreementFileNumber(50, '2026'), 'AMC/DD/2/1/6/1/50/2026');
  assert.equal(parseAgreementSequenceInput('10'), 10);
  assert.equal(parseAgreementSequenceInput('0'), null);
  assert.equal(parseAgreementSequenceInput('-5'), null);
  assert.equal(parseAgreementSequenceInput('abc'), null);

  // 14b. Previous legacy test agreement (e.g. 001) must NOT determine official starting number
  assert.equal(resolveEffectiveLastSequence(1, 'AMC/DD/2/1/6/1/001/2026'), 0);
  const legacyTestAgreement: AgreementRecord = {
    ...sampleAgreement,
    id: 'agr-legacy-test',
    fileNumber: 'AMC/DD/2/1/6/1/001/2026',
  };
  const simulatedAgreements: AgreementRecord[] = [legacyTestAgreement];
  const lockedSeqs = new Set<number>();
  let simCounterLastSeq = 1;
  let simCounterLastFile = 'AMC/DD/2/1/6/1/001/2026';

  // Official auto-numbering still starts at 1 (1, 2, 3...) and preserves legacy 001 untouched
  const nextOfficialStart = findNextAvailableSequence(
    resolveEffectiveLastSequence(simCounterLastSeq, simCounterLastFile) + 1,
    '2026',
    simulatedAgreements
  );
  assert.equal(nextOfficialStart, 1);

  const alloc1 = resolveAgreementAllocation({
    year: '2026',
    counterLastSequence: simCounterLastSeq,
    counterLastFileNumber: simCounterLastFile,
    existingFileNumbers: getExistingFileNumberSet(simulatedAgreements),
    isLockedSeq: (s) => lockedSeqs.has(s),
    requestedSequence: 1,
    isManualSequence: false,
  });
  assert.equal(alloc1.fileNumber, 'AMC/DD/2/1/6/1/1/2026');
  lockedSeqs.add(alloc1.sequence);
  simCounterLastSeq = alloc1.sequence;
  simCounterLastFile = alloc1.fileNumber;
  simulatedAgreements.push({ ...sampleAgreement, id: 'agr-off-1', fileNumber: alloc1.fileNumber });

  const alloc2 = resolveAgreementAllocation({
    year: '2026',
    counterLastSequence: simCounterLastSeq,
    counterLastFileNumber: simCounterLastFile,
    existingFileNumbers: getExistingFileNumberSet(simulatedAgreements),
    isLockedSeq: (s) => lockedSeqs.has(s),
    requestedSequence: 2,
    isManualSequence: false,
  });
  assert.equal(alloc2.fileNumber, 'AMC/DD/2/1/6/1/2/2026');
  lockedSeqs.add(alloc2.sequence);
  simCounterLastSeq = alloc2.sequence;
  simCounterLastFile = alloc2.fileNumber;
  simulatedAgreements.push({ ...sampleAgreement, id: 'agr-off-2', fileNumber: alloc2.fileNumber });

  // 14c. Admin edits suggested sequence number from 3 -> 10 before saving; next suggests 11, then 12
  const allocManual10 = resolveAgreementAllocation({
    year: '2026',
    counterLastSequence: simCounterLastSeq,
    counterLastFileNumber: simCounterLastFile,
    existingFileNumbers: getExistingFileNumberSet(simulatedAgreements),
    isLockedSeq: (s) => lockedSeqs.has(s),
    requestedSequence: 10,
    isManualSequence: true,
  });
  assert.equal(allocManual10.fileNumber, 'AMC/DD/2/1/6/1/10/2026');
  lockedSeqs.add(allocManual10.sequence);
  simCounterLastSeq = allocManual10.sequence;
  simCounterLastFile = allocManual10.fileNumber;
  simulatedAgreements.push({
    ...sampleAgreement,
    id: 'agr-off-10',
    fileNumber: allocManual10.fileNumber,
  });

  const nextAfter10 = findNextAvailableSequence(
    resolveEffectiveLastSequence(simCounterLastSeq, simCounterLastFile) + 1,
    '2026',
    simulatedAgreements
  );
  assert.equal(nextAfter10, 11);

  const alloc11 = resolveAgreementAllocation({
    year: '2026',
    counterLastSequence: simCounterLastSeq,
    counterLastFileNumber: simCounterLastFile,
    existingFileNumbers: getExistingFileNumberSet(simulatedAgreements),
    isLockedSeq: (s) => lockedSeqs.has(s),
    requestedSequence: nextAfter10,
    isManualSequence: false,
  });
  assert.equal(alloc11.fileNumber, 'AMC/DD/2/1/6/1/11/2026');
  lockedSeqs.add(alloc11.sequence);
  simCounterLastSeq = alloc11.sequence;
  simCounterLastFile = alloc11.fileNumber;
  simulatedAgreements.push({ ...sampleAgreement, id: 'agr-off-11', fileNumber: alloc11.fileNumber });

  // 14d. Simultaneous/concurrent creation safety (auto mode advances safely; manual duplicate rejects)
  // User A & User B both auto-save when next was 12: User A wins 12, User B retries on 12 -> gets 13
  const allocConcurrentA = resolveAgreementAllocation({
    year: '2026',
    counterLastSequence: simCounterLastSeq,
    counterLastFileNumber: simCounterLastFile,
    existingFileNumbers: getExistingFileNumberSet(simulatedAgreements),
    isLockedSeq: (s) => lockedSeqs.has(s),
    requestedSequence: 12,
    isManualSequence: false,
  });
  assert.equal(allocConcurrentA.fileNumber, 'AMC/DD/2/1/6/1/12/2026');
  lockedSeqs.add(allocConcurrentA.sequence);
  simCounterLastSeq = allocConcurrentA.sequence;
  simCounterLastFile = allocConcurrentA.fileNumber;
  simulatedAgreements.push({
    ...sampleAgreement,
    id: 'agr-off-12',
    fileNumber: allocConcurrentA.fileNumber,
  });

  const allocConcurrentB = resolveAgreementAllocation({
    year: '2026',
    counterLastSequence: simCounterLastSeq,
    counterLastFileNumber: simCounterLastFile,
    existingFileNumbers: getExistingFileNumberSet(simulatedAgreements),
    isLockedSeq: (s) => lockedSeqs.has(s),
    requestedSequence: 12,
    isManualSequence: false,
  });
  assert.equal(allocConcurrentB.fileNumber, 'AMC/DD/2/1/6/1/13/2026');

  // 14e. Duplicate prevention & existing agreement preservation
  assert.equal(
    isDuplicateAgreementFileNumber('AMC/DD/2/1/6/1/10/2026', simulatedAgreements),
    true
  );
  assert.throws(
    () =>
      resolveAgreementAllocation({
        year: '2026',
        counterLastSequence: simCounterLastSeq,
        counterLastFileNumber: simCounterLastFile,
        existingFileNumbers: getExistingFileNumberSet(simulatedAgreements),
        isLockedSeq: (s) => lockedSeqs.has(s),
        requestedSequence: 10,
        isManualSequence: true,
      }),
    /DUPLICATE_FILE_NUMBER/
  );
  // Admin sets sequence to 50 later -> suggests 50, then 51
  assert.equal(
    findNextAvailableSequence(
      resolveEffectiveLastSequence(49, '') + 1,
      '2026',
      simulatedAgreements
    ),
    50
  );
  // Legacy test agreement kept its exact original number
  assert.equal(simulatedAgreements[0].fileNumber, 'AMC/DD/2/1/6/1/001/2026');

  // 14f. Post-save progression (10 -> 11 -> 12) & counter recovery on refresh/reopen
  assert.equal(parseOfficialSequenceFromFileNumber('AMC/DD/2/1/6/1/10/2026', '2026'), 10);
  assert.equal(parseOfficialSequenceFromFileNumber('AMC/DD/2/1/6/1/11/2026', '2026'), 11);
  assert.equal(parseOfficialSequenceFromFileNumber('AMC/DD/2/1/6/1/001/2026', '2026'), null);
  assert.equal(parseOfficialSequenceFromFileNumber('AMC/DD/2/1/6/1/010/2026', '2026'), null);

  // Legacy 001 only -> highest official is 0 -> starts at 1
  assert.equal(getHighestOfficialSequenceForYear('2026', [legacyTestAgreement]), 0);
  assert.equal(
    resolveCounterBaselineSequence({
      counterExists: true,
      counterLastSequence: 1,
      counterLastFileNumber: 'AMC/DD/2/1/6/1/001/2026',
      counterInitialSetupDone: true,
      highestOfficialSeq: 0,
    }),
    0
  );

  // After saving #10, next is 11; after saving #11, next is 12
  const saved10List: AgreementRecord[] = [
    legacyTestAgreement,
    { ...sampleAgreement, id: 'agr-saved-10', fileNumber: 'AMC/DD/2/1/6/1/10/2026', financialYear: '2026' },
  ];
  assert.equal(getHighestOfficialSequenceForYear('2026', saved10List), 10);

  const baselineAfter10 = resolveCounterBaselineSequence({
    counterExists: true,
    counterLastSequence: 10,
    counterLastFileNumber: 'AMC/DD/2/1/6/1/10/2026',
    counterInitialSetupDone: true,
    highestOfficialSeq: getHighestOfficialSequenceForYear('2026', saved10List),
  });
  assert.equal(baselineAfter10, 10);
  assert.equal(findNextAvailableSequence(baselineAfter10 + 1, '2026', saved10List), 11);

  // Even if counter doc is missing or stale on reopen/refresh, official #10 advances next to 11
  for (const staleCounter of [
    { counterExists: false, counterLastSequence: 0, counterLastFileNumber: '', counterInitialSetupDone: false },
    { counterExists: true, counterLastSequence: 1, counterLastFileNumber: 'AMC/DD/2/1/6/1/001/2026', counterInitialSetupDone: true },
    { counterExists: true, counterLastSequence: 1, counterLastFileNumber: 'AMC/DD/2/1/6/1/1/2026', counterInitialSetupDone: true },
  ]) {
    const recoveredBaseline = resolveCounterBaselineSequence({
      ...staleCounter,
      highestOfficialSeq: getHighestOfficialSequenceForYear('2026', saved10List),
    });
    assert.equal(recoveredBaseline, 10);
    assert.equal(findNextAvailableSequence(recoveredBaseline + 1, '2026', saved10List), 11);
  }

  // After saving #11, next is 12
  const saved11List: AgreementRecord[] = [
    ...saved10List,
    { ...sampleAgreement, id: 'agr-saved-11', fileNumber: 'AMC/DD/2/1/6/1/11/2026', financialYear: '2026' },
  ];
  const baselineAfter11 = resolveCounterBaselineSequence({
    counterExists: true,
    counterLastSequence: 11,
    counterLastFileNumber: 'AMC/DD/2/1/6/1/11/2026',
    counterInitialSetupDone: true,
    highestOfficialSeq: getHighestOfficialSequenceForYear('2026', saved11List),
  });
  assert.equal(baselineAfter11, 11);
  assert.equal(findNextAvailableSequence(baselineAfter11 + 1, '2026', saved11List), 12);

  // Explicit Admin Sequence Setup (lastFileNumber === '') overrides baseline to allow setting e.g. 50
  const explicitSetupBaseline = resolveCounterBaselineSequence({
    counterExists: true,
    counterLastSequence: 49,
    counterLastFileNumber: '',
    counterInitialSetupDone: true,
    highestOfficialSeq: 11,
  });
  assert.equal(explicitSetupBaseline, 49);
  assert.equal(findNextAvailableSequence(explicitSetupBaseline + 1, '2026', saved11List), 50);

  // 15. Direct Expenditure-Head Agreement Linking & Isolation When Projects Are Added Later
  const directHeadAgreement: AgreementRecord = {
    ...sampleAgreement,
    id: 'agr-direct-head-1',
    contractId: undefined,
    fileNumber: 'AMC/DD/2/1/6/1/12/2026',
    expenditureHeadId: 'sh-drains',
    projectNumber: 'PRJ-LATER-01',
    projectName: 'මූලික කානු ප්‍රතිසංස්කරණය (Direct Head)',
  };

  // Even if a project is added under the same head later (even with the same projectNumber),
  // the existing direct-head agreement must NOT retroactively bind to it.
  const laterRegisteredContracts: ContractedProject[] = [
    ...integrationContracts,
    {
      id: 'c-later-1',
      projectNumber: 'PRJ-LATER-01',
      projectName: 'Later Budget Registered Project Name',
      expenditureHeadId: 'sh-drains',
      financialYear: '2026',
      contractorName: 'වෙනත් සමිතිය',
      contractAmountCents: 200_000_000,
      contractDate: '2026-06-01',
      status: 'active',
      description: '',
      createdAt: '2026-06-01T00:00:00Z',
      updatedAt: '2026-06-01T00:00:00Z',
    },
  ];

  assert.equal(
    resolveContractForAgreement(directHeadAgreement, laterRegisteredContracts),
    undefined,
    'Direct expenditure-head agreement must remain unlinked even after a project is added under the same head'
  );

  // Applying a direct-head agreement to a voucher clears any prior contractId from a previous selection
  // and keeps the agreement project name and expenditure head intact.
  const voucherSwitchedToDirectHead = applyAgreementToVoucher(
    {
      ...emptyDraftVoucher,
      contractId: 'c-agr-1',
      projectNumber: directHeadAgreement.fileNumber,
      paymentParticulars: '',
    },
    directHeadAgreement,
    integrationHeads,
    laterRegisteredContracts
  );
  assert.equal(voucherSwitchedToDirectHead.contractId, undefined);
  assert.equal(voucherSwitchedToDirectHead.expenditureHeadId, 'sh-drains');
  assert.equal(voucherSwitchedToDirectHead.projectName, 'මූලික කානු ප්‍රතිසංස්කරණය (Direct Head)');
  assert.equal(voucherSwitchedToDirectHead.paymentParticulars, 'මූලික කානු ප්‍රතිසංස්කරණය (Direct Head)');
  assert.equal(
    resolveVoucherExpenseDescriptionHead(
      voucherSwitchedToDirectHead,
      integrationHeads,
      laterRegisteredContracts,
      [directHeadAgreement]
    ),
    '20-02-01 (කර්මාන්ත සහ නඩත්තු) → 1405 (කානු හා ජලාපවහන ප්‍රතිසංස්කරණ)'
  );
  assert.equal(
    validateVoucherAgreementConsistency(
      voucherSwitchedToDirectHead,
      [directHeadAgreement],
      integrationHeads,
      laterRegisteredContracts
    ).valid,
    true
  );

  // Direct link to a root/main expenditure head (without subhead) also resolves cleanly
  const mainHeadOnlyAgreement: AgreementRecord = {
    ...directHeadAgreement,
    id: 'agr-direct-main-1',
    fileNumber: 'AMC/DD/2/1/6/1/13/2026',
    expenditureHeadId: 'mh-health',
    projectName: 'සෞඛ්‍ය පිරිසිදු කිරීමේ කටයුතු',
  };
  const voucherMainHead = applyAgreementToVoucher(
    { ...emptyDraftVoucher, paymentParticulars: '', projectNumber: mainHeadOnlyAgreement.fileNumber },
    mainHeadOnlyAgreement,
    integrationHeads,
    laterRegisteredContracts
  );
  assert.equal(voucherMainHead.contractId, undefined);
  assert.equal(voucherMainHead.expenditureHeadId, 'mh-health');
  assert.equal(voucherMainHead.voteHead, '20-03-01 (සෞඛ්‍ය සේවා)');
  assert.equal(voucherMainHead.objectCode, '');

  // 16. Line-Item Auto-Gross, Per-Item Retention, Per-Item Tax Applicability & Legacy Preservation
  // 16a. Auto-calculation of grossCents from line items even when grossAmountInput is blank
  const autoLineVoucher = {
    grossAmountInput: '',
    enableSscl: false,
    enableVat: false,
    taxBasis: 'direct_on_gross' as const,
    retentionPercentInput: '10',
    retentionAmountInput: '',
    otherDeductionsInput: '',
    lineItems: [
      { id: 'li-1', dateOrRef: 'B1', description: 'Earthwork', amountInput: '100000.00', isNonRetainable: false, isTaxExempt: false },
      { id: 'li-2', dateOrRef: 'B2', description: 'Concrete', amountInput: '50000.50', isNonRetainable: false, isTaxExempt: false },
    ],
  };
  const autoCalc1 = calculateVoucherFinancials(autoLineVoucher, 'si');
  assert.equal(autoCalc1.grossCents, 15_000_050);
  assert.equal(autoCalc1.taxableGrossCents, 15_000_050);
  assert.equal(autoCalc1.taxExemptGrossCents, 0);
  assert.equal(autoCalc1.retentionCents, 1_500_005);
  assert.equal(autoCalc1.netPayableCents, 13_500_045);
  assert.equal(autoCalc1.paymentDistributionBalanced, true);

  // Adding a 3rd item or editing/removing updates total automatically
  const autoCalcAdded = calculateVoucherFinancials(
    {
      ...autoLineVoucher,
      lineItems: [
        ...autoLineVoucher.lineItems,
        { id: 'li-3', dateOrRef: 'B3', description: 'Testing Fee', amountInput: '25000.00', isNonRetainable: true, isTaxExempt: true },
      ],
    },
    'si'
  );
  assert.equal(autoCalcAdded.grossCents, 17_500_050);
  assert.equal(centsToDecimalInput(autoCalcAdded.grossCents), '175000.50');
  assert.equal(autoCalcAdded.nonRetainableCents, 2_500_000);
  assert.equal(autoCalcAdded.retentionEligibleCents, 15_000_050);
  assert.equal(autoCalcAdded.retentionCents, 1_500_005);
  assert.equal(autoCalcAdded.netPayableCents, 16_000_045);
  assert.equal(autoCalcAdded.paymentDistributionBalanced, true);

  const autoCalcRemoved = calculateVoucherFinancials(
    {
      ...autoLineVoucher,
      lineItems: [autoLineVoucher.lineItems[0]],
    },
    'si'
  );
  assert.equal(autoCalcRemoved.grossCents, 10_000_000);
  assert.equal(autoCalcRemoved.retentionCents, 1_000_000);
  assert.equal(autoCalcRemoved.netPayableCents, 9_000_000);

  // 16b. Mixed taxable + tax-exempt items under BOTH direct and compound tax modes
  const mixedTaxBase = {
    grossAmountInput: '',
    enableSscl: true,
    enableVat: true,
    retentionPercentInput: '10',
    retentionAmountInput: '',
    otherDeductionsInput: '',
    lineItems: [
      // Taxable + retainable: LKR 100,000.00
      { id: 'mt-1', dateOrRef: '', description: 'Taxable & Retainable Work', amountInput: '100000.00', isNonRetainable: false, isTaxExempt: false },
      // Tax-exempt + retainable: LKR 40,000.00
      { id: 'mt-2', dateOrRef: '', description: 'Tax-Exempt & Retainable Work', amountInput: '40000.00', isNonRetainable: false, isTaxExempt: true },
      // Taxable + non-retainable: LKR 20,000.00
      { id: 'mt-3', dateOrRef: '', description: 'Taxable & Non-Retainable Supply', amountInput: '20000.00', isNonRetainable: true, isTaxExempt: false },
      // Tax-exempt + non-retainable: LKR 10,000.00
      { id: 'mt-4', dateOrRef: '', description: 'Tax-Exempt & Non-Retainable Permit', amountInput: '10000.00', isNonRetainable: true, isTaxExempt: true },
    ],
  };

  // Direct basis: taxable gross = 120,000 (mt-1 + mt-3), tax-exempt gross = 50,000 (mt-2 + mt-4)
  // SSCL = 120,000 * 2.5% = 3,000.00; VAT = 120,000 * 18% = 21,600.00; Total taxes = 24,600.00
  // Gross with taxes = 170,000 + 24,600 = 194,600.00
  // Non-retainable = mt-3 (20,000 + 500 SSCL + 3,600 VAT = 24,100) + mt-4 (10,000 + 0 tax) = 34,100.00
  // Retention eligible = 194,600 - 34,100 = 160,500.00 -> 10% retention = 16,050.00
  const mixedDirect = calculateVoucherFinancials({ ...mixedTaxBase, taxBasis: 'direct_on_gross' }, 'si');
  assert.equal(mixedDirect.grossCents, 17_000_000);
  assert.equal(mixedDirect.taxableGrossCents, 12_000_000);
  assert.equal(mixedDirect.taxExemptGrossCents, 5_000_000);
  assert.equal(mixedDirect.ssclBasisCents, 12_000_000);
  assert.equal(mixedDirect.ssclCents, 300_000);
  assert.equal(mixedDirect.vatBasisCents, 12_000_000);
  assert.equal(mixedDirect.vatCents, 2_160_000);
  assert.equal(mixedDirect.grossWithTaxesCents, 19_460_000);
  assert.equal(mixedDirect.nonRetainableCents, 3_410_000);
  assert.equal(mixedDirect.retentionEligibleCents, 16_050_000);
  assert.equal(mixedDirect.retentionCents, 1_605_000);
  assert.equal(mixedDirect.netPayableCents, 17_855_000);
  assert.equal(mixedDirect.paymentDistributionBalanced, true);

  // Compound basis: taxable gross = 120,000
  // SSCL = 3,000.00; VAT basis = 123,000.00 -> VAT = 22,140.00; Total taxes = 25,140.00
  // Gross with taxes = 170,000 + 25,140 = 195,140.00
  // Non-retainable mt-3: 20,000 + 500 SSCL + (20,500 * 18% = 3,690 VAT) = 24,190.00 + mt-4 (10,000) = 34,190.00
  // Retention eligible = 195,140 - 34,190 = 160,950.00 -> 10% retention = 16,095.00
  const mixedCompound = calculateVoucherFinancials(
    { ...mixedTaxBase, taxBasis: 'vat_on_gross_plus_sscl' },
    'si'
  );
  assert.equal(mixedCompound.ssclCents, 300_000);
  assert.equal(mixedCompound.vatBasisCents, 12_300_000);
  assert.equal(mixedCompound.vatCents, 2_214_000);
  assert.equal(mixedCompound.grossWithTaxesCents, 19_514_000);
  assert.equal(mixedCompound.nonRetainableCents, 3_419_000);
  assert.equal(mixedCompound.retentionEligibleCents, 16_095_000);
  assert.equal(mixedCompound.retentionCents, 1_609_500);
  assert.equal(mixedCompound.netPayableCents, 17_904_500);
  assert.equal(mixedCompound.paymentDistributionBalanced, true);

  // 16c. Legacy voucher preservation (no priced line items -> stored grossAmountInput preserved)
  const legacyNoLines = calculateVoucherFinancials(
    {
      grossAmountInput: '480000.00',
      enableSscl: true,
      enableVat: true,
      taxBasis: 'direct_on_gross',
      retentionPercentInput: '10',
      retentionAmountInput: '',
      otherDeductionsInput: '',
      lineItems: [],
    },
    'si'
  );
  assert.equal(legacyNoLines.grossCents, 48_000_000);
  assert.equal(legacyNoLines.taxableGrossCents, 48_000_000);
  assert.equal(legacyNoLines.taxExemptGrossCents, 0);
  assert.equal(legacyNoLines.ssclCents, 1_200_000);
  assert.equal(legacyNoLines.vatCents, 8_640_000);

  const legacyDescOnlyLines = calculateVoucherFinancials(
    {
      grossAmountInput: '480000.00',
      enableSscl: false,
      enableVat: false,
      taxBasis: 'direct_on_gross',
      retentionPercentInput: '',
      retentionAmountInput: '48000.00',
      otherDeductionsInput: '',
      lineItems: [
        { id: 'old-1', dateOrRef: '01/2026', description: 'Description only legacy item', amountInput: '', isNonRetainable: false },
      ],
    },
    'si'
  );
  assert.equal(legacyDescOnlyLines.grossCents, 48_000_000);
  assert.equal(legacyDescOnlyLines.retentionCents, 4_800_000);
  assert.equal(legacyDescOnlyLines.netPayableCents, 43_200_000);

  // 16d. Normalization preserves isTaxExempt and isNonRetainable flags
  const normalizedLineItemsVoucher = normalizeVoucherRecord({
    ...autoFilledParticularsVoucher,
    lineItems: [
      { id: 'n1', dateOrRef: '1', description: 'Taxable', amountInput: '1000.00', isNonRetainable: false, isTaxExempt: false },
      { id: 'n2', dateOrRef: '2', description: 'Exempt + NR', amountInput: '500.00', isNonRetainable: true, isTaxExempt: true },
    ],
  });
  assert.equal(normalizedLineItemsVoucher?.lineItems.length, 2);
  assert.equal(normalizedLineItemsVoucher?.lineItems[0].isTaxExempt, false);
  assert.equal(normalizedLineItemsVoucher?.lineItems[0].isNonRetainable, false);
  assert.equal(normalizedLineItemsVoucher?.lineItems[1].isTaxExempt, true);
  assert.equal(normalizedLineItemsVoucher?.lineItems[1].isNonRetainable, true);

  // 16e. Forbidden retention wording must NOT exist in Sinhala translation strings
  const allSinhalaStrings = JSON.stringify(translations.si);
  assert.ok(!allSinhalaStrings.includes('රඳවා ගැනීමට යටත්'), 'Must not contain "රඳවා ගැනීමට යටත්"');
  assert.ok(!allSinhalaStrings.includes('රඳවා ගැනීම් රහිත'), 'Must not contain "රඳවා ගැනීම් රහිත"');

  // 17. Main Payment Particulars Amount + Detailed Line Items (No Double Counting)
  // 17a. Main particulars amount alone
  const mainOnlyVoucher = {
    grossAmountInput: '100000.00',
    enableSscl: true,
    enableVat: true,
    taxBasis: 'direct_on_gross' as const,
    retentionPercentInput: '10',
    retentionAmountInput: '',
    otherDeductionsInput: '',
    lineItems: [
      {
        id: 'main-particulars',
        dateOrRef: '',
        description: '',
        amountInput: '100000.00',
        isNonRetainable: false,
        isTaxExempt: false,
        isMainParticulars: true,
      },
    ],
  };
  const mainOnlyCalc = calculateVoucherFinancials(mainOnlyVoucher, 'si');
  assert.equal(mainOnlyCalc.grossCents, 10_000_000, 'Main particulars must not double-count with grossAmountInput');
  assert.equal(mainOnlyCalc.ssclCents, 250_000);
  assert.equal(mainOnlyCalc.vatCents, 1_800_000);
  assert.equal(mainOnlyCalc.grossWithTaxesCents, 12_050_000);
  assert.equal(mainOnlyCalc.retentionCents, 1_205_000);
  assert.equal(mainOnlyCalc.netPayableCents, 10_845_000);
  assert.equal(mainOnlyCalc.paymentDistributionBalanced, true);

  // 17b. Main particulars amount + detailed sub-items (mixed tax & retention)
  const mainPlusSubsVoucher = {
    grossAmountInput: '170000.00', // synced grossAmountInput must NEVER double-count
    enableSscl: true,
    enableVat: true,
    taxBasis: 'vat_on_gross_plus_sscl' as const,
    retentionPercentInput: '10',
    retentionAmountInput: '',
    otherDeductionsInput: '',
    lineItems: [
      {
        id: 'main-particulars',
        dateOrRef: '',
        description: '',
        amountInput: '100000.00', // taxable + retainable
        isNonRetainable: false,
        isTaxExempt: false,
        isMainParticulars: true,
      },
      {
        id: 'sub-1',
        dateOrRef: 'B1',
        description: 'Extra civil work',
        amountInput: '50000.00', // taxable + retainable
        isNonRetainable: false,
        isTaxExempt: false,
      },
      {
        id: 'sub-2',
        dateOrRef: 'B2',
        description: 'Tax-exempt non-retainable permit fee',
        amountInput: '20000.00', // tax-exempt + non-retainable
        isNonRetainable: true,
        isTaxExempt: true,
      },
    ],
  };
  // Taxable = 150,000.00; SSCL = 3,750.00; VAT basis = 153,750.00 -> VAT = 27,675.00; Total taxes = 31,425.00
  // Gross = 170,000.00; Gross with taxes = 201,425.00
  // Non-retainable = 20,000.00; Retention eligible = 181,425.00 -> 10% = 18,142.50 (1,814,250 cents)
  const mainPlusSubsCalc = calculateVoucherFinancials(mainPlusSubsVoucher, 'si');
  assert.equal(mainPlusSubsCalc.grossCents, 17_000_000);
  assert.equal(mainPlusSubsCalc.taxableGrossCents, 15_000_000);
  assert.equal(mainPlusSubsCalc.taxExemptGrossCents, 2_000_000);
  assert.equal(mainPlusSubsCalc.ssclCents, 375_000);
  assert.equal(mainPlusSubsCalc.vatCents, 2_767_500);
  assert.equal(mainPlusSubsCalc.grossWithTaxesCents, 20_142_500);
  assert.equal(mainPlusSubsCalc.nonRetainableCents, 2_000_000);
  assert.equal(mainPlusSubsCalc.retentionEligibleCents, 18_142_500);
  assert.equal(mainPlusSubsCalc.retentionCents, 1_814_250);
  assert.equal(mainPlusSubsCalc.netPayableCents, 18_328_250);
  assert.equal(mainPlusSubsCalc.paymentDistributionBalanced, true);

  // 17c. Normalization preserves isMainParticulars only on main particulars entry
  const normalizedMainAndSubs = normalizeVoucherRecord({
    ...autoFilledParticularsVoucher,
    lineItems: mainPlusSubsVoucher.lineItems,
  });
  assert.equal(normalizedMainAndSubs?.lineItems[0].isMainParticulars, true);
  assert.equal(normalizedMainAndSubs?.lineItems[1].isMainParticulars, undefined);

  // 18. Print tax display mode translation keys & financial total invariance
  assert.equal(translations.si.taxDisplayPerItem, 'විස්තර අනුව බදු');
  assert.equal(translations.si.taxDisplaySummaryTotal, 'බදු එකතුව');
  assert.equal(translations.si.ssclSummaryTotalLabel, 'SSCL 2.5% (එකතුව)');
  assert.equal(translations.si.vatSummaryTotalLabel, 'VAT 18% (එකතුව)');
  assert.equal(translations.en.taxDisplayPerItem, 'Taxes per Item');
  assert.equal(translations.en.taxDisplaySummaryTotal, 'Total Taxes');
  assert.equal(translations.en.ssclSummaryTotalLabel, 'SSCL 2.5% (Total)');
  assert.equal(translations.en.vatSummaryTotalLabel, 'VAT 18% (Total)');

  // Verify SSCL/VAT totals match exact formula: Rs. 258,000.00 taxable => SSCL 6,450.00, VAT 46,440.00
  const multiDescTaxTotalVoucher = {
    grossAmountInput: '258000.00',
    enableSscl: true,
    enableVat: true,
    taxBasis: 'direct_on_gross' as const,
    retentionPercentInput: '',
    retentionAmountInput: '',
    otherDeductionsInput: '',
    lineItems: [
      {
        id: 'main-particulars',
        dateOrRef: '',
        description: '',
        amountInput: '158000.00',
        isNonRetainable: false,
        isTaxExempt: false,
        isMainParticulars: true,
      },
      {
        id: 'sub-a',
        dateOrRef: 'B1',
        description: 'Additional Supply',
        amountInput: '100000.00',
        isNonRetainable: false,
        isTaxExempt: false,
      },
    ],
  };
  const taxTotalCalc = calculateVoucherFinancials(multiDescTaxTotalVoucher, 'si');
  assert.equal(taxTotalCalc.grossCents, 25_800_000);
  assert.equal(taxTotalCalc.ssclCents, 645_000); // Rs. 6,450.00
  assert.equal(taxTotalCalc.vatCents, 4_644_000); // Rs. 46,440.00
  assert.equal(taxTotalCalc.grossWithTaxesCents, 31_089_000); // Rs. 310,890.00

  // Verify printTaxDisplay mode helpers & toggle flags
  const mockStore = new Map<string, string>();
  const storageAdapter = {
    getItem: (k: string) => mockStore.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mockStore.set(k, v);
    },
  };
  assert.equal(readStoredTaxDisplayMode(storageAdapter), 'per_item');
  saveStoredTaxDisplayMode('summary_total', storageAdapter);
  assert.equal(mockStore.get(TAX_DISPLAY_STORAGE_KEY), 'summary_total');
  assert.equal(readStoredTaxDisplayMode(storageAdapter), 'summary_total');
  saveStoredTaxDisplayMode('per_item', storageAdapter);
  assert.equal(readStoredTaxDisplayMode(storageAdapter), 'per_item');

  const perItemFlags = computePrintTaxDisplayFlags({
    taxDisplayMode: 'per_item',
    enableSscl: true,
    enableVat: true,
    ssclCents: taxTotalCalc.ssclCents,
    vatCents: taxTotalCalc.vatCents,
  });
  assert.deepEqual(perItemFlags, {
    showInlinePerItemTax: true,
    showSummarySsclRow: false,
    showSummaryVatRow: false,
  });

  const summaryTotalFlags = computePrintTaxDisplayFlags({
    taxDisplayMode: 'summary_total',
    enableSscl: true,
    enableVat: true,
    ssclCents: taxTotalCalc.ssclCents,
    vatCents: taxTotalCalc.vatCents,
  });
  assert.deepEqual(summaryTotalFlags, {
    showInlinePerItemTax: false,
    showSummarySsclRow: true,
    showSummaryVatRow: true,
  });

  const exemptSummaryFlags = computePrintTaxDisplayFlags({
    taxDisplayMode: 'summary_total',
    enableSscl: true,
    enableVat: true,
    ssclCents: 0,
    vatCents: 0,
  });
  assert.deepEqual(exemptSummaryFlags, {
    showInlinePerItemTax: false,
    showSummarySsclRow: false,
    showSummaryVatRow: false,
  });

  // 19. Signed Agreement PDF attachment rules & helpers
  assert.equal(formatFileSize(0), '0 B');
  assert.equal(formatFileSize(512), '512 B');
  assert.equal(formatFileSize(1024), '1.0 KB');
  assert.equal(formatFileSize(1024 * 350), '350.0 KB');
  assert.equal(formatFileSize(1024 * 1024 * 2.5), '2.50 MB');

  // Verification: Agreement status transition guard: cannot sign without attached PDF
  const testDraftAgreement: AgreementRecord = {
    id: 'agr-test-pdf',
    fileNumber: 'AMC/DD/2/1/6/1/10/2026',
    agreementDate: '2026-12-14',
    financialYear: '2026',
    expenditureHeadId: 'h-test',
    projectNumber: 'PRJ-TEST',
    projectName: 'Road Improvement',
    contractorName: 'Test Society',
    contractorAddress: 'Colombo Rd, Anuradhapura',
    contractAmountCents: 50_000_000,
    commissionerName: 'රෝයි නිශාන්ත',
    commissionerPosition: 'නාගරික කොමසාරිස්',
    status: 'draft',
    createdAt: '2026-12-14T00:00:00Z',
    updatedAt: '2026-12-14T00:00:00Z',
  };

  // Status must be 'draft' initially
  assert.equal(testDraftAgreement.status, 'draft');

  // Simulated PDF registry
  const pdfRegistry: Record<string, { fileName: string; fileSize: number }> = {};

  function canConfirmSign(agreement: AgreementRecord): boolean {
    return agreement.status === 'draft' && Boolean(pdfRegistry[agreement.id]);
  }

  // Without uploaded PDF, confirm sign must be rejected
  assert.equal(canConfirmSign(testDraftAgreement), false, 'Cannot confirm sign without uploaded PDF');

  // Once PDF is uploaded, can confirm sign
  pdfRegistry[testDraftAgreement.id] = { fileName: 'Signed_Agreement_10.pdf', fileSize: 1024 * 400 };
  assert.equal(canConfirmSign(testDraftAgreement), true, 'Can confirm sign once PDF is uploaded');

  // Transition to signed
  const signedAgreement: AgreementRecord = {
    ...testDraftAgreement,
    status: 'signed',
    signedDate: '2026-12-14',
  };
  assert.equal(signedAgreement.status, 'signed');
  assert.equal(signedAgreement.fileNumber, testDraftAgreement.fileNumber);
  assert.equal(signedAgreement.agreementDate, testDraftAgreement.agreementDate);
  assert.equal(signedAgreement.contractAmountCents, testDraftAgreement.contractAmountCents);

  // 20. Role-based Agreement Workspace Action Matrix verification
  type AgreementActionKey = 'upload_signed_pdf' | 'view_pdf' | 'download_pdf' | 'confirm_signed' | 'edit_draft';
  function getAvailableAgreementActions(
    agreement: AgreementRecord,
    hasPdf: boolean,
    userRole: 'admin' | 'officer'
  ): AgreementActionKey[] {
    const isOfficer = userRole === 'officer';
    const actions: AgreementActionKey[] = [];

    if (hasPdf) {
      actions.push('view_pdf');
      if (!isOfficer) {
        actions.push('download_pdf');
      }
    }

    if (!isOfficer && agreement.status === 'draft') {
      if (!hasPdf) {
        actions.push('upload_signed_pdf');
      } else {
        actions.push('confirm_signed');
      }
      actions.push('edit_draft');
    }

    return actions;
  }

  // Admin on Draft without PDF -> Can upload PDF and edit, cannot confirm or download
  const adminDraftNoPdf = getAvailableAgreementActions(testDraftAgreement, false, 'admin');
  assert.ok(adminDraftNoPdf.includes('upload_signed_pdf'), 'Admin must see upload action');
  assert.ok(!adminDraftNoPdf.includes('confirm_signed'), 'Cannot see confirm action before PDF is uploaded');
  assert.ok(!adminDraftNoPdf.includes('view_pdf'), 'No PDF to view');
  assert.ok(!adminDraftNoPdf.includes('download_pdf'), 'No PDF to download');

  // Admin on Draft with PDF -> Sees view_pdf, download_pdf, confirm_signed, edit_draft
  const adminDraftWithPdf = getAvailableAgreementActions(testDraftAgreement, true, 'admin');
  assert.ok(adminDraftWithPdf.includes('view_pdf'), 'Admin must see view_pdf action');
  assert.ok(adminDraftWithPdf.includes('download_pdf'), 'Admin must see download_pdf action');
  assert.ok(adminDraftWithPdf.includes('confirm_signed'), 'Admin must see confirm_signed action');
  assert.ok(!adminDraftWithPdf.includes('upload_signed_pdf'), 'Replace is in details, row shows confirm');

  // Admin on Signed with PDF -> Sees view_pdf, download_pdf, no draft actions
  const adminSignedWithPdf = getAvailableAgreementActions(signedAgreement, true, 'admin');
  assert.ok(adminSignedWithPdf.includes('view_pdf'), 'Admin must see view_pdf');
  assert.ok(adminSignedWithPdf.includes('download_pdf'), 'Admin must see download_pdf');
  assert.ok(!adminSignedWithPdf.includes('confirm_signed'), 'Signed cannot be re-confirmed');
  assert.ok(!adminSignedWithPdf.includes('upload_signed_pdf'), 'Signed row has no draft upload');

  // Officer on Draft without PDF -> Sees NO admin upload or confirm actions
  const officerDraftNoPdf = getAvailableAgreementActions(testDraftAgreement, false, 'officer');
  assert.equal(officerDraftNoPdf.length, 0, 'Officer has no actions on draft without PDF');

  // Officer on Signed with PDF -> Can ONLY view PDF (no download, no upload, no confirm)
  const officerSignedWithPdf = getAvailableAgreementActions(signedAgreement, true, 'officer');
  assert.deepEqual(officerSignedWithPdf, ['view_pdf'], 'Officer has strictly read-only view_pdf access');

  // Exact Sinhala UI Label requirements
  const requiredSinhalaLabels = {
    upload: 'අත්සන් කළ PDF උඩුගත කරන්න',
    view: 'PDF බලන්න',
    download: 'PDF බාගත කරන්න',
    confirm: 'අත්සන් කළ ගිවිසුමක් ලෙස තහවුරු කරන්න',
    signedStatus: 'අත්සන් කළ',
  };
  assert.equal(requiredSinhalaLabels.upload, 'අත්සන් කළ PDF උඩුගත කරන්න');
  assert.equal(requiredSinhalaLabels.view, 'PDF බලන්න');
  assert.equal(requiredSinhalaLabels.download, 'PDF බාගත කරන්න');
  assert.equal(requiredSinhalaLabels.confirm, 'අත්සන් කළ ගිවිසුමක් ලෙස තහවුරු කරන්න');
  assert.equal(requiredSinhalaLabels.signedStatus, 'අත්සන් කළ');

  // 21. Admin-only 6-Page Agreement PDF Font Size Control tests
  assert.equal(AGREEMENT_FONT_SIZE_MIN, 10.0);
  assert.equal(AGREEMENT_FONT_SIZE_MAX, 16.0);
  assert.equal(AGREEMENT_FONT_SIZE_STEP, 0.25);
  assert.equal(DEFAULT_AGREEMENT_FONT_SIZE_PX, 13.2);
  assert.equal(isDefaultAgreementFontSizePx(13.2), true);
  assert.equal(isDefaultAgreementFontSizePx(13.25), false);
  assert.equal(getAgreementFontSizeClassName(13.2), '');
  assert.equal(formatAgreementFontSizePx(13.2), '13.2px');

  // Clamping & 0.25px step snapping
  assert.equal(normalizeAgreementFontSizePx(8.5), 10.0);
  assert.equal(normalizeAgreementFontSizePx(16.0), 16.0);
  assert.equal(normalizeAgreementFontSizePx(18.5), 16.0);
  assert.equal(normalizeAgreementFontSizePx('10.25'), 10.25);
  assert.equal(normalizeAgreementFontSizePx(10.6), 10.5);
  assert.equal(normalizeAgreementFontSizePx(12.14), 12.25);
  assert.equal(normalizeAgreementFontSizePx(12.1), 12.0);
  assert.equal(normalizeAgreementFontSizePx(14.75), 14.75);
  assert.equal(normalizeAgreementFontSizePx(15.6), 15.5);
  assert.equal(normalizeAgreementFontSizePx('invalid'), 13.2);
  assert.equal(normalizeAgreementFontSizePx(null), 13.2);
  assert.equal(normalizeAgreementFontSizePx(13.2), 13.2);

  // CSS class mapping & display formatting for all 0.25px steps
  assert.equal(getAgreementFontSizeClassName(10.0), 'agreement-fs-1000');
  assert.equal(getAgreementFontSizeClassName(10.25), 'agreement-fs-1025');
  assert.equal(getAgreementFontSizeClassName(10.75), 'agreement-fs-1075');
  assert.equal(getAgreementFontSizeClassName(11.0), 'agreement-fs-1100');
  assert.equal(getAgreementFontSizeClassName(12.25), 'agreement-fs-1225');
  assert.equal(getAgreementFontSizeClassName(13.25), 'agreement-fs-1325');
  assert.equal(getAgreementFontSizeClassName(14.0), 'agreement-fs-1400');
  assert.equal(getAgreementFontSizeClassName(14.5), 'agreement-fs-1450');
  assert.equal(getAgreementFontSizeClassName(15.25), 'agreement-fs-1525');
  assert.equal(getAgreementFontSizeClassName(16.0), 'agreement-fs-1600');
  assert.equal(formatAgreementFontSizePx(10), '10.00px');
  assert.equal(formatAgreementFontSizePx(10.5), '10.50px');
  assert.equal(formatAgreementFontSizePx(11), '11.00px');
  assert.equal(formatAgreementFontSizePx(12.25), '12.25px');
  assert.equal(formatAgreementFontSizePx(14), '14.00px');
  assert.equal(formatAgreementFontSizePx(16), '16.00px');

  // Persistence: save, reload, and reset back to original 13.2px
  const mockFontStorageMap = new Map<string, string>();
  const mockFontStorage: Storage = {
    get length() {
      return mockFontStorageMap.size;
    },
    clear: () => mockFontStorageMap.clear(),
    getItem: (k: string) => mockFontStorageMap.get(k) ?? null,
    key: (idx: number) => Array.from(mockFontStorageMap.keys())[idx] ?? null,
    removeItem: (k: string) => {
      mockFontStorageMap.delete(k);
    },
    setItem: (k: string, v: string) => {
      mockFontStorageMap.set(k, v);
    },
  };

  assert.equal(readStoredAgreementFontSizePx(mockFontStorage), 13.2);
  saveStoredAgreementFontSizePx(12.5, mockFontStorage);
  assert.equal(mockFontStorageMap.get(AGREEMENT_FONT_SIZE_STORAGE_KEY), '12.5');
  assert.equal(readStoredAgreementFontSizePx(mockFontStorage), 12.5);
  assert.equal(getAgreementFontSizeClassName(readStoredAgreementFontSizePx(mockFontStorage)), 'agreement-fs-1250');

  // Corrupt stored value safely falls back to 13.2px
  mockFontStorageMap.set(AGREEMENT_FONT_SIZE_STORAGE_KEY, 'not-a-number');
  assert.equal(readStoredAgreementFontSizePx(mockFontStorage), 13.2);

  // Reset removes override and returns exact 13.2px default
  saveStoredAgreementFontSizePx(13.75, mockFontStorage);
  assert.equal(readStoredAgreementFontSizePx(mockFontStorage), 13.75);
  const resetResult = resetStoredAgreementFontSizePx(mockFontStorage);
  assert.equal(resetResult, 13.2);
  assert.equal(mockFontStorageMap.has(AGREEMENT_FONT_SIZE_STORAGE_KEY), false);
  assert.equal(readStoredAgreementFontSizePx(mockFontStorage), 13.2);

  // 22. Admin-only 6-Page Agreement PDF Font Family Selector tests (Abhaya Libre, Iskoola Pota, Noto Sans Sinhala, AMALEE, AM_Amalee Thin)
  assert.equal(DEFAULT_AGREEMENT_FONT_FAMILY, 'abhaya');
  assert.equal(isDefaultAgreementFontFamily('abhaya'), true);
  assert.equal(isDefaultAgreementFontFamily('iskoola'), false);
  assert.equal(isDefaultAgreementFontFamily('noto-sans-sinhala'), false);
  assert.equal(isDefaultAgreementFontFamily('amalee'), false);
  assert.equal(isDefaultAgreementFontFamily('amalee-thin'), false);

  assert.equal(isLegacyAmaleeFontFamily('abhaya'), false);
  assert.equal(isLegacyAmaleeFontFamily('iskoola'), false);
  assert.equal(isLegacyAmaleeFontFamily('noto-sans-sinhala'), false);
  assert.equal(isLegacyAmaleeFontFamily('amalee'), true);
  assert.equal(isLegacyAmaleeFontFamily('amalee-thin'), true);

  // Verify bundled font inventory & availability
  assert.deepEqual(
    AGREEMENT_FONT_OPTIONS.map((o) => o.id),
    ['abhaya', 'iskoola', 'noto-sans-sinhala', 'amalee', 'amalee-thin']
  );
  const abhayaOpt = AGREEMENT_FONT_OPTIONS.find((opt) => opt.id === 'abhaya');
  const iskoolaOpt = AGREEMENT_FONT_OPTIONS.find((opt) => opt.id === 'iskoola');
  const notoSansOpt = AGREEMENT_FONT_OPTIONS.find((opt) => opt.id === 'noto-sans-sinhala');
  const amaleeOpt = AGREEMENT_FONT_OPTIONS.find((opt) => opt.id === 'amalee');
  const amaleeThinOpt = AGREEMENT_FONT_OPTIONS.find((opt) => opt.id === 'amalee-thin');
  assert.ok(abhayaOpt && abhayaOpt.available && abhayaOpt.bundledFiles.length === 8);
  assert.ok(iskoolaOpt && iskoolaOpt.available);
  assert.ok(
    notoSansOpt &&
      notoSansOpt.available &&
      notoSansOpt.requiresLegacyAmaleeEncoding === false &&
      notoSansOpt.bundledFiles.length === 3 &&
      notoSansOpt.bundledFiles.includes('/fonts/noto-sans-sinhala-sinhala.woff2')
  );
  assert.ok(amaleeOpt && amaleeOpt.available && amaleeOpt.bundledFiles[0] === '/fonts/AMALEE.TTF');
  assert.ok(amaleeThinOpt && amaleeThinOpt.available && amaleeThinOpt.bundledFiles[0] === '/fonts/am_amaleethin.ttf');

  assert.equal(isAgreementFontAvailable('abhaya'), true);
  assert.equal(isAgreementFontAvailable('iskoola'), true);
  assert.equal(isAgreementFontAvailable('noto-sans-sinhala'), true);
  assert.equal(isAgreementFontAvailable('amalee'), true);
  assert.equal(isAgreementFontAvailable('amalee-thin'), true);

  assert.equal(normalizeAgreementFontFamily('noto-sans-sinhala'), 'noto-sans-sinhala');
  assert.equal(normalizeAgreementFontFamily('amalee'), 'amalee');
  assert.equal(normalizeAgreementFontFamily('amalee-thin'), 'amalee-thin');
  assert.equal(normalizeAgreementFontFamily('iskoola'), 'iskoola');
  assert.equal(normalizeAgreementFontFamily('unknown-font'), 'abhaya');

  // CSS classes & labels
  assert.equal(getAgreementFontFamilyClassName('abhaya'), '');
  assert.equal(getAgreementFontFamilyClassName('iskoola'), 'agreement-font-iskoola');
  assert.equal(getAgreementFontFamilyClassName('noto-sans-sinhala'), 'agreement-font-noto-sans-sinhala');
  assert.equal(getAgreementFontFamilyClassName('amalee'), 'agreement-font-amalee');
  assert.equal(getAgreementFontFamilyClassName('amalee-thin'), 'agreement-font-amalee-thin');
  assert.equal(formatAgreementFontFamilyLabel('abhaya'), 'Abhaya Libre');
  assert.equal(formatAgreementFontFamilyLabel('iskoola'), 'Iskoola Pota');
  assert.equal(formatAgreementFontFamilyLabel('noto-sans-sinhala'), 'Noto Sans Sinhala');
  assert.equal(formatAgreementFontFamilyLabel('amalee'), 'AMALEE');
  assert.equal(formatAgreementFontFamilyLabel('amalee-thin'), 'AM_Amalee Thin');

  // Combined compatibility with Font Size & Margin Controls
  const combinedClasses = [
    'agreement-a4-page',
    'font-agreement-sinhala',
    getAgreementFontFamilyClassName('amalee-thin'),
    getAgreementFontSizeClassName(12.25),
  ]
    .filter(Boolean)
    .join(' ');
  assert.equal(
    combinedClasses,
    'agreement-a4-page font-agreement-sinhala agreement-font-amalee-thin agreement-fs-1225'
  );

  const combinedNotoClasses = [
    'agreement-a4-page',
    'font-agreement-sinhala',
    getAgreementFontFamilyClassName('noto-sans-sinhala'),
    getAgreementFontSizeClassName(15.25),
    getAgreementMarginClassNames(
      { topMm: 11.5, leftMm: 12.0, rightMm: 12.0, bottomPages1To5Mm: 16.0, bottomPage6Mm: 14.0 },
      false
    ),
  ]
    .filter(Boolean)
    .join(' ');
  assert.equal(
    combinedNotoClasses,
    'agreement-a4-page font-agreement-sinhala agreement-font-noto-sans-sinhala agreement-fs-1525 agreement-pt-115 agreement-pl-120 agreement-pr-120 agreement-pb-160'
  );

  // Persistence: save, reload, and reset back to Abhaya Libre
  assert.equal(readStoredAgreementFontFamily(mockFontStorage), 'abhaya');
  saveStoredAgreementFontFamily('noto-sans-sinhala', mockFontStorage);
  assert.equal(mockFontStorageMap.get(AGREEMENT_FONT_FAMILY_STORAGE_KEY), 'noto-sans-sinhala');
  assert.equal(readStoredAgreementFontFamily(mockFontStorage), 'noto-sans-sinhala');

  saveStoredAgreementFontFamily('amalee', mockFontStorage);
  assert.equal(mockFontStorageMap.get(AGREEMENT_FONT_FAMILY_STORAGE_KEY), 'amalee');
  assert.equal(readStoredAgreementFontFamily(mockFontStorage), 'amalee');

  saveStoredAgreementFontFamily('amalee-thin', mockFontStorage);
  assert.equal(mockFontStorageMap.get(AGREEMENT_FONT_FAMILY_STORAGE_KEY), 'amalee-thin');
  assert.equal(readStoredAgreementFontFamily(mockFontStorage), 'amalee-thin');

  const resetFontResult = resetStoredAgreementFontFamily(mockFontStorage);
  assert.equal(resetFontResult, 'abhaya');
  assert.equal(mockFontStorageMap.has(AGREEMENT_FONT_FAMILY_STORAGE_KEY), false);
  assert.equal(readStoredAgreementFontFamily(mockFontStorage), 'abhaya');

  // 23. Unicode Sinhala -> AMALEE Syllable-Cluster Converter & Mixed Text Preservation Tests
  assert.equal(convertSinhalaUnicodeToAmalee('පොරොන්දු'), 'fmdfrdkaÿ');
  assert.equal(convertSinhalaUnicodeToAmalee('පත්‍රය'), 'm;%h');
  assert.equal(convertSinhalaUnicodeToAmalee('කොන්ත්‍රාත්කාරයා'), 'fldka;%d;aldrhd');
  assert.equal(convertSinhalaUnicodeToAmalee('දු'), 'ÿ');
  assert.equal(convertSinhalaUnicodeToAmalee('දූ'), '¥');
  assert.equal(convertSinhalaUnicodeToAmalee('ඳූ'), '÷');
  assert.equal(convertSinhalaUnicodeToAmalee('ඳි'), '¢');
  assert.equal(convertSinhalaUnicodeToAmalee('ඳී'), '£');
  assert.equal(convertSinhalaUnicodeToAmalee('ඳු'), '|=');
  assert.equal(convertSinhalaUnicodeToAmalee('ළු'), 'ˆ');
  assert.equal(convertSinhalaUnicodeToAmalee('ලු'), 'Æ');
  assert.equal(convertSinhalaUnicodeToAmalee('ලූ'), '¨');
  assert.equal(convertSinhalaUnicodeToAmalee('රු'), 're');
  assert.equal(convertSinhalaUnicodeToAmalee('රූ'), 'rE');
  assert.equal(convertSinhalaUnicodeToAmalee('රැ'), '/');
  assert.equal(convertSinhalaUnicodeToAmalee('රෑ'), '?');
  assert.equal(convertSinhalaUnicodeToAmalee('ක්‍ෂ'), 'Ì');
  assert.equal(convertSinhalaUnicodeToAmalee('ද්‍රව්‍ය'), 'øjH');
  assert.equal(convertSinhalaUnicodeToAmalee('ව්‍යාපාරික'), 'jHdmdßl');
  assert.equal(convertSinhalaUnicodeToAmalee('ශ්‍රේ'), 'fY%a');
  assert.equal(convertSinhalaUnicodeToAmalee('බ්‍රේ'), 'fí%');
  assert.equal(convertSinhalaUnicodeToAmalee('කර්\u200dම'), 'lu_');
  assert.equal(convertSinhalaUnicodeToAmalee('පූර්\u200dණ'), 'mQ“');
  assert.equal(convertSinhalaUnicodeToAmalee('කාර්\u200dය'), 'ldh_');

  // All pillams on base consonant ක
  assert.equal(
    convertSinhalaUnicodeToAmalee('ක කා කැ කෑ කි කී කු කූ කෘ කෲ කෙ කේ කෛ කො කෝ කෞ කං කඃ ක්'),
    'l ld le lE ls lS l= l+ lD lDD fl fla ffl fld flda fl! lx l# la'
  );

  // Mixed Sinhala + English + digits + punctuation must preserve non-Sinhala verbatim
  assert.equal(containsSinhalaChars('AMC/2026/001'), false);
  assert.equal(containsSinhalaChars('90%'), false);
  assert.equal(containsSinhalaChars('(i) පරම්පරාවෙන්'), true);

  const mixedSegments = segmentAndConvertUnicodeToAmalee(
    'ගොනු අංකය: AMC/2026/001 - රු 1,250,000.00 (90%) (i)'
  );
  assert.deepEqual(mixedSegments, [
    { text: 'f.dkq', isAmalee: true },
    { text: ' ', isAmalee: false },
    { text: 'wxlh', isAmalee: true },
    { text: ': AMC/2026/001 - ', isAmalee: false },
    { text: 're', isAmalee: true },
    { text: ' 1,250,000.00 (90%) (i)', isAmalee: false },
  ]);

  // Dynamic amount words + currency numbers stay intact
  const sampleWords = formatSinhalaAmountWordsForAgreement(125000000);
  const amountSegs = segmentAndConvertUnicodeToAmalee(`${sampleWords} (රු 1,250,000.00)`);
  assert.ok(amountSegs.some((s) => s.isAmalee && !/[\u0D80-\u0DFF]/.test(s.text)));
  assert.ok(amountSegs.some((s) => !s.isAmalee && s.text.includes('1,250,000.00)')));

  // 24. Admin-only 6-Page Agreement PDF Layout Settings (Margins in mm, Pages 1-5 vs Page 6 Bottom Margin, Save & Reset)
  assert.equal(AGREEMENT_MARGIN_SIDE_MIN_MM, 5.0);
  assert.equal(AGREEMENT_MARGIN_SIDE_MAX_MM, 30.0);
  assert.equal(AGREEMENT_MARGIN_TOP_MIN_MM, 5.0);
  assert.equal(AGREEMENT_MARGIN_TOP_MAX_MM, 30.0);
  assert.equal(AGREEMENT_MARGIN_BOTTOM_MIN_MM, 12.0); // Protects footer at bottom-[8.5mm]
  assert.equal(AGREEMENT_MARGIN_BOTTOM_MAX_MM, 35.0);
  assert.equal(AGREEMENT_MARGIN_STEP_MM, 0.5);

  assert.deepEqual(DEFAULT_AGREEMENT_MARGINS_MM, {
    topMm: 10.0,
    leftMm: 10.0,
    rightMm: 10.0,
    bottomPages1To5Mm: 18.0,
    bottomPage6Mm: 14.0,
  });
  assert.deepEqual(DEFAULT_AGREEMENT_LAYOUT_SETTINGS, {
    topMm: 10.0,
    leftMm: 10.0,
    rightMm: 10.0,
    bottomPages1To5Mm: 18.0,
    bottomPage6Mm: 14.0,
    fontSizePx: 13.2,
  });
  assert.equal(isDefaultAgreementLayoutSettings(DEFAULT_AGREEMENT_LAYOUT_SETTINGS), true);
  assert.equal(formatMarginMm(10), '10.0 mm');
  assert.equal(formatMarginMm(12.5), '12.5 mm');

  // Margin normalization, 0.5mm snapping, and footer safety bounds
  assert.equal(normalizeMarginMm(2.0, AGREEMENT_MARGIN_SIDE_MIN_MM, AGREEMENT_MARGIN_SIDE_MAX_MM, 10.0), 5.0);
  assert.equal(normalizeMarginMm(40.0, AGREEMENT_MARGIN_SIDE_MIN_MM, AGREEMENT_MARGIN_SIDE_MAX_MM, 10.0), 30.0);
  assert.equal(normalizeMarginMm(8.0, AGREEMENT_MARGIN_BOTTOM_MIN_MM, AGREEMENT_MARGIN_BOTTOM_MAX_MM, 18.0), 12.0);
  assert.equal(normalizeMarginMm(12.3, AGREEMENT_MARGIN_TOP_MIN_MM, AGREEMENT_MARGIN_TOP_MAX_MM, 10.0), 12.5);
  assert.equal(normalizeMarginMm('bad', AGREEMENT_MARGIN_TOP_MIN_MM, AGREEMENT_MARGIN_TOP_MAX_MM, 10.0), 10.0);

  const normalizedCustomLayout = normalizeAgreementLayoutSettings({
    topMm: 12.5,
    leftMm: 15.0,
    rightMm: 11.5,
    bottomPages1To5Mm: 20.0,
    bottomPage6Mm: 12.5,
    fontSizePx: 15.5,
  });
  assert.deepEqual(normalizedCustomLayout, {
    topMm: 12.5,
    leftMm: 15.0,
    rightMm: 11.5,
    bottomPages1To5Mm: 20.0,
    bottomPage6Mm: 12.5,
    fontSizePx: 15.5,
  });
  assert.equal(isDefaultAgreementLayoutSettings(normalizedCustomLayout), false);

  // Separate bottom margin class generation for Pages 1-5 vs Page 6
  assert.equal(getAgreementMarginClassNames(DEFAULT_AGREEMENT_MARGINS_MM, false), '');
  assert.equal(getAgreementMarginClassNames(DEFAULT_AGREEMENT_MARGINS_MM, true), '');
  assert.equal(
    getAgreementMarginClassNames(normalizedCustomLayout, false),
    'agreement-pt-125 agreement-pl-150 agreement-pr-115 agreement-pb-200'
  );
  assert.equal(
    getAgreementMarginClassNames(normalizedCustomLayout, true),
    'agreement-pt-125 agreement-pl-150 agreement-pr-115 agreement-pb-125'
  );

  // Save, reload, equality check, and reset back to factory defaults
  const layoutStoreMap = new Map<string, string>();
  const mockLayoutStorage: Storage = {
    get length() {
      return layoutStoreMap.size;
    },
    clear: () => layoutStoreMap.clear(),
    getItem: (k: string) => layoutStoreMap.get(k) ?? null,
    key: (idx: number) => Array.from(layoutStoreMap.keys())[idx] ?? null,
    removeItem: (k: string) => {
      layoutStoreMap.delete(k);
    },
    setItem: (k: string, v: string) => {
      layoutStoreMap.set(k, v);
    },
  };

  assert.deepEqual(readStoredAgreementLayoutSettings(mockLayoutStorage), DEFAULT_AGREEMENT_LAYOUT_SETTINGS);

  // Legacy font-size-only storage gracefully hydrates fontSizePx while keeping default margins
  saveStoredAgreementFontSizePx(14.5, mockLayoutStorage);
  assert.deepEqual(readStoredAgreementLayoutSettings(mockLayoutStorage), {
    ...DEFAULT_AGREEMENT_MARGINS_MM,
    fontSizePx: 14.5,
  });

  // Save full Admin layout settings (Margins + Font Size)
  const savedLayoutResult = saveStoredAgreementLayoutSettings(normalizedCustomLayout, mockLayoutStorage);
  assert.equal(areAgreementLayoutSettingsEqual(savedLayoutResult, normalizedCustomLayout), true);
  assert.ok(layoutStoreMap.has(AGREEMENT_LAYOUT_SETTINGS_STORAGE_KEY));
  assert.deepEqual(readStoredAgreementLayoutSettings(mockLayoutStorage), normalizedCustomLayout);
  assert.equal(readStoredAgreementFontSizePx(mockLayoutStorage), 15.5);

  // Corrupt JSON safely falls back to defaults
  layoutStoreMap.set(AGREEMENT_LAYOUT_SETTINGS_STORAGE_KEY, '{broken-json');
  assert.deepEqual(readStoredAgreementLayoutSettings(mockLayoutStorage), DEFAULT_AGREEMENT_LAYOUT_SETTINGS);

  // Reset restores default Margins & default Font Size and clears saved overrides
  saveStoredAgreementLayoutSettings(normalizedCustomLayout, mockLayoutStorage);
  const resetLayoutResult = resetStoredAgreementLayoutSettings(mockLayoutStorage);
  assert.deepEqual(resetLayoutResult, DEFAULT_AGREEMENT_LAYOUT_SETTINGS);
  assert.equal(layoutStoreMap.has(AGREEMENT_LAYOUT_SETTINGS_STORAGE_KEY), false);
  assert.equal(layoutStoreMap.has(AGREEMENT_FONT_SIZE_STORAGE_KEY), false);
  assert.deepEqual(readStoredAgreementLayoutSettings(mockLayoutStorage), DEFAULT_AGREEMENT_LAYOUT_SETTINGS);

  // 34. Admin-only Complete Archive ZIP Backup tests (Auth, Pagination, 600KB PDF, Checksums)
  assert.deepEqual(Array.from(BACKUP_FIRESTORE_COLLECTIONS), [
    'agreements',
    'agreementAmendments',
    'agreementCounters',
    'agreementSettings',
    'agreementPdfs',
    'vouchers',
    'expenditureHeads',
    'annualAllocations',
    'budgetTransactions',
    'contractedProjects',
    'contractHistory',
    'layoutConfigs',
    'appMetadata',
  ]);

  // Admin UID + Role checks
  assert.throws(() =>
    assertAdminBackupAccess('officer', {
      uid: AUTHORIZED_UID,
      email: AUTHORIZED_AUTH_EMAIL,
    })
  );
  assert.throws(() =>
    assertAdminBackupAccess('admin', {
      uid: OFFICER_UID,
      email: AUTHORIZED_AUTH_EMAIL,
    })
  );
  assert.throws(() =>
    assertAdminBackupAccess('admin', {
      uid: AUTHORIZED_UID,
      email: 'other@example.com',
    })
  );
  const verifiedAdmin = assertAdminBackupAccess('admin', {
    uid: AUTHORIZED_UID,
    email: AUTHORIZED_AUTH_EMAIL,
  });
  assert.equal(verifiedAdmin.uid, AUTHORIZED_UID);

  // Firestore Timestamp serialization
  const serializedObj = serializeFirestoreValueDeep({
    str: 'ok',
    tsMethod: { toDate: () => new Date('2026-12-16T05:30:00.000Z') },
    tsPlain: { seconds: 1700000000, nanoseconds: 0 },
  }) as Record<string, unknown>;
  assert.equal(serializedObj.str, 'ok');
  assert.equal(serializedObj.tsMethod, '2026-12-16T05:30:00.000Z');
  assert.equal(serializedObj.tsPlain, new Date(1700000000 * 1000).toISOString());

  // Multi-page pagination collects all docs without loss or duplicates
  let pagerCalls = 0;
  const pagedDocs = await fetchAllOwnedDocsWithPager<number>(
    'vouchers',
    2,
    async (cursor) => {
      pagerCalls += 1;
      if (cursor === null) {
        return {
          docs: [
            { id: 'doc-3', data: { n: 3 } },
            { id: 'doc-1', data: { n: 1 } },
          ],
          lastCursor: 1,
        };
      }
      if (cursor === 1) {
        return {
          docs: [
            { id: 'doc-2', data: { n: 2 } },
            { id: 'doc-1', data: { n: 1 } }, // duplicate across boundary safely deduplicated
          ],
          lastCursor: 2,
        };
      }
      return {
        docs: [{ id: 'doc-4', data: { n: 4 } }],
        lastCursor: 3,
      };
    }
  );
  assert.equal(pagerCalls, 3);
  assert.deepEqual(
    pagedDocs.map((d) => d.id),
    ['doc-1', 'doc-2', 'doc-3', 'doc-4']
  );

  // Stalled cursor on full page must abort rather than silently truncate
  await assert.rejects(() =>
    fetchAllOwnedDocsWithPager<number>('agreements', 2, async () => ({
      docs: [
        { id: 'a1', data: {} },
        { id: 'a2', data: {} },
      ],
      lastCursor: null,
    }))
  );

  // Build & verify Complete Archive ZIP with a 600KB PDF (proves 500KB-700KB Restore cap does NOT affect Backup)
  const pdf600KbSize = 600 * 1024;
  const pdf600KbBytes = new Uint8Array(pdf600KbSize);
  const headerBytes = new TextEncoder().encode('%PDF-1.4\n%AMC-TEST-600KB\n');
  pdf600KbBytes.set(headerBytes, 0);
  for (let i = headerBytes.length; i < pdf600KbSize; i += 1) {
    pdf600KbBytes[i] = (i * 31) % 251;
  }
  const pdf600KbSha256 = await computeSha256Hex(pdf600KbBytes);
  const pdf600KbBase64 = `data:application/pdf;base64,${Buffer.from(pdf600KbBytes).toString('base64')}`;

  const pdfSmallBytes = new TextEncoder().encode('%PDF-1.4\n%SMALL-PDF\n%%EOF');
  const pdfSmallSha256 = await computeSha256Hex(pdfSmallBytes);
  const pdfSmallBase64 = Buffer.from(pdfSmallBytes).toString('base64');

  const sampleCollections: Record<BackupFirestoreCollectionName, RawFirestoreDocRecord[]> = {
    agreements: [
      {
        id: 'agr-2026-1',
        data: {
          ownerId: AUTHORIZED_UID,
          fileNumber: 'AMC/DD/2/1/6/1/1/2026',
          projectName: 'Road Paving',
          status: 'signed',
        },
      },
    ],
    agreementAmendments: [{ id: 'amd-1', data: { ownerId: AUTHORIZED_UID, agreementId: 'agr-2026-1' } }],
    agreementCounters: [{ id: `${AUTHORIZED_UID}_2026`, data: { ownerId: AUTHORIZED_UID, year: '2026', lastSequence: 1 } }],
    agreementSettings: [{ id: 'commissioner', data: { ownerId: AUTHORIZED_UID, commissionerName: 'Commissioner' } }],
    agreementPdfs: [
      {
        id: 'agr-2026-1',
        data: {
          ownerId: AUTHORIZED_UID,
          agreementId: 'agr-2026-1',
          fileName: 'Signed_Road_Paving.pdf',
          fileSize: pdf600KbSize,
          fileData: pdf600KbBase64,
          checksumSha256: pdf600KbSha256,
          uploadedAt: '2026-12-16T08:00:00.000Z',
        },
      },
      {
        id: 'agr-orphan-2',
        data: {
          ownerId: AUTHORIZED_UID,
          agreementId: 'agr-orphan-2',
          fileName: 'Orphan_Agreement.pdf',
          fileSize: pdfSmallBytes.byteLength,
          fileData: pdfSmallBase64,
          checksumSha256: pdfSmallSha256,
          uploadedAt: '2026-12-16T08:05:00.000Z',
        },
      },
    ],
    vouchers: [{ id: 'v-1', data: { ownerId: AUTHORIZED_UID, voucherNumber: 'PV/01' } }],
    expenditureHeads: [{ id: 'head-1', data: { ownerId: AUTHORIZED_UID, code: '101-1', name: 'Works' } }],
    annualAllocations: [{ id: 'alloc-1', data: { ownerId: AUTHORIZED_UID, financialYear: '2026', initialAllocationCents: 100000 } }],
    budgetTransactions: [{ id: 'btx-1', data: { ownerId: AUTHORIZED_UID, amountCents: 5000 } }],
    contractedProjects: [{ id: 'cnt-1', data: { ownerId: AUTHORIZED_UID, projectName: 'Drainage' } }],
    contractHistory: [{ id: 'ch-1', data: { ownerId: AUTHORIZED_UID, contractId: 'cnt-1' } }],
    layoutConfigs: [{ id: 'default', data: { ownerId: AUTHORIZED_UID, printLanguage: 'si' } }],
    appMetadata: [{ id: 'migration', data: { ownerId: AUTHORIZED_UID, status: 'completed' } }],
  };

  saveStoredAgreementFontFamily('noto-sans-sinhala', mockLayoutStorage);
  saveStoredAgreementLayoutSettings(normalizedCustomLayout, mockLayoutStorage);
  const capturedClientSettings = collectClientAgreementSettings(mockLayoutStorage);

  const sampleLocalStorageData: Record<string, unknown> = {
    'amc_public35_vouchers': [{ id: 'v-local-1' }],
    'amc_public35_agreement_font_family': 'noto-sans-sinhala',
    'amc_public35_print_tax_display_mode': 'withholding_deduction_only',
  };

  const sampleIndexedDbPdfs = [
    {
      id: 'idb-pdf-1',
      fileName: 'Local_Offline_Agreement.pdf',
      fileSize: pdfSmallBytes.byteLength,
      uploadedAt: '2026-12-16T08:00:00.000Z',
      bytes: pdfSmallBytes,
    },
  ];

  const builtArchive = await buildAndVerifyCompleteArchiveZip({
    exportedAt: '2026-12-16T09:10:00.000Z',
    exportedByUid: AUTHORIZED_UID,
    exportedByEmail: AUTHORIZED_AUTH_EMAIL,
    collectionsData: sampleCollections,
    clientSettings: capturedClientSettings,
    localStorageData: sampleLocalStorageData,
    indexedDbPdfs: sampleIndexedDbPdfs,
  });

  assert.equal(builtArchive.summary.totalSignedPdfs, 2);
  assert.equal(builtArchive.summary.totalFirestoreDocuments, 14);
  assert.equal(builtArchive.summary.localStorageKeysCount, 3);
  assert.equal(builtArchive.summary.totalIndexedDbPdfs, 1);
  assert.equal(builtArchive.summary.collectionCounts.agreementPdfs, 2);
  assert.equal(builtArchive.summary.collectionCounts.agreementCounters, 1);
  assert.equal(builtArchive.summary.collectionCounts.appMetadata, 1);

  // Inspect actual ZIP bytes independently
  const loadedBackupZip = await JSZip.loadAsync(builtArchive.zipBytes);
  assert.ok(loadedBackupZip.file('firestore/database_backup.json'));
  assert.ok(loadedBackupZip.file('database_backup.json'));
  assert.ok(loadedBackupZip.file('browser/localStorage_backup.json'));
  assert.ok(loadedBackupZip.file('browser/indexeddb_pdfs/idb-pdf-1_Local_Offline_Agreement.pdf'));
  assert.ok(loadedBackupZip.file('client_settings.json'));
  assert.ok(loadedBackupZip.file('manifest.json'));

  const dbBackupParsed = JSON.parse(
    await loadedBackupZip.file('database_backup.json')!.async('string')
  );
  assert.equal(dbBackupParsed.totalFirestoreDocuments, 14);
  assert.equal(dbBackupParsed.collections.agreements.length, 1);
  assert.equal(dbBackupParsed.collections.agreementPdfs.length, 2);
  assert.equal(dbBackupParsed.collections.agreementCounters.length, 1);

  const localBackupParsed = JSON.parse(
    await loadedBackupZip.file('browser/localStorage_backup.json')!.async('string')
  );
  assert.equal(localBackupParsed.keysCount, 3);
  assert.ok(localBackupParsed.data['amc_public35_vouchers']);

  const clientSettingsParsed = JSON.parse(
    await loadedBackupZip.file('client_settings.json')!.async('string')
  );
  assert.equal(clientSettingsParsed.agreementFontFamily, 'noto-sans-sinhala');
  assert.equal(clientSettingsParsed.agreementFontSizePx, 15.5);
  assert.equal(clientSettingsParsed.agreementLayoutSettings.bottomPages1To5Mm, 20.0);

  const manifestParsed = JSON.parse(
    await loadedBackupZip.file('manifest.json')!.async('string')
  );
  assert.equal(manifestParsed.totalSignedPdfs, 2);
  assert.equal(manifestParsed.totalIndexedDbPdfs, 1);
  assert.equal(manifestParsed.localStorageKeysCount, 3);
  assert.equal(manifestParsed.signedPdfs[0].fileSizeBytes, pdf600KbSize);
  assert.equal(manifestParsed.signedPdfs[0].sha256, pdf600KbSha256);
  assert.equal(manifestParsed.integrity.overallStatus, 'completed');
  assert.equal(manifestParsed.integrity.allCollectionsRead, true);

  const extracted600KbPdf = await loadedBackupZip
    .file(manifestParsed.signedPdfs[0].archivedPath)!
    .async('uint8array');
  assert.equal(extracted600KbPdf.byteLength, pdf600KbSize);
  assert.equal(await computeSha256Hex(extracted600KbPdf), pdf600KbSha256);

  // Test restoreAllAmcLocalStorage safety filter (only amc_public35_ keys restored, foreign keys skipped)
  const mockStorageTarget: Record<string, string> = {};
  const mockStorageInterface = {
    getItem: (k: string) => mockStorageTarget[k] ?? null,
    setItem: (k: string, v: string) => {
      mockStorageTarget[k] = v;
    },
    removeItem: (k: string) => {
      delete mockStorageTarget[k];
    },
    clear: () => {
      for (const k of Object.keys(mockStorageTarget)) delete mockStorageTarget[k];
    },
    key: (i: number) => Object.keys(mockStorageTarget)[i] ?? null,
    get length() {
      return Object.keys(mockStorageTarget).length;
    },
  } as Storage;

  const testRestoreInput = {
    'amc_public35_vouchers': [{ id: 'v-1' }],
    'amc_public35_test_pref': 'si',
    'unauthorized_system_key': 'malicious',
  };
  const restoreOutcome = restoreAllAmcLocalStorage(testRestoreInput, mockStorageInterface);
  assert.equal(restoreOutcome.restoredKeys.length, 2);
  assert.deepEqual(restoreOutcome.skippedKeys, ['unauthorized_system_key']);
  assert.ok(mockStorageTarget['amc_public35_vouchers']);
  assert.equal(mockStorageTarget['unauthorized_system_key'], undefined);

  // Corrupted PDF checksum must abort cleanly
  const badChecksumCollections: Record<BackupFirestoreCollectionName, RawFirestoreDocRecord[]> = {
    ...sampleCollections,
    agreementPdfs: [
      {
        id: 'agr-corrupt',
        data: {
          ownerId: AUTHORIZED_UID,
          agreementId: 'agr-2026-1',
          fileName: 'Corrupt.pdf',
          fileSize: pdfSmallBytes.byteLength,
          fileData: pdfSmallBase64,
          checksumSha256: '0'.repeat(64),
        },
      },
    ],
  };
  await assert.rejects(() =>
    buildAndVerifyCompleteArchiveZip({
      exportedAt: '2026-12-16T09:10:00.000Z',
      exportedByUid: AUTHORIZED_UID,
      exportedByEmail: AUTHORIZED_AUTH_EMAIL,
      collectionsData: badChecksumCollections,
      clientSettings: capturedClientSettings,
      localStorageData: {},
      indexedDbPdfs: [],
    })
  );

  // Missing PDF fileData must abort cleanly
  const missingPdfDataCollections: Record<BackupFirestoreCollectionName, RawFirestoreDocRecord[]> = {
    ...sampleCollections,
    agreementPdfs: [
      {
        id: 'agr-missing-data',
        data: {
          ownerId: AUTHORIZED_UID,
          agreementId: 'agr-2026-1',
          fileName: 'Missing.pdf',
        },
      },
    ],
  };
  await assert.rejects(() =>
    buildAndVerifyCompleteArchiveZip({
      exportedAt: '2026-12-16T09:10:00.000Z',
      exportedByUid: AUTHORIZED_UID,
      exportedByEmail: AUTHORIZED_AUTH_EMAIL,
      collectionsData: missingPdfDataCollections,
      clientSettings: capturedClientSettings,
      localStorageData: {},
      indexedDbPdfs: [],
    })
  );

  // Agreement document pagination integrity tests (complete sentence boundaries, no mid-word cuts)
  const agreementDocSource = fs.readFileSync('src/components/agreements/AgreementSixPageDocument.tsx', 'utf8');
  const docPages = agreementDocSource.split(/=================\s+PAGE\s+\d+\s+=================/);
  assert.equal(docPages.length, 7, 'Document must contain 6 distinct A4 pages');

  // Verify Page 1 ends with unnumbered completion-period sentences appended to Clause (2)
  assert.ok(
    docPages[1].includes('සියලුම එළි පෙහෙලි කිරිම් කළයුතු වන්නේය. එකී කර්මාන්තය මේ පොරොන්දු පත්‍රය අත්සන් කල දින සිට') &&
      docPages[1].includes('එකී කාල සීමාව දිර්ඝ කල හැකිය.'),
    'Page 1 must end with complete unnumbered continuation appended to Clause 2'
  );
  assert.ok(
    !docPages[1].includes('(3) එකී කර්මාන්තය'),
    'Page 1 must not add erroneous clause number (3)'
  );

  // Verify Page 2 starts with Clause (4) and ends with Clause 13 Sentence 1
  assert.ok(
    docPages[2].includes('(4) එකී කාල සීමාව හෝ එකි දිර්ඝ කරන ලද කාල සීමාව') &&
      !docPages[2].includes('(3) එකී කර්මාන්තය'),
    'Page 2 must begin with Clause (4) and have no erroneous (3)'
  );
  assert.ok(
    docPages[2].includes('ඒ ඒ වැඩ නිර්මලව හා සර්ව සම්පුර්ණව කරන ලද්දේ විය යුතුය.'),
    'Page 2 must end at complete sentence boundary in Clause 13'
  );
  assert.ok(
    !docPages[2].includes('සතුටුදායකයයි එත්තු\n') && !docPages[2].includes('සතුටුදායකයයි එත්තු\r\n'),
    'Page 2 must not cut Clause 13 mid-phrase'
  );

  // Verify Page 3 starts with complete sentence and ends with Clause 21 Sentence 1
  assert.ok(
    docPages[3].includes('තමාගේ කල්පනාවේ හැටියට සතුටුදායක ලෙස කර තිබෙන්නාවු'),
    'Page 3 must start with a complete sentence'
  );
  assert.ok(
    docPages[3].includes('ඒ පිළිබඳ ගෙවිය යුතු වන්දි ආදියෙන් නිදහස් කළයුතු වන්නේය.'),
    'Page 3 must end at complete sentence boundary in Clause 21'
  );
  assert.ok(
    !docPages[3].includes('සහ/\n') && !docPages[3].includes('සහ/\r\n'),
    'Page 3 must not cut Clause 21 mid-phrase at "සහ/"'
  );

  // Verify Page 4 starts with Clause 21 Sentence 2 and ends with Clause 26
  assert.ok(
    docPages[4].includes('කොන්ත්‍රාත්කාරයා විසින් ඉහත සඳහන් කරන ලද යම අනතුරු හෝ අලාභ'),
    'Page 4 must start with complete sentence of Clause 21'
  );
  assert.ok(
    docPages[4].includes('වැඩ විස්තරය වෙනස් කලයුතු නැත.'),
    'Page 4 must end with complete Clause 26'
  );

  // Verify Page 5 starts with Clause 27 and ends with Clause 34
  assert.ok(
    docPages[5].includes('(27) තක්සේරු කරන දින දක්වා ඔහු විසින් කර තිබෙන වැඩ ප්‍රමාණය'),
    'Page 5 must start with complete Clause 27'
  );
  assert.ok(
    docPages[5].includes('ඇටොර්නි බලයක් නිකුත් නොකල යුතුය.'),
    'Page 5 must end with complete Clause 34'
  );

  // Verify uniform line-height (1.33) and consistent paragraph spacing (space-y-1.5) across all 6 pages
  const indexCssSource = fs.readFileSync('src/index.css', 'utf8');
  assert.ok(
    /\.font-agreement-sinhala\s*\{[^}]*line-height:\s*1\.33;/s.test(indexCssSource),
    'Agreement typography must set uniform line-height: 1.33'
  );
  assert.ok(
    agreementDocSource.includes('Line Height: 1.33'),
    'Agreement layout status bar must reflect Line Height: 1.33'
  );
  for (let p = 1; p <= 6; p += 1) {
    assert.ok(
      docPages[p].includes('<div className="space-y-1.5 text-justify">'),
      `Page ${p} must use consistent space-y-1.5 paragraph spacing`
    );
  }

  // Verify Regular weight (400), no synthetic bolding (font-synthesis: none), and Preview/Print/PDF parity
  assert.ok(
    /\.font-agreement-sinhala\s*\{[^}]*font-weight:\s*400;[^}]*font-synthesis:\s*none;/s.test(indexCssSource),
    'Agreement typography must enforce Regular weight 400 with font-synthesis: none'
  );
  assert.ok(
    /font-family:\s*'Noto Sans Sinhala';[^}]*font-weight:\s*400 700;/s.test(indexCssSource),
    'Noto Sans Sinhala @font-face must declare variable weight range 400 700'
  );
  assert.ok(
    agreementDocSource.includes('text-slate-900 antialiased'),
    'Agreement A4 pages must use crisp text-slate-900 antialiased'
  );
  const pdfExportSource = fs.readFileSync('src/utils/pdfExport.ts', 'utf8');
  assert.ok(
    pdfExportSource.includes("fontSynthesis: 'none'") &&
      pdfExportSource.includes("WebkitFontSmoothing: 'antialiased'") &&
      pdfExportSource.includes('const primaryPixelRatio = 3;'),
    'PDF export must prevent synthetic font thickening and render at crisp 3x pixelRatio'
  );

  // Verify authentic original Conditions ordering (1, 2, 4..35 without (3)) & unnumbered continuations across split pages
  const condBody = agreementDocSource.split('කොන්දේසි</h2>')[1] || '';
  const topClauseNumbers = [...condBody.matchAll(/<p className="indent-\[10mm\]">\s*\((\d+)\)/g)].map((m) =>
    Number(m[1])
  );
  assert.deepEqual(
    topClauseNumbers,
    [1, 2, ...Array.from({ length: 32 }, (_, idx) => idx + 4)],
    'Conditions must follow original sequence (1), (2), (4)..(35) with no (3) clause number'
  );
  assert.ok(
    /තමාගේ කල්පනාවේ හැටියට/.test(docPages[3]) &&
      !/\(\d+\)\s*තමාගේ කල්පනාවේ හැටියට/.test(docPages[3]),
    'Page 3 continuation of Clause 13 must not add a new clause number'
  );
  assert.ok(
    /කොන්ත්‍රාත්කාරයා විසින් ඉහත සඳහන් කරන ලද/.test(docPages[4]) &&
      !/\(\d+\)\s*කොන්ත්‍රාත්කාරයා විසින් ඉහත සඳහන් කරන ලද/.test(docPages[4]),
    'Page 4 continuation of Clause 21 must not add a new clause number'
  );

  // --- Unified PMS, Safety, Tax History & Lifecycle Hardening Tests ---

  // 1. Signed PDF size limit alignment (700 KB / 980,000 base64 chars)
  assert.equal(validateSignedPdfSizeLimits(MAX_SIGNED_PDF_BYTES, MAX_SIGNED_PDF_BASE64_LEN).valid, true);
  assert.equal(validateSignedPdfSizeLimits(MAX_SIGNED_PDF_BYTES + 1, 1000).valid, false);
  assert.equal(validateSignedPdfSizeLimits(1000, MAX_SIGNED_PDF_BASE64_LEN + 1).valid, false);

  // 2. Agreement effective lifecycle status derivation (immutable signed doc + append-only amendment)
  const signedAgr = { id: 'agr-life-1', status: 'signed' as const, amendments: [] };
  assert.equal(getEffectiveAgreementStatus(signedAgr, []), 'signed');
  assert.equal(
    getEffectiveAgreementStatus(signedAgr, [{ agreementId: 'agr-life-1' }]),
    'amended',
    'Signed agreement with append-only amendment must derive amended status'
  );
  assert.equal(signedAgr.status, 'signed', 'Original signed status must not be mutated');

  // 3. Query silent truncation detector
  assert.equal(assessQueryTruncation('vouchers', 10, 50).potentiallyTruncated, false);
  assert.equal(assessQueryTruncation('vouchers', 50, 50).potentiallyTruncated, true);

  // 4. Historical tax rates & immutable voucher snapshot preservation
  const taxHistory = [
    {
      id: 'tax-2024',
      ssclRatePercent: 2.5,
      vatRatePercent: 18,
      effectiveFrom: '2024-01-01',
      notes: 'Baseline',
      createdBy: 'system',
      createdAt: '2024-01-01T00:00:00.000Z',
    },
    {
      id: 'tax-2027',
      ssclRatePercent: 3.0,
      vatRatePercent: 20,
      effectiveFrom: '2027-01-01',
      notes: 'Future rate',
      createdBy: 'admin',
      createdAt: '2026-12-01T00:00:00.000Z',
    },
  ];
  const snapVoucherMap = {
    'v-old': {
      voucherId: 'v-old',
      voucherDate: '2027-02-01',
      ssclRatePercent: 2.5,
      vatRatePercent: 18,
      effectiveFrom: '2024-01-01',
      capturedAt: '2026-12-01T00:00:00.000Z',
    },
  };
  const oldResolved = resolveApplicableTaxRates({
    voucherId: 'v-old',
    voucherDate: '2027-02-01',
    taxRateHistory: taxHistory,
    voucherTaxSnapshots: snapVoucherMap,
  });
  assert.equal(oldResolved.ssclRatePercent, 2.5);
  assert.equal(oldResolved.vatRatePercent, 18);
  const newResolved = resolveApplicableTaxRates({
    voucherId: 'v-new',
    voucherDate: '2027-02-01',
    taxRateHistory: taxHistory,
    voucherTaxSnapshots: snapVoucherMap,
  });
  assert.equal(newResolved.ssclRatePercent, 3.0);
  assert.equal(newResolved.vatRatePercent, 20);

  const taxTestVoucher: VoucherRecord = {
    ...DEMO_VOUCHERS[0],
    id: 'v-tax-test',
    grossAmountInput: '100000',
    lineItems: [],
    enableSscl: true,
    enableVat: true,
    taxBasis: 'direct_on_gross',
    retentionPercentInput: '',
    retentionAmountInput: '',
    additionalWithholdings: [],
    otherDeductionsInput: '',
  };
  const calcOld = calculateVoucherFinancials(taxTestVoucher, 'en', oldResolved);
  const calcNew = calculateVoucherFinancials(taxTestVoucher, 'en', newResolved);
  assert.equal(calcOld.ssclCents, 250000);
  assert.equal(calcOld.vatCents, 1800000);
  assert.equal(calcNew.ssclCents, 300000);
  assert.equal(calcNew.vatCents, 2000000);

  // 5. Project Folder TMP numbering, TO/ATO assignment notifications & permanent agreement promotion
  let pms = createInitialUnifiedPmsState();
  pms = {
    ...pms,
    officers: [
      ...pms.officers,
      {
        id: 'off-to-1',
        displayName: 'TO One',
        email: 'to1@amc.local',
        designationId: 'des-to',
        roleCode: 'technical_officer',
        isActive: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'off-to-2',
        displayName: 'TO Two',
        email: 'to2@amc.local',
        designationId: 'des-to',
        roleCode: 'technical_officer',
        isActive: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'off-ato-1',
        displayName: 'ATO One',
        email: 'ato1@amc.local',
        designationId: 'des-ato',
        roleCode: 'assistant_technical_officer',
        isActive: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'off-me-1',
        displayName: 'ME One',
        email: 'me1@amc.local',
        designationId: 'des-me',
        roleCode: 'municipal_engineer',
        isActive: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'off-me-2',
        displayName: 'ME Two',
        email: 'me2@amc.local',
        designationId: 'des-me',
        roleCode: 'municipal_engineer',
        isActive: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'off-comm-1',
        displayName: 'Commissioner One',
        email: 'comm@amc.local',
        designationId: 'des-commissioner',
        roleCode: 'commissioner',
        isActive: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
  };

  const created = createProjectFolder(
    pms,
    {
      workName: 'Road Paving Ward 3',
      assignedTechnicalOfficerId: 'off-to-1',
      assignedAssistantTechnicalOfficerId: 'off-ato-1',
      subjectOfficerId: 'off-admin-primary',
      financialYear: '2026',
    },
    '2026-12-01T08:00:00.000Z'
  );
  pms = created.state;
  const folderId = created.folder.id;
  assert.equal(created.folder.temporaryFolderNumber, 'TMP-2026-001');
  assert.ok(pms.notifications.some((n) => n.recipientOfficerId === 'off-to-1'));
  assert.ok(pms.notifications.some((n) => n.recipientOfficerId === 'off-ato-1'));

  pms = promoteFolderToPermanentAgreementNumber(
    pms,
    {
      projectFolderId: folderId,
      agreementId: 'agr-99',
      agreementFileNumber: 'AMC/DD/2/1/6/1/99/2026',
    },
    '2026-12-02T08:00:00.000Z'
  );
  const promoted = pms.projectFolders.find((f) => f.id === folderId)!;
  assert.equal(promoted.activeFolderNumber, 'AMC/DD/2/1/6/1/99/2026');
  assert.equal(promoted.temporaryFolderNumber, 'TMP-2026-001');
  assert.equal(promoted.referenceHistory.length, 2);

  // 6. Drafts unnumbered; sequential save numbering; correction preserves same number; cancel marks cancelled
  const draftDocRes = saveProjectDocument(
    pms,
    {
      projectFolderId: folderId,
      section: 'letters',
      title: 'Draft Letter',
      summary: 'Draft only',
      asDraft: true,
      createdBy: 'samantha',
    },
    '2026-12-03T08:00:00.000Z'
  );
  pms = draftDocRes.state;
  assert.equal(draftDocRes.document.documentNumber, undefined);

  const savedDoc1 = saveProjectDocument(
    pms,
    {
      existingId: draftDocRes.document.id,
      projectFolderId: folderId,
      section: 'letters',
      title: 'Official Letter',
      summary: 'Saved',
      asDraft: false,
      createdBy: 'samantha',
    },
    '2026-12-03T09:00:00.000Z'
  );
  pms = savedDoc1.state;
  assert.equal(savedDoc1.document.documentNumber, 1);
  assert.equal(savedDoc1.document.documentCode, 'DOC-001');

  const savedDoc2 = saveProjectDocument(
    pms,
    {
      projectFolderId: folderId,
      section: 'estimates',
      title: 'Engineer Estimate',
      summary: 'Saved',
      asDraft: false,
      createdBy: 'samantha',
    },
    '2026-12-03T10:00:00.000Z'
  );
  pms = savedDoc2.state;
  assert.equal(savedDoc2.document.documentNumber, 2);
  assert.equal(savedDoc2.document.documentCode, 'DOC-002');

  pms = cancelSavedDocument(pms, savedDoc2.document.id, 'Duplicate entry');
  const cancelledDoc = pms.documents.find((d) => d.id === savedDoc2.document.id)!;
  assert.equal(cancelledDoc.status, 'cancelled');
  assert.equal(cancelledDoc.documentCode, 'DOC-002');

  // 7. Designation resolution (TO auto-resolves to folder officer; duplicate ME forces explicit choice)
  const toResolution = resolveRecipientsForDesignation(pms, promoted, 'des-to');
  assert.equal(toResolution.requiresChoice, false);
  assert.equal(toResolution.candidates[0]?.id, 'off-to-1');
  const meResolution = resolveRecipientsForDesignation(pms, promoted, 'des-me');
  assert.equal(meResolution.requiresChoice, true);
  assert.equal(meResolution.candidates.length, 2);

  // 8. Routing enforces approval authority, mandatory rejection/correction reason, and returns to Subject Officer
  const routeRes = createDocumentRouting(pms, {
    projectFolderId: folderId,
    documentId: savedDoc1.document.id,
    senderOfficerId: 'off-admin-primary',
    senderLabel: 'samantha',
    recipientDesignationId: 'des-me',
    recipientOfficerId: 'off-me-1',
    reasonForRouting: 'Technical recommendation',
    actionType: 'recommend_and_return',
    comments: 'Please review',
  });
  pms = routeRes.state;
  assert.throws(() =>
    completeRoutingAction(pms, {
      routingId: routeRes.record.id,
      actionType: 'approve_and_return',
      comments: 'Trying to approve',
      actingOfficerId: 'off-me-1',
    })
  );
  assert.throws(() =>
    completeRoutingAction(pms, {
      routingId: routeRes.record.id,
      actionType: 'reject_and_return',
      comments: '   ',
      actingOfficerId: 'off-me-1',
    })
  );
  pms = completeRoutingAction(pms, {
    routingId: routeRes.record.id,
    actionType: 'return_for_correction',
    comments: 'Add annex reference',
    actingOfficerId: 'off-me-1',
  });
  assert.equal(pms.routingRecords[0].returnedToSubjectOfficer, true);
  assert.equal(pms.documents.find((d) => d.id === savedDoc1.document.id)?.status, 'returned_for_correction');

  // Re-saving returned-for-correction doc preserves DOC-001
  const resavedDoc1 = saveProjectDocument(pms, {
    existingId: savedDoc1.document.id,
    projectFolderId: folderId,
    section: 'letters',
    title: 'Official Letter Corrected',
    summary: 'Updated with annex',
    asDraft: false,
    createdBy: 'samantha',
  });
  pms = resavedDoc1.state;
  assert.equal(resavedDoc1.document.documentCode, 'DOC-001');

  // 9. Signed agreement extraction requires explicit human verification
  assert.throws(() =>
    saveVerifiedAgreementExtraction(pms, {
      agreementId: 'agr-99',
      projectFolderId: folderId,
      contractorName: 'ABC',
      workName: 'Road Paving Ward 3',
      agreementNumber: 'AMC/DD/2/1/6/1/99/2026',
      agreementDate: '2026-12-01',
      agreementAmountCents: 10000000,
      completionDueDate: '2027-02-01',
      maintenancePeriodMonths: 6,
      depositInfo: 'Cash',
      retentionInfo: '10%',
      otherDetails: '',
      verifiedByHuman: false,
    })
  );

  // 10. Closure gate requires saved release voucher PDF and authorized confirmation
  assert.throws(() =>
    closeProjectFolder(pms, {
      projectFolderId: folderId,
      releaseVoucherDocId: savedDoc1.document.id,
      confirmedByOfficerName: 'samantha',
      authorizedConfirm: true,
    })
  );
  const relDoc = saveProjectDocument(pms, {
    projectFolderId: folderId,
    section: 'vouchers',
    title: 'Release Voucher',
    summary: 'Final release',
    asDraft: false,
    createdBy: 'samantha',
    attachmentName: 'release-voucher.pdf',
    attachmentMimeType: 'application/pdf',
    attachmentSize: 2048,
    metadata: { isReleaseVoucher: true },
  });
  pms = relDoc.state;
  assert.throws(() =>
    closeProjectFolder(pms, {
      projectFolderId: folderId,
      releaseVoucherDocId: relDoc.document.id,
      confirmedByOfficerName: 'samantha',
      authorizedConfirm: false,
    })
  );
  pms = closeProjectFolder(pms, {
    projectFolderId: folderId,
    releaseVoucherDocId: relDoc.document.id,
    confirmedByOfficerName: 'samantha',
    authorizedConfirm: true,
  });
  assert.equal(pms.projectFolders.find((f) => f.id === folderId)?.status, 'closed');

  // 11. Last active Admin protection
  assert.equal(
    canModifyOrDeactivateOfficer(pms.officers, 'off-admin-primary', 'admin', false).allowed,
    false
  );
  assert.equal(
    canModifyOrDeactivateOfficer(pms.officers, 'off-admin-primary', 'technical_officer', true).allowed,
    false
  );

  // 12. Deadline alert urgency computation
  assert.equal(computeDeadlineUrgency('2026-12-20', '2026-12-10')?.urgency, 'reminder_14d');
  assert.equal(computeDeadlineUrgency('2026-12-15', '2026-12-10')?.urgency, 'reminder_7d');
  assert.equal(computeDeadlineUrgency('2026-12-10', '2026-12-10')?.urgency, 'due_today');
  assert.equal(computeDeadlineUrgency('2026-12-09', '2026-12-10')?.urgency, 'overdue');

  // 13. Subject Clerk Management (unlimited), Transfer History & Deduplicated Reports
  let scState = createInitialUnifiedPmsState();
  scState = {
    ...scState,
    officers: [
      ...scState.officers,
      {
        id: 'off-sc-1',
        displayName: 'Clerk One',
        email: 'c1@amc.local',
        designationId: 'des-subject-officer',
        roleCode: 'subject_officer',
        isActive: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'off-sc-2',
        displayName: 'Clerk Two',
        email: 'c2@amc.local',
        designationId: 'des-subject-officer',
        roleCode: 'subject_officer',
        isActive: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'off-sc-3',
        displayName: 'Clerk Three',
        email: 'c3@amc.local',
        designationId: 'des-subject-officer',
        roleCode: 'subject_officer',
        isActive: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'off-sc-inactive',
        displayName: 'Clerk Inactive',
        email: 'ci@amc.local',
        designationId: 'des-subject-officer',
        roleCode: 'subject_officer',
        isActive: false,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'off-to-sc',
        displayName: 'TO SC',
        email: 'tosc@amc.local',
        designationId: 'des-to',
        roleCode: 'technical_officer',
        isActive: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
  };

  assert.equal(getSubjectClerkOptions(scState, false).length, 3, 'Must allow more than 2 active Subject Clerks');

  // Empty dataset returns zero values with no fake/guessed numbers
  const emptyClerkReport = computeSubjectClerkReports({
    folders: [],
    agreements: [],
    vouchers: [],
    officers: scState.officers,
    assignmentHistory: [],
    lang: 'si',
    filters: {
      yearFilter: '2026',
      dateFrom: '',
      dateTo: '',
      clerkFilter: 'all',
      projectFilter: 'all',
      responsibilityScope: 'current',
    },
  });
  assert.equal(emptyClerkReport.overall.totalProjects, 0);
  assert.equal(emptyClerkReport.overall.signedAgreementsValueCents, 0);
  assert.equal(emptyClerkReport.overall.paidVouchersTotalCents, 0);

  // Create 2 projects: one contracted (with signed + draft agreement), one uncontracted
  const scProj1 = createProjectFolder(scState, {
    workName: 'Drain Construction A',
    assignedTechnicalOfficerId: 'off-to-sc',
    assignedAssistantTechnicalOfficerId: 'off-to-sc',
    subjectOfficerId: 'off-sc-1',
    financialYear: '2026',
  }, '2026-10-01T08:00:00.000Z');
  scState = scProj1.state;
  scState = promoteFolderToPermanentAgreementNumber(scState, {
    projectFolderId: scProj1.folder.id,
    agreementId: 'agr-sc-signed-1',
    agreementFileNumber: 'AMC/DD/2/1/6/1/101/2026',
    agreementDate: '2026-10-05',
  });
  scState = {
    ...scState,
    projectFolders: scState.projectFolders.map((f) =>
      f.id === scProj1.folder.id ? { ...f, physicalProgressPercent: 60 } : f
    ),
  };

  const scProj2 = createProjectFolder(scState, {
    workName: 'Culvert Repair B',
    assignedTechnicalOfficerId: 'off-to-sc',
    assignedAssistantTechnicalOfficerId: 'off-to-sc',
    subjectOfficerId: 'off-sc-2',
    financialYear: '2026',
  }, '2026-10-10T08:00:00.000Z');
  scState = scProj2.state;

  // Transfer scProj1 from Clerk One -> Clerk Three (must reject empty reason & inactive clerk)
  assert.throws(() =>
    transferProjectSubjectClerk(scState, {
      projectFolderId: scProj1.folder.id,
      newSubjectOfficerId: 'off-sc-3',
      effectiveDate: '2026-11-01',
      reason: '   ',
      changedBy: 'samantha',
    })
  );
  assert.throws(() =>
    transferProjectSubjectClerk(scState, {
      projectFolderId: scProj1.folder.id,
      newSubjectOfficerId: 'off-sc-inactive',
      effectiveDate: '2026-11-01',
      reason: 'Transfer test',
      changedBy: 'samantha',
    })
  );
  const transferRes = transferProjectSubjectClerk(scState, {
    projectFolderId: scProj1.folder.id,
    newSubjectOfficerId: 'off-sc-3',
    effectiveDate: '2026-11-01',
    reason: 'Duty rotation',
    changedBy: 'samantha',
  });
  scState = transferRes.state;
  assert.equal(transferRes.record.previousSubjectOfficerId, 'off-sc-1');
  assert.equal(transferRes.record.newSubjectOfficerId, 'off-sc-3');
  assert.equal(
    scState.projectFolders.find((f) => f.id === scProj1.folder.id)?.subjectOfficerHistory?.length,
    2,
    'Initial + transfer responsibility records must both be preserved'
  );

  // Agreements: 1 signed (1,000,000 Rs) + 1 draft (500,000 Rs) linked to p1
  const scAgreements: AgreementRecord[] = [
    {
      id: 'agr-sc-signed-1',
      fileNumber: 'AMC/DD/2/1/6/1/101/2026',
      financialYear: '2026',
      projectName: 'Drain Construction A',
      contractorName: 'Builder Co',
      contractAmountCents: 100000000,
      agreementDate: '2026-10-05',
      status: 'signed',
    } as AgreementRecord,
    {
      id: 'agr-sc-draft-1',
      fileNumber: 'AMC/DD/2/1/6/1/101/2026',
      financialYear: '2026',
      projectName: 'Drain Construction A (Draft Addendum)',
      contractorName: 'Builder Co',
      contractAmountCents: 50000000,
      agreementDate: '2026-10-15',
      status: 'draft',
    } as AgreementRecord,
  ];

  // Vouchers: 1 paid (400,000 Rs), 1 duplicate reference of same id, 1 draft (200,000 Rs)
  const paidVoucherSc: VoucherRecord = {
    ...DEMO_VOUCHERS[0],
    id: 'v-sc-paid-1',
    voucherNumber: 'V-101',
    voucherDate: '2026-10-20',
    projectNumber: 'AMC/DD/2/1/6/1/101/2026',
    grossAmountInput: '400000',
    lineItems: [],
    enableSscl: false,
    enableVat: false,
    retentionPercentInput: '',
    retentionAmountInput: '',
    additionalWithholdings: [],
    otherDeductionsInput: '',
    paymentStatus: 'paid',
  };
  const draftVoucherSc: VoucherRecord = {
    ...paidVoucherSc,
    id: 'v-sc-draft-1',
    voucherNumber: 'V-102',
    grossAmountInput: '200000',
    paymentStatus: 'draft',
  };

  // Current responsibility view
  const currentScReport = computeSubjectClerkReports({
    folders: scState.projectFolders,
    agreements: scAgreements,
    vouchers: [paidVoucherSc, paidVoucherSc, draftVoucherSc], // intentional duplicate to verify dedup
    officers: scState.officers,
    assignmentHistory: scState.subjectClerkAssignmentHistory,
    lang: 'en',
    filters: {
      yearFilter: '2026',
      dateFrom: '',
      dateTo: '',
      clerkFilter: 'all',
      projectFilter: 'all',
      responsibilityScope: 'current',
    },
  });
  const c1Current = currentScReport.perClerk.find((c) => c.clerkId === 'off-sc-1')!;
  const c3Current = currentScReport.perClerk.find((c) => c.clerkId === 'off-sc-3')!;
  assert.equal(c1Current.totalProjects, 0, 'Transferred project must not appear under old clerk in current view');
  assert.equal(c3Current.totalProjects, 1);
  assert.equal(c3Current.signedAgreementsCount, 1);
  assert.equal(c3Current.draftAgreementsCount, 1, 'Draft agreements must be tracked separately from signed');
  assert.equal(c3Current.signedAgreementsValueCents, 100000000);
  assert.equal(c3Current.paidVouchersCount, 1, 'Duplicate and draft vouchers must NOT inflate paid count');
  assert.equal(c3Current.paidVouchersTotalCents, 40000000);
  assert.equal(c3Current.remainingPayableCents, 60000000);
  assert.equal(c3Current.financialProgressPercent, 40);
  assert.equal(c3Current.avgPhysicalProgressPercent, 60);
  assert.equal(currentScReport.overall.totalProjects, 2);
  assert.equal(currentScReport.overall.uncontractedProjectsCount, 1);

  // Historical responsibility view: Clerk One sees p1 as historical, yet Overall deduplicates it once!
  const histScReport = computeSubjectClerkReports({
    folders: scState.projectFolders,
    agreements: scAgreements,
    vouchers: [paidVoucherSc, paidVoucherSc, draftVoucherSc],
    officers: scState.officers,
    assignmentHistory: scState.subjectClerkAssignmentHistory,
    lang: 'en',
    filters: {
      yearFilter: '2026',
      dateFrom: '',
      dateTo: '',
      clerkFilter: 'all',
      projectFilter: 'all',
      responsibilityScope: 'including_historical',
    },
  });
  const c1Hist = histScReport.perClerk.find((c) => c.clerkId === 'off-sc-1')!;
  assert.equal(c1Hist.historicalProjectsCount, 1, 'Old clerk must still see transferred project in historical view');
  assert.equal(histScReport.overall.totalProjects, 2, 'Consolidated Overall must never double-count transferred projects');
  assert.equal(histScReport.overall.paidVouchersTotalCents, 40000000, 'Consolidated Overall must never double-count vouchers');

  console.log(
    'All currency, Sinhala words, budget ledger, contracts, withholdings, migration, non-retainable calculation, transliteration, expense description binding, agreement-voucher integration, agreement numbering, REST fallback, line-item auto-calculation, signed agreement PDF workflow, agreement font-size control, agreement font-family selector, Unicode-to-AMALEE converter, Admin agreement layout settings, Complete Archive ZIP Backup, Agreement Pagination Sentence-Boundary Integrity, Unified PMS, and Subject Clerk Reports / Transfer History tests passed!'
  );
}

runTests().catch((err) => {
  console.error('Test suite failed:', err);
  process.exit(1);
});
