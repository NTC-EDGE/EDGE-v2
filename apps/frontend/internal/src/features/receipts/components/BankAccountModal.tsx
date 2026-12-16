import React, { useState, useEffect } from 'react';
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
import { Icon as Lucide, useTheme, toast } from '@edge/ui';
import {
  receiptService,
  AgencyBankAccountDto,
  resolveEffectiveTenantId,
  NGCDS_BUCKET_META,
} from '@edge/api';
import { bankAccountSchema } from '../schemas/receiptSchemas';

interface FundClusterPreset {
  label: string;
  fundCluster: string;
  suggestedAccountName: string;
  suggestedAccountNumber: string;
}

const FUND_CLUSTER_PRESETS: ReadonlyArray<FundClusterPreset> = [
  {
    label: 'Regular Agency Fund (Other Fees)',
    fundCluster: '01 - Regular Agency Fund',
    suggestedAccountName: NGCDS_BUCKET_META.OTHER_FEES.btrClearingAccount,
    suggestedAccountNumber: NGCDS_BUCKET_META.OTHER_FEES.lbpAccountNumber,
  },
  {
    label: 'DST (BTr-BIR-Doc Stamp)',
    fundCluster: 'DST - Documentary Stamp Tax',
    suggestedAccountName: NGCDS_BUCKET_META.DST.btrClearingAccount,
    suggestedAccountNumber: NGCDS_BUCKET_META.DST.lbpAccountNumber,
  },
  {
    label: 'SUF (BTr-NTC DICT-SAGF)',
    fundCluster: 'SAGF - Spectrum Users Fee',
    suggestedAccountName: NGCDS_BUCKET_META.SUF.btrClearingAccount,
    suggestedAccountNumber: NGCDS_BUCKET_META.SUF.lbpAccountNumber,
  },
  {
    label: 'UPLRF (Trust Receipts)',
    fundCluster: '07 - Trust Receipts (UPLRF)',
    suggestedAccountName: NGCDS_BUCKET_META.UPLRF.btrClearingAccount,
    suggestedAccountNumber: NGCDS_BUCKET_META.UPLRF.lbpAccountNumber,
  },
];

interface BankAccountModalProps {
  visible: boolean;
  tenantId: string;
  account: AgencyBankAccountDto | null;
  onClose: () => void;
  onSuccess: () => Promise<void> | void;
}

export function BankAccountModal({
  visible,
  tenantId,
  account,
  onClose,
  onSuccess,
}: BankAccountModalProps) {
  const { colors, isDark } = useTheme();
  const [bankName, setBankName] = useState('');
  const [accountName, setAccountName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [branch, setBranch] = useState('');
  const [fundCluster, setFundCluster] = useState('01 - Regular Agency Fund');
  const [isActive, setIsActive] = useState(true);
  const [remarks, setRemarks] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setErrorMsg(null);
    if (account !== null) {
      setBankName(account.bankName);
      setAccountName(account.accountName);
      setAccountNumber(account.accountNumber);
      setBranch(account.branch ?? '');
      setFundCluster(account.fundCluster);
      setIsActive(account.isActive);
      setRemarks(account.remarks ?? '');
    } else {
      setBankName('Land Bank of the Philippines');
      setAccountName('BTr-NGAs Fees and Charges');
      setAccountNumber('');
      setBranch('');
      setFundCluster('01 - Regular Agency Fund');
      setIsActive(true);
      setRemarks('');
    }
  }, [account, visible]);

  const applyPreset = (preset: FundClusterPreset) => {
    setFundCluster(preset.fundCluster);
    if (account === null) {
      setAccountName(preset.suggestedAccountName);
      if (accountNumber.trim().length === 0 || FUND_CLUSTER_PRESETS.some((p) => p.suggestedAccountNumber === accountNumber.trim())) {
        setAccountNumber(preset.suggestedAccountNumber);
      }
    }
  };

  const handleSubmit = async () => {
    const parsed = bankAccountSchema.safeParse({
      bankName: bankName.trim(),
      accountName: accountName.trim(),
      accountNumber: accountNumber.trim(),
      branch: branch.trim().length > 0 ? branch.trim() : undefined,
      fundCluster: fundCluster.trim(),
      isActive,
      remarks: remarks.trim().length > 0 ? remarks.trim() : undefined,
    });

    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      setErrorMsg(firstIssue !== undefined ? firstIssue.message : 'Please complete all required fields.');
      return;
    }

    const effectiveTenantId = resolveEffectiveTenantId(tenantId) ?? tenantId.trim();
    if (account === null && effectiveTenantId.length === 0) {
      setErrorMsg('Unable to resolve regional office tenant. Please reload and try again.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);

    const payload = {
      bankName: parsed.data.bankName,
      accountName: parsed.data.accountName,
      accountNumber: parsed.data.accountNumber,
      branch: parsed.data.branch ?? null,
      fundCluster: parsed.data.fundCluster,
      isActive: parsed.data.isActive,
      remarks: parsed.data.remarks ?? null,
    };

    const [, err] =
      account !== null
        ? await receiptService.updateAgencyBankAccount(account.id, {
            id: account.id,
            ...payload,
          })
        : await receiptService.createAgencyBankAccount({
            tenantId: effectiveTenantId,
            ...payload,
          });

    setIsSubmitting(false);

    if (err !== null) {
      setErrorMsg(err);
      return;
    }

    toast.success(account !== null ? 'Depository account updated.' : 'Depository account registered.');
    await onSuccess();
    onClose();
  };

  const inputBg = isDark ? colors.neutral[100] : '#FFFFFF';

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={[styles.container, { backgroundColor: colors.cardBg, borderColor: colors.border }]}>
          <View style={[styles.header, { borderBottomColor: colors.border }]}>
            <View style={styles.titleRow}>
              <View style={[styles.iconBox, { backgroundColor: colors.brand.indigoLight }]}>
                <Lucide name="credit-card" size={20} color={colors.brand.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.title, { color: colors.text }]}>
                  {account !== null ? 'Edit Depository Account' : 'Add Depository Account'}
                </Text>
                <Text style={[styles.subtitle, { color: colors.textMuted }]}>
                  Authorized Government Depositary Bank (AGDB)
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

            {/* Quick Collection Category Presets (NTC MO 007-07-2026 / BTr TC 03-2025) */}
            <View style={styles.formGroup}>
              <Text style={[styles.label, { color: colors.neutral[700] }]}>Collection Category (NTC MO 007-07-2026)</Text>
              <View style={styles.presetGrid}>
                {FUND_CLUSTER_PRESETS.map((preset) => {
                  const isSelected = fundCluster.trim().toLowerCase() === preset.fundCluster.toLowerCase();
                  return (
                    <TouchableOpacity
                      key={preset.fundCluster}
                      onPress={() => applyPreset(preset)}
                      style={[
                        styles.presetChip,
                        {
                          borderColor: isSelected ? colors.brand.primary : colors.border,
                          backgroundColor: isSelected ? colors.brand.indigoLight : inputBg,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.presetChipText,
                          { color: isSelected ? colors.brand.primary : colors.text },
                        ]}
                      >
                        {preset.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            <View style={styles.formGroup}>
              <Text style={[styles.label, { color: colors.neutral[700] }]}>Bank Name *</Text>
              <TextInput
                style={[styles.input, { borderColor: colors.neutral[300], color: colors.text, backgroundColor: inputBg }]}
                placeholder="Land Bank of the Philippines / DBP"
                placeholderTextColor={colors.neutral[400]}
                value={bankName}
                onChangeText={setBankName}
              />
            </View>

            <View style={styles.formGroup}>
              <Text style={[styles.label, { color: colors.neutral[700] }]}>Account Name *</Text>
              <TextInput
                style={[styles.input, { borderColor: colors.neutral[300], color: colors.text, backgroundColor: inputBg }]}
                placeholder="BTr-NGAs Fees and Charges / BTr-BIR-Doc Stamp"
                placeholderTextColor={colors.neutral[400]}
                value={accountName}
                onChangeText={setAccountName}
              />
            </View>

            <View style={styles.row}>
              <View style={[styles.formGroup, { flex: 1, marginRight: 8 }]}>
                <Text style={[styles.label, { color: colors.neutral[700] }]}>Account Number *</Text>
                <TextInput
                  style={[styles.input, { borderColor: colors.neutral[300], color: colors.text, backgroundColor: inputBg }]}
                  placeholder="3402-2870-11"
                  placeholderTextColor={colors.neutral[400]}
                  value={accountNumber}
                  onChangeText={setAccountNumber}
                />
              </View>
              <View style={[styles.formGroup, { flex: 1, marginLeft: 8 }]}>
                <Text style={[styles.label, { color: colors.neutral[700] }]}>Fund Cluster *</Text>
                <TextInput
                  style={[styles.input, { borderColor: colors.neutral[300], color: colors.text, backgroundColor: inputBg }]}
                  placeholder="01 - Regular Agency Fund"
                  placeholderTextColor={colors.neutral[400]}
                  value={fundCluster}
                  onChangeText={setFundCluster}
                />
              </View>
            </View>

            <View style={styles.formGroup}>
              <Text style={[styles.label, { color: colors.neutral[700] }]}>Branch</Text>
              <TextInput
                style={[styles.input, { borderColor: colors.neutral[300], color: colors.text, backgroundColor: inputBg }]}
                placeholder="Diliman Central Branch"
                placeholderTextColor={colors.neutral[400]}
                value={branch}
                onChangeText={setBranch}
              />
            </View>

            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => setIsActive((prev) => !prev)}
              style={[
                styles.switchRow,
                {
                  borderColor: isActive ? '#10B981' : colors.border,
                  backgroundColor: isActive ? (isDark ? 'rgba(16,185,129,0.12)' : '#ECFDF5') : colors.neutral[50],
                },
              ]}
            >
              <View style={{ flex: 1, paddingRight: 10 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={[styles.switchLabel, { color: colors.text }]}>Active for Remittance</Text>
                  <View
                    style={[
                      styles.activePill,
                      { backgroundColor: isActive ? '#10B981' : colors.neutral[400] },
                    ]}
                  >
                    <Text style={styles.activePillText}>{isActive ? 'ACTIVE' : 'INACTIVE'}</Text>
                  </View>
                </View>
                <Text style={[styles.switchSub, { color: colors.textMuted }]}>
                  Available when creating bank deposit slips
                </Text>
              </View>
              <View
                style={[
                  styles.toggleTrack,
                  {
                    backgroundColor: isActive ? '#10B981' : '#CBD5E1',
                    justifyContent: isActive ? 'flex-end' : 'flex-start',
                  },
                ]}
              >
                <View style={styles.toggleThumb}>
                  <Lucide name={isActive ? 'check' : 'x'} size={11} color={isActive ? '#059669' : colors.neutral[500]} />
                </View>
              </View>
            </TouchableOpacity>

            <View style={styles.formGroup}>
              <Text style={[styles.label, { color: colors.neutral[700] }]}>Remarks</Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    height: 60,
                    textAlignVertical: 'top',
                    borderColor: colors.neutral[300],
                    color: colors.text,
                    backgroundColor: inputBg,
                  },
                ]}
                multiline
                placeholder="Optional account notes or BTr reference"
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
              disabled={isSubmitting}
              style={[styles.submitBtn, { backgroundColor: colors.brand.primary }, isSubmitting && { opacity: 0.7 }]}
            >
              {isSubmitting ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <Lucide name="check" size={16} color="#fff" />
                  <Text style={styles.submitBtnText}>
                    {account !== null ? 'Save Changes' : 'Save Account'}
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
    maxWidth: 540,
    maxHeight: '90%',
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
    marginBottom: 14,
  },
  presetGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  presetChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
  },
  presetChipText: {
    fontSize: 11,
    fontWeight: '600',
  },
  row: {
    flexDirection: 'row',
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
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1.5,
    borderRadius: 10,
    padding: 12,
    marginBottom: 14,
  },
  activePill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  activePillText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  switchLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  switchSub: {
    fontSize: 11,
    marginTop: 2,
  },
  toggleTrack: {
    width: 48,
    height: 26,
    borderRadius: 13,
    padding: 3,
    flexDirection: 'row',
    alignItems: 'center',
  },
  toggleThumb: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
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
