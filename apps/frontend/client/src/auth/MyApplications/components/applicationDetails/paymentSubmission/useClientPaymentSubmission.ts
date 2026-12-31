import { useState, useMemo, useEffect } from 'react';
import { Application } from '../../../data/applicationsData';
import {
  applicationService,
  computeNgcdsBucketAllocations,
  extractCombinedCheckDetails,
  NgcdsFeeBucketKey,
  PaymentMethodDto,
  PaymentBreakdown,
  PaymentBreakdownItem,
  PaymentItemMode,
  serializePaymentBreakdown,
  SubmitPaymentRequest,
} from '@edge/api';
import { useToast } from '../../../../../shared/components/Toast';
import { resolveApplicationTenantId } from '../../../../../shared/helpers/tenantHelper';
import {
  ModeOfPayment,
  OnlinePaymentChannel,
  ONLINE_PAYMENT_CHANNELS,
  CombinationRow,
  CheckProofFile,
  NgcdsBucketPaymentRow,
} from './paymentSubmissionTypes';
import { uploadCheckProof, rollbackUploadedCheckProofs } from './checkProofUploadHelper';

interface UseClientPaymentSubmissionProps {
  app: Application;
  onClose: () => void;
  onSuccess: () => void;
  visible?: boolean;
}

export function useClientPaymentSubmission({ app, onClose, onSuccess, visible }: UseClientPaymentSubmissionProps) {
  const toast = useToast();

  const totalAmountDue = useMemo(() => {
    if (typeof app.totalAmountDue === 'number' && app.totalAmountDue > 0) {
      return app.totalAmountDue;
    }
    if (app.soa && typeof app.soa.totalAmount === 'number' && app.soa.totalAmount > 0) {
      return app.soa.totalAmount;
    }
    if (app.op && typeof app.op.amountDue === 'number' && app.op.amountDue > 0) {
      return app.op.amountDue;
    }
    return 0;
  }, [app]);

  const tenantId = resolveApplicationTenantId(app);

  // NTC MO No. 007-07-2026: classify SOA line items into the 4 official NGCDS fee buckets
  const ngcdsAllocations = useMemo(() => {
    const rawLineItems =
      app.soa && Array.isArray(app.soa.lineItems) && app.soa.lineItems.length > 0
        ? app.soa.lineItems
        : Array.isArray(app.soaItems)
        ? app.soaItems
        : [];
    return computeNgcdsBucketAllocations(rawLineItems);
  }, [app]);

  const hasMultipleNgcdsBuckets = ngcdsAllocations.length >= 2;

  const createDefaultNgcdsBucketRows = (): NgcdsBucketPaymentRow[] =>
    ngcdsAllocations.map((alloc) => ({
      ngcdsBucket: alloc.key,
      bucketLabel: alloc.label,
      shortLabel: alloc.shortLabel,
      btrClearingAccount: alloc.btrClearingAccount,
      lbpAccountNumber: alloc.lbpAccountNumber,
      amount: alloc.amount,
      // When user selects Check mode, default ALL applicable fee categories to separate Checks
      // with their equivalent amounts (NTC MO 007-07-2026 Sec. 3.1).
      mode: 'Check',
      checkNumber: '',
      checkBank: '',
      checkDate: '',
      referenceNumber: '',
      onlineChannel: 'LandBank',
      checkProofFile: null,
    }));

  const [selectedMode, setSelectedMode] = useState<ModeOfPayment>('Online');
  const [onlineChannel, setOnlineChannel] = useState<OnlinePaymentChannel>('LandBank');
  const [useSeparateOnlineRefs, setUseSeparateOnlineRefs] = useState(false);
  const [ngcdsBucketRows, setNgcdsBucketRows] = useState<NgcdsBucketPaymentRow[]>(createDefaultNgcdsBucketRows);
  const [referenceNumber, setReferenceNumber] = useState('');
  const payorName = useMemo(() => {
    const soaIssuedTo = typeof app.soa?.issuedToName === 'string' ? app.soa.issuedToName.trim() : '';
    if (soaIssuedTo.length > 0) return soaIssuedTo;
    const applicant = typeof app.applicantName === 'string' ? app.applicantName.trim() : '';
    if (applicant.length > 0) return applicant;
    return typeof app.companyName === 'string' ? app.companyName.trim() : '';
  }, [app.soa?.issuedToName, app.applicantName, app.companyName]);
  const [remarks, setRemarks] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Single Check / Online proof details
  const [checkNumber, setCheckNumber] = useState('');
  const [checkBank, setCheckBank] = useState('');
  const [checkDate, setCheckDate] = useState('');
  const [checkProofFile, setCheckProofFile] = useState<CheckProofFile | null>(null);

  // Preview state
  const [previewDoc, setPreviewDoc] = useState<CheckProofFile | null>(null);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);

  const handleOpenPreview = (file: CheckProofFile) => {
    setPreviewDoc(file);
    setIsPreviewOpen(true);
  };

  const handleClosePreview = () => {
    setIsPreviewOpen(false);
    setPreviewDoc(null);
  };

  // Combination items state
  const createDefaultCombinationItems = (): CombinationRow[] => {
    const half = totalAmountDue > 0 ? (totalAmountDue / 2).toFixed(2) : '0';
    const remaining = totalAmountDue > 0 ? (totalAmountDue - Number(half)).toFixed(2) : '0';
    return [
      {
        id: 'item-1',
        mode: 'Check',
        amount: half,
        checkNumber: '',
        checkBank: '',
        checkDate: '',
        referenceNumber: '',
        onlineChannel: 'LandBank',
        checkProofFile: null,
      },
      {
        id: 'item-2',
        mode: 'Cash',
        amount: remaining,
        checkNumber: '',
        checkBank: '',
        checkDate: '',
        referenceNumber: '',
        onlineChannel: 'LandBank',
        checkProofFile: null,
      },
    ];
  };

  const [combinationRows, setCombinationRows] = useState<CombinationRow[]>(createDefaultCombinationItems);

  // When modal is opened or when application / OP details change (e.g. after new accountant approval),
  // reset payment mode and fields so the client can select and configure their mode of payment afresh.
  useEffect(() => {
    if (visible) {
      setSelectedMode('Online');
      setOnlineChannel('LandBank');
      setUseSeparateOnlineRefs(false);
      setNgcdsBucketRows(createDefaultNgcdsBucketRows());
      setReferenceNumber('');
      setRemarks('');
      setCheckNumber('');
      setCheckBank('');
      setCheckDate('');
      setCheckProofFile(null);
      setPreviewDoc(null);
      setIsPreviewOpen(false);
      setErrorMessage(null);
      setCombinationRows(createDefaultCombinationItems());
    }
  }, [visible, app.id, app.op?.id]);

  const combinationTotalAllocated = useMemo(() => {
    return combinationRows.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
  }, [combinationRows]);

  const allocationDifference = totalAmountDue - combinationTotalAllocated;
  const isAllocationBalanced = Math.abs(allocationDifference) < 0.01;
  const isExceedingTotal = selectedMode === 'Combination' && totalAmountDue > 0 && combinationTotalAllocated > totalAmountDue;

  const applyPreset = (modeA: PaymentItemMode, modeB: PaymentItemMode) => {
    const half = totalAmountDue > 0 ? (totalAmountDue / 2).toFixed(2) : '0';
    const rem = totalAmountDue > 0 ? (totalAmountDue - Number(half)).toFixed(2) : '0';
    setCombinationRows([
      {
        id: 'item-1',
        mode: modeA,
        amount: half,
        checkNumber: '',
        checkBank: '',
        checkDate: '',
        referenceNumber: '',
        onlineChannel: 'LandBank',
        checkProofFile: null,
      },
      {
        id: 'item-2',
        mode: modeB,
        amount: rem,
        checkNumber: '',
        checkBank: '',
        checkDate: '',
        referenceNumber: '',
        onlineChannel: 'LandBank',
        checkProofFile: null,
      },
    ]);
    setErrorMessage(null);
  };

  const applyThreePreset = () => {
    const oneThird = totalAmountDue > 0 ? Math.floor((totalAmountDue / 3) * 100) / 100 : 0;
    const remaining = totalAmountDue > 0 ? Number((totalAmountDue - oneThird * 2).toFixed(2)) : 0;
    setCombinationRows([
      {
        id: 'item-1',
        mode: 'Cash',
        amount: oneThird.toFixed(2),
        checkNumber: '',
        checkBank: '',
        checkDate: '',
        referenceNumber: '',
        onlineChannel: 'LandBank',
        checkProofFile: null,
      },
      {
        id: 'item-2',
        mode: 'Check',
        amount: oneThird.toFixed(2),
        checkNumber: '',
        checkBank: '',
        checkDate: '',
        referenceNumber: '',
        onlineChannel: 'LandBank',
        checkProofFile: null,
      },
      {
        id: 'item-3',
        mode: 'Online',
        amount: remaining.toFixed(2),
        checkNumber: '',
        checkBank: '',
        checkDate: '',
        referenceNumber: '',
        onlineChannel: 'LandBank',
        checkProofFile: null,
      },
    ]);
    setErrorMessage(null);
  };

  const handleUpdateNgcdsBucketRow = (
    bucket: NgcdsFeeBucketKey,
    updates: Partial<NgcdsBucketPaymentRow>
  ) => {
    setNgcdsBucketRows((prev) =>
      prev.map((row) => (row.ngcdsBucket === bucket ? { ...row, ...updates } : row))
    );
    setErrorMessage(null);
  };

  const applyNgcdsPreset = () => {
    if (!hasMultipleNgcdsBuckets) return;
    // In Combination mode: create separate Check rows for major non-DST/non-UPLRF buckets
    // (e.g., All Other Fees + SUF) and sum the remaining buckets (e.g., UPLRF + DST) into 1 Cash row.
    const checkBuckets = ngcdsAllocations.filter(
      (a) => a.key !== 'DST' && a.key !== 'UPLRF'
    );
    const cashBuckets = ngcdsAllocations.filter(
      (a) => a.key === 'DST' || a.key === 'UPLRF'
    );

    const rows: CombinationRow[] = [];
    const primaryCheckBuckets =
      checkBuckets.length > 0 ? checkBuckets : ngcdsAllocations.slice(0, 1);
    const remainingCashBuckets =
      checkBuckets.length > 0 ? cashBuckets : ngcdsAllocations.slice(1);

    primaryCheckBuckets.forEach((alloc, idx) => {
      rows.push({
        id: `ngcds-chk-${idx + 1}`,
        mode: 'Check',
        amount: alloc.amount.toFixed(2),
        ngcdsBucket: alloc.key,
        bucketLabel: alloc.shortLabel,
        checkNumber: '',
        checkBank: '',
        checkDate: '',
        referenceNumber: '',
        onlineChannel: 'LandBank',
        checkProofFile: null,
      });
    });

    if (remainingCashBuckets.length > 0) {
      const cashSum =
        Math.round(remainingCashBuckets.reduce((sum, a) => sum + a.amount, 0) * 100) / 100;
      const singleCashBucket = remainingCashBuckets.length === 1 ? remainingCashBuckets[0] : undefined;
      rows.push({
        id: 'ngcds-cash-sum',
        mode: 'Cash',
        amount: cashSum.toFixed(2),
        ngcdsBucket: singleCashBucket?.key,
        bucketLabel: remainingCashBuckets.map((a) => a.shortLabel).join(' + '),
        checkNumber: '',
        checkBank: '',
        checkDate: '',
        referenceNumber: '',
        onlineChannel: 'LandBank',
        checkProofFile: null,
      });
    }

    setCombinationRows(rows);
    setErrorMessage(null);
  };

  const handleAddCombinationRow = () => {
    if (totalAmountDue > 0 && combinationTotalAllocated >= totalAmountDue) {
      setErrorMessage(
        `Total amount due (₱${totalAmountDue.toFixed(2)}) is already fully allocated. Reduce an existing amount before adding another mode.`
      );
      return;
    }
    const unallocated = allocationDifference > 0 ? allocationDifference.toFixed(2) : '0';
    setCombinationRows((prev) => [
      ...prev,
      {
        id: `item-${Date.now()}`,
        mode: 'Cash',
        amount: unallocated,
        checkNumber: '',
        checkBank: '',
        checkDate: '',
        referenceNumber: '',
        onlineChannel: 'LandBank',
        checkProofFile: null,
      },
    ]);
    setErrorMessage(null);
  };

  const handleRemoveCombinationRow = (id: string) => {
    if (combinationRows.length <= 2) {
      return;
    }
    setCombinationRows((prev) => prev.filter((r) => r.id !== id));
    setErrorMessage(null);
  };

  const handleUpdateCombinationRow = (id: string, updates: Partial<CombinationRow>) => {
    if (updates.amount !== undefined) {
      const numericVal = updates.amount.replace(/[^0-9.]/g, '');
      const parsedNew = Number(numericVal);
      const otherTotal = combinationRows
        .filter((r) => r.id !== id)
        .reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
      const potentialTotal = otherTotal + (Number.isFinite(parsedNew) ? parsedNew : 0);

      if (totalAmountDue > 0 && potentialTotal > totalAmountDue) {
        setErrorMessage(
          `Allocated payment amount (₱${potentialTotal.toFixed(2)}) cannot exceed the Total Amount Due (₱${totalAmountDue.toFixed(2)}).`
        );
      } else {
        setErrorMessage(null);
      }
      setCombinationRows((prev) =>
        prev.map((row) => (row.id === id ? { ...row, ...updates, amount: numericVal } : row))
      );
      return;
    }

    setCombinationRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, ...updates } : row))
    );
  };

  const handleSubmit = async () => {
    setErrorMessage(null);

    const activeChannelMeta =
      ONLINE_PAYMENT_CHANNELS.find((ch) => ch.id === onlineChannel) ??
      ONLINE_PAYMENT_CHANNELS[0];
    const channelLabel = activeChannelMeta?.label || 'Online';

    const isNgcdsCheckSplit = selectedMode === 'Check' && hasMultipleNgcdsBuckets;
    const isNgcdsOnlineSplit = selectedMode === 'Online' && hasMultipleNgcdsBuckets && useSeparateOnlineRefs;

    if (isNgcdsCheckSplit) {
      const seenCheckNumbers = new Set<string>();
      for (const row of ngcdsBucketRows) {
        if (row.mode === 'Check') {
          const trimmedCheck = row.checkNumber.trim();
          if (!trimmedCheck) {
            setErrorMessage(`Please enter the Check Number for ${row.shortLabel}.`);
            return;
          }
          const normalizedCheck = trimmedCheck.toUpperCase();
          if (seenCheckNumbers.has(normalizedCheck)) {
            setErrorMessage(
              `Separate checks are required per fee category (NTC MO 007-07-2026). Check #${trimmedCheck} cannot be reused.`
            );
            return;
          }
          seenCheckNumbers.add(normalizedCheck);

          if (!row.checkBank.trim()) {
            setErrorMessage(`Please specify the Drawee Bank for ${row.shortLabel}.`);
            return;
          }
          if (!row.checkDate.trim()) {
            setErrorMessage(`Please specify the Check Date for ${row.shortLabel}.`);
            return;
          }
          if (row.checkProofFile === null) {
            setErrorMessage(`Please attach a photo of the check for ${row.shortLabel} as reference.`);
            return;
          }
        } else if (row.mode === 'Online' && !row.referenceNumber.trim()) {
          setErrorMessage(`Please enter the Online Reference / E-Receipt Number for ${row.shortLabel}.`);
          return;
        }
      }
    } else if (isNgcdsOnlineSplit) {
      for (const row of ngcdsBucketRows) {
        if (!row.referenceNumber.trim()) {
          setErrorMessage(`Please enter the Online Reference / E-Receipt Number for ${row.shortLabel}.`);
          return;
        }
      }
    } else if (selectedMode === 'Check') {
      if (!checkNumber.trim()) {
        setErrorMessage('Please enter the Check Number.');
        return;
      }
      if (!checkBank.trim()) {
        setErrorMessage('Please specify the Drawee Bank.');
        return;
      }
      if (!checkDate.trim()) {
        setErrorMessage('Please specify the Check Date.');
        return;
      }
      if (checkProofFile === null) {
        setErrorMessage('Please attach a photo of the check as reference.');
        return;
      }
    } else if (selectedMode === 'Combination') {
      if (combinationRows.length < 2) {
        setErrorMessage('Combination payments require at least two payment modes.');
        return;
      }

      const seenCombCheckNumbers = new Set<string>();
      const maxSingleBucketAmount =
        ngcdsAllocations.length > 0
          ? Math.max(...ngcdsAllocations.map((a) => a.amount))
          : totalAmountDue;

      for (let i = 0; i < combinationRows.length; i++) {
        const row = combinationRows[i];
        if (!row) continue;
        const rowAmt = Number(row.amount);
        if (Number.isNaN(rowAmt) || rowAmt <= 0) {
          setErrorMessage(`Payment mode #${i + 1} (${row.mode}) must have a valid amount greater than 0.`);
          return;
        }
        if (row.mode === 'Check') {
          if (!row.checkNumber.trim() || !row.checkBank.trim()) {
            setErrorMessage(`Check payment #${i + 1} requires both Check Number and Drawee Bank.`);
            return;
          }
          const normalizedCheck = row.checkNumber.trim().toUpperCase();
          if (seenCombCheckNumbers.has(normalizedCheck)) {
            setErrorMessage(
              `Separate checks are required per fee category (NTC MO 007-07-2026). Check #${row.checkNumber.trim()} cannot be reused.`
            );
            return;
          }
          seenCombCheckNumbers.add(normalizedCheck);

          if (!row.checkDate.trim()) {
            setErrorMessage(`Check payment #${i + 1} requires the Check Date.`);
            return;
          }
          if (row.checkProofFile === null || row.checkProofFile === undefined) {
            const labelSuffix = row.bucketLabel ? ` (${row.bucketLabel})` : '';
            setErrorMessage(`Check payment #${i + 1}${labelSuffix} requires a photo of the check as reference.`);
            return;
          }
          if (hasMultipleNgcdsBuckets && rowAmt > maxSingleBucketAmount + 0.01) {
            setErrorMessage(
              `A single check (₱${rowAmt.toFixed(2)}) cannot combine multiple fee categories (max single fee category: ₱${maxSingleBucketAmount.toFixed(2)}). Use separate checks per fee type or sum the remaining fees in Cash (NTC MO 007-07-2026).`
            );
            return;
          }
        }
        if (row.mode === 'Online' && !row.referenceNumber.trim()) {
          const rowCh = ONLINE_PAYMENT_CHANNELS.find((ch) => ch.id === (row.onlineChannel ?? 'LandBank'));
          setErrorMessage(
            `Online payment #${i + 1} (${rowCh?.shortLabel || 'Online'}) requires a Reference / E-Receipt Number.`
          );
          return;
        }
      }

      if (totalAmountDue > 0 && combinationTotalAllocated > totalAmountDue) {
        setErrorMessage(
          `Allocated payment amount (₱${combinationTotalAllocated.toFixed(
            2
          )}) cannot exceed the Total Amount Due (₱${totalAmountDue.toFixed(2)}). Please reduce the allocated amount by ₱${(combinationTotalAllocated - totalAmountDue).toFixed(2)}.`
        );
        return;
      }

      if (totalAmountDue > 0 && Math.abs(allocationDifference) > 0.01) {
        setErrorMessage(
          `The total allocated amount (₱${combinationTotalAllocated.toFixed(
            2
          )}) must equal the Total Amount Due (₱${totalAmountDue.toFixed(2)}). Remaining to allocate: ₱${allocationDifference.toFixed(2)}.`
        );
        return;
      }
    } else if (selectedMode === 'Online') {
      if (!referenceNumber.trim()) {
        setErrorMessage(`Please enter the ${activeChannelMeta?.refLabel || 'transaction reference or e-receipt number'}.`);
        return;
      }
    }

    if (tenantId === null) {
      const msg = 'Regional office (tenant) context is missing for this application. Please refresh or contact support.';
      setErrorMessage(msg);
      toast.error('Missing Context', msg);
      return;
    }

    setIsSubmitting(true);

    // Track every file uploaded during this submit attempt so we can delete all of them
    // if a subsequent upload or the payment save call fails.
    const uploadedFileIds: string[] = [];

    let singleProofFileId: string | null = null;
    if (!isNgcdsCheckSplit && !isNgcdsOnlineSplit && (selectedMode === 'Check' || selectedMode === 'Online') && checkProofFile !== null) {
      const uploadRes = await uploadCheckProof(checkProofFile, tenantId);
      if (!uploadRes.success) {
        setIsSubmitting(false);
        const msg = `Payment Proof Upload Failed: ${uploadRes.error}`;
        setErrorMessage(msg);
        toast.error('Upload Failed', msg);
        return;
      }
      singleProofFileId = uploadRes.fileId;
      uploadedFileIds.push(uploadRes.fileId);
    }

    const ngcdsProofIdMap = new Map<NgcdsFeeBucketKey, string>();
    if (isNgcdsCheckSplit || isNgcdsOnlineSplit) {
      for (const row of ngcdsBucketRows) {
        const activeRowMode: PaymentItemMode = isNgcdsOnlineSplit ? 'Online' : row.mode;
        if ((activeRowMode === 'Check' || activeRowMode === 'Online') && row.checkProofFile !== null) {
          const uploadRes = await uploadCheckProof(row.checkProofFile, tenantId);
          if (!uploadRes.success) {
            await rollbackUploadedCheckProofs(uploadedFileIds, tenantId);
            setIsSubmitting(false);
            const msg = `Proof Upload Failed for "${row.shortLabel}": ${uploadRes.error}`;
            setErrorMessage(msg);
            toast.error('Upload Failed', msg);
            return;
          }
          ngcdsProofIdMap.set(row.ngcdsBucket, uploadRes.fileId);
          uploadedFileIds.push(uploadRes.fileId);
        }
      }
    }

    const combinationProofIdMap = new Map<string, string>();
    if (selectedMode === 'Combination') {
      for (const row of combinationRows) {
        if ((row.mode === 'Check' || row.mode === 'Online') && row.checkProofFile !== null && row.checkProofFile !== undefined) {
          const uploadRes = await uploadCheckProof(row.checkProofFile, tenantId);
          if (!uploadRes.success) {
            await rollbackUploadedCheckProofs(uploadedFileIds, tenantId);
            setIsSubmitting(false);
            const rowDesc = row.mode === 'Check' ? (row.bucketLabel || row.checkBank || 'Check') : (row.onlineChannel || 'Online');
            const msg = `Proof Upload Failed for "${rowDesc}": ${uploadRes.error}`;
            setErrorMessage(msg);
            toast.error('Upload Failed', msg);
            return;
          }
          combinationProofIdMap.set(row.id, uploadRes.fileId);
          uploadedFileIds.push(uploadRes.fileId);
        }
      }
    }

    let mappedPaymentMethod: PaymentMethodDto;
    let primaryRef = '';
    let breakdown: PaymentBreakdown;

    if (isNgcdsCheckSplit || isNgcdsOnlineSplit) {
      const breakdownItems: PaymentBreakdownItem[] = [];
      const cashRows: NgcdsBucketPaymentRow[] = [];

      ngcdsBucketRows.forEach((row, idx) => {
        const effectiveMode: PaymentItemMode = isNgcdsOnlineSplit ? 'Online' : row.mode;
        if (effectiveMode === 'Cash') {
          cashRows.push(row);
          return;
        }

        const rowProofId = ngcdsProofIdMap.get(row.ngcdsBucket);
        const rowCh = ONLINE_PAYMENT_CHANNELS.find((ch) => ch.id === row.onlineChannel);
        breakdownItems.push({
          id: `ngcds-${row.ngcdsBucket.toLowerCase()}-${idx + 1}`,
          mode: effectiveMode,
          amount: row.amount,
          ngcdsBucket: row.ngcdsBucket,
          bucketLabel: row.shortLabel,
          checkNumber: effectiveMode === 'Check' && row.checkNumber.trim() ? row.checkNumber.trim() : undefined,
          checkBank: effectiveMode === 'Check' && row.checkBank.trim() ? row.checkBank.trim() : undefined,
          checkDate: effectiveMode === 'Check' && row.checkDate.trim() ? row.checkDate.trim() : undefined,
          referenceNumber: effectiveMode === 'Online' && row.referenceNumber.trim() ? row.referenceNumber.trim() : undefined,
          remarks: effectiveMode === 'Online' ? `Gateway: ${rowCh?.shortLabel || row.onlineChannel}` : undefined,
          proofFileId: rowProofId,
          proofFileName: row.checkProofFile?.name,
          proofFileUri: row.checkProofFile?.uri,
        });
      });

      // Sum any Cash-selected buckets into a single Cash payment item (e.g., UPLRF + DST summed in Cash)
      if (cashRows.length > 0) {
        const totalCash = Math.round(cashRows.reduce((sum, r) => sum + r.amount, 0) * 100) / 100;
        const singleCashRow = cashRows.length === 1 ? cashRows[0] : undefined;
        breakdownItems.push({
          id: singleCashRow ? `ngcds-${singleCashRow.ngcdsBucket.toLowerCase()}-cash` : 'ngcds-cash-sum',
          mode: 'Cash',
          amount: totalCash,
          ngcdsBucket: singleCashRow?.ngcdsBucket,
          bucketLabel: cashRows.map((r) => r.shortLabel).join(' + '),
        });
      }

      const hasAnyCheck = breakdownItems.some((i) => i.mode === 'Check');
      const hasAnyCash = breakdownItems.some((i) => i.mode === 'Cash');
      mappedPaymentMethod = isNgcdsOnlineSplit
        ? 'Online'
        : hasAnyCheck
        ? 'Check'
        : hasAnyCash
        ? 'Cash'
        : 'Online';

      const combinedChecks = extractCombinedCheckDetails(breakdownItems);
      const firstOnlineItem = breakdownItems.find((i) => i.mode === 'Online' && i.referenceNumber);
      primaryRef = combinedChecks.checkNumber || firstOnlineItem?.referenceNumber || 'NGCDS-SPLIT';

      const firstNgcdsProofId = Array.from(ngcdsProofIdMap.values())[0];

      breakdown = {
        isCombination: true,
        isNgcdsSeparated: true,
        totalAmount: totalAmountDue,
        items: breakdownItems,
        payorName: payorName.trim() || undefined,
        userNotes: remarks.trim() || undefined,
        proofOfPaymentFileId: firstNgcdsProofId,
      };
    } else if (selectedMode === 'CashierOTC') {
      mappedPaymentMethod = 'Cash';
      primaryRef = 'CASHIER-OTC';
      breakdown = {
        isCombination: false,
        totalAmount: totalAmountDue,
        items: [
          {
            id: 'otc-1',
            mode: 'Cash',
            amount: totalAmountDue,
            remarks: 'Walk-in cash payment at NTC Regional Office Cashier',
          },
        ],
        payorName: payorName.trim() || undefined,
        userNotes: remarks.trim() || undefined,
      };
    } else if (selectedMode === 'Check') {
      mappedPaymentMethod = 'Check';
      primaryRef = checkNumber.trim();
      breakdown = {
        isCombination: false,
        totalAmount: totalAmountDue,
        items: [
          {
            id: 'chk-1',
            mode: 'Check',
            amount: totalAmountDue,
            checkNumber: checkNumber.trim(),
            checkBank: checkBank.trim(),
            checkDate: checkDate.trim() || undefined,
            proofFileId: singleProofFileId ?? undefined,
            proofFileName: checkProofFile?.name,
            proofFileUri: checkProofFile?.uri,
          },
        ],
        payorName: payorName.trim() || undefined,
        userNotes: remarks.trim() || undefined,
        proofOfPaymentFileId: singleProofFileId ?? undefined,
        proofFileName: checkProofFile?.name,
        proofFileUri: checkProofFile?.uri,
      };
    } else if (selectedMode === 'Combination') {
      const hasCheck = combinationRows.some((r) => r.mode === 'Check');
      const hasCash = combinationRows.some((r) => r.mode === 'Cash');
      mappedPaymentMethod = hasCheck ? 'Check' : hasCash ? 'Cash' : 'Online';

      const firstCheck = combinationRows.find((r) => r.mode === 'Check' && r.checkNumber.trim());
      const firstOnline = combinationRows.find((r) => r.mode === 'Online' && r.referenceNumber.trim());
      primaryRef = firstCheck?.checkNumber.trim() || firstOnline?.referenceNumber.trim() || 'COMBINATION';

      const firstRowWithProof = combinationRows.find(
        (r) => combinationProofIdMap.has(r.id)
      );
      const firstCombProofId =
        firstRowWithProof !== undefined ? combinationProofIdMap.get(firstRowWithProof.id) : undefined;

      const breakdownItems: PaymentBreakdownItem[] = combinationRows.map((r, idx) => {
        const rowProofId = combinationProofIdMap.get(r.id);
        const rowCh = ONLINE_PAYMENT_CHANNELS.find((ch) => ch.id === (r.onlineChannel ?? 'LandBank'));
        const hasProof = (r.mode === 'Check' || r.mode === 'Online') && r.checkProofFile !== null && r.checkProofFile !== undefined;
        return {
          id: `comb-${idx + 1}`,
          mode: r.mode,
          amount: Number(r.amount) || 0,
          ngcdsBucket: r.ngcdsBucket,
          bucketLabel: r.bucketLabel,
          checkNumber: r.mode === 'Check' && r.checkNumber.trim() ? r.checkNumber.trim() : undefined,
          checkBank: r.mode === 'Check' && r.checkBank.trim() ? r.checkBank.trim() : undefined,
          checkDate: r.mode === 'Check' && r.checkDate.trim() ? r.checkDate.trim() : undefined,
          referenceNumber: r.mode === 'Online' && r.referenceNumber.trim() ? r.referenceNumber.trim() : undefined,
          remarks: r.mode === 'Online' ? `Gateway: ${rowCh?.shortLabel || r.onlineChannel || 'Online'}` : undefined,
          proofFileId: rowProofId,
          proofFileName: hasProof && r.checkProofFile ? r.checkProofFile.name : undefined,
          proofFileUri: hasProof && r.checkProofFile ? r.checkProofFile.uri : undefined,
        };
      });

      breakdown = {
        isCombination: true,
        isNgcdsSeparated: combinationRows.some((r) => r.ngcdsBucket !== undefined),
        totalAmount: combinationTotalAllocated,
        items: breakdownItems,
        payorName: payorName.trim() || undefined,
        userNotes: remarks.trim() || undefined,
        proofOfPaymentFileId: firstCombProofId,
      };
    } else {
      mappedPaymentMethod = 'Online';
      primaryRef = referenceNumber.trim();
      breakdown = {
        isCombination: false,
        totalAmount: totalAmountDue,
        items: [
          {
            id: 'online-1',
            mode: 'Online',
            amount: totalAmountDue,
            referenceNumber: referenceNumber.trim(),
            remarks: `Gateway: ${channelLabel}`,
            proofFileId: singleProofFileId ?? undefined,
            proofFileName: checkProofFile?.name,
            proofFileUri: checkProofFile?.uri,
          },
        ],
        payorName: payorName.trim() || undefined,
        userNotes: remarks.trim() || undefined,
        proofOfPaymentFileId: singleProofFileId ?? undefined,
        proofFileName: checkProofFile?.name,
        proofFileUri: checkProofFile?.uri,
      };
    }

    const serializedRemarks = serializePaymentBreakdown(breakdown);
    const combinedCheckMeta = extractCombinedCheckDetails(breakdown.items);
    const directCheckNumber =
      combinedCheckMeta.checkNumber.length > 0
        ? combinedCheckMeta.checkNumber
        : selectedMode === 'Check'
        ? (checkNumber.trim() || undefined)
        : undefined;
    const directCheckBank =
      combinedCheckMeta.checkBank.length > 0
        ? combinedCheckMeta.checkBank
        : selectedMode === 'Check'
        ? (checkBank.trim() || undefined)
        : undefined;
    const directCheckDate =
      combinedCheckMeta.checkDate.length > 0
        ? combinedCheckMeta.checkDate
        : selectedMode === 'Check'
        ? (checkDate.trim() || undefined)
        : undefined;

    const firstCombinationProofId =
      Array.from(ngcdsProofIdMap.values())[0] ?? Array.from(combinationProofIdMap.values())[0] ?? null;
    const finalProofFileId =
      !isNgcdsCheckSplit && !isNgcdsOnlineSplit && (selectedMode === 'Check' || selectedMode === 'Online')
        ? singleProofFileId
        : firstCombinationProofId;

    const payload: SubmitPaymentRequest = {
      orderOfPaymentId: app.op?.id,
      paymentMethod: mappedPaymentMethod,
      referenceNumber: primaryRef.length > 0 ? primaryRef : undefined,
      payorName: payorName.trim().length > 0 ? payorName.trim() : undefined,
      amountPaid: totalAmountDue > 0 ? totalAmountDue : undefined,
      remarks: serializedRemarks,
      proofOfPaymentFileId: finalProofFileId,
      checkNumber: directCheckNumber,
      checkBank: directCheckBank,
      checkDate: directCheckDate,
    };

    const [submitRes, error] = await applicationService.submitPayment(app.id, payload);

    if (error !== null || submitRes === null || submitRes.succeeded === false) {
      await rollbackUploadedCheckProofs(uploadedFileIds, tenantId);
      setIsSubmitting(false);
      const failureMsg =
        error ??
        submitRes?.message ??
        'Failed to save payment submission. Uploaded check photos have been rolled back.';
      setErrorMessage(failureMsg);
      toast.error(failureMsg);
      return;
    }

    setIsSubmitting(false);
    toast.success('Payment reference and preference submitted successfully!');
    onSuccess();
    onClose();
  };

  return {
    totalAmountDue,
    ngcdsAllocations,
    hasMultipleNgcdsBuckets,
    ngcdsBucketRows,
    handleUpdateNgcdsBucketRow,
    useSeparateOnlineRefs,
    setUseSeparateOnlineRefs,
    applyNgcdsPreset,
    selectedMode,
    setSelectedMode,
    onlineChannel,
    setOnlineChannel,
    referenceNumber,
    setReferenceNumber,
    payorName,
    remarks,
    setRemarks,
    isSubmitting,
    errorMessage,
    checkNumber,
    setCheckNumber,
    checkBank,
    setCheckBank,
    checkDate,
    setCheckDate,
    checkProofFile,
    setCheckProofFile,
    previewDoc,
    isPreviewOpen,
    handleOpenPreview,
    handleClosePreview,
    combinationRows,
    combinationTotalAllocated,
    allocationDifference,
    isAllocationBalanced,
    isExceedingTotal,
    applyPreset,
    applyThreePreset,
    handleAddCombinationRow,
    handleRemoveCombinationRow,
    handleUpdateCombinationRow,
    handleSubmit,
  };
}
