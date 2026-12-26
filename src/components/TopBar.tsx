import { Archive, CloudUpload, Eye, KeyRound, LogOut, Plus } from 'lucide-react';
import { TranslationStrings } from '../i18n/translations';
import { UserRole } from '../config/authConfig';
import { AppView, Language } from '../types/voucher';

interface TopBarProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  onNewVoucher: () => void;
  lang: Language;
  onLanguageChange: (lang: Language) => void;
  t: TranslationStrings;
  activeVoucherNumber?: string;
  signedInUsername?: string;
  userRole?: UserRole;
  onSignOut?: () => void;
  showMigrationTrigger?: boolean;
  onOpenMigration?: () => void;
  showCompleteBackupTrigger?: boolean;
  onOpenCompleteBackup?: () => void;
  onOpenOfficerPasswordModal?: () => void;
}

export function TopBar({
  activeView,
  onNavigate,
  onNewVoucher,
  lang,
  onLanguageChange,
  t,
  activeVoucherNumber,
  signedInUsername,
  userRole = 'admin',
  onSignOut,
  showMigrationTrigger,
  onOpenMigration,
  showCompleteBackupTrigger,
  onOpenCompleteBackup,
  onOpenOfficerPasswordModal,
}: TopBarProps) {
  const isOfficer = userRole === 'officer';

  // Officers are strictly view-only; Admins have full access including Editor, Admin Settings, and Layout Config
  const navItems: Array<{ id: AppView; label: string }> = isOfficer
    ? [
        { id: 'dashboard', label: t.navDashboard },
        { id: 'projects', label: t.navProjects },
        { id: 'registry', label: t.navRegistry },
        { id: 'preview', label: t.navPreview },
        { id: 'budget', label: t.navBudget },
        { id: 'agreements', label: t.navAgreements },
        { id: 'weekly', label: t.navWeekly },
        { id: 'reports', label: t.navReports },
      ]
    : [
        { id: 'dashboard', label: t.navDashboard },
        { id: 'projects', label: t.navProjects },
        { id: 'registry', label: t.navRegistry },
        { id: 'editor', label: t.navEditor },
        { id: 'preview', label: t.navPreview },
        { id: 'budget', label: t.navBudget },
        { id: 'agreements', label: t.navAgreements },
        { id: 'weekly', label: t.navWeekly },
        { id: 'reports', label: t.navReports },
        { id: 'admin', label: t.navAdmin },
        { id: 'config', label: t.navConfig },
      ];

  return (
    <div className="no-print sticky top-0 z-30 bg-white border-b border-slate-200">
      {/* Primary Top Bar: 3-Zone Contract */}
      <header className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex flex-col md:flex-row md:items-center justify-between gap-4">
        {/* Zone 1: Brand Title & Nav Links Group */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-8 min-w-0">
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className="text-left text-base sm:text-lg font-bold tracking-tight text-[#0F2942] whitespace-nowrap shrink-0 hover:opacity-85 transition-opacity focus-visible:outline-2 focus-visible:outline-[#0F2942] rounded"
          >
            {t.councilFull} · {t.formShort}
          </button>

          {/* Zone 2: Clean text nav links with natural wrapping */}
          <nav
            aria-label="Primary"
            className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm font-medium"
          >
            {navItems.map((item) => {
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 focus-visible:outline-2 focus-visible:outline-[#0F2942] ${
                    isActive
                      ? 'border-[#881337] text-[#0F2942] font-semibold'
                      : 'border-transparent text-slate-600 hover:text-[#0F2942] hover:border-slate-300'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Zone 3: 1 Primary CTA / Role Status */}
        <div className="flex items-center gap-3 shrink-0 self-start md:self-center">
          {isOfficer ? (
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-amber-50 text-amber-900 border border-amber-200">
              <Eye className="w-3.5 h-3.5 text-amber-700" />
              <span>{lang === 'si' ? 'නිරීක්ෂණ නිලධාරී පිවිසුම (View-Only)' : 'Officer (View-Only)'}</span>
            </div>
          ) : (
            <>
              {onOpenOfficerPasswordModal && (
                <button
                  type="button"
                  onClick={onOpenOfficerPasswordModal}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg transition-colors whitespace-nowrap"
                  title={lang === 'si' ? 'නිලධාරී මුරපදය කළමනාකරණය' : 'Manage Officer Password'}
                >
                  <KeyRound className="w-3.5 h-3.5 text-amber-600" />
                  <span className="hidden sm:inline">{lang === 'si' ? 'නිලධාරී මුරපදය' : 'Officer Password'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onNewVoucher}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163a5c] transition-colors whitespace-nowrap shrink-0 shadow-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F2942]"
              >
                <Plus className="w-4 h-4" />
                <span>{t.newVoucher}</span>
              </button>
            </>
          )}
        </div>
      </header>

      {/* Secondary Bar: Context Breadcrumb, Migration & User Controls */}
      <div className="bg-slate-50 border-t border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2 flex flex-wrap items-center justify-between gap-3">
          {/* Desktop Context Breadcrumb */}
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <span className="font-medium text-slate-800">{t.appName}</span>
            {activeVoucherNumber && (activeView === 'editor' || activeView === 'preview') && (
              <>
                <span aria-hidden="true">/</span>
                <span className="font-mono-tabular text-slate-700">{activeVoucherNumber}</span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2.5 ml-auto flex-wrap">
            {!isOfficer && showCompleteBackupTrigger && onOpenCompleteBackup && (
              <button
                type="button"
                onClick={onOpenCompleteBackup}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-300 hover:bg-emerald-100 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                title={
                  lang === 'si'
                    ? 'සියලු Firestore දත්ත, අත්සන් කළ PDF සහ බ්‍රව්සර් දත්ත සම්පූර්ණ Archive ZIP ලෙස බැකප් හෝ Restore කරන්න'
                    : 'Download or Restore Complete System Archive ZIP (Firestore, PDFs, Browser)'
                }
              >
                <Archive className="w-3.5 h-3.5 text-emerald-700" />
                <span>{lang === 'si' ? 'සම්පූර්ණ බැකප් & Restore' : 'Full Backup & Restore'}</span>
              </button>
            )}

            {showMigrationTrigger && onOpenMigration && (
              <button
                type="button"
                onClick={onOpenMigration}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-[#0F2942] bg-white border border-slate-300 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap"
              >
                <CloudUpload className="w-3.5 h-3.5" />
                <span>{t.migrationOpenTriggerBtn}</span>
              </button>
            )}

            {/* Language Switcher */}
            <div
              role="group"
              aria-label="Language"
              className="inline-flex items-center gap-1 p-0.5 bg-slate-200/80 rounded-lg"
            >
              <button
                type="button"
                onClick={() => onLanguageChange('si')}
                className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  lang === 'si'
                    ? 'bg-white text-[#0F2942] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.languageSi}
              </button>
              <button
                type="button"
                onClick={() => onLanguageChange('en')}
                className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  lang === 'en'
                    ? 'bg-white text-[#0F2942] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.languageEn}
              </button>
            </div>

            {onSignOut && (
              <div className="inline-flex items-center gap-2 pl-2 border-l border-slate-300">
                {signedInUsername && (
                  <span className="hidden sm:inline text-xs text-slate-600 font-medium">
                    {signedInUsername}{' '}
                    <span className="text-[10px] text-slate-500 font-normal">
                      ({isOfficer
                        ? signedInUsername === 'public'
                          ? (lang === 'si' ? 'නිරීක්ෂක' : 'View Only')
                          : (lang === 'si' ? 'නිලධාරී' : 'Officer')
                        : (lang === 'si' ? 'පරිපාලක' : 'Admin')})
                    </span>
                  </span>
                )}
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:text-[#881337] bg-white border border-slate-300 hover:border-slate-400 rounded-md transition-colors whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>{t.authSignOutBtn}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
