import React, { useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Pressable,
  StyleSheet,
  useWindowDimensions,
} from 'react-native';
import {
  COLORS,
  SPACING,
  RADIUS,
  SHADOWS,
  TYPOGRAPHY,
  Icon as Lucide,
  useTheme,
} from '@edge/ui';
import { SupportTicketDto } from '@edge/api';
import { useSupportTicketForm } from '../hooks/useSupportTicketForm';
import { SupportTicketForm } from '../forms/SupportTicketForm';

export interface SubmitSupportTicketModalProps {
  visible: boolean;
  reporterName: string;
  reporterEmail: string;
  reporterRole: string;
  tenantId?: string;
  onClose: () => void;
  onTicketCreated?: (ticket: SupportTicketDto) => void;
}

export function SubmitSupportTicketModal({
  visible,
  reporterName,
  reporterEmail,
  reporterRole,
  tenantId,
  onClose,
  onTicketCreated,
}: SubmitSupportTicketModalProps): React.ReactElement | null {
  const { colors, isDark } = useTheme();
  const { width, height } = useWindowDimensions();
  const isMobile = width < 640;

  const {
    form,
    isSubmitting,
    submitError,
    submittedTicket,
    handleSubmitTicket,
    resetTicketState,
  } = useSupportTicketForm({
    reporterRole,
    tenantId,
    onSubmitted: onTicketCreated,
  });

  useEffect(() => {
    if (!visible) {
      resetTicketState();
    }
  }, [visible, resetTicketState]);

  if (!visible) return null;

  const modalMaxHeight = Math.max(440, height - (isMobile ? 24 : 56));

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={[styles.overlay, isMobile && { padding: SPACING[12] }]}>
        <Pressable style={styles.backdrop} onPress={onClose} />

        <View
          style={[
            styles.modalCard,
            SHADOWS.modal,
            {
              backgroundColor: colors.cardBg,
              borderColor: colors.border,
              maxHeight: modalMaxHeight,
            },
          ]}
        >
          {/* Header */}
          <View
            style={[
              styles.header,
              { borderBottomColor: isDark ? colors.neutral[800] : colors.neutral[100] },
            ]}
          >
            <View style={styles.headerLeft}>
              <View
                style={[
                  styles.headerIcon,
                  { backgroundColor: isDark ? colors.neutral[800] : colors.semantic.successBg },
                ]}
              >
                <Lucide name="mail" size={19} color={colors.semantic.success} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.headerTitle, { color: colors.text }]} numberOfLines={1}>
                  Submit Technical Support Ticket
                </Text>
                <Text style={[styles.headerSubtitle, { color: colors.textMuted }]} numberOfLines={1}>
                  Direct escalation to NTC Central IT Support Desk
                </Text>
              </View>
            </View>

            <TouchableOpacity
              onPress={onClose}
              activeOpacity={0.75}
              style={[
                styles.closeBtn,
                { backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100] },
              ]}
            >
              <Lucide name="x" size={16} color={colors.text} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.bodyScroll}
            contentContainerStyle={styles.bodyContent}
            showsVerticalScrollIndicator={true}
          >
            {submittedTicket !== null ? (
              <View style={styles.successBox}>
                <View
                  style={[
                    styles.successCircle,
                    { backgroundColor: colors.semantic.successBg },
                  ]}
                >
                  <Lucide name="check-circle" size={30} color={colors.semantic.success} />
                </View>

                <Text style={[styles.successTitle, { color: colors.text }]}>
                  Support Ticket Submitted!
                </Text>
                <Text style={[styles.successDesc, { color: colors.textMuted }]}>
                  Your ticket has been logged with the NTC Central IT Support Desk. You can monitor status updates and IT resolution notes under My Submitted Support Tickets.
                </Text>

                <View
                  style={[
                    styles.ticketSummaryCard,
                    {
                      backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50],
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <Text style={[styles.ticketRefLabel, { color: colors.textMuted }]}>
                    TICKET REFERENCE NUMBER
                  </Text>
                  <Text
                    style={[
                      styles.ticketRefCode,
                      { color: isDark ? colors.brand[400] : colors.brand.primary },
                    ]}
                  >
                    {submittedTicket.ticketNumber}
                  </Text>
                  <Text style={[styles.ticketSubject, { color: colors.text }]}>
                    {submittedTicket.subject}
                  </Text>
                  <Text style={[styles.ticketMeta, { color: colors.textMuted }]}>
                    {submittedTicket.category} • Priority: {submittedTicket.priority} • Status:{' '}
                    {submittedTicket.status}
                  </Text>
                </View>

                <View style={styles.successActions}>
                  <TouchableOpacity
                    onPress={resetTicketState}
                    activeOpacity={0.75}
                    style={[
                      styles.secondaryBtn,
                      {
                        backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100],
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <Text style={[styles.secondaryBtnText, { color: colors.text }]}>
                      Submit Another Ticket
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={onClose}
                    activeOpacity={0.8}
                    style={[
                      styles.primaryBtn,
                      {
                        backgroundColor: isDark ? colors.brand.primary : colors.brand.secondary,
                      },
                    ]}
                  >
                    <Text style={styles.primaryBtnText}>Done</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <SupportTicketForm
                form={form}
                reporterName={reporterName}
                reporterEmail={reporterEmail}
                reporterRole={reporterRole}
                isSubmitting={isSubmitting}
                submitError={submitError}
                onSubmit={() => {
                  void handleSubmitTicket();
                }}
                onCancel={onClose}
              />
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING[16],
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  modalCard: {
    width: '100%',
    maxWidth: 620,
    alignSelf: 'center',
    borderRadius: RADIUS.dialog,
    borderWidth: 1,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING[20],
    paddingVertical: SPACING[16],
    borderBottomWidth: 1,
    gap: SPACING[12],
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[12],
    flex: 1,
    minWidth: 0,
  },
  headerIcon: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 16,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  headerSubtitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.circle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bodyScroll: {
    flexShrink: 1,
  },
  bodyContent: {
    padding: SPACING[20],
  },
  successBox: {
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
  },
  successCircle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
  },
  successTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 18,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  successDesc: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
    maxWidth: 460,
  },
  ticketSummaryCard: {
    width: '100%',
    padding: SPACING[16],
    borderRadius: RADIUS.card,
    borderWidth: 1,
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  ticketRefLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weights.bold,
    letterSpacing: 0.7,
  },
  ticketRefCode: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 18,
    fontWeight: TYPOGRAPHY.weights.bold,
    letterSpacing: 0.5,
  },
  ticketSubject: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    fontWeight: TYPOGRAPHY.weights.semibold,
    textAlign: 'center',
    marginTop: 4,
  },
  ticketMeta: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    marginTop: 2,
  },
  successActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 8,
  },
  secondaryBtn: {
    height: 42,
    paddingHorizontal: SPACING[16],
    borderRadius: RADIUS.button,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  primaryBtn: {
    height: 42,
    paddingHorizontal: SPACING[24],
    borderRadius: RADIUS.button,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.neutral.white,
  },
});
