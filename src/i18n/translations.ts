import { ContractorCategory, Language } from '../types/voucher';

export interface TranslationStrings {
  appName: string;
  councilFull: string;
  formShort: string;
  navDashboard: string;
  navProjects: string;
  navRegistry: string;
  navEditor: string;
  navPreview: string;
  navBudget: string;
  navAgreements: string;
  navWeekly: string;
  navReports: string;
  navAdmin: string;
  navConfig: string;
  newVoucher: string;
  languageSi: string;
  languageEn: string;

  // Registry
  registryTitle: string;
  registrySubtitle: string;
  searchPlaceholder: string;
  filterAllCategories: string;
  dateFrom: string;
  dateTo: string;
  clearFilters: string;
  demoBannerTitle: string;
  demoBannerDesc: string;
  restoreDemoData: string;
  clearDemoData: string;
  emptyRegistryTitle: string;
  emptyRegistryDesc: string;
  createFirstVoucher: string;
  colVoucherNo: string;
  colDate: string;
  colProject: string;
  colContractor: string;
  colCategory: string;
  colGross: string;
  colNetPayable: string;
  colActions: string;
  demoLabel: string;
  actionEdit: string;
  actionPreview: string;
  actionDuplicate: string;
  actionDelete: string;
  confirmDeletePrompt: string;
  confirmDeleteBtn: string;
  cancelBtn: string;

  // Categories
  categories: Record<ContractorCategory, string>;

  // Editor
  editorNewTitle: string;
  editorEditTitle: string;
  saveVoucher: string;
  saveAndPreview: string;
  savedToast: string;
  validationAlertTitle: string;

  sectionVoucherDetails: string;
  voucherNumber: string;
  voucherDate: string;
  chequeNumber: string;
  chequeDate: string;
  projectNumber: string;
  projectName: string;
  voteHead: string;
  objectCode: string;
  department: string;
  station: string;

  sectionContractorDetails: string;
  contractorCategory: string;
  contractorName: string;
  contractorAddress: string;
  contractorRegOrNic: string;
  contractorVatReg: string;

  sectionParticulars: string;
  paymentParticulars: string;
  paymentParticularsHint: string;
  lineItemsOptional: string;
  addLineItem: string;
  lineItemDateRef: string;
  lineItemDesc: string;
  lineItemAmount: string;
  sumLineItemsBtn: string;
  lineItemsHelperNote: string;
  addNormalLineItem: string;
  addNonRetainableLineItem: string;
  itemRetentionTypeLabel: string;
  itemTypeNormal: string;
  itemTypeNonRetainable: string;
  nonRetainableBadge: string;
  retentionEligibleBadge: string;
  summaryRetentionEligible: string;
  summaryNonRetainable: string;
  retentionCalculationBasisNotice: string;
  itemRetentionApplyLabel: string;
  itemTaxApplyLabel: string;
  itemTaxExemptTag: string;
  lineItemsTotalLabel: string;
  grossAutoCalculatedHint: string;
  taxableAmountLabel: string;
  taxExemptAmountLabel: string;
  mainParticularsAmountLabel: string;

  sectionFinancials: string;
  grossAmountLkr: string;
  taxBasisLabel: string;
  taxBasisDirect: string;
  taxBasisCascading: string;
  enableSscl: string;
  enableVat: string;
  ssclBasisNote: string;
  vatBasisNoteDirect: string;
  vatBasisNoteCascading: string;
  retentionPercentLabel: string;
  retentionPercentHint: string;
  retentionManualLabel: string;
  retentionManualHint: string;
  retentionAutoHint: string;
  otherDeductionsLabel: string;
  otherDeductionsDescLabel: string;
  sinhalaTypingToggleTitle: string;
  sinhalaTypingOn: string;
  sinhalaTypingOff: string;
  sinhalaTypingHint: string;

  sectionReverseDetails: string;
  warrantRefLabel: string;
  reverseNotesLabel: string;
  payeeReceiptNameLabel: string;
  stampDutyNoteLabel: string;

  // Live Summary Panel
  summaryTitle: string;
  summaryGross: string;
  summarySscl: string;
  summaryVat: string;
  summaryTotalAmount: string;
  summaryRetention: string;
  summaryOtherDeductions: string;
  summaryNetPayable: string;
  summarySinhalaWords: string;
  summaryEnglishWords: string;
  disabledLabel: string;

  // Preview & Print
  previewTitle: string;
  viewBothSides: string;
  viewFrontOnly: string;
  viewReverseOnly: string;
  printA4Btn: string;
  exportPdfBtn: string;
  exportingPdf: string;
  frontSideLabel: string;
  reverseSideLabel: string;
  backToEditor: string;
  previewVerifyNotice: string;
  downloadOfficialPdf: string;
  taxDisplayModeLabel: string;
  taxDisplayPerItem: string;
  taxDisplaySummaryTotal: string;
  ssclSummaryTotalLabel: string;
  vatSummaryTotalLabel: string;

  // Layout Config
  configTitle: string;
  configSubtitle: string;
  saveConfigBtn: string;
  resetConfigBtn: string;
  configSavedToast: string;
  configHeaderSection: string;
  configPrintStyleSection: string;
  configFrontSection: string;
  configReverseSection: string;
  formCodeSiLabel: string;
  formCodeEnLabel: string;
  councilNameSiLabel: string;
  councilNameEnLabel: string;
  departmentSiLabel: string;
  departmentEnLabel: string;
  printLangLabel: string;
  printLangSi: string;
  printLangEn: string;
  printLangBilingual: string;
  printFontLabel: string;
  printFontSerif: string;
  printFontSans: string;
  showBordersLabel: string;
  marginsLabel: string;
  frontHeadingSiLabel: string;
  frontHeadingEnLabel: string;
  frontCertSiLabel: string;
  frontCertEnLabel: string;
  reverseHeadingSiLabel: string;
  reverseHeadingEnLabel: string;
  reverseCertSiLabel: string;
  reverseCertEnLabel: string;
  signatureBlocksLabel: string;
  reverseSectionsToggleLabel: string;
  toggleFrrNotice: string;
  togglePayeeReceipt: string;
  toggleTaxSchedule: string;
  toggleVoteSummary: string;

  // Budget & Expenditure Head Management
  tabHeads: string;
  tabAllocations: string;
  tabContracts: string;
  tabTransfers: string;
  tabSummary: string;

  headsSectionTitle: string;
  headsSectionSubtitle: string;
  addHeadTitle: string;
  editHeadTitle: string;
  headCodeLabel: string;
  headNameLabel: string;
  parentHeadLabel: string;
  noParentHead: string;
  headNotesLabel: string;
  saveHeadBtn: string;
  cancelEditBtn: string;
  headSearchPlaceholder: string;
  showInactiveHeads: string;
  activeStatusLabel: string;
  inactiveStatusLabel: string;
  deactivateHeadBtn: string;
  reactivateHeadBtn: string;
  emptyHeadsTitle: string;
  emptyHeadsDesc: string;
  subHeadLabel: string;
  duplicateCodeError: string;
  circularParentError: string;
  headSavedToast: string;

  allocationsSectionTitle: string;
  allocationsSectionSubtitle: string;
  financialYearLabel: string;
  selectHeadLabel: string;
  selectHeadPlaceholder: string;
  initialAllocationLabel: string;
  saveInitialAllocBtn: string;
  allocationSavedToast: string;
  additionalFundsTitle: string;
  additionalAmountLabel: string;
  additionalDateLabel: string;
  additionalDescLabel: string;
  addAdditionalFundsBtn: string;
  additionalFundsToast: string;
  totalAvailableLabel: string;
  currentBalanceLabel: string;
  negativeBalanceTag: string;
  insufficientBalanceWarning: string;

  transfersSectionTitle: string;
  transfersSectionSubtitle: string;
  fromHeadLabel: string;
  toHeadLabel: string;
  transferAmountLabel: string;
  transferDateLabel: string;
  transferDescLabel: string;
  saveTransferBtn: string;
  transferSavedToast: string;
  sameHeadTransferError: string;
  transferInsufficientNotice: string;
  transferHistoryTitle: string;
  noTransfersText: string;

  summarySectionTitle: string;
  summarySectionSubtitle: string;
  printBudgetReportBtn: string;
  printTxReportBtn: string;
  printContractsReportBtn: string;
  colHeadCode: string;
  colHeadName: string;
  colInitialAlloc: string;
  colAdditionalFunds: string;
  colTransferIn: string;
  colTransferOut: string;
  colTotalAvailable: string;
  colPaidExpenditure: string;
  colRemainingBalance: string;
  colTotalContracted: string;
  colUnpaidCommitted: string;
  colFreeAvailable: string;
  totalsRowLabel: string;
  txHistoryTitle: string;
  txFilterAllTypes: string;
  txTypeInitial: string;
  txTypeAdditional: string;
  txTypeTransferIn: string;
  txTypeTransferOut: string;
  txTypeVoucherPay: string;
  txTypeVoucherRev: string;
  noTransactionsText: string;
  showAllHeadsLabel: string;

  // Contracted Projects & Committed Budget
  contractsSectionTitle: string;
  contractsSectionSubtitle: string;
  registerContractTitle: string;
  editContractTitle: string;
  contractProjectNumberLabel: string;
  contractProjectNameLabel: string;
  contractContractorLabel: string;
  contractAmountLabel: string;
  contractDateLabel: string;
  contractStatusLabel: string;
  contractStatusActive: string;
  contractStatusCompleted: string;
  contractStatusCancelled: string;
  contractDescLabel: string;
  adjustmentDateLabel: string;
  adjustmentReasonLabel: string;
  saveContractBtn: string;
  cancelContractBtn: string;
  contractSavedToast: string;
  contractCancelledToast: string;
  contractCancelPrompt: string;
  confirmCancelContractBtn: string;
  emptyContractsText: string;
  contractPaidCol: string;
  contractUnpaidCol: string;
  freeAvailableLabel: string;
  contractedPaidLabel: string;
  unpaidCommitmentsLabel: string;
  negativeFreeBalanceWarning: string;
  contractHistoryTitle: string;
  noContractHistoryText: string;
  contractActionRegistered: string;
  contractActionIncreased: string;
  contractActionDecreased: string;
  contractActionCancelled: string;
  contractActionReactivated: string;
  contractActionUpdated: string;
  projectContractsReportTitle: string;

  // Voucher-Budget Integration & Additional Withholdings
  linkedExpHeadLabel: string;
  noExpHeadSelected: string;
  linkedContractLabel: string;
  noContractLinked: string;
  contractRemainingAfterPayLabel: string;
  financialYearVoucherLabel: string;
  paymentStatusLabel: string;
  statusDraft: string;
  statusPaid: string;
  statusCancelled: string;
  draftNoDeductionHint: string;
  paidDeductionHint: string;
  cancelledRestoredHint: string;
  voucherBudgetImpactTitle: string;
  voucherAmountToDeductLabel: string;
  projectedBalanceLabel: string;
  insufficientVoucherProceedNote: string;
  saveAndMarkPaidBtn: string;
  cancelReversePaymentBtn: string;
  filterAllStatuses: string;

  additionalWithholdingsTitle: string;
  additionalWithholdingsHint: string;
  addWithholdingBtn: string;
  withholdingReasonLabel: string;
  withholdingReasonPlaceholder: string;
  withholdingMethodLabel: string;
  methodPercentage: string;
  methodFixed: string;
  withholdingValueLabel: string;
  withholdingCalculatedLabel: string;
  paymentDistributionBalanceWarning: string;

  // Authentication & Cloud Backup Migration
  authTitle: string;
  authSubtitle: string;
  authUsernameLabel: string;
  authUsernamePlaceholder: string;
  authPasswordLabel: string;
  authPasswordPlaceholder: string;
  authSignInBtn: string;
  authSigningIn: string;
  authSignOutBtn: string;
  authSignedInAs: string;
  authErrorInvalidUsername: string;
  authErrorEmptyPassword: string;
  authErrorInvalidCredentials: string;
  authErrorUnauthorizedUid: string;
  authErrorGeneric: string;
  authPendingUidTitle: string;
  authPendingUidDesc: string;
  authYourUidLabel: string;
  authCopyUidBtn: string;
  authUidCopied: string;

  migrationPanelTitle: string;
  migrationPanelSubtitle: string;
  migrationLocalBackupNotice: string;
  migrationCatVouchers: string;
  migrationCatLayout: string;
  migrationCatHeads: string;
  migrationCatAllocations: string;
  migrationCatTransactions: string;
  migrationCatContracts: string;
  migrationCatContractHistory: string;
  migrationBeforeCountCol: string;
  migrationAfterCountCol: string;
  migrationMissingCol: string;
  migrationIntegrityCol: string;
  migrationDownloadBackupBtn: string;
  migrationBackupDownloadedTag: string;
  migrationStartBtn: string;
  migrationResumeBtn: string;
  migrationVerifyBtn: string;
  migrationInProgressText: string;
  migrationBatchProgressLabel: string;
  migrationVerifySuccessBanner: string;
  migrationVerifyWarningBanner: string;
  migrationLocalPreservedConfirmed: string;
  migrationDismissBtn: string;
  migrationOpenTriggerBtn: string;
  migrationStatusLabel: string;
  migrationStatusReady: string;
  migrationStatusInProgress: string;
  migrationStatusCompleted: string;
  migrationStatusInterrupted: string;
  migrationEmptyReadyDesc: string;
  migrationExcludedDemoNotice: string;
  migrationVerifiedAtLabel: string;
  migrationPersistedRestoredNote: string;
}

export const translations: Record<Language, TranslationStrings> = {
  si: {
    appName: 'පොදු 35 වවුචර් පද්ධතිය',
    councilFull: 'අනුරාධපුර මහා නගර සභාව',
    formShort: 'පොදු 35',
    navDashboard: 'පාලක පුවරුව',
    navProjects: 'ව්‍යාපෘති ගොනු',
    navRegistry: 'වවුචර් ලේඛනය',
    navEditor: 'වවුචර් සැකසුම',
    navPreview: 'මුද්‍රණ පෙරදසුන',
    navBudget: 'වැය ශීර්ෂ හා අයවැය',
    navAgreements: 'ගිවිසුම් කළමනාකරණය',
    navWeekly: 'සතිපතා ප්‍රගතිය',
    navReports: 'වාර්තා',
    navAdmin: 'පරිපාලක සැකසුම්',
    navConfig: 'ආකෘති සැකසුම්',
    newVoucher: 'නව වවුචරය',
    languageSi: 'සිංහල',
    languageEn: 'English',

    registryTitle: 'ගෙවීම් වවුචර් ලේඛනය (පොදු 35)',
    registrySubtitle: 'අනුරාධපුර මහා නගර සභාව · සුරකින ලද සියලුම ගෙවීම් වවුචර් පරීක්ෂා කිරීම, සංස්කරණය සහ මුද්‍රණය',
    searchPlaceholder: 'වවුචර් අංකය, ව්‍යාපෘතිය, කොන්ත්‍රාත්කරු හෝ දිනය අනුව සොයන්න...',
    filterAllCategories: 'සියලුම වර්ග',
    dateFrom: 'ආරම්භක දිනය',
    dateTo: 'අවසන් දිනය',
    clearFilters: 'පෙරහන් ඉවත් කරන්න',
    demoBannerTitle: 'ආදර්ශ දත්ත (Demonstration Data)',
    demoBannerDesc: 'පද්ධතියේ ක්‍රියාකාරීත්වය පරීක්ෂා කිරීම සඳහා නියැදි වවුචර් ඇතුළත් කර ඇත. සැබෑ කාර්යාල දත්ත ඇතුළත් කිරීමට පෙර ඒවා ඉවත් කළ හැක.',
    restoreDemoData: 'ආදර්ශ දත්ත නැවත පූරණය කරන්න',
    clearDemoData: 'ආදර්ශ දත්ත ඉවත් කරන්න',
    emptyRegistryTitle: 'ගැලපෙන වවුචර් කිසිවක් හමු නොවීය',
    emptyRegistryDesc: 'සෙවුම් කොන්දේසි වෙනස් කරන්න හෝ නව පොදු 35 ගෙවීම් වවුචරයක් සාදන්න.',
    createFirstVoucher: 'නව වවුචරයක් සාදන්න',
    colVoucherNo: 'වවුචර් අංකය',
    colDate: 'දිනය',
    colProject: 'ව්‍යාපෘතිය',
    colContractor: 'ගෙවීම් ලබන්නා',
    colCategory: 'වර්ගය',
    colGross: 'දළ මුදල (රු.)',
    colNetPayable: 'ශුද්ධ ගෙවීම (රු.)',
    colActions: 'ක්‍රියාමාර්ග',
    demoLabel: 'ආදර්ශ දත්ත',
    actionEdit: 'සංස්කරණය',
    actionPreview: 'මුද්‍රණය / PDF',
    actionDuplicate: 'පිටපතක්',
    actionDelete: 'මකන්න',
    confirmDeletePrompt: 'මෙම වවුචරය මැකීමට අවශ්‍යද?',
    confirmDeleteBtn: 'ඔව්, මකන්න',
    cancelBtn: 'අවලංගු කරන්න',

    categories: {
      community_society: 'ප්‍රජා මූල සංවිධානය (Community Society)',
      contractor_institution: 'කොන්ත්‍රාත් ආයතනය (Contractor Institution)',
      individual_contractor: 'පුද්ගල කොන්ත්‍රාත්කරු (Individual)',
      supplier: 'සැපයුම්කරු (Supplier)',
    },

    editorNewTitle: 'නව පොදු 35 ගෙවීම් වවුචරය',
    editorEditTitle: 'පොදු 35 වවුචරය සංස්කරණය කිරීම',
    saveVoucher: 'වවුචරය සුරකින්න',
    saveAndPreview: 'සුරැක මුද්‍රණ පෙරදසුනට',
    savedToast: 'වවුචරය සාර්ථකව සුරකින ලදී.',
    validationAlertTitle: 'කරුණාකර පහත දත්ත දෝෂ නිවැරදි කරන්න',

    sectionVoucherDetails: '1. වවුචරය සහ ව්‍යාපෘති විස්තර',
    voucherNumber: 'වවුචර් අංකය',
    voucherDate: 'වවුචර් දිනය',
    chequeNumber: 'චෙක්පත් අංකය',
    chequeDate: 'චෙක්පත් දිනය',
    projectNumber: 'ව්‍යාපෘති / ගිවිසුම් ගොනු අංකය',
    projectName: 'කර්මාන්තයේ නම (ව්‍යාපෘති නාමය)',
    voteHead: 'ශීර්ෂය / වැය ශීර්ෂය (Head / Vote)',
    objectCode: 'වස්තු කේතය / අයිතමය (Object / Item)',
    department: 'දෙපාර්තමේන්තුව / අංශය (Department)',
    station: 'ස්ථානය (Station)',

    sectionContractorDetails: '2. කොන්ත්‍රාත්කරු / ගෙවීම් ලබන්නාගේ විස්තර',
    contractorCategory: 'කොන්ත්‍රාත්කරු වර්ගය',
    contractorName: 'කොන්ත්‍රාත්කරුගේ / සංවිධානයේ නම',
    contractorAddress: 'ලිපිනය සහ සම්බන්ධතා විස්තර',
    contractorRegOrNic: 'ලියාපදිංචි අංකය / ජා.හැ. අංකය',
    contractorVatReg: 'VAT ලියාපදිංචි අංකය (ඇත්නම්)',

    sectionParticulars: '3. ගෙවීම් විස්තර (Payment Particulars)',
    paymentParticulars: 'විස්තරය (ගෙවීම සිදුකරන කාර්යය හෝ සේවාව පිළිබඳ සවිස්තර සටහන)',
    paymentParticularsHint: 'සිංහලෙන් හෝ ඉංග්‍රීසියෙන් ගෙවීමට අදාළ සම්පූර්ණ විස්තරය මෙහි ටයිප් කරන්න. මෙය පොදු 35 පෝරමයේ ඉදිරිපස මුද්‍රණය වේ.',
    lineItemsOptional: 'විස්තරාත්මක අයිතම සටහන',
    addLineItem: '+ අයිතමයක් එක් කරන්න',
    lineItemDateRef: 'දිනය / බිල්පත් අංකය',
    lineItemDesc: 'විස්තරය',
    lineItemAmount: 'මුදල (රු.)',
    sumLineItemsBtn: 'අයිතම එකතුව දළ මුදලට යොදන්න',
    lineItemsHelperNote: 'සියලුම අයිතමවල මුදල් එකතුව දළ මුදල / මූලික වටිනාකම ලෙස ස්වයංක්‍රීයව යෙදේ.',
    addNormalLineItem: '+ සාමාන්‍ය අයිතමයක්',
    addNonRetainableLineItem: '+ අමතර අයිතමයක්',
    itemRetentionTypeLabel: 'රඳවා ගැනීම',
    itemTypeNormal: 'සාමාන්‍ය ගෙවීම',
    itemTypeNonRetainable: 'වෙනත් ගෙවීම',
    nonRetainableBadge: 'රඳවා ගැනීම නොමැත',
    retentionEligibleBadge: 'රඳවා ගැනීම අදාළයි',
    summaryRetentionEligible: 'රඳවා ගැනීමට අදාළ මුදල',
    summaryNonRetainable: 'රඳවා ගැනීම නොමැති මුදල',
    retentionCalculationBasisNotice: 'රඳවා ගැනීම් ප්‍රතිශතය ගණනය කරනු ලබන්නේ රඳවා ගැනීම අදාළ මුදල මත පමණි.',
    itemRetentionApplyLabel: 'රඳවා ගැනීම',
    itemTaxApplyLabel: 'බදු අදාළයි',
    itemTaxExemptTag: 'බදු රහිතයි',
    lineItemsTotalLabel: 'අයිතම මුළු එකතුව (දළ මුදල)',
    grossAutoCalculatedHint: 'විස්තරාත්මක අයිතමවල එකතුවෙන් ස්වයංක්‍රීයව ගණනය වේ (අතින් ඇතුළත් කිරීම අවශ්‍ය නොවේ).',
    taxableAmountLabel: 'බදු අදාළ මුදල',
    taxExemptAmountLabel: 'බදු රහිත මුදල',
    mainParticularsAmountLabel: 'ප්‍රධාන විස්තරයට අදාළ මුදල (රු.)',

    sectionFinancials: '4. මූල්‍ය ගණනය කිරීම්, බදු සහ රඳවා ගැනීම්',
    grossAmountLkr: 'දළ මුදල / මූලික වටිනාකම (LKR)',
    taxBasisLabel: 'බදු ගණනය කිරීමේ පදනම',
    taxBasisDirect: 'සෘජු පදනම: SSCL (2.5%) සහ VAT (18%) දළ මුදල මත වෙන වෙනම',
    taxBasisCascading: 'සංයුක්ත පදනම: SSCL (2.5%) දළ මුදල මත, VAT (18%) (දළ මුදල + SSCL) මත',
    enableSscl: 'SSCL (2.5%) අදාළ කරන්න',
    enableVat: 'VAT (18%) අදාළ කරන්න',
    ssclBasisNote: 'ගණනය: දළ මුදල × 2.5%',
    vatBasisNoteDirect: 'ගණනය: දළ මුදල × 18%',
    vatBasisNoteCascading: 'ගණනය: (දළ මුදල + SSCL 2.5%) × 18%',
    retentionPercentLabel: 'රඳවා ගැනීමේ ප්‍රතිශතය - Retention (%)',
    retentionPercentHint: 'ප්‍රතිශතය (උදා: 10) ඇතුළත් කළ විට මුළු මුදල මත රඳවා ගැනීම ස්වයංක්‍රීයව ගණනය වේ.',
    retentionManualLabel: 'රඳවා ගැනීමේ මුදල - Retention Money (රු.)',
    retentionManualHint: 'ප්‍රතිශතයක් ඇතුළත් කර නොමැති නම් අතින් ඇතුළත් කළ හැක.',
    retentionAutoHint: 'මුළු වවුචර් මුදල × රඳවා ගැනීමේ ප්‍රතිශතය / 100 අනුව ස්වයංක්‍රීයව ගණනය වේ.',
    otherDeductionsLabel: 'වෙනත් අඩු කිරීම් (රු.)',
    otherDeductionsDescLabel: 'වෙනත් අඩු කිරීමේ විස්තරය (උදා: මුද්දර ගාස්තු / අත්තිකාරම්)',
    sinhalaTypingToggleTitle: 'සිංහල ෆොනටික් ටයිපිං (Singlish Typing)',
    sinhalaTypingOn: 'සක්‍රීයයි (ON)',
    sinhalaTypingOff: 'අක්‍රීයයි (OFF)',
    sinhalaTypingHint: 'ඉංග්‍රීසි අකුරින් (Singlish) ටයිප් කරන විට ස්වයංක්‍රීයව සිංහල අකුරු බවට පත්වේ.',

    sectionReverseDetails: '5. පිටුපස පිටුවේ, බලපත්‍ර සහ කුවිතාන්සි විස්තර',
    warrantRefLabel: 'සාමාන්‍ය / විශේෂ බලපත්‍ර අංකය සහ දිනය (Warrant No. & Date)',
    reverseNotesLabel: 'පිටුපස පිටුවේ අමතර සටහන් / විගණන නිරීක්ෂණ',
    payeeReceiptNameLabel: 'මුදල් ලබන්නාගේ නම (කුවිතාන්සිය සඳහා)',
    stampDutyNoteLabel: 'මුද්දර ගාස්තු සටහන',

    summaryTitle: 'මූල්‍ය සාරාංශය සහ සිංහල වචන',
    summaryGross: 'දළ මුදල',
    summarySscl: 'SSCL (2.5%)',
    summaryVat: 'VAT (18%)',
    summaryTotalAmount: 'මුළු මුදල',
    summaryRetention: 'අඩු කළ රඳවා ගැනීම (Retention)',
    summaryOtherDeductions: 'වෙනත් අඩු කිරීම්',
    summaryNetPayable: 'ශුද්ධ ගෙවිය යුතු මුදල',
    summarySinhalaWords: 'ගෙවිය යුතු මුදල සිංහල වචනයෙන්',
    summaryEnglishWords: 'Amount in English Words',
    disabledLabel: 'අක්‍රීයයි',

    previewTitle: 'පොදු 35 A4 මුද්‍රණ පෙරදසුන',
    viewBothSides: 'පිටු දෙකම (ඉදිරිපස + පිටුපස)',
    viewFrontOnly: 'ඉදිරිපස පිටුව පමණි',
    viewReverseOnly: 'පිටුපස පිටුව පමණි',
    printA4Btn: 'A4 මුද්‍රණය කරන්න',
    exportPdfBtn: 'PDF බාගත කරන්න',
    exportingPdf: 'PDF සකසමින් පවතී...',
    frontSideLabel: 'ඉදිරිපස පිටුව (Front Side)',
    reverseSideLabel: 'පිටුපස පිටුව (Reverse Side)',
    backToEditor: 'සංස්කරණයට ආපසු',
    previewVerifyNotice:
      'සටහන: ශ්‍රී ලංකා රජයේ නිල පොදු 35 පෝරමය (H-022255 / 2004-10) ඉදිරිපස සහ පිටුපස පිටු දෙකම සෘජුවම A4 මුද්‍රණ ආකෘතිය ලෙස යොදාගෙන ඇත. පෙර මුද්‍රිත පෝරම මත දත්ත පමණක් මුද්‍රණය කිරීමට "ආකෘති සැකසුම්" හි රේඛා/රාමු විකල්පය අක්‍රීය කළ හැක.',
    downloadOfficialPdf: 'නිල හිස් PDF (H-022255)',
    taxDisplayModeLabel: 'බදු පෙන්වන ආකාරය',
    taxDisplayPerItem: 'විස්තර අනුව බදු',
    taxDisplaySummaryTotal: 'බදු එකතුව',
    ssclSummaryTotalLabel: 'SSCL 2.5% (එකතුව)',
    vatSummaryTotalLabel: 'VAT 18% (එකතුව)',

    configTitle: 'පොදු 35 වවුචර් ආකෘති සැකසුම්',
    configSubtitle: 'නිල මුද්‍රිත පොදු 35 පෝරමයට ගැලපෙන පරිදි ශීර්ෂ, මායිම්, සහතික කිරීම් සහ අත්සන් ස්ථාන සකසන්න.',
    saveConfigBtn: 'සැකසුම් සුරකින්න',
    resetConfigBtn: 'පෙරනිමි ආකෘතියට',
    configSavedToast: 'ආකෘති සැකසුම් සුරකින ලදී.',
    configHeaderSection: 'ආයතනික ශීර්ෂය සහ පෝරම කේතය',
    configPrintStyleSection: 'මුද්‍රණ භාෂාව, අකුරු සහ කඩදාසි මායිම්',
    configFrontSection: 'ඉදිරිපස පිටුවේ සැකසුම්',
    configReverseSection: 'පිටුපස පිටුවේ සැකසුම්',
    formCodeSiLabel: 'පෝරම කේතය (සිංහල)',
    formCodeEnLabel: 'පෝරම කේතය (ඉංග්‍රීසි)',
    councilNameSiLabel: 'සභාවේ නම (සිංහල)',
    councilNameEnLabel: 'සභාවේ නම (ඉංග්‍රීසි)',
    departmentSiLabel: 'පෙරනිමි අංශය (සිංහල)',
    departmentEnLabel: 'පෙරනිමි අංශය (ඉංග්‍රීසි)',
    printLangLabel: 'මුද්‍රණ භාෂාව',
    printLangSi: 'සිංහල පමණි',
    printLangEn: 'English Only',
    printLangBilingual: 'ද්විභාෂා (සිංහල + English)',
    printFontLabel: 'මුද්‍රණ අකුරු විලාසය',
    printFontSerif: 'Noto Serif Sinhala (නිල ලේඛන විලාසය)',
    printFontSans: 'Noto Sans Sinhala (නවීන පැහැදිලි විලාසය)',
    showBordersLabel: 'වගු රේඛා සහ රාමු පෙන්වන්න (හිස් A4 මුද්‍රණය සඳහා)',
    marginsLabel: 'පිටු මායිම් (මි.මී.) — ඉහළ / පහළ / දෙපස',
    frontHeadingSiLabel: 'ඉදිරිපස ප්‍රධාන ශීර්ෂය (සිංහල)',
    frontHeadingEnLabel: 'ඉදිරිපස ප්‍රධාන ශීර්ෂය (ඉංග්‍රීසි)',
    frontCertSiLabel: 'ඉදිරිපස සහතික කිරීමේ ප්‍රකාශය (සිංහල)',
    frontCertEnLabel: 'ඉදිරිපස සහතික කිරීමේ ප්‍රකාශය (ඉංග්‍රීසි)',
    reverseHeadingSiLabel: 'පිටුපස ප්‍රධාන ශීර්ෂය (සිංහල)',
    reverseHeadingEnLabel: 'පිටුපස ප්‍රධාන ශීර්ෂය (ඉංග්‍රීසි)',
    reverseCertSiLabel: 'පිටුපස සහතික කිරීමේ ප්‍රකාශය (සිංහල)',
    reverseCertEnLabel: 'පිටුපස සහතික කිරීමේ ප්‍රකාශය (ඉංග්‍රීසි)',
    signatureBlocksLabel: 'අත්සන් ස්ථාන සහ තනතුරු නාම',
    reverseSectionsToggleLabel: 'පිටුපස පිටුවේ කොටස් පෙන්වීම',
    toggleFrrNotice: 'මු.රෙ. 135-140 (F.R.R. 135-140) අවවාද සටහන සහ වියදම් සහතික කිරීම',
    togglePayeeReceipt: 'මුදල් ලබාගැනීමේ කුවිතාන්සිය, සාක්ෂිකරුවන් සහ මුද්දර ස්ථානය',
    toggleTaxSchedule: 'බදු සහ රඳවා ගැනීම් ගණනය කිරීමේ සාරාංශය',
    toggleVoteSummary: 'වැය ශීර්ෂ සහ චෙක්පත් නිකුත් කිරීමේ සටහන',

    tabHeads: 'වැය ශීර්ෂ කළමනාකරණය',
    tabAllocations: 'වාර්ෂික අයවැය ප්‍රතිපාදන',
    tabContracts: 'ගිවිසුම්ගත වැඩ සහ වෙන්කර ඇති මුදල්',
    tabTransfers: 'වැය ශීර්ෂ අතර මුදල් මාරු කිරීම',
    tabSummary: 'අයවැය සාරාංශය සහ වාර්තා',

    headsSectionTitle: 'වැය ශීර්ෂ කළමනාකරණය',
    headsSectionSubtitle: 'නිල මුද්‍රිත වැය ශීර්ෂ පොතට අනුව ප්‍රධාන හා උප වැය ශීර්ෂ කේත සහ නාම අතින් ඇතුළත් කර කළමනාකරණය කරන්න.',
    addHeadTitle: 'නව වැය ශීර්ෂයක් එක් කරන්න',
    editHeadTitle: 'වැය ශීර්ෂය සංස්කරණය කරන්න',
    headCodeLabel: 'වැය ශීර්ෂ කේතය / අංකය',
    headNameLabel: 'වැය ශීර්ෂ නාමය',
    parentHeadLabel: 'ප්‍රධාන වැය ශීර්ෂය (උප වැය ශීර්ෂයක් නම් පමණක් තෝරන්න)',
    noParentHead: 'ප්‍රධාන වැය ශීර්ෂයකි (Main Head)',
    headNotesLabel: 'සටහන් / විස්තරය (විකල්ප)',
    saveHeadBtn: 'වැය ශීර්ෂය සුරකින්න',
    cancelEditBtn: 'සංස්කරණය අවලංගු කරන්න',
    headSearchPlaceholder: 'වැය ශීර්ෂ කේතය හෝ නාමය අනුව සොයන්න...',
    showInactiveHeads: 'අක්‍රීය කළ වැය ශීර්ෂ ද පෙන්වන්න',
    activeStatusLabel: 'සක්‍රීයයි',
    inactiveStatusLabel: 'අක්‍රීයයි',
    deactivateHeadBtn: 'අක්‍රීය කරන්න',
    reactivateHeadBtn: 'නැවත සක්‍රීය කරන්න',
    emptyHeadsTitle: 'වැය ශීර්ෂ තවම ඇතුළත් කර නොමැත',
    emptyHeadsDesc: 'නිල මුද්‍රිත වැය ශීර්ෂ පොත අනුව ඔබේ ප්‍රථම වැය ශීර්ෂ කේතය සහ නාමය ඉහත පෝරමයෙන් ඇතුළත් කරන්න.',
    subHeadLabel: 'උප වැය ශීර්ෂය',
    duplicateCodeError: 'මෙම වැය ශීර්ෂ කේතය දැනටමත් පවතී.',
    circularParentError: 'වැය ශීර්ෂය තමාටම හෝ එහි උප ශීර්ෂයකට යටත් කළ නොහැක.',
    headSavedToast: 'වැය ශීර්ෂය සාර්ථකව සුරකින ලදී.',

    allocationsSectionTitle: 'වාර්ෂික අයවැය ප්‍රතිපාදන කළමනාකරණය',
    allocationsSectionSubtitle: 'එක් එක් මුදල් වර්ෂය සඳහා වෙන් වෙන්ව ආරම්භක වාර්ෂික ප්‍රතිපාදන ඇතුළත් කිරීම සහ අමතර ප්‍රතිපාදන එක් කිරීම.',
    financialYearLabel: 'මුදල් වර්ෂය (Financial Year)',
    selectHeadLabel: 'වැය ශීර්ෂය තෝරන්න',
    selectHeadPlaceholder: 'වැය ශීර්ෂයක් තෝරන්න...',
    initialAllocationLabel: 'ආරම්භක වාර්ෂික ප්‍රතිපාදනය (රු.)',
    saveInitialAllocBtn: 'ආරම්භක ප්‍රතිපාදනය සුරකින්න',
    allocationSavedToast: 'වාර්ෂික ප්‍රතිපාදනය සුරකින ලදී.',
    additionalFundsTitle: 'අමතර ප්‍රතිපාදන එක් කරන්න (Additional Funds)',
    additionalAmountLabel: 'අමතර මුදල (රු.)',
    additionalDateLabel: 'දිනය',
    additionalDescLabel: 'විස්තරය / සභා තීරණ අංකය',
    addAdditionalFundsBtn: 'අමතර මුදල එක් කරන්න',
    additionalFundsToast: 'අමතර ප්‍රතිපාදනය සාර්ථකව එක් කරන ලදී.',
    totalAvailableLabel: 'ලබා ගත හැකි මුළු ප්‍රතිපාදනය',
    currentBalanceLabel: 'දැනට ඉතිරි ශේෂය',
    negativeBalanceTag: 'ඍණ ශේෂය',
    insufficientBalanceWarning: 'අවවාදයයි: ප්‍රතිපාදන ශේෂය ශුන්‍ය හෝ ඍණ අගයකි. කෙසේ වෙතත් ඉදිරියට යා හැක.',

    transfersSectionTitle: 'වැය ශීර්ෂ අතර මුදල් මාරු කිරීම',
    transfersSectionSubtitle: 'තෝරාගත් මුදල් වර්ෂය තුළ වැය ශීර්ෂ අතර අරමුදල් මාරු කිරීම සහ ස්ථිර ගනුදෙනු ඉතිහාසය පවත්වාගැනීම.',
    fromHeadLabel: 'මුදල් ලබාගන්නා වැය ශීර්ෂය (Source Head)',
    toHeadLabel: 'මුදල් ලැබෙන වැය ශීර්ෂය (Destination Head)',
    transferAmountLabel: 'මාරු කරන මුදල (රු.)',
    transferDateLabel: 'මාරු කළ දිනය',
    transferDescLabel: 'මාරු කිරීමේ හේතුව / විස්තරය',
    saveTransferBtn: 'මුදල් මාරු කිරීම සුරකින්න',
    transferSavedToast: 'මුදල් මාරු කිරීම ස්ථිර ලෙස සටහන් කරන ලදී.',
    sameHeadTransferError: 'ලබාගන්නා සහ ලැබෙන වැය ශීර්ෂ එකම විය නොහැක.',
    transferInsufficientNotice: 'සටහන: මුදල් ලබාගන්නා වැය ශීර්ෂයේ ශේෂය ප්‍රමාණවත් නොවේ (ඍණ ශේෂයක් ඇති වේ). එසේ වුවද මාරු කිරීම සිදු කළ හැක.',
    transferHistoryTitle: 'මුදල් මාරු කිරීමේ ස්ථිර ඉතිහාසය',
    noTransfersText: 'මෙම මුදල් වර්ෂය සඳහා මුදල් මාරු කිරීම් තවම සටහන් කර නොමැත.',

    summarySectionTitle: 'වාර්ෂික අයවැය සාරාංශය සහ වාර්තා',
    summarySectionSubtitle: 'මුදල් වර්ෂය අනුව ප්‍රතිපාදන, ගෙවූ වියදම්, ගිවිසුම්ගත වෙන්කිරීම් සහ නිදහස් ශේෂ පිළිබඳ සම්පූර්ණ වාර්තා.',
    printBudgetReportBtn: 'අයවැය වාර්තාව මුද්‍රණය කරන්න',
    printTxReportBtn: 'ගනුදෙනු ඉතිහාසය මුද්‍රණය',
    printContractsReportBtn: 'ගිවිසුම් වාර්තාව මුද්‍රණය',
    colHeadCode: 'කේතය',
    colHeadName: 'වැය ශීර්ෂ නාමය',
    colInitialAlloc: 'ආරම්භක ප්‍රතිපාදනය',
    colAdditionalFunds: 'අමතර මුදල්',
    colTransferIn: 'මාරු වී ආ මුදල්',
    colTransferOut: 'මාරු කළ මුදල්',
    colTotalAvailable: 'මුළු ප්‍රතිපාදනය',
    colPaidExpenditure: 'ගෙවූ වියදම',
    colRemainingBalance: 'ඉතිරි මුදල',
    colTotalContracted: 'ගිවිසුම්ගත මුදල',
    colUnpaidCommitted: 'ඉතිරි ගිවිසුම් වෙන්කිරීම',
    colFreeAvailable: 'නිදහස් ශේෂය',
    totalsRowLabel: 'මුළු එකතුව',
    txHistoryTitle: 'සවිස්තරාත්මක අයවැය ගනුදෙනු ඉතිහාසය (ස්ථිර ලේඛනය)',
    txFilterAllTypes: 'සියලුම ගනුදෙනු වර්ග',
    txTypeInitial: 'ආරම්භක ප්‍රතිපාදනය',
    txTypeAdditional: 'අමතර ප්‍රතිපාදන',
    txTypeTransferIn: 'ලැබුණු මාරු මුදල්',
    txTypeTransferOut: 'යැවූ මාරු මුදල්',
    txTypeVoucherPay: 'වවුචර් ගෙවීම',
    txTypeVoucherRev: 'වවුචර් ආපසු හැරවීම',
    noTransactionsText: 'තෝරාගත් පෙරහන් සඳහා ගනුදෙනු ඉතිහාසයක් හමු නොවීය.',
    showAllHeadsLabel: 'අක්‍රීය කළ වැය ශීර්ෂ ඇතුළත් කරන්න',

    contractsSectionTitle: 'ගිවිසුම්ගත වැඩ සහ වෙන්කර ඇති මුදල්',
    contractsSectionSubtitle: 'ගිවිසුම්ගත ව්‍යාපෘති ලියාපදිංචි කර එම මුදල් වෙන් කිරීම, ගෙවීම් සමඟ වෙන්කිරීම් අඩු කිරීම සහ නව ව්‍යාපෘති සඳහා නිදහස් ශේෂය ගණනය කිරීම.',
    registerContractTitle: 'නව ගිවිසුම්ගත ව්‍යාපෘතියක් ලියාපදිංචි කරන්න',
    editContractTitle: 'ගිවිසුම්ගත ව්‍යාපෘතිය සංස්කරණය කරන්න',
    contractProjectNumberLabel: 'ව්‍යාපෘති අංකය / යොමුව',
    contractProjectNameLabel: 'ව්‍යාපෘති නාමය',
    contractContractorLabel: 'කොන්ත්‍රාත්කරු / ආයතනයේ නම',
    contractAmountLabel: 'ගිවිසුම් මුදල (රු.)',
    contractDateLabel: 'ගිවිසුම් දිනය',
    contractStatusLabel: 'ගිවිසුම් තත්ත්වය',
    contractStatusActive: 'ක්‍රියාත්මකයි (Active)',
    contractStatusCompleted: 'නිම කළ (Completed)',
    contractStatusCancelled: 'අවලංගු කළ (Cancelled)',
    contractDescLabel: 'විස්තරය / සටහන්',
    adjustmentDateLabel: 'වෙනස් කළ / අවලංගු කළ දිනය',
    adjustmentReasonLabel: 'වෙනස් කිරීමේ / අවලංගු කිරීමේ හේතුව',
    saveContractBtn: 'ගිවිසුම සුරකින්න',
    cancelContractBtn: 'ව්‍යාපෘතිය අවලංගු කරන්න',
    contractSavedToast: 'ගිවිසුම්ගත ව්‍යාපෘතිය සාර්ථකව සුරකින ලදී.',
    contractCancelledToast: 'ව්‍යාපෘතිය අවලංගු කර ගෙවීමට ඉතිරි වෙන්කිරීම නිදහස් කරන ලදී.',
    contractCancelPrompt: 'මෙම ගිවිසුම අවලංගු කර ඉතිරි නොගෙවූ වෙන්කිරීම නිදහස් කරන්නද?',
    confirmCancelContractBtn: 'ඔව්, අවලංගු කර නිදහස් කරන්න',
    emptyContractsText: 'තෝරාගත් මුදල් වර්ෂය සඳහා ගිවිසුම්ගත ව්‍යාපෘති තවම ලියාපදිංචි කර නොමැත.',
    contractPaidCol: 'ගෙවූ මුදල (වවුචර්)',
    contractUnpaidCol: 'ගෙවීමට ඉතිරි වෙන්කිරීම',
    freeAvailableLabel: 'නව ව්‍යාපෘති සඳහා නිදහස් ශේෂය',
    contractedPaidLabel: 'ගිවිසුම් සඳහා දැනට ගෙවූ මුදල',
    unpaidCommitmentsLabel: 'ගෙවීමට ඉතිරි ගිවිසුම් මුදල',
    negativeFreeBalanceWarning: 'සටහන: නිදහස් ශේෂය ශුන්‍ය හෝ ඍණ අගයකි. කෙසේ වෙතත් ගිවිසුම් ලියාපදිංචි කිරීම හා වවුචර් ගෙවීම් අවහිර නොකෙරේ.',
    contractHistoryTitle: 'ගිවිසුම් වෙනස්කම් සහ අවලංගු කිරීම් ඉතිහාසය',
    noContractHistoryText: 'මෙම මුදල් වර්ෂය සඳහා ගිවිසුම් ගනුදෙනු ඉතිහාසයක් නොමැත.',
    contractActionRegistered: 'ලියාපදිංචි කළා',
    contractActionIncreased: 'මුදල වැඩි කළා',
    contractActionDecreased: 'මුදල අඩු කළා (නිදහස් විය)',
    contractActionCancelled: 'අවලංගු කළා (නිදහස් විය)',
    contractActionReactivated: 'නැවත සක්‍රීය කළා',
    contractActionUpdated: 'විස්තර යාවත්කාලීන කළා',
    projectContractsReportTitle: 'ව්‍යාපෘති අනුව ගිවිසුම් සහ වෙන්කිරීම් වාර්තාව',

    linkedExpHeadLabel: 'අදාළ වැය ශීර්ෂය (අයවැය සම්බන්ධතාවය)',
    noExpHeadSelected: 'වැය ශීර්ෂයක් සම්බන්ධ කර නොමැත (අතින් වැය ශීර්ෂය පමණි)',
    linkedContractLabel: 'අදාළ ගිවිසුම්ගත ව්‍යාපෘතිය (විකල්ප)',
    noContractLinked: 'ගිවිසුම්ගත ව්‍යාපෘතියකට සම්බන්ධ නැත (සාමාන්‍ය වියදම)',
    contractRemainingAfterPayLabel: 'ගිවිසුමේ ඉතිරි නොගෙවූ වෙන්කිරීම',
    financialYearVoucherLabel: 'අයවැය මුදල් වර්ෂය',
    paymentStatusLabel: 'වවුචර් ගෙවීම් තත්ත්වය',
    statusDraft: 'කෙටුම්පත (Draft - අයවැයෙන් අඩු නොවේ)',
    statusPaid: 'ගෙවූ වවුචරය (Paid - අයවැයෙන් අඩු වේ)',
    statusCancelled: 'අවලංගු / ආපසු හැරවූ (Cancelled / Reversed)',
    draftNoDeductionHint: 'කෙටුම්පත් තත්ත්වයේ ඇති විට වැය ශීර්ෂ ශේෂයෙන් මුදල් අඩු නොවේ.',
    paidDeductionHint: 'ගෙවූ වවුචරයක් ලෙස සුරැකූ විට තෝරාගත් වැය ශීර්ෂයෙන් මුදල් අඩු වේ (නැවත සංස්කරණය කිරීමේදී දෙවරක් අඩු නොවේ).',
    cancelledRestoredHint: 'අවලංගු කළ විට කලින් අඩු කළ මුදල නැවත වැය ශීර්ෂ ශේෂයට එක් කෙරේ.',
    voucherBudgetImpactTitle: 'වැය ශීර්ෂ අයවැය බලපෑම',
    voucherAmountToDeductLabel: 'වැය ශීර්ෂයෙන් අඩු වන මුළු මුදල',
    projectedBalanceLabel: 'ගෙවීමෙන් පසු ඉතිරි ශේෂය',
    insufficientVoucherProceedNote: 'සටහන: මෙම වැය ශීර්ෂයේ ප්‍රමාණවත් ඉතිරි ශේෂයක් නොමැත (ඍණ ශේෂයකි). එසේ වුවද වවුචරය සැකසීම, සුරැකීම හා ගෙවීම් සටහන් කිරීම අවහිර නොකෙරේ.',
    saveAndMarkPaidBtn: 'ගෙවූ වවුචරයක් ලෙස සුරකින්න',
    cancelReversePaymentBtn: 'ගෙවීම අවලංගු කර ශේෂය ප්‍රතිෂ්ඨාපනය කරන්න',
    filterAllStatuses: 'සියලුම තත්ත්වයන්',

    additionalWithholdingsTitle: 'පිටුපස පිටුවේ අමතර රඳවාගැනීම් සහ අඩු කිරීම්',
    additionalWithholdingsHint: 'හානි අයකිරීම්, දඩ මුදල් හෝ වෙනත් අඩු කිරීම් ඕනෑම ගණනක් එක් කරන්න. ප්‍රතිශත (%) සැමවිටම මුල් සම්පූර්ණ වවුචර් මුදලින් ගණනය වේ.',
    addWithholdingBtn: '+ අමතර රඳවාගැනීමක් එක් කරන්න',
    withholdingReasonLabel: 'හේතුව / විස්තරය',
    withholdingReasonPlaceholder: 'උදා: හානි අයකිරීම / දඩ මුදල් / වෙනත් අයකිරීම්',
    withholdingMethodLabel: 'ගණනය කිරීමේ ක්‍රමය',
    methodPercentage: 'මුල් වවුචර් මුදලින් ප්‍රතිශතය (%)',
    methodFixed: 'නියමිත මුදල (රු.)',
    withholdingValueLabel: 'අගය',
    withholdingCalculatedLabel: 'ගණනය කළ මුදල (රු.)',
    paymentDistributionBalanceWarning: 'අවවාදයයි: ගෙවිය යුතු මුදල, රඳවා ගැනීම සහ අමතර රඳවාගැනීම්වල එකතුව මුල් සම්පූර්ණ වවුචර් මුදලට සමාන නොවේ (සමතුලිත නොවේ).',

    authTitle: 'බලයලත් පිවිසුම',
    authSubtitle: 'අනුරාධපුර මහා නගර සභාව · පොදු 35 වවුචර් කළමනාකරණ පද්ධතිය',
    authUsernameLabel: 'පරිශීලක නාමය (Username)',
    authUsernamePlaceholder: 'samantha',
    authPasswordLabel: 'මුරපදය (Password)',
    authPasswordPlaceholder: 'ඔබගේ මුරපදය ඇතුළත් කරන්න',
    authSignInBtn: 'පද්ධතියට පිවිසෙන්න',
    authSigningIn: 'පරීක්ෂා කරමින් පවතී...',
    authSignOutBtn: 'පිටවන්න',
    authSignedInAs: 'පිවිසි පරිශීලක',
    authErrorInvalidUsername: 'මෙම පද්ධතියට පිවිසිය හැක්කේ බලයලත් පරිශීලක නාමයෙන් (samantha) පමණි.',
    authErrorEmptyPassword: 'කරුණාකර මුරපදය ඇතුළත් කරන්න.',
    authErrorInvalidCredentials: 'පරිශීලක නාමය හෝ මුරපදය වැරදිය. කරුණාකර නැවත පරීක්ෂා කරන්න.',
    authErrorUnauthorizedUid: 'මෙම ගිණුමට අදාළ අවසර ලත් Firebase UID එක නොගැලපේ.',
    authErrorGeneric: 'පිවිසීමේදී දෝෂයක් ඇතිවිය. අන්තර්ජාල සබඳතාව සහ Firebase සැකසුම් පරීක්ෂා කරන්න.',
    authPendingUidTitle: 'ආරක්ෂක නීති අවසන් කිරීමට UID අවශ්‍යයි',
    authPendingUidDesc: 'ඔබ සාර්ථකව පිවිසී ඇත. Firestore දත්ත ගබඩාව ඔබගේ ගිණුමට පමණක් ස්ථිරව අගුළු දැමීම සඳහා පහත User UID අගය පිටපත් කර සංවාදයේ ලබා දෙන්න.',
    authYourUidLabel: 'ඔබගේ Firebase User UID අගය',
    authCopyUidBtn: 'UID පිටපත් කරන්න',
    authUidCopied: 'පිටපත් කරන ලදී',

    migrationPanelTitle: 'Cloud දත්ත සංක්‍රමණය (Cloud Data Migration)',
    migrationPanelSubtitle: 'ඔබගේ බ්‍රව්සර් දත්ත උපස්ථ කර Cloud Firestore වෙත ආරක්ෂිතව මාරු කිරීම හෝ හිස් Cloud ගබඩාව ආරම්භ කිරීම මෙතැනින් සිදු කළ හැක.',
    migrationLocalBackupNotice: 'වැදගත්: ඔබගේ පවතින බ්‍රව්සර් (localStorage) දත්ත කිසිවිටෙක මකා නොදැමෙන අතර ස්ථිර උපස්ථයක් ලෙස එලෙසම පවතී.',
    migrationCatVouchers: 'ගෙවීම් වවුචර් (Vouchers)',
    migrationCatLayout: 'ආකෘති සැකසුම් (Layout Config)',
    migrationCatHeads: 'වැය ශීර්ෂ (Expenditure Heads)',
    migrationCatAllocations: 'වාර්ෂික ප්‍රතිපාදන (Allocations)',
    migrationCatTransactions: 'අයවැය ගනුදෙනු (Transactions)',
    migrationCatContracts: 'ගිවිසුම්ගත ව්‍යාපෘති (Contracts)',
    migrationCatContractHistory: 'ගිවිසුම් ඉතිහාසය (Contract History)',
    migrationBeforeCountCol: 'පෙර ගණන (Local)',
    migrationAfterCountCol: 'පසු ගණන (Cloud)',
    migrationMissingCol: 'හිඟ ID ගණන',
    migrationIntegrityCol: 'දත්ත සැසඳීම',
    migrationDownloadBackupBtn: '1. සම්පූර්ණ JSON උපස්ථය බාගත කරන්න',
    migrationBackupDownloadedTag: 'JSON උපස්ථය බාගත කරන ලදී',
    migrationStartBtn: 'සංක්‍රමණය අරඹන්න (Start Migration)',
    migrationResumeBtn: 'ඉතිරි දත්ත නැවත අරඹන්න (Resume)',
    migrationVerifyBtn: 'Cloud දත්ත නැවත පරීක්ෂා කරන්න',
    migrationInProgressText: 'ආරක්ෂිත කොටස් (batches) මගින් Cloud වෙත උඩුගත වෙමින් පවතී...',
    migrationBatchProgressLabel: 'කොටස් ප්‍රගතිය',
    migrationVerifySuccessBanner: 'සත්‍යාපනය සාර්ථකයි: සියලුම වාර්තා ගණන, ID අංක සහ දත්ත අන්තර්ගතයන් Cloud Firestore හි නිවැරදිව තහවුරු විය.',
    migrationVerifyWarningBanner: 'ඇතැම් වාර්තා තවම Cloud හි අඩු වී ඇත හෝ නොගැලපේ. කරුණාකර "ඉතිරි දත්ත නැවත අරඹන්න" ඔබන්න.',
    migrationLocalPreservedConfirmed: 'මුල් බ්‍රව්සර් (localStorage) දත්ත කිසිදු වෙනසකින් තොරව ආරක්ෂිතව තබා ඇත.',
    migrationDismissBtn: 'වසන්න',
    migrationOpenTriggerBtn: 'Cloud දත්ත සංක්‍රමණය',
    migrationStatusLabel: 'සංක්‍රමණ තත්ත්වය',
    migrationStatusReady: 'ආරම්භ කිරීමට සූදානම්',
    migrationStatusInProgress: 'ක්‍රියාත්මක වෙමින් පවතී...',
    migrationStatusCompleted: 'සම්පූර්ණ කර තහවුරු විය',
    migrationStatusInterrupted: 'අතරමග නැවතුණි — නැවත ආරම්භ කළ හැක',
    migrationEmptyReadyDesc: 'සංක්‍රමණය කිරීමට බ්‍රව්සර් වාර්තා 0ක් ඇත. "සංක්‍රමණය අරඹන්න" එබීමෙන් ආදර්ශ වවුචර් කිසිවක් නොසාදා හිස් Cloud Firestore ගබඩාව ආරක්ෂිතව තහවුරු වේ.',
    migrationExcludedDemoNotice: 'ආදර්ශ වවුචර් Cloud Firestore වෙත සංක්‍රමණය නොකෙරෙන අතර localStorage හි එලෙසම පවතී.',
    migrationVerifiedAtLabel: 'අවසන් වරට තහවුරු කළ වේලාව',
    migrationPersistedRestoredNote: 'Cloud Firestore සංක්‍රමණය සම්පූර්ණ කර තහවුරු කර ඇති බව ස්ථිරව සටහන් කර ඇත (නැවත පූරණය කිරීමේදී හා වෙනත් පරිගණකවලින් පිවිසීමේදී ද මෙම තත්ත්වය එලෙසම පවතී).',
  },
  en: {
    appName: 'Public 35 Voucher System',
    councilFull: 'Anuradhapura Municipal Council',
    formShort: 'General 35',
    navDashboard: 'Dashboard',
    navProjects: 'Project Folders',
    navRegistry: 'Voucher Registry',
    navEditor: 'Voucher Editor',
    navPreview: 'Print Preview',
    navBudget: 'Heads & Budget',
    navAgreements: 'Agreements',
    navWeekly: 'Weekly Progress',
    navReports: 'Reports',
    navAdmin: 'Admin Settings',
    navConfig: 'Layout Config',
    newVoucher: 'New Voucher',
    languageSi: 'සිංහල',
    languageEn: 'English',

    registryTitle: 'Payment Voucher Registry (General 35)',
    registrySubtitle: 'Anuradhapura Municipal Council · Search, edit, verify, and print saved payment vouchers',
    searchPlaceholder: 'Search by voucher no., project name, contractor, or date...',
    filterAllCategories: 'All Categories',
    dateFrom: 'From Date',
    dateTo: 'To Date',
    clearFilters: 'Clear Filters',
    demoBannerTitle: 'Demonstration Data Included',
    demoBannerDesc: 'Sample vouchers are loaded to demonstrate tax calculations, retention handling, and Sinhala words conversion. You can clear them before live municipal use.',
    restoreDemoData: 'Restore Demo Data',
    clearDemoData: 'Clear Demo Data',
    emptyRegistryTitle: 'No matching vouchers found',
    emptyRegistryDesc: 'Adjust your search filters or create a new General 35 payment voucher.',
    createFirstVoucher: 'Create New Voucher',
    colVoucherNo: 'Voucher No.',
    colDate: 'Date',
    colProject: 'Project',
    colContractor: 'Payee / Contractor',
    colCategory: 'Category',
    colGross: 'Gross (LKR)',
    colNetPayable: 'Net Payable (LKR)',
    colActions: 'Actions',
    demoLabel: 'Demo Data',
    actionEdit: 'Edit',
    actionPreview: 'Print / PDF',
    actionDuplicate: 'Duplicate',
    actionDelete: 'Delete',
    confirmDeletePrompt: 'Delete this voucher?',
    confirmDeleteBtn: 'Yes, Delete',
    cancelBtn: 'Cancel',

    categories: {
      community_society: 'Community Society',
      contractor_institution: 'Contractor Institution',
      individual_contractor: 'Individual Contractor',
      supplier: 'Supplier',
    },

    editorNewTitle: 'New General 35 Payment Voucher',
    editorEditTitle: 'Edit General 35 Payment Voucher',
    saveVoucher: 'Save Voucher',
    saveAndPreview: 'Save & Print Preview',
    savedToast: 'Voucher saved successfully.',
    validationAlertTitle: 'Please fix the following validation issues',

    sectionVoucherDetails: '1. Voucher & Project Details',
    voucherNumber: 'Voucher Number',
    voucherDate: 'Voucher Date',
    chequeNumber: 'Cheque Number',
    chequeDate: 'Cheque Date',
    projectNumber: 'Project / Agreement File No.',
    projectName: 'Work / Project Name',
    voteHead: 'Head / Expenditure Vote',
    objectCode: 'Object / Item Code',
    department: 'Department / Branch',
    station: 'Station',

    sectionContractorDetails: '2. Contractor / Payee Details',
    contractorCategory: 'Contractor Category',
    contractorName: 'Contractor / Organization Name',
    contractorAddress: 'Address & Contact Details',
    contractorRegOrNic: 'Registration No. / NIC',
    contractorVatReg: 'VAT Registration No. (If applicable)',

    sectionParticulars: '3. Payment Particulars',
    paymentParticulars: 'Particulars (Detailed description of work, supplies, or service being paid)',
    paymentParticularsHint: 'Enter exact particulars in Sinhala and/or English. This text appears directly in the General 35 Particulars section.',
    lineItemsOptional: 'Itemized Breakdown Schedule',
    addLineItem: '+ Add Line Item',
    lineItemDateRef: 'Date / Bill Ref',
    lineItemDesc: 'Description',
    lineItemAmount: 'Amount (LKR)',
    sumLineItemsBtn: 'Apply Line Total to Gross Amount',
    lineItemsHelperNote: 'The sum of all line items is automatically used as the Gross Amount / Base Value.',
    addNormalLineItem: '+ Add Line Item',
    addNonRetainableLineItem: '+ Add Other Item',
    itemRetentionTypeLabel: 'Retention',
    itemTypeNormal: 'Standard Item',
    itemTypeNonRetainable: 'Other Item',
    nonRetainableBadge: 'No Retention',
    retentionEligibleBadge: 'Retention Applied',
    summaryRetentionEligible: 'Retention-Eligible Amount',
    summaryNonRetainable: 'Non-Retainable Amount',
    retentionCalculationBasisNotice: 'Retention is calculated exclusively on the retention-eligible amount.',
    itemRetentionApplyLabel: 'Retention',
    itemTaxApplyLabel: 'Taxable',
    itemTaxExemptTag: 'Tax-Exempt',
    lineItemsTotalLabel: 'Line Items Total (Gross Amount)',
    grossAutoCalculatedHint: 'Auto-calculated from line item amounts (manual entry not required).',
    taxableAmountLabel: 'Taxable Amount',
    taxExemptAmountLabel: 'Tax-Exempt Amount',
    mainParticularsAmountLabel: 'Main Particulars Amount (LKR)',

    sectionFinancials: '4. Financial Calculations, Taxes & Retention',
    grossAmountLkr: 'Gross Amount / Base Value (LKR)',
    taxBasisLabel: 'Tax Calculation Basis',
    taxBasisDirect: 'Direct Basis: SSCL (2.5%) and VAT (18%) calculated independently on Gross Amount',
    taxBasisCascading: 'Cascading Basis: SSCL (2.5%) on Gross Amount, VAT (18%) on (Gross + SSCL)',
    enableSscl: 'Apply SSCL (2.5%)',
    enableVat: 'Apply VAT (18%)',
    ssclBasisNote: 'Basis: Gross Amount × 2.5%',
    vatBasisNoteDirect: 'Basis: Gross Amount × 18%',
    vatBasisNoteCascading: 'Basis: (Gross Amount + SSCL 2.5%) × 18%',
    retentionPercentLabel: 'Retention Percentage (%)',
    retentionPercentHint: 'Enter the retention percentage manually (e.g. 10). Calculated on the total voucher amount.',
    retentionManualLabel: 'Retention Money (LKR)',
    retentionManualHint: 'Leave percentage blank only if entering a fixed manual LKR retention amount.',
    retentionAutoHint: 'Auto-calculated: Total Voucher Amount × Retention % / 100.',
    otherDeductionsLabel: 'Other Deductions (LKR)',
    otherDeductionsDescLabel: 'Other Deduction Description (e.g. Stamp Duty / Advance Recovery)',
    sinhalaTypingToggleTitle: 'Sinhala Phonetic Typing (Singlish)',
    sinhalaTypingOn: 'ON (Active)',
    sinhalaTypingOff: 'OFF (Inactive)',
    sinhalaTypingHint: 'Automatically converts Roman/English letters into Sinhala phonetic text as you type.',

    sectionReverseDetails: '5. Reverse Side, Warrant & Receipt Details',
    warrantRefLabel: 'General / Special Warrant No. & Date',
    reverseNotesLabel: 'Reverse-Side Notes / Audit Observations',
    payeeReceiptNameLabel: 'Payee Name (For Receipt Acknowledgement)',
    stampDutyNoteLabel: 'Stamp Duty Note',

    summaryTitle: 'Financial Breakdown & Sinhala Words',
    summaryGross: 'Gross Amount',
    summarySscl: 'SSCL (2.5%)',
    summaryVat: 'VAT (18%)',
    summaryTotalAmount: 'Total Amount',
    summaryRetention: 'Retention Money',
    summaryOtherDeductions: 'Other Deductions',
    summaryNetPayable: 'Net Payable Amount',
    summarySinhalaWords: 'Final Payable in Sinhala Words',
    summaryEnglishWords: 'Final Payable in English Words',
    disabledLabel: 'Disabled',

    previewTitle: 'General 35 A4 Print Preview',
    viewBothSides: 'Both Sides (Front + Reverse)',
    viewFrontOnly: 'Front Side Only',
    viewReverseOnly: 'Reverse Side Only',
    printA4Btn: 'Print A4',
    exportPdfBtn: 'Download PDF',
    exportingPdf: 'Generating PDF...',
    frontSideLabel: 'Front Side (ඉදිරිපස පිටුව)',
    reverseSideLabel: 'Reverse Side (පිටුපස පිටුව)',
    backToEditor: 'Back to Editor',
    previewVerifyNotice:
      'Official Sri Lankan Government Form General 35 (H-022255 / 2004-10) front and reverse pages are used directly as the A4 print template. To print data onto pre-printed official stationery, disable form borders in Layout Config.',
    downloadOfficialPdf: 'Blank Form PDF (H-022255)',
    taxDisplayModeLabel: 'Tax Print Format',
    taxDisplayPerItem: 'Taxes per Item',
    taxDisplaySummaryTotal: 'Total Taxes',
    ssclSummaryTotalLabel: 'SSCL 2.5% (Total)',
    vatSummaryTotalLabel: 'VAT 18% (Total)',

    configTitle: 'General 35 Layout Configuration',
    configSubtitle: 'Configure council headers, form borders, margins, certifications, and signature blocks to match your official General 35 stationery.',
    saveConfigBtn: 'Save Configuration',
    resetConfigBtn: 'Reset to Default',
    configSavedToast: 'Layout configuration saved.',
    configHeaderSection: 'Council Header & Form Code',
    configPrintStyleSection: 'Print Language, Font & Page Margins',
    configFrontSection: 'Front Side Configuration',
    configReverseSection: 'Reverse Side Configuration',
    formCodeSiLabel: 'Form Code (Sinhala)',
    formCodeEnLabel: 'Form Code (English)',
    councilNameSiLabel: 'Council Name (Sinhala)',
    councilNameEnLabel: 'Council Name (English)',
    departmentSiLabel: 'Default Department (Sinhala)',
    departmentEnLabel: 'Default Department (English)',
    printLangLabel: 'Print Form Language',
    printLangSi: 'Sinhala Only',
    printLangEn: 'English Only',
    printLangBilingual: 'Bilingual (Sinhala + English)',
    printFontLabel: 'Print Font Family',
    printFontSerif: 'Noto Serif Sinhala (Official Document)',
    printFontSans: 'Noto Sans Sinhala (Clean Modern)',
    showBordersLabel: 'Show Grid Borders & Frames (Disable when printing onto pre-printed forms)',
    marginsLabel: 'Page Margins (mm) — Top / Bottom / Sides',
    frontHeadingSiLabel: 'Front Main Heading (Sinhala)',
    frontHeadingEnLabel: 'Front Main Heading (English)',
    frontCertSiLabel: 'Front Certification Statement (Sinhala)',
    frontCertEnLabel: 'Front Certification Statement (English)',
    reverseHeadingSiLabel: 'Reverse Main Heading (Sinhala)',
    reverseHeadingEnLabel: 'Reverse Main Heading (English)',
    reverseCertSiLabel: 'Reverse Certification Statement (Sinhala)',
    reverseCertEnLabel: 'Reverse Certification Statement (English)',
    signatureBlocksLabel: 'Signature Blocks & Designations',
    reverseSectionsToggleLabel: 'Reverse Side Sections Visibility',
    toggleFrrNotice: 'F.R.R. 135-140 Statutory Notice & Expenditure Certification',
    togglePayeeReceipt: "Receiver's Acknowledgment, Witnesses & Stamp Block",
    toggleTaxSchedule: 'Tax & Retention Computation Schedule',
    toggleVoteSummary: 'Vote Ledger & Paying Officer Record Block',

    tabHeads: 'වැය ශීර්ෂ කළමනාකරණය · Expenditure Heads',
    tabAllocations: 'Annual Budget Allocation',
    tabContracts: 'ගිවිසුම්ගත වැඩ සහ වෙන්කර ඇති මුදල් · Contracts',
    tabTransfers: 'වැය ශීර්ෂ අතර මුදල් මාරු කිරීම · Transfers',
    tabSummary: 'Budget Summary & Reports',

    headsSectionTitle: 'වැය ශීර්ෂ කළමනාකරණය (Expenditure Head Management)',
    headsSectionSubtitle: 'Manually enter and manage main and sub-expenditure head codes and names from the official printed expenditure-head book.',
    addHeadTitle: 'Add Expenditure Head',
    editHeadTitle: 'Edit Expenditure Head',
    headCodeLabel: 'Expenditure Head Code / Number',
    headNameLabel: 'Expenditure Head Name',
    parentHeadLabel: 'Parent Expenditure Head (Select only for a Sub-Head)',
    noParentHead: 'Main Expenditure Head (Top Level)',
    headNotesLabel: 'Notes / Reference (Optional)',
    saveHeadBtn: 'Save Expenditure Head',
    cancelEditBtn: 'Cancel Edit',
    headSearchPlaceholder: 'Search by expenditure head code or name...',
    showInactiveHeads: 'Show deactivated heads',
    activeStatusLabel: 'Active',
    inactiveStatusLabel: 'Deactivated',
    deactivateHeadBtn: 'Deactivate',
    reactivateHeadBtn: 'Reactivate',
    emptyHeadsTitle: 'No expenditure heads added yet',
    emptyHeadsDesc: 'Enter your official expenditure head codes and names manually from the printed expenditure-head book using the form above.',
    subHeadLabel: 'Sub-Head',
    duplicateCodeError: 'An expenditure head with this code already exists.',
    circularParentError: 'An expenditure head cannot be assigned under itself or its own sub-head.',
    headSavedToast: 'Expenditure head saved.',

    allocationsSectionTitle: 'Annual Budget Allocation',
    allocationsSectionSubtitle: 'Set initial annual allocations and add supplementary/additional funds strictly separated by financial year.',
    financialYearLabel: 'Financial Year',
    selectHeadLabel: 'Select Expenditure Head',
    selectHeadPlaceholder: 'Select an expenditure head...',
    initialAllocationLabel: 'Initial Annual Allocation (LKR)',
    saveInitialAllocBtn: 'Save Initial Allocation',
    allocationSavedToast: 'Initial annual allocation saved.',
    additionalFundsTitle: 'Add Additional Funds',
    additionalAmountLabel: 'Additional Amount (LKR)',
    additionalDateLabel: 'Date',
    additionalDescLabel: 'Description / Council Resolution Ref',
    addAdditionalFundsBtn: 'Add Additional Funds',
    additionalFundsToast: 'Additional funds recorded.',
    totalAvailableLabel: 'Total Available Allocation',
    currentBalanceLabel: 'Current Remaining Balance',
    negativeBalanceTag: 'Negative Balance',
    insufficientBalanceWarning: 'Notice: Balance is zero or negative. You may still proceed.',

    transfersSectionTitle: 'වැය ශීර්ෂ අතර මුදල් මාරු කිරීම (Inter-Head Fund Transfers)',
    transfersSectionSubtitle: 'Transfer funds between expenditure heads within a financial year. All transfer records are stored permanently.',
    fromHeadLabel: 'Source Expenditure Head (From)',
    toHeadLabel: 'Destination Expenditure Head (To)',
    transferAmountLabel: 'Transfer Amount (LKR)',
    transferDateLabel: 'Transfer Date',
    transferDescLabel: 'Reason / Description',
    saveTransferBtn: 'Save Transfer',
    transferSavedToast: 'Fund transfer recorded permanently.',
    sameHeadTransferError: 'Source and destination expenditure heads must be different.',
    transferInsufficientNotice: 'Notice: Source expenditure head has insufficient funds and will show a negative balance. You may still proceed.',
    transferHistoryTitle: 'Permanent Fund Transfer History',
    noTransfersText: 'No fund transfers recorded for this financial year.',

    summarySectionTitle: 'Annual Budget Summary & Reports',
    summarySectionSubtitle: 'Financial-year summary of allocations, paid expenditure, contracted commitments, and freely available balances.',
    printBudgetReportBtn: 'Print Budget Summary',
    printTxReportBtn: 'Print Transaction History',
    printContractsReportBtn: 'Print Contract Report',
    colHeadCode: 'Code',
    colHeadName: 'Expenditure Head Name',
    colInitialAlloc: 'Initial Allocation',
    colAdditionalFunds: 'Additional Funds',
    colTransferIn: 'Transferred In',
    colTransferOut: 'Transferred Out',
    colTotalAvailable: 'Total Available',
    colPaidExpenditure: 'Paid Expenditure',
    colRemainingBalance: 'Allocation Balance',
    colTotalContracted: 'Total Contracted',
    colUnpaidCommitted: 'Unpaid Committed',
    colFreeAvailable: 'Free Available',
    totalsRowLabel: 'Totals',
    txHistoryTitle: 'Detailed Budget Transaction History (Permanent Ledger)',
    txFilterAllTypes: 'All Transaction Types',
    txTypeInitial: 'Initial Allocation',
    txTypeAdditional: 'Additional Funds',
    txTypeTransferIn: 'Transfer In',
    txTypeTransferOut: 'Transfer Out',
    txTypeVoucherPay: 'Voucher Payment',
    txTypeVoucherRev: 'Voucher Reversal',
    noTransactionsText: 'No transactions found for the selected filters.',
    showAllHeadsLabel: 'Include deactivated heads',

    contractsSectionTitle: 'ගිවිසුම්ගත වැඩ සහ වෙන්කර ඇති මුදල් (Contracted Projects & Committed Budget)',
    contractsSectionSubtitle: 'Register contracted projects to reserve committed amounts, reduce commitments as vouchers are paid, and track freely available balance for new projects.',
    registerContractTitle: 'Register Contracted Project',
    editContractTitle: 'Edit Contracted Project',
    contractProjectNumberLabel: 'Project Number / Reference',
    contractProjectNameLabel: 'Project Name',
    contractContractorLabel: 'Contractor / Institution Name',
    contractAmountLabel: 'Contract Amount (LKR)',
    contractDateLabel: 'Contract Date',
    contractStatusLabel: 'Contract Status',
    contractStatusActive: 'Active',
    contractStatusCompleted: 'Completed',
    contractStatusCancelled: 'Cancelled',
    contractDescLabel: 'Description / Notes',
    adjustmentDateLabel: 'Adjustment / Cancellation Date',
    adjustmentReasonLabel: 'Reason for Change / Cancellation',
    saveContractBtn: 'Save Contracted Project',
    cancelContractBtn: 'Cancel Project',
    contractSavedToast: 'Contracted project saved.',
    contractCancelledToast: 'Project cancelled and remaining unpaid commitment released.',
    contractCancelPrompt: 'Cancel this contract and release its remaining unpaid commitment?',
    confirmCancelContractBtn: 'Yes, Cancel & Release',
    emptyContractsText: 'No contracted projects registered for this financial year.',
    contractPaidCol: 'Paid (Vouchers)',
    contractUnpaidCol: 'Unpaid Commitment',
    freeAvailableLabel: 'Freely Available Balance',
    contractedPaidLabel: 'Already Paid (Contracts)',
    unpaidCommitmentsLabel: 'Remaining Unpaid Commitments',
    negativeFreeBalanceWarning: 'Notice: Freely available balance is zero or negative. Registering contracts and recording payments remain fully permitted.',
    contractHistoryTitle: 'Contract Adjustment & Cancellation History',
    noContractHistoryText: 'No contract adjustment history recorded for this financial year.',
    contractActionRegistered: 'Registered',
    contractActionIncreased: 'Amount Increased',
    contractActionDecreased: 'Amount Reduced (Released)',
    contractActionCancelled: 'Cancelled (Released)',
    contractActionReactivated: 'Reactivated',
    contractActionUpdated: 'Details Updated',
    projectContractsReportTitle: 'Project-Wise Contracted Commitments Report',

    linkedExpHeadLabel: 'Linked Expenditure Head (Budget Control)',
    noExpHeadSelected: 'Not linked to an expenditure head (manual vote text only)',
    linkedContractLabel: 'Linked Contracted Project (Optional)',
    noContractLinked: 'Not linked to a contracted project (Uncommitted expenditure)',
    contractRemainingAfterPayLabel: 'Contract Unpaid Commitment',
    financialYearVoucherLabel: 'Budget Financial Year',
    paymentStatusLabel: 'Voucher Payment Status',
    statusDraft: 'Draft (No budget deduction)',
    statusPaid: 'Paid (Deducted from budget)',
    statusCancelled: 'Cancelled / Reversed (Balance restored)',
    draftNoDeductionHint: 'Draft vouchers do not deduct from the expenditure head balance.',
    paidDeductionHint: 'Marking Paid deducts the full voucher total once (editing or reopening never double-deducts).',
    cancelledRestoredHint: 'Cancelling/reversing restores the previously deducted amount and keeps history.',
    voucherBudgetImpactTitle: 'Expenditure Head Budget Impact',
    voucherAmountToDeductLabel: 'Voucher Amount to Deduct',
    projectedBalanceLabel: 'Projected Remaining Balance',
    insufficientVoucherProceedNote: 'Insufficient remaining funds (negative balance). Saving and recording payment remain fully permitted.',
    saveAndMarkPaidBtn: 'Save & Record as Paid',
    cancelReversePaymentBtn: 'Cancel / Reverse Payment',
    filterAllStatuses: 'All Statuses',

    additionalWithholdingsTitle: 'Page 2 Additional Withholdings & Deductions',
    additionalWithholdingsHint: 'Add any number of additional withholdings (damage recovery, fines, other deductions). Percentages are always calculated from the original full voucher amount.',
    addWithholdingBtn: '+ Add Withholding Entry',
    withholdingReasonLabel: 'Description / Reason',
    withholdingReasonPlaceholder: 'e.g. Damage recovery / Fine / Other deduction',
    withholdingMethodLabel: 'Calculation Method',
    methodPercentage: 'Percentage (%) of Full Voucher Amount',
    methodFixed: 'Fixed Amount (Rs.)',
    withholdingValueLabel: 'Value',
    withholdingCalculatedLabel: 'Calculated Amount (LKR)',
    paymentDistributionBalanceWarning: 'Warning: Net payable, retention, and additional withholdings do not reconcile to the original full voucher amount.',

    authTitle: 'Authorized Sign In',
    authSubtitle: 'Anuradhapura Municipal Council · Public 35 Voucher Management System',
    authUsernameLabel: 'Username',
    authUsernamePlaceholder: 'samantha',
    authPasswordLabel: 'Password',
    authPasswordPlaceholder: 'Enter your password',
    authSignInBtn: 'Sign In',
    authSigningIn: 'Verifying...',
    authSignOutBtn: 'Sign Out',
    authSignedInAs: 'Signed in as',
    authErrorInvalidUsername: 'Access is restricted strictly to the authorized username (samantha).',
    authErrorEmptyPassword: 'Please enter your password.',
    authErrorInvalidCredentials: 'Incorrect username or password. Please verify and try again.',
    authErrorUnauthorizedUid: 'This account does not match the authorized single-user UID.',
    authErrorGeneric: 'Sign-in failed. Please verify your network connection and Firebase configuration.',
    authPendingUidTitle: 'UID Required to Lock Security Rules',
    authPendingUidDesc: 'You have authenticated successfully. Copy your Firebase User UID below and paste it into the chat so database security rules can be locked strictly to your account.',
    authYourUidLabel: 'Your Firebase User UID',
    authCopyUidBtn: 'Copy UID',
    authUidCopied: 'Copied',

    migrationPanelTitle: 'Cloud Data Migration',
    migrationPanelSubtitle: 'Download a full JSON backup of your browser records and safely initialize or migrate records into Cloud Firestore for multi-computer access.',
    migrationLocalBackupNotice: 'Important: Your existing browser localStorage records are never deleted or cleared and remain intact as a local backup.',
    migrationCatVouchers: 'Payment Vouchers',
    migrationCatLayout: 'Layout Configuration',
    migrationCatHeads: 'Expenditure Heads',
    migrationCatAllocations: 'Annual Allocations',
    migrationCatTransactions: 'Budget Transactions',
    migrationCatContracts: 'Contracted Projects',
    migrationCatContractHistory: 'Contract History',
    migrationBeforeCountCol: 'Before (Local)',
    migrationAfterCountCol: 'After (Cloud)',
    migrationMissingCol: 'Missing IDs',
    migrationIntegrityCol: 'Content Match',
    migrationDownloadBackupBtn: '1. Download Full JSON Backup',
    migrationBackupDownloadedTag: 'JSON backup downloaded',
    migrationStartBtn: 'Start Migration',
    migrationResumeBtn: 'Resume Remaining Migration',
    migrationVerifyBtn: 'Verify Cloud Records',
    migrationInProgressText: 'Uploading records in safe batches to Cloud Firestore...',
    migrationBatchProgressLabel: 'Batch Progress',
    migrationVerifySuccessBanner: 'Verification passed: Cloud Firestore collections are initialized and all record counts, IDs, and contents match with 0 sample vouchers created.',
    migrationVerifyWarningBanner: 'Some local records are still missing or differ in Cloud Firestore. Click Resume Remaining Migration.',
    migrationLocalPreservedConfirmed: 'Original browser localStorage backup verified untouched.',
    migrationDismissBtn: 'Close',
    migrationOpenTriggerBtn: 'Cloud Data Migration',
    migrationStatusLabel: 'Migration Status',
    migrationStatusReady: 'Ready',
    migrationStatusInProgress: 'In Progress...',
    migrationStatusCompleted: 'Completed & Verified',
    migrationStatusInterrupted: 'Interrupted — Ready to Resume',
    migrationEmptyReadyDesc: '0 local records pending migration. Clicking Start Migration safely initializes and verifies your empty Cloud Firestore collections without creating any sample vouchers.',
    migrationExcludedDemoNotice: 'Sample/demo vouchers excluded from migration; localStorage remains untouched.',
    migrationVerifiedAtLabel: 'Last Verified',
    migrationPersistedRestoredNote: 'Verified migration completion is permanently stored in Cloud Firestore and persists across page reloads, sign-outs, and other computers.',
  },
};
