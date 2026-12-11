import React from 'react';
import { View, Text, TextInput, TouchableOpacity, useWindowDimensions } from 'react-native';
import { Icon, DatePickerInput } from '@edge/ui';
import { NgcdsFeeBucketKey, NTC_CHECK_PAYEE_NAME, PaymentItemMode } from '@edge/api';
import {
  ModeOfPayment,
  OnlinePaymentChannel,
  ONLINE_PAYMENT_CHANNELS,
  CheckProofFile,
  NgcdsBucketPaymentRow,
} from './paymentSubmissionTypes';
import { styles } from './paymentSubmissionStyles';
import { CheckProofUploadField } from './CheckProofUploadField';

const BUCKET_MODES: PaymentItemMode[] = ['Check', 'Cash', 'Online'];

interface SingleModeDetailsProps {
  selectedMode: ModeOfPayment;
  onlineChannel: OnlinePaymentChannel;
  setOnlineChannel: (channel: OnlinePaymentChannel) => void;
  referenceNumber: string;
  setReferenceNumber: (v: string) => void;
  checkNumber: string;
  setCheckNumber: (v: string) => void;
  checkBank: string;
  setCheckBank: (v: string) => void;
  checkDate: string;
  setCheckDate: (v: string) => void;
  checkProofFile: CheckProofFile | null;
  setCheckProofFile: (file: CheckProofFile | null) => void;
  onPreviewCheckProof?: (file: CheckProofFile) => void;
  hasMultipleNgcdsBuckets?: boolean;
  ngcdsBucketRows?: NgcdsBucketPaymentRow[];
  onUpdateNgcdsBucketRow?: (bucket: NgcdsFeeBucketKey, updates: Partial<NgcdsBucketPaymentRow>) => void;
  useSeparateOnlineRefs?: boolean;
  setUseSeparateOnlineRefs?: (v: boolean) => void;
}

export function SingleModeDetails({
  selectedMode,
  onlineChannel,
  setOnlineChannel,
  referenceNumber,
  setReferenceNumber,
  checkNumber,
  setCheckNumber,
  checkBank,
  setCheckBank,
  checkDate,
  setCheckDate,
  checkProofFile,
  setCheckProofFile,
  onPreviewCheckProof,
  hasMultipleNgcdsBuckets = false,
  ngcdsBucketRows = [],
  onUpdateNgcdsBucketRow,
  useSeparateOnlineRefs = false,
  setUseSeparateOnlineRefs,
}: SingleModeDetailsProps) {
  const { width } = useWindowDimensions();
  const isCompact = width < 520;

  if (selectedMode === 'Combination') {
    return null;
  }

  if (selectedMode === 'CashierOTC') {
    return (
      <View style={styles.guideBox}>
        <Icon name="info" size={16} color="#0284C7" />
        <Text style={styles.guideText}>
          You have selected walk-in cash payment. Please present your Order of Payment (OP) to the NTC Regional Office Cashier. Submitting here registers your preferred payment method in the cashier queue.
        </Text>
      </View>
    );
  }

  if (selectedMode === 'Check') {
    if (hasMultipleNgcdsBuckets && ngcdsBucketRows.length >= 2 && onUpdateNgcdsBucketRow !== undefined) {
      const checkRows = ngcdsBucketRows.filter((r) => r.mode === 'Check');
      const cashRows = ngcdsBucketRows.filter((r) => r.mode === 'Cash');
      const summedCash = Math.round(cashRows.reduce((sum, r) => sum + r.amount, 0) * 100) / 100;

      return (
        <View style={styles.checkCardSection}>
          <View style={styles.guideBox}>
            <Icon name="info" size={15} color="#0284C7" />
            <Text style={styles.guideText}>
              Payee: {NTC_CHECK_PAYEE_NAME} • Separate check per fee type (or switch items to Cash to sum at Cashier).
            </Text>
          </View>

          {cashRows.length >= 2 && (
            <View
              style={[
                styles.allocationBanner,
                styles.allocationBannerBalanced,
              ]}
            >
              <Text style={[styles.allocationTitle, { color: '#166534' }]}>
                {checkRows.length} Separate Check{checkRows.length === 1 ? '' : 's'} + Cash ({cashRows.map((r) => r.shortLabel).join(' + ')}): ₱
                {summedCash.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </Text>
            </View>
          )}

          {ngcdsBucketRows.map((row) => {
            const currentChannel = row.onlineChannel;
            const channelMeta =
              ONLINE_PAYMENT_CHANNELS.find((ch) => ch.id === currentChannel) ??
              ONLINE_PAYMENT_CHANNELS[0];

            return (
              <View key={row.ngcdsBucket} style={styles.combinationItemCard}>
                <View style={[styles.combinationItemHeader, { justifyContent: 'space-between' }]}>
                  <View style={{ flex: 1, minWidth: 140 }}>
                    <Text style={styles.inputLabel}>{row.bucketLabel}</Text>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: '#16A34A', marginTop: 2 }}>
                      ₱{row.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </Text>
                  </View>

                  <View style={styles.modePillSelector}>
                    {BUCKET_MODES.map((mode) => {
                      const isActive = row.mode === mode;
                      return (
                        <TouchableOpacity
                          key={mode}
                          style={[
                            styles.modeSelectBtn,
                            isActive && styles.modeSelectBtnActive,
                          ]}
                          onPress={() => onUpdateNgcdsBucketRow(row.ngcdsBucket, { mode })}
                        >
                          <Text
                            style={[
                              styles.modeSelectBtnText,
                              isActive && styles.modeSelectBtnTextActive,
                            ]}
                          >
                            {mode}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {row.mode === 'Cash' && (
                  <Text style={styles.cashRowHint}>
                    Payable in cash at the NTC Cashier (no physical documentary stamps accepted).
                  </Text>
                )}

                {row.mode === 'Check' && (
                  <View style={{ gap: 6 }}>
                    <View style={[styles.subFieldsRow, isCompact && { flexDirection: 'column' }]}>
                      <TextInput
                        style={[styles.textInput, styles.compactInput, !isCompact && { flex: 1 }]}
                        placeholder="Check Number *"
                        placeholderTextColor="#94A3B8"
                        value={row.checkNumber}
                        onChangeText={(val) =>
                          onUpdateNgcdsBucketRow(row.ngcdsBucket, { checkNumber: val })
                        }
                      />
                      <TextInput
                        style={[styles.textInput, styles.compactInput, !isCompact && { flex: 1 }]}
                        placeholder="Drawee Bank *"
                        placeholderTextColor="#94A3B8"
                        value={row.checkBank}
                        onChangeText={(val) =>
                          onUpdateNgcdsBucketRow(row.ngcdsBucket, { checkBank: val })
                        }
                      />
                    </View>
                    <DatePickerInput
                      placeholder="Check Date * (YYYY-MM-DD)"
                      value={row.checkDate}
                      onChangeText={(val) =>
                        onUpdateNgcdsBucketRow(row.ngcdsBucket, { checkDate: val })
                      }
                    />
                    <CheckProofUploadField
                      compact={true}
                      required={true}
                      label={`${row.shortLabel} Check Photo`}
                      compactAttachLabel={`Upload ${row.shortLabel} Check Photo`}
                      cameraTitle={`Capture ${row.shortLabel} Check`}
                      cameraInstruction="Position physical check clearly within frame"
                      file={row.checkProofFile}
                      onFileChange={(proof) =>
                        onUpdateNgcdsBucketRow(row.ngcdsBucket, { checkProofFile: proof })
                      }
                      onPreview={onPreviewCheckProof}
                    />
                  </View>
                )}

                {row.mode === 'Online' && (
                  <View style={{ gap: 6 }}>
                    <View style={styles.channelChipRow}>
                      {ONLINE_PAYMENT_CHANNELS.map((channel) => {
                        const isChannelActive = currentChannel === channel.id;
                        return (
                          <TouchableOpacity
                            key={channel.id}
                            style={[
                              styles.channelChipCompact,
                              isChannelActive && styles.channelChipActive,
                            ]}
                            onPress={() =>
                              onUpdateNgcdsBucketRow(row.ngcdsBucket, { onlineChannel: channel.id })
                            }
                            activeOpacity={0.75}
                          >
                            <Text
                              style={[
                                styles.channelChipCompactText,
                                isChannelActive && styles.channelChipTextActive,
                              ]}
                            >
                              {channel.shortLabel}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                    <TextInput
                      style={[styles.textInput, styles.compactInput]}
                      placeholder={`${channelMeta?.refLabel || 'Reference No.'} *`}
                      placeholderTextColor="#94A3B8"
                      value={row.referenceNumber}
                      onChangeText={(val) =>
                        onUpdateNgcdsBucketRow(row.ngcdsBucket, { referenceNumber: val })
                      }
                    />
                    <CheckProofUploadField
                      compact={true}
                      compactAttachLabel={`Attach ${row.shortLabel} E-Receipt`}
                      cameraTitle={`Capture ${row.shortLabel} Receipt`}
                      cameraInstruction="Position payment receipt clearly within frame"
                      file={row.checkProofFile}
                      onFileChange={(proof) =>
                        onUpdateNgcdsBucketRow(row.ngcdsBucket, { checkProofFile: proof })
                      }
                      onPreview={onPreviewCheckProof}
                    />
                  </View>
                )}
              </View>
            );
          })}
        </View>
      );
    }

    return (
      <View style={styles.checkCardSection}>
        <View style={styles.guideBox}>
          <Icon name="info" size={15} color="#0284C7" />
          <Text style={styles.guideText}>
            Payee: {NTC_CHECK_PAYEE_NAME} (NTC MO 007-07-2026).
          </Text>
        </View>
        <View style={[styles.inlineCheckRow, isCompact && { flexDirection: 'column' }]}>
          <View style={[styles.inputGroup, !isCompact && { flex: 1 }]}>
            <Text style={styles.inputLabel}>
              Check Number <Text style={styles.requiredStar}>*</Text>
            </Text>
            <TextInput
              style={styles.textInput}
              value={checkNumber}
              onChangeText={setCheckNumber}
              placeholder="e.g. 00012389"
              placeholderTextColor="#94A3B8"
            />
          </View>
          <View style={[styles.inputGroup, !isCompact && { flex: 1 }]}>
            <Text style={styles.inputLabel}>
              Drawee Bank <Text style={styles.requiredStar}>*</Text>
            </Text>
            <TextInput
              style={styles.textInput}
              value={checkBank}
              onChangeText={setCheckBank}
              placeholder="e.g. Land Bank / BDO / BPI"
              placeholderTextColor="#94A3B8"
            />
          </View>
        </View>
        <DatePickerInput
          label="Check Date *"
          value={checkDate}
          onChangeText={setCheckDate}
          placeholder="YYYY-MM-DD"
        />
        <CheckProofUploadField
          file={checkProofFile}
          onFileChange={setCheckProofFile}
          required={true}
          label="Check Photo"
          helperText="Upload a clear photo of the check as reference (JPEG, PNG, or PDF)"
          cameraTitle="Capture Check Photo"
          cameraInstruction="Position physical check clearly within frame"
          onPreview={onPreviewCheckProof}
        />
      </View>
    );
  }

  // Online / E-Payment mode (LandBank Link.BizPortal, GCash, Maya, Bank Transfer)
  const activeChannel =
    ONLINE_PAYMENT_CHANNELS.find((ch) => ch.id === onlineChannel) ??
    ONLINE_PAYMENT_CHANNELS[0];

  return (
    <View style={styles.checkCardSection}>
      {hasMultipleNgcdsBuckets && setUseSeparateOnlineRefs !== undefined && (
        <TouchableOpacity
          style={[
            styles.channelChip,
            { alignSelf: 'flex-start' },
            useSeparateOnlineRefs && styles.channelChipActive,
          ]}
          onPress={() => setUseSeparateOnlineRefs(!useSeparateOnlineRefs)}
          activeOpacity={0.75}
        >
          <Icon
            name={useSeparateOnlineRefs ? 'check-square' : 'square'}
            size={13}
            color={useSeparateOnlineRefs ? '#1D4ED8' : '#64748B'}
          />
          <Text style={[styles.channelChipText, useSeparateOnlineRefs && styles.channelChipTextActive]}>
            Separate payment references per fee type (NTC MO 007-07-2026)
          </Text>
        </TouchableOpacity>
      )}

      {hasMultipleNgcdsBuckets && useSeparateOnlineRefs && onUpdateNgcdsBucketRow !== undefined ? (
        <View style={{ gap: 10 }}>
          {ngcdsBucketRows.map((row) => {
            const rowCh =
              ONLINE_PAYMENT_CHANNELS.find((ch) => ch.id === row.onlineChannel) ??
              ONLINE_PAYMENT_CHANNELS[0];
            return (
              <View key={row.ngcdsBucket} style={styles.combinationItemCard}>
                <View style={[styles.combinationItemHeader, { justifyContent: 'space-between' }]}>
                  <Text style={styles.inputLabel}>{row.bucketLabel}</Text>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: '#16A34A' }}>
                    ₱{row.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </Text>
                </View>
                <View style={styles.channelChipRow}>
                  {ONLINE_PAYMENT_CHANNELS.map((channel) => {
                    const isChannelActive = row.onlineChannel === channel.id;
                    return (
                      <TouchableOpacity
                        key={channel.id}
                        style={[
                          styles.channelChipCompact,
                          isChannelActive && styles.channelChipActive,
                        ]}
                        onPress={() =>
                          onUpdateNgcdsBucketRow(row.ngcdsBucket, { onlineChannel: channel.id })
                        }
                        activeOpacity={0.75}
                      >
                        <Text
                          style={[
                            styles.channelChipCompactText,
                            isChannelActive && styles.channelChipTextActive,
                          ]}
                        >
                          {channel.shortLabel}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                <TextInput
                  style={[styles.textInput, styles.compactInput]}
                  placeholder={`${rowCh?.refLabel || 'Reference No.'} *`}
                  placeholderTextColor="#94A3B8"
                  value={row.referenceNumber}
                  onChangeText={(val) =>
                    onUpdateNgcdsBucketRow(row.ngcdsBucket, { referenceNumber: val })
                  }
                />
                <CheckProofUploadField
                  compact={true}
                  compactAttachLabel={`Attach ${row.shortLabel} E-Receipt`}
                  cameraTitle={`Capture ${row.shortLabel} Receipt`}
                  cameraInstruction="Position payment receipt clearly within frame"
                  file={row.checkProofFile}
                  onFileChange={(proof) =>
                    onUpdateNgcdsBucketRow(row.ngcdsBucket, { checkProofFile: proof })
                  }
                  onPreview={onPreviewCheckProof}
                />
              </View>
            );
          })}
        </View>
      ) : (
        <>
          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>
              Payment Channel / Gateway <Text style={styles.requiredStar}>*</Text>
            </Text>
            <View style={styles.channelChipRow}>
              {ONLINE_PAYMENT_CHANNELS.map((channel) => {
                const isActive = onlineChannel === channel.id;
                return (
                  <TouchableOpacity
                    key={channel.id}
                    style={[styles.channelChip, isActive && styles.channelChipActive]}
                    onPress={() => setOnlineChannel(channel.id)}
                    activeOpacity={0.75}
                  >
                    <Icon
                      name={isActive ? 'check-circle' : 'circle'}
                      size={12}
                      color={isActive ? '#1D4ED8' : '#64748B'}
                    />
                    <Text style={[styles.channelChipText, isActive && styles.channelChipTextActive]}>
                      {channel.shortLabel}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>
              {activeChannel?.refLabel || 'Transaction Reference / E-Receipt Number'}{' '}
              <Text style={styles.requiredStar}>*</Text>
            </Text>
            <TextInput
              style={styles.textInput}
              value={referenceNumber}
              onChangeText={setReferenceNumber}
              placeholder={activeChannel?.placeholder || 'e.g. LBP-EPAY-2026-XXXXX'}
              placeholderTextColor="#94A3B8"
            />
          </View>

          <CheckProofUploadField
            file={checkProofFile}
            onFileChange={setCheckProofFile}
            label="Payment Confirmation / E-Receipt Proof"
            helperText="Attach a screenshot, photo, or PDF copy of your online payment confirmation receipt (JPEG, PNG, or PDF)"
            cameraTitle="Capture Receipt Photo"
            cameraInstruction="Position payment receipt clearly within frame"
            onPreview={onPreviewCheckProof}
          />
        </>
      )}
    </View>
  );
}

