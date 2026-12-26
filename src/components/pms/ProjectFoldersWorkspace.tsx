import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  FileCheck2,
  FolderOpen,
  Lock,
  Plus,
  Printer,
  Send,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { AgreementRecord } from '../../types/agreement';
import type { BudgetLedgerSnapshot } from '../../types/budget';
import type {
  ProjectDocument,
  ProjectDocumentSection,
  ProjectFolder,
  RoutingActionType,
  SignedAgreementExtraction,
  UnifiedPmsState,
} from '../../types/unifiedPms';
import type { AppView, Language, VoucherRecord } from '../../types/voucher';
import {
  buildCombinedProjectFileIndex,
  cancelSavedDocument,
  closeProjectFolder,
  completeRoutingAction,
  createDocumentRouting,
  createProjectFolder,
  getSriLankaDateIso,
  promoteFolderToPermanentAgreementNumber,
  resolveRecipientsForDesignation,
  saveProjectDocument,
  saveVerifiedAgreementExtraction,
  transferProjectSubjectClerk,
} from '../../services/projectFolderService';
import { formatCents, parseLkrInputToCents } from '../../utils/currency';

interface ProjectFoldersWorkspaceProps {
  lang: Language;
  isOfficer: boolean;
  pmsState: UnifiedPmsState;
  agreements: AgreementRecord[];
  vouchers: VoucherRecord[];
  budgetSnapshot: BudgetLedgerSnapshot;
  selectedFolderId: string | null;
  openCreateModalOnMount?: boolean;
  currentOfficerId: string;
  currentUserLabel: string;
  onSelectFolder: (folderId: string | null) => void;
  onClearCreateModalFlag?: () => void;
  onUpdatePmsState: (next: UnifiedPmsState) => void;
  onNavigateModule: (view: AppView) => void;
}

const SECTION_TABS: Array<{ id: ProjectDocumentSection; labelSi: string; labelEn: string }> = [
  { id: 'letters', labelSi: 'ලිපි හා ලේඛන', labelEn: 'Letters & Docs' },
  { id: 'estimates', labelSi: 'ඇස්තමේන්තු', labelEn: 'Estimates' },
  { id: 'fsc', labelSi: 'මුදල් කාරක සභාව', labelEn: 'Finance Committee' },
  { id: 'agreement', labelSi: 'ගිවිසුම', labelEn: 'Agreement' },
  { id: 'vouchers', labelSi: 'වවුචර් හා ගෙවීම්', labelEn: 'Vouchers & Payments' },
  { id: 'progress', labelSi: 'වැඩ ප්‍රගති වාර්තා', labelEn: 'Work Progress' },
  { id: 'bills', labelSi: 'බිල්පත්', labelEn: 'Bills' },
  { id: 'completion', labelSi: 'වැඩ අවසන් වාර්තාව', labelEn: 'Completion Report' },
  { id: 'deposits', labelSi: 'තැන්පතු / ඇපකර', labelEn: 'Deposits & Guarantees' },
  { id: 'project_file', labelSi: 'සම්පූර්ණ ව්‍යාපෘති ගොනුව', labelEn: 'Complete Project File' },
];

const ROUTING_ACTIONS: Array<{ id: RoutingActionType; labelSi: string; labelEn: string }> = [
  { id: 'recommend_and_return', labelSi: 'නිර්දේශ කර ආපසු යවන්න', labelEn: 'Recommend & Return' },
  { id: 'approve_and_return', labelSi: 'අනුමත කර ආපසු යවන්න', labelEn: 'Approve & Return' },
  { id: 'reject_and_return', labelSi: 'ප්‍රතික්ෂේප කර ආපසු යවන්න (හේතුව අනිවාර්යයි)', labelEn: 'Reject & Return (Reason required)' },
  { id: 'return_for_correction', labelSi: 'නිවැරදි කිරීමට ආපසු යවන්න', labelEn: 'Return for Correction' },
  { id: 'provide_info_and_return', labelSi: 'තොරතුරු සපයා ආපසු යවන්න', labelEn: 'Provide Info & Return' },
  { id: 'forward_and_return', labelSi: 'ඉදිරි කටයුතු නිර්දේශ කර ආපසු යවන්න', labelEn: 'Forward / Recommend Further' },
];

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('File read error'));
    reader.readAsDataURL(file);
  });
}

export function ProjectFoldersWorkspace({
  lang,
  isOfficer,
  pmsState,
  agreements,
  vouchers,
  budgetSnapshot,
  selectedFolderId,
  openCreateModalOnMount,
  currentOfficerId,
  currentUserLabel,
  onSelectFolder,
  onClearCreateModalFlag,
  onUpdatePmsState,
  onNavigateModule,
}: ProjectFoldersWorkspaceProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(Boolean(openCreateModalOnMount));
  const [activeSection, setActiveSection] = useState<ProjectDocumentSection>('letters');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Create folder form
  const [newWorkName, setNewWorkName] = useState('');
  const [newToId, setNewToId] = useState('');
  const [newAtoId, setNewAtoId] = useState('');
  const [newSubjectClerkId, setNewSubjectClerkId] = useState('');
  const [newHeadId, setNewHeadId] = useState('');

  // Subject Clerk transfer form (inside folder view)
  const [showClerkTransferForm, setShowClerkTransferForm] = useState(false);
  const [transferTargetClerkId, setTransferTargetClerkId] = useState('');
  const [transferEffectiveDate, setTransferEffectiveDate] = useState(() => getSriLankaDateIso());
  const [transferReasonInput, setTransferReasonInput] = useState('');

  // Document editor state
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [docTitle, setDocTitle] = useState('');
  const [docSummary, setDocSummary] = useState('');
  const [docPages, setDocPages] = useState('1');
  const [docProgressPct, setDocProgressPct] = useState('0');
  const [docAmountInput, setDocAmountInput] = useState('');
  const [docRefInput, setDocRefInput] = useState('');
  const [docIsReleaseVoucher, setDocIsReleaseVoucher] = useState(false);
  const [docAttachment, setDocAttachment] = useState<{
    name: string;
    mimeType: string;
    size: number;
    dataUrl: string;
  } | null>(null);

  // Routing form
  const [routingDocId, setRoutingDocId] = useState<string>('');
  const [routingDesignationId, setRoutingDesignationId] = useState<string>('');
  const [routingOfficerId, setRoutingOfficerId] = useState<string>('');
  const [routingAction, setRoutingAction] = useState<RoutingActionType>('recommend_and_return');
  const [routingReason, setRoutingReason] = useState('');
  const [routingComments, setRoutingComments] = useState('');

  // Promotion / Extraction state
  const [selectedAgreementToLink, setSelectedAgreementToLink] = useState('');
  const [extractionDraft, setExtractionDraft] = useState<Partial<SignedAgreementExtraction>>({});
  const [humanVerifiedChecked, setHumanVerifiedChecked] = useState(false);

  // Closure gate state
  const [closureDocId, setClosureDocId] = useState('');
  const [closureConfirmed, setClosureConfirmed] = useState(false);

  // Combined project file viewer state
  const [currentCombinedPage, setCurrentCombinedPage] = useState(1);
  const [viewerZoom, setViewerZoom] = useState(100);

  const selectedFolder: ProjectFolder | undefined = pmsState.projectFolders.find(
    (f) => f.id === selectedFolderId
  );

  const filteredFolders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return pmsState.projectFolders.filter((f) => {
      if (!q) return true;
      return (
        f.activeFolderNumber.toLowerCase().includes(q) ||
        f.temporaryFolderNumber.toLowerCase().includes(q) ||
        f.workName.toLowerCase().includes(q)
      );
    });
  }, [pmsState.projectFolders, searchQuery]);

  const toCandidates = pmsState.officers.filter((o) => o.isActive);
  const subjectClerkCandidates = pmsState.officers.filter(
    (o) => o.isActive && (o.roleCode === 'subject_officer' || o.roleCode === 'admin')
  );

  const handleCreateFolder = () => {
    setFeedback(null);
    try {
      const result = createProjectFolder(pmsState, {
        workName: newWorkName,
        assignedTechnicalOfficerId: newToId || pmsState.officers[0]?.id || '',
        assignedAssistantTechnicalOfficerId: newAtoId || pmsState.officers[0]?.id || '',
        subjectOfficerId: newSubjectClerkId || currentOfficerId,
        expenditureHeadId: newHeadId || undefined,
      });
      onUpdatePmsState(result.state);
      setNewWorkName('');
      setNewToId('');
      setNewAtoId('');
      setNewSubjectClerkId('');
      setNewHeadId('');
      setShowCreateModal(false);
      onClearCreateModalFlag?.();
      onSelectFolder(result.folder.id);
      setFeedback({
        type: 'success',
        message:
          lang === 'si'
            ? `ව්‍යාපෘති ගොනුව (${result.folder.activeFolderNumber}) නිර්මාණය කර අදාළ නිලධාරීන්ට දැනුම් දෙන ලදී.`
            : `Created folder ${result.folder.activeFolderNumber} and notified assigned officers.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleTransferFolderClerk = () => {
    if (!selectedFolder) return;
    setFeedback(null);
    try {
      const result = transferProjectSubjectClerk(pmsState, {
        projectFolderId: selectedFolder.id,
        newSubjectOfficerId: transferTargetClerkId,
        effectiveDate: transferEffectiveDate,
        reason: transferReasonInput,
        changedBy: currentUserLabel,
      });
      onUpdatePmsState(result.state);
      setTransferTargetClerkId('');
      setTransferReasonInput('');
      setShowClerkTransferForm(false);
      setFeedback({
        type: 'success',
        message:
          lang === 'si'
            ? `විෂය ලිපිකරු වගකීම ${result.record.newSubjectOfficerName} වෙත මාරු කර පැරණි වගකීම් ඉතිහාසය සුරකින ලදී.`
            : `Transferred Subject Clerk responsibility to ${result.record.newSubjectOfficerName} and preserved history.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  };

  const resetDocForm = () => {
    setEditingDocId(null);
    setDocTitle('');
    setDocSummary('');
    setDocPages('1');
    setDocProgressPct('0');
    setDocAmountInput('');
    setDocRefInput('');
    setDocIsReleaseVoucher(false);
    setDocAttachment(null);
  };

  const handleFilePick = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 700 * 1024) {
      setFeedback({
        type: 'error',
        message:
          lang === 'si'
            ? 'ගොනු ප්‍රමාණය 700 KB සීමාව ඉක්මවයි.'
            : 'Attachment exceeds 700 KB local storage limit.',
      });
      return;
    }
    const dataUrl = await fileToDataUrl(file);
    setDocAttachment({
      name: file.name,
      mimeType: file.type || 'application/octet-stream',
      size: file.size,
      dataUrl,
    });
  };

  const handleSaveDoc = (asDraft: boolean) => {
    if (!selectedFolder || activeSection === 'project_file') return;
    setFeedback(null);
    try {
      const amountParsed = parseLkrInputToCents(docAmountInput, true);
      const result = saveProjectDocument(pmsState, {
        existingId: editingDocId || undefined,
        projectFolderId: selectedFolder.id,
        section: activeSection,
        title: docTitle,
        summary: docSummary,
        createdBy: currentUserLabel,
        asDraft,
        attachmentName: docAttachment?.name,
        attachmentMimeType: docAttachment?.mimeType,
        attachmentSize: docAttachment?.size,
        attachmentDataUrl: docAttachment?.dataUrl,
        estimatedPageCount: Math.max(1, Number(docPages) || 1),
        metadata: {
          progressPercent: activeSection === 'progress' ? Number(docProgressPct) || 0 : undefined,
          estimateNumber: activeSection === 'estimates' ? docRefInput : undefined,
          estimateAmountCents: activeSection === 'estimates' && amountParsed.valid ? amountParsed.cents : undefined,
          fscProposalNumber: activeSection === 'fsc' ? docRefInput : undefined,
          billAmountCents: activeSection === 'bills' && amountParsed.valid ? amountParsed.cents : undefined,
          depositReference: activeSection === 'deposits' ? docRefInput : undefined,
          depositAmountCents: activeSection === 'deposits' && amountParsed.valid ? amountParsed.cents : undefined,
          isReleaseVoucher: activeSection === 'vouchers' ? docIsReleaseVoucher : undefined,
        },
      });
      onUpdatePmsState(result.state);
      resetDocForm();
      setFeedback({
        type: 'success',
        message: asDraft
          ? lang === 'si'
            ? 'කෙටුම්පත සුරකින ලදී (ලේඛන අංකයක් ලබා දී නොමැත).'
            : 'Draft saved (no document number assigned yet).'
          : lang === 'si'
            ? `ලේඛනය සුරකින ලදී — අනුක්‍රමික අංකය: ${result.document.documentCode}`
            : `Document saved — Assigned number: ${result.document.documentCode}`,
      });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleCancelDoc = (docId: string) => {
    const reason = window.prompt(
      lang === 'si' ? 'අවලංගු කිරීමට හේතුව ඇතුළත් කරන්න:' : 'Enter reason for cancellation:'
    );
    if (!reason) return;
    try {
      const next = cancelSavedDocument(pmsState, docId, reason);
      onUpdatePmsState(next);
      setFeedback({
        type: 'success',
        message:
          lang === 'si'
            ? 'ලේඛනය මකා දැමුවේ නැත — අවලංගුයි ලෙස සලකුණු කරන ලදී.'
            : 'Document marked as Cancelled (අවලංගුයි) and preserved.',
      });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handlePromoteAgreement = () => {
    if (!selectedFolder || !selectedAgreementToLink) return;
    const agr = agreements.find((a) => a.id === selectedAgreementToLink);
    if (!agr) return;
    try {
      const next = promoteFolderToPermanentAgreementNumber(pmsState, {
        projectFolderId: selectedFolder.id,
        agreementId: agr.id,
        agreementFileNumber: agr.fileNumber,
        agreementDate: agr.agreementDate,
        agreementAmountCents: agr.contractAmountCents,
        maintenancePeriodMonths: agr.maintenancePeriodMonths,
      });
      onUpdatePmsState(next);
      setExtractionDraft({
        agreementId: agr.id,
        projectFolderId: selectedFolder.id,
        contractorName: agr.contractorName,
        workName: agr.projectName,
        agreementNumber: agr.fileNumber,
        agreementDate: agr.agreementDate,
        agreementAmountCents: agr.contractAmountCents,
        completionDueDate: '',
        maintenancePeriodMonths: agr.maintenancePeriodMonths || 0,
        depositInfo: '',
        retentionInfo: '',
        otherDetails: '',
      });
      setHumanVerifiedChecked(false);
      setFeedback({
        type: 'success',
        message:
          lang === 'si'
            ? `ගොනු අංකය ${agr.fileNumber} ලෙස යාවත්කාලීන කරන ලදී (${selectedFolder.temporaryFolderNumber} ඉතිහාසයේ සුරක්ෂිතයි).`
            : `Promoted folder to ${agr.fileNumber} (${selectedFolder.temporaryFolderNumber} preserved in history).`,
      });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleSaveVerifiedExtraction = () => {
    if (!selectedFolder || !extractionDraft.agreementId) return;
    try {
      const next = saveVerifiedAgreementExtraction(pmsState, {
        agreementId: extractionDraft.agreementId,
        projectFolderId: selectedFolder.id,
        contractorName: extractionDraft.contractorName || '',
        workName: extractionDraft.workName || selectedFolder.workName,
        agreementNumber: extractionDraft.agreementNumber || selectedFolder.activeFolderNumber,
        agreementDate: extractionDraft.agreementDate || '',
        agreementAmountCents: Number(extractionDraft.agreementAmountCents) || 0,
        completionDueDate: extractionDraft.completionDueDate || '',
        maintenancePeriodMonths: Number(extractionDraft.maintenancePeriodMonths) || 0,
        depositInfo: extractionDraft.depositInfo || '',
        retentionInfo: extractionDraft.retentionInfo || '',
        otherDetails: extractionDraft.otherDetails || '',
        verifiedByHuman: humanVerifiedChecked,
        verifiedBy: currentUserLabel,
      });
      onUpdatePmsState(next);
      setFeedback({
        type: 'success',
        message:
          lang === 'si'
            ? 'මිනිස් පරීක්ෂාවෙන් තහවුරු කළ ගිවිසුම් තොරතුරු සුරකින ලදී.'
            : 'Human-verified agreement details saved.',
      });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  };

  const routingResolution = useMemo(() => {
    if (!selectedFolder || !routingDesignationId) {
      return { candidates: [], requiresChoice: false };
    }
    return resolveRecipientsForDesignation(pmsState, selectedFolder, routingDesignationId);
  }, [pmsState, routingDesignationId, selectedFolder]);

  const handleRouteDocument = () => {
    if (!selectedFolder) return;
    const recipientId = routingResolution.autoSelected?.id || routingOfficerId;
    try {
      const result = createDocumentRouting(pmsState, {
        projectFolderId: selectedFolder.id,
        documentId: routingDocId,
        senderOfficerId: currentOfficerId,
        senderLabel: currentUserLabel,
        recipientDesignationId: routingDesignationId,
        recipientOfficerId: recipientId,
        reasonForRouting: routingReason,
        actionType: routingAction,
        comments: routingComments,
      });
      onUpdatePmsState(result.state);
      setRoutingReason('');
      setRoutingComments('');
      setFeedback({
        type: 'success',
        message:
          lang === 'si'
            ? `ලේඛනය (${result.record.documentReference}) ${result.record.recipientLabel} වෙත යොමු කරන ලදී.`
            : `Routed ${result.record.documentReference} to ${result.record.recipientLabel}.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleCompleteRouting = (routingId: string, action: RoutingActionType) => {
    const comment =
      window.prompt(
        lang === 'si'
          ? 'සටහන් / හේතුව ඇතුළත් කරන්න (ප්‍රතික්ෂේප / නිවැරදි කිරීම් සඳහා අනිවාර්යයි):'
          : 'Enter comment / reason (required for reject or correction):'
      ) ?? '';
    try {
      const next = completeRoutingAction(pmsState, {
        routingId,
        actionType: action,
        comments: comment,
        actingOfficerId: currentOfficerId,
      });
      onUpdatePmsState(next);
      setFeedback({
        type: 'success',
        message:
          lang === 'si'
            ? 'ක්‍රියාව අවසන් කර ලේඛනය විෂය භාර නිලධාරී වෙත ආපසු යවන ලදී.'
            : 'Action completed and document returned to Subject Officer.',
      });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleCloseFolder = () => {
    if (!selectedFolder) return;
    try {
      const next = closeProjectFolder(pmsState, {
        projectFolderId: selectedFolder.id,
        releaseVoucherDocId: closureDocId,
        confirmedByOfficerName: currentUserLabel,
        authorizedConfirm: closureConfirmed,
      });
      onUpdatePmsState(next);
      setFeedback({
        type: 'success',
        message:
          lang === 'si'
            ? 'මුදාහැරීමේ වවුචර් PDF සහිතව ව්‍යාපෘති ගොනුව ආරක්ෂිතව වසා දමන ලදී.'
            : 'Project folder closed with verified release voucher PDF.',
      });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  };

  const combinedIndex = useMemo(() => {
    if (!selectedFolder) return { entries: [], totalPages: 0 };
    return buildCombinedProjectFileIndex(pmsState.documents, selectedFolder.id);
  }, [pmsState.documents, selectedFolder]);

  const activeCombinedEntry = useMemo(() => {
    return combinedIndex.entries.find(
      (e) => currentCombinedPage >= e.startPage && currentCombinedPage <= e.endPage
    );
  }, [combinedIndex.entries, currentCombinedPage]);

  const folderDocs = selectedFolder
    ? pmsState.documents.filter((d) => d.projectFolderId === selectedFolder.id)
    : [];
  const sectionDocs = folderDocs.filter((d) => d.section === activeSection);
  const folderRoutings = selectedFolder
    ? pmsState.routingRecords.filter((r) => r.projectFolderId === selectedFolder.id)
    : [];
  const linkedVouchers = selectedFolder
    ? vouchers.filter(
        (v) =>
          v.projectNumber === selectedFolder.activeFolderNumber ||
          v.projectNumber === selectedFolder.permanentAgreementNumber ||
          v.projectNumber === selectedFolder.temporaryFolderNumber
      )
    : [];

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {feedback && (
        <div
          className={`px-4 py-3 rounded-lg text-xs font-medium border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {feedback.message}
        </div>
      )}

      {!selectedFolder ? (
        <>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <h1 className="text-2xl font-bold text-[#0F2942] tracking-tight">
                {lang === 'si' ? 'ව්‍යාපෘති ගොනු ලේඛනය' : 'Project Folders Registry'}
              </h1>
              <p className="text-sm text-slate-600 mt-1">
                {lang === 'si'
                  ? 'තාවකාලික අංකයකින් (TMP-YYYY-NNN) ආරම්භ කර, ගිවිසුම තහවුරු වූ පසු ස්ථිර ගිවිසුම් අංකයට උසස් කරන්න.'
                  : 'Create folders with TMP-YYYY-NNN and promote to permanent agreement number upon confirmation while preserving history.'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={lang === 'si' ? 'ගොනු අංකය / වැඩ නාමය...' : 'Search folder / work name...'}
                className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg w-56"
              />
              {!isOfficer && (
                <button
                  type="button"
                  onClick={() => setShowCreateModal(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] rounded-lg whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{lang === 'si' ? 'නව ව්‍යාපෘති ගොනුව' : 'New Project Folder'}</span>
                </button>
              )}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {filteredFolders.length === 0 ? (
              <div className="py-14 text-center space-y-3">
                <FolderOpen className="w-9 h-9 text-slate-300 mx-auto" />
                <p className="text-sm text-slate-600">
                  {lang === 'si'
                    ? 'තවමත් ව්‍යාපෘති ගොනු නොමැත.'
                    : 'No project folders created yet.'}
                </p>
              </div>
            ) : (
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-3 px-4 font-semibold">{lang === 'si' ? 'ක්‍රියාත්මක අංකය' : 'Active Number'}</th>
                    <th className="py-3 px-4 font-semibold">{lang === 'si' ? 'වැඩ නාමය' : 'Work Name'}</th>
                    <th className="py-3 px-4 font-semibold">{lang === 'si' ? 'තාවකාලික අංකය' : 'Temp Ref'}</th>
                    <th className="py-3 px-4 font-semibold text-right">{lang === 'si' ? 'ප්‍රගතිය' : 'Progress'}</th>
                    <th className="py-3 px-4 font-semibold text-right">{lang === 'si' ? 'තත්ත්වය' : 'Status'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredFolders.map((f) => (
                    <tr
                      key={f.id}
                      onClick={() => {
                        onSelectFolder(f.id);
                        setActiveSection('letters');
                      }}
                      className="hover:bg-slate-50 cursor-pointer"
                    >
                      <td className="py-3 px-4 font-mono font-semibold text-[#0F2942] whitespace-nowrap">
                        {f.activeFolderNumber}
                      </td>
                      <td className="py-3 px-4 text-slate-800">{f.workName}</td>
                      <td className="py-3 px-4 font-mono text-slate-500 whitespace-nowrap">
                        {f.temporaryFolderNumber}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums">{f.physicalProgressPercent}%</td>
                      <td className="py-3 px-4 text-right font-medium">{f.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      ) : (
        <div className="space-y-6">
          {/* Folder Header */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 pb-4">
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => onSelectFolder(null)}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-[#0F2942]"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{lang === 'si' ? 'සියලු ව්‍යාපෘති ගොනු' : 'All Project Folders'}</span>
              </button>
              <h1 className="text-xl font-bold text-[#0F2942]">
                {selectedFolder.activeFolderNumber} — {selectedFolder.workName}
              </h1>
              <p className="text-xs text-slate-600">
                {lang === 'si'
                  ? `තාවකාලික යොමුව: ${selectedFolder.temporaryFolderNumber} · භෞතික ප්‍රගතිය: ${selectedFolder.physicalProgressPercent}% · තත්ත්වය: ${selectedFolder.status}`
                  : `Temp ref: ${selectedFolder.temporaryFolderNumber} · Physical progress: ${selectedFolder.physicalProgressPercent}% · Status: ${selectedFolder.status}`}
              </p>
              <p className="text-xs text-slate-700 font-medium">
                {lang === 'si' ? 'වර්තමාන විෂය ලිපිකරු: ' : 'Current Subject Clerk: '}
                <span className="text-[#0F2942] font-semibold">
                  {pmsState.officers.find((o) => o.id === selectedFolder.subjectOfficerId)
                    ?.displayName || selectedFolder.subjectOfficerId}
                </span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-500">
                {lang === 'si'
                  ? `යොමු ඉතිහාසය: ${selectedFolder.referenceHistory.map((h) => h.number).join(' → ')}`
                  : `History: ${selectedFolder.referenceHistory.map((h) => h.number).join(' → ')}`}
              </span>
              {!isOfficer && (
                <button
                  type="button"
                  onClick={() => setShowClerkTransferForm((prev) => !prev)}
                  className="px-2.5 py-1.5 font-semibold text-[#881337] bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg"
                >
                  {lang === 'si' ? 'විෂය ලිපිකරු මාරු කරන්න' : 'Transfer Subject Clerk'}
                </button>
              )}
            </div>
          </div>

          {!isOfficer && showClerkTransferForm && (
            <div className="bg-rose-50/50 border border-rose-200 rounded-xl p-4 space-y-3 text-xs">
              <p className="font-bold text-[#881337]">
                {lang === 'si'
                  ? 'විෂය ලිපිකරු වගකීම මාරු කිරීම (පැරණි වගකීම හා ගිවිසුම්/වවුචර් වෙනස් නොවේ)'
                  : 'Transfer Subject Clerk Responsibility (History and linked agreements/vouchers preserved)'}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <select
                  value={transferTargetClerkId}
                  onChange={(e) => setTransferTargetClerkId(e.target.value)}
                  className="px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">{lang === 'si' ? 'නව විෂය ලිපිකරු...' : 'Select new clerk...'}</option>
                  {subjectClerkCandidates
                    .filter((o) => o.id !== selectedFolder.subjectOfficerId)
                    .map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.displayName}
                      </option>
                    ))}
                </select>
                <input
                  type="date"
                  value={transferEffectiveDate}
                  onChange={(e) => setTransferEffectiveDate(e.target.value)}
                  className="px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
                />
                <input
                  type="text"
                  value={transferReasonInput}
                  onChange={(e) => setTransferReasonInput(e.target.value)}
                  placeholder={lang === 'si' ? 'මාරු කිරීමේ හේතුව *' : 'Reason for transfer *'}
                  className="px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
                />
                <button
                  type="button"
                  onClick={handleTransferFolderClerk}
                  className="px-3 py-2 font-semibold text-white bg-[#881337] hover:bg-[#6e0f2c] rounded-lg"
                >
                  {lang === 'si' ? 'මාරු කිරීම තහවුරු කරන්න' : 'Confirm Transfer'}
                </button>
              </div>
              {(selectedFolder.subjectOfficerHistory || []).length > 0 && (
                <div className="pt-2 border-t border-rose-200/70">
                  <p className="font-semibold text-slate-700 mb-1">
                    {lang === 'si' ? 'මෙම ව්‍යාපෘතියේ වගකීම් ඉතිහාසය:' : 'Folder Assignment History:'}
                  </p>
                  <ul className="space-y-1 text-slate-600">
                    {(selectedFolder.subjectOfficerHistory || []).map((h) => (
                      <li key={h.id}>
                        <span className="tabular-nums font-medium">{h.effectiveDate}</span>:{' '}
                        {h.previousSubjectOfficerName ? `${h.previousSubjectOfficerName} → ` : ''}
                        <span className="font-semibold text-slate-800">{h.newSubjectOfficerName}</span>{' '}
                        ({h.reason})
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* 10-Section Folder Menu */}
          <div className="flex flex-wrap gap-1.5 p-1 bg-slate-200/70 rounded-xl">
            {SECTION_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveSection(tab.id);
                  resetDocForm();
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap transition-colors ${
                  activeSection === tab.id
                    ? 'bg-white text-[#0F2942] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {lang === 'si' ? tab.labelSi : tab.labelEn}
              </button>
            ))}
          </div>

          {/* Section Content */}
          {activeSection === 'project_file' ? (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Clickable Index */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <h2 className="text-sm font-bold text-[#0F2942]">
                    {lang === 'si' ? 'ලේඛන සූචිය (Save Order)' : 'Document Index (Save Order)'}
                  </h2>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {combinedIndex.totalPages} {lang === 'si' ? 'පිටු' : 'pages'}
                  </span>
                </div>
                {combinedIndex.entries.length === 0 ? (
                  <p className="text-xs text-slate-500 py-6 text-center">
                    {lang === 'si'
                      ? 'සුරකින ලද ලේඛන නොමැත (කෙටුම්පත් මෙහි නොපෙන්වයි).'
                      : 'No saved documents yet (drafts are excluded).'}
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100 text-xs">
                    {combinedIndex.entries.map((entry) => (
                      <li key={entry.document.id}>
                        <button
                          type="button"
                          onClick={() => setCurrentCombinedPage(entry.startPage)}
                          className={`w-full text-left py-2.5 px-2 rounded hover:bg-slate-50 flex items-start justify-between gap-2 ${
                            activeCombinedEntry?.document.id === entry.document.id
                              ? 'bg-slate-100 font-semibold'
                              : ''
                          }`}
                        >
                          <div>
                            <p className="font-mono text-[#0F2942]">
                              {entry.document.documentCode}{' '}
                              {entry.document.status === 'cancelled' && (
                                <span className="text-rose-700 font-sans">· අවලංගුයි</span>
                              )}
                            </p>
                            <p className="text-slate-700">{entry.document.title}</p>
                          </div>
                          <span className="font-mono tabular-nums text-slate-500 whitespace-nowrap">
                            p.{entry.startPage}
                            {entry.endPage > entry.startPage ? `–${entry.endPage}` : ''}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Viewer Controls & Combined Copy Preview */}
              <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div className="inline-flex items-center gap-1.5 text-xs">
                    <button
                      type="button"
                      disabled={currentCombinedPage <= 1}
                      onClick={() => setCurrentCombinedPage((p) => Math.max(1, p - 1))}
                      className="p-1.5 border border-slate-300 rounded disabled:opacity-40"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, combinedIndex.totalPages)}
                      value={currentCombinedPage}
                      onChange={(e) =>
                        setCurrentCombinedPage(
                          Math.min(
                            Math.max(1, combinedIndex.totalPages),
                            Math.max(1, Number(e.target.value) || 1)
                          )
                        )
                      }
                      className="w-14 px-2 py-1 text-center border border-slate-300 rounded tabular-nums"
                    />
                    <span className="text-slate-500 tabular-nums">/ {combinedIndex.totalPages || 0}</span>
                    <button
                      type="button"
                      disabled={currentCombinedPage >= combinedIndex.totalPages}
                      onClick={() =>
                        setCurrentCombinedPage((p) => Math.min(combinedIndex.totalPages, p + 1))
                      }
                      className="p-1.5 border border-slate-300 rounded disabled:opacity-40"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="inline-flex items-center gap-1.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setViewerZoom((z) => Math.max(70, z - 10))}
                      className="p-1.5 border border-slate-300 rounded"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    <span className="tabular-nums w-10 text-center">{viewerZoom}%</span>
                    <button
                      type="button"
                      onClick={() => setViewerZoom((z) => Math.min(150, z + 10))}
                      className="p-1.5 border border-slate-300 rounded"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 rounded font-semibold"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>{lang === 'si' ? 'මුද්‍රණය' : 'Print'}</span>
                    </button>
                  </div>
                </div>

                {activeCombinedEntry ? (
                  <div
                    className="border border-slate-200 rounded-lg p-6 space-y-3 bg-slate-50/40"
                    style={{ fontSize: `${viewerZoom}%` }}
                  >
                    <div className="flex items-center justify-between text-xs text-slate-500 border-b border-slate-200 pb-2">
                      <span>{selectedFolder.activeFolderNumber}</span>
                      <span className="font-mono tabular-nums">
                        {lang === 'si' ? `පිටුව ${currentCombinedPage} / ${combinedIndex.totalPages}` : `Page ${currentCombinedPage} of ${combinedIndex.totalPages}`}
                      </span>
                    </div>
                    <h3 className="text-base font-bold text-[#0F2942]">
                      {activeCombinedEntry.document.documentCode} — {activeCombinedEntry.document.title}
                      {activeCombinedEntry.document.status === 'cancelled' && (
                        <span className="ml-2 text-rose-700">(අවලංගුයි)</span>
                      )}
                    </h3>
                    <p className="text-sm text-slate-700 whitespace-pre-wrap">
                      {activeCombinedEntry.document.summary || '—'}
                    </p>
                    {activeCombinedEntry.document.attachmentDataUrl && (
                      <div className="pt-2 space-y-2">
                        <a
                          href={activeCombinedEntry.document.attachmentDataUrl}
                          download={activeCombinedEntry.document.attachmentName || 'document'}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F2942] hover:underline"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>
                            {lang === 'si'
                              ? `මුල් ගොනුව බාගන්න (${activeCombinedEntry.document.attachmentName})`
                              : `Download Original (${activeCombinedEntry.document.attachmentName})`}
                          </span>
                        </a>
                        {activeCombinedEntry.document.attachmentMimeType?.includes('pdf') && (
                          <iframe
                            title={activeCombinedEntry.document.title}
                            src={activeCombinedEntry.document.attachmentDataUrl}
                            className="w-full h-96 border border-slate-300 rounded bg-white"
                          />
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 py-12 text-center">
                    {lang === 'si'
                      ? 'සම්පූර්ණ ව්‍යාපෘති ගොනුව පරීක්ෂා කිරීමට ලේඛන සුරකින්න.'
                      : 'Save documents in any section to compile the continuous project file.'}
                  </p>
                )}

                {/* Closure Gate */}
                {!isOfficer && selectedFolder.status !== 'closed' && (
                  <div className="border-t border-slate-200 pt-4 space-y-2">
                    <h3 className="text-xs font-bold text-[#0F2942] inline-flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5" />
                      <span>{lang === 'si' ? 'ව්‍යාපෘති ගොනුව වසා දැමීම' : 'Close Project Folder'}</span>
                    </h3>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <select
                        value={closureDocId}
                        onChange={(e) => setClosureDocId(e.target.value)}
                        className="px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                      >
                        <option value="">
                          {lang === 'si' ? 'මුදාහැරීමේ වවුචර් PDF තෝරන්න...' : 'Select release voucher PDF...'}
                        </option>
                        {folderDocs
                          .filter((d) => d.attachmentName && d.status !== 'draft' && d.status !== 'cancelled')
                          .map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.documentCode} — {d.attachmentName}
                            </option>
                          ))}
                      </select>
                      <label className="inline-flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={closureConfirmed}
                          onChange={(e) => setClosureConfirmed(e.target.checked)}
                        />
                        <span>{lang === 'si' ? 'බලයලත් නිලධාරී තහවුරු කිරීම' : 'Authorized officer confirmation'}</span>
                      </label>
                      <button
                        type="button"
                        onClick={handleCloseFolder}
                        className="px-3 py-1.5 font-semibold text-white bg-[#881337] rounded hover:bg-[#70102d]"
                      >
                        {lang === 'si' ? 'ගොනුව වසන්න' : 'Close Folder'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Main Section Workspace */}
              <div className="lg:col-span-2 space-y-5">
                {activeSection === 'agreement' && (
                  <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-bold text-[#0F2942]">
                          {lang === 'si'
                            ? 'පවතින පිටු 6 ගිවිසුම් මොඩියුලය සම්බන්ධ කරන්න'
                            : 'Link & Reuse Existing Six-Page Agreement Module'}
                        </h2>
                        <p className="text-xs text-slate-600">
                          {lang === 'si'
                            ? 'ගිවිසුම තහවුරු කළ විට තාවකාලික අංකය ස්ථිර ගිවිසුම් අංකයට මාරු වන අතර පෙර අංකය ඉතිහාසයේ සුරක්ෂිත වේ.'
                            : 'Confirming an agreement promotes TMP ref to the permanent AMC agreement number while preserving history.'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigateModule('agreements')}
                        className="px-3 py-2 text-xs font-semibold text-white bg-[#0F2942] rounded-lg whitespace-nowrap"
                      >
                        {lang === 'si' ? 'ගිවිසුම් කළමනාකරණයට යන්න' : 'Open Agreements Module'}
                      </button>
                    </div>

                    {!isOfficer && (
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                        <select
                          value={selectedAgreementToLink}
                          onChange={(e) => setSelectedAgreementToLink(e.target.value)}
                          className="flex-1 min-w-[200px] px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                        >
                          <option value="">
                            {lang === 'si' ? 'ගිවිසුමක් තෝරන්න...' : 'Select existing agreement...'}
                          </option>
                          {agreements.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.fileNumber} — {a.projectName}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={handlePromoteAgreement}
                          className="px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap"
                        >
                          {lang === 'si' ? 'ස්ථිර අංකයට උසස් කරන්න' : 'Promote to Permanent No.'}
                        </button>
                      </div>
                    )}

                    {extractionDraft.agreementId && (
                      <div className="border-t border-slate-200 pt-4 space-y-3 text-xs">
                        <p className="font-bold text-[#0F2942]">
                          {lang === 'si'
                            ? 'අත්සන් කළ ගිවිසුම් තොරතුරු මිනිස් පරීක්ෂාව (OCR/Manual Verification)'
                            : 'Human Verification of Signed Agreement Details'}
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <label className="space-y-1">
                            <span className="text-slate-600">{lang === 'si' ? 'කොන්ත්‍රාත්කරු / සමිතිය' : 'Contractor / Society'}</span>
                            <input
                              type="text"
                              value={extractionDraft.contractorName || ''}
                              onChange={(e) => setExtractionDraft({ ...extractionDraft, contractorName: e.target.value })}
                              className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-slate-600">{lang === 'si' ? 'නිම කළ යුතු දිනය' : 'Completion Due Date'}</span>
                            <input
                              type="date"
                              value={extractionDraft.completionDueDate || ''}
                              onChange={(e) => setExtractionDraft({ ...extractionDraft, completionDueDate: e.target.value })}
                              className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-slate-600">{lang === 'si' ? 'තැන්පතු / ඇපකර තොරතුරු' : 'Deposit Info'}</span>
                            <input
                              type="text"
                              value={extractionDraft.depositInfo || ''}
                              onChange={(e) => setExtractionDraft({ ...extractionDraft, depositInfo: e.target.value })}
                              className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-slate-600">{lang === 'si' ? 'රඳවා ගැනීම් තොරතුරු' : 'Retention Info'}</span>
                            <input
                              type="text"
                              value={extractionDraft.retentionInfo || ''}
                              onChange={(e) => setExtractionDraft({ ...extractionDraft, retentionInfo: e.target.value })}
                              className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                            />
                          </label>
                        </div>
                        <label className="inline-flex items-center gap-2 font-medium text-slate-800">
                          <input
                            type="checkbox"
                            checked={humanVerifiedChecked}
                            onChange={(e) => setHumanVerifiedChecked(e.target.checked)}
                          />
                          <span>
                            {lang === 'si'
                              ? 'ඉහත සියලු ගිවිසුම් තොරතුරු මුල් PDF එක සමඟ සසඳා නිවැරදි බව තහවුරු කරමි.'
                              : 'I have manually verified all extracted fields against the original signed PDF.'}
                          </span>
                        </label>
                        <div>
                          <button
                            type="button"
                            onClick={handleSaveVerifiedExtraction}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 font-semibold text-white bg-[#0F2942] rounded"
                          >
                            <FileCheck2 className="w-3.5 h-3.5" />
                            <span>{lang === 'si' ? 'තහවුරු කළ තොරතුරු සුරකින්න' : 'Save Verified Details'}</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {activeSection === 'vouchers' && (
                  <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-bold text-[#0F2942]">
                          {lang === 'si' ? 'සම්බන්ධිත Public 35 වවුචර්' : 'Linked Public 35 Vouchers'} ({linkedVouchers.length})
                        </h2>
                        <p className="text-xs text-slate-600">
                          {lang === 'si'
                            ? 'වවුචරයේ ව්‍යාපෘති අංකයට මෙම ගොනු අංකය යොදා පවතින General 35 මොඩියුලය භාවිතා කරන්න.'
                            : 'Use the existing General 35 Voucher Editor linked by this folder number.'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigateModule('registry')}
                        className="px-3 py-2 text-xs font-semibold text-white bg-[#0F2942] rounded-lg"
                      >
                        {lang === 'si' ? 'වවුචර් ලේඛනයට යන්න' : 'Open Voucher Registry'}
                      </button>
                    </div>
                    {linkedVouchers.length > 0 && (
                      <ul className="divide-y divide-slate-100 text-xs">
                        {linkedVouchers.map((v) => (
                          <li key={v.id} className="py-2 flex items-center justify-between">
                            <span className="font-mono font-semibold">{v.voucherNumber || v.voucherDate}</span>
                            <span>{v.contractorName}</span>
                            <span className="text-slate-600">{v.paymentStatus || 'draft'}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                {(activeSection === 'fsc' || activeSection === 'completion' || activeSection === 'bills') && (
                  <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-4 text-xs text-amber-950">
                    {lang === 'si'
                      ? 'නිල නගර සභා ආකෘති සටහන: මෙම අංශය මුල් නිල ආකෘති පත්‍රය (Official Template) සපයන තෙක් කිසිදු අනුමාන අත්සනක් හෝ වචනයක් නිර්මාණය නොකර සූදානම් කර ඇත. අදාළ PDF/විස්තර පහතින් සුරැකිය හැකිය.'
                      : 'Official template notice: Ready for the official Council template without inventing wording or signatures. Save supporting PDFs and structured records below.'}
                  </div>
                )}

                {/* Document Create / Edit Form */}
                {!isOfficer && (
                  <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs">
                    <h2 className="text-sm font-bold text-[#0F2942]">
                      {editingDocId
                        ? lang === 'si' ? 'ලේඛනය සංස්කරණය කර නැවත ඉදිරිපත් කරන්න (එම අංකයම තබාගනී)' : 'Edit & Resubmit Document (Same Doc Number)'
                        : lang === 'si' ? 'නව ලේඛනයක් එක් කරන්න' : 'Add Document Record'}
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="space-y-1 sm:col-span-2">
                        <span className="text-slate-600 font-medium">{lang === 'si' ? 'ලේඛන මාතෘකාව *' : 'Title *'}</span>
                        <input
                          type="text"
                          value={docTitle}
                          onChange={(e) => setDocTitle(e.target.value)}
                          className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                        />
                      </label>
                      {activeSection === 'progress' && (
                        <label className="space-y-1">
                          <span className="text-slate-600 font-medium">
                            {lang === 'si' ? 'සැබෑ නිම කිරීමේ ප්‍රතිශතය (% — සෘජුව ඇතුළත් කරන්න)' : 'Direct Completion %'}
                          </span>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={docProgressPct}
                            onChange={(e) => setDocProgressPct(e.target.value)}
                            className="w-full px-3 py-2 border border-slate-300 rounded-lg tabular-nums"
                          />
                        </label>
                      )}
                      {(activeSection === 'estimates' || activeSection === 'bills' || activeSection === 'deposits') && (
                        <label className="space-y-1">
                          <span className="text-slate-600 font-medium">{lang === 'si' ? 'මුදල (Rs.)' : 'Amount (Rs.)'}</span>
                          <input
                            type="text"
                            value={docAmountInput}
                            onChange={(e) => setDocAmountInput(e.target.value)}
                            placeholder="0.00"
                            className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono tabular-nums"
                          />
                        </label>
                      )}
                      {(activeSection === 'estimates' || activeSection === 'fsc' || activeSection === 'deposits') && (
                        <label className="space-y-1">
                          <span className="text-slate-600 font-medium">{lang === 'si' ? 'යොමු අංකය' : 'Reference No.'}</span>
                          <input
                            type="text"
                            value={docRefInput}
                            onChange={(e) => setDocRefInput(e.target.value)}
                            className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                          />
                        </label>
                      )}
                      <label className="space-y-1">
                        <span className="text-slate-600 font-medium">{lang === 'si' ? 'පිටු ගණන (ගොනු සූචිය සඳහා)' : 'Page Count'}</span>
                        <input
                          type="number"
                          min={1}
                          value={docPages}
                          onChange={(e) => setDocPages(e.target.value)}
                          className="w-full px-3 py-2 border border-slate-300 rounded-lg tabular-nums"
                        />
                      </label>
                      <label className="space-y-1 sm:col-span-2">
                        <span className="text-slate-600 font-medium">{lang === 'si' ? 'විස්තර / සටහන්' : 'Summary / Notes'}</span>
                        <textarea
                          rows={3}
                          value={docSummary}
                          onChange={(e) => setDocSummary(e.target.value)}
                          className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                        />
                      </label>
                      <label className="space-y-1 sm:col-span-2">
                        <span className="text-slate-600 font-medium">
                          {lang === 'si' ? 'PDF / රූපය අමුණන්න (උපරිම 700 KB)' : 'Attach PDF / Evidence (max 700 KB)'}
                        </span>
                        <input
                          type="file"
                          accept=".pdf,image/*"
                          onChange={(e) => void handleFilePick(e.target.files?.[0])}
                          className="block w-full text-xs text-slate-600"
                        />
                        {docAttachment && (
                          <span className="text-emerald-700 font-medium">
                            {docAttachment.name} ({Math.round(docAttachment.size / 1024)} KB)
                          </span>
                        )}
                      </label>
                      {activeSection === 'vouchers' && (
                        <label className="inline-flex items-center gap-2 sm:col-span-2">
                          <input
                            type="checkbox"
                            checked={docIsReleaseVoucher}
                            onChange={(e) => setDocIsReleaseVoucher(e.target.checked)}
                          />
                          <span>{lang === 'si' ? 'මෙය තැන්පතු/රඳවා ගැනීම් මුදාහැරීමේ වවුචරයකි' : 'Mark as Release Voucher PDF'}</span>
                        </label>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => handleSaveDoc(true)}
                        className="px-3.5 py-2 font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg"
                      >
                        {lang === 'si' ? 'කෙටුම්පත ලෙස සුරකින්න' : 'Save as Draft'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveDoc(false)}
                        className="px-3.5 py-2 font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] rounded-lg"
                      >
                        {lang === 'si' ? 'සුරකින්න (අනුක්‍රමික අංකය ලබාදෙයි)' : 'Save & Assign Doc No.'}
                      </button>
                      {editingDocId && (
                        <button
                          type="button"
                          onClick={resetDocForm}
                          className="px-3 py-2 text-slate-600 hover:text-slate-900"
                        >
                          {lang === 'si' ? 'අවලංගු කරන්න' : 'Cancel Edit'}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Saved & Draft List for Section */}
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                  <h3 className="text-sm font-bold text-[#0F2942]">
                    {lang === 'si' ? 'මෙම අංශයේ ලේඛන' : 'Section Documents'} ({sectionDocs.length})
                  </h3>
                  {sectionDocs.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      {lang === 'si' ? 'තවමත් ලේඛන නොමැත.' : 'No documents in this section yet.'}
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-100 text-xs">
                      {sectionDocs.map((d) => (
                        <li key={d.id} className="py-3 flex flex-wrap items-start justify-between gap-3">
                          <div className="space-y-1">
                            <p className="font-semibold text-[#0F2942]">
                              <span className="font-mono">{d.documentCode || (lang === 'si' ? 'කෙටුම්පත' : 'DRAFT')}</span>{' '}
                              · {d.title}{' '}
                              {d.status === 'cancelled' && (
                                <span className="text-rose-700">· අවලංගුයි</span>
                              )}
                            </p>
                            <p className="text-slate-600">
                              {d.summary || '—'} · {d.status}
                              {d.metadata?.estimateAmountCents ? ` · Rs. ${formatCents(d.metadata.estimateAmountCents)}` : ''}
                              {d.metadata?.progressPercent !== undefined ? ` · ${d.metadata.progressPercent}%` : ''}
                            </p>
                            {d.attachmentName && (
                              <a
                                href={d.attachmentDataUrl}
                                download={d.attachmentName}
                                className="inline-flex items-center gap-1 text-[#0F2942] hover:underline"
                              >
                                <Download className="w-3 h-3" />
                                <span>{d.attachmentName}</span>
                              </a>
                            )}
                          </div>
                          {!isOfficer && d.status !== 'cancelled' && (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingDocId(d.id);
                                  setDocTitle(d.title);
                                  setDocSummary(d.summary);
                                  setDocPages(String(d.estimatedPageCount || 1));
                                }}
                                className="text-slate-700 hover:text-[#0F2942] font-medium"
                              >
                                {lang === 'si' ? 'සංස්කරණය' : 'Edit'}
                              </button>
                              {d.documentCode && (
                                <button
                                  type="button"
                                  onClick={() => handleCancelDoc(d.id)}
                                  className="text-rose-700 hover:underline font-medium"
                                >
                                  {lang === 'si' ? 'අවලංගු කරන්න' : 'Cancel'}
                                </button>
                              )}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              {/* Right Column: Flexible Subject-Officer-Controlled Routing */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 h-fit">
                <h2 className="text-sm font-bold text-[#0F2942] inline-flex items-center gap-1.5">
                  <Send className="w-4 h-4 text-[#881337]" />
                  <span>{lang === 'si' ? 'ලේඛන යොමු කිරීම හා අනුමැතිය' : 'Document Routing & Approval'}</span>
                </h2>
                <p className="text-[11px] text-slate-600">
                  {lang === 'si'
                    ? 'විෂය භාර නිලධාරී සෑම අවස්ථාවකම ඊළඟ තනතුර තෝරයි. සෑම ක්‍රියාවකටම පසු ලේඛනය ආපසු විෂය භාර නිලධාරී වෙත පැමිණේ.'
                    : 'Subject Officer chooses the next recipient each time. Every completed action returns to the Subject Officer.'}
                </p>

                {!isOfficer && (
                  <div className="space-y-2.5 text-xs border-b border-slate-100 pb-4">
                    <select
                      value={routingDocId}
                      onChange={(e) => setRoutingDocId(e.target.value)}
                      className="w-full px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="">{lang === 'si' ? 'සුරැකි ලේඛනය තෝරන්න...' : 'Select saved doc...'}</option>
                      {folderDocs
                        .filter((d) => typeof d.documentNumber === 'number' && d.status !== 'cancelled')
                        .map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.documentCode} — {d.title}
                          </option>
                        ))}
                    </select>

                    <select
                      value={routingDesignationId}
                      onChange={(e) => {
                        setRoutingDesignationId(e.target.value);
                        setRoutingOfficerId('');
                      }}
                      className="w-full px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="">{lang === 'si' ? 'තනතුර තෝරන්න...' : 'Select designation...'}</option>
                      {pmsState.designations
                        .filter((d) => d.isActive)
                        .map((d) => (
                          <option key={d.id} value={d.id}>
                            {lang === 'si' ? d.titleSi : d.titleEn}
                          </option>
                        ))}
                    </select>

                    {routingResolution.requiresChoice && (
                      <select
                        value={routingOfficerId}
                        onChange={(e) => setRoutingOfficerId(e.target.value)}
                        className="w-full px-2.5 py-2 border border-amber-400 rounded-lg bg-amber-50"
                      >
                        <option value="">
                          {lang === 'si' ? 'නිලධාරීන් කිහිප දෙනෙක් ඇත — තෝරන්න...' : 'Multiple officers — choose explicitly...'}
                        </option>
                        {routingResolution.candidates.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.displayName} ({o.email})
                          </option>
                        ))}
                      </select>
                    )}

                    <select
                      value={routingAction}
                      onChange={(e) => setRoutingAction(e.target.value as RoutingActionType)}
                      className="w-full px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
                    >
                      {ROUTING_ACTIONS.map((a) => (
                        <option key={a.id} value={a.id}>
                          {lang === 'si' ? a.labelSi : a.labelEn}
                        </option>
                      ))}
                    </select>

                    <input
                      type="text"
                      value={routingReason}
                      onChange={(e) => setRoutingReason(e.target.value)}
                      placeholder={lang === 'si' ? 'යොමු කිරීමේ හේතුව *' : 'Reason for routing *'}
                      className="w-full px-2.5 py-2 border border-slate-300 rounded-lg"
                    />
                    <textarea
                      rows={2}
                      value={routingComments}
                      onChange={(e) => setRoutingComments(e.target.value)}
                      placeholder={lang === 'si' ? 'සටහන් / අදහස්' : 'Comments'}
                      className="w-full px-2.5 py-2 border border-slate-300 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={handleRouteDocument}
                      className="w-full py-2 font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] rounded-lg"
                    >
                      {lang === 'si' ? 'යොමු කරන්න' : 'Route Document'}
                    </button>
                  </div>
                )}

                <div className="space-y-2.5 text-xs">
                  <h3 className="font-semibold text-slate-700">
                    {lang === 'si' ? 'යොමු ඉතිහාසය' : 'Routing History'} ({folderRoutings.length})
                  </h3>
                  {folderRoutings.length === 0 ? (
                    <p className="text-slate-500">{lang === 'si' ? 'තවමත් යොමු කිරීම් නොමැත.' : 'No routing records yet.'}</p>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {folderRoutings.map((r) => (
                        <li key={r.id} className="py-2.5 space-y-1">
                          <p className="font-semibold text-[#0F2942]">
                            {r.documentReference} → {r.recipientLabel}
                          </p>
                          <p className="text-slate-600">{r.reasonForRouting}</p>
                          <p className="text-[11px] text-slate-500 tabular-nums">
                            {r.createdAt.slice(0, 16).replace('T', ' ')} · {r.status === 'completed' ? r.outcome : lang === 'si' ? 'පොරොත්තු' : 'Pending'}
                          </p>
                          {!isOfficer && r.status === 'pending' && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              <button
                                type="button"
                                onClick={() => handleCompleteRouting(r.id, 'recommend_and_return')}
                                className="px-2 py-1 text-[11px] bg-slate-100 hover:bg-slate-200 rounded"
                              >
                                {lang === 'si' ? 'නිර්දේශ' : 'Recommend'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCompleteRouting(r.id, 'approve_and_return')}
                                className="px-2 py-1 text-[11px] bg-emerald-50 text-emerald-800 hover:bg-emerald-100 rounded"
                              >
                                {lang === 'si' ? 'අනුමත' : 'Approve'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCompleteRouting(r.id, 'return_for_correction')}
                                className="px-2 py-1 text-[11px] bg-amber-50 text-amber-800 hover:bg-amber-100 rounded"
                              >
                                {lang === 'si' ? 'නිවැරදි කිරීම්' : 'Correction'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCompleteRouting(r.id, 'reject_and_return')}
                                className="px-2 py-1 text-[11px] bg-rose-50 text-rose-800 hover:bg-rose-100 rounded"
                              >
                                {lang === 'si' ? 'ප්‍රතික්ෂේප' : 'Reject'}
                              </button>
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Create Folder Modal */}
      {showCreateModal && !isOfficer && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-lg w-full p-6 space-y-4 border border-slate-200 shadow-lg text-xs">
            <h2 className="text-base font-bold text-[#0F2942]">
              {lang === 'si' ? 'නව ව්‍යාපෘති ගොනුවක් නිර්මාණය කරන්න' : 'Create New Project Folder'}
            </h2>
            <p className="text-slate-600">
              {lang === 'si'
                ? 'තාවකාලික අංකය (TMP-YYYY-NNN) පද්ධතිය මඟින් ස්වයංක්‍රීයව ලබා දෙනු ලැබේ.'
                : 'A temporary folder number (TMP-YYYY-NNN) is assigned automatically.'}
            </p>
            <div className="space-y-3">
              <label className="block space-y-1">
                <span className="font-medium text-slate-700">{lang === 'si' ? 'වැඩ නාමය *' : 'Work Name *'}</span>
                <input
                  type="text"
                  value={newWorkName}
                  onChange={(e) => setNewWorkName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-medium text-slate-700">{lang === 'si' ? 'තාක්ෂණික නිලධාරී *' : 'Assigned Technical Officer *'}</span>
                <select
                  value={newToId}
                  onChange={(e) => setNewToId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">{lang === 'si' ? 'තෝරන්න...' : 'Select...'}</option>
                  {toCandidates.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.displayName} ({o.email})
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="font-medium text-slate-700">
                  {lang === 'si' ? 'සහකාර තාක්ෂණික නිලධාරී *' : 'Assigned Assistant Technical Officer *'}
                </span>
                <select
                  value={newAtoId}
                  onChange={(e) => setNewAtoId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">{lang === 'si' ? 'තෝරන්න...' : 'Select...'}</option>
                  {toCandidates.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.displayName} ({o.email})
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="font-medium text-slate-700">
                  {lang === 'si' ? 'වගකීම පවරන විෂය ලිපිකරු *' : 'Assigned Subject Clerk *'}
                </span>
                <select
                  value={newSubjectClerkId}
                  onChange={(e) => setNewSubjectClerkId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">
                    {lang === 'si' ? 'වත්මන් නිලධාරියා (පෙරනිමි)' : 'Current user (default)'}
                  </option>
                  {subjectClerkCandidates.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.displayName} ({o.email})
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="font-medium text-slate-700">{lang === 'si' ? 'වැය ශීර්ෂය (විකල්ප)' : 'Expenditure Head (optional)'}</span>
                <select
                  value={newHeadId}
                  onChange={(e) => setNewHeadId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">—</option>
                  {budgetSnapshot.heads.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.code} — {h.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowCreateModal(false);
                  onClearCreateModalFlag?.();
                }}
                className="px-4 py-2 font-semibold text-slate-700 bg-slate-100 rounded-lg"
              >
                {lang === 'si' ? 'අවලංගු' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={handleCreateFolder}
                className="px-4 py-2 font-semibold text-white bg-[#0F2942] rounded-lg"
              >
                {lang === 'si' ? 'නිර්මාණය කර දැනුම් දෙන්න' : 'Create & Notify'}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
