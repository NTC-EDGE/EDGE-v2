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
import { COLORS, Icon, RADIUS, SPACING, TYPOGRAPHY } from '@edge/ui';
import { FeedbackDto, NtcCsmClientType } from '@edge/api';
import { useNtcCsmFeedbackForm } from '../hooks/useNtcCsmFeedbackForm';
import { NtcCsmFeedbackForm } from '../forms/NtcCsmFeedbackForm';

export interface PreReleaseFeedbackModalProps {
  visible: boolean;
  applicationId: string;
  tenantId?: string | null;
  officeName?: string;
  serviceName?: string;
  referenceNumber?: string;
  senderName?: string;
  senderEmail?: string;
  defaultClientType?: NtcCsmClientType;
  defaultRegionOfResidence?: string;
  isRequired?: boolean;
  unlockActionLabel?: string;
  skipActionLabel?: string;
  onClose: () => void;
  onSkip?: () => void;
  onSubmitted: (feedback: FeedbackDto) => void;
}

export function PreReleaseFeedbackModal({
  visible,
  applicationId,
  tenantId,
  officeName,
  serviceName,
  referenceNumber,
  senderName,
  senderEmail,
  defaultClientType = 'Citizen',
  defaultRegionOfResidence = '',
  isRequired = true,
  unlockActionLabel,
  skipActionLabel,
  onClose,
  onSkip,
  onSubmitted,
}: PreReleaseFeedbackModalProps) {
  const { height } = useWindowDimensions();

  const { form, isSubmitting, submitError, handleSubmit } = useNtcCsmFeedbackForm({
    applicationId,
    tenantId,
    referenceNumber,
    serviceName,
    senderName,
    senderEmail,
    defaultClientType,
    defaultRegionOfResidence,
    channel: 'Online',
    onSuccess: (feedback) => {
      onSubmitted(feedback);
    },
  });

  if (!visible) return null;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={[styles.dialog, { maxHeight: Math.min(height * 0.92, 860) }]}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={styles.headerIconBox}>
                <Icon name="clipboard" size={18} color="#FFFFFF" />
              </View>
              <View style={styles.headerTexts}>
                <Text style={styles.headerTitle}>NTC Client Satisfaction Feedback</Text>
                <Text style={styles.headerSubtitle}>
                  {isRequired
                    ? 'Required before releasing your issued document'
                    : 'Optional — share your feedback or skip to continue'}
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={onClose}
              disabled={isSubmitting}
              style={styles.closeBtn}
              activeOpacity={0.75}
            >
              <Icon name="x" size={18} color={COLORS.neutral[600]} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.scrollBody}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={true}
          >
            <NtcCsmFeedbackForm
              form={form}
              officeName={officeName}
              serviceName={serviceName}
              referenceNumber={referenceNumber}
              submitLabel={unlockActionLabel}
              skipLabel={skipActionLabel}
              isSubmitting={isSubmitting}
              submitError={submitError}
              onSubmit={handleSubmit}
              onSkip={!isRequired ? onSkip : undefined}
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
    backgroundColor: 'rgba(15, 23, 42, 0.58)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING[16],
  },
  dialog: {
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    backgroundColor: COLORS.neutral[50],
    borderRadius: RADIUS.dialog,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: COLORS.neutral[200],
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING[20],
    paddingVertical: SPACING[16],
    backgroundColor: COLORS.neutral.white,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.neutral[200],
    gap: 12,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  headerIconBox: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.button,
    backgroundColor: '#0F2C59',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTexts: {
    flex: 1,
    gap: 2,
  },
  headerTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 15,
    fontWeight: '700',
    color: '#0F2C59',
  },
  headerSubtitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: COLORS.neutral[500],
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.neutral[100],
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollBody: {
    flexGrow: 0,
  },
  scrollContent: {
    padding: SPACING[20],
  },
});
