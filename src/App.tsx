import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { BudgetManagementWorkspace } from './components/BudgetManagementWorkspace';
import { CloudMigrationBanner } from './components/CloudMigrationBanner';
import { General35PrintPreview } from './components/General35PrintPreview';
import { LayoutConfigurator } from './components/LayoutConfigurator';
import { LoginScreen } from './components/LoginScreen';
import { TopBar } from './components/TopBar';
import { VoucherEditor } from './components/VoucherEditor';
import { VoucherRegistry } from './components/VoucherRegistry';
import {
  AUTHORIZED_AUTH_EMAIL,
  AUTHORIZED_UID,
  AUTHORIZED_USERNAME,
  OFFICER_AUTH_EMAIL,
  OFFICER_UID,
  PUBLIC_AUTH_EMAIL,
  PUBLIC_UID,
  PUBLIC_USERNAME,
  UserRole,
} from './config/authConfig';
import { DEFAULT_LAYOUT_CONFIG } from './data/demoVouchers';
import { auth, ensureFirestoreNetwork } from './firebase';
import { translations } from './i18n/translations';
import { SaveContractInput } from './services/budgetRepository';
import { firestoreAgreementRepository } from './services/firestoreAgreementRepository';
import { firestoreBudgetRepository } from './services/firestoreBudgetRepository';
import { firestoreVoucherRepository } from './services/firestoreVoucherRepository';
import {
  CloudMigrationMetadata,
  getCloudMigrationMetadata,
  inspectLocalStorageBackup,
  MigrationInspectionResult,
} from './services/migrationService';
import { AgreementAmendment, AgreementRecord } from './types/agreement';
import { BudgetLedgerSnapshot, FundTransferInput } from './types/budget';
import { UnifiedPmsState } from './types/unifiedPms';
import { AppView, General35LayoutConfig, Language, VoucherRecord } from './types/voucher';
import { validateVoucherAgreementConsistency } from './utils/agreementVoucherIntegration';
import { calculateVoucherFinancials } from './utils/currency';
import { resolveApplicableTaxRates } from './utils/taxRates';
import { createInitialUnifiedPmsState, dmsAdapter } from './services/dmsAdapter';
import { OfficerPasswordModal } from './components/OfficerPasswordModal';
import { CompleteArchiveBackupModal } from './components/CompleteArchiveBackupModal';
import { AgreementWorkspace } from './components/agreements/AgreementWorkspace';
import { UnifiedDashboard } from './components/pms/UnifiedDashboard';
import { ProjectFoldersWorkspace } from './components/pms/ProjectFoldersWorkspace';
import { WeeklySaturdayReports } from './components/pms/WeeklySaturdayReports';
import { UnifiedReportsWorkspace } from './components/pms/UnifiedReportsWorkspace';
import { AdminSettingsWorkspace } from './components/pms/AdminSettingsWorkspace';

const EMPTY_BUDGET_SNAPSHOT: BudgetLedgerSnapshot = {
  heads: [],
  allocations: [],
  transactions: [],
  contracts: [],
  contractHistory: [],
};

function createEmptyVoucher(): VoucherRecord {
  const today = new Date().toISOString().slice(0, 10);
  const year = today.slice(0, 4);

  return {
    id: `voucher-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    isDemo: false,
    voucherNumber: '',
    voucherDate: today,
    chequeNumber: '',
    chequeDate: '',
    projectNumber: '',
    projectName: '',
    voteHead: '',
    objectCode: '',
    department: '',
    station: 'අනුරාධපුර මහා නගර සභාව',
    warrantRef: '',
    expenditureHeadId: undefined,
    contractId: undefined,
    financialYear: year,
    paymentStatus: 'draft',
    paidDate: undefined,
    contractorCategory: 'contractor_institution',
    contractorName: '',
    contractorAddress: '',
    contractorRegOrNic: '',
    contractorVatReg: '',
    paymentParticulars: '',
    lineItems: [
      {
        id: `li-${Date.now()}-1`,
        dateOrRef: '',
        description: '',
        amountInput: '',
        isNonRetainable: false,
        isTaxExempt: false,
      },
    ],
    grossAmountInput: '',
    enableSscl: false,
    enableVat: false,
    taxBasis: 'direct_on_gross',
    retentionPercentInput: '',
    retentionAmountInput: '',
    additionalWithholdings: [],
    otherDeductionsInput: '',
    otherDeductionsLabel: '',
    reverseNotes: '',
    payeeReceiptName: '',
    stampDutyNote: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function hasPendingLocalItemsToMigrate(
  inspection: MigrationInspectionResult,
  cloudVouchers: VoucherRecord[],
  cloudBudget: BudgetLedgerSnapshot
): boolean {
  if (!inspection.hasAnyLocalData) return false;
  const cloudVoucherIds = new Set(cloudVouchers.map((v) => v.id));
  const cloudHeadIds = new Set(cloudBudget.heads.map((h) => h.id));
  const cloudAllocIds = new Set(cloudBudget.allocations.map((a) => a.id));
  const cloudTxIds = new Set(cloudBudget.transactions.map((tx) => tx.id));
  const cloudContractIds = new Set(cloudBudget.contracts.map((c) => c.id));
  const cloudHistoryIds = new Set(cloudBudget.contractHistory.map((ch) => ch.id));

  const { snapshot } = inspection;
  return (
    snapshot.vouchers.some((v) => !cloudVoucherIds.has(v.id)) ||
    snapshot.budget.heads.some((h) => !cloudHeadIds.has(h.id)) ||
    snapshot.budget.allocations.some((a) => !cloudAllocIds.has(a.id)) ||
    snapshot.budget.transactions.some((tx) => !cloudTxIds.has(tx.id)) ||
    snapshot.budget.contracts.some((c) => !cloudContractIds.has(c.id)) ||
    snapshot.budget.contractHistory.some((ch) => !cloudHistoryIds.has(ch.id))
  );
}

export default function App() {
  const [lang, setLang] = useState<Language>('si');
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [activeView, setActiveView] = useState<AppView>('dashboard');
  const [vouchers, setVouchers] = useState<VoucherRecord[]>([]);
  const [agreements, setAgreements] = useState<AgreementRecord[]>([]);
  const [amendments, setAmendments] = useState<AgreementAmendment[]>([]);
  const [layoutConfig, setLayoutConfig] = useState<General35LayoutConfig>(DEFAULT_LAYOUT_CONFIG);
  const [budgetSnapshot, setBudgetSnapshot] = useState<BudgetLedgerSnapshot>(EMPTY_BUDGET_SNAPSHOT);
  const [pmsState, setPmsState] = useState<UnifiedPmsState>(() => createInitialUnifiedPmsState());
  const [pmsAdapterNotice, setPmsAdapterNotice] = useState<string | null>(null);
  const [selectedProjectFolderId, setSelectedProjectFolderId] = useState<string | null>(null);
  const [openCreateProjectModal, setOpenCreateProjectModal] = useState<boolean>(false);
  const [draftVoucher, setDraftVoucher] = useState<VoucherRecord>(() => createEmptyVoucher());
  const [isNewDraft, setIsNewDraft] = useState<boolean>(true);
  const [isLoaded, setIsLoaded] = useState<boolean>(false);
  const [cloudLoadError, setCloudLoadError] = useState<string | null>(null);
  const [retryingCloud, setRetryingCloud] = useState<boolean>(false);
  const [localInspection, setLocalInspection] = useState<MigrationInspectionResult | null>(null);
  const [migrationMetadata, setMigrationMetadata] = useState<CloudMigrationMetadata | null>(null);
  const [showMigrationBanner, setShowMigrationBanner] = useState<boolean>(false);

  const [showOfficerPasswordModal, setShowOfficerPasswordModal] = useState<boolean>(false);
  const [showCompleteBackupModal, setShowCompleteBackupModal] = useState<boolean>(false);
  const savingVoucherRef = useRef<boolean>(false);

  const t = translations[lang];

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
      setAuthReady(true);
    });
    return () => unsubscribe();
  }, []);

  const isAdmin = Boolean(
    authUser &&
      authUser.email?.toLowerCase() === AUTHORIZED_AUTH_EMAIL &&
      AUTHORIZED_UID &&
      authUser.uid === AUTHORIZED_UID
  );

  const isOfficer = Boolean(
    authUser &&
      ((authUser.email?.toLowerCase() === OFFICER_AUTH_EMAIL &&
        OFFICER_UID &&
        authUser.uid === OFFICER_UID) ||
        (authUser.email?.toLowerCase() === PUBLIC_AUTH_EMAIL &&
          PUBLIC_UID &&
          authUser.uid === PUBLIC_UID) ||
        (PUBLIC_UID && authUser.uid === PUBLIC_UID))
  );

  const isAuthorized = isAdmin || isOfficer;
  const userRole: UserRole = isOfficer ? 'officer' : 'admin';
  const signedInUsername =
    authUser?.uid === PUBLIC_UID
      ? PUBLIC_USERNAME
      : isOfficer
      ? 'officer'
      : AUTHORIZED_USERNAME;

  // Resolve officer id from directory for notifications and routing
  const currentOfficerId =
    pmsState.officers.find((o) => authUser?.uid && o.firebaseUid === authUser.uid)?.id ||
    (isOfficer ? 'off-observer' : pmsState.officers[0]?.id || 'off-admin-primary');

  // If officer attempts to navigate to editor, config, or admin settings, redirect to dashboard
  useEffect(() => {
    if (isOfficer && (activeView === 'editor' || activeView === 'config' || activeView === 'admin')) {
      setActiveView('dashboard');
    }
  }, [isOfficer, activeView]);

  useEffect(() => {
    let active = true;
    dmsAdapter
      .loadState()
      .then((loaded) => {
        if (!active) return;
        setPmsState(loaded);
        setPmsAdapterNotice(null);
      })
      .catch((err) => {
        if (!active) return;
        setPmsState(createInitialUnifiedPmsState());
        setPmsAdapterNotice(
          err instanceof Error
            ? err.message
            : 'Pre-integration DMS adapter failed to load; showing empty local state.'
        );
      });
    return () => {
      active = false;
    };
  }, []);

  const handleUpdatePmsState = useCallback((next: UnifiedPmsState) => {
    setPmsState(next);
    void dmsAdapter.saveState(next).catch((err) => {
      setPmsAdapterNotice(
        err instanceof Error ? err.message : 'Unable to save unified PMS state.'
      );
    });
  }, []);

  const loadCloudData = useCallback(async (openBannerOnLoad = false) => {
    const [
      loadedVouchers,
      loadedConfig,
      loadedBudget,
      loadedMetadata,
      loadedAgreements,
      loadedAmendments,
    ] = await Promise.all([
      firestoreVoucherRepository.listVouchers(),
      firestoreVoucherRepository.getLayoutConfig(),
      firestoreBudgetRepository.getSnapshot(),
      getCloudMigrationMetadata(),
      firestoreAgreementRepository.listAgreements(),
      firestoreAgreementRepository.listAmendments().catch(() => [] as AgreementAmendment[]),
    ]);
    const inspection = inspectLocalStorageBackup();
    setVouchers(loadedVouchers);
    setAgreements(loadedAgreements);
    setAmendments(loadedAmendments);
    setLayoutConfig(loadedConfig);
    setBudgetSnapshot(loadedBudget);
    setLocalInspection(inspection);
    setMigrationMetadata(loadedMetadata);
    setCloudLoadError(null);

    if (openBannerOnLoad) {
      const hasEmptyCloudCollections =
        loadedVouchers.length === 0 &&
        loadedBudget.heads.length === 0 &&
        loadedBudget.allocations.length === 0 &&
        loadedBudget.transactions.length === 0 &&
        loadedBudget.contracts.length === 0;

      const hasPendingLocal = hasPendingLocalItemsToMigrate(
        inspection,
        loadedVouchers,
        loadedBudget
      );
      const isMigrationPersistedComplete = loadedMetadata?.status === 'completed';

      if (hasPendingLocal || (hasEmptyCloudCollections && !isMigrationPersistedComplete)) {
        setShowMigrationBanner(true);
      }
    }

    if (!isLoaded) {
      if (loadedVouchers.length > 0) {
        setDraftVoucher(loadedVouchers[0]);
        setIsNewDraft(false);
      } else {
        setDraftVoucher(createEmptyVoucher());
        setIsNewDraft(true);
      }
    }
  }, [isLoaded]);

  useEffect(() => {
    if (!authReady) return;
    if (!isAuthorized) {
      setVouchers([]);
      setAgreements([]);
      setAmendments([]);
      setLayoutConfig(DEFAULT_LAYOUT_CONFIG);
      setBudgetSnapshot(EMPTY_BUDGET_SNAPSHOT);
      setDraftVoucher(createEmptyVoucher());
      setIsNewDraft(true);
      setLocalInspection(null);
      setMigrationMetadata(null);
      setCloudLoadError(null);
      setShowMigrationBanner(false);
      setIsLoaded(false);
      return;
    }

    let mounted = true;
    async function initCloudWorkspace() {
      try {
        setCloudLoadError(null);
        await ensureFirestoreNetwork();
        await loadCloudData(true);
      } catch (err) {
        if (mounted) {
          setCloudLoadError(
            err instanceof Error ? err.message : 'Could not connect to Cloud Firestore.'
          );
        }
      } finally {
        if (mounted) {
          setIsLoaded(true);
        }
      }
    }
    void initCloudWorkspace();
    return () => {
      mounted = false;
    };
  }, [authReady, isAuthorized, loadCloudData]);

  const handleRetryCloudLoad = useCallback(async () => {
    setRetryingCloud(true);
    setCloudLoadError(null);
    try {
      await ensureFirestoreNetwork();
      await loadCloudData(true);
    } catch (err) {
      setCloudLoadError(
        err instanceof Error ? err.message : 'Could not connect to Cloud Firestore.'
      );
    } finally {
      setRetryingCloud(false);
    }
  }, [loadCloudData]);

  const handleSignOut = useCallback(async () => {
    await signOut(auth);
  }, []);

  const handleCreateNewVoucher = useCallback(() => {
    const fresh = createEmptyVoucher();
    setDraftVoucher(fresh);
    setIsNewDraft(true);
    setActiveView('editor');
  }, []);

  const handleEditVoucher = useCallback((voucher: VoucherRecord) => {
    setDraftVoucher(voucher);
    setIsNewDraft(false);
    setActiveView('editor');
  }, []);

  const handlePreviewVoucher = useCallback((voucher: VoucherRecord) => {
    setDraftVoucher(voucher);
    setIsNewDraft(false);
    setActiveView('preview');
  }, []);

  const handleDuplicateVoucher = useCallback(async (voucher: VoucherRecord) => {
    const copy: VoucherRecord = {
      ...voucher,
      id: `voucher-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      isDemo: false,
      voucherNumber: '',
      chequeNumber: '',
      chequeDate: '',
      paymentStatus: 'draft',
      paidDate: undefined,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const saved = await firestoreVoucherRepository.saveVoucher(copy);
    const updatedList = await firestoreVoucherRepository.listVouchers();
    setVouchers(updatedList);
    setDraftVoucher(saved);
    setIsNewDraft(false);
    setActiveView('editor');
  }, []);

  const handleDeleteVoucher = useCallback(
    async (id: string) => {
      const target = vouchers.find((v) => v.id === id);
      let originalTotalCents = 0;
      let budgetReversed = false;
      if (target) {
        const targetRates = resolveApplicableTaxRates({
          voucherId: target.id,
          voucherDate: target.voucherDate,
          voucherSsclSnapshot: target.ssclRatePercent,
          voucherVatSnapshot: target.vatRatePercent,
          voucherEffectiveFrom: target.taxRateEffectiveFrom,
          voucherTaxSnapshots: pmsState.voucherTaxSnapshots,
          taxRateHistory: pmsState.taxRateHistory,
        });
        originalTotalCents = calculateVoucherFinancials(target, lang, targetRates).grossWithTaxesCents;
        const updatedBudget = await firestoreBudgetRepository.syncVoucherWithBudget(
          { ...target, paymentStatus: 'cancelled' },
          0
        );
        budgetReversed = true;
        setBudgetSnapshot(updatedBudget);
      }
      try {
        await firestoreVoucherRepository.deleteVoucher(id);
      } catch (err) {
        if (target && budgetReversed && target.paymentStatus === 'paid') {
          try {
            const restoredBudget = await firestoreBudgetRepository.syncVoucherWithBudget(
              target,
              originalTotalCents
            );
            setBudgetSnapshot(restoredBudget);
          } catch {
            // Preserve original delete error below
          }
        }
        throw new Error(
          lang === 'si'
            ? `වවුචරය මැකීමට නොහැකි විය. අයවැය ශේෂය ආපසු ප්‍රතිෂ්ඨාපනය කරන ලදී. (${err instanceof Error ? err.message : 'Error'})`
            : `Failed to delete voucher. Budget reversal was rolled back. (${err instanceof Error ? err.message : 'Error'})`
        );
      }
      const updatedList = await firestoreVoucherRepository.listVouchers();
      setVouchers(updatedList);
      if (draftVoucher.id === id) {
        if (updatedList.length > 0) {
          setDraftVoucher(updatedList[0]);
          setIsNewDraft(false);
        } else {
          setDraftVoucher(createEmptyVoucher());
          setIsNewDraft(true);
        }
      }
    },
    [draftVoucher.id, lang, pmsState.taxRateHistory, pmsState.voucherTaxSnapshots, vouchers]
  );

  const handleSaveVoucher = useCallback(
    async (voucher: VoucherRecord, goToPreview: boolean) => {
      if (savingVoucherRef.current) return;
      const cleanVoucher: VoucherRecord = {
        ...voucher,
        isDemo: false,
      };
      const consistency = validateVoucherAgreementConsistency(
        cleanVoucher,
        agreements,
        budgetSnapshot.heads,
        budgetSnapshot.contracts
      );
      if (!consistency.valid) {
        throw new Error(
          (lang === 'si' ? consistency.errorSi : consistency.errorEn) ||
            'Linked agreement expenditure head mismatch.'
        );
      }

      // Strip optional tax snapshot fields before writing to live Firestore `vouchers`
      // so existing firestore.rules `hasOnly(...)` checks continue to pass cleanly.
      const {
        ssclRatePercent: _sscl,
        vatRatePercent: _vat,
        taxRateEffectiveFrom: _eff,
        ...firestoreSafeVoucher
      } = cleanVoucher;
      void _sscl;
      void _vat;
      void _eff;

      const resolvedRates = resolveApplicableTaxRates({
        voucherId: cleanVoucher.id,
        voucherDate: cleanVoucher.voucherDate,
        voucherSsclSnapshot: cleanVoucher.ssclRatePercent,
        voucherVatSnapshot: cleanVoucher.vatRatePercent,
        voucherEffectiveFrom: cleanVoucher.taxRateEffectiveFrom,
        voucherTaxSnapshots: pmsState.voucherTaxSnapshots,
        taxRateHistory: pmsState.taxRateHistory,
      });

      savingVoucherRef.current = true;
      try {
        const saved = await firestoreVoucherRepository.saveVoucher(firestoreSafeVoucher);
        const calc = calculateVoucherFinancials(saved, lang, resolvedRates);
        const [updatedList, updatedBudget] = await Promise.all([
          firestoreVoucherRepository.listVouchers(),
          firestoreBudgetRepository.syncVoucherWithBudget(saved, calc.grossWithTaxesCents),
        ]);

        // Capture immutable tax rate snapshot in unified PMS state only if not already recorded
        if (!pmsState.voucherTaxSnapshots[saved.id]) {
          handleUpdatePmsState({
            ...pmsState,
            voucherTaxSnapshots: {
              ...pmsState.voucherTaxSnapshots,
              [saved.id]: {
                voucherId: saved.id,
                voucherDate: saved.voucherDate,
                ssclRatePercent: resolvedRates.ssclRatePercent,
                vatRatePercent: resolvedRates.vatRatePercent,
                effectiveFrom: resolvedRates.effectiveFrom,
                capturedAt: new Date().toISOString(),
              },
            },
          });
        }

        setVouchers(updatedList);
        setBudgetSnapshot(updatedBudget);
        setDraftVoucher(saved);
        setIsNewDraft(false);
        if (goToPreview) {
          setActiveView('preview');
        }
      } finally {
        savingVoucherRef.current = false;
      }
    },
    [
      agreements,
      budgetSnapshot.contracts,
      budgetSnapshot.heads,
      handleUpdatePmsState,
      lang,
      pmsState,
    ]
  );

  const handleOpenProjectFolder = useCallback((folderId: string) => {
    setSelectedProjectFolderId(folderId);
    setOpenCreateProjectModal(false);
    setActiveView('projects');
  }, []);

  const handleCreateNewProject = useCallback(() => {
    setSelectedProjectFolderId(null);
    setOpenCreateProjectModal(true);
    setActiveView('projects');
  }, []);

  const handleMarkNotificationRead = useCallback(
    (notificationId: string) => {
      handleUpdatePmsState({
        ...pmsState,
        notifications: pmsState.notifications.map((n) =>
          n.id === notificationId ? { ...n, isRead: true } : n
        ),
      });
    },
    [handleUpdatePmsState, pmsState]
  );

  const handleSaveWeeklyPercent = useCallback(
    (projectFolderId: string, saturdayDate: string, percent: number) => {
      const safePct = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
      const now = new Date().toISOString();
      const existing = pmsState.weeklySaturdayEntries.find(
        (e) => e.projectFolderId === projectFolderId && e.saturdayDate === saturdayDate
      );
      const nextEntries = existing
        ? pmsState.weeklySaturdayEntries.map((e) =>
            e.id === existing.id
              ? { ...e, completionPercent: safePct, enteredBy: signedInUsername, updatedAt: now }
              : e
          )
        : [
            ...pmsState.weeklySaturdayEntries,
            {
              id: `wk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              projectFolderId,
              saturdayDate,
              completionPercent: safePct,
              enteredBy: signedInUsername,
              updatedAt: now,
            },
          ];
      const nextFolders = pmsState.projectFolders.map((f) =>
        f.id === projectFolderId
          ? { ...f, physicalProgressPercent: safePct, updatedAt: now }
          : f
      );
      handleUpdatePmsState({
        ...pmsState,
        weeklySaturdayEntries: nextEntries,
        projectFolders: nextFolders,
      });
    },
    [handleUpdatePmsState, pmsState, signedInUsername]
  );

  const handleSaveManualFinancialTotal = useCallback(
    (projectFolderId: string, totalCents: number) => {
      const now = new Date().toISOString();
      handleUpdatePmsState({
        ...pmsState,
        projectFolders: pmsState.projectFolders.map((f) =>
          f.id === projectFolderId
            ? { ...f, manualFinancialProgressTotalCents: Math.max(0, totalCents), updatedAt: now }
            : f
        ),
      });
    },
    [handleUpdatePmsState, pmsState]
  );

  const handleRestoreDemoData = useCallback(async () => {
    const updated = await firestoreVoucherRepository.restoreDemoData();
    setVouchers(updated);
  }, []);

  const handleClearDemoData = useCallback(async () => {
    const updated = await firestoreVoucherRepository.clearDemoData();
    setVouchers(updated);
    if (draftVoucher.isDemo) {
      if (updated.length > 0) {
        setDraftVoucher(updated[0]);
        setIsNewDraft(false);
      } else {
        setDraftVoucher(createEmptyVoucher());
        setIsNewDraft(true);
      }
    }
  }, [draftVoucher.isDemo]);

  const handleSaveConfig = useCallback(async (config: General35LayoutConfig) => {
    const saved = await firestoreVoucherRepository.saveLayoutConfig(config);
    setLayoutConfig(saved);
  }, []);

  const handleResetConfig = useCallback(async () => {
    const reset = await firestoreVoucherRepository.resetLayoutConfig();
    setLayoutConfig(reset);
  }, []);

  const handleSaveHead = useCallback(
    async (input: {
      id?: string;
      code: string;
      name: string;
      parentHeadId?: string | null;
      notes?: string;
    }) => {
      const next = await firestoreBudgetRepository.saveExpenditureHead(input);
      setBudgetSnapshot(next);
    },
    []
  );

  const handleToggleHeadActive = useCallback(async (headId: string, isActive: boolean) => {
    const next = await firestoreBudgetRepository.toggleExpenditureHeadActive(headId, isActive);
    setBudgetSnapshot(next);
  }, []);

  const handleSetInitialAllocation = useCallback(
    async (financialYear: string, headId: string, amountCents: number) => {
      const next = await firestoreBudgetRepository.setInitialAllocation(
        financialYear,
        headId,
        amountCents
      );
      setBudgetSnapshot(next);
    },
    []
  );

  const handleAddAdditionalFunds = useCallback(
    async (
      financialYear: string,
      headId: string,
      amountCents: number,
      date: string,
      description: string
    ) => {
      const next = await firestoreBudgetRepository.addAdditionalFunds(
        financialYear,
        headId,
        amountCents,
        date,
        description
      );
      setBudgetSnapshot(next);
    },
    []
  );

  const handleSaveContract = useCallback(async (input: SaveContractInput) => {
    const next = await firestoreBudgetRepository.saveContract(input);
    setBudgetSnapshot(next);
  }, []);

  const handleCancelContract = useCallback(
    async (contractId: string, date: string, reason: string) => {
      const next = await firestoreBudgetRepository.cancelContract(contractId, date, reason);
      setBudgetSnapshot(next);
    },
    []
  );

  const handleTransferFunds = useCallback(async (input: FundTransferInput) => {
    const next = await firestoreBudgetRepository.transferFunds(input);
    setBudgetSnapshot(next);
  }, []);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-sm font-medium text-slate-600">
          {t.councilFull} · {t.appName}...
        </div>
      </div>
    );
  }

  if (!isAuthorized) {
    const isPendingUid = Boolean(
      authUser &&
        authUser.email?.toLowerCase() === AUTHORIZED_AUTH_EMAIL &&
        !AUTHORIZED_UID
    );
    const isUnauthorized = Boolean(authUser && !isPendingUid);

    return (
      <LoginScreen
        lang={lang}
        onLanguageChange={setLang}
        t={t}
        pendingUidUser={isPendingUid ? authUser : null}
        unauthorizedUser={isUnauthorized ? authUser : null}
        onSignOut={handleSignOut}
      />
    );
  }

  if (!isLoaded) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-sm font-medium text-slate-600">
          {t.councilFull} · {t.appName}...
        </div>
      </div>
    );
  }

  if (cloudLoadError) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-sm">
          <h1 className="text-base font-bold text-[#0F2942]">
            {t.councilFull} · Cloud Firestore Connection Notice
          </h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            {lang === 'si'
              ? 'Cloud Firestore දත්ත ගබඩාවට සම්බන්ධ වීමට නොහැකි විය. අන්තර්ජාල සබඳතාව පරීක්ෂා කර නැවත උත්සාහ කරන්න. ඔබගේ දත්ත සහ localStorage උපස්ථය ආරක්ෂිතව පවතී.'
              : 'Unable to reach Cloud Firestore. Please verify your internet connection and retry. Your cloud records and localStorage backup remain untouched.'}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={retryingCloud}
              onClick={() => void handleRetryCloudLoad()}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163a5c] disabled:opacity-60"
            >
              {retryingCloud
                ? lang === 'si'
                  ? 'සම්බන්ධ වෙමින් පවතී...'
                  : 'Reconnecting...'
                : lang === 'si'
                  ? 'නැවත සම්බන්ධ වන්න / Retry'
                  : 'Retry Connection'}
            </button>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200"
            >
              {t.authSignOutBtn}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 print:min-h-0 print:bg-white">
      <TopBar
        activeView={activeView}
        onNavigate={setActiveView}
        onNewVoucher={handleCreateNewVoucher}
        lang={lang}
        onLanguageChange={setLang}
        t={t}
        activeVoucherNumber={draftVoucher.voucherNumber}
        signedInUsername={signedInUsername}
        userRole={userRole}
        onSignOut={() => void handleSignOut()}
        showMigrationTrigger={Boolean(localInspection) && !isOfficer}
        onOpenMigration={() => setShowMigrationBanner(true)}
        showCompleteBackupTrigger={isAdmin && !isOfficer}
        onOpenCompleteBackup={() => setShowCompleteBackupModal(true)}
        onOpenOfficerPasswordModal={() => setShowOfficerPasswordModal(true)}
      />

      {showMigrationBanner && localInspection && !isOfficer && (
        <CloudMigrationBanner
          isOpen={showMigrationBanner}
          inspection={localInspection}
          persistedMetadata={migrationMetadata}
          hasPendingLocalItems={hasPendingLocalItemsToMigrate(
            localInspection,
            vouchers,
            budgetSnapshot
          )}
          t={t}
          onMigrationComplete={() => loadCloudData(false)}
          onDismiss={() => setShowMigrationBanner(false)}
        />
      )}

      {pmsAdapterNotice && (
        <div className="no-print max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-3">
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
            {pmsAdapterNotice}
          </div>
        </div>
      )}

      {activeView === 'dashboard' && (
        <UnifiedDashboard
          lang={lang}
          isOfficer={isOfficer}
          vouchers={vouchers}
          agreements={agreements}
          amendments={amendments}
          budgetSnapshot={budgetSnapshot}
          pmsState={pmsState}
          currentOfficerId={currentOfficerId}
          onNavigate={setActiveView}
          onOpenProjectFolder={handleOpenProjectFolder}
          onCreateNewProject={handleCreateNewProject}
          onCreateNewVoucher={handleCreateNewVoucher}
          onMarkNotificationRead={handleMarkNotificationRead}
        />
      )}

      {activeView === 'projects' && (
        <ProjectFoldersWorkspace
          lang={lang}
          isOfficer={isOfficer}
          pmsState={pmsState}
          agreements={agreements}
          vouchers={vouchers}
          budgetSnapshot={budgetSnapshot}
          selectedFolderId={selectedProjectFolderId}
          openCreateModalOnMount={openCreateProjectModal}
          currentOfficerId={currentOfficerId}
          currentUserLabel={signedInUsername}
          onSelectFolder={setSelectedProjectFolderId}
          onClearCreateModalFlag={() => setOpenCreateProjectModal(false)}
          onUpdatePmsState={handleUpdatePmsState}
          onNavigateModule={setActiveView}
        />
      )}

      {activeView === 'registry' && (
        <VoucherRegistry
          vouchers={vouchers}
          heads={budgetSnapshot.heads}
          lang={lang}
          t={t}
          userRole={userRole}
          onCreateNew={handleCreateNewVoucher}
          onEdit={handleEditVoucher}
          onPreview={handlePreviewVoucher}
          onDuplicate={handleDuplicateVoucher}
          onDelete={handleDeleteVoucher}
          onRestoreDemo={handleRestoreDemoData}
          onClearDemo={handleClearDemoData}
        />
      )}

      {activeView === 'editor' && !isOfficer && (
        <VoucherEditor
          voucher={draftVoucher}
          isNew={isNewDraft}
          budgetSnapshot={budgetSnapshot}
          agreements={agreements}
          lang={lang}
          t={t}
          onChange={setDraftVoucher}
          onSave={handleSaveVoucher}
        />
      )}

      {activeView === 'preview' && (
        <General35PrintPreview
          voucher={draftVoucher}
          layoutConfig={layoutConfig}
          heads={budgetSnapshot.heads}
          contracts={budgetSnapshot.contracts}
          agreements={agreements}
          lang={lang}
          t={t}
          userRole={userRole}
          onBackToEditor={() => setActiveView('editor')}
          onBackToRegistry={() => setActiveView('registry')}
        />
      )}

      {activeView === 'budget' && (
        <BudgetManagementWorkspace
          snapshot={budgetSnapshot}
          vouchers={vouchers}
          lang={lang}
          t={t}
          userRole={userRole}
          onSaveHead={handleSaveHead}
          onToggleHeadActive={handleToggleHeadActive}
          onSetInitialAllocation={handleSetInitialAllocation}
          onAddAdditionalFunds={handleAddAdditionalFunds}
          onSaveContract={handleSaveContract}
          onCancelContract={handleCancelContract}
          onTransferFunds={handleTransferFunds}
        />
      )}

      {activeView === 'config' && !isOfficer && (
        <LayoutConfigurator
          config={layoutConfig}
          t={t}
          onSave={handleSaveConfig}
          onReset={handleResetConfig}
        />
      )}

      {activeView === 'agreements' && (
        <AgreementWorkspace
          lang={lang}
          t={t}
          userRole={userRole}
          budgetSnapshot={budgetSnapshot}
          onAgreementsChange={setAgreements}
        />
      )}

      {activeView === 'weekly' && (
        <WeeklySaturdayReports
          lang={lang}
          isOfficer={isOfficer}
          pmsState={pmsState}
          currentUserLabel={signedInUsername}
          onSaveWeeklyPercent={handleSaveWeeklyPercent}
          onSaveManualFinancialTotal={handleSaveManualFinancialTotal}
        />
      )}

      {activeView === 'reports' && (
        <UnifiedReportsWorkspace
          lang={lang}
          vouchers={vouchers}
          agreements={agreements}
          amendments={amendments}
          budgetSnapshot={budgetSnapshot}
          pmsState={pmsState}
          onOpenProjectFolder={handleOpenProjectFolder}
        />
      )}

      {activeView === 'admin' && !isOfficer && (
        <AdminSettingsWorkspace
          lang={lang}
          pmsState={pmsState}
          currentUserLabel={signedInUsername}
          onUpdatePmsState={handleUpdatePmsState}
        />
      )}

      <OfficerPasswordModal
        isOpen={showOfficerPasswordModal}
        onClose={() => setShowOfficerPasswordModal(false)}
        lang={lang}
      />

      {isAdmin && !isOfficer && (
        <CompleteArchiveBackupModal
          isOpen={showCompleteBackupModal}
          onClose={() => setShowCompleteBackupModal(false)}
          lang={lang}
          userRole={userRole}
          onRestoreFinished={() => loadCloudData(false)}
        />
      )}
    </div>
  );
}
