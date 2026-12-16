import React, { useEffect, useMemo, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  Modal,
  ScrollView,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { Icon as Lucide, useTheme, DatePickerInput, toast } from '@edge/ui';
import {
  receiptService,
  AgencyBankAccountDto,
  OfficialReceiptDto,
  resolveEffectiveTenantId,
  isDstDepositoryAccount,
  computeReceiptsDepositSeparation,
} from '@edge/api';

type DepositMode = 'other' | 'dst' | 'both';
type CollectionRangeMode = 'all' | 'today' | 'custom';

const COLLECTION_RANGE_OPTIONS: ReadonlyArray<{ id: CollectionRangeMode; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'today', label: 'Today' },
  { id: 'custom', label: 'Date & Time Range' },
];

interface CreateDepositModalProps {
  visible: boolean;
  tenantId: string;
  bankAccounts: AgencyBankAccountDto[];
  undepositedReceipts: OfficialReceiptDto[];
  onClose: () => void;
  onSuccess: () => Promise<void> | void;
}

const formatPeso = (amount: number): string =>
  `₱${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const getTodayYmd = (): string => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const formatIssuedShort = (iso: string): string => {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const parseLocalDateTimeMs = (
  ymd: string,
  hm: string,
  isEndBoundary: boolean
): number | null => {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (dateMatch === null) return null;
  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]) - 1;
  const day = Number(dateMatch[3]);

  let hours = isEndBoundary ? 23 : 0;
  let minutes = isEndBoundary ? 59 : 0;
  const timeMatch = /^(\d{1,2}):(\d{2})$/.exec(hm.trim());
  if (timeMatch !== null) {
    const parsedH = Number(timeMatch[1]);
    const parsedM = Number(timeMatch[2]);
    if (parsedH >= 0 && parsedH <= 23 && parsedM >= 0 && parsedM <= 59) {
      hours = parsedH;
      minutes = parsedM;
    }
  }

  const seconds = isEndBoundary ? 59 : 0;
  const ms = isEndBoundary ? 999 : 0;
  const dateObj = new Date(year, month, day, hours, minutes, seconds, ms);
  return Number.isNaN(dateObj.getTime()) ? null : dateObj.getTime();
};

export function CreateDepositModal({
  visible,
  tenantId,
  bankAccounts,
  undepositedReceipts,
  onClose,
  onSuccess,
}: CreateDepositModalProps) {
  const { colors, isDark } = useTheme();

  const activeBankAccounts = useMemo(
    () => bankAccounts.filter((acc) => acc.isActive),
    [bankAccounts]
  );
  const activeOtherAccounts = useMemo(
    () => activeBankAccounts.filter((acc) => !isDstDepositoryAccount(acc)),
    [activeBankAccounts]
  );
  const activeDstAccounts = useMemo(
    () => activeBankAccounts.filter((acc) => isDstDepositoryAccount(acc)),
    [activeBankAccounts]
  );

  const [depositDate, setDepositDate] = useState(getTodayYmd());
  const [rangeMode, setRangeMode] = useState<CollectionRangeMode>('all');
  const [rangeFromDate, setRangeFromDate] = useState(getTodayYmd());
  const [rangeFromTime, setRangeFromTime] = useState('00:00');
  const [rangeToDate, setRangeToDate] = useState(getTodayYmd());
  const [rangeToTime, setRangeToTime] = useState('23:59');

  const [depositMode, setDepositMode] = useState<DepositMode>('other');
  const [depositSlipNumber, setDepositSlipNumber] = useState('');
  const [bankAccountId, setBankAccountId] = useState('');
  const [dstDepositSlipNumber, setDstDepositSlipNumber] = useState('');
  const [dstBankAccountId, setDstBankAccountId] = useState('');
  const [selectedReceiptIds, setSelectedReceiptIds] = useState<string[]>([]);
  const [remarks, setRemarks] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const allOrSeparation = useMemo(
    () => computeReceiptsDepositSeparation(undepositedReceipts),
    [undepositedReceipts]
  );

  const receiptsInRange = useMemo(() => {
    const withBalance = undepositedReceipts.filter((r) => {
      const remOther = allOrSeparation.receiptOtherAmounts[r.id] ?? 0;
      const remDst = allOrSeparation.receiptDstAmounts[r.id] ?? 0;
      return remOther > 0 || remDst > 0;
    });

    if (rangeMode === 'all') {
      return withBalance;
    }

    const todayStr = getTodayYmd();
    const startMs =
      rangeMode === 'today'
        ? parseLocalDateTimeMs(todayStr, '00:00', false)
        : parseLocalDateTimeMs(rangeFromDate, rangeFromTime, false);
    const endMs =
      rangeMode === 'today'
        ? parseLocalDateTimeMs(todayStr, '23:59', true)
        : parseLocalDateTimeMs(rangeToDate, rangeToTime, true);

    return withBalance.filter((r) => {
      const issuedMs = new Date(r.issuedAt).getTime();
      if (Number.isNaN(issuedMs)) return false;
      if (startMs !== null && issuedMs < startMs) return false;
      if (endMs !== null && issuedMs > endMs) return false;
      return true;
    });
  }, [
    undepositedReceipts,
    allOrSeparation,
    rangeMode,
    rangeFromDate,
    rangeFromTime,
    rangeToDate,
    rangeToTime,
  ]);

  // Reset modal cleanly on open
  useEffect(() => {
    if (!visible) return;
    const today = getTodayYmd();
    setDepositDate(today);
    setRangeMode('all');
    setRangeFromDate(today);
    setRangeFromTime('00:00');
    setRangeToDate(today);
    setRangeToTime('23:59');
    setDepositSlipNumber('');
    setDstDepositSlipNumber('');
    setRemarks('');
    setBankAccountId(activeOtherAccounts[0]?.id ?? '');
    setDstBankAccountId(activeDstAccounts[0]?.id ?? '');
    setErrorMsg(null);

    const eligibleIds = undepositedReceipts
      .filter((r) => {
        const remOther = allOrSeparation.receiptOtherAmounts[r.id] ?? 0;
        const remDst = allOrSeparation.receiptDstAmounts[r.id] ?? 0;
        return remOther > 0 || remDst > 0;
      })
      .map((r) => r.id);
    setSelectedReceiptIds(eligibleIds);

    if (allOrSeparation.otherTotal > 0) {
      setDepositMode('other');
    } else if (allOrSeparation.dstTotal > 0) {
      setDepositMode('dst');
    } else {
      setDepositMode('other');
    }
  }, [visible]);

  // Sync selected ORs whenever collection date/time range changes
  useEffect(() => {
    if (!visible) return;
    setSelectedReceiptIds(receiptsInRange.map((r) => r.id));
  }, [visible, rangeMode, rangeFromDate, rangeFromTime, rangeToDate, rangeToTime, receiptsInRange]);

  const selectedReceipts = useMemo(
    () => receiptsInRange.filter((r) => selectedReceiptIds.includes(r.id)),
    [receiptsInRange, selectedReceiptIds]
  );

  const separation = useMemo(
    () => computeReceiptsDepositSeparation(selectedReceipts),
    [selectedReceipts]
  );

  // Ensure active depositMode stays valid for selected receipts
  useEffect(() => {
    if (!visible) return;
    if (depositMode === 'both' && !separation.requiresSeparation) {
      if (separation.hasOtherCollections) setDepositMode('other');
      else if (separation.hasDst) setDepositMode('dst');
    } else if (depositMode === 'other' && !separation.hasOtherCollections && separation.hasDst) {
      setDepositMode('dst');
    } else if (depositMode === 'dst' && !separation.hasDst && separation.hasOtherCollections) {
      setDepositMode('other');
    }
  }, [visible, depositMode, separation.hasOtherCollections, separation.hasDst, separation.requiresSeparation]);

  // Ensure selected bank account IDs stay synced with active accounts
  useEffect(() => {
    if (!visible) return;
    if (!activeOtherAccounts.some((acc) => acc.id === bankAccountId)) {
      setBankAccountId(activeOtherAccounts[0]?.id ?? '');
    }
    if (!activeDstAccounts.some((acc) => acc.id === dstBankAccountId)) {
      setDstBankAccountId(activeDstAccounts[0]?.id ?? '');
    }
  }, [visible, activeOtherAccounts, activeDstAccounts, bankAccountId, dstBankAccountId]);

  const activeCash =
    depositMode === 'other'
      ? separation.otherCash
      : depositMode === 'dst'
        ? separation.dstCash
        : separation.otherCash + separation.dstCash;
  const activeCheck =
    depositMode === 'other'
      ? separation.otherCheck
      : depositMode === 'dst'
        ? separation.dstCheck
        : separation.otherCheck + separation.dstCheck;
  const activeTotal =
    depositMode === 'other'
      ? separation.otherTotal
      : depositMode === 'dst'
        ? separation.dstTotal
        : separation.otherTotal + separation.dstTotal;

  const toggleSelectReceipt = (id: string) => {
    if (selectedReceiptIds.includes(id)) {
      setSelectedReceiptIds(selectedReceiptIds.filter((item) => item !== id));
    } else {
      setSelectedReceiptIds([...selectedReceiptIds, id]);
    }
  };

  const handleToggleSelectAll = () => {
    if (selectedReceiptIds.length === receiptsInRange.length) {
      setSelectedReceiptIds([]);
    } else {
      setSelectedReceiptIds(receiptsInRange.map((r) => r.id));
    }
  };

  const handleSubmit = async () => {
    const effectiveTenantId = resolveEffectiveTenantId(tenantId) ?? tenantId.trim();
    if (effectiveTenantId.length === 0) {
      setErrorMsg('Unable to resolve regional office tenant. Please reload and try again.');
      return;
    }
    if (selectedReceipts.length === 0 || activeTotal <= 0) {
      setErrorMsg('Select at least one receipt with an amount to deposit.');
      return;
    }

    const isoDate = new Date(depositDate).toISOString();

    if (depositMode === 'both') {
      if (!depositSlipNumber.trim()) {
        setErrorMsg('Deposit slip number is required.');
        return;
      }
      if (!bankAccountId) {
        setErrorMsg('Select an active Other Fees depository account.');
        return;
      }
      if (!dstDepositSlipNumber.trim()) {
        setErrorMsg('DST slip number is required.');
        return;
      }
      if (!dstBankAccountId) {
        setErrorMsg('Select an active DST depository account.');
        return;
      }
      if (depositSlipNumber.trim().toLowerCase() === dstDepositSlipNumber.trim().toLowerCase()) {
        setErrorMsg('Other Fees and DST require separate slip numbers.');
        return;
      }
      if (bankAccountId === dstBankAccountId) {
        setErrorMsg('Other Fees and DST require separate depository accounts.');
        return;
      }

      setIsSubmitting(true);
      setErrorMsg(null);

      const [, err] = await receiptService.createSeparatedBankDeposit({
        tenantId: effectiveTenantId,
        depositDate: isoDate,
        officialReceiptIds: selectedReceipts.map((r) => r.id),
        otherDepositSlipNumber: depositSlipNumber.trim(),
        otherBankAccountId: bankAccountId,
        dstDepositSlipNumber: dstDepositSlipNumber.trim(),
        dstBankAccountId,
        otherRemarks: remarks.trim().length > 0 ? remarks.trim() : null,
        dstRemarks: remarks.trim().length > 0 ? remarks.trim() : null,
      });

      setIsSubmitting(false);
      if (err !== null) {
        setErrorMsg(err);
        return;
      }

      toast.success('Separated deposits recorded.');
      await onSuccess();
      onClose();
      return;
    }

    const isDst = depositMode === 'dst';
    const slipToUse = isDst ? dstDepositSlipNumber.trim() : depositSlipNumber.trim();
    const accountToUse = isDst ? dstBankAccountId : bankAccountId;

    if (!slipToUse) {
      setErrorMsg(isDst ? 'DST slip number is required.' : 'Deposit slip number is required.');
      return;
    }
    if (!accountToUse) {
      setErrorMsg(isDst ? 'Select an active DST depository account.' : 'Select an active depository account.');
      return;
    }

    const eligibleReceiptIds = selectedReceipts
      .filter((r) =>
        isDst
          ? (allOrSeparation.receiptDstAmounts[r.id] ?? 0) > 0
          : (allOrSeparation.receiptOtherAmounts[r.id] ?? 0) > 0
      )
      .map((r) => r.id);

    setIsSubmitting(true);
    setErrorMsg(null);

    const [, err] = await receiptService.createBankDeposit({
      tenantId: effectiveTenantId,
      depositSlipNumber: slipToUse,
      bankAccountId: accountToUse,
      depositDate: isoDate,
      cashAmount: activeCash,
      checkAmount: activeCheck,
      officialReceiptIds: eligibleReceiptIds,
      remarks: remarks.trim().length > 0 ? remarks.trim() : null,
      depositCategory: isDst ? 'Dst' : 'OtherCollections',
    });

    setIsSubmitting(false);
    if (err !== null) {
      setErrorMsg(err);
      return;
    }

    toast.success(isDst ? 'DST deposit recorded.' : 'Bank deposit recorded.');
    await onSuccess();
    onClose();
  };

  const inputBg = isDark ? colors.neutral[100] : '#FFFFFF';
  const cardSurface = isDark ? colors.neutral[50] : '#F8FAFC';

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={[styles.container, { backgroundColor: colors.cardBg, borderColor: colors.border }]}>
          {/* Header */}
          <View style={[styles.header, { borderBottomColor: colors.border }]}>
            <View style={styles.titleRow}>
              <View style={[styles.iconBox, { backgroundColor: colors.brand.indigoLight }]}>
                <Lucide name="dollar-sign" size={18} color={colors.brand.primary} />
              </View>
              <Text style={[styles.title, { color: colors.text }]}>Create Bank Deposit</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Lucide name="x" size={20} color={colors.neutral[700]} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.body}
            contentContainerStyle={styles.bodyContent}
            showsVerticalScrollIndicator={false}
            nestedScrollEnabled
          >
            {errorMsg !== null && (
              <View style={styles.errorBox}>
                <Lucide name="alert-circle" size={16} color={colors.semantic.error} />
                <Text style={[styles.errorText, { color: colors.semantic.error }]}>{errorMsg}</Text>
              </View>
            )}

            {/* Deposit Date */}
            <View style={styles.formGroup}>
              <DatePickerInput
                label="Deposit Date"
                required
                placeholder="YYYY-MM-DD"
                value={depositDate}
                onChangeText={setDepositDate}
              />
            </View>

            {/* Official Receipts + Inclusive Date/Time Range */}
            <View style={[styles.sectionBlock, { borderTopColor: colors.border }]}>
              <View style={styles.orHeader}>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>
                  Official Receipts ({selectedReceipts.length}/{receiptsInRange.length})
                </Text>
                <TouchableOpacity
                  onPress={handleToggleSelectAll}
                  disabled={receiptsInRange.length === 0}
                  style={[styles.selectAllBtn, { backgroundColor: colors.neutral[100] }]}
                >
                  <Text style={[styles.selectAllBtnText, { color: colors.neutral[700] }]}>
                    {selectedReceipts.length === receiptsInRange.length && receiptsInRange.length > 0
                      ? 'Deselect All'
                      : 'Select All'}
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Collection Date/Time Range Chips */}
              <View style={styles.rangeChipRow}>
                {COLLECTION_RANGE_OPTIONS.map((chip) => {
                  const active = rangeMode === chip.id;
                  return (
                    <TouchableOpacity
                      key={chip.id}
                      onPress={() => setRangeMode(chip.id)}
                      style={[
                        styles.rangeChip,
                        {
                          backgroundColor: active ? colors.brand.primary : colors.neutral[100],
                          borderColor: active ? colors.brand.primary : colors.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.rangeChipText,
                          { color: active ? '#FFFFFF' : colors.neutral[700] },
                        ]}
                      >
                        {chip.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {rangeMode === 'custom' && (
                <View style={[styles.customRangeBox, { backgroundColor: cardSurface, borderColor: colors.border }]}>
                  <View style={styles.rangeRow}>
                    <View style={{ flex: 1 }}>
                      <DatePickerInput
                        label="From Date"
                        placeholder="YYYY-MM-DD"
                        value={rangeFromDate}
                        onChangeText={setRangeFromDate}
                      />
                    </View>
                    <View style={styles.timeField}>
                      <Text style={[styles.label, { color: colors.neutral[700] }]}>Time</Text>
                      <TextInput
                        style={[styles.input, { borderColor: colors.neutral[300], color: colors.text, backgroundColor: inputBg }]}
                        placeholder="00:00"
                        placeholderTextColor={colors.neutral[400]}
                        value={rangeFromTime}
                        onChangeText={setRangeFromTime}
                      />
                    </View>
                  </View>

                  <View style={styles.rangeRow}>
                    <View style={{ flex: 1 }}>
                      <DatePickerInput
                        label="To Date"
                        placeholder="YYYY-MM-DD"
                        value={rangeToDate}
                        onChangeText={setRangeToDate}
                      />
                    </View>
                    <View style={styles.timeField}>
                      <Text style={[styles.label, { color: colors.neutral[700] }]}>Time</Text>
                      <TextInput
                        style={[styles.input, { borderColor: colors.neutral[300], color: colors.text, backgroundColor: inputBg }]}
                        placeholder="23:59"
                        placeholderTextColor={colors.neutral[400]}
                        value={rangeToTime}
                        onChangeText={setRangeToTime}
                      />
                    </View>
                  </View>
                </View>
              )}

              {/* Scrollable OR List (bounded with overflow: hidden — never overlaps below) */}
              {receiptsInRange.length === 0 ? (
                <View style={[styles.emptyOrBox, { backgroundColor: cardSurface, borderColor: colors.border }]}>
                  <Text style={[styles.emptyOrText, { color: colors.textMuted }]}>
                    No undeposited receipts in this range.
                  </Text>
                </View>
              ) : (
                <View style={[styles.orListFrame, { borderColor: colors.border, backgroundColor: cardSurface }]}>
                  <ScrollView
                    style={styles.orListScroll}
                    contentContainerStyle={styles.orListContent}
                    nestedScrollEnabled
                    showsVerticalScrollIndicator
                  >
                    {receiptsInRange.map((r) => {
                      const isChecked = selectedReceiptIds.includes(r.id);
                      const remOther = allOrSeparation.receiptOtherAmounts[r.id] ?? 0;
                      const remDst = allOrSeparation.receiptDstAmounts[r.id] ?? 0;
                      const displayAmount =
                        depositMode === 'other'
                          ? remOther
                          : depositMode === 'dst'
                            ? remDst
                            : remOther + remDst;
                      const otherAlreadyDeposited =
                        typeof r.depositId === 'string' && r.depositId.length > 0;
                      const dstAlreadyDeposited =
                        typeof r.dstDepositId === 'string' && r.dstDepositId.length > 0;
                      const issuedLabel = formatIssuedShort(r.issuedAt);

                      return (
                        <TouchableOpacity
                          key={r.id}
                          onPress={() => toggleSelectReceipt(r.id)}
                          style={[
                            styles.orItem,
                            { backgroundColor: inputBg, borderColor: colors.neutral[200] },
                            isChecked && {
                              backgroundColor: isDark ? 'rgba(16,185,129,0.14)' : '#F0FDF4',
                              borderColor: isDark ? 'rgba(16,185,129,0.35)' : '#BBF7D0',
                            },
                          ]}
                        >
                          <View
                            style={[
                              styles.checkbox,
                              { borderColor: colors.neutral[400], backgroundColor: inputBg },
                              isChecked && { backgroundColor: colors.brand.primary, borderColor: colors.brand.primary },
                            ]}
                          >
                            {isChecked && <Lucide name="check" size={13} color="#fff" />}
                          </View>
                          <View style={{ flex: 1, marginLeft: 8, minWidth: 0 }}>
                            <View style={styles.orNumRow}>
                              <Text style={[styles.orNum, { color: colors.text }]}>OR #{r.officialReceiptNumber}</Text>
                              {remDst > 0 && remOther > 0 && (
                                <View style={styles.dstTag}>
                                  <Text style={styles.dstTagText}>DST {formatPeso(remDst)}</Text>
                                </View>
                              )}
                              {otherAlreadyDeposited && remDst > 0 && (
                                <View style={styles.partialTag}>
                                  <Text style={styles.partialTagText}>DST only</Text>
                                </View>
                              )}
                              {dstAlreadyDeposited && remOther > 0 && (
                                <View style={styles.partialTag}>
                                  <Text style={styles.partialTagText}>Other only</Text>
                                </View>
                              )}
                            </View>
                            <Text style={[styles.orPayor, { color: colors.textMuted }]} numberOfLines={1}>
                              {r.payorName} • {r.paymentMethod}{issuedLabel.length > 0 ? ` • ${issuedLabel}` : ''}
                            </Text>
                          </View>
                          <Text
                            style={[
                              styles.orAmount,
                              { color: displayAmount > 0 ? colors.text : colors.textMuted },
                            ]}
                          >
                            {formatPeso(displayAmount)}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                </View>
              )}
            </View>

            {/* Deposit Type Selector (Other Fees | DST | Both) */}
            {(separation.hasOtherCollections || separation.hasDst) && (
              <View style={styles.formGroup}>
                <Text style={[styles.label, { color: colors.neutral[700] }]}>Deposit Type</Text>
                <View style={styles.modeRow}>
                  <TouchableOpacity
                    disabled={!separation.hasOtherCollections}
                    onPress={() => setDepositMode('other')}
                    style={[
                      styles.modeBtn,
                      {
                        borderColor: depositMode === 'other' ? colors.brand.primary : colors.border,
                        backgroundColor: depositMode === 'other' ? colors.brand.indigoLight : inputBg,
                        opacity: separation.hasOtherCollections ? 1 : 0.45,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.modeBtnTitle,
                        { color: depositMode === 'other' ? colors.brand.primary : colors.text },
                      ]}
                    >
                      Other Fees
                    </Text>
                    <Text style={[styles.modeBtnAmt, { color: colors.textMuted }]}>
                      {formatPeso(separation.otherTotal)}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    disabled={!separation.hasDst}
                    onPress={() => setDepositMode('dst')}
                    style={[
                      styles.modeBtn,
                      {
                        borderColor: depositMode === 'dst' ? '#7C3AED' : colors.border,
                        backgroundColor: depositMode === 'dst' ? '#EDE9FE' : inputBg,
                        opacity: separation.hasDst ? 1 : 0.45,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.modeBtnTitle,
                        { color: depositMode === 'dst' ? '#6D28D9' : colors.text },
                      ]}
                    >
                      DST
                    </Text>
                    <Text style={[styles.modeBtnAmt, { color: colors.textMuted }]}>
                      {formatPeso(separation.dstTotal)}
                    </Text>
                  </TouchableOpacity>

                  {separation.requiresSeparation && (
                    <TouchableOpacity
                      onPress={() => setDepositMode('both')}
                      style={[
                        styles.modeBtn,
                        {
                          borderColor: depositMode === 'both' ? colors.brand.primary : colors.border,
                          backgroundColor: depositMode === 'both' ? colors.brand.indigoLight : inputBg,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.modeBtnTitle,
                          { color: depositMode === 'both' ? colors.brand.primary : colors.text },
                        ]}
                      >
                        Both
                      </Text>
                      <Text style={[styles.modeBtnAmt, { color: colors.textMuted }]}>
                        2 slips
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
                {depositMode === 'both' && (
                  <Text style={[styles.hintLine, { color: colors.textMuted }]}>
                    Separate slips per NTC MO 007-07-2026.
                  </Text>
                )}
              </View>
            )}

            {/* Other Fees Slip & Account */}
            {(depositMode === 'other' || depositMode === 'both') && (
              <View
                style={[
                  depositMode === 'both' ? styles.legCard : styles.plainBlock,
                  depositMode === 'both' && { backgroundColor: cardSurface, borderColor: colors.border },
                ]}
              >
                {depositMode === 'both' && (
                  <View style={styles.legHeader}>
                    <Text style={[styles.legTitle, { color: colors.text }]}>Other Fees</Text>
                    <Text style={[styles.legAmount, { color: colors.text }]}>{formatPeso(separation.otherTotal)}</Text>
                  </View>
                )}

                <View style={styles.formGroup}>
                  <Text style={[styles.label, { color: colors.neutral[700] }]}>Deposit Slip # *</Text>
                  <TextInput
                    style={[styles.input, { borderColor: colors.neutral[300], color: colors.text, backgroundColor: inputBg }]}
                    placeholder="LBP-DEP-2026-001"
                    placeholderTextColor={colors.neutral[400]}
                    value={depositSlipNumber}
                    onChangeText={setDepositSlipNumber}
                  />
                </View>

                <View style={depositMode === 'both' ? undefined : styles.formGroup}>
                  <Text style={[styles.label, { color: colors.neutral[700] }]}>Depository Account *</Text>
                  {activeOtherAccounts.length === 0 ? (
                    <Text style={[styles.missingAccountText, { color: colors.semantic.error }]}>
                      Add an active depository account first.
                    </Text>
                  ) : (
                    <View style={styles.accountSelector}>
                      {activeOtherAccounts.map((acc) => {
                        const isSelected = bankAccountId === acc.id;
                        return (
                          <TouchableOpacity
                            key={acc.id}
                            onPress={() => setBankAccountId(acc.id)}
                            style={[
                              styles.accountCard,
                              { borderColor: colors.neutral[200], backgroundColor: inputBg },
                              isSelected && { borderColor: colors.brand.primary, backgroundColor: colors.brand.indigoLight },
                            ]}
                          >
                            <View style={{ flex: 1 }}>
                              <Text style={[styles.accountName, { color: colors.text }, isSelected && { color: colors.brand.primary }]}>
                                {acc.bankName} - {acc.accountName}
                              </Text>
                              <Text style={[styles.accountMeta, { color: colors.textMuted }]}>
                                {acc.accountNumber} • {acc.fundCluster}
                              </Text>
                            </View>
                            {isSelected && <Lucide name="check-circle" size={18} color={colors.brand.primary} />}
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  )}
                </View>
              </View>
            )}

            {/* DST Slip & Account */}
            {(depositMode === 'dst' || depositMode === 'both') && (
              <View
                style={[
                  depositMode === 'both' ? styles.legCard : styles.plainBlock,
                  depositMode === 'both' && { backgroundColor: cardSurface, borderColor: '#C4B5FD' },
                ]}
              >
                {depositMode === 'both' && (
                  <View style={styles.legHeader}>
                    <Text style={[styles.legTitle, { color: '#6D28D9' }]}>DST</Text>
                    <Text style={[styles.legAmount, { color: '#6D28D9' }]}>{formatPeso(separation.dstTotal)}</Text>
                  </View>
                )}

                <View style={styles.formGroup}>
                  <Text style={[styles.label, { color: colors.neutral[700] }]}>DST Slip # *</Text>
                  <TextInput
                    style={[styles.input, { borderColor: colors.neutral[300], color: colors.text, backgroundColor: inputBg }]}
                    placeholder="LBP-DST-2026-001"
                    placeholderTextColor={colors.neutral[400]}
                    value={dstDepositSlipNumber}
                    onChangeText={setDstDepositSlipNumber}
                  />
                </View>

                <View style={depositMode === 'both' ? undefined : styles.formGroup}>
                  <Text style={[styles.label, { color: colors.neutral[700] }]}>DST Account *</Text>
                  {activeDstAccounts.length === 0 ? (
                    <Text style={[styles.missingAccountText, { color: colors.semantic.error }]}>
                      Add an active DST account (BTr-BIR-Doc Stamp / 3402-2829-15) first.
                    </Text>
                  ) : (
                    <View style={styles.accountSelector}>
                      {activeDstAccounts.map((acc) => {
                        const isSelected = dstBankAccountId === acc.id;
                        return (
                          <TouchableOpacity
                            key={acc.id}
                            onPress={() => setDstBankAccountId(acc.id)}
                            style={[
                              styles.accountCard,
                              { borderColor: colors.neutral[200], backgroundColor: inputBg },
                              isSelected && { borderColor: '#7C3AED', backgroundColor: '#EDE9FE' },
                            ]}
                          >
                            <View style={{ flex: 1 }}>
                              <Text style={[styles.accountName, { color: colors.text }, isSelected && { color: '#6D28D9' }]}>
                                {acc.bankName} - {acc.accountName}
                              </Text>
                              <Text style={[styles.accountMeta, { color: colors.textMuted }]}>
                                {acc.accountNumber} • {acc.fundCluster}
                              </Text>
                            </View>
                            {isSelected && <Lucide name="check-circle" size={18} color="#7C3AED" />}
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  )}
                </View>
              </View>
            )}

            {/* Compact Totals Summary */}
            <View style={[styles.summaryCard, { borderColor: colors.border, backgroundColor: cardSurface }]}>
              <View style={styles.summaryRow}>
                <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>Cash</Text>
                <Text style={[styles.summaryVal, { color: colors.text }]}>{formatPeso(activeCash)}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>Check</Text>
                <Text style={[styles.summaryVal, { color: colors.text }]}>{formatPeso(activeCheck)}</Text>
              </View>
              <View style={[styles.summaryRow, styles.totalSummaryRow, { borderTopColor: colors.border }]}>
                <Text style={[styles.totalSummaryLabel, { color: colors.text }]}>Total</Text>
                <Text style={[styles.totalSummaryVal, { color: colors.semantic.successText }]}>
                  {formatPeso(activeTotal)}
                </Text>
              </View>
            </View>

            {/* Remarks */}
            <View style={styles.formGroup}>
              <Text style={[styles.label, { color: colors.neutral[700] }]}>Remarks</Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    height: 54,
                    textAlignVertical: 'top',
                    borderColor: colors.neutral[300],
                    color: colors.text,
                    backgroundColor: inputBg,
                  },
                ]}
                multiline
                placeholder="Optional note"
                placeholderTextColor={colors.neutral[400]}
                value={remarks}
                onChangeText={setRemarks}
              />
            </View>
          </ScrollView>

          <View style={[styles.footer, { borderTopColor: colors.border }]}>
            <TouchableOpacity onPress={onClose} style={[styles.cancelBtn, { backgroundColor: colors.neutral[100] }]}>
              <Text style={[styles.cancelBtnText, { color: colors.neutral[700] }]}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => void handleSubmit()}
              disabled={isSubmitting || selectedReceipts.length === 0 || activeTotal <= 0}
              style={[
                styles.submitBtn,
                { backgroundColor: colors.brand.primary },
                (isSubmitting || selectedReceipts.length === 0 || activeTotal <= 0) && { opacity: 0.65 },
              ]}
            >
              {isSubmitting ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <Lucide name="check" size={16} color="#fff" />
                  <Text style={styles.submitBtnText}>
                    {depositMode === 'both' ? 'Confirm 2 Deposits' : 'Confirm Deposit'}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  container: {
    borderRadius: 12,
    borderWidth: 1,
    width: '100%',
    maxWidth: 640,
    maxHeight: '92%',
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  iconBox: {
    width: 32,
    height: 32,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
  },
  closeBtn: {
    padding: 4,
  },
  body: {
    flexShrink: 1,
  },
  bodyContent: {
    padding: 16,
    gap: 12,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    borderRadius: 8,
    padding: 10,
  },
  errorText: {
    fontSize: 12,
    flex: 1,
  },
  formGroup: {
    marginBottom: 10,
  },
  plainBlock: {
    gap: 2,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
  },
  sectionBlock: {
    borderTopWidth: 1,
    paddingTop: 12,
    gap: 8,
  },
  orHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  selectAllBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  selectAllBtnText: {
    fontSize: 11,
    fontWeight: '600',
  },
  rangeChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  rangeChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
  },
  rangeChipText: {
    fontSize: 11,
    fontWeight: '600',
  },
  customRangeBox: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    gap: 8,
  },
  rangeRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  timeField: {
    width: 96,
  },
  emptyOrBox: {
    padding: 14,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
  },
  emptyOrText: {
    fontSize: 12,
  },
  orListFrame: {
    borderWidth: 1,
    borderRadius: 8,
    overflow: 'hidden',
  },
  orListScroll: {
    maxHeight: 200,
  },
  orListContent: {
    padding: 6,
    gap: 6,
  },
  orItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 8,
    borderRadius: 6,
    borderWidth: 1,
  },
  checkbox: {
    width: 19,
    height: 19,
    borderRadius: 4,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  orNumRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  orNum: {
    fontSize: 12,
    fontWeight: '700',
  },
  dstTag: {
    backgroundColor: '#EDE9FE',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
  },
  dstTagText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#6D28D9',
  },
  partialTag: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
  },
  partialTagText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#92400E',
  },
  orPayor: {
    fontSize: 11,
    marginTop: 1,
  },
  orAmount: {
    fontSize: 12,
    fontWeight: '700',
    marginLeft: 8,
  },
  modeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  modeBtn: {
    flex: 1,
    borderWidth: 1.5,
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
    alignItems: 'center',
  },
  modeBtnTitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  modeBtnAmt: {
    fontSize: 11,
    marginTop: 1,
  },
  hintLine: {
    fontSize: 11,
    marginTop: 6,
  },
  legCard: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
  },
  legHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  legTitle: {
    fontSize: 13,
    fontWeight: '800',
  },
  legAmount: {
    fontSize: 14,
    fontWeight: '800',
  },
  accountSelector: {
    gap: 8,
  },
  accountCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  accountName: {
    fontSize: 13,
    fontWeight: '700',
  },
  accountMeta: {
    fontSize: 11,
    marginTop: 2,
  },
  missingAccountText: {
    fontSize: 12,
    fontWeight: '600',
    paddingVertical: 4,
  },
  summaryCard: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 5,
  },
  summaryLabel: {
    fontSize: 12,
  },
  summaryVal: {
    fontSize: 12,
    fontWeight: '600',
  },
  totalSummaryRow: {
    borderTopWidth: 1,
    paddingTop: 7,
    marginTop: 3,
    marginBottom: 0,
  },
  totalSummaryLabel: {
    fontSize: 13,
    fontWeight: '800',
  },
  totalSummaryVal: {
    fontSize: 15,
    fontWeight: '800',
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
  },
  cancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 6,
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 6,
  },
  submitBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#fff',
  },
});
