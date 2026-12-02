import React from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { COLORS, Icon as Lucide, RADIUS, SHADOWS, SPACING, TYPOGRAPHY, useTheme } from '@edge/ui';

export interface ConfirmConfigSaveModalProps {
  visible: boolean;
  title: string;
  description: string;
  changeSummary?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'primary' | 'warning';
  isLoading?: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
}

export function ConfirmConfigSaveModal({
  visible,
  title,
  description,
  changeSummary,
  confirmLabel = 'Confirm & Save',
  cancelLabel = 'Cancel',
  variant = 'primary',
  isLoading = false,
  onClose,
  onConfirm,
}: ConfirmConfigSaveModalProps): React.ReactElement | null {
  const { colors, isDark } = useTheme();
  const { width } = useWindowDimensions();
  const isMobile = width < 768;

  if (!visible) return null;

  const isWarning = variant === 'warning';
  const accentColor = isWarning
    ? '#D97706'
    : isDark
    ? colors.brand[400]
    : colors.brand.primary;
  const iconBgColor = isWarning
    ? isDark
      ? 'rgba(245, 158, 11, 0.16)'
      : '#FEF3C7'
    : isDark
    ? 'rgba(79, 70, 229, 0.16)'
    : '#EEF2FF';
  const confirmBgColor = isWarning
    ? '#D97706'
    : isDark
    ? colors.brand[600]
    : colors.brand.primary;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!isLoading) onClose();
      }}
    >
      <View style={styles.modalOverlay}>
        <View
          style={[
            styles.modalCard,
            { backgroundColor: colors.cardBg, borderColor: colors.border },
            isMobile && styles.modalCardMobile,
            SHADOWS.modal,
          ]}
        >
          <View style={[styles.iconContainer, { backgroundColor: iconBgColor }]}>
            <Lucide
              name={isWarning ? 'alert-triangle' : 'shield'}
              size={24}
              color={accentColor}
            />
          </View>

          <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
          <Text style={[styles.description, { color: colors.textMuted }]}>{description}</Text>

          {typeof changeSummary === 'string' && changeSummary.trim().length > 0 && (
            <View
              style={[
                styles.summaryBox,
                {
                  backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50],
                  borderColor: colors.border,
                },
              ]}
            >
              <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>
                PROPOSED CONFIGURATION
              </Text>
              <Text style={[styles.summaryValue, { color: colors.text }]}>
                {changeSummary}
              </Text>
            </View>
          )}

          <View style={styles.buttonRow}>
            <Pressable
              disabled={isLoading}
              style={({ pressed }) => [
                styles.cancelBtn,
                {
                  backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100],
                  borderColor: colors.border,
                  opacity: isLoading ? 0.5 : pressed ? 0.75 : 1,
                },
                Platform.select({ web: { cursor: isLoading ? 'auto' : 'pointer' } }),
              ]}
              onPress={onClose}
            >
              <Text style={[styles.cancelBtnText, { color: colors.text }]}>{cancelLabel}</Text>
            </Pressable>

            <Pressable
              disabled={isLoading}
              style={({ pressed }) => [
                styles.confirmBtn,
                {
                  backgroundColor: confirmBgColor,
                  opacity: isLoading ? 0.7 : pressed ? 0.85 : 1,
                },
                Platform.select({ web: { cursor: isLoading ? 'auto' : 'pointer' } }),
              ]}
              onPress={() => {
                void onConfirm();
              }}
            >
              {isLoading ? (
                <ActivityIndicator size="small" color={COLORS.neutral.white} />
              ) : (
                <Lucide name="check" size={15} color={COLORS.neutral.white} />
              )}
              <Text style={styles.confirmBtnText}>
                {isLoading ? 'Saving...' : confirmLabel}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING[16],
  },
  modalCard: {
    borderRadius: RADIUS.card,
    borderWidth: 1,
    width: '100%',
    maxWidth: 440,
    padding: SPACING[24],
    alignSelf: 'center',
    alignItems: 'center',
  },
  modalCardMobile: {
    maxWidth: '100%',
  },
  iconContainer: {
    width: 52,
    height: 52,
    borderRadius: 26,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SPACING[16],
  },
  title: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 18,
    fontWeight: TYPOGRAPHY.weights.bold,
    textAlign: 'center',
    marginBottom: SPACING[8],
  },
  description: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: SPACING[16],
  },
  summaryBox: {
    width: '100%',
    borderRadius: RADIUS.input,
    borderWidth: 1,
    padding: SPACING[12],
    marginBottom: SPACING[20],
    gap: 4,
  },
  summaryLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weights.bold,
    letterSpacing: 0.6,
  },
  summaryValue: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.semibold,
    lineHeight: 19,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: SPACING[12],
    width: '100%',
  },
  cancelBtn: {
    flex: 1,
    height: 42,
    borderRadius: RADIUS.button,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cancelBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  confirmBtn: {
    flex: 1.35,
    height: 42,
    borderRadius: RADIUS.button,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
  },
  confirmBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.neutral.white,
  },
});
