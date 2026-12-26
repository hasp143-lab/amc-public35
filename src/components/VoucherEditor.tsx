import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Lock,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { TranslationStrings } from '../i18n/translations';
import { AgreementRecord } from '../types/agreement';
import { BudgetLedgerSnapshot } from '../types/budget';
import {
  AdditionalWithholding,
  ContractorCategory,
  Language,
  TaxCalculationBasis,
  VoucherLineItem,
  VoucherPaymentStatus,
  VoucherRecord,
  WithholdingMethod,
} from '../types/voucher';
import {
  applyAgreementToVoucher,
  deriveVoucherClassificationFromHead,
  findAgreementByFileNumber,
  findLinkedAgreementForVoucher,
  resolveContractForAgreement,
  validateVoucherAgreementConsistency,
} from '../utils/agreementVoucherIntegration';
import {
  computeContractSummary,
  computeHeadBudgetSummary,
  deriveFinancialYear,
  sortHeadsHierarchically,
} from '../utils/budgetLedger';
import {
  calculateBasisPoints,
  calculateVoucherFinancials,
  centsToDecimalInput,
  formatCents,
  parseLkrInputToCents,
  parseRetentionPercent,
  SSCL_BASIS_POINTS,
  VAT_BASIS_POINTS,
} from '../utils/currency';
import {
  transliterateSinglishToSinhala,
  transliterateWordBeforeCursor,
} from '../utils/sinhalaTransliteration';

interface VoucherEditorProps {
  voucher: VoucherRecord;
  isNew: boolean;
  budgetSnapshot: BudgetLedgerSnapshot;
  agreements?: AgreementRecord[];
  lang: Language;
  t: TranslationStrings;
  onChange: (updated: VoucherRecord) => void;
  onSave: (voucher: VoucherRecord, goToPreview: boolean) => Promise<void> | void;
}

export function VoucherEditor({
  voucher,
  isNew,
  budgetSnapshot,
  agreements = [],
  lang,
  t,
  onChange,
  onSave,
}: VoucherEditorProps) {
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [enableSinhalaTyping, setEnableSinhalaTyping] = useState<boolean>(true);

  const handleTextChange = (field: keyof VoucherRecord, val: string) => {
    updateField(field, val);
  };

  const handleKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>,
    field: keyof VoucherRecord,
    val: string
  ) => {
    if (!enableSinhalaTyping) return;
    if (e.key === ' ' || e.key === 'Enter') {
      const target = e.currentTarget;
      const isTextarea = target.tagName === 'TEXTAREA';
      const separator: ' ' | '\n' | '' =
        e.key === ' ' ? ' ' : isTextarea ? '\n' : '';
      const selStart = target.selectionStart ?? val.length;
      const selEnd = target.selectionEnd ?? val.length;
      const result = transliterateWordBeforeCursor(val, selStart, selEnd, separator);
      if (!result) return;
      e.preventDefault();
      updateField(field, result.nextValue);
      requestAnimationFrame(() => {
        try {
          target.setSelectionRange(result.nextCursor, result.nextCursor);
        } catch {
          // Ignore selection errors on unsupported input types
        }
      });
    }
  };

  const handleBlur = (field: keyof VoucherRecord, val: string) => {
    if (!enableSinhalaTyping) return;
    const converted = transliterateSinglishToSinhala(val);
    if (converted !== val) {
      updateField(field, converted);
    }
  };

  const handleLineItemTextChange = (id: string, patchKey: 'dateOrRef' | 'description', val: string) => {
    handleUpdateLineItem(id, { [patchKey]: val });
  };

  const handleLineItemKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    id: string,
    patchKey: 'dateOrRef' | 'description',
    val: string
  ) => {
    if (!enableSinhalaTyping) return;
    if (e.key === ' ' || e.key === 'Enter') {
      const target = e.currentTarget;
      const separator: ' ' | '' = e.key === ' ' ? ' ' : '';
      const selStart = target.selectionStart ?? val.length;
      const selEnd = target.selectionEnd ?? val.length;
      const result = transliterateWordBeforeCursor(val, selStart, selEnd, separator);
      if (!result) return;
      e.preventDefault();
      handleUpdateLineItem(id, { [patchKey]: result.nextValue });
      requestAnimationFrame(() => {
        try {
          target.setSelectionRange(result.nextCursor, result.nextCursor);
        } catch {
          // Ignore selection errors
        }
      });
    }
  };

  const handleLineItemBlur = (id: string, patchKey: 'dateOrRef' | 'description', val: string) => {
    if (!enableSinhalaTyping) return;
    const converted = transliterateSinglishToSinhala(val);
    if (converted !== val) {
      handleUpdateLineItem(id, { [patchKey]: converted });
    }
  };

  const calculations = useMemo(() => calculateVoucherFinancials(voucher, lang), [voucher, lang]);

  const orderedHeads = useMemo(
    () => sortHeadsHierarchically(budgetSnapshot.heads),
    [budgetSnapshot.heads]
  );

  const selectableHeads = useMemo(
    () => orderedHeads.filter((h) => h.isActive || h.id === voucher.expenditureHeadId),
    [orderedHeads, voucher.expenditureHeadId]
  );

  const effectiveYear = useMemo(
    () => deriveFinancialYear(voucher.voucherDate, voucher.financialYear),
    [voucher.voucherDate, voucher.financialYear]
  );

  const currentPaymentStatus: VoucherPaymentStatus = voucher.paymentStatus ?? 'draft';

  const linkedAgreement = useMemo(
    () => findLinkedAgreementForVoucher(voucher, agreements),
    [voucher.projectNumber, agreements]
  );

  const linkedAgreementContract = useMemo(
    () =>
      linkedAgreement
        ? resolveContractForAgreement(linkedAgreement, budgetSnapshot.contracts ?? [])
        : undefined,
    [linkedAgreement, budgetSnapshot.contracts]
  );

  const effectiveAgreementHeadId =
    linkedAgreementContract?.expenditureHeadId || linkedAgreement?.expenditureHeadId || '';

  const linkedAgreementHasHead = Boolean(effectiveAgreementHeadId);
  const linkedAgreementHasContract = Boolean(linkedAgreementContract);

  const selectedHeadSummary = useMemo(() => {
    if (!voucher.expenditureHeadId) return null;
    return computeHeadBudgetSummary(budgetSnapshot, effectiveYear, voucher.expenditureHeadId);
  }, [budgetSnapshot, effectiveYear, voucher.expenditureHeadId]);

  const selectableContracts = useMemo(() => {
    const all = budgetSnapshot.contracts ?? [];
    return all.filter((c) => {
      if (c.id === voucher.contractId) return true;
      if (c.status === 'cancelled') return false;
      if (c.financialYear !== effectiveYear) return false;
      if (voucher.expenditureHeadId && c.expenditureHeadId !== voucher.expenditureHeadId) {
        return false;
      }
      return true;
    });
  }, [budgetSnapshot.contracts, effectiveYear, voucher.expenditureHeadId, voucher.contractId]);

  const selectedContract = useMemo(
    () => (budgetSnapshot.contracts ?? []).find((c) => c.id === voucher.contractId),
    [budgetSnapshot.contracts, voucher.contractId]
  );

  const selectedContractSummary = useMemo(() => {
    if (!selectedContract) return null;
    return computeContractSummary(selectedContract, budgetSnapshot);
  }, [selectedContract, budgetSnapshot]);

  // Calculate how much is already recorded in ledger for this voucher in (effectiveYear, expenditureHeadId)
  const recordedNetForThisVoucherInSelectedBucket = useMemo(() => {
    if (!voucher.expenditureHeadId) return 0;
    let net = 0;
    for (const tx of budgetSnapshot.transactions) {
      if (
        tx.voucherId === voucher.id &&
        tx.financialYear === effectiveYear &&
        tx.expenditureHeadId === voucher.expenditureHeadId
      ) {
        if (tx.type === 'VOUCHER_PAYMENT') net += tx.amountCents;
        else if (tx.type === 'VOUCHER_REVERSAL') net -= tx.amountCents;
      }
    }
    return net;
  }, [budgetSnapshot.transactions, voucher.id, effectiveYear, voucher.expenditureHeadId]);

  const recordedNetForSelectedContract = useMemo(() => {
    if (!selectedContract) return 0;
    let net = 0;
    for (const tx of budgetSnapshot.transactions) {
      if (
        tx.voucherId === voucher.id &&
        tx.contractId === selectedContract.id &&
        tx.financialYear === selectedContract.financialYear &&
        tx.expenditureHeadId === selectedContract.expenditureHeadId
      ) {
        if (tx.type === 'VOUCHER_PAYMENT') net += tx.amountCents;
        else if (tx.type === 'VOUCHER_REVERSAL') net -= tx.amountCents;
      }
    }
    return net;
  }, [budgetSnapshot.transactions, voucher.id, selectedContract]);

  const projectedBalanceAfterPaid = useMemo(() => {
    if (!selectedHeadSummary) return null;
    return (
      selectedHeadSummary.remainingBalanceCents +
      recordedNetForThisVoucherInSelectedBucket -
      calculations.grossWithTaxesCents
    );
  }, [
    selectedHeadSummary,
    recordedNetForThisVoucherInSelectedBucket,
    calculations.grossWithTaxesCents,
  ]);

  const projectedContractUnpaidAfterPaid = useMemo(() => {
    if (!selectedContractSummary) return null;
    if (selectedContractSummary.contract.status === 'cancelled') return 0;
    const nextPaid =
      selectedContractSummary.paidCents -
      recordedNetForSelectedContract +
      calculations.grossWithTaxesCents;
    return Math.max(0, selectedContractSummary.contract.contractAmountCents - nextPaid);
  }, [
    selectedContractSummary,
    recordedNetForSelectedContract,
    calculations.grossWithTaxesCents,
  ]);

  const grossParsed = useMemo(
    () => parseLkrInputToCents(voucher.grossAmountInput, false),
    [voucher.grossAmountInput]
  );
  const retentionPercentParsed = useMemo(
    () => parseRetentionPercent(voucher.retentionPercentInput ?? ''),
    [voucher.retentionPercentInput]
  );
  const retentionParsed = useMemo(
    () => parseLkrInputToCents(voucher.retentionAmountInput, true),
    [voucher.retentionAmountInput]
  );

  const formValidationErrors = useMemo(() => {
    const errors: string[] = [];
    if (!voucher.voucherDate.trim()) {
      errors.push(lang === 'si' ? 'වවුචර් දිනය තෝරන්න.' : 'Voucher Date is required.');
    }
    if (!voucher.contractorName.trim()) {
      errors.push(
        lang === 'si'
          ? 'කොන්ත්‍රාත්කරුගේ / ගෙවීම් ලබන්නාගේ නම ඇතුළත් කරන්න.'
          : 'Contractor / Payee Name is required.'
      );
    }
    if (!voucher.paymentParticulars.trim()) {
      errors.push(
        lang === 'si'
          ? 'ගෙවීම් විස්තර (Payment Particulars) ඇතුළත් කරන්න.'
          : 'Payment Particulars text is required.'
      );
    }
    const agreementConsistency = validateVoucherAgreementConsistency(
      voucher,
      agreements,
      budgetSnapshot.heads,
      budgetSnapshot.contracts
    );
    if (!agreementConsistency.valid) {
      errors.push(
        (lang === 'si' ? agreementConsistency.errorSi : agreementConsistency.errorEn) ||
          'Linked agreement expenditure head mismatch.'
      );
    }

    return [...errors, ...calculations.validationErrors];
  }, [
    voucher,
    calculations.validationErrors,
    lang,
    agreements,
    budgetSnapshot.heads,
    budgetSnapshot.contracts,
  ]);

  const syncRetentionWithPercent = (nextVoucher: VoucherRecord): VoucherRecord => {
    const pct = parseRetentionPercent(nextVoucher.retentionPercentInput ?? '');
    if (!pct.isEmpty && pct.valid) {
      const nextCalc = calculateVoucherFinancials(nextVoucher, lang);
      return {
        ...nextVoucher,
        retentionAmountInput: centsToDecimalInput(nextCalc.retentionCents),
      };
    }
    return nextVoucher;
  };

  const updateField = <K extends keyof VoucherRecord>(field: K, value: VoucherRecord[K]) => {
    setSavedNotice(false);
    setSaveError(null);
    const nextVoucher = syncRetentionWithPercent({
      ...voucher,
      [field]: value,
    });
    onChange(nextVoucher);
  };

  const handleProjectNumberChange = (val: string) => {
    setSavedNotice(false);
    setSaveError(null);
    const trimmedVal = val.trim();
    const prevMatched = findAgreementByFileNumber(agreements, voucher.projectNumber);
    const nextMatched = findAgreementByFileNumber(agreements, trimmedVal);

    let nextBase = syncRetentionWithPercent({
      ...voucher,
      projectNumber: val,
    });

    if (trimmedVal === '') {
      // If agreement number is cleared, clear auto-populated agreement fields without touching manual edits
      const oldAgreement = findAgreementByFileNumber(agreements, voucher.projectNumber);
      const oldContract = oldAgreement
        ? resolveContractForAgreement(oldAgreement, budgetSnapshot.contracts ?? [])
        : undefined;
      const autoProj = oldContract?.projectName || oldAgreement?.projectName || '';
      const autoContractor = oldAgreement?.contractorName || oldContract?.contractorName || '';

      if (autoProj && nextBase.projectName.trim() === autoProj.trim()) {
        nextBase.projectName = '';
      }
      if (autoProj && nextBase.paymentParticulars.trim() === autoProj.trim()) {
        nextBase.paymentParticulars = '';
      }
      if (autoContractor && nextBase.contractorName.trim() === autoContractor.trim()) {
        nextBase.contractorName = '';
      }
      if (oldAgreement?.expenditureHeadId && nextBase.expenditureHeadId === oldAgreement.expenditureHeadId) {
        nextBase.expenditureHeadId = undefined;
      }
      nextBase.contractId = undefined;
    } else if (nextMatched) {
      const nextMatchedContract = resolveContractForAgreement(
        nextMatched,
        budgetSnapshot.contracts ?? []
      );
      const nextMatchedHeadId =
        nextMatchedContract?.expenditureHeadId || nextMatched.expenditureHeadId;

      const oldAgreement = findAgreementByFileNumber(agreements, voucher.projectNumber);
      const oldContract = oldAgreement
        ? resolveContractForAgreement(oldAgreement, budgetSnapshot.contracts ?? [])
        : voucher.contractId
          ? (budgetSnapshot.contracts ?? []).find((c) => c.id === voucher.contractId)
          : undefined;
      const previousAutoProjectName =
        oldContract?.projectName ||
        oldAgreement?.projectName ||
        '';

      nextBase = syncRetentionWithPercent(
        applyAgreementToVoucher(
          nextBase,
          nextMatched,
          budgetSnapshot.heads,
          budgetSnapshot.contracts ?? [],
          { previousAutoProjectName }
        )
      );
    } else {
      // Invalid or non-agreement custom project reference: clear previous agreement auto fields if switching away from a valid agreement
      if (prevMatched) {
        const oldContract = resolveContractForAgreement(prevMatched, budgetSnapshot.contracts ?? []);
        const autoProj = oldContract?.projectName || prevMatched.projectName || '';
        if (autoProj && nextBase.projectName.trim() === autoProj.trim()) {
          nextBase.projectName = '';
        }
        if (autoProj && nextBase.paymentParticulars.trim() === autoProj.trim()) {
          nextBase.paymentParticulars = '';
        }
        nextBase.contractId = undefined;
      }
    }

    onChange(nextBase);
  };

  const handleRetentionPercentChange = (rawPercent: string) => {
    setSavedNotice(false);
    const trimmed = rawPercent.trim();
    if (trimmed === '') {
      onChange({
        ...voucher,
        retentionPercentInput: '',
        retentionAmountInput: '',
      });
      return;
    }
    const nextVoucher = syncRetentionWithPercent({
      ...voucher,
      retentionPercentInput: rawPercent,
    });
    onChange(nextVoucher);
  };

  const hasPricedLineItems = useMemo(
    () => voucher.lineItems.some((item) => item.amountInput.trim() !== ''),
    [voucher.lineItems]
  );

  const applyLineItemsUpdate = (nextLineItems: VoucherLineItem[]) => {
    setSavedNotice(false);
    setSaveError(null);

    const hadPriced = voucher.lineItems.some((item) => item.amountInput.trim() !== '');
    const nextHasPriced = nextLineItems.some((item) => item.amountInput.trim() !== '');

    let nextGrossAmountInput = voucher.grossAmountInput;
    if (nextHasPriced) {
      let sumCents = 0;
      let allValid = true;
      for (const item of nextLineItems) {
        const parsed = parseLkrInputToCents(item.amountInput ?? '', true);
        if (!parsed.valid) {
          allValid = false;
          break;
        }
        sumCents += parsed.cents;
      }
      if (allValid) {
        nextGrossAmountInput = centsToDecimalInput(sumCents);
      }
    } else if (hadPriced || isNew) {
      nextGrossAmountInput = '';
    }

    const nextVoucher = syncRetentionWithPercent({
      ...voucher,
      lineItems: nextLineItems,
      grossAmountInput: nextGrossAmountInput,
    });
    onChange(nextVoucher);
  };

  const mainParticularsLineItem = useMemo(
    () => voucher.lineItems.find((item) => item.isMainParticulars),
    [voucher.lineItems]
  );

  const subLineItems = useMemo(
    () => voucher.lineItems.filter((item) => !item.isMainParticulars),
    [voucher.lineItems]
  );

  const handleMainParticularsUpdate = (
    patch: Partial<Pick<VoucherLineItem, 'amountInput' | 'isNonRetainable' | 'isTaxExempt'>>
  ) => {
    const existing = voucher.lineItems.find((item) => item.isMainParticulars);
    const nextEntry: VoucherLineItem = {
      id: existing?.id || 'main-particulars',
      dateOrRef: '',
      description: '',
      amountInput: patch.amountInput ?? existing?.amountInput ?? '',
      isNonRetainable: patch.isNonRetainable ?? existing?.isNonRetainable ?? false,
      isTaxExempt: patch.isTaxExempt ?? existing?.isTaxExempt ?? false,
      isMainParticulars: true,
    };
    const shouldKeep =
      nextEntry.amountInput.trim() !== '' ||
      Boolean(nextEntry.isNonRetainable) ||
      Boolean(nextEntry.isTaxExempt);
    const others = voucher.lineItems.filter((item) => !item.isMainParticulars);
    applyLineItemsUpdate(shouldKeep ? [nextEntry, ...others] : others);
  };

  const handleAddLineItem = () => {
    const newItem: VoucherLineItem = {
      id: `li-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      dateOrRef: '',
      description: '',
      amountInput: '',
      isNonRetainable: false,
      isTaxExempt: false,
    };
    applyLineItemsUpdate([...voucher.lineItems, newItem]);
  };

  const handleUpdateLineItem = (id: string, patch: Partial<VoucherLineItem>) => {
    applyLineItemsUpdate(
      voucher.lineItems.map((item) => (item.id === id ? { ...item, ...patch } : item))
    );
  };

  const handleRemoveLineItem = (id: string) => {
    applyLineItemsUpdate(voucher.lineItems.filter((item) => item.id !== id));
  };

  const handleAddWithholding = () => {
    const newEntry: AdditionalWithholding = {
      id: `wh-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      reason: '',
      method: 'percentage',
      valueInput: '',
    };
    const existing = voucher.additionalWithholdings ?? [];
    updateField('additionalWithholdings', [...existing, newEntry]);
  };

  const handleUpdateWithholding = (id: string, patch: Partial<AdditionalWithholding>) => {
    const existing = voucher.additionalWithholdings ?? [];
    updateField(
      'additionalWithholdings',
      existing.map((item) => (item.id === id ? { ...item, ...patch } : item))
    );
  };

  const handleRemoveWithholding = (id: string) => {
    const existing = voucher.additionalWithholdings ?? [];
    updateField(
      'additionalWithholdings',
      existing.filter((item) => item.id !== id)
    );
  };

  const handleSaveClick = async (goToPreview: boolean, overrideStatus?: VoucherPaymentStatus) => {
    if (isSaving) return;
    setSubmitAttempted(true);
    setSaveError(null);
    if (formValidationErrors.length > 0) {
      return;
    }
    const nextStatus = overrideStatus ?? voucher.paymentStatus ?? 'draft';
    const nextVoucher: VoucherRecord = {
      ...voucher,
      grossAmountInput:
        hasPricedLineItems && calculations.grossCents > 0
          ? centsToDecimalInput(calculations.grossCents)
          : voucher.grossAmountInput,
      financialYear: deriveFinancialYear(voucher.voucherDate, voucher.financialYear),
      paymentStatus: nextStatus,
      paidDate:
        nextStatus === 'paid'
          ? voucher.paidDate || voucher.voucherDate || new Date().toISOString().slice(0, 10)
          : voucher.paidDate,
    };

    setIsSaving(true);
    try {
      onChange(nextVoucher);
      await onSave(nextVoucher, goToPreview);
      if (!goToPreview) {
        setSavedNotice(true);
      }
    } catch (err) {
      setSavedNotice(false);
      setSaveError(
        err instanceof Error
          ? err.message
          : lang === 'si'
            ? 'වවුචරය සුරැකීමේදී දෝෂයක් ඇතිවිය.'
            : 'Failed to save voucher.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleExpenditureHeadSelect = (nextHeadId: string) => {
    if (linkedAgreementHasHead) {
      return;
    }
    setSavedNotice(false);
    setSaveError(null);
    const prevDerived = deriveVoucherClassificationFromHead(
      budgetSnapshot.heads,
      voucher.expenditureHeadId
    );
    const nextDerived = deriveVoucherClassificationFromHead(budgetSnapshot.heads, nextHeadId);
    const shouldSyncVoteHead =
      !voucher.voteHead.trim() || voucher.voteHead.trim() === prevDerived.voteHead;
    const shouldSyncObjectCode =
      !(voucher.objectCode ?? '').trim() ||
      (voucher.objectCode ?? '').trim() === prevDerived.objectCode;

    const currentContract = (budgetSnapshot.contracts ?? []).find(
      (c) => c.id === voucher.contractId
    );
    const keepContract =
      !nextHeadId || (currentContract && currentContract.expenditureHeadId === nextHeadId);

    onChange({
      ...voucher,
      expenditureHeadId: nextHeadId || undefined,
      contractId: keepContract ? voucher.contractId : undefined,
      voteHead: shouldSyncVoteHead ? nextDerived.voteHead : voucher.voteHead,
      objectCode: shouldSyncObjectCode ? nextDerived.objectCode : voucher.objectCode,
    });
  };

  const handleContractSelect = (nextContractId: string) => {
    if (linkedAgreementHasContract) {
      return;
    }
    setSavedNotice(false);
    setSaveError(null);
    const prevContract = (budgetSnapshot.contracts ?? []).find((c) => c.id === voucher.contractId);
    const nextContract = (budgetSnapshot.contracts ?? []).find((c) => c.id === nextContractId);

    if (!nextContract) {
      onChange({
        ...voucher,
        contractId: undefined,
      });
      return;
    }

    if (
      linkedAgreementHasHead &&
      effectiveAgreementHeadId &&
      nextContract.expenditureHeadId !== effectiveAgreementHeadId
    ) {
      return;
    }

    const effectiveHeadId = linkedAgreementHasHead
      ? effectiveAgreementHeadId
      : nextContract.expenditureHeadId;
    const prevDerived = deriveVoucherClassificationFromHead(
      budgetSnapshot.heads,
      voucher.expenditureHeadId
    );
    const nextDerived = deriveVoucherClassificationFromHead(budgetSnapshot.heads, effectiveHeadId);

    const shouldSyncVoteHead =
      !voucher.voteHead.trim() || voucher.voteHead.trim() === prevDerived.voteHead;
    const shouldSyncObjectCode =
      !(voucher.objectCode ?? '').trim() ||
      (voucher.objectCode ?? '').trim() === prevDerived.objectCode;

    const shouldSyncProjNo =
      !voucher.projectNumber.trim() ||
      (prevContract && voucher.projectNumber.trim() === prevContract.projectNumber.trim());
    const shouldSyncProjName =
      !voucher.projectName.trim() ||
      (prevContract && voucher.projectName.trim() === prevContract.projectName.trim());
    const shouldSyncContractor =
      !voucher.contractorName.trim() ||
      (prevContract && voucher.contractorName.trim() === prevContract.contractorName.trim());

    onChange({
      ...voucher,
      contractId: nextContract.id,
      expenditureHeadId: effectiveHeadId,
      voteHead: shouldSyncVoteHead ? nextDerived.voteHead : voucher.voteHead,
      objectCode: shouldSyncObjectCode ? nextDerived.objectCode : voucher.objectCode,
      projectNumber:
        shouldSyncProjNo && nextContract.projectNumber
          ? nextContract.projectNumber
          : voucher.projectNumber,
      projectName:
        shouldSyncProjName && nextContract.projectName
          ? nextContract.projectName
          : voucher.projectName,
      contractorName:
        shouldSyncContractor && nextContract.contractorName
          ? nextContract.contractorName
          : voucher.contractorName,
    });
  };

  const categoryOptions: ContractorCategory[] = [
    'community_society',
    'contractor_institution',
    'individual_contractor',
    'supplier',
  ];

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      <div className="mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F2942] tracking-tight">
            {isNew ? t.editorNewTitle : t.editorEditTitle}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {t.councilFull} · {t.formShort}
            {voucher.isDemo ? ` · ${t.demoLabel}` : ''}
          </p>
        </div>

        {savedNotice && (
          <div className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{t.savedToast}</span>
          </div>
        )}
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 bg-amber-50/70 border border-amber-200/80 px-4 py-2.5 rounded-xl">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-amber-900">{t.sinhalaTypingToggleTitle}:</span>
          <span className="text-xs text-amber-700 hidden sm:inline">{t.sinhalaTypingHint}</span>
        </div>
        <button
          type="button"
          onClick={() => setEnableSinhalaTyping(!enableSinhalaTyping)}
          className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors shadow-xs ${
            enableSinhalaTyping
              ? 'bg-[#0F2942] text-white'
              : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-100'
          }`}
        >
          {enableSinhalaTyping ? t.sinhalaTypingOn : t.sinhalaTypingOff}
        </button>
      </div>

      {submitAttempted && formValidationErrors.length > 0 && (
        <div
          role="alert"
          className="mb-6 bg-red-50 border border-red-200 rounded-xl p-4 text-red-900 space-y-2"
        >
          <div className="flex items-center gap-2 font-semibold text-sm">
            <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
            <span>{t.validationAlertTitle}</span>
          </div>
          <ul className="list-disc pl-5 text-xs space-y-1">
            {formValidationErrors.map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      {saveError && (
        <div
          role="alert"
          className="mb-6 bg-red-50 border border-red-200 rounded-xl p-4 text-red-900 flex items-start gap-2 text-xs font-medium"
        >
          <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
          <span>{saveError}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Form Column */}
        <div className="lg:col-span-8 space-y-6">
          {/* Section 1: Voucher & Project Details */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
            <h2 className="text-base font-bold text-[#0F2942] border-b border-slate-100 pb-3">
              {t.sectionVoucherDetails}
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="voucherNumber"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {t.voucherNumber}
                </label>
                <input
                  id="voucherNumber"
                  type="text"
                  value={voucher.voucherNumber}
                  onChange={(e) => updateField('voucherNumber', e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                />
              </div>

              <div>
                <label
                  htmlFor="voucherDate"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {t.voucherDate} *
                </label>
                <input
                  id="voucherDate"
                  type="date"
                  value={voucher.voucherDate}
                  onChange={(e) => updateField('voucherDate', e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                />
              </div>

              <div>
                <label
                  htmlFor="chequeNumber"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {t.chequeNumber}
                </label>
                <input
                  id="chequeNumber"
                  type="text"
                  value={voucher.chequeNumber}
                  onChange={(e) => updateField('chequeNumber', e.target.value)}
                  placeholder="482910"
                  className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                />
              </div>

              <div>
                <label
                  htmlFor="chequeDate"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {t.chequeDate}
                </label>
                <input
                  id="chequeDate"
                  type="date"
                  value={voucher.chequeDate}
                  onChange={(e) => updateField('chequeDate', e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                />
              </div>

              <div>
                <label
                  htmlFor="projectNumber"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {t.projectNumber}
                </label>
                <input
                  id="projectNumber"
                  type="text"
                  list="agreement-file-numbers"
                  value={voucher.projectNumber}
                  onChange={(e) => handleProjectNumberChange(e.target.value)}
                  placeholder="AMC/DD/2/1/6/1/001/2026"
                  className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                />
                {agreements.length > 0 && (
                  <datalist id="agreement-file-numbers">
                    {agreements.map((a) => (
                      <option
                        key={a.id}
                        value={a.fileNumber}
                        label={`${a.fileNumber} — ${a.projectName} (${a.contractorName})`}
                      />
                    ))}
                  </datalist>
                )}

                {linkedAgreement && (
                  <p
                    className={`mt-1 text-[11px] flex items-center gap-1 ${
                      linkedAgreementHasHead ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {linkedAgreementHasHead ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {lang === 'si'
                            ? `ගිවිසුම (${linkedAgreement.fileNumber}) සමඟ සම්බන්ධයි — ව්‍යාපෘතියේ නම "විස්තරය" තුළට එක් වේ; අවශ්‍ය අමතර විස්තර සහ මුදල් අගයන් ඇතුළත් කරන්න.`
                            : `Linked to agreement ${linkedAgreement.fileNumber} — project name is inserted in Particulars; edit or add details and enter amounts.`}
                        </span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {lang === 'si'
                            ? `ගිවිසුම (${linkedAgreement.fileNumber}) හමු විය, නමුත් වැය ශීර්ෂයක් සම්බන්ධ කර නොමැත.`
                            : `Agreement ${linkedAgreement.fileNumber} matched, but no expenditure head is linked.`}
                        </span>
                      </>
                    )}
                  </p>
                )}
              </div>

              <div className="sm:col-span-2 p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-6">
                    <label
                      htmlFor="expenditureHeadId"
                      className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      <span>{t.linkedExpHeadLabel}</span>
                      {linkedAgreementHasHead && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                          <Lock className="w-3 h-3" />
                          {lang === 'si' ? 'ගිවිසුමෙන් අගුළු දමා ඇත' : 'Locked to Agreement'}
                        </span>
                      )}
                    </label>
                    <select
                      id="expenditureHeadId"
                      value={voucher.expenditureHeadId ?? ''}
                      disabled={linkedAgreementHasHead}
                      onChange={(e) => handleExpenditureHeadSelect(e.target.value)}
                      className={`w-full px-3 py-2 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942] ${
                        linkedAgreementHasHead
                          ? 'bg-slate-100 border-slate-300 text-slate-700 cursor-not-allowed'
                          : 'bg-white border-slate-300'
                      }`}
                    >
                      <option value="">{t.noExpHeadSelected}</option>
                      {selectableHeads.map((h) => {
                        const s = computeHeadBudgetSummary(budgetSnapshot, effectiveYear, h.id);
                        return (
                          <option key={h.id} value={h.id}>
                            {h.parentHeadId ? `↳ ${h.code} — ${h.name}` : `${h.code} — ${h.name}`}
                            {!h.isActive ? ` (${t.inactiveStatusLabel})` : ''}
                            {s ? ` [Bal: LKR ${formatCents(s.remainingBalanceCents)}]` : ''}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="financialYear"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      {t.financialYearVoucherLabel}
                    </label>
                    <input
                      id="financialYear"
                      type="text"
                      inputMode="numeric"
                      maxLength={4}
                      value={voucher.financialYear ?? effectiveYear}
                      onChange={(e) => updateField('financialYear', e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                    />
                  </div>

                  <div className="sm:col-span-4">
                    <label
                      htmlFor="paymentStatus"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      {t.paymentStatusLabel}
                    </label>
                    <select
                      id="paymentStatus"
                      value={currentPaymentStatus}
                      onChange={(e) =>
                        updateField('paymentStatus', e.target.value as VoucherPaymentStatus)
                      }
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                    >
                      <option value="draft">{t.statusDraft}</option>
                      <option value="paid">{t.statusPaid}</option>
                      <option value="cancelled">{t.statusCancelled}</option>
                    </select>
                  </div>

                  <div className="sm:col-span-12">
                    <label
                      htmlFor="contractId"
                      className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      <span>{t.linkedContractLabel}</span>
                      {linkedAgreementHasContract && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                          <Lock className="w-3 h-3" />
                          {lang === 'si' ? 'ගිවිසුමෙන් අගුළු දමා ඇත' : 'Locked to Agreement'}
                        </span>
                      )}
                    </label>
                    <select
                      id="contractId"
                      value={voucher.contractId ?? ''}
                      disabled={linkedAgreementHasContract}
                      onChange={(e) => handleContractSelect(e.target.value)}
                      className={`w-full px-3 py-2 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942] ${
                        linkedAgreementHasContract
                          ? 'bg-slate-100 border-slate-300 text-slate-700 cursor-not-allowed'
                          : 'bg-white border-slate-300'
                      }`}
                    >
                      <option value="">{t.noContractLinked}</option>
                      {selectableContracts.map((c) => {
                        const cs = computeContractSummary(c, budgetSnapshot);
                        return (
                          <option key={c.id} value={c.id}>
                            {c.projectNumber ? `${c.projectNumber} · ` : ''}
                            {c.projectName}
                            {c.contractorName ? ` (${c.contractorName})` : ''} [
                            {t.contractUnpaidCol}: LKR {formatCents(cs.remainingUnpaidCents)}]
                          </option>
                        );
                      })}
                    </select>
                  </div>
                </div>

                <p className="text-xs text-slate-600">
                  {currentPaymentStatus === 'draft' && t.draftNoDeductionHint}
                  {currentPaymentStatus === 'paid' && t.paidDeductionHint}
                  {currentPaymentStatus === 'cancelled' && t.cancelledRestoredHint}
                </p>

                {selectedHeadSummary && (
                  <div className="pt-2.5 border-t border-slate-200 space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
                      <div>
                        <span className="text-slate-500">{t.currentBalanceLabel}: </span>
                        <span
                          className={`font-mono-tabular font-bold ${
                            selectedHeadSummary.remainingBalanceCents < 0
                              ? 'text-red-700'
                              : 'text-[#0F2942]'
                          }`}
                        >
                          LKR {formatCents(selectedHeadSummary.remainingBalanceCents)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500">{t.freeAvailableLabel}: </span>
                        <span
                          className={`font-mono-tabular font-bold ${
                            selectedHeadSummary.freeAvailableBalanceCents < 0
                              ? 'text-red-700'
                              : 'text-emerald-700'
                          }`}
                        >
                          LKR {formatCents(selectedHeadSummary.freeAvailableBalanceCents)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500">{t.voucherAmountToDeductLabel}: </span>
                        <span className="font-mono-tabular font-semibold text-slate-900">
                          LKR {formatCents(calculations.grossWithTaxesCents)}
                        </span>
                      </div>
                      {projectedBalanceAfterPaid !== null && (
                        <div>
                          <span className="text-slate-500">{t.projectedBalanceLabel}: </span>
                          <span
                            className={`font-mono-tabular font-bold ${
                              projectedBalanceAfterPaid < 0 ? 'text-red-700' : 'text-emerald-700'
                            }`}
                          >
                            LKR {formatCents(projectedBalanceAfterPaid)}
                          </span>
                        </div>
                      )}
                    </div>

                    {selectedContractSummary && (
                      <div className="p-2.5 bg-white border border-slate-200 rounded-lg grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                        <div>
                          <span className="text-slate-500">{t.contractAmountLabel}: </span>
                          <span className="font-mono-tabular font-semibold text-slate-900">
                            LKR {formatCents(selectedContractSummary.contract.contractAmountCents)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500">{t.contractPaidCol}: </span>
                          <span className="font-mono-tabular font-semibold text-emerald-700">
                            LKR {formatCents(selectedContractSummary.paidCents)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500">{t.contractRemainingAfterPayLabel}: </span>
                          <span className="font-mono-tabular font-bold text-[#0F2942]">
                            LKR{' '}
                            {formatCents(
                              projectedContractUnpaidAfterPaid ??
                                selectedContractSummary.remainingUnpaidCents
                            )}
                          </span>
                        </div>
                      </div>
                    )}

                    {(selectedHeadSummary.remainingBalanceCents <= 0 ||
                      selectedHeadSummary.freeAvailableBalanceCents < 0 ||
                      (projectedBalanceAfterPaid !== null && projectedBalanceAfterPaid < 0)) && (
                      <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg flex items-start gap-2 text-xs text-amber-950">
                        <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                        <span>{t.insufficientVoucherProceedNote}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label
                  htmlFor="voteHead"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {t.voteHead}
                </label>
                <input
                  id="voteHead"
                  type="text"
                  readOnly={linkedAgreementHasHead}
                  value={voucher.voteHead}
                  onChange={(e) => updateField('voteHead', e.target.value)}
                  placeholder="20-02-01-1405"
                  className={`w-full px-3 py-2 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942] ${
                    linkedAgreementHasHead
                      ? 'bg-slate-100 border-slate-300 text-slate-700 cursor-not-allowed'
                      : 'bg-white border-slate-300'
                  }`}
                />
              </div>

              <div>
                <label
                  htmlFor="objectCode"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {t.objectCode}
                </label>
                <input
                  id="objectCode"
                  type="text"
                  readOnly={linkedAgreementHasHead}
                  value={voucher.objectCode ?? ''}
                  onChange={(e) => updateField('objectCode', e.target.value)}
                  placeholder="1405"
                  className={`w-full px-3 py-2 text-sm font-mono-tabular border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942] ${
                    linkedAgreementHasHead
                      ? 'bg-slate-100 border-slate-300 text-slate-700 cursor-not-allowed'
                      : 'bg-white border-slate-300'
                  }`}
                />
              </div>

              <div>
                <label
                  htmlFor="station"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {t.station}
                </label>
                <input
                  id="station"
                  type="text"
                  value={voucher.station ?? ''}
                  onChange={(e) => updateField('station', e.target.value)}
                  placeholder="අනුරාධපුර මහා නගර සභාව"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="projectName"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {t.projectName}
                </label>
                <input
                  id="projectName"
                  type="text"
                  value={voucher.projectName}
                  onChange={(e) => handleTextChange('projectName', e.target.value)}
                  onKeyDown={(e) => handleKeyDown(e, 'projectName', voucher.projectName)}
                  onBlur={(e) => handleBlur('projectName', voucher.projectName)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="department"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {t.department}
                </label>
                <input
                  id="department"
                  type="text"
                  value={voucher.department}
                  onChange={(e) => updateField('department', e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                />
              </div>
            </div>
          </section>

          {/* Section 2: Contractor Details */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
            <h2 className="text-base font-bold text-[#0F2942] border-b border-slate-100 pb-3">
              {t.sectionContractorDetails}
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label
                  htmlFor="contractorCategory"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {t.contractorCategory}
                </label>
                <select
                  id="contractorCategory"
                  value={voucher.contractorCategory}
                  onChange={(e) =>
                    updateField('contractorCategory', e.target.value as ContractorCategory)
                  }
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                >
                  {categoryOptions.map((cat) => (
                    <option key={cat} value={cat}>
                      {t.categories[cat]}
                    </option>
                  ))}
                </select>
              </div>

               <div className="sm:col-span-2">
                <label
                  htmlFor="contractorName"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {t.contractorName} *
                </label>
                <input
                  id="contractorName"
                  type="text"
                  value={voucher.contractorName}
                  onChange={(e) => handleTextChange('contractorName', e.target.value)}
                  onKeyDown={(e) => handleKeyDown(e, 'contractorName', voucher.contractorName)}
                  onBlur={(e) => handleBlur('contractorName', voucher.contractorName)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="contractorAddress"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {t.contractorAddress}
                </label>
                <input
                  id="contractorAddress"
                  type="text"
                  value={voucher.contractorAddress}
                  onChange={(e) => handleTextChange('contractorAddress', e.target.value)}
                  onKeyDown={(e) => handleKeyDown(e, 'contractorAddress', voucher.contractorAddress)}
                  onBlur={(e) => handleBlur('contractorAddress', voucher.contractorAddress)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                />
              </div>

              <div>
                <label
                  htmlFor="contractorRegOrNic"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {t.contractorRegOrNic}
                </label>
                <input
                  id="contractorRegOrNic"
                  type="text"
                  value={voucher.contractorRegOrNic}
                  onChange={(e) => handleTextChange('contractorRegOrNic', e.target.value)}
                  onKeyDown={(e) => handleKeyDown(e, 'contractorRegOrNic', voucher.contractorRegOrNic)}
                  onBlur={(e) => handleBlur('contractorRegOrNic', voucher.contractorRegOrNic)}
                  className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                />
              </div>

              <div>
                <label
                  htmlFor="contractorVatReg"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {t.contractorVatReg}
                </label>
                <input
                  id="contractorVatReg"
                  type="text"
                  value={voucher.contractorVatReg}
                  onChange={(e) => handleTextChange('contractorVatReg', e.target.value)}
                  onKeyDown={(e) => handleKeyDown(e, 'contractorVatReg', voucher.contractorVatReg)}
                  onBlur={(e) => handleBlur('contractorVatReg', voucher.contractorVatReg)}
                  className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                />
              </div>
            </div>
          </section>

          {/* Section 3: Payment Particulars (Large Editable Sinhala/English Textarea) */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
            <h2 className="text-base font-bold text-[#0F2942] border-b border-slate-100 pb-3">
              {t.sectionParticulars}
            </h2>

            <div>
              <label
                htmlFor="paymentParticulars"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                {t.paymentParticulars} *
              </label>
              <textarea
                id="paymentParticulars"
                rows={6}
                value={voucher.paymentParticulars}
                onChange={(e) => handleTextChange('paymentParticulars', e.target.value)}
                onKeyDown={(e) => handleKeyDown(e, 'paymentParticulars', voucher.paymentParticulars)}
                onBlur={(e) => handleBlur('paymentParticulars', voucher.paymentParticulars)}
                className="w-full px-3.5 py-2.5 text-sm leading-relaxed bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
              />
              <p className="mt-1.5 text-xs text-slate-500">{t.paymentParticularsHint}</p>

              {/* Main Particulars Amount & Retention/Tax Applicability */}
              {(() => {
                const mainAmountVal = mainParticularsLineItem?.amountInput ?? '';
                const mainNonRetainable = Boolean(mainParticularsLineItem?.isNonRetainable);
                const mainTaxExempt = Boolean(mainParticularsLineItem?.isTaxExempt);
                const mainParsed = parseLkrInputToCents(mainAmountVal, true);
                const mainSsclCents =
                  !mainTaxExempt &&
                  voucher.enableSscl &&
                  mainParsed.valid &&
                  !mainParsed.isEmpty &&
                  mainParsed.cents > 0
                    ? calculateBasisPoints(mainParsed.cents, SSCL_BASIS_POINTS)
                    : 0;
                const mainVatCents =
                  !mainTaxExempt &&
                  voucher.enableVat &&
                  mainParsed.valid &&
                  !mainParsed.isEmpty &&
                  mainParsed.cents > 0
                    ? calculateBasisPoints(
                        voucher.taxBasis === 'vat_on_gross_plus_sscl'
                          ? mainParsed.cents + mainSsclCents
                          : mainParsed.cents,
                        VAT_BASIS_POINTS
                      )
                    : 0;

                return (
                  <div className="mt-3 p-3 rounded-lg border border-slate-200 bg-slate-50 grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
                    <div className="sm:col-span-5">
                      <label
                        htmlFor="mainParticularsAmountInput"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        {t.mainParticularsAmountLabel}
                      </label>
                      <p className="text-[11px] text-slate-500 mt-0.5">{t.lineItemsHelperNote}</p>
                    </div>

                    <div className="sm:col-span-3 flex flex-wrap sm:flex-col gap-x-4 gap-y-1.5 pt-0.5">
                      <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer select-none whitespace-nowrap">
                        <input
                          type="checkbox"
                          checked={!mainNonRetainable}
                          onChange={(e) =>
                            handleMainParticularsUpdate({ isNonRetainable: !e.target.checked })
                          }
                          className="w-3.5 h-3.5 accent-[#0F2942]"
                        />
                        <span>{t.itemRetentionApplyLabel}</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer select-none whitespace-nowrap">
                        <input
                          type="checkbox"
                          checked={!mainTaxExempt}
                          onChange={(e) =>
                            handleMainParticularsUpdate({ isTaxExempt: !e.target.checked })
                          }
                          className="w-3.5 h-3.5 accent-[#0F2942]"
                        />
                        <span>{t.itemTaxApplyLabel}</span>
                      </label>
                    </div>

                    <div className="sm:col-span-4 space-y-1">
                      <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono-tabular font-semibold text-slate-500 pointer-events-none">
                          LKR
                        </span>
                        <input
                          id="mainParticularsAmountInput"
                          type="text"
                          inputMode="decimal"
                          value={mainAmountVal}
                          onChange={(e) =>
                            handleMainParticularsUpdate({ amountInput: e.target.value })
                          }
                          placeholder="0.00"
                          className={`w-full pl-11 pr-3 py-1.5 text-sm text-right font-mono-tabular font-semibold bg-white border rounded-md ${
                            mainParsed.valid ? 'border-slate-300' : 'border-red-400'
                          }`}
                        />
                      </div>
                      {mainTaxExempt && (voucher.enableSscl || voucher.enableVat) ? (
                        <div className="text-[11px] text-right text-slate-500 pr-1">
                          {t.itemTaxExemptTag}
                        </div>
                      ) : (
                        mainParsed.valid &&
                        !mainParsed.isEmpty &&
                        mainParsed.cents > 0 &&
                        (voucher.enableSscl || voucher.enableVat) && (
                          <div className="text-[11px] font-mono-tabular text-right text-slate-600 leading-tight space-y-0.5 pr-1">
                            {voucher.enableSscl && <div>SSCL {formatCents(mainSsclCents)}</div>}
                            {voucher.enableVat && <div>VAT {formatCents(mainVatCents)}</div>}
                          </div>
                        )
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Detailed Itemized Breakdown Schedule */}
            <div className="pt-3 border-t border-slate-100 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-semibold text-slate-700">
                    {t.lineItemsOptional}
                  </span>
                  <p className="text-[11px] text-slate-500 mt-0.5">{t.lineItemsHelperNote}</p>
                </div>
                <button
                  type="button"
                  onClick={handleAddLineItem}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#0F2942] bg-slate-100 border border-slate-300 rounded-md hover:bg-slate-200 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t.addLineItem}</span>
                </button>
              </div>

              {subLineItems.length > 0 && (
                <div className="space-y-2.5">
                  <div className="hidden sm:grid sm:grid-cols-12 gap-2 px-3 text-[11px] font-semibold text-slate-600">
                    <div className="sm:col-span-2">{t.lineItemDateRef}</div>
                    <div className="sm:col-span-4">{t.lineItemDesc}</div>
                    <div className="sm:col-span-2">
                      {lang === 'si' ? 'රඳවා ගැනීම් / බදු' : 'Retention / Tax'}
                    </div>
                    <div className="sm:col-span-3 text-right">{t.lineItemAmount}</div>
                    <div className="sm:col-span-1" />
                  </div>

                  {subLineItems.map((item) => {
                    const itemParsed = parseLkrInputToCents(item.amountInput, true);
                    const itemTaxApplies = !item.isTaxExempt;
                    const itemSsclCents =
                      itemTaxApplies &&
                      voucher.enableSscl &&
                      itemParsed.valid &&
                      !itemParsed.isEmpty &&
                      itemParsed.cents > 0
                        ? calculateBasisPoints(itemParsed.cents, SSCL_BASIS_POINTS)
                        : 0;
                    const itemVatCents =
                      itemTaxApplies &&
                      voucher.enableVat &&
                      itemParsed.valid &&
                      !itemParsed.isEmpty &&
                      itemParsed.cents > 0
                        ? calculateBasisPoints(
                            voucher.taxBasis === 'vat_on_gross_plus_sscl'
                              ? itemParsed.cents + itemSsclCents
                              : itemParsed.cents,
                            VAT_BASIS_POINTS
                          )
                        : 0;

                    return (
                      <div
                        key={item.id}
                        className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-start p-3 rounded-lg border bg-slate-50 border-slate-200"
                      >
                        <div className="sm:col-span-2">
                          <label className="block text-[10px] font-medium text-slate-500 mb-0.5 sm:hidden">
                            {t.lineItemDateRef}
                          </label>
                          <input
                            type="text"
                            value={item.dateOrRef}
                            onChange={(e) =>
                              handleLineItemTextChange(item.id, 'dateOrRef', e.target.value)
                            }
                            onKeyDown={(e) =>
                              handleLineItemKeyDown(e, item.id, 'dateOrRef', item.dateOrRef)
                            }
                            onBlur={(e) =>
                              handleLineItemBlur(item.id, 'dateOrRef', item.dateOrRef)
                            }
                            placeholder={t.lineItemDateRef}
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                          />
                        </div>
                        <div className="sm:col-span-4">
                          <label className="block text-[10px] font-medium text-slate-500 mb-0.5 sm:hidden">
                            {t.lineItemDesc}
                          </label>
                          <input
                            type="text"
                            value={item.description}
                            onChange={(e) =>
                              handleLineItemTextChange(item.id, 'description', e.target.value)
                            }
                            onKeyDown={(e) =>
                              handleLineItemKeyDown(e, item.id, 'description', item.description)
                            }
                            onBlur={(e) =>
                              handleLineItemBlur(item.id, 'description', item.description)
                            }
                            placeholder={t.lineItemDesc}
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                          />
                        </div>
                        <div className="sm:col-span-2 flex flex-wrap sm:flex-col gap-x-4 gap-y-1.5 pt-0.5">
                          <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer select-none whitespace-nowrap">
                            <input
                              type="checkbox"
                              checked={!item.isNonRetainable}
                              onChange={(e) =>
                                handleUpdateLineItem(item.id, {
                                  isNonRetainable: !e.target.checked,
                                })
                              }
                              className="w-3.5 h-3.5 accent-[#0F2942]"
                            />
                            <span>{t.itemRetentionApplyLabel}</span>
                          </label>
                          <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer select-none whitespace-nowrap">
                            <input
                              type="checkbox"
                              checked={!item.isTaxExempt}
                              onChange={(e) =>
                                handleUpdateLineItem(item.id, {
                                  isTaxExempt: !e.target.checked,
                                })
                              }
                              className="w-3.5 h-3.5 accent-[#0F2942]"
                            />
                            <span>{t.itemTaxApplyLabel}</span>
                          </label>
                        </div>
                        <div className="sm:col-span-3 space-y-1">
                          <label
                            htmlFor={`line-item-amount-${item.id}`}
                            className="block text-[10px] font-medium text-slate-500 mb-0.5 sm:hidden"
                          >
                            {t.lineItemAmount}
                          </label>
                          <div className="relative">
                            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] font-mono-tabular font-semibold text-slate-500 pointer-events-none">
                              LKR
                            </span>
                            <input
                              id={`line-item-amount-${item.id}`}
                              type="text"
                              inputMode="decimal"
                              aria-label={t.lineItemAmount}
                              value={item.amountInput}
                              onChange={(e) =>
                                handleUpdateLineItem(item.id, { amountInput: e.target.value })
                              }
                              placeholder="0.00"
                              className={`w-full pl-10 pr-2.5 py-1.5 text-xs text-right font-mono-tabular bg-white border rounded-md ${
                                itemParsed.valid ? 'border-slate-300' : 'border-red-400'
                              }`}
                            />
                          </div>
                          {item.isTaxExempt && (voucher.enableSscl || voucher.enableVat) ? (
                            <div className="text-[11px] text-right text-slate-500 pr-1">
                              {t.itemTaxExemptTag}
                            </div>
                          ) : (
                            itemParsed.valid &&
                            !itemParsed.isEmpty &&
                            itemParsed.cents > 0 &&
                            (voucher.enableSscl || voucher.enableVat) && (
                              <div className="text-[11px] font-mono-tabular text-right text-slate-600 leading-tight space-y-0.5 pr-1">
                                {voucher.enableSscl && <div>SSCL {formatCents(itemSsclCents)}</div>}
                                {voucher.enableVat && <div>VAT {formatCents(itemVatCents)}</div>}
                              </div>
                            )
                          )}
                        </div>
                        <div className="sm:col-span-1 flex justify-end pt-1">
                          <button
                            type="button"
                            onClick={() => handleRemoveLineItem(item.id)}
                            aria-label={t.actionDelete}
                            className="p-1.5 text-slate-400 hover:text-red-600 rounded-md"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200">
                    <span className="text-xs font-semibold text-slate-700">
                      {t.lineItemsTotalLabel}
                    </span>
                    <span className="text-sm font-mono-tabular font-bold text-[#0F2942]">
                      LKR {formatCents(calculations.grossCents)}
                    </span>
                  </div>
                </div>
              )}

              {subLineItems.length === 0 && hasPricedLineItems && (
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200">
                  <span className="text-xs font-semibold text-slate-700">
                    {t.lineItemsTotalLabel}
                  </span>
                  <span className="text-sm font-mono-tabular font-bold text-[#0F2942]">
                    LKR {formatCents(calculations.grossCents)}
                  </span>
                </div>
              )}
            </div>
          </section>

          {/* Section 4: Financial Calculations, Taxes & Manual Retention */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
            <h2 className="text-base font-bold text-[#0F2942] border-b border-slate-100 pb-3">
              {t.sectionFinancials}
            </h2>

            {/* Gross Amount (Auto-calculated from line items when present or on new vouchers; editable for legacy vouchers without line-item amounts) */}
            <div>
              <label
                htmlFor="grossAmountInput"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                {t.grossAmountLkr} *
              </label>
              <div className="relative max-w-sm">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono-tabular font-semibold text-slate-500">
                  LKR
                </span>
                <input
                  id="grossAmountInput"
                  type="text"
                  inputMode="decimal"
                  readOnly={hasPricedLineItems || isNew}
                  value={
                    hasPricedLineItems || isNew
                      ? formatCents(calculations.grossCents)
                      : voucher.grossAmountInput
                  }
                  onChange={(e) => {
                    if (!hasPricedLineItems && !isNew) {
                      updateField('grossAmountInput', e.target.value);
                    }
                  }}
                  placeholder="0.00"
                  className={`w-full pl-12 pr-3 py-2.5 text-base font-mono-tabular font-semibold text-right border rounded-lg focus:outline-none focus:ring-2 ${
                    hasPricedLineItems || isNew
                      ? 'bg-slate-50 text-slate-800 border-slate-200 cursor-default'
                      : grossParsed.valid
                        ? 'bg-white border-slate-300 focus:ring-[#0F2942]/20 focus:border-[#0F2942]'
                        : 'bg-white border-red-400 focus:ring-red-200 focus:border-red-500'
                  }`}
                />
              </div>
              {hasPricedLineItems || isNew ? (
                <p className="mt-1 text-xs text-slate-500">{t.grossAutoCalculatedHint}</p>
              ) : (
                !grossParsed.valid && (
                  <p className="mt-1 text-xs text-red-700">
                    {lang === 'si' ? grossParsed.errorSi : grossParsed.errorEn}
                  </p>
                )
              )}
            </div>

            {/* Tax Calculation Basis */}
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
              <div className="text-xs font-semibold text-slate-800">{t.taxBasisLabel}</div>
              <div className="space-y-2">
                <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="radio"
                    name="taxBasis"
                    checked={voucher.taxBasis === 'direct_on_gross'}
                    onChange={() =>
                      updateField('taxBasis', 'direct_on_gross' as TaxCalculationBasis)
                    }
                    className="mt-0.5 accent-[#0F2942]"
                  />
                  <span>{t.taxBasisDirect}</span>
                </label>
                <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="radio"
                    name="taxBasis"
                    checked={voucher.taxBasis === 'vat_on_gross_plus_sscl'}
                    onChange={() =>
                      updateField('taxBasis', 'vat_on_gross_plus_sscl' as TaxCalculationBasis)
                    }
                    className="mt-0.5 accent-[#0F2942]"
                  />
                  <span>{t.taxBasisCascading}</span>
                </label>
              </div>

              {/* Independent SSCL & VAT toggles */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <label
                  className={`flex flex-col justify-between p-3.5 rounded-lg border cursor-pointer transition-colors ${
                    voucher.enableSscl
                      ? 'bg-white border-[#0F2942]'
                      : 'bg-white/60 border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900">{t.enableSscl}</span>
                    <input
                      type="checkbox"
                      checked={voucher.enableSscl}
                      onChange={(e) => updateField('enableSscl', e.target.checked)}
                      className="w-4 h-4 accent-[#0F2942]"
                    />
                  </div>
                  <div className="mt-2 text-xs text-slate-600">{t.ssclBasisNote}</div>
                  <div className="mt-1 font-mono-tabular text-xs font-semibold text-[#0F2942]">
                    {voucher.enableSscl
                      ? `LKR ${formatCents(calculations.ssclBasisCents)} × 2.5% = LKR ${formatCents(calculations.ssclCents)}`
                      : t.disabledLabel}
                  </div>
                </label>

                <label
                  className={`flex flex-col justify-between p-3.5 rounded-lg border cursor-pointer transition-colors ${
                    voucher.enableVat
                      ? 'bg-white border-[#0F2942]'
                      : 'bg-white/60 border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900">{t.enableVat}</span>
                    <input
                      type="checkbox"
                      checked={voucher.enableVat}
                      onChange={(e) => updateField('enableVat', e.target.checked)}
                      className="w-4 h-4 accent-[#0F2942]"
                    />
                  </div>
                  <div className="mt-2 text-xs text-slate-600">
                    {voucher.taxBasis === 'vat_on_gross_plus_sscl'
                      ? t.vatBasisNoteCascading
                      : t.vatBasisNoteDirect}
                  </div>
                  <div className="mt-1 font-mono-tabular text-xs font-semibold text-[#0F2942]">
                    {voucher.enableVat
                      ? `LKR ${formatCents(calculations.vatBasisCents)} × 18% = LKR ${formatCents(calculations.vatCents)}`
                      : t.disabledLabel}
                  </div>
                </label>
              </div>

              {calculations.taxExemptGrossCents > 0 && (voucher.enableSscl || voucher.enableVat) && (
                <div className="pt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs font-mono-tabular text-slate-700">
                  <span>
                    {t.taxableAmountLabel}:{' '}
                    <strong>LKR {formatCents(calculations.taxableGrossCents)}</strong>
                  </span>
                  <span>
                    {t.taxExemptAmountLabel}:{' '}
                    <strong>LKR {formatCents(calculations.taxExemptGrossCents)}</strong>
                  </span>
                </div>
              )}
            </div>

            {/* Retention Percentage & Retention Money + Other Deductions */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="retentionPercentInput"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    {t.retentionPercentLabel}
                  </label>
                  <div className="relative">
                    <input
                      id="retentionPercentInput"
                      type="text"
                      inputMode="decimal"
                      value={voucher.retentionPercentInput ?? ''}
                      onChange={(e) => handleRetentionPercentChange(e.target.value)}
                      placeholder="0"
                      className={`w-full pl-3 pr-9 py-2 text-sm font-mono-tabular text-right bg-white border rounded-lg focus:outline-none focus:ring-2 ${
                        retentionPercentParsed.valid
                          ? 'border-slate-300 focus:ring-[#0F2942]/20 focus:border-[#0F2942]'
                          : 'border-red-400 focus:ring-red-200 focus:border-red-500'
                      }`}
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-mono-tabular font-semibold text-slate-500">
                      %
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">{t.retentionPercentHint}</p>
                  {!retentionPercentParsed.valid && (
                    <p className="mt-1 text-xs text-red-700">
                      {lang === 'si' ? retentionPercentParsed.errorSi : retentionPercentParsed.errorEn}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="retentionAmountInput"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    {t.retentionManualLabel}
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono-tabular font-semibold text-slate-500">
                      LKR
                    </span>
                    <input
                      id="retentionAmountInput"
                      type="text"
                      inputMode="decimal"
                      readOnly={!retentionPercentParsed.isEmpty}
                      value={
                        !retentionPercentParsed.isEmpty
                          ? retentionPercentParsed.valid
                            ? formatCents(calculations.retentionCents)
                            : ''
                          : voucher.retentionAmountInput
                      }
                      onChange={(e) => {
                        if (retentionPercentParsed.isEmpty) {
                          updateField('retentionAmountInput', e.target.value);
                        }
                      }}
                      placeholder="0.00"
                      className={`w-full pl-12 pr-3 py-2 text-sm font-mono-tabular text-right border rounded-lg focus:outline-none focus:ring-2 ${
                        !retentionPercentParsed.isEmpty
                          ? 'bg-slate-50 text-slate-800 border-slate-200 cursor-default'
                          : retentionParsed.valid
                            ? 'bg-white border-slate-300 focus:ring-[#0F2942]/20 focus:border-[#0F2942]'
                            : 'bg-white border-red-400 focus:ring-red-200 focus:border-red-500'
                      }`}
                    />
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {!retentionPercentParsed.isEmpty ? (
                      <>
                        {t.retentionAutoHint}
                        {retentionPercentParsed.valid && calculations.grossWithTaxesCents > 0 && (
                          <span className="block mt-0.5 font-mono-tabular font-semibold text-[#0F2942]">
                            {calculations.nonRetainableCents > 0
                              ? `LKR ${formatCents(calculations.retentionEligibleCents)} (${t.summaryRetentionEligible}) × ${calculations.retentionPercentDisplay}% = LKR ${formatCents(calculations.retentionCents)}`
                              : `LKR ${formatCents(calculations.grossWithTaxesCents)} × ${calculations.retentionPercentDisplay}% = LKR ${formatCents(calculations.retentionCents)}`}
                          </span>
                        )}
                        {calculations.nonRetainableCents > 0 && (
                          <span className="block mt-1 text-[11px] text-amber-800 bg-amber-50 p-2 rounded border border-amber-200">
                            {t.retentionCalculationBasisNotice}
                          </span>
                        )}
                      </>
                    ) : (
                      t.retentionManualHint
                    )}
                  </p>
                  {retentionPercentParsed.isEmpty && !retentionParsed.valid && (
                    <p className="mt-1 text-xs text-red-700">
                      {lang === 'si' ? retentionParsed.errorSi : retentionParsed.errorEn}
                    </p>
                  )}
                </div>
              </div>

              {/* Additional Withholdings Editor (Any Number of Entries) */}
              <div className="pt-4 border-t border-slate-100 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-[#0F2942]">
                      {t.additionalWithholdingsTitle}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">{t.additionalWithholdingsHint}</p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddWithholding}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F2942] bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t.addWithholdingBtn}</span>
                  </button>
                </div>

                {(voucher.additionalWithholdings ?? []).length > 0 && (
                  <div className="space-y-2.5">
                    {(voucher.additionalWithholdings ?? []).map((item, idx) => {
                      const computed = calculations.additionalWithholdings[idx];
                      return (
                        <div
                          key={item.id}
                          className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2"
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                            <div className="sm:col-span-5">
                              <label
                                htmlFor={`wh-reason-${item.id}`}
                                className="block text-[11px] font-semibold text-slate-700 mb-1"
                              >
                                {t.withholdingReasonLabel}
                              </label>
                              <input
                                id={`wh-reason-${item.id}`}
                                type="text"
                                value={item.reason}
                                onChange={(e) =>
                                  handleUpdateWithholding(item.id, { reason: e.target.value })
                                }
                                placeholder={t.withholdingReasonPlaceholder}
                                className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                              />
                            </div>

                            <div className="sm:col-span-3">
                              <label
                                htmlFor={`wh-method-${item.id}`}
                                className="block text-[11px] font-semibold text-slate-700 mb-1"
                              >
                                {t.withholdingMethodLabel}
                              </label>
                              <select
                                id={`wh-method-${item.id}`}
                                value={item.method}
                                onChange={(e) =>
                                  handleUpdateWithholding(item.id, {
                                    method: e.target.value as WithholdingMethod,
                                  })
                                }
                                className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                              >
                                <option value="percentage">{t.methodPercentage}</option>
                                <option value="fixed">{t.methodFixed}</option>
                              </select>
                            </div>

                            <div className="sm:col-span-2">
                              <label
                                htmlFor={`wh-value-${item.id}`}
                                className="block text-[11px] font-semibold text-slate-700 mb-1"
                              >
                                {t.withholdingValueLabel} ({item.method === 'percentage' ? '%' : 'LKR'})
                              </label>
                              <input
                                id={`wh-value-${item.id}`}
                                type="text"
                                inputMode="decimal"
                                value={item.valueInput}
                                onChange={(e) =>
                                  handleUpdateWithholding(item.id, { valueInput: e.target.value })
                                }
                                placeholder={item.method === 'percentage' ? '0' : '0.00'}
                                className={`w-full px-2.5 py-2 text-xs font-mono-tabular text-right bg-white border rounded-lg focus:outline-none focus:ring-2 ${
                                  computed && !computed.valid
                                    ? 'border-red-400 focus:ring-red-200 focus:border-red-500'
                                    : 'border-slate-300 focus:ring-[#0F2942]/20 focus:border-[#0F2942]'
                                }`}
                              />
                            </div>

                            <div className="sm:col-span-2 flex items-end gap-1.5">
                              <div className="flex-1 min-w-0">
                                <div className="text-[11px] font-semibold text-slate-500 mb-1 truncate">
                                  {t.withholdingCalculatedLabel}
                                </div>
                                <div className="px-2 py-2 text-xs font-mono-tabular font-semibold text-right text-[#0F2942] bg-white border border-slate-200 rounded-lg">
                                  {formatCents(computed?.amountCents ?? 0)}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleRemoveWithholding(item.id)}
                                aria-label="Remove withholding entry"
                                className="p-2 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>

                          {computed && computed.method === 'percentage' && computed.valid && computed.amountCents > 0 && (
                            <div className="text-[11px] font-mono-tabular text-slate-600">
                              LKR {formatCents(calculations.grossWithTaxesCents)} ×{' '}
                              {computed.percentDisplay}% = LKR {formatCents(computed.amountCents)}
                            </div>
                          )}

                          {computed && !computed.valid && computed.error && (
                            <div className="text-xs text-red-700 font-medium">{computed.error}</div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {!calculations.paymentDistributionBalanced && (
                  <div
                    role="alert"
                    className="p-3 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2 text-xs font-medium text-red-800"
                  >
                    <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                    <span>{t.paymentDistributionBalanceWarning}</span>
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Section 5: Reverse Side & Receipt Details */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
            <h2 className="text-base font-bold text-[#0F2942] border-b border-slate-100 pb-3">
              {t.sectionReverseDetails}
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="payeeReceiptName"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {t.payeeReceiptNameLabel}
                </label>
                <input
                  id="payeeReceiptName"
                  type="text"
                  value={voucher.payeeReceiptName}
                  onChange={(e) => updateField('payeeReceiptName', e.target.value)}
                  placeholder={voucher.contractorName}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                />
              </div>

              <div>
                <label
                  htmlFor="stampDutyNote"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {t.stampDutyNoteLabel}
                </label>
                <input
                  id="stampDutyNote"
                  type="text"
                  value={voucher.stampDutyNote}
                  onChange={(e) => updateField('stampDutyNote', e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="warrantRef"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {t.warrantRefLabel}
                </label>
                <input
                  id="warrantRef"
                  type="text"
                  value={voucher.warrantRef ?? ''}
                  onChange={(e) => updateField('warrantRef', e.target.value)}
                  placeholder="GW/2026/04"
                  className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="reverseNotes"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {t.reverseNotesLabel}
                </label>
                <textarea
                  id="reverseNotes"
                  rows={3}
                  value={voucher.reverseNotes}
                  onChange={(e) => updateField('reverseNotes', e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                />
              </div>
            </div>
          </section>
        </div>

        {/* Right Sticky Summary Column */}
        <aside className="lg:col-span-4 lg:sticky lg:top-28 space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="text-base font-bold text-[#0F2942] border-b border-slate-100 pb-3">
              {t.summaryTitle}
            </h2>

            <dl className="space-y-2.5 text-sm">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-600">{t.summaryGross}</dt>
                <dd className="font-mono-tabular font-medium text-slate-900">
                  LKR {formatCents(calculations.grossCents)}
                </dd>
              </div>

              {calculations.nonRetainableCents > 0 && (
                <div className="pl-3 py-1.5 bg-amber-50/70 rounded-md border-l-2 border-amber-400 space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2 text-slate-600">
                    <dt>{t.summaryRetentionEligible}</dt>
                    <dd className="font-mono-tabular font-medium text-slate-800">
                      LKR {formatCents(calculations.retentionEligibleCents)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-amber-900 font-medium">
                    <dt>{t.summaryNonRetainable}</dt>
                    <dd className="font-mono-tabular">
                      LKR {formatCents(calculations.nonRetainableCents)}
                    </dd>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-600">{t.summarySscl}</dt>
                <dd className="font-mono-tabular text-slate-800">
                  {voucher.enableSscl
                    ? `+ LKR ${formatCents(calculations.ssclCents)}`
                    : t.disabledLabel}
                </dd>
              </div>

              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-600">{t.summaryVat}</dt>
                <dd className="font-mono-tabular text-slate-800">
                  {voucher.enableVat
                    ? `+ LKR ${formatCents(calculations.vatCents)}`
                    : t.disabledLabel}
                </dd>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <dt className="text-slate-600 font-medium">{t.summaryTotalAmount}</dt>
                <dd className="font-mono-tabular font-bold text-[#0F2942]">
                  LKR {formatCents(calculations.grossWithTaxesCents)}
                </dd>
              </div>

              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-600">
                  {t.summaryRetention}
                  {calculations.retentionPercent > 0
                    ? ` (${calculations.retentionPercentDisplay}%)`
                    : ''}
                </dt>
                <dd className="font-mono-tabular text-red-700">
                  - LKR {formatCents(calculations.retentionCents)}
                </dd>
              </div>

              {calculations.additionalWithholdings.length === 0 ? (
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-slate-600">{t.summaryOtherDeductions}</dt>
                  <dd className="font-mono-tabular text-red-700">
                    - LKR {formatCents(calculations.otherDeductionsCents)}
                  </dd>
                </div>
              ) : (
                calculations.additionalWithholdings.map((wh) => (
                  <div key={wh.id} className="flex items-center justify-between gap-2">
                    <dt className="text-slate-600 truncate">
                      {wh.reason || t.summaryOtherDeductions}
                      {wh.method === 'percentage' && wh.percentDisplay
                        ? ` (${wh.percentDisplay}%)`
                        : ''}
                    </dt>
                    <dd className="font-mono-tabular text-red-700 shrink-0">
                      - LKR {formatCents(wh.amountCents)}
                    </dd>
                  </div>
                ))
              )}

              <div className="flex items-center justify-between gap-2 pt-3 border-t-2 border-slate-200">
                <dt className="text-sm font-bold text-[#0F2942]">{t.summaryNetPayable}</dt>
                <dd
                  className={`font-mono-tabular text-lg font-bold ${
                    calculations.netPayableCents < 0 ? 'text-red-700' : 'text-[#0F2942]'
                  }`}
                >
                  LKR {formatCents(calculations.netPayableCents)}
                </dd>
              </div>
            </dl>

            {!calculations.paymentDistributionBalanced && (
              <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800 font-medium">
                {t.paymentDistributionBalanceWarning}
              </div>
            )}

            {/* Sinhala Amount in Words */}
            <div className="pt-3 border-t border-slate-100 space-y-3">
              <div>
                <div className="text-xs font-semibold text-slate-600 mb-1">
                  {t.summarySinhalaWords}
                </div>
                <p className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium text-slate-900 leading-relaxed">
                  {calculations.netPayableSinhalaWords}
                </p>
              </div>

              <div>
                <div className="text-xs font-semibold text-slate-500 mb-1">
                  {t.summaryEnglishWords}
                </div>
                <p className="p-2.5 bg-slate-50/70 border border-slate-200 rounded-lg text-xs text-slate-700 leading-relaxed">
                  {calculations.netPayableEnglishWords}
                </p>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="pt-2 space-y-2.5">
              <button
                type="button"
                disabled={isSaving}
                onClick={() => void handleSaveClick(false)}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163a5c] transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <Save className="w-4 h-4" />
                <span>{t.saveVoucher}</span>
              </button>

              {currentPaymentStatus !== 'paid' && (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => void handleSaveClick(false, 'paid')}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-emerald-900 bg-emerald-50 border border-emerald-300 rounded-lg hover:bg-emerald-100 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{t.saveAndMarkPaidBtn}</span>
                </button>
              )}

              {currentPaymentStatus === 'paid' && (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => void handleSaveClick(false, 'cancelled')}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-red-800 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{t.cancelReversePaymentBtn}</span>
                </button>
              )}

              <button
                type="button"
                disabled={isSaving}
                onClick={() => void handleSaveClick(true)}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-[#0F2942] bg-white border border-[#0F2942] rounded-lg hover:bg-slate-50 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <Printer className="w-4 h-4" />
                <span>{t.saveAndPreview}</span>
              </button>
            </div>
          </div>
        </aside>
      </div>
    </main>
  );
}
