import React from 'react';
import { Text } from 'react-native';
import { TYPOGRAPHY, COLORS, ConfirmationModal, useTheme } from '@edge/ui';

interface ApproveModalProps {
  visible: boolean;
  applicantName: string;
  title?: string;
  confirmText?: string;
  subtitleText?: string;
  isLoading?: boolean;
  onConfirm: () => void | Promise<unknown>;
  onCancel: () => void;
}

export function ApproveModal({
  visible,
  applicantName,
  title = 'Approve Application',
  confirmText = 'Confirm Approval',
  subtitleText,
  isLoading = false,
  onConfirm,
  onCancel,
}: ApproveModalProps) {
  const { colors, isDark } = useTheme();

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
            marginBottom: 20,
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
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
