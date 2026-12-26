import { CheckCircle2, RotateCcw, Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { TranslationStrings } from '../i18n/translations';
import { General35LayoutConfig, SignatureSlotConfig } from '../types/voucher';

interface LayoutConfiguratorProps {
  config: General35LayoutConfig;
  t: TranslationStrings;
  onSave: (config: General35LayoutConfig) => void;
  onReset: () => void;
}

export function LayoutConfigurator({ config, t, onSave, onReset }: LayoutConfiguratorProps) {
  const [draft, setDraft] = useState<General35LayoutConfig>(config);
  const [savedToast, setSavedToast] = useState(false);

  useEffect(() => {
    setDraft(config);
  }, [config]);

  const updateField = <K extends keyof General35LayoutConfig>(
    key: K,
    value: General35LayoutConfig[K]
  ) => {
    setSavedToast(false);
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const updateSignature = (
    side: 'frontSignatureLabels' | 'reverseSignatureLabels',
    id: string,
    patch: Partial<SignatureSlotConfig>
  ) => {
    setSavedToast(false);
    setDraft((prev) => ({
      ...prev,
      [side]: prev[side].map((slot) => (slot.id === id ? { ...slot, ...patch } : slot)),
    }));
  };

  const handleSave = () => {
    onSave(draft);
    setSavedToast(true);
  };

  const handleReset = () => {
    onReset();
    setSavedToast(false);
  };

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F2942] tracking-tight">{t.configTitle}</h1>
          <p className="mt-1 text-sm text-slate-600">{t.configSubtitle}</p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {savedToast && (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
              <CheckCircle2 className="w-4 h-4" />
              <span>{t.configSavedToast}</span>
            </span>
          )}
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{t.resetConfigBtn}</span>
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163a5c]"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{t.saveConfigBtn}</span>
          </button>
        </div>
      </div>

      {/* Section 1: Header & Form Code */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <h2 className="text-base font-bold text-[#0F2942] border-b border-slate-100 pb-3">
          {t.configHeaderSection}
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {t.formCodeSiLabel}
            </label>
            <input
              type="text"
              value={draft.formCodeSinhala}
              onChange={(e) => updateField('formCodeSinhala', e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {t.formCodeEnLabel}
            </label>
            <input
              type="text"
              value={draft.formCodeEnglish}
              onChange={(e) => updateField('formCodeEnglish', e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {t.councilNameSiLabel}
            </label>
            <input
              type="text"
              value={draft.councilNameSinhala}
              onChange={(e) => updateField('councilNameSinhala', e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {t.councilNameEnLabel}
            </label>
            <input
              type="text"
              value={draft.councilNameEnglish}
              onChange={(e) => updateField('councilNameEnglish', e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {t.departmentSiLabel}
            </label>
            <input
              type="text"
              value={draft.departmentSinhala}
              onChange={(e) => updateField('departmentSinhala', e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {t.departmentEnLabel}
            </label>
            <input
              type="text"
              value={draft.departmentEnglish}
              onChange={(e) => updateField('departmentEnglish', e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
        </div>
      </section>

      {/* Section 2: Print Style & Margins */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <h2 className="text-base font-bold text-[#0F2942] border-b border-slate-100 pb-3">
          {t.configPrintStyleSection}
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {t.printLangLabel}
            </label>
            <select
              value={draft.printLanguage}
              onChange={(e) =>
                updateField('printLanguage', e.target.value as 'si' | 'en' | 'bilingual')
              }
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="bilingual">{t.printLangBilingual}</option>
              <option value="si">{t.printLangSi}</option>
              <option value="en">{t.printLangEn}</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {t.printFontLabel}
            </label>
            <select
              value={draft.printFontStyle}
              onChange={(e) => updateField('printFontStyle', e.target.value as 'serif' | 'sans')}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="serif">{t.printFontSerif}</option>
              <option value="sans">{t.printFontSans}</option>
            </select>
          </div>

          <div className="sm:col-span-2">
            <label className="inline-flex items-center gap-2.5 text-sm text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.showFormBorders}
                onChange={(e) => updateField('showFormBorders', e.target.checked)}
                className="w-4 h-4 accent-[#0F2942]"
              />
              <span>{t.showBordersLabel}</span>
            </label>
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-2">
              {t.marginsLabel}
            </label>
            <div className="grid grid-cols-3 gap-3 max-w-md">
              <input
                type="number"
                min={5}
                max={25}
                value={draft.marginTopMm}
                onChange={(e) => updateField('marginTopMm', Number(e.target.value) || 10)}
                className="px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                min={5}
                max={25}
                value={draft.marginBottomMm}
                onChange={(e) => updateField('marginBottomMm', Number(e.target.value) || 10)}
                className="px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                min={5}
                max={25}
                value={draft.marginSideMm}
                onChange={(e) => updateField('marginSideMm', Number(e.target.value) || 12)}
                className="px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Section 3: Front Side */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <h2 className="text-base font-bold text-[#0F2942] border-b border-slate-100 pb-3">
          {t.configFrontSection}
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {t.frontHeadingSiLabel}
            </label>
            <input
              type="text"
              value={draft.frontHeadingSinhala}
              onChange={(e) => updateField('frontHeadingSinhala', e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {t.frontHeadingEnLabel}
            </label>
            <input
              type="text"
              value={draft.frontHeadingEnglish}
              onChange={(e) => updateField('frontHeadingEnglish', e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {t.frontCertSiLabel}
            </label>
            <textarea
              rows={2}
              value={draft.frontCertificationTextSi}
              onChange={(e) => updateField('frontCertificationTextSi', e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {t.frontCertEnLabel}
            </label>
            <textarea
              rows={2}
              value={draft.frontCertificationTextEn}
              onChange={(e) => updateField('frontCertificationTextEn', e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
        </div>

        <div className="pt-2 space-y-2.5">
          <div className="text-xs font-semibold text-slate-700">{t.signatureBlocksLabel}</div>
          {draft.frontSignatureLabels.map((slot) => (
            <div
              key={slot.id}
              className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2.5 bg-slate-50 border border-slate-200 rounded-lg"
            >
              <div className="sm:col-span-1 flex justify-center">
                <input
                  type="checkbox"
                  checked={slot.enabled}
                  onChange={(e) =>
                    updateSignature('frontSignatureLabels', slot.id, { enabled: e.target.checked })
                  }
                  className="w-4 h-4 accent-[#0F2942]"
                />
              </div>
              <div className="sm:col-span-5">
                <input
                  type="text"
                  value={slot.labelSi}
                  onChange={(e) =>
                    updateSignature('frontSignatureLabels', slot.id, { labelSi: e.target.value })
                  }
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                />
              </div>
              <div className="sm:col-span-6">
                <input
                  type="text"
                  value={slot.labelEn}
                  onChange={(e) =>
                    updateSignature('frontSignatureLabels', slot.id, { labelEn: e.target.value })
                  }
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Section 4: Reverse Side */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <h2 className="text-base font-bold text-[#0F2942] border-b border-slate-100 pb-3">
          {t.configReverseSection}
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {t.reverseHeadingSiLabel}
            </label>
            <input
              type="text"
              value={draft.reverseHeadingSinhala}
              onChange={(e) => updateField('reverseHeadingSinhala', e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {t.reverseHeadingEnLabel}
            </label>
            <input
              type="text"
              value={draft.reverseHeadingEnglish}
              onChange={(e) => updateField('reverseHeadingEnglish', e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {t.reverseCertSiLabel}
            </label>
            <textarea
              rows={2}
              value={draft.reverseCertificationTextSi}
              onChange={(e) => updateField('reverseCertificationTextSi', e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {t.reverseCertEnLabel}
            </label>
            <textarea
              rows={2}
              value={draft.reverseCertificationTextEn}
              onChange={(e) => updateField('reverseCertificationTextEn', e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
        </div>

        <div className="pt-2 space-y-2">
          <div className="text-xs font-semibold text-slate-700">
            {t.reverseSectionsToggleLabel}
          </div>
          <div className="flex flex-col gap-2">
            <label className="inline-flex items-center gap-2 text-sm text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.showReverseFrrNotice ?? true}
                onChange={(e) => updateField('showReverseFrrNotice', e.target.checked)}
                className="w-4 h-4 accent-[#0F2942]"
              />
              <span>{t.toggleFrrNotice}</span>
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.showReverseTaxSchedule}
                onChange={(e) => updateField('showReverseTaxSchedule', e.target.checked)}
                className="w-4 h-4 accent-[#0F2942]"
              />
              <span>{t.toggleTaxSchedule}</span>
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.showReverseVoteSummary}
                onChange={(e) => updateField('showReverseVoteSummary', e.target.checked)}
                className="w-4 h-4 accent-[#0F2942]"
              />
              <span>{t.toggleVoteSummary}</span>
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.showReversePayeeReceipt}
                onChange={(e) => updateField('showReversePayeeReceipt', e.target.checked)}
                className="w-4 h-4 accent-[#0F2942]"
              />
              <span>{t.togglePayeeReceipt}</span>
            </label>
          </div>
        </div>

        <div className="pt-2 space-y-2.5">
          <div className="text-xs font-semibold text-slate-700">{t.signatureBlocksLabel}</div>
          {draft.reverseSignatureLabels.map((slot) => (
            <div
              key={slot.id}
              className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2.5 bg-slate-50 border border-slate-200 rounded-lg"
            >
              <div className="sm:col-span-1 flex justify-center">
                <input
                  type="checkbox"
                  checked={slot.enabled}
                  onChange={(e) =>
                    updateSignature('reverseSignatureLabels', slot.id, { enabled: e.target.checked })
                  }
                  className="w-4 h-4 accent-[#0F2942]"
                />
              </div>
              <div className="sm:col-span-5">
                <input
                  type="text"
                  value={slot.labelSi}
                  onChange={(e) =>
                    updateSignature('reverseSignatureLabels', slot.id, { labelSi: e.target.value })
                  }
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                />
              </div>
              <div className="sm:col-span-6">
                <input
                  type="text"
                  value={slot.labelEn}
                  onChange={(e) =>
                    updateSignature('reverseSignatureLabels', slot.id, { labelEn: e.target.value })
                  }
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                />
              </div>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
