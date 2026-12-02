import React from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { COLORS, Icon as Lucide, RADIUS, SPACING, TYPOGRAPHY, useTheme } from '@edge/ui';
import { FeedbackDto, NtcCsmClientType } from '@edge/api';
import { useWalkInCsmForm } from '../hooks/useWalkInCsmForm';
import { WalkInCsmForm } from '../forms/WalkInCsmForm';

export interface WalkInFeedbackModalProps {
  visible: boolean;
  applicationId: string;
  tenantId?: string | null;
  referenceNumber?: string;
  serviceName?: string;
  applicantName?: string;
  applicantEmail?: string;
  defaultClientType?: NtcCsmClientType;
  onClose: () => void;
  onSubmitted: (feedback: FeedbackDto) => void;
}

export function WalkInFeedbackModal({
  visible,
  applicationId,
  tenantId,
  referenceNumber,
  serviceName,
  applicantName,
  applicantEmail,
  defaultClientType = 'Citizen',
  onClose,
  onSubmitted,
}: WalkInFeedbackModalProps) {
  const { colors, isDark } = useTheme();
  const { height } = useWindowDimensions();

  const { form, isSubmitting, submitError, handleSubmit } = useWalkInCsmForm({
    applicationId,
    tenantId,
    referenceNumber,
    serviceName,
    applicantName,
    applicantEmail,
    defaultClientType,
    onSuccess: (feedback) => {
      onSubmitted(feedback);
    },
  });

  if (!visible) return null;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View
          style={[
            styles.dialog,
            {
              backgroundColor: isDark ? colors.neutral[900] : COLORS.neutral[50],
              borderColor: colors.border,
              maxHeight: Math.min(height * 0.9, 820),
            },
          ]}
        >
          <View
            style={[
              styles.header,
              {
                backgroundColor: colors.cardBg,
                borderBottomColor: colors.border,
              },
            ]}
          >
            <View style={styles.headerLeft}>
              <View style={styles.iconBox}>
                <Lucide name="clipboard" size={17} color="#FFFFFF" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.title, { color: colors.text }]}>
                  Record Walk-In NTC CSM Feedback
                </Text>
                <Text style={[styles.subtitle, { color: colors.textMuted }]}>
                  RA 11032 Pre-Release Client Satisfaction Measurement
                </Text>
              </View>
            </View>
            <TouchableOpacity onPress={onClose} disabled={isSubmitting} style={styles.closeBtn}>
              <Lucide name="x" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={true}>
            <WalkInCsmForm
              form={form}
              referenceNumber={referenceNumber}
              serviceName={serviceName}
              applicantName={applicantName}
              isSubmitting={isSubmitting}
              submitError={submitError}
              onSubmit={handleSubmit}
              onCancel={onClose}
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
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING[16],
  },
  dialog: {
    width: '100%',
    maxWidth: 700,
    alignSelf: 'center',
    borderRadius: RADIUS.dialog,
    borderWidth: 1,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING[16],
    paddingVertical: SPACING[12],
    borderBottomWidth: 1,
    gap: 10,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  iconBox: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.button,
    backgroundColor: '#059669',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 14.5, fontWeight: '700' },
  subtitle: { fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11.5 },
  closeBtn: { padding: 6 },
  scrollContent: { padding: SPACING[16] },
});
