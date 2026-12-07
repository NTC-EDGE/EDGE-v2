import React from 'react';
import {
  Modal,
  View,
  Text,
  Pressable,
  StyleSheet,
  ScrollView,
} from 'react-native';
import { Icon as Lucide, TYPOGRAPHY, SPACING, useTheme } from '@edge/ui';
import {
  SystemAnnouncementDto,
  normalizeAnnouncementType,
  normalizeAnnouncementScope,
  getAnnouncementAudienceLabel,
  getAnnouncementScopeLabel,
} from '@edge/api';

export interface InternalAnnouncementModalProps {
  visible: boolean;
  announcement: SystemAnnouncementDto | null;
  onClose: () => void;
  onAcknowledge?: (id: string) => void;
}

const TYPE_CONFIG: Record<
  string,
  {
    icon: 'info' | 'bell' | 'alert-triangle' | 'alert-circle' | 'tool';
    label: string;
    bg: string;
    border: string;
    text: string;
    badgeBg: string;
  }
> = {
  Emergency: {
    icon: 'alert-circle',
    label: 'EMERGENCY ADVISORY',
    bg: '#FEF2F2',
    border: '#FCA5A5',
    text: '#991B1B',
    badgeBg: '#FEE2E2',
  },
  Warning: {
    icon: 'alert-triangle',
    label: 'OPERATIONAL WARNING',
    bg: '#FFFBEB',
    border: '#FCD34D',
    text: '#92400E',
    badgeBg: '#FEF3C7',
  },
  Maintenance: {
    icon: 'tool',
    label: 'SYSTEM MAINTENANCE',
    bg: '#F5F3FF',
    border: '#C4B5FD',
    text: '#5B21B6',
    badgeBg: '#EDE9FE',
  },
  Reminder: {
    icon: 'bell',
    label: 'OPERATIONAL REMINDER',
    bg: '#F0FDFA',
    border: '#5EEAD4',
    text: '#115E59',
    badgeBg: '#CCFBF1',
  },
  Info: {
    icon: 'info',
    label: 'OFFICIAL NOTICE',
    bg: '#EFF6FF',
    border: '#93C5FD',
    text: '#1E40AF',
    badgeBg: '#DBEAFE',
  },
};

function formatDisplayDate(isoStr?: string | null): string {
  if (isoStr === null || isoStr === undefined || isoStr.trim().length === 0) return '—';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return isoStr;
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function InternalAnnouncementModal({
  visible,
  announcement,
  onClose,
  onAcknowledge,
}: InternalAnnouncementModalProps) {
  const { colors, isDark } = useTheme();

  if (announcement === null) return null;

  const normType = normalizeAnnouncementType(announcement.type);
  const cfg = TYPE_CONFIG[normType] ?? TYPE_CONFIG.Info;
  const isRegional = normalizeAnnouncementScope(announcement.scope, announcement.tenantId) === 'Regional';
  const scopeLabel = getAnnouncementScopeLabel(announcement);
  const audienceLabel = getAnnouncementAudienceLabel(announcement.targetAudience, announcement.scope);

  const hasDateRange =
    (announcement.startDate !== null && announcement.startDate !== undefined && announcement.startDate.length > 0) ||
    (announcement.endDate !== null && announcement.endDate !== undefined && announcement.endDate.length > 0);

  const cardBg = isDark ? colors.neutral[900] : '#FFFFFF';
  const cardBorder = isDark ? colors.neutral[700] : '#E2E8F0';
  const textColor = isDark ? colors.neutral[100] : '#0F172A';
  const mutedColor = isDark ? colors.neutral[400] : '#475569';
  const msgBg = isDark ? colors.neutral[800] : '#F8FAFC';
  const chipBg = isDark ? colors.neutral[800] : '#F1F5F9';

  const handleAcknowledge = () => {
    if (onAcknowledge !== undefined) {
      onAcknowledge(announcement.id);
    }
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={[styles.cardContainer, { backgroundColor: cardBg, borderColor: cardBorder }]}>
          {/* Header Banner */}
          <View style={[styles.headerBanner, { backgroundColor: cfg.bg, borderBottomColor: cfg.border }]}>
            <View style={styles.headerLeft}>
              <View style={[styles.iconCircle, { backgroundColor: cfg.badgeBg }]}>
                <Lucide name={cfg.icon} size={20} color={cfg.text} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={styles.badgeLine}>
                  <View style={[styles.typeBadge, { backgroundColor: cfg.badgeBg, borderColor: cfg.border }]}>
                    <Text style={[styles.typeBadgeText, { color: cfg.text }]}>{cfg.label}</Text>
                  </View>
                  <View style={styles.scopeBadge}>
                    <Lucide name={isRegional ? 'map-pin' : 'globe'} size={10} color="#1E293B" />
                    <Text style={styles.scopeBadgeText} numberOfLines={1}>
                      {scopeLabel}
                    </Text>
                  </View>
                </View>
                <Text style={styles.postedDate}>
                  Published: {formatDisplayDate(announcement.createdAt)}
                </Text>
              </View>
            </View>

            <Pressable
              style={styles.closeBtn}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close announcement dialog"
            >
              <Lucide name="x" size={18} color="#475569" />
            </Pressable>
          </View>

          {/* Content */}
          <ScrollView contentContainerStyle={styles.contentBody} showsVerticalScrollIndicator={false}>
            <Text style={[styles.titleText, { color: textColor }]}>{announcement.title}</Text>

            <View style={styles.metaRow}>
              <View style={[styles.metaChip, { backgroundColor: chipBg }]}>
                <Lucide name={isRegional ? 'map-pin' : 'globe'} size={13} color={mutedColor} />
                <Text style={[styles.metaChipText, { color: mutedColor }]}>
                  Scope: {scopeLabel}
                </Text>
              </View>

              <View style={[styles.metaChip, { backgroundColor: chipBg }]}>
                <Lucide name="users" size={13} color={mutedColor} />
                <Text style={[styles.metaChipText, { color: mutedColor }]}>
                  Audience: {audienceLabel}
                </Text>
              </View>

              {hasDateRange && (
                <View style={[styles.metaChip, { backgroundColor: chipBg }]}>
                  <Lucide name="calendar" size={13} color={mutedColor} />
                  <Text style={[styles.metaChipText, { color: mutedColor }]}>
                    {announcement.startDate ? formatDisplayDate(announcement.startDate) : 'Effective immediately'}
                    {announcement.endDate ? ` – ${formatDisplayDate(announcement.endDate)}` : ''}
                  </Text>
                </View>
              )}
            </View>

            <View style={[styles.messageBox, { backgroundColor: msgBg, borderColor: cardBorder }]}>
              <Text style={[styles.messageText, { color: textColor }]}>{announcement.message}</Text>
            </View>

            <View style={styles.authorityFootnote}>
              <Lucide name="shield" size={14} color="#0284C7" />
              <Text style={styles.authorityFootnoteText}>
                {isRegional
                  ? `${scopeLabel} · Official Regional Operational Advisory`
                  : 'National Telecommunications Commission · System-Wide Operational Advisory'}
              </Text>
            </View>
          </ScrollView>

          {/* Footer */}
          <View style={[styles.footerRow, { borderTopColor: cardBorder, backgroundColor: msgBg }]}>
            <Pressable
              style={[styles.secondaryBtn, { borderColor: cardBorder }]}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close dialog"
            >
              <Text style={[styles.secondaryBtnText, { color: textColor }]}>Close</Text>
            </Pressable>
            {onAcknowledge !== undefined && (
              <Pressable
                style={styles.acknowledgeButton}
                onPress={handleAcknowledge}
                accessibilityRole="button"
                accessibilityLabel="Acknowledge and dismiss banner"
              >
                <Text style={styles.acknowledgeButtonText}>Acknowledge & Dismiss</Text>
              </Pressable>
            )}
          </View>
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
  cardContainer: {
    width: '100%',
    maxWidth: 580,
    alignSelf: 'center',
    maxHeight: '90%',
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
  },
  headerBanner: {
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
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeLine: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  typeBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 1,
  },
  typeBadgeText: {
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weights.bold,
    letterSpacing: 0.5,
  },
  scopeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,255,255,0.75)',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 4,
    maxWidth: 220,
  },
  scopeBadgeText: {
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weights.semibold,
    color: '#1E293B',
  },
  postedDate: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 4,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.06)',
  },
  contentBody: {
    padding: SPACING[20],
    gap: SPACING[16],
  },
  titleText: {
    fontSize: 18,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontWeight: TYPOGRAPHY.weights.bold,
    lineHeight: 24,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[8],
    flexWrap: 'wrap',
  },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  metaChipText: {
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weights.medium,
  },
  messageBox: {
    borderWidth: 1,
    borderRadius: 8,
    padding: SPACING[16],
  },
  messageText: {
    fontSize: 13,
    lineHeight: 20,
    fontFamily: TYPOGRAPHY.fonts.primary,
  },
  authorityFootnote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  authorityFootnoteText: {
    fontSize: 11,
    color: '#0369A1',
    fontWeight: TYPOGRAPHY.weights.medium,
    flex: 1,
  },
  footerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
    paddingHorizontal: SPACING[20],
    paddingVertical: SPACING[16],
    borderTopWidth: 1,
  },
  secondaryBtn: {
    paddingHorizontal: SPACING[16],
    paddingVertical: SPACING[10],
    borderRadius: 8,
    borderWidth: 1,
  },
  secondaryBtnText: {
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  acknowledgeButton: {
    backgroundColor: '#0284C7',
    paddingHorizontal: SPACING[16],
    paddingVertical: SPACING[10],
    borderRadius: 8,
  },
  acknowledgeButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
});
