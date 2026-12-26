import { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  CheckCircle2,
  Database,
  Download,
  FileCheck2,
  HardDriveDownload,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { UserRole } from '../config/authConfig';
import {
  BACKUP_FIRESTORE_COLLECTIONS,
  BackupFirestoreCollectionName,
  CompleteArchiveBackupProgress,
  CompleteArchiveBackupSummary,
  exportCompleteArchiveZip,
  executeRestoreCompleteArchiveZip,
  previewRestoreCompleteArchiveZip,
  RestoreExecutionSummary,
  RestorePreviewReport,
  RestoreProgress,
} from '../services/completeArchiveBackupService';
import { formatFileSize } from '../services/signedAgreementPdfService';
import { Language } from '../types/voucher';

interface CompleteArchiveBackupModalProps {
  isOpen: boolean;
  onClose: () => void;
  lang: Language;
  userRole: UserRole;
  onRestoreFinished?: () => Promise<void>;
}

const COLLECTION_LABELS: Record<
  BackupFirestoreCollectionName,
  { si: string; en: string }
> = {
  agreements: { si: 'ගිවිසුම් (agreements)', en: 'Agreements (agreements)' },
  agreementAmendments: {
    si: 'ගිවිසුම් සංශෝධන (agreementAmendments)',
    en: 'Agreement Amendments (agreementAmendments)',
  },
  agreementCounters: {
    si: 'අනුක්‍රමික අංක Counter (agreementCounters)',
    en: 'Agreement Counters (agreementCounters)',
  },
  agreementSettings: {
    si: 'ගිවිසුම් සැකසුම් (agreementSettings)',
    en: 'Agreement Settings (agreementSettings)',
  },
  agreementPdfs: {
    si: 'අත්සන් කළ PDF ලේඛන (agreementPdfs)',
    en: 'Signed PDF Docs (agreementPdfs)',
  },
  vouchers: { si: 'පොදු 35 වවුචර් (vouchers)', en: 'Payment Vouchers (vouchers)' },
  expenditureHeads: {
    si: 'වැය ශීර්ෂ (expenditureHeads)',
    en: 'Expenditure Heads (expenditureHeads)',
  },
  annualAllocations: {
    si: 'වාර්ෂික ප්‍රතිපාදන (annualAllocations)',
    en: 'Annual Allocations (annualAllocations)',
  },
  budgetTransactions: {
    si: 'අයවැය ගනුදෙනු (budgetTransactions)',
    en: 'Budget Transactions (budgetTransactions)',
  },
  contractedProjects: {
    si: 'කොන්ත්‍රාත් ව්‍යාපෘති (contractedProjects)',
    en: 'Contracted Projects (contractedProjects)',
  },
  contractHistory: {
    si: 'කොන්ත්‍රාත් ඉතිහාසය (contractHistory)',
    en: 'Contract History (contractHistory)',
  },
  layoutConfigs: {
    si: 'මුද්‍රණ ආකෘති සැකසුම් (layoutConfigs)',
    en: 'Layout Configs (layoutConfigs)',
  },
  appMetadata: {
    si: 'පද්ධති සංක්‍රමණ දත්ත (appMetadata)',
    en: 'App Metadata (appMetadata)',
  },
};

export function CompleteArchiveBackupModal({
  isOpen,
  onClose,
  lang,
  userRole,
  onRestoreFinished,
}: CompleteArchiveBackupModalProps) {
  const [activeTab, setActiveTab] = useState<'backup' | 'restore'>('backup');

  // Backup State
  const [busyBackup, setBusyBackup] = useState(false);
  const [backupProgress, setBackupProgress] = useState<CompleteArchiveBackupProgress | null>(null);
  const [backupSummary, setBackupSummary] = useState<CompleteArchiveBackupSummary | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);

  // Restore State
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [busyRestorePreview, setBusyRestorePreview] = useState(false);
  const [busyRestoreExecution, setBusyRestoreExecution] = useState(false);
  const [restoreProgress, setRestoreProgress] = useState<RestoreProgress | null>(null);
  const [restorePreview, setRestorePreview] = useState<RestorePreviewReport | null>(null);
  const [restoreSummary, setRestoreSummary] = useState<RestoreExecutionSummary | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [restoreConfirmed, setRestoreConfirmed] = useState(false);
  const [restoreOptions, setRestoreOptions] = useState({
    restoreFirestore: true,
    restoreLocalStorage: true,
    restoreIndexedDb: true,
  });

  if (!isOpen || userRole !== 'admin') {
    return null;
  }

  // --- Handlers: Backup ---
  const handleStartBackup = async () => {
    if (busyBackup) return;
    setBusyBackup(true);
    setBackupError(null);
    setBackupSummary(null);
    setBackupProgress(null);

    try {
      const result = await exportCompleteArchiveZip(userRole, (p) => {
        setBackupProgress(p);
      });
      setBackupSummary(result);
    } catch (err: unknown) {
      setBackupSummary(null);
      setBackupError(
        err instanceof Error
          ? err.message
          : 'Complete Archive ZIP Backup failed or was incomplete. No ZIP file was downloaded.'
      );
    } finally {
      setBusyBackup(false);
    }
  };

  // --- Handlers: Restore ---
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setRestoreFile(file);
    setRestoreError(null);
    setRestorePreview(null);
    setRestoreSummary(null);
    setRestoreConfirmed(false);
    setBusyRestorePreview(true);

    try {
      const report = await previewRestoreCompleteArchiveZip(file, userRole);
      setRestorePreview(report);
    } catch (err: unknown) {
      setRestoreError(
        err instanceof Error ? err.message : 'Failed to inspect backup archive.'
      );
      setRestorePreview(null);
    } finally {
      setBusyRestorePreview(false);
    }
  };

  const handleStartRestore = async () => {
    if (!restorePreview || !restoreFile || busyRestoreExecution || !restoreConfirmed) {
      return;
    }
    setBusyRestoreExecution(true);
    setRestoreError(null);
    setRestoreSummary(null);
    setRestoreProgress(null);

    try {
      const result = await executeRestoreCompleteArchiveZip(
        restorePreview,
        restoreFile,
        userRole,
        restoreOptions,
        (p) => {
          setRestoreProgress(p);
        }
      );
      setRestoreSummary(result);
      if (onRestoreFinished) {
        await onRestoreFinished();
      }
    } catch (err: unknown) {
      setRestoreError(
        err instanceof Error ? err.message : 'Restore process failed.'
      );
    } finally {
      setBusyRestoreExecution(false);
    }
  };

  const backupProgressPercent = backupProgress
    ? Math.min(
        100,
        Math.round(
          (backupProgress.completedCollections /
            Math.max(1, backupProgress.totalCollections)) *
            100
        )
      )
    : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="full-system-backup-title"
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#0F2942] text-white flex items-center justify-center shrink-0">
              <Archive className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="full-system-backup-title"
                className="text-sm font-bold text-[#0F2942]"
              >
                {lang === 'si'
                  ? 'සම්පූර්ණ පද්ධති Backup & Restore (Admin-Only)'
                  : 'Full System Backup & Restore (Admin-Only)'}
              </h2>
              <p className="text-[11px] text-slate-600">
                {lang === 'si'
                  ? 'Firestore Collections 13 + Signed PDFs + Browser localStorage & IndexedDB'
                  : 'All 13 Firestore Collections + Signed PDFs + Browser localStorage & IndexedDB'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busyBackup || busyRestoreExecution}
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 disabled:opacity-40 rounded-lg cursor-pointer"
            aria-label={lang === 'si' ? 'වසන්න' : 'Close'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="px-5 pt-3 bg-white border-b border-slate-200 flex gap-4 shrink-0 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setActiveTab('backup')}
            className={`pb-2.5 border-b-2 transition-colors cursor-pointer inline-flex items-center gap-2 ${
              activeTab === 'backup'
                ? 'border-[#0F2942] text-[#0F2942] font-bold'
                : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
          >
            <Download className="w-4 h-4" />
            <span>
              {lang === 'si' ? 'සම්පූර්ණ Backup (Full Backup ZIP)' : 'Full Backup (ZIP)'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('restore')}
            className={`pb-2.5 border-b-2 transition-colors cursor-pointer inline-flex items-center gap-2 ${
              activeTab === 'restore'
                ? 'border-[#0F2942] text-[#0F2942] font-bold'
                : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
          >
            <HardDriveDownload className="w-4 h-4" />
            <span>
              {lang === 'si'
                ? 'සම්පූර්ණ Restore (Safe Restore ZIP)'
                : 'Safe Restore (ZIP)'}
            </span>
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          {/* ===================== TAB 1: BACKUP ===================== */}
          {activeTab === 'backup' && (
            <div className="space-y-4">
              {/* Notice */}
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 space-y-2 text-emerald-950">
                <div className="flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  <p className="font-semibold">
                    {lang === 'si'
                      ? '100% Read-Only සහ Spark Free Plan අනුකූලයි — කිසිදු දත්ත වෙනසක් හෝ මකා දැමීමක් සිදු නොවේ.'
                      : '100% Read-Only & Spark Free Plan compliant — zero writes or deletions to database.'}
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pl-6 text-[11px] text-emerald-900">
                  <div>
                    <span className="font-mono font-semibold">firestore/database_backup.json</span> — Collections 13
                  </div>
                  <div>
                    <span className="font-mono font-semibold">signed_pdfs/</span> — Firestore අත්සන් කළ PDFs
                  </div>
                  <div>
                    <span className="font-mono font-semibold">browser/localStorage_backup.json</span> — සියලු amc_public35_* Keys
                  </div>
                  <div>
                    <span className="font-mono font-semibold">browser/indexeddb_pdfs/</span> — IndexedDB PDF Cache
                  </div>
                  <div>
                    <span className="font-mono font-semibold">client_settings.json</span> — Font, Margins & Tax Display
                  </div>
                  <div>
                    <span className="font-mono font-semibold">manifest.json</span> — SHA-256 Checksums & Project ID
                  </div>
                </div>
              </div>

              {/* Backup Live Progress */}
              {busyBackup && backupProgress && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-slate-800 font-medium">
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-[#0F2942]" />
                      <span>{lang === 'si' ? backupProgress.messageSi : backupProgress.messageEn}</span>
                    </span>
                    <span className="font-mono-tabular text-[11px] font-semibold text-[#0F2942]">
                      {backupProgress.completedCollections}/{backupProgress.totalCollections} ({backupProgressPercent}%)
                    </span>
                  </div>
                  <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                    <div
                      className="bg-[#0F2942] h-2 transition-all duration-200"
                      style={{ width: `${backupProgressPercent}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Error Notice */}
              {backupError && (
                <div
                  role="alert"
                  className="bg-red-50 border border-red-200 rounded-xl p-3.5 flex items-start gap-2.5 text-red-900"
                >
                  <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-bold">
                      {lang === 'si'
                        ? 'බැකප් ක්‍රියාවලිය අසම්පූර්ණ බැවින් අත්හිටුවන ලදී'
                        : 'Backup Aborted — Archive Not Downloaded'}
                    </p>
                    <p className="text-[11px] break-words leading-relaxed">{backupError}</p>
                  </div>
                </div>
              )}

              {/* Completed Summary */}
              {backupSummary && !backupError && (
                <div className="space-y-3">
                  <div className="bg-emerald-50 border border-emerald-300 rounded-xl p-3.5 flex items-start gap-2.5 text-emerald-950">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    <div className="space-y-1 min-w-0 flex-1">
                      <p className="font-bold">
                        {lang === 'si'
                          ? 'සම්පූර්ණ පද්ධති Archive ZIP බැකප් ගොනුව සත්‍යාපනය කර බාගත කරන ලදී!'
                          : 'Full System Archive ZIP verified and downloaded successfully!'}
                      </p>
                      <p className="text-[11px] font-mono break-all text-emerald-900">
                        {backupSummary.fileName} ({formatFileSize(backupSummary.archiveSizeBytes)})
                      </p>
                      <div className="flex flex-wrap gap-3 pt-1 text-[11px] font-semibold">
                        <span>
                          {lang === 'si' ? 'මුළු Firestore ලේඛන:' : 'Total Firestore Docs:'}{' '}
                          <span className="font-mono-tabular">{backupSummary.totalFirestoreDocuments}</span>
                        </span>
                        <span>
                          {lang === 'si' ? 'Firestore අත්සන් කළ PDFs:' : 'Firestore Signed PDFs:'}{' '}
                          <span className="font-mono-tabular">{backupSummary.totalSignedPdfs}</span> (
                          {formatFileSize(backupSummary.totalSignedPdfsBytes)})
                        </span>
                        <span>
                          {lang === 'si' ? 'IndexedDB PDFs:' : 'IndexedDB PDFs:'}{' '}
                          <span className="font-mono-tabular">{backupSummary.totalIndexedDbPdfs}</span>
                        </span>
                        <span>
                          {lang === 'si' ? 'LocalStorage Keys:' : 'LocalStorage Keys:'}{' '}
                          <span className="font-mono-tabular">{backupSummary.localStorageKeysCount}</span>
                        </span>
                      </div>
                      <p className="text-[10px] font-mono text-emerald-800 break-all pt-0.5">
                        ZIP SHA-256: {backupSummary.archiveSha256}
                      </p>
                    </div>
                  </div>

                  {/* Per-Collection Table */}
                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <div className="bg-slate-50 px-3.5 py-2 border-b border-slate-200 flex items-center justify-between">
                      <span className="font-semibold text-slate-800 inline-flex items-center gap-1.5">
                        <FileCheck2 className="w-3.5 h-3.5 text-[#0F2942]" />
                        {lang === 'si'
                          ? 'Collection අනුව බැකප් කළ ලේඛන ගණන'
                          : 'Backed-Up Document Counts by Collection'}
                      </span>
                      <span className="text-[11px] font-mono-tabular text-slate-600">
                        {BACKUP_FIRESTORE_COLLECTIONS.length} Collections
                      </span>
                    </div>
                    <table className="w-full text-left text-[11px]">
                      <tbody className="divide-y divide-slate-100">
                        {BACKUP_FIRESTORE_COLLECTIONS.map((col) => (
                          <tr key={col} className="hover:bg-slate-50/80">
                            <td className="py-1.5 px-3.5 text-slate-700 font-medium">
                              {lang === 'si' ? COLLECTION_LABELS[col].si : COLLECTION_LABELS[col].en}
                            </td>
                            <td className="py-1.5 px-3.5 text-right font-mono-tabular font-bold text-[#0F2942]">
                              {backupSummary.collectionCounts[col]}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ===================== TAB 2: RESTORE ===================== */}
          {activeTab === 'restore' && (
            <div className="space-y-4">
              {/* Safety Guarantee */}
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-amber-950 space-y-1.5">
                <div className="flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <p className="font-semibold">
                    {lang === 'si'
                      ? 'ආරක්ෂිත ප්‍රතිස්ථාපනය (Safe Non-Destructive Restore)'
                      : 'Safe Non-Destructive Restore'}
                  </p>
                </div>
                <p className="text-[11px] leading-relaxed text-amber-900">
                  {lang === 'si'
                    ? 'පද්ධතියේ දැනට පවතින කිසිදු දත්තයක් මකා දැමීම හෝ Overwrite කිරීමක් සිදු නොවේ. Backup ZIP එකේ ඇති, දැනට Firestore තුළ නොමැති අලුත් දත්ත පමණක් ආරක්ෂිතව එකතු වේ.'
                    : 'Existing database records will never be deleted or overwritten. Only newly missing documents from the backup archive will be safely restored.'}
                </p>
              </div>

              {/* File Select */}
              <div className="border-2 border-dashed border-slate-300 rounded-xl p-5 text-center space-y-2 bg-slate-50 hover:bg-slate-100/60 transition-colors">
                <Upload className="w-6 h-6 text-slate-500 mx-auto" />
                <div>
                  <label
                    htmlFor="restore-zip-input"
                    className="cursor-pointer text-xs font-bold text-[#0F2942] hover:underline"
                  >
                    {lang === 'si'
                      ? 'සම්පූර්ණ Backup ZIP ගොනුවක් තෝරන්න'
                      : 'Select Full System Backup ZIP Archive'}
                  </label>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {lang === 'si'
                      ? 'AMC_Public35_Full_System_Backup_*.zip ගොනුවක් තෝරන්න'
                      : 'Choose an AMC_Public35_Full_System_Backup_*.zip file'}
                  </p>
                </div>
                <input
                  id="restore-zip-input"
                  type="file"
                  accept=".zip"
                  disabled={busyRestoreExecution || busyRestorePreview}
                  onChange={(e) => void handleFileChange(e)}
                  className="hidden"
                />
                {restoreFile && (
                  <div className="pt-1 text-[11px] font-mono text-slate-800 font-semibold">
                    {restoreFile.name} ({formatFileSize(restoreFile.size)})
                  </div>
                )}
              </div>

              {/* Busy Preview Loader */}
              {busyRestorePreview && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex items-center justify-center gap-2 text-slate-700">
                  <Loader2 className="w-4 h-4 animate-spin text-[#0F2942]" />
                  <span>
                    {lang === 'si'
                      ? 'ZIP ගොනුව, Manifest සහ සියලු SHA-256 Checksums සත්‍යාපනය කරමින් පවතී...'
                      : 'Verifying ZIP integrity, manifest and all SHA-256 checksums...'}
                  </span>
                </div>
              )}

              {/* Error Notice */}
              {restoreError && (
                <div
                  role="alert"
                  className="bg-red-50 border border-red-200 rounded-xl p-3.5 flex items-start gap-2.5 text-red-900"
                >
                  <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-bold">
                      {lang === 'si' ? 'ප්‍රතිස්ථාපනය අත්හිටුවන ලදී' : 'Restore Aborted'}
                    </p>
                    <p className="text-[11px] break-words">{restoreError}</p>
                  </div>
                </div>
              )}

              {/* Restore Preview Section */}
              {restorePreview && !busyRestorePreview && !restoreSummary && (
                <div className="space-y-3.5">
                  {/* Integrity & Project Match Banner */}
                  <div className="bg-emerald-50 border border-emerald-300 rounded-xl p-3.5 text-emerald-950 space-y-1.5">
                    <div className="flex items-center gap-2 font-bold text-xs">
                      <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                      <span>
                        {lang === 'si'
                          ? 'ZIP ගොනුවේ අඛණ්ඩතාව සහ SHA-256 Checksums 100% තහවුරු විය!'
                          : 'ZIP Archive integrity & SHA-256 Checksums verified 100%!'}
                      </span>
                    </div>
                    <div className="text-[11px] grid grid-cols-1 sm:grid-cols-2 gap-1 text-emerald-900 pt-1">
                      <div>
                        {lang === 'si' ? 'උපස්ථ දිනය:' : 'Backup Exported At:'}{' '}
                        <span className="font-mono">{restorePreview.exportedAt}</span>
                      </div>
                      <div>
                        {lang === 'si' ? 'Project ID:' : 'Project ID:'}{' '}
                        <span className="font-mono">{restorePreview.backupProjectId}</span>{' '}
                        {restorePreview.projectMatch ? (
                          <span className="text-emerald-700 font-semibold">(Match)</span>
                        ) : (
                          <span className="text-amber-700 font-semibold">(Different Project)</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Summary Badges */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                      <div className="text-[10px] text-slate-500 uppercase font-semibold">
                        {lang === 'si' ? 'අලුතින් Restore වන ලේඛන' : 'New Docs to Restore'}
                      </div>
                      <div className="text-base font-bold text-[#0F2942] font-mono-tabular">
                        {restorePreview.totalNewDocsToRestore}
                      </div>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                      <div className="text-[10px] text-slate-500 uppercase font-semibold">
                        {lang === 'si' ? 'දැනට පවතින (මඟහැරෙන)' : 'Already Existing'}
                      </div>
                      <div className="text-base font-bold text-slate-600 font-mono-tabular">
                        {restorePreview.totalAlreadyExistingDocs}
                      </div>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                      <div className="text-[10px] text-slate-500 uppercase font-semibold">
                        {lang === 'si' ? 'අලුත් PDFs' : 'New PDFs to Restore'}
                      </div>
                      <div className="text-base font-bold text-[#0F2942] font-mono-tabular">
                        {restorePreview.pdfsPreview.readyToRestoreCount}
                      </div>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                      <div className="text-[10px] text-slate-500 uppercase font-semibold">
                        {lang === 'si' ? 'LocalStorage Keys' : 'LocalStorage Keys'}
                      </div>
                      <div className="text-base font-bold text-slate-700 font-mono-tabular">
                        {restorePreview.localStoragePreview.totalKeysInBackup}
                      </div>
                    </div>
                  </div>

                  {/* Restore Options Checkboxes */}
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2">
                    <span className="font-bold text-slate-800 block text-xs">
                      {lang === 'si' ? 'ප්‍රතිස්ථාපන තේරීම්' : 'Restore Options'}
                    </span>
                    <label className="flex items-center gap-2 cursor-pointer text-slate-700">
                      <input
                        type="checkbox"
                        checked={restoreOptions.restoreFirestore}
                        onChange={(e) =>
                          setRestoreOptions((prev) => ({
                            ...prev,
                            restoreFirestore: e.target.checked,
                          }))
                        }
                        className="rounded text-[#0F2942]"
                      />
                      <span>
                        {lang === 'si'
                          ? `Cloud Firestore Collections (ලේඛන ${restorePreview.totalNewDocsToRestore} ක් අලුතින් එක් වේ)`
                          : `Cloud Firestore Collections (${restorePreview.totalNewDocsToRestore} new docs)`}
                      </span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer text-slate-700">
                      <input
                        type="checkbox"
                        checked={restoreOptions.restoreLocalStorage}
                        onChange={(e) =>
                          setRestoreOptions((prev) => ({
                            ...prev,
                            restoreLocalStorage: e.target.checked,
                          }))
                        }
                        className="rounded text-[#0F2942]"
                      />
                      <span>
                        {lang === 'si'
                          ? `Browser localStorage Records (${restorePreview.localStoragePreview.totalKeysInBackup} keys)`
                          : `Browser localStorage records (${restorePreview.localStoragePreview.totalKeysInBackup} keys)`}
                      </span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer text-slate-700">
                      <input
                        type="checkbox"
                        checked={restoreOptions.restoreIndexedDb}
                        onChange={(e) =>
                          setRestoreOptions((prev) => ({
                            ...prev,
                            restoreIndexedDb: e.target.checked,
                          }))
                        }
                        className="rounded text-[#0F2942]"
                      />
                      <span>
                        {lang === 'si'
                          ? `Browser IndexedDB PDF Cache (${restorePreview.indexedDbPdfsPreview.totalPdfsInBackup} PDFs)`
                          : `Browser IndexedDB PDF Cache (${restorePreview.indexedDbPdfsPreview.totalPdfsInBackup} PDFs)`}
                      </span>
                    </label>
                  </div>

                  {/* Collections Preview Table */}
                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <div className="bg-slate-50 px-3.5 py-2 border-b border-slate-200 flex items-center justify-between">
                      <span className="font-semibold text-slate-800">
                        {lang === 'si'
                          ? 'Collection අනුව සවිස්තරාත්මක පෙරදසුන'
                          : 'Per-Collection Detailed Preview'}
                      </span>
                    </div>
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-100">
                        <tr>
                          <th className="py-1.5 px-3">Collection</th>
                          <th className="py-1.5 px-3 text-right">In Backup</th>
                          <th className="py-1.5 px-3 text-right">Already in Cloud</th>
                          <th className="py-1.5 px-3 text-right">Ready to Restore</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {BACKUP_FIRESTORE_COLLECTIONS.map((col) => {
                          const colInfo = restorePreview.collectionsPreview[col];
                          if (!colInfo) return null;
                          return (
                            <tr key={col} className="hover:bg-slate-50/70">
                              <td className="py-1.5 px-3 font-medium text-slate-700">
                                {lang === 'si'
                                  ? COLLECTION_LABELS[col].si
                                  : COLLECTION_LABELS[col].en}
                              </td>
                              <td className="py-1.5 px-3 text-right font-mono-tabular">
                                {colInfo.inBackupCount}
                              </td>
                              <td className="py-1.5 px-3 text-right font-mono-tabular text-slate-500">
                                {colInfo.alreadyInCloudCount}
                              </td>
                              <td
                                className={`py-1.5 px-3 text-right font-mono-tabular font-bold ${
                                  colInfo.readyToRestoreCount > 0
                                    ? 'text-emerald-700'
                                    : 'text-slate-400'
                                }`}
                              >
                                {colInfo.readyToRestoreCount}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Restore Confirmation Checkbox */}
                  <div className="bg-slate-100 border border-slate-300 rounded-xl p-3.5 space-y-2">
                    <label className="flex items-start gap-2.5 cursor-pointer text-slate-900 font-medium">
                      <input
                        type="checkbox"
                        checked={restoreConfirmed}
                        onChange={(e) => setRestoreConfirmed(e.target.checked)}
                        className="mt-0.5 rounded text-[#0F2942]"
                      />
                      <span className="text-xs">
                        {lang === 'si'
                          ? 'මම මෙම පෙරදසුන පරීක්ෂා කළ අතර, මෙම ලේඛන පද්ධතියට ප්‍රතිස්ථාපනය කිරීමට අවසන් අනුමැතිය ලබා දෙමි (I confirm restoring these verified records).'
                          : 'I have verified the preview and authorize restoring these records into the system.'}
                      </span>
                    </label>
                  </div>
                </div>
              )}

              {/* Busy Restore Execution Progress */}
              {busyRestoreExecution && restoreProgress && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                    <Loader2 className="w-4 h-4 animate-spin text-[#0F2942]" />
                    <span>
                      {lang === 'si'
                        ? restoreProgress.messageSi
                        : restoreProgress.messageEn}
                    </span>
                  </div>
                </div>
              )}

              {/* Restore Completed Report */}
              {restoreSummary && (
                <div className="space-y-3">
                  <div className="bg-emerald-50 border border-emerald-300 rounded-xl p-4 flex items-start gap-2.5 text-emerald-950">
                    <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-bold text-sm">
                        {lang === 'si'
                          ? 'පද්ධති දත්ත ප්‍රතිස්ථාපනය සාර්ථකව අවසන් විය!'
                          : 'System Restore completed successfully!'}
                      </p>
                      <p className="text-xs text-emerald-900">
                        {lang === 'si'
                          ? `මුළු ප්‍රතිස්ථාපනය වූ නව ලේඛන ගණන: ${restoreSummary.totalRestored} · මඟහැරුණු (දැනටමත් තිබූ) ලේඛන ගණන: ${restoreSummary.totalSkipped}`
                          : `Total Restored: ${restoreSummary.totalRestored} · Total Skipped (Already Existing): ${restoreSummary.totalSkipped}`}
                      </p>
                    </div>
                  </div>

                  {restoreSummary.errors.length > 0 && (
                    <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 space-y-1">
                      <p className="font-bold">Warnings / Skipped Items:</p>
                      <ul className="list-disc pl-5 space-y-0.5 text-[11px]">
                        {restoreSummary.errors.map((err, i) => (
                          <li key={i}>{err}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            disabled={busyBackup || busyRestoreExecution}
            onClick={onClose}
            className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 disabled:opacity-50 border border-slate-300 rounded-lg transition-colors cursor-pointer"
          >
            {lang === 'si' ? 'වසන්න' : 'Close'}
          </button>

          {activeTab === 'backup' && (
            <button
              type="button"
              disabled={busyBackup}
              onClick={() => void handleStartBackup()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] disabled:opacity-60 rounded-lg transition-colors shadow-xs cursor-pointer"
            >
              {busyBackup ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>
                {busyBackup
                  ? lang === 'si'
                    ? 'බැකප් සකසමින්...'
                    : 'Creating Archive...'
                  : lang === 'si'
                  ? 'සම්පූර්ණ System Archive ZIP බාගත කරන්න'
                  : 'Download Full System Archive ZIP'}
              </span>
            </button>
          )}

          {activeTab === 'restore' && !restoreSummary && (
            <button
              type="button"
              disabled={
                !restorePreview ||
                !restoreConfirmed ||
                busyRestoreExecution ||
                busyRestorePreview ||
                restorePreview.totalNewDocsToRestore === 0
              }
              onClick={() => void handleStartRestore()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] disabled:opacity-50 rounded-lg transition-colors shadow-xs cursor-pointer"
            >
              {busyRestoreExecution ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <HardDriveDownload className="w-4 h-4" />
              )}
              <span>
                {busyRestoreExecution
                  ? lang === 'si'
                    ? 'ප්‍රතිස්ථාපනය වෙමින්...'
                    : 'Restoring Records...'
                  : lang === 'si'
                  ? 'දත්ත ප්‍රතිස්ථාපනය කරන්න (Confirm & Restore)'
                  : 'Confirm & Restore Verified Data'}
              </span>
            </button>
          )}

          {activeTab === 'restore' && restoreSummary && (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors shadow-xs cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{lang === 'si' ? 'අවසන් කරන්න' : 'Done'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
