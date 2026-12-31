import React, { useEffect, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { TYPOGRAPHY, COLORS, RADIUS, ConfirmationModal, useTheme } from '@edge/ui';

interface ApproveModalProps {
  visible: boolean;
  applicantName: string;
  title?: string;
  confirmText?: string;
  subtitleText?: string;
  showHandoffNote?: boolean;
  handoffNoteLabel?: string;
  handoffNotePlaceholder?: string;
  isLoading?: boolean;
  onConfirm: (handoffRemarks?: string) => void | Promise<unknown>;
  onCancel: () => void;
}

export function ApproveModal({
  visible,
  applicantName,
  title = 'Approve Application',
  confirmText = 'Confirm Approval',
  subtitleText,
  showHandoffNote = true,
  handoffNoteLabel = 'Note for Next Officer (Optional)',
  handoffNotePlaceholder = 'Add internal handoff note for the next officer...',
  isLoading = false,
  onConfirm,
  onCancel,
}: ApproveModalProps) {
  const { colors, isDark } = useTheme();
  const [handoffNote, setHandoffNote] = useState('');

  useEffect(() => {
    if (visible) {
      setHandoffNote('');
    }
  }, [visible]);

  const handleConfirm = () => {
    const trimmed = handoffNote.trim();
    return onConfirm(trimmed.length > 0 ? trimmed : undefined);
  };

  return (
    <ConfirmationModal
      visible={visible}
      title={title}
      variant="success"
      confirmText={confirmText}
      isLoading={isLoading}
      subtitle={
        <Text
          style={{
            fontFamily: TYPOGRAPHY.fonts.primary,
            fontSize: 14,
            color: isDark ? colors.neutral[400] : COLORS.neutral[500],
            textAlign: 'center',
            lineHeight: 22,
            marginBottom: showHandoffNote ? 12 : 20,
          }}
        >
          {subtitleText !== undefined && subtitleText.length > 0 ? (
            subtitleText
          ) : (
            <>
              Approve application for{' '}
              <Text
                style={{
                  fontWeight: TYPOGRAPHY.weights.semibold,
                  color: isDark ? colors.neutral[200] : COLORS.neutral[700],
                }}
              >
                {applicantName}
              </Text>?
            </>
          )}
        </Text>
      }
      onConfirm={handleConfirm}
      onCancel={onCancel}
    >
      {showHandoffNote ? (
        <View style={{ width: '100%', marginBottom: 16 }}>
          <Text
            style={{
              fontFamily: TYPOGRAPHY.fonts.primary,
              fontSize: 12,
              fontWeight: TYPOGRAPHY.weights.semibold,
              color: isDark ? colors.neutral[300] : COLORS.neutral[700],
              marginBottom: 6,
            }}
          >
            {handoffNoteLabel}
          </Text>
          <TextInput
            value={handoffNote}
            onChangeText={setHandoffNote}
            placeholder={handoffNotePlaceholder}
            placeholderTextColor={isDark ? colors.neutral[500] : COLORS.neutral[400]}
            multiline
            numberOfLines={3}
            editable={!isLoading}
            style={{
              fontFamily: TYPOGRAPHY.fonts.primary,
              fontSize: 13,
              lineHeight: 19,
              minHeight: 74,
              textAlignVertical: 'top',
              paddingHorizontal: 12,
              paddingVertical: 10,
              borderRadius: RADIUS.input,
              borderWidth: 1,
              borderColor: isDark ? colors.neutral[600] : COLORS.neutral[300],
              backgroundColor: isDark ? colors.neutral[900] : COLORS.neutral[50],
              color: isDark ? colors.neutral[100] : COLORS.neutral[900],
            }}
          />
        </View>
      ) : null}
    </ConfirmationModal>
  );
}
