import React, { useState } from 'react';
import { View, Text, Pressable, Modal, Platform, StyleSheet } from 'react-native';
import { COLORS, SPACING, RADIUS, SHADOWS, Icon as Lucide } from '@edge/ui';

export interface EmployeeOnboardingResult {
  fullName: string;
  email: string;
  emailSent: boolean;
  emailMessage: string;
  temporaryPassword: string | null;
  portalUrl: string | null;
}

interface EmployeeOnboardingResultModalProps {
  result: EmployeeOnboardingResult | null;
  onClose: () => void;
}

export function EmployeeOnboardingResultModal({
  result,
  onClose,
}: EmployeeOnboardingResultModalProps) {
  const [copiedField, setCopiedField] = useState<string | null>(null);

  if (result === null) {
    return null;
  }

  const handleCopy = async (field: string, value: string) => {
    try {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(value);
        setCopiedField(field);
        setTimeout(() => setCopiedField((prev) => (prev === field ? null : prev)), 2000);
      }
    } catch {
      // Ignore clipboard permission denial
    }
  };

  return (
    <Modal visible={true} transparent={true} animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={[styles.card, SHADOWS.modal]}>
          <View style={styles.header}>
            <View
              style={[
                styles.iconBadge,
                result.emailSent ? styles.iconBadgeSuccess : styles.iconBadgeWarn,
              ]}
            >
              <Lucide
                name={result.emailSent ? 'check-circle' : 'alert-triangle'}
                size={20}
                color={result.emailSent ? COLORS.semantic.success : COLORS.semantic.warning}
              />
            </View>
            <View style={styles.headerText}>
              <Text style={styles.title}>Account Created</Text>
              <Text style={styles.subtitle}>{result.fullName}</Text>
            </View>
            <Pressable style={styles.closeBtn} onPress={onClose} accessibilityLabel="Close">
              <Lucide name="x" size={18} color={COLORS.neutral[500]} />
            </Pressable>
          </View>

          <View
            style={[
              styles.statusBanner,
              result.emailSent ? styles.statusBannerSuccess : styles.statusBannerWarn,
            ]}
          >
            <Text
              style={[
                styles.statusTitle,
                result.emailSent ? styles.statusTitleSuccess : styles.statusTitleWarn,
              ]}
            >
              {result.emailSent ? 'Onboarding Email Sent' : 'Email Not Delivered'}
            </Text>
            <Text style={styles.statusBody}>{result.emailMessage}</Text>
          </View>

          <View style={styles.fieldRow}>
            <View style={styles.fieldContent}>
              <Text style={styles.fieldLabel}>Email</Text>
              <Text style={styles.fieldValue} selectable={true}>
                {result.email}
              </Text>
            </View>
            {Platform.OS === 'web' && (
              <Pressable
                style={styles.copyBtn}
                onPress={() => void handleCopy('email', result.email)}
              >
                <Text style={styles.copyBtnText}>
                  {copiedField === 'email' ? 'Copied' : 'Copy'}
                </Text>
              </Pressable>
            )}
          </View>

          {result.temporaryPassword !== null && result.temporaryPassword.length > 0 && (
            <View style={styles.fieldRow}>
              <View style={styles.fieldContent}>
                <Text style={styles.fieldLabel}>Temporary Password</Text>
                <Text style={styles.fieldValue} selectable={true}>
                  {result.temporaryPassword}
                </Text>
              </View>
              {Platform.OS === 'web' && (
                <Pressable
                  style={styles.copyBtn}
                  onPress={() =>
                    void handleCopy('password', result.temporaryPassword ?? '')
                  }
                >
                  <Text style={styles.copyBtnText}>
                    {copiedField === 'password' ? 'Copied' : 'Copy'}
                  </Text>
                </Pressable>
              )}
            </View>
          )}

          {result.portalUrl !== null && result.portalUrl.length > 0 && (
            <View style={styles.fieldRow}>
              <View style={styles.fieldContent}>
                <Text style={styles.fieldLabel}>Portal URL</Text>
                <Text style={styles.fieldValue} selectable={true}>
                  {result.portalUrl}
                </Text>
              </View>
              {Platform.OS === 'web' && (
                <Pressable
                  style={styles.copyBtn}
                  onPress={() => void handleCopy('url', result.portalUrl ?? '')}
                >
                  <Text style={styles.copyBtnText}>
                    {copiedField === 'url' ? 'Copied' : 'Copy'}
                  </Text>
                </Pressable>
              )}
            </View>
          )}

          <Pressable style={styles.doneBtn} onPress={onClose}>
            <Text style={styles.doneBtnText}>Close</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING[16],
  },
  card: {
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: RADIUS.dialog,
    padding: SPACING[20],
    gap: SPACING[12],
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[12],
  },
  iconBadge: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBadgeSuccess: {
    backgroundColor: '#ECFDF5',
  },
  iconBadgeWarn: {
    backgroundColor: '#FFFBEB',
  },
  headerText: {
    flex: 1,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.neutral[900],
  },
  subtitle: {
    fontSize: 12,
    color: COLORS.neutral[500],
  },
  closeBtn: {
    padding: 6,
  },
  statusBanner: {
    borderRadius: RADIUS.card,
    borderWidth: 1,
    padding: SPACING[12],
    gap: 4,
  },
  statusBannerSuccess: {
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
  },
  statusBannerWarn: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  statusTitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  statusTitleSuccess: {
    color: '#065F46',
  },
  statusTitleWarn: {
    color: '#92400E',
  },
  statusBody: {
    fontSize: 12,
    color: COLORS.neutral[700],
    lineHeight: 17,
  },
  fieldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[12],
    padding: SPACING[12],
    borderRadius: RADIUS.card,
    backgroundColor: COLORS.neutral[50],
    borderWidth: 1,
    borderColor: COLORS.neutral[200],
  },
  fieldContent: {
    flex: 1,
  },
  fieldLabel: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    color: COLORS.neutral[500],
  },
  fieldValue: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.neutral[900],
  },
  copyBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: COLORS.neutral[300],
    backgroundColor: '#FFFFFF',
  },
  copyBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.neutral[700],
  },
  doneBtn: {
    marginTop: SPACING[4],
    backgroundColor: COLORS.brand[700],
    borderRadius: RADIUS.button,
    paddingVertical: 10,
    alignItems: 'center',
  },
  doneBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
});
