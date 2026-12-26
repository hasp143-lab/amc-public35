import { useMemo } from 'react';
import {
  ArrowRight,
  Bell,
  FileSignature,
  FolderOpen,
  Plus,
  ReceiptText,
  Search,
  BarChart3,
} from 'lucide-react';
import type { AgreementAmendment, AgreementRecord } from '../../types/agreement';
import type { BudgetLedgerSnapshot } from '../../types/budget';
import type { UnifiedPmsState } from '../../types/unifiedPms';
import type { AppView, Language, VoucherRecord } from '../../types/voucher';
import { getEffectiveAgreementStatus } from '../../utils/agreementLifecycle';
import { calculateVoucherFinancials, formatCents } from '../../utils/currency';
import { deriveDeadlineNotifications } from '../../services/projectFolderService';
import { resolveApplicableTaxRates } from '../../utils/taxRates';

interface UnifiedDashboardProps {
  lang: Language;
  isOfficer: boolean;
  vouchers: VoucherRecord[];
  agreements: AgreementRecord[];
  amendments?: AgreementAmendment[];
  budgetSnapshot: BudgetLedgerSnapshot;
  pmsState: UnifiedPmsState;
  currentOfficerId?: string;
  onNavigate: (view: AppView) => void;
  onOpenProjectFolder: (folderId: string) => void;
  onCreateNewProject: () => void;
  onCreateNewVoucher: () => void;
  onMarkNotificationRead: (id: string) => void;
}

export function UnifiedDashboard({
  lang,
  isOfficer,
  vouchers,
  agreements,
  amendments = [],
  budgetSnapshot,
  pmsState,
  currentOfficerId,
  onNavigate,
  onOpenProjectFolder,
  onCreateNewProject,
  onCreateNewVoucher,
  onMarkNotificationRead,
}: UnifiedDashboardProps) {
  const stats = useMemo(() => {
    const folders = pmsState.projectFolders;
    const totalProjects = folders.length;
    const activeProjects = folders.filter((f) => f.status === 'active').length;
    const completedProjects = folders.filter(
      (f) => f.status === 'completed' || f.status === 'closed'
    ).length;
    const delayedProjects = folders.filter((f) => f.status === 'delayed').length;
    const avgPhysicalProgress =
      totalProjects > 0
        ? Math.round(
            folders.reduce((sum, f) => sum + (Number(f.physicalProgressPercent) || 0), 0) /
              totalProjects
          )
        : 0;

    // Total contract value combines signed/active contracts from Firestore budget & agreements (avoiding double counting)
    const agreementTotalCents = agreements.reduce(
      (sum, a) => sum + (Number(a.contractAmountCents) || 0),
      0
    );
    const activeContractsTotalCents = (budgetSnapshot.contracts ?? [])
      .filter((c) => c.status !== 'cancelled')
      .reduce((sum, c) => sum + (Number(c.contractAmountCents) || 0), 0);
    const totalContractValueCents =
      agreementTotalCents > 0 ? agreementTotalCents : activeContractsTotalCents;

    // Paid to date strictly from real paid vouchers (honoring historical tax snapshots)
    let paidToDateCents = 0;
    for (const v of vouchers) {
      if (v.paymentStatus !== 'paid') continue;
      const rates = resolveApplicableTaxRates({
        voucherId: v.id,
        voucherDate: v.voucherDate,
        voucherSsclSnapshot: v.ssclRatePercent,
        voucherVatSnapshot: v.vatRatePercent,
        voucherEffectiveFrom: v.taxRateEffectiveFrom,
        taxRateHistory: pmsState.taxRateHistory,
        voucherTaxSnapshots: pmsState.voucherTaxSnapshots,
      });
      const calc = calculateVoucherFinancials(v, lang, rates);
      paidToDateCents += calc.grossWithTaxesCents;
    }

    const balancePayableCents = Math.max(0, totalContractValueCents - paidToDateCents);
    const overallFinancialProgress =
      totalContractValueCents > 0
        ? Math.min(100, Math.round((paidToDateCents / totalContractValueCents) * 100))
        : 0;

    // Agreement status breakdown using derived lifecycle helper (does not mutate signed docs)
    const draftAgrCount = agreements.filter(
      (a) => getEffectiveAgreementStatus(a, amendments) === 'draft'
    ).length;
    const signedAgrCount = agreements.filter(
      (a) => getEffectiveAgreementStatus(a, amendments) === 'signed'
    ).length;
    const amendedAgrCount = agreements.filter(
      (a) => getEffectiveAgreementStatus(a, amendments) === 'amended'
    ).length;

    const pendingApprovals = pmsState.routingRecords.filter((r) => r.status === 'pending');
    const returnedForCorrection = pmsState.documents.filter(
      (d) => d.status === 'returned_for_correction'
    );

    const myAssigned = currentOfficerId
      ? folders.filter(
          (f) =>
            f.assignedTechnicalOfficerId === currentOfficerId ||
            f.assignedAssistantTechnicalOfficerId === currentOfficerId ||
            f.subjectOfficerId === currentOfficerId
        )
      : folders.slice(0, 6);

    const deadlineAlerts = deriveDeadlineNotifications(folders);
    const allNotifications = [...deadlineAlerts, ...pmsState.notifications].slice(0, 10);

    return {
      totalProjects,
      activeProjects,
      completedProjects,
      delayedProjects,
      avgPhysicalProgress,
      totalContractValueCents,
      paidToDateCents,
      balancePayableCents,
      overallFinancialProgress,
      draftAgrCount,
      signedAgrCount,
      amendedAgrCount,
      pendingApprovals,
      returnedForCorrection,
      myAssigned,
      allNotifications,
      deadlineAlerts,
    };
  }, [agreements, amendments, budgetSnapshot.contracts, currentOfficerId, lang, pmsState, vouchers]);

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-8">
      {/* Header & Quick Actions */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div className="space-y-1">
          <p className="text-xs font-medium text-slate-500">
            {lang === 'si' ? 'අනුරාධපුර මහා නගර සභාව' : 'Anuradhapura Municipal Council'}
          </p>
          <h1 className="text-2xl font-bold text-[#0F2942] tracking-tight">
            {lang === 'si' ? 'ඒකාබද්ධ ව්‍යාපෘති පාලන පුවරුව' : 'Unified Project Dashboard'}
          </h1>
          <p className="text-sm text-slate-600">
            {lang === 'si'
              ? 'සැබෑ Firestore ගිවිසුම්, වවුචර්, අයවැය සහ ව්‍යාපෘති ගොනු දත්ත මත ගණනය කරන ලද සජීවී සාරාංශය'
              : 'Live figures computed directly from Firestore agreements, vouchers, budget ledger, and project folders.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isOfficer && (
            <>
              <button
                type="button"
                onClick={onCreateNewProject}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] rounded-lg transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{lang === 'si' ? 'නව ව්‍යාපෘතියක්' : 'New Project'}</span>
              </button>
              <button
                type="button"
                onClick={onCreateNewVoucher}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
              >
                <ReceiptText className="w-3.5 h-3.5" />
                <span>{lang === 'si' ? 'නව වවුචරයක්' : 'New Voucher'}</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => onNavigate('projects')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <Search className="w-3.5 h-3.5" />
            <span>{lang === 'si' ? 'ව්‍යාපෘති සොයන්න' : 'Search Projects'}</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('agreements')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <FileSignature className="w-3.5 h-3.5" />
            <span>{lang === 'si' ? 'ගිවිසුම්' : 'Agreements'}</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('reports')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>{lang === 'si' ? 'වාර්තා' : 'Reports'}</span>
          </button>
        </div>
      </div>

      {/* Primary KPI Grid — Flat single-elevation hairline surfaces */}
      <section aria-label="Key Metrics" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <p className="text-xs font-medium text-slate-500">
            {lang === 'si' ? 'මුළු ව්‍යාපෘති ගොනු' : 'Total Project Folders'}
          </p>
          <p className="text-2xl font-bold text-[#0F2942] tabular-nums">{stats.totalProjects}</p>
          <p className="text-xs text-slate-600 tabular-nums">
            {lang === 'si'
              ? `ක්‍රියාත්මක: ${stats.activeProjects} · අවසන්: ${stats.completedProjects} · ප්‍රමාද: ${stats.delayedProjects}`
              : `Active: ${stats.activeProjects} · Completed: ${stats.completedProjects} · Delayed: ${stats.delayedProjects}`}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <p className="text-xs font-medium text-slate-500">
            {lang === 'si' ? 'සාමාන්‍ය භෞතික ප්‍රගතිය' : 'Avg. Physical Progress'}
          </p>
          <p className="text-2xl font-bold text-[#0F2942] tabular-nums">
            {stats.avgPhysicalProgress}%
          </p>
          <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-[#0F2942]"
              style={{ width: `${Math.min(100, stats.avgPhysicalProgress)}%` }}
            />
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <p className="text-xs font-medium text-slate-500">
            {lang === 'si' ? 'මුළු ගිවිසුම් වටිනාකම' : 'Total Contract Value'}
          </p>
          <p className="text-xl font-bold text-[#0F2942] tabular-nums font-mono">
            Rs. {formatCents(stats.totalContractValueCents)}
          </p>
          <p className="text-xs text-slate-600 tabular-nums">
            {lang === 'si'
              ? `ගිවිසුම්: අත්සන් ${stats.signedAgrCount} · සංශෝධිත ${stats.amendedAgrCount} · කෙටුම්පත් ${stats.draftAgrCount}`
              : `Signed: ${stats.signedAgrCount} · Amended: ${stats.amendedAgrCount} · Draft: ${stats.draftAgrCount}`}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <p className="text-xs font-medium text-slate-500">
            {lang === 'si' ? 'මූල්‍ය ප්‍රගතිය (ගෙවූ වවුචර්)' : 'Financial Progress (Paid)'}
          </p>
          <p className="text-xl font-bold text-emerald-700 tabular-nums font-mono">
            Rs. {formatCents(stats.paidToDateCents)}
          </p>
          <p className="text-xs text-slate-600 tabular-nums">
            {lang === 'si'
              ? `ඉතිරි: Rs. ${formatCents(stats.balancePayableCents)} · ${stats.overallFinancialProgress}%`
              : `Balance: Rs. ${formatCents(stats.balancePayableCents)} · ${stats.overallFinancialProgress}%`}
          </p>
        </div>
      </section>

      {/* Secondary Action Queue + Notifications */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Assigned / Active Projects */}
        <section className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-base font-bold text-[#0F2942]">
                {lang === 'si' ? 'පවරා ඇති සහ ක්‍රියාත්මක ව්‍යාපෘති' : 'Assigned & Active Projects'}
              </h2>
              <p className="text-xs text-slate-500">
                {lang === 'si'
                  ? `යොමු කළ අනුමැති පොරොත්තු: ${stats.pendingApprovals.length} · නිවැරදි කිරීමට ආපසු: ${stats.returnedForCorrection.length}`
                  : `Pending approvals: ${stats.pendingApprovals.length} · Returned for correction: ${stats.returnedForCorrection.length}`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('projects')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F2942] hover:underline whitespace-nowrap"
            >
              <span>{lang === 'si' ? 'සියල්ල බලන්න' : 'View All'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {stats.myAssigned.length === 0 ? (
            <div className="py-10 text-center space-y-3">
              <FolderOpen className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm text-slate-600">
                {lang === 'si'
                  ? 'තවමත් ව්‍යාපෘති ගොනු නිර්මාණය කර නොමැත. පවතින වවුචර්, අයවැය සහ ගිවිසුම් සුපුරුදු පරිදි ක්‍රියාත්මක වේ.'
                  : 'No project folders created yet. Existing vouchers, budget, and agreements remain active.'}
              </p>
              {!isOfficer && (
                <button
                  type="button"
                  onClick={onCreateNewProject}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163a5c]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{lang === 'si' ? 'පළමු ව්‍යාපෘති ගොනුව සාදන්න' : 'Create First Project Folder'}</span>
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-3 font-semibold">
                      {lang === 'si' ? 'ගොනු අංකය' : 'Folder No.'}
                    </th>
                    <th className="py-2 pr-3 font-semibold">
                      {lang === 'si' ? 'වැඩ නාමය' : 'Work Name'}
                    </th>
                    <th className="py-2 pr-3 font-semibold text-right">
                      {lang === 'si' ? 'ප්‍රගතිය' : 'Progress'}
                    </th>
                    <th className="py-2 font-semibold text-right">
                      {lang === 'si' ? 'තත්ත්වය' : 'Status'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {stats.myAssigned.slice(0, 8).map((folder) => (
                    <tr
                      key={folder.id}
                      onClick={() => onOpenProjectFolder(folder.id)}
                      className="hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 pr-3 font-mono tabular-nums text-[#0F2942] font-semibold whitespace-nowrap">
                        {folder.activeFolderNumber}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-800">{folder.workName}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums font-medium text-slate-700">
                        {folder.physicalProgressPercent}%
                      </td>
                      <td className="py-2.5 text-right whitespace-nowrap">
                        <span
                          className={
                            folder.status === 'delayed'
                              ? 'text-rose-700 font-semibold'
                              : folder.status === 'completed' || folder.status === 'closed'
                                ? 'text-emerald-700 font-semibold'
                                : 'text-slate-700'
                          }
                        >
                          {folder.status === 'active'
                            ? lang === 'si' ? 'ක්‍රියාත්මකයි' : 'Active'
                            : folder.status === 'delayed'
                              ? lang === 'si' ? 'ප්‍රමාදයි' : 'Delayed'
                              : folder.status === 'completed'
                                ? lang === 'si' ? 'අවසන්' : 'Completed'
                                : lang === 'si' ? 'වසා ඇත' : 'Closed'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Notifications & Deadlines */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-base font-bold text-[#0F2942] inline-flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#881337]" />
              <span>{lang === 'si' ? 'දැනුම්දීම් හා කාල සීමාවන්' : 'Notifications & Deadlines'}</span>
            </h2>
            <span className="text-xs text-slate-500 tabular-nums">
              {stats.allNotifications.filter((n) => !n.isRead).length}
            </span>
          </div>

          {stats.allNotifications.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              {lang === 'si'
                ? 'දැනට කිසිදු නව දැනුම්දීමක් හෝ කල් ඉකුත්වීමේ අනතුරු ඇඟවීමක් නොමැත.'
                : 'No pending notifications or deadline reminders right now.'}
            </p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
              {stats.allNotifications.map((n) => (
                <div key={n.id} className="py-2.5 space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <p
                      className={`text-xs font-semibold ${
                        n.urgency === 'overdue'
                          ? 'text-rose-700'
                          : n.urgency === 'due_today' || n.urgency === 'reminder_7d'
                            ? 'text-amber-700'
                            : 'text-[#0F2942]'
                      }`}
                    >
                      {lang === 'si' ? n.titleSi : n.titleEn}
                    </p>
                    {!n.isDerived && !n.isRead && (
                      <button
                        type="button"
                        onClick={() => onMarkNotificationRead(n.id)}
                        className="text-[11px] text-slate-500 hover:text-[#0F2942] whitespace-nowrap shrink-0"
                      >
                        {lang === 'si' ? 'කියවා ඇත' : 'Mark read'}
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-slate-600">{lang === 'si' ? n.bodySi : n.bodyEn}</p>
                  <p className="text-[11px] text-slate-400 tabular-nums">{n.dateIso}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Pending Routing Actions & Corrections */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-[#0F2942]">
            {lang === 'si'
              ? 'නිර්දේශ / අනුමැතිය බලාපොරොත්තු ලේඛන'
              : 'Documents Awaiting Recommendation / Approval'}
          </h3>
          {stats.pendingApprovals.length === 0 ? (
            <p className="text-xs text-slate-500">
              {lang === 'si' ? 'පොරොත්තු ලේඛන නොමැත.' : 'No documents awaiting action.'}
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 text-xs">
              {stats.pendingApprovals.slice(0, 6).map((r) => (
                <li
                  key={r.id}
                  onClick={() => onOpenProjectFolder(r.projectFolderId)}
                  className="py-2 flex items-center justify-between gap-2 hover:bg-slate-50 cursor-pointer"
                >
                  <div>
                    <p className="font-semibold text-slate-800">
                      {r.documentReference} · {r.folderNumber}
                    </p>
                    <p className="text-slate-600">{r.recipientLabel}</p>
                  </div>
                  <span className="text-amber-700 font-medium whitespace-nowrap">
                    {lang === 'si' ? 'පොරොත්තු' : 'Pending'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-[#0F2942]">
            {lang === 'si'
              ? 'නිවැරදි කිරීම සඳහා ආපසු එවූ ලේඛන'
              : 'Documents Returned for Correction'}
          </h3>
          {stats.returnedForCorrection.length === 0 ? (
            <p className="text-xs text-slate-500">
              {lang === 'si' ? 'නිවැරදි කිරීමට ආපසු එවූ ලේඛන නොමැත.' : 'No documents returned for correction.'}
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 text-xs">
              {stats.returnedForCorrection.slice(0, 6).map((doc) => (
                <li
                  key={doc.id}
                  onClick={() => onOpenProjectFolder(doc.projectFolderId)}
                  className="py-2 flex items-center justify-between gap-2 hover:bg-slate-50 cursor-pointer"
                >
                  <div>
                    <p className="font-semibold text-slate-800">
                      {doc.documentCode || 'DOC'} · {doc.title}
                    </p>
                    <p className="text-slate-600">{doc.folderNumberAtSave}</p>
                  </div>
                  <span className="text-rose-700 font-medium whitespace-nowrap">
                    {lang === 'si' ? 'නිවැරදි කළ යුතුයි' : 'Correction'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}
