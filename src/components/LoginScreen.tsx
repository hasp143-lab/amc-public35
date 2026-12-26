import { FormEvent, useState } from 'react';
import { signInWithEmailAndPassword, User } from 'firebase/auth';
import { Check, Copy, Lock, LogOut, ShieldCheck } from 'lucide-react';
import {
  AUTHORIZED_AUTH_EMAIL,
  AUTHORIZED_USERNAME,
  AUTHORIZED_UID,
  OFFICER_AUTH_EMAIL,
  OFFICER_USERNAME,
  PUBLIC_AUTH_EMAIL,
  PUBLIC_USERNAME,
} from '../config/authConfig';
import { auth } from '../firebase';
import { TranslationStrings } from '../i18n/translations';
import { Language } from '../types/voucher';

interface LoginScreenProps {
  lang: Language;
  onLanguageChange: (lang: Language) => void;
  t: TranslationStrings;
  pendingUidUser?: User | null;
  unauthorizedUser?: User | null;
  onSignOut: () => Promise<void>;
}

export function LoginScreen({
  lang,
  onLanguageChange,
  t,
  pendingUidUser,
  unauthorizedUser,
  onSignOut,
}: LoginScreenProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedUid, setCopiedUid] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const normalizedUsername = username.trim().toLowerCase();
    let targetEmail = '';
    if (normalizedUsername === AUTHORIZED_USERNAME) {
      targetEmail = AUTHORIZED_AUTH_EMAIL;
    } else if (normalizedUsername === OFFICER_USERNAME) {
      targetEmail = OFFICER_AUTH_EMAIL;
    } else if (normalizedUsername === PUBLIC_USERNAME) {
      targetEmail = PUBLIC_AUTH_EMAIL;
    } else if (normalizedUsername.includes('@')) {
      targetEmail = normalizedUsername;
    } else {
      setErrorMsg(t.authErrorInvalidUsername);
      return;
    }

    if (!password) {
      setErrorMsg(t.authErrorEmptyPassword);
      return;
    }

    setSubmitting(true);
    try {
      await signInWithEmailAndPassword(auth, targetEmail, password);
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (
        code === 'auth/wrong-password' ||
        code === 'auth/invalid-credential' ||
        code === 'auth/user-not-found'
      ) {
        setErrorMsg(t.authErrorInvalidCredentials);
      } else {
        setErrorMsg(t.authErrorGeneric);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyUid = async () => {
    if (!pendingUidUser?.uid) return;
    try {
      await navigator.clipboard.writeText(pendingUidUser.uid);
      setCopiedUid(true);
      window.setTimeout(() => setCopiedUid(false), 2500);
    } catch {
      // Clipboard API may be restricted in some contexts
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between p-4 sm:p-6">
      {/* Top Language Toggle */}
      <div className="max-w-md w-full mx-auto flex justify-end">
        <div
          role="group"
          aria-label="Language"
          className="inline-flex items-center gap-1 p-0.5 bg-slate-200/80 rounded-lg"
        >
          <button
            type="button"
            onClick={() => onLanguageChange('si')}
            className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
              lang === 'si' ? 'bg-white text-[#0F2942] shadow-xs' : 'text-slate-600'
            }`}
          >
            {t.languageSi}
          </button>
          <button
            type="button"
            onClick={() => onLanguageChange('en')}
            className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
              lang === 'en' ? 'bg-white text-[#0F2942] shadow-xs' : 'text-slate-600'
            }`}
          >
            {t.languageEn}
          </button>
        </div>
      </div>

      {/* Main Authentication Card */}
      <main className="max-w-md w-full mx-auto my-auto bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
        <div className="bg-[#0F2942] px-6 py-5 text-white border-b-4 border-[#881337]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-white/10 flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight">{t.councilFull}</h1>
              <p className="text-xs text-slate-200 mt-0.5">{t.appName} · {t.formShort}</p>
            </div>
          </div>
        </div>

        <div className="p-6 space-y-5">
          {pendingUidUser && !AUTHORIZED_UID ? (
            <div className="space-y-4">
              <div className="flex items-start gap-2.5 bg-amber-50 border border-amber-200 rounded-lg p-3.5">
                <ShieldCheck className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h2 className="text-sm font-bold text-amber-950">{t.authPendingUidTitle}</h2>
                  <p className="text-xs text-amber-900 leading-relaxed">{t.authPendingUidDesc}</p>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  {t.authYourUidLabel}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={pendingUidUser.uid}
                    className="w-full px-3 py-2 text-xs font-mono-tabular bg-slate-100 border border-slate-300 rounded-lg text-slate-900 select-all"
                  />
                  <button
                    type="button"
                    onClick={handleCopyUid}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163a5c] whitespace-nowrap shrink-0"
                  >
                    {copiedUid ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>{t.authUidCopied}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>{t.authCopyUidBtn}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => void onSignOut()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{t.authSignOutBtn}</span>
              </button>
            </div>
          ) : unauthorizedUser ? (
            <div className="space-y-4">
              <div className="bg-red-50 border border-red-200 rounded-lg p-3.5 text-xs text-red-800 leading-relaxed">
                {t.authErrorUnauthorizedUid}
              </div>
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] rounded-lg transition-colors"
              >
                <LogOut className="w-4 h-4" />
                <span>{t.authSignOutBtn}</span>
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              <div>
                <h2 className="text-base font-bold text-[#0F2942]">{t.authTitle}</h2>
                <p className="text-xs text-slate-500 mt-0.5">{t.authSubtitle}</p>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="bg-red-50 border border-red-200 text-red-800 text-xs rounded-lg p-3 leading-relaxed"
                >
                  {errorMsg}
                </div>
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor="login-username"
                  className="block text-xs font-semibold text-slate-700"
                >
                  {t.authUsernameLabel}
                </label>
                <input
                  id="login-username"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={
                    lang === 'si'
                      ? 'samantha (පරිපාලක), public (මහජන) හෝ officer'
                      : 'samantha (Admin), public (Public) or officer'
                  }
                  disabled={submitting}
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F2942] focus:border-[#0F2942]"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="login-password"
                  className="block text-xs font-semibold text-slate-700"
                >
                  {t.authPasswordLabel}
                </label>
                <input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t.authPasswordPlaceholder}
                  disabled={submitting}
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F2942] focus:border-[#0F2942]"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] disabled:opacity-60 rounded-lg transition-colors shadow-xs"
              >
                {submitting ? t.authSigningIn : t.authSignInBtn}
              </button>
            </form>
          )}
        </div>
      </main>

      <footer className="text-center text-xs text-slate-400 py-2">
        {t.councilFull} · {t.formShort}
      </footer>
    </div>
  );
}
