import { CheckCircle2, Pencil, Power, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { TranslationStrings } from '../../i18n/translations';
import { ExpenditureHead } from '../../types/budget';
import { sortHeadsHierarchically } from '../../utils/budgetLedger';

interface ExpenditureHeadManagerProps {
  heads: ExpenditureHead[];
  t: TranslationStrings;
  onSaveHead: (input: {
    id?: string;
    code: string;
    name: string;
    parentHeadId?: string | null;
    notes?: string;
  }) => Promise<void>;
  onToggleActive: (headId: string, isActive: boolean) => Promise<void>;
}

export function ExpenditureHeadManager({
  heads,
  t,
  onSaveHead,
  onToggleActive,
}: ExpenditureHeadManagerProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [parentHeadId, setParentHeadId] = useState<string>('');
  const [notes, setNotes] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [showInactive, setShowInactive] = useState(true);

  const orderedHeads = useMemo(() => sortHeadsHierarchically(heads), [heads]);
  const headMap = useMemo(() => new Map(heads.map((h) => [h.id, h])), [heads]);

  const filteredHeads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orderedHeads.filter((h) => {
      if (!showInactive && !h.isActive) return false;
      if (!q) return true;
      const parent = h.parentHeadId ? headMap.get(h.parentHeadId) : undefined;
      return (
        h.code.toLowerCase().includes(q) ||
        h.name.toLowerCase().includes(q) ||
        (h.notes ?? '').toLowerCase().includes(q) ||
        (parent ? `${parent.code} ${parent.name}`.toLowerCase().includes(q) : false)
      );
    });
  }, [orderedHeads, searchQuery, showInactive, headMap]);

  const resetForm = () => {
    setEditingId(null);
    setCode('');
    setName('');
    setParentHeadId('');
    setNotes('');
    setErrorMsg(null);
  };

  const handleStartEdit = (head: ExpenditureHead) => {
    setEditingId(head.id);
    setCode(head.code);
    setName(head.name);
    setParentHeadId(head.parentHeadId ?? '');
    setNotes(head.notes ?? '');
    setErrorMsg(null);
    setSavedNotice(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSavedNotice(false);

    if (!code.trim() || !name.trim()) {
      setErrorMsg(`${t.headCodeLabel} & ${t.headNameLabel}`);
      return;
    }

    try {
      await onSaveHead({
        id: editingId ?? undefined,
        code: code.trim(),
        name: name.trim(),
        parentHeadId: parentHeadId || null,
        notes: notes.trim(),
      });
      resetForm();
      setSavedNotice(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.startsWith('DUPLICATE_CODE:')) {
        setErrorMsg(t.duplicateCodeError);
      } else if (msg === 'CIRCULAR_PARENT') {
        setErrorMsg(t.circularParentError);
      } else {
        setErrorMsg(msg || 'Failed to save expenditure head.');
      }
    }
  };

  const parentCandidates = useMemo(
    () => orderedHeads.filter((h) => h.id !== editingId && (h.isActive || h.id === parentHeadId)),
    [orderedHeads, editingId, parentHeadId]
  );

  return (
    <div className="space-y-6">
      {/* Add / Edit Expenditure Head Form */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-base font-bold text-[#0F2942]">
              {editingId ? t.editHeadTitle : t.addHeadTitle}
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">{t.headsSectionSubtitle}</p>
          </div>
          {savedNotice && (
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{t.headSavedToast}</span>
            </div>
          )}
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs font-medium text-red-800"
          >
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-3">
            <label
              htmlFor="exp-head-code"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              {t.headCodeLabel} *
            </label>
            <input
              id="exp-head-code"
              type="text"
              value={code}
              onChange={(e) => {
                setCode(e.target.value);
                setSavedNotice(false);
              }}
              placeholder="e.g. 20-02-01-1405"
              className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
            />
          </div>

          <div className="md:col-span-5">
            <label
              htmlFor="exp-head-name"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              {t.headNameLabel} *
            </label>
            <input
              id="exp-head-name"
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setSavedNotice(false);
              }}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
            />
          </div>

          <div className="md:col-span-4">
            <label
              htmlFor="exp-head-parent"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              {t.parentHeadLabel}
            </label>
            <select
              id="exp-head-parent"
              value={parentHeadId}
              onChange={(e) => setParentHeadId(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
            >
              <option value="">{t.noParentHead}</option>
              {parentCandidates.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-8">
            <label
              htmlFor="exp-head-notes"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              {t.headNotesLabel}
            </label>
            <input
              id="exp-head-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
            />
          </div>

          <div className="md:col-span-4 flex items-end justify-end gap-2">
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors whitespace-nowrap"
              >
                {t.cancelEditBtn}
              </button>
            )}
            <button
              type="submit"
              className="px-4 py-2 text-sm font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163a5c] transition-colors whitespace-nowrap"
            >
              {t.saveHeadBtn}
            </button>
          </div>
        </form>
      </section>

      {/* Search & Expenditure Head Directory */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.headSearchPlaceholder}
              className="w-full pl-9 pr-8 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
              className="w-4 h-4 accent-[#0F2942]"
            />
            <span>{t.showInactiveHeads}</span>
          </label>
        </div>

        {filteredHeads.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <h3 className="text-sm font-semibold text-slate-900">{t.emptyHeadsTitle}</h3>
            <p className="text-xs text-slate-600 max-w-lg mx-auto">{t.emptyHeadsDesc}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">{t.colHeadCode}</th>
                  <th className="py-3 px-4">{t.colHeadName}</th>
                  <th className="py-3 px-4">{t.headNotesLabel}</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">{t.colActions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredHeads.map((head) => {
                  const parent = head.parentHeadId ? headMap.get(head.parentHeadId) : undefined;
                  return (
                    <tr
                      key={head.id}
                      className={`hover:bg-slate-50/80 transition-colors ${
                        !head.isActive ? 'opacity-65 bg-slate-50/40' : ''
                      }`}
                    >
                      <td className="py-3 px-4 whitespace-nowrap font-mono-tabular font-semibold text-[#0F2942]">
                        {parent ? `↳ ${head.code}` : head.code}
                      </td>
                      <td className="py-3 px-4">
                        <div className={parent ? 'pl-4 font-medium text-slate-900' : 'font-semibold text-slate-900'}>
                          {head.name}
                        </div>
                        {parent && (
                          <div className="pl-4 text-xs text-slate-500 mt-0.5">
                            {t.subHeadLabel} · {parent.code} — {parent.name}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 max-w-xs">
                        {head.notes || '—'}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-xs font-semibold">
                        <span className={head.isActive ? 'text-emerald-700' : 'text-slate-500'}>
                          {head.isActive ? t.activeStatusLabel : t.inactiveStatusLabel}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleStartEdit(head)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:text-[#0F2942] hover:bg-slate-100 rounded-md transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>{t.actionEdit}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleActive(head.id, !head.isActive)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
                              head.isActive
                                ? 'text-amber-800 hover:bg-amber-50'
                                : 'text-emerald-800 hover:bg-emerald-50'
                            }`}
                          >
                            <Power className="w-3.5 h-3.5" />
                            <span>
                              {head.isActive ? t.deactivateHeadBtn : t.reactivateHeadBtn}
                            </span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
