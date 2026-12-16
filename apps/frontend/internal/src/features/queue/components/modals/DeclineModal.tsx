import React, { useState, useEffect } from 'react';
import { StyleSheet, View, Text, TextInput, TouchableOpacity } from 'react-native';
import { COLORS, SPACING, RADIUS, TYPOGRAPHY, ConfirmationModal, useTheme } from '@edge/ui';
import type { ReturnTargetDto } from '@edge/api';

export interface DeclineReturnTargetOption {
  value: ReturnTargetDto;
  label: string;
  statusLabel: string;
}

interface DeclineModalProps {
  visible: boolean;
  applicantName: string;
  title?: string;
  confirmText?: string;
  reasonLabel?: string;
  placeholder?: string;
  isLoading?: boolean;
  returnTargetOptions?: DeclineReturnTargetOption[];
  defaultReturnTarget?: ReturnTargetDto;
  onConfirm: (noticeText: string, selectedTarget?: ReturnTargetDto) => void | Promise<void>;
  onCancel: () => void;
}

export function DeclineModal({
  visible,
  applicantName,
  title = 'Return Application',
  confirmText = 'Confirm Return',
  reasonLabel = 'Reason',
  placeholder = 'Describe the reason for returning this application...',
  isLoading = false,
  returnTargetOptions,
  defaultReturnTarget,
  onConfirm,
  onCancel,
}: DeclineModalProps) {
  const { colors, isDark } = useTheme();
  const [noticeText, setNoticeText] = useState('');
  const [selectedTarget, setSelectedTarget] = useState<ReturnTargetDto | undefined>(
    defaultReturnTarget ?? returnTargetOptions?.[0]?.value
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmittingInternal, setIsSubmittingInternal] = useState(false);

  useEffect(() => {
    if (visible) {
      setSelectedTarget(defaultReturnTarget ?? returnTargetOptions?.[0]?.value);
    }
  }, [visible, defaultReturnTarget, returnTargetOptions]);

  const trimmed = noticeText.trim();
  const canSubmit = trimmed.length >= 5;
  const isBusy = isLoading || isSubmittingInternal;

  const handleConfirm = async () => {
    if (!trimmed) {
      setErrorMessage('A return reason is required.');
      return;
    }
    if (trimmed.length < 5) {
      setErrorMessage(`Please provide at least 5 characters (${5 - trimmed.length} more required).`);
      return;
    }
    setErrorMessage(null);
    setIsSubmittingInternal(true);
    try {
      await onConfirm(trimmed, selectedTarget);
      setNoticeText('');
    } finally {
      setIsSubmittingInternal(false);
    }
  };

  const handleCancel = () => {
    setNoticeText('');
    setErrorMessage(null);
    onCancel();
  };

  return (
    <ConfirmationModal
      visible={visible}
      title={title}
      variant="danger"
      confirmText={confirmText}
      confirmDisabled={!canSubmit || isBusy}
      isLoading={isBusy}
      subtitle={
        <Text
          style={{
            fontFamily: TYPOGRAPHY.fonts.primary,
            fontSize: 14,
            color: isDark ? colors.neutral[400] : COLORS.neutral[500],
            textAlign: 'center',
            lineHeight: 22,
            marginBottom: 16,
          }}
        >
          Return application for{' '}
          <Text
            style={{
              fontWeight: TYPOGRAPHY.weights.semibold,
              color: isDark ? colors.neutral[200] : COLORS.neutral[700],
            }}
          >
            {applicantName}
          </Text>.
        </Text>
      }
      onConfirm={handleConfirm}
      onCancel={handleCancel}
    >
      <View style={styles.textAreaWrapper}>
        {returnTargetOptions !== undefined && returnTargetOptions.length > 0 ? (
          <View style={styles.targetSection}>
            <Text style={[styles.label, { color: isDark ? colors.neutral[300] : COLORS.neutral[700] }]}>
              Return To <Text style={styles.required}>*</Text>
            </Text>
            <View style={styles.targetRow}>
              {returnTargetOptions.map((opt) => {
                const isSelected = selectedTarget === opt.value;
                return (
                  <TouchableOpacity
                    key={opt.value}
                    activeOpacity={0.8}
                    disabled={isBusy}
                    onPress={() => setSelectedTarget(opt.value)}
                    style={[
                      styles.targetOption,
                      {
                        borderColor: isSelected
                          ? COLORS.brand[600]
                          : isDark
                          ? colors.neutral[700]
                          : COLORS.neutral[300],
                        backgroundColor: isSelected
                          ? isDark
                            ? 'rgba(37, 99, 235, 0.16)'
                            : '#EFF6FF'
                          : isDark
                          ? colors.neutral[900]
                          : COLORS.neutral[50],
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.targetLabel,
                        {
                          color: isSelected
                            ? isDark
                              ? '#93C5FD'
                              : COLORS.brand[700]
                            : isDark
                            ? colors.neutral[200]
                            : COLORS.neutral[800],
                        },
                      ]}
                    >
                      {opt.label}
                    </Text>
                    <Text
                      style={[
                        styles.targetStatus,
                        { color: isDark ? colors.neutral[400] : COLORS.neutral[500] },
                      ]}
                    >
                      {opt.statusLabel}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        ) : null}

        <Text style={[styles.label, { color: isDark ? colors.neutral[300] : COLORS.neutral[700] }]}>
          {reasonLabel} <Text style={styles.required}>*</Text>
        </Text>
        <TextInput
          style={[
            styles.textArea,
            {
              color: isDark ? colors.neutral[100] : COLORS.neutral[800],
              backgroundColor: isDark ? colors.neutral[900] : COLORS.neutral[50],
              borderColor: errorMessage
                ? COLORS.semantic.error
                : isDark
                ? colors.neutral[700]
                : COLORS.neutral[300],
            },
          ]}
          multiline
          numberOfLines={4}
          placeholder={placeholder}
          placeholderTextColor={isDark ? colors.neutral[500] : COLORS.neutral[400]}
          value={noticeText}
          onChangeText={(text) => {
            setNoticeText(text);
            if (errorMessage !== null && text.trim().length >= 5) {
              setErrorMessage(null);
            }
          }}
          textAlignVertical="top"
        />
        {errorMessage !== null ? (
          <Text style={styles.errorText}>{errorMessage}</Text>
        ) : null}
        <View style={[styles.hintRow, { justifyContent: 'flex-end' }]}>
          <Text style={[styles.charHint, { color: isDark ? colors.neutral[500] : COLORS.neutral[400] }]}>
            {trimmed.length < 5
              ? `${5 - trimmed.length} more characters required`
              : `${trimmed.length} characters`}
          </Text>
        </View>
      </View>
    </ConfirmationModal>
  );
}

const styles = StyleSheet.create({
  textAreaWrapper: {
    width: '100%',
  },
  targetSection: {
    marginBottom: SPACING[12],
  },
  targetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[8],
  },
  targetOption: {
    flex: 1,
    minWidth: 140,
    borderWidth: 1.5,
    borderRadius: RADIUS.input,
    paddingHorizontal: SPACING[12],
    paddingVertical: SPACING[10],
  },
  targetLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  targetStatus: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    marginTop: 2,
  },
  label: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.semibold,
    marginBottom: SPACING[8],
  },
  required: {
    color: COLORS.semantic.error,
  },
  textArea: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    borderRadius: RADIUS.input,
    borderWidth: 1,
    padding: SPACING[12],
    minHeight: 100,
    lineHeight: 20,
  },
  errorText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: COLORS.semantic.error,
    marginTop: SPACING[4],
  },
  hintRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 4,
    marginTop: SPACING[4],
  },
  mandatoryHint: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    color: COLORS.semantic.error,
  },
  charHint: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    textAlign: 'right',
  },
});

