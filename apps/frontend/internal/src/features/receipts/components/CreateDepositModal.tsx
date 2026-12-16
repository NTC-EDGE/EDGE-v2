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

  const [depositSlipNumber, setDepositSlipNumber] = useState('');
  const [bankAccountId, setBankAccountId] = useState('');
  const [dstDepositSlipNumber, setDstDepositSlipNumber] = useState('');
  const [dstBankAccountId, setDstBankAccountId] = useState('');
  const [depositDate, setDepositDate] = useState(new Date().toISOString().substring(0, 10));
  const [selectedReceiptIds, setSelectedReceiptIds] = useState<string[]>([]);
  const [remarks, setRemarks] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setDepositSlipNumber('');
    setDstDepositSlipNumber('');
    setRemarks('');
    setDepositDate(new Date().toISOString().substring(0, 10));
    setSelectedReceiptIds(undepositedReceipts.map((r) => r.id));
    setBankAccountId(activeOtherAccounts[0]?.id ?? activeBankAccounts[0]?.id ?? '');
    setDstBankAccountId(activeDstAccounts[0]?.id ?? '');
    setErrorMsg(null);
  }, [visible, undepositedReceipts, activeOtherAccounts, activeDstAccounts, activeBankAccounts]);

  const allOrSeparation = useMemo(
    () => computeReceiptsDepositSeparation(undepositedReceipts),
    [undepositedReceipts]
  );

  const selectedReceipts = useMemo(
    () => undepositedReceipts.filter((r) => selectedReceiptIds.includes(r.id)),
    [undepositedReceipts, selectedReceiptIds]
  );

  const separation = useMemo(
    () => computeReceiptsDepositSeparation(selectedReceipts),
    [selectedReceipts]
  );

  const isDstOnlyBatch = !separation.requiresSeparation && separation.hasDst && !separation.hasOtherCollections;

  // Keep single-mode bank account synced with matching active accounts
  useEffect(() => {
    if (!visible) return;
    if (separation.requiresSeparation) {
      if (!activeOtherAccounts.some((acc) => acc.id === bankAccountId)) {
        setBankAccountId(activeOtherAccounts[0]?.id ?? '');
      }
      if (!activeDstAccounts.some((acc) => acc.id === dstBankAccountId)) {
        setDstBankAccountId(activeDstAccounts[0]?.id ?? '');
      }
      return;
    }

    const matchingAccounts = isDstOnlyBatch ? activeDstAccounts : activeOtherAccounts;
    if (!matchingAccounts.some((acc) => acc.id === bankAccountId)) {
      setBankAccountId(matchingAccounts[0]?.id ?? '');
    }
  }, [visible, separation.requiresSeparation, isDstOnlyBatch, activeOtherAccounts, activeDstAccounts, bankAccountId, dstBankAccountId]);

  const totalCash = separation.otherCash + separation.dstCash;
  const totalChecks = separation.otherCheck + separation.dstCheck;
  const totalDepositAmount = separation.otherTotal + separation.dstTotal;

  const toggleSelectReceipt = (id: string) => {
    if (selectedReceiptIds.includes(id)) {
      setSelectedReceiptIds(selectedReceiptIds.filter((i) => i !== id));
    } else {
      setSelectedReceiptIds([...selectedReceiptIds, id]);
    }
  };

  const handleSelectAll = () => {
    if (selectedReceiptIds.length === undepositedReceipts.length) {
      setSelectedReceiptIds([]);
    } else {
      setSelectedReceiptIds(undepositedReceipts.map((r) => r.id));
    }
  };

  const handleSubmit = async () => {
    const effectiveTenantId = resolveEffectiveTenantId(tenantId) ?? tenantId.trim();
    if (effectiveTenantId.length === 0) {
      setErrorMsg('Unable to resolve regional office tenant. Please reload and try again.');
      return;
    }
    if (selectedReceiptIds.length === 0) {
      setErrorMsg('Select at least one official receipt to include in this deposit.');
      return;
    }

    const isoDate = new Date(depositDate).toISOString();

    if (separation.requiresSeparation) {
      if (!depositSlipNumber.trim()) {
        setErrorMsg('Deposit slip number for Other Collections is required.');
        return;
      }
      if (!bankAccountId) {
        setErrorMsg('Select an active Other Collections depository bank account.');
        return;
      }
      if (!dstDepositSlipNumber.trim()) {
        setErrorMsg('Deposit slip number for Documentary Stamp Tax (DST) is required.');
        return;
      }
      if (!dstBankAccountId) {
        setErrorMsg('Select an active DST depository bank account (e.g. BTr-BIR-Doc Stamp / 3402-2829-15).');
        return;
      }
      if (depositSlipNumber.trim().toLowerCase() === dstDepositSlipNumber.trim().toLowerCase()) {
        setErrorMsg('Per NTC MO No. 007-07-2026, DST and Other Collections require separate deposit slip numbers.');
        return;
      }
      if (bankAccountId === dstBankAccountId) {
        setErrorMsg('Per NTC MO No. 007-07-2026, DST and Other Collections require separate depository bank accounts.');
        return;
      }

      setIsSubmitting(true);
      setErrorMsg(null);

      const [, err] = await receiptService.createSeparatedBankDeposit({
        tenantId: effectiveTenantId,
        depositDate: isoDate,
        officialReceiptIds: selectedReceiptIds,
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

      toast.success('Separated deposits recorded for Other Collections and DST.');
      await onSuccess();
      onClose();
      return;
    }

    if (!depositSlipNumber.trim()) {
      setErrorMsg('Deposit slip number is required.');
      return;
    }
    if (!bankAccountId) {
      setErrorMsg(
        isDstOnlyBatch
          ? 'Select an active DST depository bank account.'
          : 'Select an active depository bank account.'
      );
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);

    const [, err] = await receiptService.createBankDeposit({
      tenantId: effectiveTenantId,
      depositSlipNumber: depositSlipNumber.trim(),
      bankAccountId,
      depositDate: isoDate,
      cashAmount: isDstOnlyBatch ? separation.dstCash : separation.otherCash,
      checkAmount: isDstOnlyBatch ? separation.dstCheck : separation.otherCheck,
      officialReceiptIds: selectedReceiptIds,
      remarks: remarks.trim().length > 0 ? remarks.trim() : null,
    });

    setIsSubmitting(false);

    if (err !== null) {
      setErrorMsg(err);
      return;
    }

    toast.success('Bank deposit recorded.');
    await onSuccess();
    onClose();
  };

  const inputBg = isDark ? colors.neutral[100] : '#FFFFFF';
  const cardSurface = isDark ? colors.neutral[50] : '#F8FAFC';
  const singleMatchingAccounts = isDstOnlyBatch ? activeDstAccounts : activeOtherAccounts;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={[styles.container, { backgroundColor: colors.cardBg, borderColor: colors.border }]}>
          <View style={[styles.header, { borderBottomColor: colors.border }]}>
            <View style={styles.titleRow}>
              <View style={[styles.iconBox, { backgroundColor: colors.brand.indigoLight }]}>
                <Lucide name="dollar-sign" size={20} color={colors.brand.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.title, { color: colors.text }]}>Create Bank Deposit</Text>
                <Text style={[styles.subtitle, { color: colors.textMuted }]}>
                  Record validated depository bank slip for selected Official Receipts
                </Text>
              </View>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Lucide name="x" size={20} color={colors.neutral[700]} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.body} showsVerticalScrollIndicator={false}>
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

            {/* Undeposited OR Selection */}
            <View style={[styles.orSection, { borderTopColor: colors.border }]}>
              <View style={styles.orHeader}>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>
                  Official Receipts ({selectedReceiptIds.length}/{undepositedReceipts.length})
                </Text>
                <TouchableOpacity onPress={handleSelectAll} style={[styles.selectAllBtn, { backgroundColor: colors.neutral[100] }]}>
                  <Text style={[styles.selectAllBtnText, { color: colors.neutral[700] }]}>
                    {selectedReceiptIds.length === undepositedReceipts.length ? 'Deselect All' : 'Select All'}
                  </Text>
                </TouchableOpacity>
              </View>

              {undepositedReceipts.length === 0 ? (
                <View style={[styles.emptyOrBox, { backgroundColor: cardSurface }]}>
                  <Text style={[styles.emptyOrText, { color: colors.textMuted }]}>
                    No undeposited official receipts pending remittance.
                  </Text>
                </View>
              ) : (
                <View style={[styles.orList, { borderColor: colors.neutral[200] }]}>
                  {undepositedReceipts.map((r) => {
                    const isChecked = selectedReceiptIds.includes(r.id);
                    const orDst = allOrSeparation.receiptDstAmounts[r.id] ?? 0;
                    return (
                      <TouchableOpacity
                        key={r.id}
                        onPress={() => toggleSelectReceipt(r.id)}
                        style={[
                          styles.orItem,
                          { backgroundColor: inputBg },
                          isChecked && { backgroundColor: isDark ? 'rgba(16,185,129,0.14)' : '#F0FDF4' },
                        ]}
                      >
                        <View
                          style={[
                            styles.checkbox,
                            { borderColor: colors.neutral[400], backgroundColor: inputBg },
                            isChecked && { backgroundColor: colors.brand.primary, borderColor: colors.brand.primary },
                          ]}
                        >
                          {isChecked && <Lucide name="check" size={14} color="#fff" />}
                        </View>
                        <View style={{ flex: 1, marginLeft: 8 }}>
                          <View style={styles.orNumRow}>
                            <Text style={[styles.orNum, { color: colors.text }]}>OR #{r.officialReceiptNumber}</Text>
                            {orDst > 0 && (
                              <View style={styles.dstTag}>
                                <Text style={styles.dstTagText}>DST {formatPeso(orDst)}</Text>
                              </View>
                            )}
                          </View>
                          <Text style={[styles.orPayor, { color: colors.textMuted }]} numberOfLines={1}>
                            {r.payorName} ({r.paymentMethod})
                          </Text>
                        </View>
                        <Text style={[styles.orAmount, { color: colors.text }]}>{formatPeso(r.amount ?? 0)}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </View>

            {/* NTC MO No. 007-07-2026 Separated Deposit Detection */}
            {separation.requiresSeparation ? (
              <View style={styles.separatedWrapper}>
                <View style={styles.mcBanner}>
                  <Lucide name="shield" size={16} color="#5B21B6" />
                  <Text style={styles.mcBannerText}>
                    NTC MO No. 007-07-2026: DST and other collections must be deposited separately.
                  </Text>
                </View>

                {/* Leg 1: Other Collections */}
                <View style={[styles.legCard, { backgroundColor: cardSurface, borderColor: colors.border }]}>
                  <View style={styles.legHeader}>
                    <View style={[styles.legPill, { backgroundColor: '#DBEAFE' }]}>
                      <Text style={[styles.legPillText, { color: '#1D4ED8' }]}>OTHER COLLECTIONS</Text>
                    </View>
                    <Text style={[styles.legAmount, { color: colors.text }]}>{formatPeso(separation.otherTotal)}</Text>
                  </View>
                  <Text style={[styles.legBreakdown, { color: colors.textMuted }]}>
                    Cash: {formatPeso(separation.otherCash)} | Check: {formatPeso(separation.otherCheck)}
                    {separation.sufTotal > 0 ? ` | SUF: ${formatPeso(separation.sufTotal)}` : ''}
                    {separation.uplrfTotal > 0 ? ` | UPLRF: ${formatPeso(separation.uplrfTotal)}` : ''}
                  </Text>

                  <View style={styles.formGroup}>
                    <Text style={[styles.label, { color: colors.neutral[700] }]}>Other Collections Deposit Slip # *</Text>
                    <TextInput
                      style={[styles.input, { borderColor: colors.neutral[300], color: colors.text, backgroundColor: inputBg }]}
                      placeholder="LBP-NGAs-2026-001"
                      placeholderTextColor={colors.neutral[400]}
                      value={depositSlipNumber}
                      onChangeText={setDepositSlipNumber}
                    />
                  </View>

                  <Text style={[styles.label, { color: colors.neutral[700] }]}>Other Collections Depository Account *</Text>
                  {activeOtherAccounts.length === 0 ? (
                    <Text style={[styles.missingAccountText, { color: colors.semantic.error }]}>
                      Add an active Regular Agency / Other Collections depository account first.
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
                                Acct #{acc.accountNumber} | {acc.fundCluster}
                              </Text>
                            </View>
                            {isSelected && <Lucide name="check-circle" size={18} color={colors.brand.primary} />}
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  )}
                </View>

                {/* Leg 2: Documentary Stamp Tax (DST) */}
                <View style={[styles.legCard, { backgroundColor: cardSurface, borderColor: '#C4B5FD' }]}>
                  <View style={styles.legHeader}>
                    <View style={[styles.legPill, { backgroundColor: '#EDE9FE' }]}>
                      <Text style={[styles.legPillText, { color: '#6D28D9' }]}>DOCUMENTARY STAMP TAX (DST)</Text>
                    </View>
                    <Text style={[styles.legAmount, { color: '#6D28D9' }]}>{formatPeso(separation.dstTotal)}</Text>
                  </View>
                  <Text style={[styles.legBreakdown, { color: colors.textMuted }]}>
                    Cash: {formatPeso(separation.dstCash)} | Check: {formatPeso(separation.dstCheck)} | BTr-BIR-Doc Stamp (3402-2829-15)
                  </Text>

                  <View style={styles.formGroup}>
                    <Text style={[styles.label, { color: colors.neutral[700] }]}>DST Deposit Slip # *</Text>
                    <TextInput
                      style={[styles.input, { borderColor: colors.neutral[300], color: colors.text, backgroundColor: inputBg }]}
                      placeholder="LBP-DST-2026-001"
                      placeholderTextColor={colors.neutral[400]}
                      value={dstDepositSlipNumber}
                      onChangeText={setDstDepositSlipNumber}
                    />
                  </View>

                  <Text style={[styles.label, { color: colors.neutral[700] }]}>DST Depository Account *</Text>
                  {activeDstAccounts.length === 0 ? (
                    <Text style={[styles.missingAccountText, { color: colors.semantic.error }]}>
                      Add an active DST depository account (BTr-BIR-Doc Stamp / 3402-2829-15) under Depository Accounts first.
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
                                Acct #{acc.accountNumber} | {acc.fundCluster}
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
            ) : (
              <>
                <View style={styles.formGroup}>
                  <Text style={[styles.label, { color: colors.neutral[700] }]}>Deposit Slip Number *</Text>
                  <TextInput
                    style={[styles.input, { borderColor: colors.neutral[300], color: colors.text, backgroundColor: inputBg }]}
                    placeholder="LBP-DEP-2026-001"
                    placeholderTextColor={colors.neutral[400]}
                    value={depositSlipNumber}
                    onChangeText={setDepositSlipNumber}
                  />
                </View>

                <View style={styles.formGroup}>
                  <Text style={[styles.label, { color: colors.neutral[700] }]}>
                    {isDstOnlyBatch
                      ? 'DST Depository Bank Account *'
                      : 'Depository Bank Account *'}
                  </Text>
                  {singleMatchingAccounts.length === 0 ? (
                    <Text style={[styles.missingAccountText, { color: colors.semantic.error }]}>
                      {isDstOnlyBatch
                        ? 'Add an active DST depository account (BTr-BIR-Doc Stamp / 3402-2829-15) under Depository Accounts first.'
                        : 'Add an active depository bank account under Depository Accounts first.'}
                    </Text>
                  ) : (
                    <View style={styles.accountSelector}>
                      {singleMatchingAccounts.map((acc) => {
                        const isSelected = bankAccountId === acc.id;
                        return (
                          <TouchableOpacity
                            key={acc.id}
                            onPress={() => setBankAccountId(acc.id)}
                            style={[
                              styles.accountCard,
                              { borderColor: colors.neutral[200], backgroundColor: cardSurface },
                              isSelected && { borderColor: colors.brand.primary, backgroundColor: colors.brand.indigoLight },
                            ]}
                          >
                            <View style={{ flex: 1 }}>
                              <Text style={[styles.accountName, { color: colors.text }, isSelected && { color: colors.brand.primary }]}>
                                {acc.bankName} - {acc.accountName}
                              </Text>
                              <Text style={[styles.accountMeta, { color: colors.textMuted }]}>
                                Acct #{acc.accountNumber} | {acc.fundCluster}
                              </Text>
                            </View>
                            {isSelected && <Lucide name="check-circle" size={18} color={colors.brand.primary} />}
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  )}
                </View>
              </>
            )}

            {/* Remittance Totals Summary */}
            <View style={[styles.summaryCard, { borderColor: colors.border, backgroundColor: cardSurface }]}>
              <View style={styles.summaryRow}>
                <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>Cash Collections:</Text>
                <Text style={[styles.summaryVal, { color: colors.text }]}>{formatPeso(totalCash)}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>Check Collections:</Text>
                <Text style={[styles.summaryVal, { color: colors.text }]}>{formatPeso(totalChecks)}</Text>
              </View>
              <View style={[styles.summaryRow, styles.totalSummaryRow, { borderTopColor: colors.neutral[300] }]}>
                <Text style={[styles.totalSummaryLabel, { color: colors.text }]}>
                  {separation.requiresSeparation ? 'COMBINED REMITTANCE (2 SLIPS):' : 'TOTAL DEPOSIT AMOUNT:'}
                </Text>
                <Text style={[styles.totalSummaryVal, { color: colors.semantic.successText }]}>
                  {formatPeso(totalDepositAmount)}
                </Text>
              </View>
            </View>

            <View style={styles.formGroup}>
              <Text style={[styles.label, { color: colors.neutral[700] }]}>Remarks</Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    height: 56,
                    textAlignVertical: 'top',
                    borderColor: colors.neutral[300],
                    color: colors.text,
                    backgroundColor: inputBg,
                  },
                ]}
                multiline
                placeholder="Optional bank teller or validation note"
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
              disabled={isSubmitting || selectedReceiptIds.length === 0}
              style={[
                styles.submitBtn,
                { backgroundColor: colors.brand.primary },
                (isSubmitting || selectedReceiptIds.length === 0) && { opacity: 0.7 },
              ]}
            >
              {isSubmitting ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <Lucide name="check" size={16} color="#fff" />
                  <Text style={styles.submitBtnText}>
                    {separation.requiresSeparation ? 'Confirm Separated Deposits' : 'Confirm Deposit'}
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
    maxWidth: 680,
    maxHeight: '92%',
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderBottomWidth: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  iconBox: {
    width: 36,
    height: 36,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 12,
  },
  closeBtn: {
    padding: 4,
  },
  body: {
    padding: 16,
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
    marginBottom: 14,
  },
  errorText: {
    fontSize: 12,
    flex: 1,
  },
  formGroup: {
    marginBottom: 12,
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
    paddingVertical: 6,
  },
  orSection: {
    marginBottom: 14,
    borderTopWidth: 1,
    paddingTop: 14,
  },
  orHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  selectAllBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 4,
  },
  selectAllBtnText: {
    fontSize: 11,
    fontWeight: '600',
  },
  emptyOrBox: {
    padding: 16,
    borderRadius: 8,
    alignItems: 'center',
  },
  emptyOrText: {
    fontSize: 12,
  },
  orList: {
    maxHeight: 165,
    borderWidth: 1,
    borderRadius: 8,
    padding: 4,
  },
  orItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 8,
    borderRadius: 4,
    marginBottom: 4,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 4,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  orNumRow: {
    flexDirection: 'row',
    alignItems: 'center',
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
  orPayor: {
    fontSize: 11,
  },
  orAmount: {
    fontSize: 12,
    fontWeight: '700',
  },
  separatedWrapper: {
    gap: 12,
    marginBottom: 14,
  },
  mcBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F5F3FF',
    borderWidth: 1,
    borderColor: '#C4B5FD',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  mcBannerText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#5B21B6',
    flex: 1,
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
    marginBottom: 4,
  },
  legPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
  },
  legPillText: {
    fontSize: 10,
    fontWeight: '800',
  },
  legAmount: {
    fontSize: 15,
    fontWeight: '800',
  },
  legBreakdown: {
    fontSize: 11,
    marginBottom: 10,
  },
  summaryCard: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    marginBottom: 14,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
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
    paddingTop: 8,
    marginTop: 4,
    marginBottom: 0,
  },
  totalSummaryLabel: {
    fontSize: 12,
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
    padding: 16,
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
