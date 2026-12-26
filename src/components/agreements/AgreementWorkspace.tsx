import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileCheck2,
  FileSignature,
  FileText,
  FileUp,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Settings,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { UserRole } from '../../config/authConfig';
import { TranslationStrings } from '../../i18n/translations';
import {
  DEFAULT_COMMISSIONER_NAME,
  DEFAULT_COMMISSIONER_POSITION,
  firestoreAgreementRepository,
} from '../../services/firestoreAgreementRepository';
import {
  formatFileSize,
  SignedPdfMetadata,
  signedAgreementPdfService,
} from '../../services/signedAgreementPdfService';
import {
  AgreementAmendment,
  AgreementCounterState,
  AgreementRecord,
  CommissionerSettings,
  TrustedServerTime,
} from '../../types/agreement';
import { BudgetLedgerSnapshot } from '../../types/budget';
import { Language } from '../../types/voucher';
import {
  calculateAgreementDelayChargeCents,
  calculateAgreementSecurityDepositCents,
  formatEnglishDuration,
  formatSinhalaDuration,
} from '../../utils/agreementCalculations';
import { centsToDecimalInput, formatCents, parseLkrInputToCents } from '../../utils/currency';
import { sortHeadsHierarchically } from '../../utils/budgetLedger';
import { centsToSinhalaCurrencyWords } from '../../utils/sinhalaNumberToWords';
import {
  formatResolvedHeadDisplay,
  resolveHeadAndSubhead,
} from '../../utils/agreementVoucherIntegration';
import {
  AGREEMENT_FILE_PREFIX,
  findNextAvailableSequence,
  formatAgreementFileNumber,
  isDuplicateAgreementFileNumber,
  parseAgreementSequenceInput,
  parseOfficialSequenceFromFileNumber,
} from '../../utils/agreementNumbering';
import { AgreementAmendmentDocument } from './AgreementAmendmentDocument';
import { AgreementSixPageDocument } from './AgreementSixPageDocument';

interface AgreementWorkspaceProps {
  lang: Language;
  t: TranslationStrings;
  userRole: UserRole;
  budgetSnapshot: BudgetLedgerSnapshot;
  onAgreementsChange?: (agreements: AgreementRecord[]) => void;
}

export function AgreementWorkspace({
  lang,
  t: _t,
  userRole,
  budgetSnapshot,
  onAgreementsChange,
}: AgreementWorkspaceProps) {
  const isOfficer = userRole === 'officer';

  const [agreements, setAgreements] = useState<AgreementRecord[]>([]);
  const [amendments, setAmendments] = useState<AgreementAmendment[]>([]);
  const [serverTime, setServerTime] = useState<TrustedServerTime | null>(null);
  const [counterState, setCounterState] = useState<AgreementCounterState | null>(null);
  const [commissionerSettings, setCommissionerSettings] = useState<CommissionerSettings>({
    name: DEFAULT_COMMISSIONER_NAME,
    position: DEFAULT_COMMISSIONER_POSITION,
  });

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [yearFilter, setYearFilter] = useState<string>('all');
  const yearFilterInitializedRef = useRef(false);

  // Commissioner Settings modal
  const [isCommissionerModalOpen, setIsCommissionerModalOpen] = useState(false);
  const [tempCommName, setTempCommName] = useState(DEFAULT_COMMISSIONER_NAME);
  const [tempCommPos, setTempCommPos] = useState(DEFAULT_COMMISSIONER_POSITION);
  const [savingCommissioner, setSavingCommissioner] = useState(false);

  // Sequence Setup modal
  const [isSeqModalOpen, setIsSeqModalOpen] = useState(false);
  const [seqNumberInput, setSeqNumberInput] = useState('1');
  const [seqError, setSeqError] = useState<string | null>(null);
  const [savingSeq, setSavingSeq] = useState(false);

  // Amendment modal
  const [amendingAgreement, setAmendingAgreement] = useState<AgreementRecord | null>(null);
  const [amendmentDesc, setAmendmentDesc] = useState('');
  const [amendmentReason, setAmendmentReason] = useState('');
  const [revisedAmountInput, setRevisedAmountInput] = useState('');
  const [revisedCompMonths, setRevisedCompMonths] = useState<number>(0);
  const [revisedCompDays, setRevisedCompDays] = useState<number>(0);
  const [amendmentError, setAmendmentError] = useState<string | null>(null);
  const [savingAmendment, setSavingAmendment] = useState(false);

  // Document modals
  const [viewingAgreement, setViewingAgreement] = useState<AgreementRecord | null>(null);
  const [showSixPageDoc, setShowSixPageDoc] = useState<AgreementRecord | null>(null);
  const [viewingAmendmentDoc, setViewingAmendmentDoc] = useState<{
    agreement: AgreementRecord;
    amendment: AgreementAmendment;
  } | null>(null);

  // Confirmation modals (no window.confirm / window.alert)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmSignId, setConfirmSignId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  // Signed PDF tracking, upload & preview modals
  const [signedPdfMap, setSignedPdfMap] = useState<Record<string, SignedPdfMetadata>>({});
  const [uploadingPdfId, setUploadingPdfId] = useState<string | null>(null);
  const [previewingSignedPdf, setPreviewingSignedPdf] = useState<{
    agreement: AgreementRecord;
    metadata: SignedPdfMetadata;
    blobUrl: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [targetUploadAgreement, setTargetUploadAgreement] = useState<AgreementRecord | null>(null);

  // Backup Restore state & handlers
  const restoreInputRef = useRef<HTMLInputElement | null>(null);
  const [restorePreviewData, setRestorePreviewData] = useState<{
    manifest: any;
    items: any[];
  } | null>(null);
  const [restoringBusy, setRestoringBusy] = useState(false);
  const [restoreResultSummary, setRestoreResultSummary] = useState<{
    restoredCount: number;
    skippedCount: number;
    conflictCount: number;
    errors: string[];
  } | null>(null);

  const handleTriggerRestore = () => {
    if (isOfficer) return;
    if (restoreInputRef.current) {
      restoreInputRef.current.value = '';
      restoreInputRef.current.click();
    }
  };

  const handleFileSelectedForRestore = async (file: File) => {
    if (!file) return;
    try {
      setRestoringBusy(true);
      const preview = await signedAgreementPdfService.previewRestoreZip(file, agreements);
      setRestorePreviewData(preview);
      setRestoreResultSummary(null);
    } catch (err: any) {
      setActionFeedback({
        type: 'error',
        message: err?.message || 'Failed to preview backup ZIP.',
      });
    } finally {
      setRestoringBusy(false);
    }
  };

  const handleExecuteRestore = async () => {
    if (!restorePreviewData) return;
    try {
      setRestoringBusy(true);
      const result = await signedAgreementPdfService.executeRestoreZip(restorePreviewData.items);
      setRestoreResultSummary(result);
      setRestorePreviewData(null);
      await loadWorkspaceData();
      setActionFeedback({
        type: 'success',
        message: lang === 'si'
          ? `ප්‍රතිස්ථාපනය සාර්ථකයි! ප්‍රතිස්ථාපනය කළ ගොනු: ${result.restoredCount}, ගැටලු (Conflicts): ${result.conflictCount}`
          : `Restore complete! Restored: ${result.restoredCount}, Conflicts: ${result.conflictCount}`,
      });
    } catch (err: any) {
      setActionFeedback({
        type: 'error',
        message: err?.message || 'Failed to execute backup restore.',
      });
    } finally {
      setRestoringBusy(false);
    }
  };

  // Editor Modal & Form Fields
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [openingNew, setOpeningNew] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [savingAgreement, setSavingAgreement] = useState(false);

  const [linkMode, setLinkMode] = useState<'project' | 'head'>('project');
  const [selectedContractId, setSelectedContractId] = useState('');
  const [fileNumberPreview, setFileNumberPreview] = useState('');
  const [activeAgreementYear, setActiveAgreementYear] = useState('');
  const [autoSuggestedSequence, setAutoSuggestedSequence] = useState<number>(1);
  const [sequenceInput, setSequenceInput] = useState('1');
  const [agreementDate, setAgreementDate] = useState('');
  const [projectNumber, setProjectNumber] = useState('');
  const [projectName, setProjectName] = useState('');
  const [expenditureHeadId, setExpenditureHeadId] = useState('');
  const [contractorName, setContractorName] = useState('');
  const [contractorAddress, setContractorAddress] = useState('');
  const [contractAmountInput, setContractAmountInput] = useState('');

  // Periods
  const [maintenanceMonths, setMaintenanceMonths] = useState<number>(6);
  const [maintenanceDays, setMaintenanceDays] = useState<number>(0);
  const [completionMonths, setCompletionMonths] = useState<number>(4);
  const [completionDays, setCompletionDays] = useState<number>(0);

  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const loadWorkspaceData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [loadedAgreements, loadedAmendments, loadedServerTime, loadedComm, loadedPdfSummary] =
        await Promise.all([
          firestoreAgreementRepository.listAgreements(),
          firestoreAgreementRepository.listAmendments(),
          firestoreAgreementRepository.getTrustedSriLankaTime(),
          firestoreAgreementRepository.getCommissionerSettings(),
          signedAgreementPdfService.getSignedPdfsSummary(),
        ]);

      setAgreements(loadedAgreements);
      onAgreementsChange?.(loadedAgreements);
      setAmendments(loadedAmendments);
      setServerTime(loadedServerTime);
      setCommissionerSettings(loadedComm);
      setSignedPdfMap(loadedPdfSummary || {});

      if (!yearFilterInitializedRef.current) {
        setYearFilter(loadedServerTime.year);
        yearFilterInitializedRef.current = true;
      }

      if (!isOfficer) {
        const loadedCounter = await firestoreAgreementRepository.getCounterState(
          loadedServerTime.year,
          loadedAgreements
        );
        setCounterState(loadedCounter);
      } else {
        setCounterState(null);
      }
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : lang === 'si'
          ? 'ගිවිසුම් දත්ත පූරණය කිරීමේදී දෝෂයක් ඇතිවිය.'
          : 'Failed to load agreement data from Firestore.'
      );
    } finally {
      setLoading(false);
    }
  }, [isOfficer, lang, onAgreementsChange]);

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  // Group amendments by agreementId (merging any legacy embedded amendments safely)
  const amendmentsByAgreement = useMemo(() => {
    const map = new Map<string, AgreementAmendment[]>();
    const seenIds = new Set<string>();

    const addEntry = (agreementId: string, amd: AgreementAmendment) => {
      if (!amd || !amd.id || seenIds.has(amd.id)) return;
      seenIds.add(amd.id);
      const list = map.get(agreementId) || [];
      list.push(amd);
      map.set(agreementId, list);
    };

    for (const amd of amendments) {
      addEntry(amd.agreementId, amd);
    }
    for (const agr of agreements) {
      if (Array.isArray(agr.amendments)) {
        for (const legacyAmd of agr.amendments) {
          addEntry(agr.id, legacyAmd);
        }
      }
    }

    for (const [key, list] of map.entries()) {
      list.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
      map.set(key, list);
    }
    return map;
  }, [agreements, amendments]);

  const availableYears = useMemo(() => {
    const years = new Set<string>();
    if (serverTime?.year) years.add(serverTime.year);
    for (const agr of agreements) {
      if (agr.financialYear) years.add(agr.financialYear);
    }
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [agreements, serverTime]);

  const activeModalYear =
    activeAgreementYear || counterState?.year || serverTime?.year || String(new Date().getFullYear());

  const parsedNewSequence = useMemo(
    () => parseAgreementSequenceInput(sequenceInput),
    [sequenceInput]
  );

  const liveNewFileNumber = useMemo(() => {
    if (editingId) return fileNumberPreview;
    if (!parsedNewSequence || !/^[0-9]{4}$/.test(activeModalYear)) return '';
    return formatAgreementFileNumber(parsedNewSequence, activeModalYear);
  }, [activeModalYear, editingId, fileNumberPreview, parsedNewSequence]);

  const isNewFileNumberDuplicate = useMemo(() => {
    if (editingId || !liveNewFileNumber) return false;
    return isDuplicateAgreementFileNumber(liveNewFileNumber, agreements);
  }, [agreements, editingId, liveNewFileNumber]);

  const seqSettingsYear =
    counterState?.year || serverTime?.year || String(new Date().getFullYear());

  const parsedSeqModalNumber = useMemo(
    () => parseAgreementSequenceInput(seqNumberInput),
    [seqNumberInput]
  );

  const seqModalPreviewFileNumber = useMemo(() => {
    if (!parsedSeqModalNumber || !/^[0-9]{4}$/.test(seqSettingsYear)) return '';
    return formatAgreementFileNumber(parsedSeqModalNumber, seqSettingsYear);
  }, [parsedSeqModalNumber, seqSettingsYear]);

  const isSeqModalDuplicate = useMemo(() => {
    if (!seqModalPreviewFileNumber) return false;
    return isDuplicateAgreementFileNumber(seqModalPreviewFileNumber, agreements);
  }, [agreements, seqModalPreviewFileNumber]);

  const contractedProjects = budgetSnapshot.contracts || [];

  const selectableContractsForAgreement = useMemo(
    () =>
      contractedProjects.filter(
        (c) => c.status !== 'cancelled' || c.id === selectedContractId
      ),
    [contractedProjects, selectedContractId]
  );

  const selectableHeadsForAgreement = useMemo(
    () =>
      sortHeadsHierarchically(budgetSnapshot.heads).filter(
        (h) => h.isActive || h.id === expenditureHeadId
      ),
    [budgetSnapshot.heads, expenditureHeadId]
  );

  const selectedContractRecord = useMemo(
    () =>
      selectedContractId
        ? contractedProjects.find((c) => c.id === selectedContractId)
        : undefined,
    [contractedProjects, selectedContractId]
  );

  const activeAgreementHeadId =
    linkMode === 'project'
      ? selectedContractRecord?.expenditureHeadId || (selectedContractId ? expenditureHeadId : '')
      : expenditureHeadId;

  const activeAgreementHeadDisplay = useMemo(
    () =>
      activeAgreementHeadId
        ? formatResolvedHeadDisplay(budgetSnapshot.heads, activeAgreementHeadId)
        : '',
    [budgetSnapshot.heads, activeAgreementHeadId]
  );

  const filteredAgreements = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return agreements.filter((item) => {
      if (yearFilter !== 'all' && item.financialYear !== yearFilter) return false;
      const itemAmendments = amendmentsByAgreement.get(item.id) || [];
      const hasAmendments = itemAmendments.length > 0 || item.status === 'amended';

      if (statusFilter === 'amended') {
        if (!hasAmendments) return false;
      } else if (statusFilter !== 'all' && item.status !== statusFilter) {
        return false;
      }

      if (!q) return true;
      const headDisplay = formatResolvedHeadDisplay(
        budgetSnapshot.heads,
        item.expenditureHeadId
      ).toLowerCase();
      return (
        item.fileNumber.toLowerCase().includes(q) ||
        item.projectNumber.toLowerCase().includes(q) ||
        item.projectName.toLowerCase().includes(q) ||
        item.contractorName.toLowerCase().includes(q) ||
        headDisplay.includes(q)
      );
    });
  }, [agreements, amendmentsByAgreement, budgetSnapshot.heads, searchQuery, statusFilter, yearFilter]);

  // Live financial calculations inside Editor
  const editorParsedAmount = useMemo(
    () => parseLkrInputToCents(contractAmountInput),
    [contractAmountInput]
  );
  const editorSecurityDepositCents = editorParsedAmount.valid
    ? calculateAgreementSecurityDepositCents(editorParsedAmount.cents)
    : 0;
  const editorDelayChargeCents = editorParsedAmount.valid
    ? calculateAgreementDelayChargeCents(editorParsedAmount.cents)
    : 0;

  const handleOpenNew = async () => {
    if (isOfficer || openingNew) return;
    setOpeningNew(true);
    setActionFeedback(null);
    setFormError(null);
    setEditingId(null);
    setLinkMode(
      contractedProjects.some((c) => c.status !== 'cancelled') ? 'project' : 'head'
    );
    setSelectedContractId('');

    try {
      const [trusted, freshAgreements] = await Promise.all([
        firestoreAgreementRepository.getTrustedSriLankaTime(),
        firestoreAgreementRepository.listAgreements(),
      ]);
      const freshCounter = await firestoreAgreementRepository.getCounterState(
        trusted.year,
        freshAgreements
      );
      setAgreements(freshAgreements);
      onAgreementsChange?.(freshAgreements);
      setServerTime(trusted);
      setCounterState(freshCounter);
      setActiveAgreementYear(trusted.year);
      setAutoSuggestedSequence(freshCounter.nextSequence);
      setSequenceInput(String(freshCounter.nextSequence));
      setFileNumberPreview(freshCounter.nextFileNumber);
      setAgreementDate(trusted.date);
    } catch (err) {
      setActionFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Unable to fetch trusted server time and file number.',
      });
      return;
    } finally {
      setOpeningNew(false);
    }

    setProjectNumber('');
    setProjectName('');
    setExpenditureHeadId('');
    setContractorName('');
    setContractorAddress('');
    setContractAmountInput('');
    setMaintenanceMonths(6);
    setMaintenanceDays(0);
    setCompletionMonths(4);
    setCompletionDays(0);
    setNotes('');
    setIsEditorOpen(true);
  };

  const handleOpenEditDraft = (item: AgreementRecord) => {
    if (isOfficer || item.status !== 'draft') return;
    setActionFeedback(null);
    setFormError(null);
    setEditingId(item.id);
    setLinkMode(item.contractId ? 'project' : 'head');
    setSelectedContractId(item.contractId || '');
    setActiveAgreementYear(item.financialYear);
    setFileNumberPreview(item.fileNumber);
    setAgreementDate(item.agreementDate);
    setProjectNumber(item.projectNumber);
    setProjectName(item.projectName);
    setExpenditureHeadId(item.expenditureHeadId);
    setContractorName(item.contractorName);
    setContractorAddress(item.contractorAddress);
    setContractAmountInput(centsToDecimalInput(item.contractAmountCents));
    setMaintenanceMonths(item.maintenancePeriodMonths ?? 0);
    setMaintenanceDays(item.maintenancePeriodDays ?? 0);
    setCompletionMonths(item.completionPeriodMonths ?? 0);
    setCompletionDays(item.completionPeriodDays ?? 0);
    setNotes(item.notes || '');
    setIsEditorOpen(true);
  };

  const handleLinkModeChange = (nextMode: 'project' | 'head') => {
    setFormError(null);
    setLinkMode(nextMode);
    if (nextMode === 'head') {
      setSelectedContractId('');
    } else if (!selectedContractId) {
      setExpenditureHeadId('');
    }
  };

  const handleContractSelect = (cid: string) => {
    setFormError(null);
    setSelectedContractId(cid);
    if (!cid) {
      setExpenditureHeadId('');
      return;
    }
    const found = contractedProjects.find((c) => c.id === cid);
    if (found) {
      setProjectNumber(found.projectNumber);
      setProjectName(found.projectName);
      setExpenditureHeadId(found.expenditureHeadId);
      setContractorName(found.contractorName);
      setContractAmountInput(centsToDecimalInput(found.contractAmountCents));
    }
  };

  const handleSaveCommissioner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isOfficer) return;
    setSavingCommissioner(true);
    try {
      const saved = await firestoreAgreementRepository.saveCommissionerSettings({
        name: tempCommName,
        position: tempCommPos,
      });
      setCommissionerSettings(saved);
      setIsCommissionerModalOpen(false);
      setActionFeedback({
        type: 'success',
        message:
          lang === 'si'
            ? 'කොමසාරිස් සැකසුම් සුරකින ලදී (අනාගත නව ගිවිසුම් සඳහා පමණක් බලපායි).'
            : 'Commissioner settings saved (applies to future new agreements only).',
      });
    } catch (err) {
      setActionFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to save commissioner settings.',
      });
    } finally {
      setSavingCommissioner(false);
    }
  };

  const handleSaveSequenceSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isOfficer) return;
    setSeqError(null);
    const parsedNextSeq = parseAgreementSequenceInput(seqNumberInput);
    if (!parsedNextSeq) {
      setSeqError(
        lang === 'si'
          ? '1 හෝ ඊට වැඩි වලංගු පූර්ණ සංඛ්‍යාවක් ඇතුළත් කරන්න (උදා: 1 හෝ 50).'
          : 'Enter a valid whole number starting at 1 or greater (e.g., 1 or 50).'
      );
      return;
    }

    const previewNumber = formatAgreementFileNumber(parsedNextSeq, seqSettingsYear);
    if (isDuplicateAgreementFileNumber(previewNumber, agreements)) {
      setSeqError(
        lang === 'si'
          ? `ගොනු අංකය ${previewNumber} දැනටමත් භාවිතා කර ඇත. වෙනත් අංකයක් තෝරන්න.`
          : `Agreement file number ${previewNumber} already exists. Please choose an unused starting number.`
      );
      return;
    }

    setSavingSeq(true);
    try {
      const updatedCounter = await firestoreAgreementRepository.setNextSequenceNumber(parsedNextSeq);
      setCounterState(updatedCounter);
      setActiveAgreementYear(updatedCounter.year);
      setAutoSuggestedSequence(updatedCounter.nextSequence);
      setSequenceInput(String(updatedCounter.nextSequence));
      setFileNumberPreview(updatedCounter.nextFileNumber);
      setIsSeqModalOpen(false);
      setActionFeedback({
        type: 'success',
        message:
          lang === 'si'
            ? `${updatedCounter.year} වර්ෂය සඳහා මීළඟ ගිවිසුම් අනුක්‍රමික අංකය සකසන ලදී: ${updatedCounter.nextFileNumber}`
            : `Next agreement starting number updated for ${updatedCounter.year}: ${updatedCounter.nextFileNumber}`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update sequence setting.';
      setSeqError(
        msg.includes('DUPLICATE_FILE_NUMBER')
          ? lang === 'si'
            ? `මෙම අංකය (${previewNumber}) දැනටමත් භාවිතා කර ඇත. වෙනත් අංකයක් ඇතුළත් කරන්න.`
            : msg.replace(/^DUPLICATE_FILE_NUMBER:\s*/, '')
          : msg
      );
    } finally {
      setSavingSeq(false);
    }
  };

  const handleSaveAgreement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isOfficer) return;
    setFormError(null);

    if (!agreementDate.trim()) {
      setFormError(lang === 'si' ? 'අත්සන් කළ දිනය ඇතුළත් කරන්න.' : 'Enter signing date.');
      return;
    }
    if (!projectName.trim()) {
      setFormError(lang === 'si' ? 'ව්‍යාපෘති නාමය ඇතුළත් කරන්න.' : 'Enter project name.');
      return;
    }
    const existing = editingId ? agreements.find((a) => a.id === editingId) : undefined;
    const linkedContract =
      linkMode === 'project' && selectedContractId
        ? contractedProjects.find((c) => c.id === selectedContractId)
        : undefined;

    if (linkMode === 'project' && !linkedContract && !(existing?.contractId && selectedContractId === existing.contractId)) {
      setFormError(
        lang === 'si'
          ? 'කරුණාකර ලියාපදිංචි කළ ව්‍යාපෘතියක් තෝරන්න — නැතහොත් ව්‍යාපෘතිය තවම ලියාපදිංචි කර නොමැති නම් "වැය ශීර්ෂය සෘජුව තෝරන්න" විකල්පය භාවිතා කරන්න.'
          : 'Please select a registered allocated project, or switch to "Link Directly to Expenditure Head" if the project has not been registered yet.'
      );
      return;
    }

    const resolvedContractId =
      linkMode === 'project' ? linkedContract?.id || existing?.contractId : undefined;

    const resolvedExpenditureHeadId =
      linkMode === 'project'
        ? linkedContract?.expenditureHeadId || existing?.expenditureHeadId || expenditureHeadId
        : expenditureHeadId;

    const headExists = budgetSnapshot.heads.some((h) => h.id === resolvedExpenditureHeadId);
    if (!resolvedExpenditureHeadId || (!headExists && linkMode === 'head')) {
      setFormError(
        lang === 'si'
          ? 'කරුණාකර වලංගු වැය ශීර්ෂයක් තෝරන්න (වැය ශීර්ෂ නොමැති නම් පළමුව "වැය ශීර්ෂ හා අයවැය" යටතේ වැය ශීර්ෂය එක් කරන්න).'
          : 'Please select a valid existing expenditure head.'
      );
      return;
    }
    if (!contractorName.trim()) {
      setFormError(
        lang === 'si'
          ? 'කොන්ත්‍රාත්කරුගේ / සමිතියේ නම ඇතුළත් කරන්න.'
          : 'Enter contractor / society name.'
      );
      return;
    }

    const parsedCents = parseLkrInputToCents(contractAmountInput);
    if (!parsedCents.valid || parsedCents.cents <= 0) {
      setFormError(
        lang === 'si'
          ? 'වලංගු කොන්ත්‍රාත් මුදලක් ඇතුළත් කරන්න.'
          : 'Enter a valid contract amount greater than zero.'
      );
      return;
    }

    if (completionMonths + completionDays <= 0) {
      setFormError(
        lang === 'si'
          ? 'වැඩ සම්පූර්ණ කළ යුතු කාලය (මාස සහ/හෝ දින) 0 ට වඩා වැඩි විය යුතුය.'
          : 'Completion period (months and/or days) must be greater than zero.'
      );
      return;
    }

    if (maintenanceMonths + maintenanceDays <= 0) {
      setFormError(
        lang === 'si'
          ? 'නඩත්තු කාලය (මාස සහ/හෝ දින) 0 ට වඩා වැඩි විය යුතුය.'
          : 'Maintenance period (months and/or days) must be greater than zero.'
      );
      return;
    }

    setSavingAgreement(true);
    try {
      const existing = editingId ? agreements.find((a) => a.id === editingId) : undefined;
      if (existing) {
        if (existing.status !== 'draft') {
          setFormError(
            lang === 'si'
              ? 'අත්සන් කළ ගිවිසුම් සෘජුව වෙනස් කළ නොහැක. අතිරේක ගිවිසුමක් (Amendment) භාවිතා කරන්න.'
              : 'Signed agreements cannot be edited directly. Use the Amendment workflow instead.'
          );
          setSavingAgreement(false);
          return;
        }

        const updatedDraft = await firestoreAgreementRepository.updateDraftAgreement({
          ...existing,
          contractId: resolvedContractId,
          agreementDate,
          expenditureHeadId: resolvedExpenditureHeadId,
          projectNumber: projectNumber.trim(),
          projectName: projectName.trim(),
          contractorName: contractorName.trim(),
          contractorAddress: contractorAddress.trim(),
          contractAmountCents: parsedCents.cents,
          maintenancePeriodMonths: maintenanceMonths,
          maintenancePeriodDays: maintenanceDays,
          completionPeriodMonths: completionMonths,
          completionPeriodDays: completionDays,
          notes: notes.trim(),
        });

        setAgreements((prev) => {
          const next = prev.map((a) => (a.id === updatedDraft.id ? updatedDraft : a));
          onAgreementsChange?.(next);
          return next;
        });
        if (viewingAgreement?.id === updatedDraft.id) {
          setViewingAgreement(updatedDraft);
        }
        setIsEditorOpen(false);
        setActionFeedback({
          type: 'success',
          message:
            lang === 'si'
              ? `කෙටුම්පත් ගිවිසුම (${updatedDraft.fileNumber}) යාවත්කාලීන කරන ලදී.`
              : `Draft agreement (${updatedDraft.fileNumber}) updated.`,
        });
      } else {
        const parsedSeq = parseAgreementSequenceInput(sequenceInput);
        if (!parsedSeq) {
          setFormError(
            lang === 'si'
              ? 'වලංගු අනුක්‍රමික අංකයක් (1 හෝ ඊට වැඩි පූර්ණ සංඛ්‍යාවක්) ඇතුළත් කරන්න.'
              : 'Enter a valid sequence number (whole number 1 or greater).'
          );
          setSavingAgreement(false);
          return;
        }

        const candidateFileNumber = formatAgreementFileNumber(parsedSeq, activeModalYear);
        if (isDuplicateAgreementFileNumber(candidateFileNumber, agreements)) {
          setFormError(
            lang === 'si'
              ? `ගොනු අංකය ${candidateFileNumber} දැනටමත් පවතී. ද්විත්ව අංක භාවිතා කළ නොහැක.`
              : `Agreement file number ${candidateFileNumber} already exists. Duplicate numbers are not allowed.`
          );
          setSavingAgreement(false);
          return;
        }

        const created = await firestoreAgreementRepository.createAgreement(
          {
            contractId: resolvedContractId,
            agreementDate,
            expenditureHeadId: resolvedExpenditureHeadId,
            projectNumber: projectNumber.trim(),
            projectName: projectName.trim(),
            contractorName: contractorName.trim(),
            contractorAddress: contractorAddress.trim(),
            contractAmountCents: parsedCents.cents,
            maintenancePeriodMonths: maintenanceMonths,
            maintenancePeriodDays: maintenanceDays,
            completionPeriodMonths: completionMonths,
            completionPeriodDays: completionDays,
            commissionerName: commissionerSettings.name,
            commissionerPosition: commissionerSettings.position,
            notes: notes.trim(),
          },
          {
            requestedSequence: parsedSeq,
            isManualSequence: parsedSeq !== autoSuggestedSequence,
          }
        );

        const nextAgreements = [created, ...agreements];
        setAgreements(nextAgreements);
        onAgreementsChange?.(nextAgreements);

        const savedSeq =
          parseOfficialSequenceFromFileNumber(created.fileNumber, created.financialYear) ?? parsedSeq;
        let freshCounter: AgreementCounterState;
        try {
          freshCounter = await firestoreAgreementRepository.getCounterState(
            created.financialYear,
            nextAgreements
          );
        } catch {
          const fallbackNextSeq = findNextAvailableSequence(
            savedSeq + 1,
            created.financialYear,
            nextAgreements
          );
          freshCounter = {
            year: created.financialYear,
            lastSequence: savedSeq,
            lastFileNumber: created.fileNumber,
            initialSetupDone: true,
            nextSequence: fallbackNextSeq,
            nextFileNumber: formatAgreementFileNumber(fallbackNextSeq, created.financialYear),
          };
        }

        setCounterState(freshCounter);
        setActiveAgreementYear(freshCounter.year);
        setAutoSuggestedSequence(freshCounter.nextSequence);
        setSequenceInput(String(freshCounter.nextSequence));
        setFileNumberPreview(freshCounter.nextFileNumber);
        setIsEditorOpen(false);
        setActionFeedback({
          type: 'success',
          message:
            lang === 'si'
              ? `නව ගිවිසුම ${created.fileNumber} ලෙස ආරක්ෂිතව සුරකින ලදී.`
              : `New agreement saved with file number ${created.fileNumber}.`,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save agreement.';
      setFormError(
        msg.includes('DUPLICATE_FILE_NUMBER')
          ? lang === 'si'
            ? 'මෙම ගොනු අංකය දැනටමත් වෙනත් ගිවිසුමක් සඳහා භාවිතා කර ඇත. කරුණාකර වෙනත් අනුක්‍රමික අංකයක් තෝරන්න.'
            : msg.replace(/^DUPLICATE_FILE_NUMBER:\s*/, '')
          : msg
      );
    } finally {
      setSavingAgreement(false);
    }
  };

  const triggerFileInput = (agreement: AgreementRecord) => {
    if (isOfficer) return;
    setTargetUploadAgreement(agreement);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleUploadSignedPdf = async (agreement: AgreementRecord, file: File) => {
    if (isOfficer || !file) return;

    const isPdf =
      file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      setActionFeedback({
        type: 'error',
        message:
          lang === 'si'
            ? 'කරුණාකර වලංගු PDF (.pdf) ගොනුවක් පමණක් තෝරන්න.'
            : 'Please select a valid PDF (.pdf) document.',
      });
      return;
    }

    setUploadingPdfId(agreement.id);
    try {
      const meta = await signedAgreementPdfService.uploadSignedPdf(agreement.id, file);
      setSignedPdfMap((prev) => ({ ...prev, [agreement.id]: meta }));
      setActionFeedback({
        type: 'success',
        message:
          lang === 'si'
            ? `අත්සන් කළ PDF ගොනුව (${meta.fileName}) සාර්ථකව උඩුගත කරන ලදී. දැන් ඔබට ගිවිසුම "Signed" ලෙස තහවුරු කළ හැක.`
            : `Signed PDF document (${meta.fileName}) uploaded. You may now confirm the agreement as Signed.`,
      });
    } catch (err) {
      setActionFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to upload signed PDF.',
      });
    } finally {
      setUploadingPdfId(null);
      setTargetUploadAgreement(null);
    }
  };

  const handleOpenPdfViewer = async (agreement: AgreementRecord) => {
    try {
      const blob = await signedAgreementPdfService.getBlob(agreement.id);
      if (!blob) {
        throw new Error(
          lang === 'si'
            ? 'අත්සන් කළ PDF ගොනුව සොයාගත නොහැකි විය.'
            : 'Signed PDF document not found.'
        );
      }
      const meta = signedPdfMap[agreement.id] || {
        id: agreement.id,
        fileName: `Signed_${agreement.fileNumber.replace(/\//g, '_')}.pdf`,
        fileSize: blob.size,
        uploadedAt: new Date().toISOString(),
      };
      const blobUrl = URL.createObjectURL(blob);
      setPreviewingSignedPdf({ agreement, metadata: meta, blobUrl });
    } catch (err) {
      setActionFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to view PDF document.',
      });
    }
  };

  const handleClosePdfViewer = () => {
    if (previewingSignedPdf?.blobUrl) {
      URL.revokeObjectURL(previewingSignedPdf.blobUrl);
    }
    setPreviewingSignedPdf(null);
  };

  const handleDownloadPdf = async (agreement: AgreementRecord) => {
    try {
      const meta = signedPdfMap[agreement.id];
      await signedAgreementPdfService.downloadSignedPdf(
        agreement.id,
        meta?.fileName || `Signed_${agreement.fileNumber.replace(/\//g, '_')}.pdf`
      );
    } catch (err) {
      setActionFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to download PDF document.',
      });
    }
  };

  const handleConfirmSign = async () => {
    if (isOfficer || !confirmSignId) return;
    const target = agreements.find((a) => a.id === confirmSignId);
    if (!target || target.status !== 'draft') {
      setConfirmSignId(null);
      return;
    }

    // Requirement 8: Do NOT allow confirming as Signed without a PDF!
    if (!signedPdfMap[target.id]) {
      setConfirmSignId(null);
      setActionFeedback({
        type: 'error',
        message:
          lang === 'si'
            ? 'ගිවිසුම Signed ලෙස තහවුරු කිරීමට පෙර අත්සන් කළ PDF ගොනුව උඩුගත කිරීම අනිවාර්ය වේ.'
            : 'A signed PDF document must be uploaded before confirming this agreement as Signed.',
      });
      return;
    }

    setBusyAction(true);
    try {
      const trusted = await firestoreAgreementRepository.getTrustedSriLankaTime();
      const signed = await firestoreAgreementRepository.updateDraftAgreement({
        ...target,
        status: 'signed',
        signedDate: trusted.date,
      });

      setAgreements((prev) => {
        const next = prev.map((a) => (a.id === signed.id ? signed : a));
        onAgreementsChange?.(next);
        return next;
      });
      if (viewingAgreement?.id === signed.id) {
        setViewingAgreement(signed);
      }
      setConfirmSignId(null);
      setActionFeedback({
        type: 'success',
        message:
          lang === 'si'
            ? `ගිවිසුම (${signed.fileNumber}) අත්සන් කළ ගිවිසුමක් ලෙස සාර්ථකව තහවුරු කර සුරක්ෂිත කරන ලදී. මින් ඉදිරියට එය වෙනස් කළ නොහැක.`
            : `Agreement (${signed.fileNumber}) confirmed as Signed and locked against direct edits.`,
      });
    } catch (err) {
      setConfirmSignId(null);
      setActionFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to finalize agreement.',
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleConfirmDeleteDraft = async () => {
    if (isOfficer || !confirmDeleteId) return;
    const target = agreements.find((a) => a.id === confirmDeleteId);
    if (!target || target.status !== 'draft') {
      setConfirmDeleteId(null);
      return;
    }

    setBusyAction(true);
    try {
      await firestoreAgreementRepository.deleteDraftAgreement(confirmDeleteId);
      setAgreements((prev) => {
        const next = prev.filter((a) => a.id !== confirmDeleteId);
        onAgreementsChange?.(next);
        return next;
      });
      if (viewingAgreement?.id === confirmDeleteId) {
        setViewingAgreement(null);
      }
      setConfirmDeleteId(null);
      setActionFeedback({
        type: 'success',
        message:
          lang === 'si'
            ? `කෙටුම්පත් ගිවිසුම (${target.fileNumber}) ඉවත් කරන ලදී.`
            : `Draft agreement (${target.fileNumber}) deleted.`,
      });
    } catch (err) {
      setConfirmDeleteId(null);
      setActionFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to delete draft agreement.',
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleOpenAmendmentModal = (agreement: AgreementRecord) => {
    if (isOfficer) return;
    setAmendingAgreement(agreement);
    setAmendmentDesc('');
    setAmendmentReason('');
    setRevisedAmountInput('');
    setRevisedCompMonths(0);
    setRevisedCompDays(0);
    setAmendmentError(null);
  };

  const handleSaveAmendment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isOfficer || !amendingAgreement) return;
    setAmendmentError(null);

    if (!amendmentDesc.trim()) {
      setAmendmentError(
        lang === 'si' ? 'අතිරේක විස්තරය ඇතුළත් කරන්න.' : 'Enter amendment description.'
      );
      return;
    }
    if (!amendmentReason.trim()) {
      setAmendmentError(
        lang === 'si' ? 'හේතුව / අනුමැතිය ඇතුළත් කරන්න.' : 'Enter reason / approval reference.'
      );
      return;
    }

    const parsedRevised = revisedAmountInput.trim()
      ? parseLkrInputToCents(revisedAmountInput)
      : { valid: true, cents: undefined };

    if (!parsedRevised.valid) {
      setAmendmentError(
        lang === 'si' ? 'වලංගු සංශෝධිත මුදලක් ඇතුළත් කරන්න.' : 'Enter a valid revised amount.'
      );
      return;
    }

    setSavingAmendment(true);
    try {
      const createdAmendment = await firestoreAgreementRepository.addAmendment(
        amendingAgreement.id,
        {
          description: amendmentDesc.trim(),
          reason: amendmentReason.trim(),
          revisedAmountCents: parsedRevised.cents,
          revisedCompletionMonths: revisedCompMonths > 0 ? revisedCompMonths : undefined,
          revisedCompletionDays: revisedCompDays > 0 ? revisedCompDays : undefined,
        }
      );

      setAmendments((prev) => [...prev, createdAmendment]);
      setAmendingAgreement(null);
      setAmendmentDesc('');
      setAmendmentReason('');
      setRevisedAmountInput('');
      setRevisedCompMonths(0);
      setRevisedCompDays(0);
      setActionFeedback({
        type: 'success',
        message:
          lang === 'si'
            ? `${amendingAgreement.fileNumber} සඳහා ${createdAmendment.amendmentNumber} අතිරේක ගිවිසුම වාර්තා කරන ලදී. මුල් ගිවිසුම නොවෙනස්ව පවතී.`
            : `Amendment ${createdAmendment.amendmentNumber} recorded for ${amendingAgreement.fileNumber}. Original signed agreement remains untouched.`,
      });
    } catch (err) {
      setAmendmentError(err instanceof Error ? err.message : 'Failed to save amendment.');
    } finally {
      setSavingAmendment(false);
    }
  };

  const isPrintOverlayOpen = Boolean(showSixPageDoc || viewingAmendmentDoc);
  const viewingAmendments = viewingAgreement
    ? amendmentsByAgreement.get(viewingAgreement.id) || []
    : [];

  return (
    <>
      <div
        className={`max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6 ${
          isPrintOverlayOpen ? 'no-print' : ''
        }`}
      >
        {/* Top Banner & Title Area */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-[#0F2942] text-white flex items-center justify-center shrink-0">
                <FileSignature className="w-5 h-5 text-amber-300" />
              </div>
              <div>
                <h1 className="text-lg font-bold text-[#0F2942]">
                  {lang === 'si' ? 'ගිවිසුම් කළමනාකරණය' : 'Agreement Management'}
                </h1>
                <p className="text-xs text-slate-500">
                  {lang === 'si'
                    ? 'අනුරාධපුර මහ නගර සභාව · අනුක්‍රමික ගොනු අංක සහ ආරක්ෂිත දත්ත ගබඩාව'
                    : 'Anuradhapura Municipal Council · Sequential File Numbering & Secure Persistence'}
                  {serverTime && (
                    <span className="ml-2 font-mono text-[11px] text-slate-600">
                      · SLT {serverTime.date}
                    </span>
                  )}
                </p>
              </div>
            </div>
          </div>

          {/* Role Status Badge + Actions */}
          <div className="flex items-center gap-3 flex-wrap">
            {isOfficer ? (
              <div className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg bg-amber-50 text-amber-900 border border-amber-200">
                <Eye className="w-4 h-4 text-amber-700 shrink-0" />
                <span>
                  {lang === 'si'
                    ? 'නිරීක්ෂණ ප්‍රවේශය (View-Only)'
                    : 'Officer Mode (View-Only)'}
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    setTempCommName(commissionerSettings.name);
                    setTempCommPos(commissionerSettings.position);
                    setIsCommissionerModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg transition-colors"
                  title={lang === 'si' ? 'කොමසාරිස් තොරතුරු සැකසුම්' : 'Commissioner Settings'}
                >
                  <Settings className="w-4 h-4 text-slate-600" />
                  <span className="hidden sm:inline">
                    {lang === 'si' ? 'කොමසාරිස් සැකසුම්' : 'Commissioner'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSeqNumberInput(String(counterState?.nextSequence ?? 1));
                    setSeqError(null);
                    setIsSeqModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg transition-colors cursor-pointer"
                  title={lang === 'si' ? 'අනුක්‍රමික අංක සැකසුම' : 'Sequence Settings'}
                >
                  <FileText className="w-4 h-4 text-slate-600" />
                  <span className="hidden sm:inline">
                    {lang === 'si' ? 'අනුක්‍රමික අංකය' : 'Sequence Setup'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await signedAgreementPdfService.exportBackupZip(agreements);
                      setActionFeedback({
                        type: 'success',
                        message: lang === 'si'
                          ? 'අත්සන් කළ PDF බැකප් ZIP ගොනුව සාර්ථකව බාගත කරන ලදී.'
                          : 'Signed PDF backup ZIP downloaded successfully.',
                      });
                    } catch (err: any) {
                      setActionFeedback({
                        type: 'error',
                        message: err?.message || 'Failed to export backup ZIP.',
                      });
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-lg transition-colors cursor-pointer"
                  title={lang === 'si' ? 'සියලුම අත්සන් කළ PDF බැකප් ZIP ලෙස බාගන්න' : 'Export Signed PDFs Backup ZIP'}
                >
                  <Download className="w-4 h-4 text-emerald-700" />
                  <span className="hidden sm:inline">
                    {lang === 'si' ? 'බැකප් ZIP' : 'Backup ZIP'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleTriggerRestore}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-blue-900 bg-blue-50 hover:bg-blue-100 border border-blue-300 rounded-lg transition-colors cursor-pointer"
                  title={lang === 'si' ? 'බැකප් ZIP ගොනුවකින් ප්‍රතිස්ථාපනය කරන්න' : 'Restore Backup ZIP'}
                >
                  <RefreshCw className="w-4 h-4 text-blue-700" />
                  <span className="hidden sm:inline">
                    {lang === 'si' ? 'බැකප් Restore' : 'Restore ZIP'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={openingNew}
                  onClick={() => void handleOpenNew()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] disabled:opacity-60 rounded-lg transition-colors shadow-xs cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>
                    {openingNew
                      ? lang === 'si'
                        ? 'පූරණය වෙමින්...'
                        : 'Opening...'
                      : lang === 'si'
                      ? 'නව ගිවිසුමක් ලියාපදිංචි කරන්න'
                      : 'Register New Agreement'}
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Action Feedback Banner */}
        {actionFeedback && (
          <div
            className={`rounded-xl border px-4 py-3 text-xs flex items-center justify-between gap-3 ${
              actionFeedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            <div className="flex items-center gap-2 font-medium">
              {actionFeedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
              )}
              <span>{actionFeedback.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionFeedback(null)}
              className="text-slate-500 hover:text-slate-800"
              aria-label="Dismiss"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Filter / Search Bar */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 flex-1 min-w-[260px]">
            <div className="relative w-full max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  lang === 'si'
                    ? 'ගොනු අංකය, ව්‍යාපෘතිය, හෝ කොන්ත්‍රාත්කරු සොයන්න...'
                    : 'Search by file no., project, or contractor...'
                }
                className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {!isOfficer && counterState && (
              <span className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 text-[11px] text-slate-700 font-mono">
                {lang === 'si' ? 'මීළඟ ගොනු අංකය:' : 'Next:'} {counterState.nextFileNumber}
              </span>
            )}

            <div className="flex items-center gap-1.5">
              <span className="text-slate-500 font-medium">
                {lang === 'si' ? 'වර්ෂය:' : 'Year:'}
              </span>
              <select
                value={yearFilter}
                onChange={(e) => setYearFilter(e.target.value)}
                aria-label="Financial Year"
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold text-slate-800 text-xs focus:outline-none focus:border-[#0F2942]"
              >
                <option value="all">{lang === 'si' ? 'සියල්ල' : 'All'}</option>
                {availableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </div>

            <div className="inline-flex items-center bg-slate-100 p-1 rounded-lg border border-slate-200">
              {[
                { id: 'all', labelSi: 'සියල්ල', labelEn: 'All' },
                { id: 'draft', labelSi: 'කෙටුම්පත්', labelEn: 'Draft' },
                { id: 'signed', labelSi: 'අත්සන් කළ', labelEn: 'Signed' },
                { id: 'amended', labelSi: 'සංශෝධිත', labelEn: 'Amended' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-2.5 py-1 text-xs rounded-md font-medium transition-colors ${
                    statusFilter === tab.id
                      ? 'bg-white text-[#0F2942] font-semibold shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {lang === 'si' ? tab.labelSi : tab.labelEn}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Main Agreements List */}
        <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
          {loading ? (
            <div className="p-12 text-center space-y-2 text-xs text-slate-500">
              <RefreshCw className="w-6 h-6 text-slate-400 animate-spin mx-auto" />
              <p>{lang === 'si' ? 'ගිවිසුම් දත්ත පූරණය වෙමින් පවතී...' : 'Loading agreements...'}</p>
            </div>
          ) : loadError ? (
            <div className="p-10 text-center space-y-3">
              <AlertCircle className="w-8 h-8 text-red-500 mx-auto" />
              <h3 className="text-sm font-bold text-slate-800">
                {lang === 'si' ? 'දත්ත පූරණය කිරීමට නොහැකි විය' : 'Unable to Load Agreements'}
              </h3>
              <p className="text-xs text-red-700 max-w-md mx-auto">{loadError}</p>
              <button
                type="button"
                onClick={() => void loadWorkspaceData()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] rounded-lg"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{lang === 'si' ? 'නැවත උත්සාහ කරන්න' : 'Retry'}</span>
              </button>
            </div>
          ) : filteredAgreements.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <FileText className="w-10 h-10 text-slate-300 mx-auto" />
              <h3 className="text-sm font-bold text-slate-700">
                {lang === 'si' ? 'ගිවිසුම් කිසිවක් සොයාගත නොහැක' : 'No agreements found'}
              </h3>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                {lang === 'si'
                  ? 'තෝරාගත් සෙවුම් පරාමිතීන් සඳහා ගිවිසුම් ලියාපදිංචි කර නොමැත.'
                  : 'No agreement records match the selected filter criteria.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider text-[11px]">
                    <th className="py-3 px-4">{lang === 'si' ? 'ගොනු අංකය' : 'File Number'}</th>
                    <th className="py-3 px-4">{lang === 'si' ? 'ව්‍යාපෘතිය' : 'Project'}</th>
                    <th className="py-3 px-4">
                      {lang === 'si' ? 'කොන්ත්‍රාත්කරු / සමිතිය' : 'Contractor / Society'}
                    </th>
                    <th className="py-3 px-4 text-right">
                      {lang === 'si' ? 'ගිවිසුම් මුදල' : 'Contract Sum'}
                    </th>
                    <th className="py-3 px-4">
                      {lang === 'si' ? 'කාලසීමාව / නඩත්තුව' : 'Completion / Maint.'}
                    </th>
                    <th className="py-3 px-4 text-center">{lang === 'si' ? 'තත්ත්වය' : 'Status'}</th>
                    <th className="py-3 px-4 text-right">
                      {lang === 'si' ? 'ක්‍රියාමාර්ග' : 'Actions'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredAgreements.map((item) => {
                    const itemAmendments = amendmentsByAgreement.get(item.id) || [];
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 px-4 font-bold text-[#0F2942]">
                          <div className="flex items-center gap-1.5">
                            <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                            <span className="font-mono text-[11px]">{item.fileNumber}</span>
                          </div>
                          <span className="text-[11px] font-normal text-slate-500 block ml-5">
                            {item.agreementDate}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 max-w-xs">
                          <span className="font-semibold text-slate-800 line-clamp-2">
                            {item.projectName}
                          </span>
                          {(item.projectNumber || item.expenditureHeadId || item.contractId) && (
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                              {item.projectNumber && (
                                <span className="font-mono-tabular">Ref: {item.projectNumber}</span>
                              )}
                              {item.contractId ? (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-medium">
                                  {lang === 'si' ? 'ව්‍යාපෘති සම්බන්ධිත' : 'Project Link'}
                                </span>
                              ) : item.expenditureHeadId ? (
                                <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 font-medium">
                                  {lang === 'si' ? 'වැය ශීර්ෂයට සෘජු' : 'Direct Head Link'}
                                </span>
                              ) : null}
                              {item.expenditureHeadId && (
                                <span className="font-mono-tabular text-[#0F2942] bg-slate-100 px-1.5 py-0.5 rounded">
                                  {formatResolvedHeadDisplay(
                                    budgetSnapshot.heads,
                                    item.expenditureHeadId
                                  ) || item.expenditureHeadId}
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 max-w-[200px]">
                          <span className="text-slate-800 font-medium block truncate">
                            {item.contractorName}
                          </span>
                          {item.contractorAddress && (
                            <span className="text-[11px] text-slate-500 truncate block">
                              {item.contractorAddress}
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono-tabular font-bold text-slate-900 whitespace-nowrap">
                          {formatCents(item.contractAmountCents)}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap text-slate-600 text-[11px]">
                          <div>
                            {lang === 'si' ? 'අත්සන් දින සිට ' : 'From signing: '}
                            <strong>
                              {lang === 'si'
                                ? formatSinhalaDuration(
                                    item.completionPeriodMonths,
                                    item.completionPeriodDays
                                  )
                                : formatEnglishDuration(
                                    item.completionPeriodMonths,
                                    item.completionPeriodDays
                                  )}
                            </strong>
                          </div>
                          <div className="text-slate-500">
                            {lang === 'si' ? 'නඩත්තුව: ' : 'Maint.: '}
                            {lang === 'si'
                              ? formatSinhalaDuration(
                                  item.maintenancePeriodMonths,
                                  item.maintenancePeriodDays
                                )
                              : formatEnglishDuration(
                                  item.maintenancePeriodMonths,
                                  item.maintenancePeriodDays
                                )}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-center whitespace-nowrap">
                          <div className="inline-flex flex-col items-center gap-1">
                            {item.status === 'signed' || item.status === 'amended' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                <span>{lang === 'si' ? 'අත්සන් කළ' : 'Signed'}</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                                <AlertCircle className="w-3 h-3 text-amber-600" />
                                <span>{lang === 'si' ? 'කෙටුම්පත' : 'Draft'}</span>
                              </span>
                            )}
                            {signedPdfMap[item.id] && (
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-emerald-100 text-emerald-900 border border-emerald-300"
                                title={signedPdfMap[item.id].fileName}
                              >
                                <FileText className="w-2.5 h-2.5 text-emerald-700" />
                                <span>{lang === 'si' ? 'PDF ඇත' : 'PDF Attached'}</span>
                              </span>
                            )}
                            {itemAmendments.length > 0 && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-50 text-blue-800 border border-blue-200">
                                <Clock className="w-2.5 h-2.5 text-blue-600" />
                                <span>
                                  {lang === 'si'
                                    ? `අතිරේක ${itemAmendments.length}`
                                    : `${itemAmendments.length} Amend.`}
                                </span>
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5 flex-wrap justify-end">
                            <button
                              type="button"
                              onClick={() => setViewingAgreement(item)}
                              className="px-2.5 py-1 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
                              title={lang === 'si' ? 'විස්තර පරීක්ෂා කරන්න' : 'View Details'}
                            >
                              {lang === 'si' ? 'විස්තර' : 'Details'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setShowSixPageDoc(item)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] rounded-md transition-colors cursor-pointer"
                              title={
                                lang === 'si'
                                  ? 'පිටු 6ක ගිවිසුම් ලියවිල්ල'
                                  : '6-Page Agreement Document'
                              }
                            >
                              <Printer className="w-3.5 h-3.5" />
                              <span>{lang === 'si' ? 'පිටු 6' : '6-Page'}</span>
                            </button>

                            {/* View & Download buttons when PDF is present */}
                            {signedPdfMap[item.id] && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void handleOpenPdfViewer(item)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-md transition-colors cursor-pointer"
                                  title={lang === 'si' ? 'අත්සන් කළ PDF බලන්න' : 'View Signed PDF'}
                                >
                                  <Eye className="w-3.5 h-3.5 text-emerald-700" />
                                  <span>{lang === 'si' ? 'PDF බලන්න' : 'View PDF'}</span>
                                </button>
                                {!isOfficer && (
                                  <button
                                    type="button"
                                    onClick={() => void handleDownloadPdf(item)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-md transition-colors cursor-pointer"
                                    title={lang === 'si' ? 'අත්සන් කළ PDF බාගත කරන්න' : 'Download Signed PDF'}
                                  >
                                    <Download className="w-3.5 h-3.5 text-slate-600" />
                                    <span>{lang === 'si' ? 'PDF බාගත කරන්න' : 'Download PDF'}</span>
                                  </button>
                                )}
                              </>
                            )}

                            {/* Admin actions for Draft agreements */}
                            {!isOfficer && item.status === 'draft' && (
                              <>
                                {/* Requirement 1: Admin-only 'Upload Signed PDF' action on Draft row */}
                                {!signedPdfMap[item.id] && (
                                  <button
                                    type="button"
                                    disabled={uploadingPdfId === item.id}
                                    onClick={() => triggerFileInput(item)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-md transition-colors shadow-xs cursor-pointer"
                                    title={lang === 'si' ? 'අත්සන් කළ PDF උඩුගත කරන්න' : 'Upload Signed PDF'}
                                  >
                                    <Upload className="w-3.5 h-3.5 text-amber-700" />
                                    <span>
                                      {uploadingPdfId === item.id
                                        ? lang === 'si'
                                          ? 'උඩුගත වෙමින්...'
                                          : 'Uploading...'
                                        : lang === 'si'
                                        ? 'අත්සන් කළ PDF උඩුගත කරන්න'
                                        : 'Upload Signed PDF'}
                                    </span>
                                  </button>
                                )}

                                {/* Requirement 3: Admin-only 'Confirm as Signed' ONLY after PDF upload */}
                                {signedPdfMap[item.id] && (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmSignId(item.id)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md transition-colors shadow-xs cursor-pointer"
                                    title={
                                      lang === 'si'
                                        ? 'අත්සන් කළ ගිවිසුමක් ලෙස තහවුරු කරන්න'
                                        : 'Confirm as Signed Agreement'
                                    }
                                  >
                                    <FileCheck2 className="w-3.5 h-3.5" />
                                    <span>
                                      {lang === 'si'
                                        ? 'අත්සන් කළ ගිවිසුමක් ලෙස තහවුරු කරන්න'
                                        : 'Confirm as Signed'}
                                    </span>
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => handleOpenEditDraft(item)}
                                  className="px-2.5 py-1 text-xs font-semibold text-[#0F2942] bg-[#0F2942]/10 hover:bg-[#0F2942]/20 rounded-md transition-colors cursor-pointer"
                                  title={lang === 'si' ? 'කෙටුම්පත සංස්කරණය' : 'Edit Draft'}
                                >
                                  {lang === 'si' ? 'සංස්කරණය' : 'Edit'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(item.id)}
                                  className="p-1 text-red-600 hover:bg-red-50 rounded transition-colors cursor-pointer"
                                  title={lang === 'si' ? 'කෙටුම්පත මකන්න' : 'Delete Draft'}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Viewing Details Modal */}
        {viewingAgreement && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
          >
            <div className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-2xl w-full overflow-hidden">
              {/* Modal Header */}
              <div className="px-6 py-4 bg-[#0F2942] text-white flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <FileText className="w-5 h-5 text-amber-300" />
                  <div>
                    <h2 className="text-base font-bold font-mono">{viewingAgreement.fileNumber}</h2>
                    <p className="text-xs text-slate-300">{viewingAgreement.projectName}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setViewingAgreement(null)}
                  aria-label="Close"
                  className="text-slate-300 hover:text-white p-1 rounded-lg transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Modal Content */}
              <div className="p-6 space-y-5 text-xs max-h-[75vh] overflow-y-auto">
                {/* Status Header */}
                <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
                  <div>
                    <span className="text-slate-500 font-medium block">
                      {lang === 'si' ? 'ගිවිසුම් තත්ත්වය:' : 'Agreement Status:'}
                    </span>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="font-bold text-slate-900 text-sm">
                        {viewingAgreement.status === 'signed' ||
                        viewingAgreement.status === 'amended'
                          ? lang === 'si'
                            ? 'අත්සන් කළ ගිවිසුම (Signed & Locked)'
                            : 'Signed Agreement (Locked)'
                          : lang === 'si'
                          ? 'කෙටුම්පත (Draft)'
                          : 'Draft'}
                      </span>
                      {(viewingAgreement.status === 'signed' ||
                        viewingAgreement.status === 'amended') && (
                        <Lock className="w-3.5 h-3.5 text-emerald-700" />
                      )}
                    </div>
                  </div>
                  {!isOfficer && viewingAgreement.status === 'draft' && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const rec = viewingAgreement;
                          setViewingAgreement(null);
                          handleOpenEditDraft(rec);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F2942] bg-[#0F2942]/10 hover:bg-[#0F2942]/20 rounded-lg transition-colors cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>{lang === 'si' ? 'සංස්කරණය' : 'Edit Draft'}</span>
                      </button>

                      {/* Requirement 1: Admin-only 'Upload Signed PDF' action in Details view */}
                      {!signedPdfMap[viewingAgreement.id] && (
                        <button
                          type="button"
                          disabled={uploadingPdfId === viewingAgreement.id}
                          onClick={() => triggerFileInput(viewingAgreement)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-lg transition-colors cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5 text-amber-700" />
                          <span>
                            {uploadingPdfId === viewingAgreement.id
                              ? lang === 'si'
                                ? 'උඩුගත වෙමින්...'
                                : 'Uploading...'
                              : lang === 'si'
                              ? 'අත්සන් කළ PDF උඩුගත කරන්න'
                              : 'Upload Signed PDF'}
                          </span>
                        </button>
                      )}

                      {/* Requirement 3: ONLY show "අත්සන් කළ ගිවිසුමක් ලෙස තහවුරු කරන්න" after PDF is uploaded! */}
                      {signedPdfMap[viewingAgreement.id] ? (
                        <button
                          type="button"
                          onClick={() => setConfirmSignId(viewingAgreement.id)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors shadow-xs cursor-pointer"
                        >
                          <FileCheck2 className="w-4 h-4" />
                          <span>
                            {lang === 'si'
                              ? 'අත්සන් කළ ගිවිසුමක් ලෙස තහවුරු කරන්න'
                              : 'Confirm as Signed Agreement'}
                          </span>
                        </button>
                      ) : null}
                    </div>
                  )}
                  {!isOfficer &&
                    (viewingAgreement.status === 'signed' ||
                      viewingAgreement.status === 'amended') && (
                      <button
                        type="button"
                        onClick={() => handleOpenAmendmentModal(viewingAgreement)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>
                          {lang === 'si'
                            ? 'අතිරේක ගිවිසුමක් එක් කරන්න (Amendment)'
                            : 'Add Amendment'}
                        </span>
                      </button>
                    )}
                </div>

                {/* Signed Document PDF Section (Requirements 1, 2, 3, 4, 7, 8) */}
                <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <FileText className="w-4 h-4 text-[#0F2942]" />
                      <span className="font-bold text-slate-900 text-xs">
                        {lang === 'si'
                          ? 'අත්සන් කළ PDF ලියවිල්ල (Signed Agreement PDF)'
                          : 'Signed Agreement PDF Document'}
                      </span>
                    </div>
                    {signedPdfMap[viewingAgreement.id] && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                        <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                        <span>{lang === 'si' ? 'PDF උඩුගත කර ඇත' : 'PDF Uploaded'}</span>
                      </span>
                    )}
                  </div>

                  {signedPdfMap[viewingAgreement.id] ? (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 bg-slate-50 border border-slate-200 rounded-lg">
                      <div className="flex items-center gap-3 overflow-hidden">
                        <div className="p-2.5 bg-red-50 text-red-700 rounded-lg shrink-0 border border-red-200">
                          <FileText className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <p
                            className="font-semibold text-slate-900 text-xs truncate"
                            title={signedPdfMap[viewingAgreement.id].fileName}
                          >
                            {signedPdfMap[viewingAgreement.id].fileName}
                          </p>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {formatFileSize(signedPdfMap[viewingAgreement.id].fileSize)} ·{' '}
                            {new Date(
                              signedPdfMap[viewingAgreement.id].uploadedAt
                            ).toLocaleDateString()}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {/* Requirement 2: Show "PDF බලන්න" and "PDF බාගත කරන්න" */}
                        <button
                          type="button"
                          onClick={() => void handleOpenPdfViewer(viewingAgreement)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F2942] bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>{lang === 'si' ? 'PDF බලන්න' : 'View PDF'}</span>
                        </button>
                        {!isOfficer && (
                          <button
                            type="button"
                            onClick={() => void handleDownloadPdf(viewingAgreement)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F2942] bg-amber-300 hover:bg-amber-200 rounded-lg transition-colors cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>{lang === 'si' ? 'PDF බාගත කරන්න' : 'Download PDF'}</span>
                          </button>
                        )}
                        {!isOfficer && viewingAgreement.status === 'draft' && (
                          <>
                            <button
                              type="button"
                              disabled={uploadingPdfId === viewingAgreement.id}
                              onClick={() => triggerFileInput(viewingAgreement)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                            >
                              <Upload className="w-3.5 h-3.5" />
                              <span>
                                {uploadingPdfId === viewingAgreement.id
                                  ? lang === 'si'
                                    ? 'උඩුගත වෙමින්...'
                                    : 'Uploading...'
                                  : lang === 'si'
                                  ? 'PDF වෙනස් කරන්න'
                                  : 'Replace PDF'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmSignId(viewingAgreement.id)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors shadow-xs cursor-pointer"
                            >
                              <FileCheck2 className="w-3.5 h-3.5" />
                              <span>
                                {lang === 'si'
                                  ? 'අත්සන් කළ ගිවිසුමක් ලෙස තහවුරු කරන්න'
                                  : 'Confirm as Signed Agreement'}
                              </span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="p-4 border-2 border-dashed border-slate-300 rounded-lg text-center space-y-2">
                      <FileUp className="w-8 h-8 text-slate-400 mx-auto" />
                      <p className="text-xs text-slate-600 max-w-md mx-auto">
                        {lang === 'si'
                          ? 'ගිවිසුම මුද්‍රණය කර අත්සන් කිරීමෙන් පසු, අත්සන් කළ PDF ලියවිල්ල මෙහි උඩුගත කරන්න.'
                          : 'After printing and signing the agreement, upload the signed PDF document here.'}
                      </p>
                      <p className="text-[11px] text-amber-800 font-medium bg-amber-50 py-1 px-2.5 rounded-md inline-block">
                        {lang === 'si'
                          ? 'අවධානයට: ගිවිසුම "Signed" ලෙස තහවුරු කිරීමට පෙර අත්සන් කළ PDF ගොනුව උඩුගත කිරීම අනිවාර්ය වේ.'
                          : 'Notice: A signed PDF document must be uploaded before confirming this agreement as Signed.'}
                      </p>
                      {!isOfficer && viewingAgreement.status === 'draft' && (
                        <div className="pt-1">
                          <button
                            type="button"
                            disabled={uploadingPdfId === viewingAgreement.id}
                            onClick={() => triggerFileInput(viewingAgreement)}
                            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] disabled:opacity-60 rounded-lg transition-colors shadow-xs cursor-pointer"
                          >
                            <Upload className="w-4 h-4" />
                            <span>
                              {uploadingPdfId === viewingAgreement.id
                                ? lang === 'si'
                                  ? 'උඩුගත වෙමින් පවතී...'
                                  : 'Uploading PDF...'
                                : lang === 'si'
                                ? 'අත්සන් කළ PDF උඩුගත කරන්න'
                                : 'Upload Signed PDF Document'}
                            </span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Data Grid */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <span className="text-slate-500 font-medium">
                      {lang === 'si' ? 'අත්සන් කළ දිනය:' : 'Signing Date:'}
                    </span>
                    <p className="font-semibold text-slate-800">{viewingAgreement.agreementDate}</p>
                  </div>
                  <div className="space-y-1">
                    <span className="text-slate-500 font-medium">
                      {lang === 'si' ? 'ව්‍යාපෘති අංකය:' : 'Project Number:'}
                    </span>
                    <p className="font-semibold text-slate-800">
                      {viewingAgreement.projectNumber || '-'}
                    </p>
                  </div>
                  <div className="col-span-2 space-y-1">
                    <span className="text-slate-500 font-medium">
                      {lang === 'si' ? 'ව්‍යාපෘති නාමය:' : 'Project Name:'}
                    </span>
                    <p className="font-semibold text-slate-900 leading-relaxed">
                      {viewingAgreement.projectName}
                    </p>
                  </div>
                  <div className="col-span-2 space-y-2 bg-slate-50 p-3 rounded-lg border border-slate-200">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-slate-500 font-medium">
                        {lang === 'si'
                          ? 'වැය ශීර්ෂය සහ සම්බන්ධතා ආකාරය:'
                          : 'Link Type & Expenditure Head:'}
                      </span>
                      {viewingAgreement.contractId ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                          {lang === 'si'
                            ? 'ලියාපදිංචි ව්‍යාපෘතියට සම්බන්ධිතයි'
                            : 'Linked to Registered Project'}
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-blue-50 text-blue-800 border border-blue-200">
                          {lang === 'si'
                            ? 'වැය ශීර්ෂයට සෘජුව සම්බන්ධිතයි (ව්‍යාපෘතියක් ලියාපදිංචි කර නැත)'
                            : 'Linked Directly to Expenditure Head (No Registered Project)'}
                        </span>
                      )}
                    </div>
                    {viewingAgreement.contractId && (() => {
                      const linkedProj = contractedProjects.find(
                        (c) => c.id === viewingAgreement.contractId
                      );
                      return linkedProj ? (
                        <p className="text-[11px] text-slate-700">
                          {lang === 'si' ? 'ලියාපදිංචි ව්‍යාපෘතිය:' : 'Registered Project:'}{' '}
                          <span className="font-semibold">
                            {linkedProj.projectNumber ? `[${linkedProj.projectNumber}] ` : ''}
                            {linkedProj.projectName}
                          </span>
                        </p>
                      ) : null;
                    })()}
                    {(() => {
                      const resolved = resolveHeadAndSubhead(
                        budgetSnapshot.heads,
                        viewingAgreement.expenditureHeadId
                      );
                      if (!resolved.mainHead) {
                        return (
                          <p className="text-slate-500 italic">
                            {lang === 'si' ? 'සම්බන්ධ කර නොමැත' : 'Not linked'}
                          </p>
                        );
                      }
                      return (
                        <div className="space-y-0.5 text-slate-900 font-semibold">
                          <p>
                            {lang === 'si' ? 'ප්‍රධාන ශීර්ෂය:' : 'Head:'} {resolved.mainHead.code} —{' '}
                            {resolved.mainHead.name}
                          </p>
                          {resolved.subhead && (
                            <p className="text-[#0F2942]">
                              {lang === 'si' ? 'උප ශීර්ෂය:' : 'Subhead:'} {resolved.subhead.code} —{' '}
                              {resolved.subhead.name}
                            </p>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                  <div className="col-span-2 space-y-1">
                    <span className="text-slate-500 font-medium">
                      {lang === 'si'
                        ? 'කොන්ත්‍රාත්කරු / සමිතිය:'
                        : 'Contractor / Society:'}
                    </span>
                    <p className="font-bold text-slate-900">{viewingAgreement.contractorName}</p>
                    {viewingAgreement.contractorAddress && (
                      <p className="text-slate-600">{viewingAgreement.contractorAddress}</p>
                    )}
                  </div>
                  <div className="space-y-1">
                    <span className="text-slate-500 font-medium">
                      {lang === 'si' ? 'ගිවිසුම් මුදල (අංකයෙන්):' : 'Contract Sum (Numerals):'}
                    </span>
                    <p className="font-mono-tabular font-bold text-sm text-[#0F2942]">
                      රු. {formatCents(viewingAgreement.contractAmountCents)}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <span className="text-slate-500 font-medium">
                      {lang === 'si' ? 'කොමසාරිස් (අත්සන):' : 'Commissioner Signatory:'}
                    </span>
                    <p className="font-semibold text-slate-800">
                      {viewingAgreement.commissionerName} ({viewingAgreement.commissionerPosition})
                    </p>
                  </div>
                  <div className="col-span-2 space-y-1 bg-amber-50/70 p-3 rounded-lg border border-amber-200/60">
                    <span className="text-amber-900 font-medium">
                      {lang === 'si' ? 'ගිවිසුම් මුදල (අක්ෂරයෙන්):' : 'Contract Sum (In Words):'}
                    </span>
                    <p className="font-semibold text-amber-950 leading-relaxed">
                      {centsToSinhalaCurrencyWords(viewingAgreement.contractAmountCents)}
                    </p>
                  </div>

                  {/* Calculated Security Deposit & Delay Charge */}
                  <div className="space-y-1 bg-slate-50 p-3 rounded-lg border border-slate-200">
                    <span className="text-slate-500 font-medium block">
                      {lang === 'si' ? 'ආරක්ෂක ඇප මුදල (1% ඉහළට වටගස්වා):' : 'Security Deposit (1% rounded up):'}
                    </span>
                    <p className="font-mono-tabular font-bold text-slate-900">
                      රු.{' '}
                      {formatCents(
                        calculateAgreementSecurityDepositCents(viewingAgreement.contractAmountCents)
                      )}
                    </p>
                    <p className="text-[11px] text-slate-600">
                      {centsToSinhalaCurrencyWords(
                        calculateAgreementSecurityDepositCents(viewingAgreement.contractAmountCents)
                      )}
                    </p>
                  </div>
                  <div className="space-y-1 bg-slate-50 p-3 rounded-lg border border-slate-200">
                    <span className="text-slate-500 font-medium block">
                      {lang === 'si' ? 'ප්‍රමාද ගාස්තුව (දිනකට):' : 'Delay Charge (per day):'}
                    </span>
                    <p className="font-mono-tabular font-bold text-slate-900">
                      රු.{' '}
                      {formatCents(
                        calculateAgreementDelayChargeCents(viewingAgreement.contractAmountCents)
                      )}
                    </p>
                    <p className="text-[11px] text-slate-600">
                      {centsToSinhalaCurrencyWords(
                        calculateAgreementDelayChargeCents(viewingAgreement.contractAmountCents)
                      )}
                    </p>
                  </div>

                  <div className="space-y-1">
                    <span className="text-slate-500 font-medium">
                      {lang === 'si'
                        ? 'සම්පූර්ණ කළ යුතු කාලය (අත්සන් දින සිට):'
                        : 'Completion Period (from signing date):'}
                    </span>
                    <p className="font-semibold text-slate-800">
                      {formatSinhalaDuration(
                        viewingAgreement.completionPeriodMonths,
                        viewingAgreement.completionPeriodDays
                      )}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <span className="text-slate-500 font-medium">
                      {lang === 'si'
                        ? 'නඩත්තු කාලය (ස්ථාන 2ටම):'
                        : 'Maintenance Period (Both locations):'}
                    </span>
                    <p className="font-semibold text-slate-800">
                      {formatSinhalaDuration(
                        viewingAgreement.maintenancePeriodMonths,
                        viewingAgreement.maintenancePeriodDays
                      )}
                    </p>
                  </div>
                </div>

                {/* Amendments History Section */}
                {viewingAmendments.length > 0 && (
                  <div className="space-y-2 pt-3 border-t border-slate-200">
                    <h4 className="font-bold text-slate-900">
                      {lang === 'si'
                        ? `අතිරේක ගිවිසුම් ඉතිහාසය (${viewingAmendments.length}):`
                        : `Amendment History (${viewingAmendments.length}):`}
                    </h4>
                    <div className="space-y-2">
                      {viewingAmendments.map((amd) => (
                        <div
                          key={amd.id}
                          className="p-3 bg-blue-50/70 rounded-lg border border-blue-200 space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 font-bold text-blue-950">
                            <span>
                              {amd.amendmentNumber} · {amd.amendmentDate} {amd.amendmentTime || ''}
                            </span>
                            <div className="flex items-center gap-2">
                              {amd.revisedAmountCents !== undefined && (
                                <span className="font-mono">
                                  රු. {formatCents(amd.revisedAmountCents)}
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  const agr = viewingAgreement;
                                  setViewingAgreement(null);
                                  setViewingAmendmentDoc({ agreement: agr, amendment: amd });
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded"
                              >
                                <Printer className="w-3 h-3" />
                                <span>{lang === 'si' ? 'ලියවිල්ල / PDF' : 'View / PDF'}</span>
                              </button>
                            </div>
                          </div>
                          <p className="text-blue-900 font-medium">{amd.description}</p>
                          <p className="text-[11px] text-blue-800">
                            {lang === 'si' ? 'හේතුව:' : 'Reason:'} {amd.reason}
                          </p>
                          <p className="text-[11px] text-blue-700">
                            {lang === 'si' ? 'සටහන් කළේ:' : 'Recorded by:'}{' '}
                            {amd.createdByName || 'samantha'}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 6-Page Original Document Action */}
                <div className="p-4 bg-emerald-50 rounded-xl border border-emerald-200 text-emerald-900 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-emerald-700 text-white flex items-center justify-center shrink-0">
                      <Printer className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="font-bold text-xs">
                        {lang === 'si'
                          ? 'නිල පිටු 6ක මුල් ගිවිසුම් ලියවිල්ල'
                          : 'Official 6-Page Original Agreement Document'}
                      </h4>
                      <p className="text-[11px] text-emerald-800">
                        {lang === 'si'
                          ? 'මුල් ගිවිසුම නොවෙනස්ව පවතී — පිටු 6 බලන්න, මුද්‍රණය කරන්න හෝ PDF බාගන්න.'
                          : 'View, print, or download the original 6-page A4 agreement PDF.'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const rec = viewingAgreement;
                      setViewingAgreement(null);
                      setShowSixPageDoc(rec);
                    }}
                    className="px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shadow-xs"
                  >
                    {lang === 'si' ? 'පිටු 6 / PDF' : 'View 6-Page / PDF'}
                  </button>
                </div>
              </div>

              <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end">
                <button
                  type="button"
                  onClick={() => setViewingAgreement(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors"
                >
                  {lang === 'si' ? 'වසන්න' : 'Close'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Sequence Setup Modal (Admin Only) */}
        {isSeqModalOpen && !isOfficer && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
          >
            <div className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-md w-full overflow-hidden">
              <div className="px-6 py-4 bg-[#0F2942] text-white flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <FileText className="w-5 h-5 text-amber-300" />
                  <h2 className="text-base font-bold">
                    {lang === 'si'
                      ? 'ගිවිසුම් අනුක්‍රමික අංක සැකසුම'
                      : 'Agreement Sequence Settings'}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setIsSeqModalOpen(false)}
                  className="text-slate-300 hover:text-white p-1 rounded-lg"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={(e) => void handleSaveSequenceSetup(e)} className="p-6 space-y-4 text-xs">
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
                  <p className="font-semibold text-slate-800">
                    {lang === 'si'
                      ? `වත්මන් ශ්‍රී ලංකා සේවාදායක වර්ෂය: ${seqSettingsYear}`
                      : `Trusted Sri Lanka Server Year: ${seqSettingsYear}`}
                  </p>
                  <p className="text-slate-600">
                    {lang === 'si'
                      ? `දැනට මීළඟට නිකුත් වන ගොනු අංකය: ${counterState?.nextFileNumber || '-'}`
                      : `Current next file number: ${counterState?.nextFileNumber || '-'}`}
                  </p>
                </div>

                <p className="text-slate-600 leading-relaxed">
                  {lang === 'si'
                    ? 'මීළඟ නව ගිවිසුම සඳහා ආරම්භක අනුක්‍රමික අංකය සකසන්න (උදා: 1 හෝ 50). දැනට සුරැකි ගිවිසුම්වල මුල් අංක වෙනස් නොවේ.'
                    : 'Set the next starting agreement sequence number (e.g., 1 or 50). Existing saved agreements will retain their original file numbers.'}
                </p>

                {seqError && (
                  <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-red-800">
                    {seqError}
                  </div>
                )}

                <div>
                  <label htmlFor="seq-input" className="block font-semibold text-slate-700 mb-1">
                    {lang === 'si'
                      ? 'මීළඟ ආරම්භක අනුක්‍රමික අංකය (Next Starting Number)'
                      : 'Next Starting Sequence Number'}
                  </label>
                  <div className="flex items-center gap-1.5">
                    <span className="px-2.5 py-2 bg-slate-100 border border-slate-300 rounded-lg text-slate-600 font-mono shrink-0">
                      {AGREEMENT_FILE_PREFIX}/
                    </span>
                    <input
                      id="seq-input"
                      type="number"
                      min={1}
                      step={1}
                      required
                      value={seqNumberInput}
                      onChange={(e) => {
                        setSeqError(null);
                        setSeqNumberInput(e.target.value);
                      }}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-mono focus:outline-none focus:border-[#0F2942]"
                    />
                    <span className="px-2.5 py-2 bg-slate-100 border border-slate-300 rounded-lg text-slate-600 font-mono shrink-0">
                      /{seqSettingsYear}
                    </span>
                  </div>
                  {seqModalPreviewFileNumber && (
                    <p
                      className={`text-[11px] mt-1.5 font-mono ${
                        isSeqModalDuplicate ? 'text-red-700 font-semibold' : 'text-slate-600'
                      }`}
                    >
                      {isSeqModalDuplicate
                        ? lang === 'si'
                          ? `${seqModalPreviewFileNumber} දැනටමත් භාවිතා කර ඇත`
                          : `${seqModalPreviewFileNumber} already exists`
                        : `${lang === 'si' ? 'පෙරදසුන:' : 'Preview:'} ${seqModalPreviewFileNumber}`}
                    </p>
                  )}
                </div>

                <div className="pt-2 flex justify-end gap-3 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => setIsSeqModalOpen(false)}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                  >
                    {lang === 'si' ? 'වසන්න' : 'Close'}
                  </button>
                  <button
                    type="submit"
                    disabled={savingSeq || !parsedSeqModalNumber || isSeqModalDuplicate}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] disabled:opacity-60 rounded-lg shadow-xs"
                  >
                    {savingSeq
                      ? lang === 'si'
                        ? 'සුරකිමින්...'
                        : 'Saving...'
                      : lang === 'si'
                      ? 'අංකය සකසන්න'
                      : 'Save Next Number'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Amendment Modal */}
        {amendingAgreement && !isOfficer && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
          >
            <div className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-lg w-full overflow-hidden">
              <div className="px-6 py-4 bg-blue-900 text-white flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Edit3 className="w-5 h-5 text-amber-300" />
                  <h2 className="text-base font-bold">
                    {lang === 'si'
                      ? 'අතිරේක ගිවිසුමක් එක් කිරීම (Amendment)'
                      : 'Add Agreement Amendment'}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setAmendingAgreement(null)}
                  className="text-slate-300 hover:text-white p-1 rounded-lg"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={(e) => void handleSaveAmendment(e)} className="p-6 space-y-4 text-xs">
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
                  <p className="font-bold text-slate-800">
                    {lang === 'si' ? 'මුල් ගොනු අංකය:' : 'Original File Number:'}{' '}
                    {amendingAgreement.fileNumber}
                  </p>
                  <p className="text-slate-600">
                    {lang === 'si' ? 'මුල් ගිවිසුම් මුදල:' : 'Original Contract Sum:'} රු.{' '}
                    {formatCents(amendingAgreement.contractAmountCents)}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {lang === 'si'
                      ? 'මුල් අත්සන් කළ ගිවිසුම නොවෙනස්ව ආරක්ෂා වේ.'
                      : 'The signed original agreement remains untouched.'}
                  </p>
                </div>

                {amendmentError && (
                  <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-red-800">
                    {amendmentError}
                  </div>
                )}

                <div>
                  <label htmlFor="amd-desc-input" className="block font-semibold text-slate-700 mb-1">
                    {lang === 'si' ? 'අතිරේක විස්තරය *' : 'Amendment Description *'}
                  </label>
                  <input
                    id="amd-desc-input"
                    type="text"
                    required
                    value={amendmentDesc}
                    onChange={(e) => setAmendmentDesc(e.target.value)}
                    placeholder={
                      lang === 'si'
                        ? 'වැඩ ප්‍රමාණය වැඩිවීම / කාලය දීර්ඝ කිරීම'
                        : 'Scope revision / time extension'
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#0F2942]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="amd-revised-amount"
                    className="block font-semibold text-slate-700 mb-1"
                  >
                    {lang === 'si'
                      ? 'නව සංශෝධිත මුදල (රු.) (විකල්ප)'
                      : 'Revised Contract Amount (LKR) (Optional)'}
                  </label>
                  <input
                    id="amd-revised-amount"
                    type="text"
                    value={revisedAmountInput}
                    onChange={(e) => setRevisedAmountInput(e.target.value)}
                    placeholder="3,000,000.00"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-mono-tabular focus:outline-none focus:border-[#0F2942]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="amd-comp-months"
                      className="block font-semibold text-slate-700 mb-1"
                    >
                      {lang === 'si'
                        ? 'සංශෝධිත කාලය - මාස (විකල්ප)'
                        : 'Revised Completion Months (Opt.)'}
                    </label>
                    <input
                      id="amd-comp-months"
                      type="number"
                      min={0}
                      value={revisedCompMonths}
                      onChange={(e) => setRevisedCompMonths(parseInt(e.target.value, 10) || 0)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#0F2942]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="amd-comp-days"
                      className="block font-semibold text-slate-700 mb-1"
                    >
                      {lang === 'si'
                        ? 'සංශෝධිත කාලය - දින (විකල්ප)'
                        : 'Revised Completion Days (Opt.)'}
                    </label>
                    <input
                      id="amd-comp-days"
                      type="number"
                      min={0}
                      value={revisedCompDays}
                      onChange={(e) => setRevisedCompDays(parseInt(e.target.value, 10) || 0)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#0F2942]"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="amd-reason-input" className="block font-semibold text-slate-700 mb-1">
                    {lang === 'si' ? 'හේතුව / අනුමැතිය *' : 'Reason / Approval Reference *'}
                  </label>
                  <textarea
                    id="amd-reason-input"
                    rows={3}
                    required
                    value={amendmentReason}
                    onChange={(e) => setAmendmentReason(e.target.value)}
                    placeholder={
                      lang === 'si' ? 'නගර සභා මණ්ඩල අනුමැතිය...' : 'Council approval reference...'
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#0F2942]"
                  />
                </div>

                <div className="pt-2 flex justify-end gap-3 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => setAmendingAgreement(null)}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                  >
                    {lang === 'si' ? 'අවලංගු කරන්න' : 'Cancel'}
                  </button>
                  <button
                    type="submit"
                    disabled={savingAmendment}
                    className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg shadow-xs"
                  >
                    {savingAmendment
                      ? lang === 'si'
                        ? 'සුරකිමින්...'
                        : 'Saving...'
                      : lang === 'si'
                      ? 'අතිරේක ගිවිසුම සුරකින්න'
                      : 'Save Amendment'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Commissioner Settings Modal (Admin Only) */}
        {isCommissionerModalOpen && !isOfficer && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
          >
            <div className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-md w-full overflow-hidden">
              <div className="px-6 py-4 bg-[#0F2942] text-white flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Settings className="w-5 h-5 text-amber-300" />
                  <h2 className="text-base font-bold">
                    {lang === 'si' ? 'කොමසාරිස් තොරතුරු සැකසුම්' : 'Commissioner Settings'}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setIsCommissionerModalOpen(false)}
                  className="text-slate-300 hover:text-white p-1 rounded-lg"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={(e) => void handleSaveCommissioner(e)} className="p-6 space-y-4 text-xs">
                <p className="text-slate-600 leading-relaxed">
                  {lang === 'si'
                    ? 'මෙහි වෙනස් කරනු ලබන කොමසාරිස් නම සහ තනතුර මඟින් අනාගතයේ නිර්මාණය කරනු ලබන නව ගිවිසුම් පමණක් ස්වයංක්‍රීයව යාවත්කාලීන වේ. පවතින ඓතිහාසික ගිවිසුම්වල පැරණි අගයන් ආරක්ෂා වේ.'
                    : 'Updating these settings affects future new agreements only while preserving historical agreements.'}
                </p>

                <div>
                  <label htmlFor="comm-name-input" className="block font-semibold text-slate-700 mb-1">
                    {lang === 'si' ? 'කොමසාරිස් නම' : 'Commissioner Name'}
                  </label>
                  <input
                    id="comm-name-input"
                    type="text"
                    required
                    value={tempCommName}
                    onChange={(e) => setTempCommName(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#0F2942]"
                  />
                </div>

                <div>
                  <label htmlFor="comm-pos-input" className="block font-semibold text-slate-700 mb-1">
                    {lang === 'si' ? 'තනතුර' : 'Position'}
                  </label>
                  <input
                    id="comm-pos-input"
                    type="text"
                    required
                    value={tempCommPos}
                    onChange={(e) => setTempCommPos(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#0F2942]"
                  />
                </div>

                <div className="pt-2 flex justify-end gap-3 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => setIsCommissionerModalOpen(false)}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                  >
                    {lang === 'si' ? 'අවලංගු කරන්න' : 'Cancel'}
                  </button>
                  <button
                    type="submit"
                    disabled={savingCommissioner}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] disabled:opacity-60 rounded-lg shadow-xs"
                  >
                    {savingCommissioner
                      ? lang === 'si'
                        ? 'සුරකිමින්...'
                        : 'Saving...'
                      : lang === 'si'
                      ? 'සුරකින්න'
                      : 'Save Settings'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Confirmation Dialog: Finalize & Mark Signed (Requirements 4, 5, 8) */}
        {confirmSignId && !isOfficer && (() => {
          const targetAgreement = agreements.find((a) => a.id === confirmSignId);
          const targetPdf = targetAgreement ? signedPdfMap[targetAgreement.id] : null;

          return (
            <div
              role="dialog"
              aria-modal="true"
              className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
            >
              <div className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-md w-full p-6 space-y-4 text-xs">
                <h3 className="text-base font-bold text-[#0F2942]">
                  {lang === 'si'
                    ? 'අත්සන් කළ ගිවිසුමක් ලෙස තහවුරු කරන්නද?'
                    : 'Confirm as Signed Agreement?'}
                </h3>

                {targetAgreement && (
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-500">
                        {lang === 'si' ? 'ගිවිසුම් අංකය:' : 'File Number:'}
                      </span>
                      <span className="font-mono font-bold text-slate-800">
                        {targetAgreement.fileNumber}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">
                        {lang === 'si' ? 'ව්‍යාපෘතිය:' : 'Project:'}
                      </span>
                      <span
                        className="font-medium text-slate-800 truncate max-w-[200px]"
                        title={targetAgreement.projectName}
                      >
                        {targetAgreement.projectName}
                      </span>
                    </div>
                    {targetPdf ? (
                      <div className="flex items-center gap-1.5 pt-1.5 text-emerald-800 font-semibold border-t border-slate-200">
                        <FileCheck2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span className="truncate">
                          {lang === 'si'
                            ? `අමුණා ඇති PDF: ${targetPdf.fileName}`
                            : `Attached PDF: ${targetPdf.fileName}`}
                        </span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 pt-1.5 text-red-700 font-semibold border-t border-slate-200">
                        <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                        <span>
                          {lang === 'si'
                            ? 'අත්සන් කළ PDF ගොනුවක් උඩුගත කර නොමැත!'
                            : 'No signed PDF attached!'}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                <p className="text-slate-600 leading-relaxed">
                  {lang === 'si'
                    ? 'මෙම ගිවිසුම "Signed" ලෙස තහවුරු කළ පසු, මුල් ගිවිසුම් අංකය, දිනය, මුදල සහ අනෙකුත් අන්තර්ගතය වෙනස් කිරීමට හෝ මැකීමට නොහැකි වන පරිදි ආරක්ෂා කෙරේ. ඉන්පසු අවශ්‍ය වෙනස්කම් අතිරේක ගිවිසුම් (Amendments) මඟින් පමණක් සිදු කළ යුතුය.'
                    : 'Once confirmed as Signed, this agreement is permanently locked and protected against direct edits or deletion. Subsequent changes must be recorded as Amendments.'}
                </p>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => setConfirmSignId(null)}
                    className="px-4 py-2 font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                  >
                    {lang === 'si' ? 'අවලංගු කරන්න' : 'Cancel'}
                  </button>
                  <button
                    type="button"
                    disabled={busyAction || !targetPdf}
                    onClick={() => void handleConfirmSign()}
                    className="px-4 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg shadow-xs cursor-pointer"
                  >
                    {busyAction
                      ? lang === 'si'
                        ? 'තහවුරු කරමින්...'
                        : 'Confirming...'
                      : lang === 'si'
                      ? 'ඔව්, අත්සන් කළ ගිවිසුමක් ලෙස තහවුරු කරන්න'
                      : 'Confirm as Signed Agreement'}
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Hidden file input for signed PDF upload */}
        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file && targetUploadAgreement) {
              void handleUploadSignedPdf(targetUploadAgreement, file);
            }
            e.target.value = '';
          }}
        />

        {/* Signed PDF Document Viewer Modal (Requirement 7) */}
        {previewingSignedPdf && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-900/80 backdrop-blur-xs"
          >
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-4xl w-full flex flex-col max-h-[92vh] overflow-hidden">
              {/* Header */}
              <div className="bg-[#0F2942] text-white px-5 py-3.5 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2.5 overflow-hidden">
                  <FileText className="w-5 h-5 text-amber-300 shrink-0" />
                  <div className="min-w-0">
                    <h3 className="font-bold text-sm truncate">
                      {lang === 'si'
                        ? 'අත්සන් කළ ගිවිසුම් PDF ලියවිල්ල'
                        : 'Signed Agreement PDF Document'}
                    </h3>
                    <p className="text-[11px] text-slate-300 font-mono truncate">
                      {previewingSignedPdf.agreement.fileNumber} ·{' '}
                      {previewingSignedPdf.metadata.fileName} (
                      {formatFileSize(previewingSignedPdf.metadata.fileSize)})
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <a
                    href={previewingSignedPdf.blobUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-white/10 hover:bg-white/20 rounded-lg transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">
                      {lang === 'si' ? 'නව ටැබයකින්' : 'New Tab'}
                    </span>
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleDownloadPdf(previewingSignedPdf.agreement)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F2942] bg-amber-300 hover:bg-amber-200 rounded-lg transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{lang === 'si' ? 'බාගන්න' : 'Download'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleClosePdfViewer}
                    aria-label="Close"
                    className="p-1.5 text-slate-300 hover:text-white rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* PDF Viewer Frame */}
              <div className="flex-1 min-h-[480px] h-[72vh] bg-slate-100 p-2 sm:p-4 overflow-hidden">
                <iframe
                  src={previewingSignedPdf.blobUrl}
                  title={previewingSignedPdf.metadata.fileName}
                  className="w-full h-full min-h-[450px] border border-slate-300 rounded-xl bg-white shadow-inner"
                />
              </div>
            </div>
          </div>
        )}

        {/* Confirmation Dialog: Delete Draft */}
        {confirmDeleteId && !isOfficer && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
          >
            <div className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-md w-full p-6 space-y-4 text-xs">
              <h3 className="text-base font-bold text-red-900">
                {lang === 'si' ? 'කෙටුම්පත් ගිවිසුම ඉවත් කරන්නද?' : 'Delete Draft Agreement?'}
              </h3>
              <p className="text-slate-600 leading-relaxed">
                {lang === 'si'
                  ? 'තෝරාගත් කෙටුම්පත් ගිවිසුම ස්ථිරවම ඉවත් වනු ඇත. කලින් නිකුත් කළ ගොනු අංක අනුපිළිවෙල නොවෙනස්ව පවතී.'
                  : 'This draft agreement will be permanently deleted. Previously issued file numbers remain unaffected.'}
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => setConfirmDeleteId(null)}
                  className="px-4 py-2 font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  {lang === 'si' ? 'අවලංගු කරන්න' : 'Cancel'}
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void handleConfirmDeleteDraft()}
                  className="px-4 py-2 font-semibold text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg"
                >
                  {busyAction
                    ? lang === 'si'
                      ? 'ඉවත් කරමින්...'
                      : 'Deleting...'
                    : lang === 'si'
                    ? 'ඔව්, ඉවත් කරන්න'
                    : 'Delete Draft'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Editor Modal (Admin Only) */}
        {isEditorOpen && !isOfficer && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
          >
            <div className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-2xl w-full overflow-hidden">
              <div className="px-6 py-4 bg-[#0F2942] text-white flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <FileSignature className="w-5 h-5 text-amber-300" />
                  <h2 className="text-base font-bold">
                    {editingId
                      ? lang === 'si'
                        ? 'කෙටුම්පත් ගිවිසුම සංස්කරණය'
                        : 'Edit Draft Agreement'
                      : lang === 'si'
                      ? 'නව ගිවිසුමක් ලියාපදිංචි කිරීම'
                      : 'Register New Agreement'}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setIsEditorOpen(false)}
                  aria-label="Close"
                  className="text-slate-300 hover:text-white p-1 rounded-lg transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form
                onSubmit={(e) => void handleSaveAgreement(e)}
                className="p-6 space-y-4 max-h-[80vh] overflow-y-auto text-xs"
              >
                {formError && (
                  <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-800 leading-relaxed">
                    {formError}
                  </div>
                )}

                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
                  <div className="space-y-1.5">
                    <span className="block font-bold text-slate-800">
                      {lang === 'si'
                        ? 'වැය ශීර්ෂය / ව්‍යාපෘති සම්බන්ධතා ආකාරය *'
                        : 'Project or Expenditure Head Link *'}
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        aria-pressed={linkMode === 'project'}
                        onClick={() => handleLinkModeChange('project')}
                        className={`px-3 py-2 text-left rounded-lg border transition-colors ${
                          linkMode === 'project'
                            ? 'bg-[#0F2942] text-white border-[#0F2942] shadow-xs'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                        }`}
                      >
                        <span className="block font-semibold">
                          {lang === 'si'
                            ? 'ලියාපදිංචි ව්‍යාපෘතියක් තෝරන්න'
                            : 'Link to Registered Project'}
                        </span>
                        <span
                          className={`block text-[11px] mt-0.5 ${
                            linkMode === 'project' ? 'text-slate-200' : 'text-slate-500'
                          }`}
                        >
                          {lang === 'si'
                            ? 'අයවැය යටතේ දැනටමත් ලියාපදිංචි කළ ව්‍යාපෘතියක්'
                            : 'Project already registered in Heads & Budget'}
                        </span>
                      </button>

                      <button
                        type="button"
                        aria-pressed={linkMode === 'head'}
                        onClick={() => handleLinkModeChange('head')}
                        className={`px-3 py-2 text-left rounded-lg border transition-colors ${
                          linkMode === 'head'
                            ? 'bg-[#0F2942] text-white border-[#0F2942] shadow-xs'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                        }`}
                      >
                        <span className="block font-semibold">
                          {lang === 'si'
                            ? 'වැය ශීර්ෂය සෘජුව තෝරන්න'
                            : 'Link Directly to Expenditure Head'}
                        </span>
                        <span
                          className={`block text-[11px] mt-0.5 ${
                            linkMode === 'head' ? 'text-slate-200' : 'text-slate-500'
                          }`}
                        >
                          {lang === 'si'
                            ? 'ව්‍යාපෘතිය තවම ලියාපදිංචි කර නොමැති නම්'
                            : 'Use when project is not yet registered under a head'}
                        </span>
                      </button>
                    </div>
                  </div>

                  {linkMode === 'project' ? (
                    <div className="space-y-2">
                      <label htmlFor="link-contract-select" className="block font-semibold text-slate-700">
                        {lang === 'si'
                          ? 'ලියාපදිංචි කළ ව්‍යාපෘතිය / කර්මාන්තය *'
                          : 'Registered Allocated Project / Work *'}
                      </label>
                      <select
                        id="link-contract-select"
                        value={selectedContractId}
                        onChange={(e) => handleContractSelect(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:border-[#0F2942]"
                      >
                        <option value="">
                          {lang === 'si'
                            ? '-- ලියාපදිංචි කළ ව්‍යාපෘතිය තෝරන්න --'
                            : '-- Select registered allocated project/work --'}
                        </option>
                        {selectableContractsForAgreement.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.projectNumber ? `[${c.projectNumber}] ` : ''}
                            {c.projectName} ({formatCents(c.contractAmountCents)})
                          </option>
                        ))}
                      </select>
                      {selectableContractsForAgreement.length === 0 && (
                        <p className="text-[11px] text-amber-800">
                          {lang === 'si'
                            ? 'තවම ලියාපදිංචි කළ ව්‍යාපෘති නොමැත. ව්‍යාපෘතිය පසුව ලියාපදිංචි කරන්නේ නම් ඉහත "වැය ශීර්ෂය සෘජුව තෝරන්න" භාවිතා කරන්න.'
                            : 'No registered projects found yet. Use "Link Directly to Expenditure Head" above if this work begins before project registration.'}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <label htmlFor="link-head-select" className="block font-semibold text-slate-700">
                        {lang === 'si'
                          ? 'වැය ශීර්ෂය / උප ශීර්ෂය තෝරන්න *'
                          : 'Select Existing Expenditure Head / Subhead *'}
                      </label>
                      <select
                        id="link-head-select"
                        value={expenditureHeadId}
                        onChange={(e) => {
                          setFormError(null);
                          setSelectedContractId('');
                          setExpenditureHeadId(e.target.value);
                        }}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:border-[#0F2942]"
                      >
                        <option value="">
                          {lang === 'si'
                            ? '-- පවතින වැය ශීර්ෂය තෝරන්න --'
                            : '-- Select existing expenditure head --'}
                        </option>
                        {selectableHeadsForAgreement.map((h) => (
                          <option key={h.id} value={h.id}>
                            {h.parentHeadId ? `↳ ${h.code} — ${h.name}` : `${h.code} — ${h.name}`}
                            {!h.isActive ? (lang === 'si' ? ' (අක්‍රිය)' : ' (Inactive)') : ''}
                          </option>
                        ))}
                      </select>
                      {selectableHeadsForAgreement.length === 0 && (
                        <p className="text-[11px] text-amber-800">
                          {lang === 'si'
                            ? 'තවම වැය ශීර්ෂ ඇතුළත් කර නොමැත. පළමුව "වැය ශීර්ෂ හා අයවැය" කොටසේ අදාළ වැය ශීර්ෂය එක් කරන්න.'
                            : 'No expenditure heads found yet. Add the expenditure head in "Heads & Budget" first.'}
                        </p>
                      )}
                    </div>
                  )}

                  {activeAgreementHeadDisplay && (
                    <div
                      className={`p-2.5 rounded-md border text-[11px] space-y-0.5 ${
                        linkMode === 'project'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : 'bg-blue-50 border-blue-200 text-blue-900'
                      }`}
                    >
                      <p className="font-semibold">
                        {linkMode === 'project'
                          ? lang === 'si'
                            ? 'සම්බන්ධතාවය: ලියාපදිංචි ව්‍යාපෘතිය හරහා වැය ශීර්ෂයට සම්බන්ධයි'
                            : 'Link Type: Linked via Registered Project'
                          : lang === 'si'
                          ? 'සම්බන්ධතාවය: වැය ශීර්ෂයට සෘජුව සම්බන්ධයි (ලියාපදිංචි ව්‍යාපෘතියක් නොමැත)'
                          : 'Link Type: Linked Directly to Expenditure Head (No Registered Project)'}
                      </p>
                      <p>
                        {lang === 'si' ? 'වැය ශීර්ෂය: ' : 'Expenditure Head: '}
                        {activeAgreementHeadDisplay}
                      </p>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="col-span-2">
                    <label
                      htmlFor={editingId ? 'file-number-input' : 'agreement-sequence-input'}
                      className="block font-semibold text-slate-700 mb-1"
                    >
                      {editingId
                        ? lang === 'si'
                          ? 'ගොනු අංකය (සුරැකි අංකය වෙනස් කළ නොහැක)'
                          : 'File Number (Locked After Save)'
                        : lang === 'si'
                        ? 'ගොනු අංකය (ස්වයංක්‍රීය අංකය — සුරැකීමට පෙර වෙනස් කළ හැක) *'
                        : 'Agreement File Number (Auto-Suggested — Editable Before Saving) *'}
                    </label>
                    {editingId ? (
                      <>
                        <input
                          id="file-number-input"
                          type="text"
                          readOnly
                          value={fileNumberPreview}
                          className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-slate-100 text-slate-700 font-mono cursor-not-allowed"
                        />
                        <span className="text-[11px] text-slate-500 mt-0.5 block">
                          {lang === 'si'
                            ? 'සුරැකි ගිවිසුම්වල ගොනු අංකය වෙනස් කළ නොහැක.'
                            : 'Existing saved agreement file numbers remain immutable.'}
                        </span>
                      </>
                    ) : (
                      <>
                        <div className="flex items-center gap-1.5">
                          <span className="px-3 py-2 border border-slate-300 rounded-lg bg-slate-100 text-slate-600 font-mono shrink-0">
                            {AGREEMENT_FILE_PREFIX}/
                          </span>
                          <input
                            id="agreement-sequence-input"
                            type="number"
                            min={1}
                            step={1}
                            required
                            value={sequenceInput}
                            onChange={(e) => {
                              setFormError(null);
                              setSequenceInput(e.target.value);
                            }}
                            className={`w-32 px-3 py-2 border rounded-lg font-mono focus:outline-none ${
                              isNewFileNumberDuplicate || (!parsedNewSequence && sequenceInput.trim() !== '')
                                ? 'border-red-400 bg-red-50 text-red-900 focus:border-red-600'
                                : 'border-slate-300 bg-white text-slate-900 focus:border-[#0F2942]'
                            }`}
                          />
                          <span className="px-3 py-2 border border-slate-300 rounded-lg bg-slate-100 text-slate-600 font-mono shrink-0">
                            /{activeModalYear}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          {isNewFileNumberDuplicate ? (
                            <span className="text-red-700 font-semibold">
                              {lang === 'si'
                                ? `අවවාදයයි: ${liveNewFileNumber} දැනටමත් පවතී. වෙනත් අංකයක් තෝරන්න.`
                                : `Duplicate error: ${liveNewFileNumber} already exists.`}
                            </span>
                          ) : !parsedNewSequence ? (
                            <span className="text-red-700 font-semibold">
                              {lang === 'si'
                                ? '1 හෝ ඊට වැඩි පූර්ණ සංඛ්‍යාවක් ඇතුළත් කරන්න.'
                                : 'Enter a valid whole number (1 or greater).'}
                            </span>
                          ) : (
                            <span className="text-slate-600">
                              {lang === 'si' ? 'සුරැකෙන ගොනු අංකය:' : 'Assigned file number:'}{' '}
                              <strong className="font-mono text-[#0F2942]">{liveNewFileNumber}</strong>
                            </span>
                          )}
                          <span className="text-slate-500">
                            {lang === 'si'
                              ? 'ද්විත්ව අංක වැළැක්වීම සඳහා ගනුදෙනුව තුළ සුරක්ෂිත කෙරේ'
                              : 'Protected atomically against duplicates on save'}
                          </span>
                        </div>
                      </>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="agreement-date-input"
                      className="block font-semibold text-slate-700 mb-1"
                    >
                      {lang === 'si' ? 'අත්සන් කළ දිනය *' : 'Signing Date *'}
                    </label>
                    <input
                      id="agreement-date-input"
                      type="date"
                      required
                      value={agreementDate}
                      onChange={(e) => setAgreementDate(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#0F2942]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="project-number-input"
                      className="block font-semibold text-slate-700 mb-1"
                    >
                      {lang === 'si' ? 'ව්‍යාපෘති අංකය (විකල්ප)' : 'Project Number (Optional)'}
                    </label>
                    <input
                      id="project-number-input"
                      type="text"
                      value={projectNumber}
                      onChange={(e) => setProjectNumber(e.target.value)}
                      placeholder="PRJ/2026/01"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#0F2942]"
                    />
                  </div>

                  <div className="col-span-2">
                    <label
                      htmlFor="project-name-input"
                      className="block font-semibold text-slate-700 mb-1"
                    >
                      {lang === 'si' ? 'ව්‍යාපෘති නාමය *' : 'Project Name *'}
                    </label>
                    <input
                      id="project-name-input"
                      type="text"
                      required
                      value={projectName}
                      onChange={(e) => setProjectName(e.target.value)}
                      placeholder={lang === 'si' ? 'ව්‍යාපෘතියේ සම්පූර්ණ නම' : 'Full Project Name'}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#0F2942]"
                    />
                  </div>



                  <div>
                    <label
                      htmlFor="contract-amount-input"
                      className="block font-semibold text-slate-700 mb-1"
                    >
                      {lang === 'si' ? 'කොන්ත්‍රාත් මුදල (රු.) *' : 'Contract Amount (LKR) *'}
                    </label>
                    <input
                      id="contract-amount-input"
                      type="text"
                      required
                      value={contractAmountInput}
                      onChange={(e) => setContractAmountInput(e.target.value)}
                      placeholder="2,500,000.00"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-mono-tabular focus:outline-none focus:border-[#0F2942]"
                    />
                  </div>
                  <div className="flex flex-col justify-end">
                    <span className="text-[11px] text-slate-500">
                      {lang === 'si' ? 'කොමසාරිස්:' : 'Commissioner:'}{' '}
                      <strong className="text-slate-700">
                        {editingId
                          ? agreements.find((a) => a.id === editingId)?.commissionerName ||
                            commissionerSettings.name
                          : commissionerSettings.name}
                      </strong>
                    </span>
                  </div>

                  {/* Live Calculations Preview */}
                  {editorParsedAmount.valid && editorParsedAmount.cents > 0 && (
                    <div className="col-span-2 p-3 bg-amber-50/70 border border-amber-200/80 rounded-lg space-y-1.5 text-[11px]">
                      <p className="text-amber-950">
                        <strong>{lang === 'si' ? 'මුදල අක්ෂරයෙන්:' : 'Amount in words:'}</strong>{' '}
                        {centsToSinhalaCurrencyWords(editorParsedAmount.cents)}
                      </p>
                      <p className="text-amber-950">
                        <strong>
                          {lang === 'si' ? 'ආරක්ෂක ඇප මුදල (1%):' : 'Security Deposit (1%):'}
                        </strong>{' '}
                        රු. {formatCents(editorSecurityDepositCents)} (
                        {centsToSinhalaCurrencyWords(editorSecurityDepositCents)})
                      </p>
                      <p className="text-amber-950">
                        <strong>
                          {lang === 'si' ? 'ප්‍රමාද ගාස්තුව (දිනකට):' : 'Delay Charge (per day):'}
                        </strong>{' '}
                        රු. {formatCents(editorDelayChargeCents)} (
                        {centsToSinhalaCurrencyWords(editorDelayChargeCents)})
                      </p>
                    </div>
                  )}

                  <div className="col-span-2">
                    <label
                      htmlFor="contractor-name-input"
                      className="block font-semibold text-slate-700 mb-1"
                    >
                      {lang === 'si'
                        ? 'කොන්ත්‍රාත්කරු / සමිතියේ නම *'
                        : 'Contractor / Society Name *'}
                    </label>
                    <input
                      id="contractor-name-input"
                      type="text"
                      required
                      value={contractorName}
                      onChange={(e) => setContractorName(e.target.value)}
                      placeholder={
                        lang === 'si' ? 'සමිතිය හෝ ආයතනයේ නම' : 'Society or Organization Name'
                      }
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#0F2942]"
                    />
                  </div>
                  <div className="col-span-2">
                    <label
                      htmlFor="contractor-address-input"
                      className="block font-semibold text-slate-700 mb-1"
                    >
                      {lang === 'si' ? 'ලිපිනය' : 'Address'}
                    </label>
                    <input
                      id="contractor-address-input"
                      type="text"
                      value={contractorAddress}
                      onChange={(e) => setContractorAddress(e.target.value)}
                      placeholder={lang === 'si' ? 'ලිපිනය' : 'Address'}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#0F2942]"
                    />
                  </div>

                  {/* Completion Period (measured from signing date) */}
                  <div className="col-span-2 bg-slate-50 p-3 rounded-lg border border-slate-200 space-y-2">
                    <span className="font-bold text-slate-800 block">
                      {lang === 'si'
                        ? 'සම්පූර්ණ කළ යුතු කාලය (අත්සන් කළ දින සිට — මාස, දින හෝ දෙකම):'
                        : 'Completion Period (from signing date — months, days, or both):'}
                    </span>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="comp-months-input"
                          className="block text-[11px] text-slate-600 mb-1"
                        >
                          {lang === 'si' ? 'මාස ගණන' : 'Months'}
                        </label>
                        <input
                          id="comp-months-input"
                          type="number"
                          min={0}
                          value={completionMonths}
                          onChange={(e) => setCompletionMonths(parseInt(e.target.value, 10) || 0)}
                          className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:border-[#0F2942]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="comp-days-input"
                          className="block text-[11px] text-slate-600 mb-1"
                        >
                          {lang === 'si' ? 'දින ගණන' : 'Days'}
                        </label>
                        <input
                          id="comp-days-input"
                          type="number"
                          min={0}
                          value={completionDays}
                          onChange={(e) => setCompletionDays(parseInt(e.target.value, 10) || 0)}
                          className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:border-[#0F2942]"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Maintenance Period */}
                  <div className="col-span-2 bg-slate-50 p-3 rounded-lg border border-slate-200 space-y-2">
                    <span className="font-bold text-slate-800 block">
                      {lang === 'si'
                        ? 'නඩත්තු කාලය (ස්ථාන 2ටම යෙදේ — මාස, දින හෝ දෙකම):'
                        : 'Maintenance Period (Populates both locations — months, days, or both):'}
                    </span>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="maint-months-input"
                          className="block text-[11px] text-slate-600 mb-1"
                        >
                          {lang === 'si' ? 'මාස ගණන' : 'Months'}
                        </label>
                        <input
                          id="maint-months-input"
                          type="number"
                          min={0}
                          value={maintenanceMonths}
                          onChange={(e) => setMaintenanceMonths(parseInt(e.target.value, 10) || 0)}
                          className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:border-[#0F2942]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="maint-days-input"
                          className="block text-[11px] text-slate-600 mb-1"
                        >
                          {lang === 'si' ? 'දින ගණන' : 'Days'}
                        </label>
                        <input
                          id="maint-days-input"
                          type="number"
                          min={0}
                          value={maintenanceDays}
                          onChange={(e) => setMaintenanceDays(parseInt(e.target.value, 10) || 0)}
                          className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:border-[#0F2942]"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                <div className="pt-2 flex items-center justify-end gap-3 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => setIsEditorOpen(false)}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                  >
                    {lang === 'si' ? 'අවලංගු කරන්න' : 'Cancel'}
                  </button>
                  <button
                    type="submit"
                    disabled={savingAgreement}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] disabled:opacity-60 rounded-lg transition-colors shadow-xs"
                  >
                    {savingAgreement
                      ? lang === 'si'
                        ? 'සුරකිමින්...'
                        : 'Saving...'
                      : editingId
                      ? lang === 'si'
                        ? 'කෙටුම්පත යාවත්කාලීන කරන්න'
                        : 'Update Draft'
                      : lang === 'si'
                      ? 'කෙටුම්පත සුරකින්න'
                      : 'Save Draft'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>

      {/* Printable / Downloadable Document Overlays (Rendered outside no-print wrapper) */}
      {showSixPageDoc && (
        <AgreementSixPageDocument
          agreement={showSixPageDoc}
          lang={lang}
          isAdmin={!isOfficer}
          onClose={() => setShowSixPageDoc(null)}
        />
      )}

      {viewingAmendmentDoc && (
        <AgreementAmendmentDocument
          agreement={viewingAmendmentDoc.agreement}
          amendment={viewingAmendmentDoc.amendment}
          lang={lang}
          onClose={() => setViewingAmendmentDoc(null)}
        />
      )}

      {/* Hidden restore file input */}
      <input
        ref={restoreInputRef}
        type="file"
        accept=".zip,application/zip"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            void handleFileSelectedForRestore(file);
          }
          e.target.value = '';
        }}
      />

      {/* Restore Preview Modal */}
      {restorePreviewData && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
        >
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-2xl w-full overflow-hidden flex flex-col max-h-[85vh]">
            <div className="px-6 py-4 bg-[#0F2942] text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <RefreshCw className="w-5 h-5 text-amber-300" />
                <h3 className="font-bold text-sm">
                  {lang === 'si' ? 'බැකප් ප්‍රතිස්ථාපන පෙරදසුන (Restore Preview)' : 'Backup Restore Preview'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setRestorePreviewData(null)}
                className="text-slate-300 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs overflow-y-auto flex-1">
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-900 space-y-1">
                <p className="font-bold">
                  {lang === 'si' ? 'ආරක්ෂක පාලන ක්‍රියාත්මකයි:' : 'Safety Guarantees Active:'}
                </p>
                <p className="text-[11px]">
                  {lang === 'si'
                    ? 'පවතින ගිවිසුම් වාර්තා හෝ අංක කිසිවක් overwrite නොකෙරේ. දැනටමත් PDF එකක් ඇති හෝ ගිවිසුමක් නොමැති PDF ස්වයංක්‍රීයව මඟහැරී conflict/skipped ලෙස සටහන් වේ.'
                    : 'Existing records are protected against overwriting. Existing PDFs are preserved and marked as conflicts.'}
                </p>
              </div>

              <div className="space-y-2">
                <p className="font-bold text-slate-800">
                  {lang === 'si' ? 'පරීක්ෂා කළ ගොනු ලැයිස්තුව:' : 'Inspected Files List:'}
                </p>
                <div className="border border-slate-200 rounded-lg overflow-hidden divide-y divide-slate-200 max-h-60 overflow-y-auto">
                  {restorePreviewData.items.map((it, idx) => (
                    <div key={idx} className="p-2.5 flex items-center justify-between gap-3 bg-white">
                      <div className="min-w-0">
                        <p className="font-mono font-bold text-slate-800">{it.fileNumber}</p>
                        <p className="text-[11px] text-slate-500 truncate">{it.fileName}</p>
                      </div>
                      <div>
                        {it.status === 'ready_to_restore' && (
                          <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-300">
                            {lang === 'si' ? 'ප්‍රතිස්ථාපනය කළ හැක' : 'Ready to Restore'}
                          </span>
                        )}
                        {it.status === 'conflict_exists' && (
                          <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-300" title={it.reason}>
                            {lang === 'si' ? 'ගැටළුවක් (Conflict)' : 'Conflict'}
                          </span>
                        )}
                        {it.status === 'skipped_no_record' && (
                          <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-300" title={it.reason}>
                            {lang === 'si' ? 'ගිවිසුම නොමැත (Skipped)' : 'No Record'}
                          </span>
                        )}
                        {it.status === 'checksum_mismatch' && (
                          <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-red-100 text-red-800 border border-red-300" title={it.reason}>
                            {lang === 'si' ? 'දෝෂයකි (Checksum Error)' : 'Checksum Error'}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setRestorePreviewData(null)}
                className="px-4 py-2 font-semibold text-slate-700 bg-slate-200 hover:bg-slate-300 rounded-lg cursor-pointer"
              >
                {lang === 'si' ? 'අවලංගු කරන්න' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={restoringBusy}
                onClick={() => void handleExecuteRestore()}
                className="px-4 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg shadow-xs cursor-pointer"
              >
                {restoringBusy
                  ? lang === 'si'
                    ? 'ප්‍රතිස්ථාපනය වෙමින්...'
                    : 'Restoring...'
                  : lang === 'si'
                  ? 'ප්‍රතිස්ථාපනය තහවුරු කරන්න'
                  : 'Confirm Restore'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
