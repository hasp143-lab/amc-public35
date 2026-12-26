import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  Download,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { TranslationStrings } from '../i18n/translations';
import {
  CloudMigrationMetadata,
  downloadFullJsonBackup,
  MigrationInspectionResult,
  MigrationProgress,
  migrateLocalDataToFirestore,
  saveCloudMigrationMetadata,
  verifyFirestoreMigration,
} from '../services/migrationService';
import {
  BackupCounts,
  MigrationVerificationReport,
} from '../utils/migrationUtils';

interface CloudMigrationBannerProps {
  isOpen?: boolean;
  inspection: MigrationInspectionResult;
  persistedMetadata: CloudMigrationMetadata | null;
  hasPendingLocalItems: boolean;
  t: TranslationStrings;
  onMigrationComplete: () => Promise<void>;
  onDismiss: () => void;
}

export function CloudMigrationBanner({
  isOpen,
  inspection,
  persistedMetadata,
  hasPendingLocalItems,
  t,
  onMigrationComplete,
  onDismiss,
}: CloudMigrationBannerProps) {
  const [backupDownloaded, setBackupDownloaded] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [progress, setProgress] = useState<MigrationProgress | null>(null);
  const [verification, setVerification] = useState<MigrationVerificationReport | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  if (isOpen !== undefined && !isOpen) {
    return null;
  }

  const { snapshot } = inspection;

  const categoryLabels: Record<keyof Omit<BackupCounts, 'total'>, string> = {
    vouchers: t.migrationCatVouchers,
    layoutConfigs: t.migrationCatLayout,
    expenditureHeads: t.migrationCatHeads,
    annualAllocations: t.migrationCatAllocations,
    budgetTransactions: t.migrationCatTransactions,
    contractedProjects: t.migrationCatContracts,
    contractHistory: t.migrationCatContractHistory,
  };

  const handleDownloadBackup = () => {
    downloadFullJsonBackup(snapshot);
    setBackupDownloaded(true);
  };

  const handleMigrate = async () => {
    setErrorMsg('');
    setMigrating(true);
    try {
      const result = await migrateLocalDataToFirestore(
        snapshot,
        (p) => {
          setProgress(p);
        },
        inspection.excludedDemoVoucherCount
      );
      setVerification(result.verification);
      await onMigrationComplete();
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Migration interrupted. You can safely click Resume without creating duplicates.'
      );
    } finally {
      setMigrating(false);
    }
  };

  const handleVerifyOnly = async () => {
    setErrorMsg('');
    setVerifying(true);
    try {
      const report = await verifyFirestoreMigration(snapshot);
      setVerification(report);
      if (
        report.allCountsPreserved &&
        report.allIdsPresent &&
        report.allContentsMatch &&
        report.localStoragePreservedUntouched
      ) {
        const cloudTotalCount = report.categories.reduce(
          (sum, cat) => sum + cat.afterCloudCount,
          0
        );
        await saveCloudMigrationMetadata({
          migratedCount: persistedMetadata?.migratedCount ?? cloudTotalCount,
          excludedDemoCount: inspection.excludedDemoVoucherCount,
          verifiedAt: report.verifiedAt,
        });
        await onMigrationComplete();
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setVerifying(false);
    }
  };

  const allVerifiedOk =
    verification !== null &&
    verification.allCountsPreserved &&
    verification.allIdsPresent &&
    verification.allContentsMatch;

  const isPersistedCompleted = Boolean(
    persistedMetadata?.status === 'completed' && !hasPendingLocalItems
  );
  const isCompleted = allVerifiedOk || isPersistedCompleted;

  const formattedVerifiedAt = (() => {
    const raw = verification?.verifiedAt || persistedMetadata?.verifiedAt || '';
    if (!raw) return '';
    const parsed = new Date(raw);
    return Number.isNaN(parsed.getTime()) ? raw : parsed.toLocaleString();
  })();

  const statusText = migrating
    ? t.migrationStatusInProgress
    : errorMsg
      ? t.migrationStatusInterrupted
      : isCompleted
        ? t.migrationStatusCompleted
        : t.migrationStatusReady;

  const statusBadgeClass = migrating
    ? 'bg-sky-50 text-sky-900 border-sky-200'
    : errorMsg
      ? 'bg-red-50 text-red-900 border-red-200'
      : isCompleted
        ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
        : 'bg-slate-100 text-slate-800 border-slate-300';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cloud-migration-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="bg-slate-50 border-b border-slate-200 px-5 py-3.5 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#0F2942] text-white flex items-center justify-center shrink-0">
              <CloudUpload className="w-5 h-5" />
            </div>
            <div className="space-y-0.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="cloud-migration-modal-title" className="text-sm font-bold text-[#0F2942] truncate">
                  {t.migrationPanelTitle}
                </h2>
                <span
                  className={`inline-flex items-center px-2 py-0.5 text-[11px] font-semibold border rounded ${statusBadgeClass}`}
                >
                  {t.migrationStatusLabel}: {statusText}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 truncate">{t.migrationPanelSubtitle}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={migrating || verifying}
            onClick={onDismiss}
            aria-label={t.migrationDismissBtn}
            className="p-1.5 text-slate-400 hover:text-slate-700 disabled:opacity-40 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Scrollable Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          {/* Safety Guarantee */}
          <div className="flex items-start gap-2.5 bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2.5 text-xs text-emerald-900">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p>{t.migrationLocalBackupNotice}</p>
              {inspection.excludedDemoVoucherCount > 0 && (
                <p className="font-medium">
                  ({inspection.excludedDemoVoucherCount}) {t.migrationExcludedDemoNotice}
                </p>
              )}
              {snapshot.counts.total === 0 && !isCompleted && (
                <p className="font-medium">{t.migrationEmptyReadyDesc}</p>
              )}
            </div>
          </div>

          {/* Pre- and Post-Migration Record Counts Table */}
          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-700 border-b border-slate-200">
                <tr>
                  <th className="py-2 px-3 font-semibold">{t.colCategory}</th>
                  <th className="py-2 px-3 font-semibold text-right">
                    {t.migrationBeforeCountCol}
                  </th>
                  {verification && (
                    <>
                      <th className="py-2 px-3 font-semibold text-right">
                        {t.migrationAfterCountCol}
                      </th>
                      <th className="py-2 px-3 font-semibold text-right">
                        {t.migrationMissingCol}
                      </th>
                      <th className="py-2 px-3 font-semibold text-right">
                        {t.migrationIntegrityCol}
                      </th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(Object.keys(categoryLabels) as Array<keyof Omit<BackupCounts, 'total'>>).map(
                  (key) => {
                    const verifiedCat = verification?.categories.find((c) => c.category === key);
                    const beforeCount = snapshot.counts[key];
                    return (
                      <tr key={key} className="hover:bg-slate-50/70">
                        <td className="py-2 px-3 font-medium text-slate-800">
                          {categoryLabels[key]}
                        </td>
                        <td className="py-2 px-3 text-right font-mono-tabular text-slate-700">
                          {beforeCount}
                        </td>
                        {verification && verifiedCat && (
                          <>
                            <td className="py-2 px-3 text-right font-mono-tabular text-slate-900 font-semibold">
                              {verifiedCat.afterCloudCount}
                            </td>
                            <td
                              className={`py-2 px-3 text-right font-mono-tabular font-semibold ${
                                verifiedCat.missingIds.length === 0
                                  ? 'text-emerald-700'
                                  : 'text-red-700'
                              }`}
                            >
                              {verifiedCat.missingIds.length}
                            </td>
                            <td className="py-2 px-3 text-right font-mono-tabular">
                              {verifiedCat.mismatchedIds.length === 0 &&
                              verifiedCat.missingIds.length === 0 ? (
                                <span className="text-emerald-700 font-semibold">OK</span>
                              ) : (
                                <span className="text-red-700 font-semibold">
                                  {verifiedCat.mismatchedIds.length} mismatch
                                </span>
                              )}
                            </td>
                          </>
                        )}
                      </tr>
                    );
                  }
                )}
              </tbody>
            </table>
          </div>

          {/* Live Batch Progress */}
          {migrating && progress && (
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-700">
                <span>{t.migrationInProgressText}</span>
                <span className="font-mono-tabular font-semibold">
                  {t.migrationBatchProgressLabel}: {progress.completedBatches} /{' '}
                  {progress.totalBatches} ({progress.migratedCount} / {progress.totalPendingCount})
                </span>
              </div>
              <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                <div
                  className="bg-[#0F2942] h-1.5 transition-all"
                  style={{
                    width: `${
                      progress.totalBatches > 0
                        ? Math.round((progress.completedBatches / progress.totalBatches) * 100)
                        : 100
                    }%`,
                  }}
                />
              </div>
            </div>
          )}

          {/* Error Notice */}
          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2.5 bg-red-50 border border-red-200 rounded-lg p-3 text-xs text-red-800"
            >
              <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
              <span className="break-words">{errorMsg}</span>
            </div>
          )}

          {/* Persisted Verification Banner (Restored Across Reloads & Computers) */}
          {!verification && isPersistedCompleted && (
            <div className="flex items-start gap-2.5 border rounded-lg p-3 text-xs bg-emerald-50 border-emerald-200 text-emerald-900">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold">{t.migrationVerifySuccessBanner}</p>
                <p className="text-[11px]">{t.migrationPersistedRestoredNote}</p>
                {formattedVerifiedAt && (
                  <p className="text-[11px] font-medium">
                    {t.migrationVerifiedAtLabel}: {formattedVerifiedAt}
                  </p>
                )}
                <p className="text-[11px]">{t.migrationLocalPreservedConfirmed}</p>
              </div>
            </div>
          )}

          {/* Live Verification Result */}
          {verification && (
            <div
              className={`flex items-start gap-2.5 border rounded-lg p-3 text-xs ${
                allVerifiedOk
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              {allVerifiedOk ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              )}
              <div className="space-y-1">
                <p className="font-semibold">
                  {allVerifiedOk ? t.migrationVerifySuccessBanner : t.migrationVerifyWarningBanner}
                </p>
                {allVerifiedOk && formattedVerifiedAt && (
                  <p className="text-[11px] font-medium">
                    {t.migrationVerifiedAtLabel}: {formattedVerifiedAt}
                  </p>
                )}
                {verification.localStoragePreservedUntouched && (
                  <p className="text-[11px]">{t.migrationLocalPreservedConfirmed}</p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Modal Action Footer */}
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            disabled={migrating || verifying}
            onClick={onDismiss}
            className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 disabled:opacity-50 border border-slate-300 rounded-lg transition-colors cursor-pointer"
          >
            {t.migrationDismissBtn}
          </button>

          <div className="flex flex-wrap items-center gap-2.5 ml-auto">
            <button
              type="button"
              onClick={handleDownloadBackup}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-[#0F2942] bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>{t.migrationDownloadBackupBtn}</span>
            </button>

            <button
              type="button"
              disabled={migrating || verifying}
              onClick={() => void handleVerifyOnly()}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 disabled:opacity-60 border border-slate-300 rounded-lg transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${verifying ? 'animate-spin' : ''}`} />
              <span>{t.migrationVerifyBtn}</span>
            </button>

            <button
              type="button"
              disabled={migrating || verifying}
              onClick={() => void handleMigrate()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] disabled:opacity-60 rounded-lg transition-colors shadow-xs cursor-pointer"
            >
              <CloudUpload className="w-4 h-4" />
              <span>{errorMsg ? t.migrationResumeBtn : t.migrationStartBtn}</span>
            </button>

            {backupDownloaded && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {t.migrationBackupDownloadedTag}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
