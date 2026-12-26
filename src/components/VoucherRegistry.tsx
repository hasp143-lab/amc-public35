import { Copy, Eye, FilePlus2, Pencil, Printer, RotateCcw, Search, Trash2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { TranslationStrings } from '../i18n/translations';
import { UserRole } from '../config/authConfig';
import { ExpenditureHead } from '../types/budget';
import {
  ContractorCategory,
  Language,
  VoucherPaymentStatus,
  VoucherRecord,
} from '../types/voucher';
import { calculateVoucherFinancials, formatCents } from '../utils/currency';

interface VoucherRegistryProps {
  vouchers: VoucherRecord[];
  heads?: ExpenditureHead[];
  lang: Language;
  t: TranslationStrings;
  userRole?: UserRole;
  onCreateNew: () => void;
  onEdit: (voucher: VoucherRecord) => void;
  onPreview: (voucher: VoucherRecord) => void;
  onDuplicate: (voucher: VoucherRecord) => void;
  onDelete: (id: string) => void;
  onRestoreDemo: () => void;
  onClearDemo: () => void;
}

export function VoucherRegistry({
  vouchers,
  heads = [],
  lang,
  t,
  userRole = 'admin',
  onCreateNew,
  onEdit,
  onPreview,
  onDuplicate,
  onDelete,
  onRestoreDemo,
  onClearDemo,
}: VoucherRegistryProps) {
  const isOfficer = userRole === 'officer';
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ContractorCategory>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | VoucherPaymentStatus>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const hasDemoRecords = useMemo(() => vouchers.some((v) => v.isDemo), [vouchers]);

  const headById = useMemo(() => {
    const map = new Map<string, ExpenditureHead>();
    for (const h of heads) {
      map.set(h.id, h);
    }
    return map;
  }, [heads]);

  const statusText = (status: VoucherPaymentStatus) => {
    if (status === 'paid') return lang === 'si' ? 'ගෙවූ' : 'Paid';
    if (status === 'cancelled') return lang === 'si' ? 'අවලංගු' : 'Cancelled';
    return lang === 'si' ? 'කෙටුම්පත' : 'Draft';
  };

  const statusColorClass = (status: VoucherPaymentStatus) => {
    if (status === 'paid') return 'text-emerald-700 font-medium';
    if (status === 'cancelled') return 'text-red-700 font-medium';
    return 'text-slate-500';
  };

  const filteredVouchers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return vouchers.filter((v) => {
      if (categoryFilter !== 'all' && v.contractorCategory !== categoryFilter) {
        return false;
      }
      const status: VoucherPaymentStatus = v.paymentStatus ?? 'draft';
      if (statusFilter !== 'all' && status !== statusFilter) {
        return false;
      }
      if (dateFrom && v.voucherDate < dateFrom) {
        return false;
      }
      if (dateTo && v.voucherDate > dateTo) {
        return false;
      }
      if (!q) return true;

      const linkedHead = v.expenditureHeadId ? headById.get(v.expenditureHeadId) : undefined;
      return (
        v.voucherNumber.toLowerCase().includes(q) ||
        v.projectName.toLowerCase().includes(q) ||
        v.projectNumber.toLowerCase().includes(q) ||
        v.contractorName.toLowerCase().includes(q) ||
        v.chequeNumber.toLowerCase().includes(q) ||
        v.voucherDate.toLowerCase().includes(q) ||
        v.voteHead.toLowerCase().includes(q) ||
        (linkedHead?.code.toLowerCase().includes(q) ?? false) ||
        (linkedHead?.name.toLowerCase().includes(q) ?? false)
      );
    });
  }, [vouchers, searchQuery, categoryFilter, statusFilter, dateFrom, dateTo, headById]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    categoryFilter !== 'all' ||
    statusFilter !== 'all' ||
    dateFrom !== '' ||
    dateTo !== '';

  const resetFilters = () => {
    setSearchQuery('');
    setCategoryFilter('all');
    setStatusFilter('all');
    setDateFrom('');
    setDateTo('');
  };

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F2942] tracking-tight text-balance">
            {t.registryTitle}
          </h1>
          <p className="mt-1 text-sm text-slate-600">{t.registrySubtitle}</p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {!hasDemoRecords && !isOfficer && (
            <button
              type="button"
              onClick={onRestoreDemo}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{t.restoreDemoData}</span>
            </button>
          )}
        </div>
      </div>

      {/* Demonstration Data Notice */}
      {hasDemoRecords && (
        <section
          aria-label={t.demoBannerTitle}
          className="bg-amber-50/70 border border-amber-200 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3"
        >
          <div className="space-y-0.5">
            <h2 className="text-sm font-semibold text-amber-950">{t.demoBannerTitle}</h2>
            <p className="text-xs text-amber-900/90 leading-relaxed">{t.demoBannerDesc}</p>
          </div>
          {!isOfficer && (
            <button
              type="button"
              onClick={onClearDemo}
              className="px-3.5 py-2 text-xs font-semibold text-amber-950 bg-white border border-amber-300 rounded-lg hover:bg-amber-100/60 transition-colors whitespace-nowrap shrink-0 self-start md:self-center"
            >
              {t.clearDemoData}
            </button>
          )}
        </section>
      )}

      {/* Search & Filter Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-4">
            <label htmlFor="voucher-search" className="sr-only">
              {t.searchPlaceholder}
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="voucher-search"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.searchPlaceholder}
                className="w-full pl-9 pr-8 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          <div className="md:col-span-2">
            <label
              htmlFor="category-filter"
              className="block text-xs font-medium text-slate-600 mb-1"
            >
              {t.contractorCategory}
            </label>
            <select
              id="category-filter"
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(e.target.value as 'all' | ContractorCategory)
              }
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
            >
              <option value="all">{t.filterAllCategories}</option>
              <option value="community_society">{t.categories.community_society}</option>
              <option value="contractor_institution">{t.categories.contractor_institution}</option>
              <option value="individual_contractor">{t.categories.individual_contractor}</option>
              <option value="supplier">{t.categories.supplier}</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <label
              htmlFor="status-filter"
              className="block text-xs font-medium text-slate-600 mb-1"
            >
              {t.paymentStatusLabel}
            </label>
            <select
              id="status-filter"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'all' | VoucherPaymentStatus)
              }
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
            >
              <option value="all">{t.filterAllStatuses}</option>
              <option value="draft">{t.statusDraft}</option>
              <option value="paid">{t.statusPaid}</option>
              <option value="cancelled">{t.statusCancelled}</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="date-from" className="block text-xs font-medium text-slate-600 mb-1">
              {t.dateFrom}
            </label>
            <input
              id="date-from"
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
            />
          </div>

          <div className="md:col-span-2 flex items-end gap-2">
            <div className="flex-1">
              <label htmlFor="date-to" className="block text-xs font-medium text-slate-600 mb-1">
                {t.dateTo}
              </label>
              <input
                id="date-to"
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
              />
            </div>
          </div>
        </div>

        {hasActiveFilters && (
          <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
            <span>
              {filteredVouchers.length} / {vouchers.length}
            </span>
            <button
              type="button"
              onClick={resetFilters}
              className="font-medium text-[#881337] hover:underline"
            >
              {t.clearFilters}
            </button>
          </div>
        )}
      </section>

      {/* Empty State */}
      {filteredVouchers.length === 0 ? (
        <section className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
            <FilePlus2 className="w-6 h-6" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h2 className="text-base font-semibold text-slate-900">{t.emptyRegistryTitle}</h2>
            <p className="text-sm text-slate-600">{t.emptyRegistryDesc}</p>
          </div>
          {!isOfficer ? (
            <button
              type="button"
              onClick={onCreateNew}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163a5c] transition-colors"
            >
              {t.createFirstVoucher}
            </button>
          ) : (
            <div className="text-xs text-amber-800 font-medium bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-lg inline-block">
              {lang === 'si' ? 'නිරීක්ෂණ මාදිලිය · නව වවුචර සකස් කිරීම පරිපාලක සඳහා පමණි' : 'View-Only Mode · Voucher creation is restricted to Administrator'}
            </div>
          )}
        </section>
      ) : (
        <>
          {/* Desktop High-Density Table */}
          <section className="hidden lg:block bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">{t.colVoucherNo}</th>
                    <th className="py-3 px-4">{t.colDate}</th>
                    <th className="py-3 px-4">{t.colProject}</th>
                    <th className="py-3 px-4">{t.colContractor}</th>
                    <th className="py-3 px-4 text-right">{t.colGross}</th>
                    <th className="py-3 px-4 text-right">{t.colNetPayable}</th>
                    <th className="py-3 px-4 text-right">{t.colActions}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {filteredVouchers.map((voucher) => {
                    const calc = calculateVoucherFinancials(voucher, lang);
                    const isConfirmingDelete = confirmDeleteId === voucher.id;
                    const status: VoucherPaymentStatus = voucher.paymentStatus ?? 'draft';
                    const linkedHead = voucher.expenditureHeadId
                      ? headById.get(voucher.expenditureHeadId)
                      : undefined;

                    return (
                      <tr
                        key={voucher.id}
                        className="hover:bg-slate-50/80 transition-colors align-top"
                      >
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="font-mono-tabular font-semibold text-[#0F2942]">
                            {voucher.voucherNumber || '—'}
                          </div>
                          <div className="mt-0.5 text-xs text-slate-500 flex items-center gap-1.5">
                            <span className={statusColorClass(status)}>
                              {statusText(status)}
                            </span>
                            {voucher.chequeNumber && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono-tabular">
                                  CHQ {voucher.chequeNumber}
                                </span>
                              </>
                            )}
                            {voucher.isDemo && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-amber-700 font-medium">{t.demoLabel}</span>
                              </>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap font-mono-tabular text-xs text-slate-700">
                          <div>{voucher.voucherDate}</div>
                          {voucher.financialYear && (
                            <div className="mt-0.5 text-[11px] text-slate-400">
                              FY {voucher.financialYear}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 max-w-xs">
                          <div className="font-medium text-slate-900 line-clamp-2">
                            {voucher.projectName || '—'}
                          </div>
                          {(voucher.projectNumber || linkedHead) && (
                            <div className="mt-0.5 text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
                              {voucher.projectNumber && (
                                <span className="font-mono-tabular">{voucher.projectNumber}</span>
                              )}
                              {voucher.projectNumber && linkedHead && (
                                <span aria-hidden="true">·</span>
                              )}
                              {linkedHead && (
                                <span className="font-mono-tabular text-[#0F2942]">
                                  {linkedHead.code}
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 max-w-xs">
                          <div className="font-medium text-slate-900 line-clamp-2">
                            {voucher.contractorName}
                          </div>
                          <div className="mt-0.5 text-xs text-slate-500">
                            {t.categories[voucher.contractorCategory]}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap font-mono-tabular text-slate-700">
                          {formatCents(calc.grossCents)}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="font-mono-tabular font-semibold text-[#0F2942]">
                            {formatCents(calc.netPayableCents)}
                          </div>
                          {(voucher.enableVat || voucher.enableSscl || calc.retentionCents > 0) && (
                            <div className="mt-0.5 text-[11px] text-slate-500">
                              {[
                                voucher.enableSscl ? 'SSCL 2.5%' : null,
                                voucher.enableVat ? 'VAT 18%' : null,
                                calc.retentionCents > 0 ? 'Retention' : null,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          {isOfficer ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => onPreview(voucher)}
                                title={lang === 'si' ? 'නිරීක්ෂණය' : 'View Preview'}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F2942] bg-slate-100 hover:bg-slate-200 rounded-md transition-colors"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>{lang === 'si' ? 'නිරීක්ෂණය' : 'View Preview'}</span>
                              </button>
                            </div>
                          ) : isConfirmingDelete ? (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  onDelete(voucher.id);
                                  setConfirmDeleteId(null);
                                }}
                                className="px-2.5 py-1.5 text-xs font-semibold text-white bg-red-600 rounded-md hover:bg-red-700"
                              >
                                {t.confirmDeleteBtn}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200"
                              >
                                {t.cancelBtn}
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => onEdit(voucher)}
                                title={t.actionEdit}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:text-[#0F2942] hover:bg-slate-100 rounded-md transition-colors"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                <span>{t.actionEdit}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onPreview(voucher)}
                                title={t.actionPreview}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#0F2942] hover:bg-slate-100 rounded-md transition-colors"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                <span>{t.actionPreview}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onDuplicate(voucher)}
                                title={t.actionDuplicate}
                                aria-label={t.actionDuplicate}
                                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(voucher.id)}
                                title={t.actionDelete}
                                aria-label={t.actionDelete}
                                className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Mobile & Tablet Card List */}
          <section className="lg:hidden space-y-3">
            {filteredVouchers.map((voucher) => {
              const calc = calculateVoucherFinancials(voucher, lang);
              const isConfirmingDelete = confirmDeleteId === voucher.id;
              const status: VoucherPaymentStatus = voucher.paymentStatus ?? 'draft';
              const linkedHead = voucher.expenditureHeadId
                ? headById.get(voucher.expenditureHeadId)
                : undefined;

              return (
                <article
                  key={voucher.id}
                  className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="font-mono-tabular text-sm font-bold text-[#0F2942]">
                        {voucher.voucherNumber || '—'}
                      </div>
                      <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
                        <span className={statusColorClass(status)}>{statusText(status)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-tabular">{voucher.voucherDate}</span>
                        {voucher.chequeNumber && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-tabular">CHQ {voucher.chequeNumber}</span>
                          </>
                        )}
                        {voucher.isDemo && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-700 font-medium">{t.demoLabel}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-xs text-slate-500">{t.colNetPayable}</div>
                      <div className="font-mono-tabular text-base font-bold text-[#0F2942]">
                        {formatCents(calc.netPayableCents)}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1 text-sm border-t border-slate-100 pt-2.5">
                    <div className="font-medium text-slate-900">{voucher.contractorName}</div>
                    <div className="text-xs text-slate-500">
                      {t.categories[voucher.contractorCategory]}
                      {linkedHead ? ` · ${linkedHead.code} (${linkedHead.name})` : ''}
                    </div>
                    {voucher.projectName && (
                      <div className="text-xs text-slate-700 pt-1">
                        {voucher.projectNumber ? `${voucher.projectNumber} · ` : ''}
                        {voucher.projectName}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                    {isOfficer ? (
                      <div className="flex items-center justify-end w-full">
                        <button
                          type="button"
                          onClick={() => onPreview(voucher)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163a5c]"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>{lang === 'si' ? 'නිරීක්ෂණය (View)' : 'View Preview'}</span>
                        </button>
                      </div>
                    ) : isConfirmingDelete ? (
                      <div className="flex items-center gap-2 w-full justify-end">
                        <span className="text-xs text-red-700 mr-auto">{t.confirmDeletePrompt}</span>
                        <button
                          type="button"
                          onClick={() => {
                            onDelete(voucher.id);
                            setConfirmDeleteId(null);
                          }}
                          className="px-3 py-2 text-xs font-semibold text-white bg-red-600 rounded-lg"
                        >
                          {t.confirmDeleteBtn}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg"
                        >
                          {t.cancelBtn}
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onEdit(voucher)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>{t.actionEdit}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onPreview(voucher)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163a5c]"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>{t.actionPreview}</span>
                          </button>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onDuplicate(voucher)}
                            aria-label={t.actionDuplicate}
                            className="p-2 text-slate-600 hover:bg-slate-100 rounded-lg"
                          >
                            <Copy className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(voucher.id)}
                            aria-label={t.actionDelete}
                            className="p-2 text-red-600 hover:bg-red-50 rounded-lg"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </section>
        </>
      )}
    </main>
  );
}
