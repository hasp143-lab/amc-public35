import { CheckCircle2, Eye, EyeOff, KeyRound, Lock, ShieldCheck, X } from 'lucide-react';
import { useState } from 'react';
import { OFFICER_AUTH_EMAIL, OFFICER_UID, OFFICER_USERNAME } from '../config/authConfig';
import { Language } from '../types/voucher';
import { setOfficerPassword } from '../services/adminAuthService';

interface OfficerPasswordModalProps {
  isOpen: boolean;
  onClose: () => void;
  lang: Language;
}

export function OfficerPasswordModal({
  isOpen,
  onClose,
  lang,
}: OfficerPasswordModalProps) {
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMessage(null);

    if (newPassword.length < 8) {
      setStatusMessage({
        type: 'error',
        text:
          lang === 'si'
            ? 'මුරපදය අවම වශයෙන් අක්ෂර 8ක් විය යුතුය.'
            : 'Password must be at least 8 characters long.',
      });
      return;
    }

    if (newPassword !== confirmPassword) {
      setStatusMessage({
        type: 'error',
        text:
          lang === 'si'
            ? 'මුරපද දෙක එකිනෙකට නොගැළපේ.'
            : 'Passwords do not match.',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await setOfficerPassword(newPassword);
      if (res.success) {
        setStatusMessage({
          type: 'success',
          text:
            lang === 'si'
              ? 'නිලධාරී මුරපදය සාර්ථකව වෙනස් කරන ලදී. සියලු නිලධාරීන් හට නව මුරපදයෙන් පිවිසිය හැක.'
              : 'Shared Officer password updated successfully. All council officers can now sign in with this new password.',
        });
        setNewPassword('');
        setConfirmPassword('');
      } else {
        setStatusMessage({
          type: 'error',
          text: res.message,
        });
      }
    } catch (err: unknown) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update password',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="officer-pwd-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
    >
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-lg w-full overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-6 py-4 bg-[#0F2942] text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <KeyRound className="w-5 h-5 text-amber-300" />
            <h2 id="officer-pwd-modal-title" className="text-base font-bold">
              {lang === 'si'
                ? 'නිලධාරී පිවිසුම් මුරපදය කළමනාකරණය'
                : 'Manage Shared Officer Password'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-slate-300 hover:text-white p-1 rounded-lg transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Account Info Pill */}
        <div className="px-6 py-3.5 bg-slate-50 border-b border-slate-200 text-xs text-slate-700 space-y-1.5">
          <div className="flex items-center gap-2 text-slate-900 font-semibold">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <span>
              {lang === 'si'
                ? 'සමස්ත නිලධාරීන් සඳහා තනි පොදු පිවිසුම් ගිණුම'
                : 'Single Shared View-Only Officer Account'}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 text-[11px] font-mono-tabular text-slate-600 pt-1">
            <div>
              <span className="text-slate-400">Username: </span>
              <strong className="text-slate-800 font-bold">{OFFICER_USERNAME}</strong>
            </div>
            <div>
              <span className="text-slate-400">Role: </span>
              <span className="text-amber-700 font-semibold">Strictly View-Only</span>
            </div>
            <div className="col-span-2">
              <span className="text-slate-400">Firebase Auth: </span>
              <span className="text-slate-700">{OFFICER_AUTH_EMAIL}</span>
            </div>
            <div className="col-span-2">
              <span className="text-slate-400">UID: </span>
              <span className="text-slate-700">{OFFICER_UID}</span>
            </div>
          </div>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <p className="text-xs text-slate-600 leading-relaxed">
            {lang === 'si'
              ? 'පරිපාලක වශයෙන් ඔබට ඕනෑම අවස්ථාවක මෙම පොදු මුරපදය වෙනස් කළ හැක. මුරපදය වෙනස් කළ පසු සියලු නිරීක්ෂණ නිලධාරීන් නව මුරපදය භාවිතා කළ යුතුය.'
              : 'As the Council Administrator, you can update this shared password at any time. All officers will use the updated password to sign in with strictly read-only access.'}
          </p>

          <div className="space-y-3">
            <div>
              <label
                htmlFor="new-officer-password"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                {lang === 'si' ? 'නව මුරපදය (New Password)' : 'New Officer Password'}
              </label>
              <div className="relative">
                <input
                  id="new-officer-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3 py-2 pr-10 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <span className="text-[11px] text-slate-500 mt-0.5 block">
                {lang === 'si' ? 'අවම වශයෙන් අක්ෂර 8ක්' : 'Minimum 8 characters'}
              </span>
            </div>

            <div>
              <label
                htmlFor="confirm-officer-password"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                {lang === 'si'
                  ? 'නව මුරපදය නැවත තහවුරු කරන්න (Confirm)'
                  : 'Confirm New Password'}
              </label>
              <input
                id="confirm-officer-password"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
              />
            </div>
          </div>

          {statusMessage && (
            <div
              className={`p-3 rounded-lg text-xs flex items-start gap-2 ${
                statusMessage.type === 'success'
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-red-50 text-red-800 border border-red-200'
              }`}
            >
              {statusMessage.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <Lock className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              )}
              <span className="leading-relaxed">{statusMessage.text}</span>
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
            >
              {lang === 'si' ? 'වසන්න (Close)' : 'Close'}
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] rounded-lg transition-colors disabled:opacity-60"
            >
              {isSubmitting
                ? lang === 'si'
                  ? 'යාවත්කාලීන වෙමින් පවතී...'
                  : 'Updating...'
                : lang === 'si'
                  ? 'මුරපදය සුරකින්න (Save Password)'
                  : 'Save New Password'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
