import React from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { COLORS, Icon as Lucide, RADIUS, SHADOWS, SPACING, TYPOGRAPHY, useTheme } from '@edge/ui';
import { LicenseVerificationContent } from './LicenseVerificationContent';
import type { LicenseVerificationCompareContext } from '../schemas/licenseVerificationSchema';

export interface LicenseVerificationModalProps {
  visible: boolean;
  initialQuery?: string;
  compareContext?: LicenseVerificationCompareContext | null;
  onClose: () => void;
}

export function LicenseVerificationModal({
  visible,
  initialQuery = '',
  compareContext = null,
  onClose,
}: LicenseVerificationModalProps) {
  const { colors, isDark } = useTheme();
  const { width, height } = useWindowDimensions();
  const isCompact = width < 720;

  const docTypeLabel =
    typeof compareContext?.documentTypeLabel === 'string' && compareContext.documentTypeLabel.trim().length > 0
      ? compareContext.documentTypeLabel.trim()
      : 'Document';
  const modalTitle = `Verify ${docTypeLabel}`;
  const modalSubtitle =
    typeof compareContext?.serviceName === 'string' && compareContext.serviceName.trim().length > 0
      ? compareContext.serviceName.trim()
      : 'Check authenticity and issuing region across all NTC offices.';

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View
          style={[
            styles.dialog,
            {
              backgroundColor: isDark ? colors.neutral[900] : colors.bg,
              borderColor: colors.border,
              maxHeight: Math.max(520, height - 48),
            },
          ]}
        >
          {/* Header */}
          <View
            style={[
              styles.header,
              {
                backgroundColor: isDark ? colors.neutral[900] : COLORS.neutral.white,
                borderBottomColor: colors.border,
              },
            ]}
          >
            <View style={styles.headerLeft}>
              <View
                style={[
                  styles.iconBadge,
                  { backgroundColor: isDark ? colors.neutral[800] : colors.brand.light },
                ]}
              >
                <Lucide
                  name="shield"
                  size={18}
                  color={isDark ? colors.brand[400] : colors.brand.primary}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.title, { color: colors.text }]}>
                  {modalTitle}
                </Text>
                <Text style={[styles.subtitle, { color: colors.textMuted }]} numberOfLines={1}>
                  {modalSubtitle}
                </Text>
              </View>
            </View>

            <Pressable
              onPress={onClose}
              accessibilityLabel="Close"
              style={({ pressed }) => [
                styles.closeBtn,
                { backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100] },
                pressed && { opacity: 0.75 },
                Platform.select({ web: { cursor: 'pointer' } }),
              ]}
            >
              <Lucide name="x" size={18} color={colors.textMuted} />
            </Pressable>
          </View>

          {/* Body */}
          <ScrollView
            style={styles.body}
            contentContainerStyle={[
              styles.bodyContent,
              isCompact && styles.bodyContentCompact,
            ]}
            showsVerticalScrollIndicator={false}
          >
            <LicenseVerificationContent
              initialQuery={initialQuery}
              autoSearchInitial={initialQuery.trim().length >= 2}
              isActive={visible}
              compareContext={compareContext}
              compactMode={width < 960}
            />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.58)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING[16],
  },
  dialog: {
    width: '100%',
    maxWidth: 1080,
    borderRadius: RADIUS.dialog,
    borderWidth: 1,
    overflow: 'hidden',
    ...SHADOWS.modal,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[12],
    paddingHorizontal: SPACING[20],
    paddingVertical: SPACING[16],
    borderBottomWidth: 1,
  },
  headerLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[12],
    minWidth: 0,
  },
  iconBadge: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 16,
    fontWeight: '700',
  },
  subtitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.circle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    flexShrink: 1,
  },
  bodyContent: {
    padding: SPACING[20],
  },
  bodyContentCompact: {
    padding: SPACING[12],
  },
});
