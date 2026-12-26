import { useState } from 'react';
import { ArrowLeftRight, Database, Download, Percent, Plus, ShieldCheck, Upload, Users } from 'lucide-react';
import type {
  DesignationEntry,
  OfficerDirectoryEntry,
  OfficerRoleCode,
  TaxRateHistoryEntry,
  UnifiedPmsState,
} from '../../types/unifiedPms';
import type { Language } from '../../types/voucher';
import { dmsAdapter } from '../../services/dmsAdapter';
import {
  canModifyOrDeactivateOfficer,
  getSriLankaDateIso,
  getSubjectClerkOptions,
  transferProjectSubjectClerk,
} from '../../services/projectFolderService';
import { validateTaxRateEntry } from '../../utils/taxRates';

interface AdminSettingsWorkspaceProps {
  lang: Language;
  pmsState: UnifiedPmsState;
  currentUserLabel: string;
  onUpdatePmsState: (next: UnifiedPmsState) => void;
}

export function AdminSettingsWorkspace({
  lang,
  pmsState,
  currentUserLabel,
  onUpdatePmsState,
}: AdminSettingsWorkspaceProps) {
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Designation form
  const [desTitleSi, setDesTitleSi] = useState('');
  const [desTitleEn, setDesTitleEn] = useState('');
  const [desRoleCode, setDesRoleCode] = useState<OfficerRoleCode>('technical_officer');
  const [desCanApprove, setDesCanApprove] = useState(false);

  // Officer form
  const [offName, setOffName] = useState('');
  const [offEmail, setOffEmail] = useState('');
  const [offDesId, setOffDesId] = useState('');

  // Tax rate form
  const [ssclInput, setSsclInput] = useState('2.5');
  const [vatInput, setVatInput] = useState('18');
  const [effectiveFrom, setEffectiveFrom] = useState('');
  const [taxNotes, setTaxNotes] = useState('');

  // Subject Clerk quick-add form (unlimited clerks)
  const [clerkName, setClerkName] = useState('');
  const [clerkEmail, setClerkEmail] = useState('');

  // Responsibility transfer form
  const [transferFolderId, setTransferFolderId] = useState('');
  const [transferNewClerkId, setTransferNewClerkId] = useState('');
  const [transferDate, setTransferDate] = useState(() => getSriLankaDateIso());
  const [transferReason, setTransferReason] = useState('');

  const dmsStatus = dmsAdapter.getStatus();
  const subjectClerks = getSubjectClerkOptions(pmsState, true);
  const activeSubjectClerkCandidates = pmsState.officers.filter(
    (o) => o.isActive && (o.roleCode === 'subject_officer' || o.roleCode === 'admin')
  );

  const handleAddSubjectClerk = () => {
    setFeedback(null);
    if (!clerkName.trim()) {
      setFeedback({
        type: 'error',
        message: lang === 'si' ? 'විෂය ලිපිකරුගේ නම ඇතුළත් කරන්න.' : 'Enter Subject Clerk name.',
      });
      return;
    }
    const existingDes = pmsState.designations.find((d) => d.roleCode === 'subject_officer');
    const desId = existingDes?.id || 'des-subject-officer';
    const now = new Date().toISOString();
    const safeEmail =
      clerkEmail.trim().toLowerCase() ||
      `${clerkName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '.') || 'clerk'}.${Date.now()}@council.gov.lk`;

    const nextDesignations = existingDes
      ? pmsState.designations
      : [
          ...pmsState.designations,
          {
            id: desId,
            titleSi: 'විෂය ලිපිකරු / විෂය භාර නිලධාරී',
            titleEn: 'Subject Clerk / Subject Officer',
            roleCode: 'subject_officer' as const,
            canApprove: false,
            canRecommend: true,
            isActive: true,
            createdAt: now,
            updatedAt: now,
          },
        ];

    const newClerk: OfficerDirectoryEntry = {
      id: `off-sc-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      displayName: clerkName.trim(),
      email: safeEmail,
      designationId: desId,
      roleCode: 'subject_officer',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };

    onUpdatePmsState({
      ...pmsState,
      designations: nextDesignations,
      officers: [...pmsState.officers, newClerk],
    });
    setClerkName('');
    setClerkEmail('');
    setFeedback({
      type: 'success',
      message:
        lang === 'si'
          ? `නව විෂය ලිපිකරු එක් කරන ලදී: ${newClerk.displayName}`
          : `Added Subject Clerk: ${newClerk.displayName}`,
    });
  };

  const handleTransferProject = () => {
    setFeedback(null);
    try {
      const result = transferProjectSubjectClerk(pmsState, {
        projectFolderId: transferFolderId,
        newSubjectOfficerId: transferNewClerkId,
        effectiveDate: transferDate,
        reason: transferReason,
        changedBy: currentUserLabel,
      });
      onUpdatePmsState(result.state);
      setTransferFolderId('');
      setTransferNewClerkId('');
      setTransferReason('');
      setFeedback({
        type: 'success',
        message:
          lang === 'si'
            ? `ව්‍යාපෘති වගකීම ${result.record.newSubjectOfficerName} වෙත මාරු කර ඉතිහාසය සුරකින ලදී.`
            : `Transferred responsibility to ${result.record.newSubjectOfficerName} and preserved history.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleAddDesignation = () => {
    setFeedback(null);
    if (!desTitleSi.trim() && !desTitleEn.trim()) {
      setFeedback({ type: 'error', message: lang === 'si' ? 'තනතුරු නාමය ඇතුළත් කරන්න.' : 'Enter designation title.' });
      return;
    }
    const now = new Date().toISOString();
    const entry: DesignationEntry = {
      id: `des-${Date.now()}`,
      titleSi: desTitleSi.trim() || desTitleEn.trim(),
      titleEn: desTitleEn.trim() || desTitleSi.trim(),
      roleCode: desRoleCode,
      canApprove: desCanApprove,
      canRecommend: true,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    onUpdatePmsState({
      ...pmsState,
      designations: [...pmsState.designations, entry],
    });
    setDesTitleSi('');
    setDesTitleEn('');
    setDesCanApprove(false);
    setFeedback({
      type: 'success',
      message: lang === 'si' ? `තනතුර එක් කරන ලදී: ${entry.titleSi}` : `Added designation: ${entry.titleEn}`,
    });
  };

  const handleAddOfficer = () => {
    setFeedback(null);
    const des = pmsState.designations.find((d) => d.id === offDesId);
    if (!offName.trim() || !offEmail.trim() || !des) {
      setFeedback({
        type: 'error',
        message: lang === 'si' ? 'නම, විද්‍යුත් තැපෑල සහ තනතුර තෝරන්න.' : 'Enter name, email, and designation.',
      });
      return;
    }
    const now = new Date().toISOString();
    const entry: OfficerDirectoryEntry = {
      id: `off-${Date.now()}`,
      displayName: offName.trim(),
      email: offEmail.trim().toLowerCase(),
      designationId: des.id,
      roleCode: des.roleCode,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    onUpdatePmsState({
      ...pmsState,
      officers: [...pmsState.officers, entry],
    });
    setOffName('');
    setOffEmail('');
    setOffDesId('');
    setFeedback({
      type: 'success',
      message: lang === 'si' ? `නිලධාරී එක් කරන ලදී: ${entry.displayName}` : `Added officer: ${entry.displayName}`,
    });
  };

  const handleToggleOfficerActive = (officer: OfficerDirectoryEntry) => {
    const check = canModifyOrDeactivateOfficer(
      pmsState.officers,
      officer.id,
      officer.roleCode,
      !officer.isActive
    );
    if (!check.allowed) {
      setFeedback({
        type: 'error',
        message: (lang === 'si' ? check.errorSi : check.errorEn) || 'Protected last admin account.',
      });
      return;
    }
    onUpdatePmsState({
      ...pmsState,
      officers: pmsState.officers.map((o) =>
        o.id === officer.id ? { ...o, isActive: !o.isActive, updatedAt: new Date().toISOString() } : o
      ),
    });
  };

  const handleAddTaxRate = () => {
    setFeedback(null);
    const sscl = Number(ssclInput);
    const vat = Number(vatInput);
    const check = validateTaxRateEntry({
      ssclRatePercent: sscl,
      vatRatePercent: vat,
      effectiveFrom,
    });
    if (!check.valid) {
      setFeedback({ type: 'error', message: (lang === 'si' ? check.errorSi : check.errorEn) || 'Invalid rate.' });
      return;
    }
    const entry: TaxRateHistoryEntry = {
      id: `tax-${Date.now()}`,
      ssclRatePercent: sscl,
      vatRatePercent: vat,
      effectiveFrom,
      notes: taxNotes.trim() || 'Statutory tax rate update',
      createdBy: currentUserLabel,
      createdAt: new Date().toISOString(),
    };
    onUpdatePmsState({
      ...pmsState,
      taxRateHistory: [entry, ...pmsState.taxRateHistory].sort((a, b) =>
        b.effectiveFrom.localeCompare(a.effectiveFrom)
      ),
    });
    setEffectiveFrom('');
    setTaxNotes('');
    setFeedback({
      type: 'success',
      message:
        lang === 'si'
          ? `${entry.effectiveFrom} සිට බලපැවැත්වෙන බදු අනුපාතය එක් කරන ලදී. පැරණි වවුචර් වෙනස් නොවේ.`
          : `Added tax rate effective ${entry.effectiveFrom}. Past vouchers remain untouched.`,
    });
  };

  const handleExportUnifiedJson = () => {
    const json = dmsAdapter.exportStateJson(pmsState);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `AMC_Unified_PMS_State_${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const handleImportUnifiedJson = async (file: File | undefined) => {
    if (!file) return;
    try {
      const raw = await file.text();
      const imported = dmsAdapter.parseImportStateJson(raw);
      onUpdatePmsState(imported);
      setFeedback({
        type: 'success',
        message: lang === 'si' ? 'ඒකාබද්ධ PMS දත්ත ප්‍රතිසාධනය කරන ලදී.' : 'Imported unified PMS workspace JSON.',
      });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <div className="border-b border-slate-200 pb-4">
        <h1 className="text-2xl font-bold text-[#0F2942] tracking-tight inline-flex items-center gap-2">
          <ShieldCheck className="w-6 h-6 text-[#881337]" />
          <span>{lang === 'si' ? 'පරිපාලක සැකසුම් (තනතුරු, බදු ඉතිහාසය හා DMS)' : 'Admin Settings (Designations, Tax History & DMS)'}</span>
        </h1>
      </div>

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

      {/* Subject Clerks Management (Unlimited) & Responsibility Transfer */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        <div>
          <h2 className="text-base font-bold text-[#0F2942] inline-flex items-center gap-2">
            <Users className="w-4 h-4 text-[#881337]" />
            <span>
              {lang === 'si'
                ? 'විෂය ලිපිකරුවන් කළමනාකරණය සහ වගකීම් පැවරීම (සීමාවක් නොමැත)'
                : 'Subject Clerks Management & Responsibility Transfer (Unlimited)'}
            </span>
          </h2>
          <p className="text-xs text-slate-600 mt-1">
            {lang === 'si'
              ? 'අවශ්‍ය ඕනෑම ගණනක් විෂය ලිපිකරුවන් එකතු කිරීම, අක්‍රීය කිරීම සහ ව්‍යාපෘති වගකීම් මාරු කිරීම මෙතැනින් සිදු කරන්න. පැරණි වගකීම් හා ගිවිසුම්/වවුචර් දත්ත කිසිවිටෙක මකා නොදැමේ.'
              : 'Add any number of Subject Clerks, deactivate/reactivate accounts, and transfer project responsibilities without deleting history or altering agreements/vouchers.'}
          </p>
        </div>

        {/* Add Subject Clerk */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
          <input
            type="text"
            value={clerkName}
            onChange={(e) => setClerkName(e.target.value)}
            placeholder={lang === 'si' ? 'විෂය ලිපිකරුගේ සම්පූර්ණ නම *' : 'Subject Clerk Full Name *'}
            className="sm:col-span-2 px-3 py-2 border border-slate-300 rounded-lg"
          />
          <input
            type="email"
            value={clerkEmail}
            onChange={(e) => setClerkEmail(e.target.value)}
            placeholder={lang === 'si' ? 'විද්‍යුත් තැපෑල (විකල්ප)' : 'Email (optional)'}
            className="px-3 py-2 border border-slate-300 rounded-lg"
          />
          <button
            type="button"
            onClick={handleAddSubjectClerk}
            className="inline-flex items-center justify-center gap-1 px-3 py-2 font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] rounded-lg"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{lang === 'si' ? 'විෂය ලිපිකරු එක් කරන්න' : 'Add Subject Clerk'}</span>
          </button>
        </div>

        {/* Existing Subject Clerks List */}
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pr-3">{lang === 'si' ? 'නම' : 'Name'}</th>
                <th className="py-2 pr-3">{lang === 'si' ? 'විද්‍යුත් තැපෑල' : 'Email'}</th>
                <th className="py-2 pr-3 text-right">{lang === 'si' ? 'වර්තමාන ව්‍යාපෘති' : 'Current Projects'}</th>
                <th className="py-2 pr-3 text-right">{lang === 'si' ? 'තත්ත්වය' : 'Status'}</th>
                <th className="py-2 text-right">{lang === 'si' ? 'ක්‍රියාමාර්ග' : 'Action'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {subjectClerks.map((clerk) => {
                const assignedCount = pmsState.projectFolders.filter(
                  (f) => f.subjectOfficerId === clerk.id
                ).length;
                return (
                  <tr key={clerk.id}>
                    <td className="py-2 pr-3 font-semibold text-[#0F2942]">{clerk.displayName}</td>
                    <td className="py-2 pr-3 text-slate-600">{clerk.email}</td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums">{assignedCount}</td>
                    <td className="py-2 pr-3 text-right">
                      <span
                        className={`font-semibold ${
                          clerk.isActive ? 'text-emerald-700' : 'text-slate-500'
                        }`}
                      >
                        {clerk.isActive
                          ? lang === 'si'
                            ? 'සක්‍රීයයි'
                            : 'Active'
                          : lang === 'si'
                            ? 'අක්‍රීයයි'
                            : 'Inactive'}
                      </span>
                    </td>
                    <td className="py-2 text-right">
                      <button
                        type="button"
                        onClick={() => handleToggleOfficerActive(clerk)}
                        className="px-2.5 py-1 rounded text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300"
                      >
                        {clerk.isActive
                          ? lang === 'si'
                            ? 'අක්‍රීය කරන්න'
                            : 'Deactivate'
                          : lang === 'si'
                            ? 'සක්‍රීය කරන්න'
                            : 'Reactivate'}
                      </button>
                    </td>
                  </tr>
                );
              })}
              {subjectClerks.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-4 text-center text-slate-500">
                    {lang === 'si' ? 'විෂය ලිපිකරුවන් තවම එක් කර නොමැත.' : 'No Subject Clerks added yet.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Transfer Responsibility Form */}
        <div className="border-t border-slate-200 pt-4 space-y-3">
          <h3 className="text-sm font-bold text-[#0F2942] inline-flex items-center gap-1.5">
            <ArrowLeftRight className="w-4 h-4 text-[#881337]" />
            <span>
              {lang === 'si'
                ? 'ව්‍යාපෘති වගකීම වෙනත් විෂය ලිපිකරුවෙකුට මාරු කිරීම'
                : 'Transfer Project Responsibility'}
            </span>
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
            <select
              value={transferFolderId}
              onChange={(e) => setTransferFolderId(e.target.value)}
              className="px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
            >
              <option value="">{lang === 'si' ? 'ව්‍යාපෘතිය තෝරන්න...' : 'Select project...'}</option>
              {pmsState.projectFolders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.activeFolderNumber} — {f.workName}
                </option>
              ))}
            </select>
            <select
              value={transferNewClerkId}
              onChange={(e) => setTransferNewClerkId(e.target.value)}
              className="px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
            >
              <option value="">{lang === 'si' ? 'නව විෂය ලිපිකරු...' : 'New Subject Clerk...'}</option>
              {activeSubjectClerkCandidates.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.displayName}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={transferDate}
              onChange={(e) => setTransferDate(e.target.value)}
              className="px-2.5 py-2 border border-slate-300 rounded-lg"
            />
            <input
              type="text"
              value={transferReason}
              onChange={(e) => setTransferReason(e.target.value)}
              placeholder={lang === 'si' ? 'මාරු කිරීමේ හේතුව *' : 'Reason for transfer *'}
              className="px-2.5 py-2 border border-slate-300 rounded-lg"
            />
            <button
              type="button"
              onClick={handleTransferProject}
              className="px-3 py-2 font-semibold text-white bg-[#881337] hover:bg-[#6e0f2c] rounded-lg"
            >
              {lang === 'si' ? 'වගකීම මාරු කරන්න' : 'Transfer'}
            </button>
          </div>
        </div>

        {/* Assignment / Transfer History */}
        {(pmsState.subjectClerkAssignmentHistory || []).length > 0 && (
          <div className="border-t border-slate-200 pt-4 space-y-2">
            <h3 className="text-xs font-bold text-slate-700">
              {lang === 'si'
                ? 'වගකීම් පැවරීමේ සහ මාරු කිරීමේ ඉතිහාසය'
                : 'Responsibility Assignment & Transfer History'}
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-1.5 pr-3">{lang === 'si' ? 'දිනය' : 'Date'}</th>
                    <th className="py-1.5 pr-3">{lang === 'si' ? 'ව්‍යාපෘතිය' : 'Project'}</th>
                    <th className="py-1.5 pr-3">{lang === 'si' ? 'පැරණි ලිපිකරු' : 'Previous'}</th>
                    <th className="py-1.5 pr-3">{lang === 'si' ? 'නව ලිපිකරු' : 'New'}</th>
                    <th className="py-1.5 pr-3">{lang === 'si' ? 'හේතුව' : 'Reason'}</th>
                    <th className="py-1.5">{lang === 'si' ? 'සිදු කළේ' : 'Changed By'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(pmsState.subjectClerkAssignmentHistory || []).slice(0, 25).map((h) => (
                    <tr key={h.id}>
                      <td className="py-1.5 pr-3 tabular-nums">{h.effectiveDate}</td>
                      <td className="py-1.5 pr-3 font-mono text-[#0F2942]">{h.folderNumberAtChange}</td>
                      <td className="py-1.5 pr-3 text-slate-600">{h.previousSubjectOfficerName || '—'}</td>
                      <td className="py-1.5 pr-3 font-semibold text-slate-800">{h.newSubjectOfficerName}</td>
                      <td className="py-1.5 pr-3 text-slate-600">{h.reason}</td>
                      <td className="py-1.5 text-slate-500">{h.changedBy}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Historical Tax Rate Configuration */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div>
          <h2 className="text-base font-bold text-[#0F2942] inline-flex items-center gap-2">
            <Percent className="w-4 h-4 text-[#881337]" />
            <span>{lang === 'si' ? 'SSCL සහ VAT බදු අනුපාත ඉතිහාසය' : 'Historical SSCL & VAT Tax Rate Configuration'}</span>
          </h2>
          <p className="text-xs text-slate-600 mt-1">
            {lang === 'si'
              ? 'බලපැවැත්වෙන දිනය අනුව අලුත් බදු අනුපාත එක් කරන්න. පැරණි වවුචර් කිසිවිටෙක නැවත ගණනය නොකෙරේ.'
              : 'Add rate changes with effective-from dates. Past vouchers retain their original snapshot and are never recalculated.'}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 text-xs">
          <input
            type="number"
            step="0.01"
            value={ssclInput}
            onChange={(e) => setSsclInput(e.target.value)}
            placeholder="SSCL %"
            className="px-3 py-2 border border-slate-300 rounded-lg tabular-nums"
          />
          <input
            type="number"
            step="0.01"
            value={vatInput}
            onChange={(e) => setVatInput(e.target.value)}
            placeholder="VAT %"
            className="px-3 py-2 border border-slate-300 rounded-lg tabular-nums"
          />
          <input
            type="date"
            value={effectiveFrom}
            onChange={(e) => setEffectiveFrom(e.target.value)}
            className="px-3 py-2 border border-slate-300 rounded-lg"
          />
          <input
            type="text"
            value={taxNotes}
            onChange={(e) => setTaxNotes(e.target.value)}
            placeholder={lang === 'si' ? 'සටහන් / චක්‍රලේඛය' : 'Notes / Circular ref'}
            className="px-3 py-2 border border-slate-300 rounded-lg"
          />
          <button
            type="button"
            onClick={handleAddTaxRate}
            className="inline-flex items-center justify-center gap-1 px-3 py-2 font-semibold text-white bg-[#0F2942] rounded-lg"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{lang === 'si' ? 'එක් කරන්න' : 'Add Rate'}</span>
          </button>
        </div>

        <table className="w-full text-xs text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500">
              <th className="py-2 pr-3">{lang === 'si' ? 'බලපැවැත්වෙන දිනය' : 'Effective From'}</th>
              <th className="py-2 pr-3 text-right">SSCL %</th>
              <th className="py-2 pr-3 text-right">VAT %</th>
              <th className="py-2 pr-3">{lang === 'si' ? 'සටහන්' : 'Notes'}</th>
              <th className="py-2">{lang === 'si' ? 'ඇතුළත් කළේ' : 'Created By'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {pmsState.taxRateHistory.map((r) => (
              <tr key={r.id}>
                <td className="py-2 pr-3 font-mono font-semibold tabular-nums text-[#0F2942]">{r.effectiveFrom}</td>
                <td className="py-2 pr-3 text-right tabular-nums">{r.ssclRatePercent}%</td>
                <td className="py-2 pr-3 text-right tabular-nums">{r.vatRatePercent}%</td>
                <td className="py-2 pr-3 text-slate-600">{r.notes}</td>
                <td className="py-2 text-slate-500">{r.createdBy}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Recipient Designations & Officers */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h2 className="text-base font-bold text-[#0F2942]">
            {lang === 'si' ? 'ලේඛන යොමු තනතුරු (Designations)' : 'Recipient Designations'}
          </h2>
          <div className="space-y-2 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={desTitleSi}
                onChange={(e) => setDesTitleSi(e.target.value)}
                placeholder={lang === 'si' ? 'තනතුර (සිංහල)' : 'Title (Sinhala)'}
                className="px-2.5 py-2 border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                value={desTitleEn}
                onChange={(e) => setDesTitleEn(e.target.value)}
                placeholder={lang === 'si' ? 'තනතුර (English)' : 'Title (English)'}
                className="px-2.5 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={desRoleCode}
                onChange={(e) => setDesRoleCode(e.target.value as OfficerRoleCode)}
                className="flex-1 px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
              >
                <option value="technical_officer">Technical Officer</option>
                <option value="assistant_technical_officer">Assistant Technical Officer</option>
                <option value="municipal_engineer">Municipal Engineer</option>
                <option value="accountant">Municipal Accountant</option>
                <option value="commissioner">Municipal Commissioner</option>
                <option value="mayor">Mayor</option>
                <option value="subject_officer">Subject Officer</option>
                <option value="planning_officer">Planning Officer</option>
                <option value="admin">Administrator</option>
              </select>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={desCanApprove}
                  onChange={(e) => setDesCanApprove(e.target.checked)}
                />
                <span>{lang === 'si' ? 'අනුමත බලය' : 'Can Approve'}</span>
              </label>
              <button
                type="button"
                onClick={handleAddDesignation}
                className="px-3 py-2 font-semibold text-white bg-[#0F2942] rounded-lg"
              >
                {lang === 'si' ? 'එක් කරන්න' : 'Add'}
              </button>
            </div>
          </div>

          <ul className="divide-y divide-slate-100 text-xs">
            {pmsState.designations.map((d) => (
              <li key={d.id} className="py-2 flex items-center justify-between">
                <span className="font-medium text-slate-800">
                  {d.titleSi} · <span className="text-slate-500">{d.titleEn}</span>
                </span>
                <span className="text-slate-600">
                  {d.canApprove ? (lang === 'si' ? 'අනුමත කළ හැක' : 'Approve') : lang === 'si' ? 'නිර්දේශ පමණයි' : 'Recommend'}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h2 className="text-base font-bold text-[#0F2942] inline-flex items-center gap-2">
            <Users className="w-4 h-4 text-[#881337]" />
            <span>{lang === 'si' ? 'නිලධාරී නාමාවලිය (අවසාන Admin ගිණුම ආරක්ෂිතයි)' : 'Officer Directory (Last Admin Protected)'}</span>
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            <input
              type="text"
              value={offName}
              onChange={(e) => setOffName(e.target.value)}
              placeholder={lang === 'si' ? 'නිලධාරී නම' : 'Officer Display Name'}
              className="px-2.5 py-2 border border-slate-300 rounded-lg"
            />
            <input
              type="email"
              value={offEmail}
              onChange={(e) => setOffEmail(e.target.value)}
              placeholder="email@council.gov.lk"
              className="px-2.5 py-2 border border-slate-300 rounded-lg"
            />
            <select
              value={offDesId}
              onChange={(e) => setOffDesId(e.target.value)}
              className="px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
            >
              <option value="">{lang === 'si' ? 'තනතුර තෝරන්න...' : 'Select designation...'}</option>
              {pmsState.designations.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.titleSi}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleAddOfficer}
              className="px-3 py-2 font-semibold text-white bg-[#0F2942] rounded-lg"
            >
              {lang === 'si' ? 'නිලධාරී එක් කරන්න' : 'Add Officer'}
            </button>
          </div>

          <ul className="divide-y divide-slate-100 text-xs">
            {pmsState.officers.map((o) => {
              const des = pmsState.designations.find((d) => d.id === o.designationId);
              return (
                <li key={o.id} className="py-2 flex items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-slate-800">{o.displayName}</p>
                    <p className="text-slate-500">
                      {o.email} · {lang === 'si' ? des?.titleSi : des?.titleEn}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleOfficerActive(o)}
                    className={`px-2.5 py-1 rounded text-[11px] font-semibold ${
                      o.isActive
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        : 'bg-slate-100 text-slate-600 border border-slate-300'
                    }`}
                  >
                    {o.isActive ? (lang === 'si' ? 'සක්‍රීයයි' : 'Active') : lang === 'si' ? 'අක්‍රීයයි' : 'Inactive'}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      {/* Central DMS / Supabase Integration Status */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs">
        <h2 className="text-base font-bold text-[#0F2942] inline-flex items-center gap-2">
          <Database className="w-4 h-4 text-[#881337]" />
          <span>{lang === 'si' ? 'Lovable + Supabase DMS ඒකාබද්ධතා තත්ත්වය' : 'Lovable + Supabase DMS Adapter Status'}</span>
        </h2>
        <p className="text-slate-700">{lang === 'si' ? dmsStatus.messageSi : dmsStatus.messageEn}</p>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={handleExportUnifiedJson}
            className="inline-flex items-center gap-1.5 px-3 py-2 font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{lang === 'si' ? 'PMS දත්ත JSON බාගන්න' : 'Export PMS JSON'}</span>
          </button>
          <label className="inline-flex items-center gap-1.5 px-3 py-2 font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            <span>{lang === 'si' ? 'PMS දත්ත JSON ආයාත කරන්න' : 'Import PMS JSON'}</span>
            <input
              type="file"
              accept=".json"
              className="sr-only"
              onChange={(e) => void handleImportUnifiedJson(e.target.files?.[0])}
            />
          </label>
        </div>
      </section>
    </main>
  );
}
