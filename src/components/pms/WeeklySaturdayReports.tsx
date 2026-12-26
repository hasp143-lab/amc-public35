import { useMemo, useState } from 'react';
import { CalendarDays, Download, Printer } from 'lucide-react';
import type { UnifiedPmsState } from '../../types/unifiedPms';
import type { Language } from '../../types/voucher';
import { formatCents, parseLkrInputToCents } from '../../utils/currency';
import { formatShortMonthDay, getSriLankaDateIso } from '../../services/projectFolderService';
import { downloadExcelCompatibleCsv } from '../../utils/reportExport';

interface WeeklySaturdayReportsProps {
  lang: Language;
  isOfficer: boolean;
  pmsState: UnifiedPmsState;
  currentUserLabel: string;
  onSaveWeeklyPercent: (projectFolderId: string, saturdayDate: string, percent: number) => void;
  onSaveManualFinancialTotal: (projectFolderId: string, totalCents: number) => void;
}

function getRecentSaturdays(count = 4): string[] {
  const todayIso = getSriLankaDateIso();
  const base = new Date(`${todayIso}T00:00:00Z`);
  const day = base.getUTCDay(); // 0=Sun, 6=Sat
  const offsetToLastSat = day === 6 ? 0 : day + 1;
  base.setUTCDate(base.getUTCDate() - offsetToLastSat);

  const dates: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(base);
    d.setUTCDate(base.getUTCDate() - i * 7);
    dates.push(d.toISOString().slice(0, 10));
  }
  return dates;
}

export function WeeklySaturdayReports({
  lang,
  isOfficer,
  pmsState,
  onSaveWeeklyPercent,
  onSaveManualFinancialTotal,
}: WeeklySaturdayReportsProps) {
  const [officerFilter, setOfficerFilter] = useState<string>('all');
  const [customSaturday, setCustomSaturday] = useState<string>('');
  const [extraSaturdays, setExtraSaturdays] = useState<string[]>([]);

  const saturdayDates = useMemo(() => {
    const base = getRecentSaturdays(4);
    const saved = pmsState.weeklySaturdayEntries.map((e) => e.saturdayDate);
    return Array.from(new Set([...base, ...saved, ...extraSaturdays])).sort();
  }, [extraSaturdays, pmsState.weeklySaturdayEntries]);

  const entryMap = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of pmsState.weeklySaturdayEntries) {
      m.set(`${e.projectFolderId}::${e.saturdayDate}`, e.completionPercent);
    }
    return m;
  }, [pmsState.weeklySaturdayEntries]);

  const filteredFolders = useMemo(() => {
    return pmsState.projectFolders.filter((f) => {
      if (officerFilter === 'all') return true;
      return (
        f.assignedTechnicalOfficerId === officerFilter ||
        f.assignedAssistantTechnicalOfficerId === officerFilter
      );
    });
  }, [officerFilter, pmsState.projectFolders]);

  const handleAddSaturdayColumn = () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(customSaturday)) return;
    setExtraSaturdays((prev) => Array.from(new Set([...prev, customSaturday])));
    setCustomSaturday('');
  };

  const handleExportCsv = () => {
    const headers = [
      lang === 'si' ? 'ගොනු අංකය' : 'Folder No.',
      lang === 'si' ? 'වැඩ නාමය' : 'Work Name',
      lang === 'si' ? 'ගිවිසුම් මුදල (Rs.)' : 'Agreement Amount (Rs.)',
      ...saturdayDates.map((d) => formatShortMonthDay(d, lang)),
      lang === 'si' ? 'මූල්‍ය ප්‍රගති එකතුව (Rs.)' : 'Financial Progress Total (Rs.)',
    ];
    const rows = filteredFolders.map((f) => [
      f.activeFolderNumber,
      f.workName,
      formatCents(f.agreementAmountCents ?? 0),
      ...saturdayDates.map((d) => {
        const val = entryMap.get(`${f.id}::${d}`);
        return val !== undefined ? `${val}%` : '';
      }),
      formatCents(f.manualFinancialProgressTotalCents ?? 0),
    ]);
    downloadExcelCompatibleCsv(`AMC_Weekly_Saturday_Report_${getSriLankaDateIso()}.csv`, headers, rows);
  };

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <div className="no-print flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F2942] tracking-tight inline-flex items-center gap-2">
            <CalendarDays className="w-6 h-6 text-[#881337]" />
            <span>{lang === 'si' ? 'සෙනසුරාදා සතිපතා ප්‍රගති වාර්තාව' : 'Saturday Weekly Progress Report'}</span>
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {lang === 'si'
              ? 'එක් එක් සෙනසුරාදා දිනයේ නිම කිරීමේ ප්‍රතිශතය සහ අවසානයේ විෂය භාර නිලධාරී විසින් ඇතුළත් කරන තනි මූල්‍ය ප්‍රගති එකතුව.'
              : 'Weekly completion percentages per Saturday column with a single financial progress total entered by the Subject Officer at the end.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label={lang === 'si' ? 'නිලධාරී පෙරහන' : 'Filter by officer'}
            value={officerFilter}
            onChange={(e) => setOfficerFilter(e.target.value)}
            className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-800"
          >
            <option value="all">{lang === 'si' ? 'සියලු නිලධාරීන්' : 'All Officers'}</option>
            {pmsState.officers.map((o) => (
              <option key={o.id} value={o.id}>
                {o.displayName}
              </option>
            ))}
          </select>

          {!isOfficer && (
            <div className="inline-flex items-center gap-1">
              <input
                type="date"
                value={customSaturday}
                onChange={(e) => setCustomSaturday(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
              />
              <button
                type="button"
                onClick={handleAddSaturdayColumn}
                className="px-3 py-2 text-xs font-semibold bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg whitespace-nowrap"
              >
                {lang === 'si' ? 'සෙනසුරාදා දිනයක් එක් කරන්න' : 'Add Date'}
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Excel (CSV)</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] rounded-lg whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{lang === 'si' ? 'මුද්‍රණය' : 'Print'}</span>
          </button>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filteredFolders.length === 0 ? (
          <div className="py-12 px-4 text-center text-sm text-slate-600">
            {lang === 'si'
              ? 'සතිපතා ප්‍රගති වගුව පෙන්වීමට පළමුව ව්‍යාපෘති ගොනුවක් නිර්මාණය කරන්න.'
              : 'Create a project folder first to populate the weekly Saturday progress table.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-700">
                  <th className="py-3 px-3 font-semibold whitespace-nowrap">
                    {lang === 'si' ? 'ව්‍යාපෘති ගොනු අංකය' : 'Folder No.'}
                  </th>
                  <th className="py-3 px-3 font-semibold min-w-[200px]">
                    {lang === 'si' ? 'වැඩ නාමය' : 'Work Name'}
                  </th>
                  <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">
                    {lang === 'si' ? 'ගිවිසුම් මුදල (Rs.)' : 'Agreement Amount (Rs.)'}
                  </th>
                  {saturdayDates.map((d) => (
                    <th key={d} className="py-3 px-2 font-semibold text-center whitespace-nowrap">
                      {formatShortMonthDay(d, lang)}
                    </th>
                  ))}
                  <th className="py-3 px-3 font-semibold text-right whitespace-nowrap bg-slate-100">
                    {lang === 'si' ? 'මූල්‍ය ප්‍රගති එකතුව (Rs.)' : 'Financial Progress Total (Rs.)'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredFolders.map((folder) => (
                  <tr key={folder.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3 font-mono tabular-nums font-semibold text-[#0F2942] whitespace-nowrap">
                      {folder.activeFolderNumber}
                    </td>
                    <td className="py-2.5 px-3 text-slate-800">{folder.workName}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatCents(folder.agreementAmountCents ?? 0)}
                    </td>
                    {saturdayDates.map((d) => {
                      const val = entryMap.get(`${folder.id}::${d}`);
                      return (
                        <td key={d} className="py-2 px-1.5 text-center">
                          {isOfficer ? (
                            <span className="tabular-nums font-medium text-slate-700">
                              {val !== undefined ? `${val}%` : '—'}
                            </span>
                          ) : (
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step={1}
                              value={val ?? ''}
                              placeholder="%"
                              onChange={(e) => {
                                const raw = e.target.value;
                                if (raw === '') return;
                                const num = Math.min(100, Math.max(0, Number(raw)));
                                if (Number.isFinite(num)) {
                                  onSaveWeeklyPercent(folder.id, d, num);
                                }
                              }}
                              className="w-16 px-1.5 py-1 text-center text-xs tabular-nums border border-slate-200 rounded focus:outline-none focus:border-[#0F2942]"
                            />
                          )}
                        </td>
                      );
                    })}
                    <td className="py-2 px-3 text-right bg-slate-50/70">
                      {isOfficer ? (
                        <span className="font-mono tabular-nums font-semibold text-[#0F2942]">
                          {formatCents(folder.manualFinancialProgressTotalCents ?? 0)}
                        </span>
                      ) : (
                        <input
                          type="text"
                          defaultValue={
                            folder.manualFinancialProgressTotalCents !== undefined
                              ? (folder.manualFinancialProgressTotalCents / 100).toFixed(2)
                              : ''
                          }
                          placeholder="0.00"
                          onBlur={(e) => {
                            const parsed = parseLkrInputToCents(e.target.value, true);
                            if (parsed.valid) {
                              onSaveManualFinancialTotal(folder.id, parsed.cents);
                            }
                          }}
                          className="w-28 px-2 py-1 text-right font-mono tabular-nums text-xs border border-slate-300 rounded focus:outline-none focus:border-[#0F2942]"
                        />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </main>
  );
}
