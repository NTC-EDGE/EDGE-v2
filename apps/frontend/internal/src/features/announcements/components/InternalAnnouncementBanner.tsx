import React, { useState, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  Platform,
} from 'react-native';
import { Icon as Lucide, TYPOGRAPHY, SPACING } from '@edge/ui';
import {
  useStaffAnnouncements,
  SystemAnnouncementDto,
  normalizeAnnouncementType,
  normalizeAnnouncementScope,
  getAnnouncementScopeLabel,
} from '@edge/api';
import { InternalAnnouncementModal } from './InternalAnnouncementModal';

const INTERNAL_DISMISSED_KEY = 'edge_internal_dismissed_announcements';

function getDismissedIds(userId?: string): Set<string> {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || window.localStorage === undefined || window.localStorage === null) {
    return new Set<string>();
  }
  try {
    const key = userId !== undefined && userId !== ''
      ? `${INTERNAL_DISMISSED_KEY}_${userId}`
      : INTERNAL_DISMISSED_KEY;
    const raw = window.localStorage.getItem(key);
    if (raw !== null && raw !== '') {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const validIds = parsed.filter((item): item is string => typeof item === 'string');
        return new Set(validIds);
      }
    }
  } catch {
    // Graceful fallback on storage error
  }
  return new Set<string>();
}

function saveDismissedIds(set: Set<string>, userId?: string): void {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || window.localStorage === undefined || window.localStorage === null) {
    return;
  }
  try {
    const key = userId !== undefined && userId !== ''
      ? `${INTERNAL_DISMISSED_KEY}_${userId}`
      : INTERNAL_DISMISSED_KEY;
    window.localStorage.setItem(key, JSON.stringify(Array.from(set)));
  } catch {
    // Graceful fallback on storage error
  }
}

interface InternalAnnouncementBannerProps {
  userId?: string;
  tenantId?: string;
  isMobile?: boolean;
}

const TYPE_STYLES: Record<
  string,
  {
    bg: string;
    border: string;
    text: string;
    badgeBg: string;
    badgeText: string;
    icon: 'info' | 'bell' | 'alert-triangle' | 'alert-circle' | 'tool';
    iconColor: string;
  }
> = {
  Emergency: {
    bg: '#FEF2F2',
    border: '#FCA5A5',
    text: '#991B1B',
    badgeBg: '#FEE2E2',
    badgeText: '#991B1B',
    icon: 'alert-circle',
    iconColor: '#DC2626',
  },
  Warning: {
    bg: '#FFFBEB',
    border: '#FCD34D',
    text: '#92400E',
    badgeBg: '#FEF3C7',
    badgeText: '#92400E',
    icon: 'alert-triangle',
    iconColor: '#D97706',
  },
  Maintenance: {
    bg: '#F5F3FF',
    border: '#C4B5FD',
    text: '#5B21B6',
    badgeBg: '#EDE9FE',
    badgeText: '#5B21B6',
    icon: 'tool',
    iconColor: '#7C3AED',
  },
  Reminder: {
    bg: '#F0FDFA',
    border: '#5EEAD4',
    text: '#115E59',
    badgeBg: '#CCFBF1',
    badgeText: '#115E59',
    icon: 'bell',
    iconColor: '#0D9488',
  },
  Info: {
    bg: '#EFF6FF',
    border: '#BFDBFE',
    text: '#1E40AF',
    badgeBg: '#DBEAFE',
    badgeText: '#1E40AF',
    icon: 'info',
    iconColor: '#2563EB',
  },
};

export function InternalAnnouncementBanner({
  userId,
  tenantId,
  isMobile = false,
}: InternalAnnouncementBannerProps) {
  const { announcements } = useStaffAnnouncements({
    tenantId,
    refreshInterval: 60000,
    revalidateOnFocus: true,
    enabled: userId !== undefined && userId.length > 0,
  });

  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => getDismissedIds(userId));
  const [activeIdx, setActiveIdx] = useState<number>(0);
  const [selectedAnnouncement, setSelectedAnnouncement] = useState<SystemAnnouncementDto | null>(null);

  useEffect(() => {
    setDismissedIds(getDismissedIds(userId));
  }, [userId]);

  const visibleAnnouncements = useMemo(() => {
    const list = Array.isArray(announcements) ? announcements : [];
    return list.filter((a) => a !== null && a !== undefined && a.isActive && !dismissedIds.has(a.id));
  }, [announcements, dismissedIds]);

  const count = visibleAnnouncements.length;
  const safeIdx = count > 0 ? Math.max(0, Math.min(activeIdx, count - 1)) : 0;
  const current = count > 0 ? visibleAnnouncements[safeIdx] : null;

  const handleDismiss = (id: string) => {
    const next = new Set(dismissedIds);
    next.add(id);
    setDismissedIds(next);
    saveDismissedIds(next, userId);
  };

  if (current === null || current === undefined) {
    return null;
  }

  const normType = normalizeAnnouncementType(current.type);
  const styleCfg = TYPE_STYLES[normType] ?? TYPE_STYLES.Info;
  const isRegional = normalizeAnnouncementScope(current.scope, current.tenantId) === 'Regional';
  const scopeLabel = getAnnouncementScopeLabel(current);

  return (
    <>
      <View
        accessibilityRole="alert"
        style={[
          styles.bannerContainer,
          { backgroundColor: styleCfg.bg, borderBottomColor: styleCfg.border },
          isMobile && { paddingHorizontal: 12, paddingVertical: 8 },
        ]}
      >
        <View style={styles.bannerInner}>
          <View style={styles.contentRow}>
            <Lucide
              name={styleCfg.icon}
              size={16}
              color={styleCfg.iconColor}
              style={{ marginTop: 2, marginRight: 8 }}
            />
            <View style={styles.textColumn}>
              <View style={styles.titleRow}>
                <View style={[styles.badge, { backgroundColor: styleCfg.badgeBg, borderColor: styleCfg.border }]}>
                  <Text style={[styles.badgeText, { color: styleCfg.badgeText }]}>
                    {normType.toUpperCase()}
                  </Text>
                </View>
                <View style={styles.scopeChip}>
                  <Lucide name={isRegional ? 'map-pin' : 'globe'} size={10} color={styleCfg.text} />
                  <Text style={[styles.scopeChipText, { color: styleCfg.text }]} numberOfLines={1}>
                    {scopeLabel}
                  </Text>
                </View>
                <Text style={[styles.title, { color: styleCfg.text }]} numberOfLines={1}>
                  {current.title}
                </Text>
              </View>
              <Text style={[styles.message, { color: styleCfg.text }]} numberOfLines={1}>
                {current.message}
              </Text>
            </View>
          </View>

          <View style={styles.actionsRow}>
            {count > 1 && (
              <View style={styles.pagingContainer}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Previous announcement"
                  onPress={() => setActiveIdx((prev) => (prev > 0 ? prev - 1 : count - 1))}
                  style={styles.pagingBtn}
                >
                  <Lucide name="chevron-left" size={14} color={styleCfg.text} />
                </Pressable>
                <Text style={[styles.pagingText, { color: styleCfg.text }]}>
                  {safeIdx + 1}/{count}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Next announcement"
                  onPress={() => setActiveIdx((prev) => (prev < count - 1 ? prev + 1 : 0))}
                  style={styles.pagingBtn}
                >
                  <Lucide name="chevron-right" size={14} color={styleCfg.text} />
                </Pressable>
              </View>
            )}

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="View announcement details"
              style={[styles.detailsBtn, { borderColor: styleCfg.border, backgroundColor: styleCfg.badgeBg }]}
              onPress={() => setSelectedAnnouncement(current)}
            >
              <Text style={[styles.detailsBtnText, { color: styleCfg.text }]}>View</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Dismiss announcement"
              style={styles.dismissBtn}
              onPress={() => handleDismiss(current.id)}
            >
              <Lucide name="x" size={15} color={styleCfg.text} />
            </Pressable>
          </View>
        </View>
      </View>

      <InternalAnnouncementModal
        visible={selectedAnnouncement !== null}
        announcement={selectedAnnouncement}
        onClose={() => setSelectedAnnouncement(null)}
        onAcknowledge={(id) => handleDismiss(id)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  bannerContainer: {
    width: '100%',
    paddingHorizontal: SPACING[16],
    paddingVertical: SPACING[8],
    borderBottomWidth: 1,
  },
  bannerInner: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[10],
    flexWrap: 'wrap',
  },
  contentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    flex: 1,
    minWidth: 180,
  },
  textColumn: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  badge: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
    borderWidth: 1,
  },
  badgeText: {
    fontSize: 9,
    fontWeight: TYPOGRAPHY.weights.bold,
    letterSpacing: 0.5,
  },
  scopeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(255,255,255,0.65)',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
    maxWidth: 180,
  },
  scopeChipText: {
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  title: {
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.bold,
    fontFamily: TYPOGRAPHY.fonts.primary,
    flexShrink: 1,
  },
  message: {
    fontSize: 11,
    lineHeight: 15,
    fontFamily: TYPOGRAPHY.fonts.primary,
    opacity: 0.9,
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  pagingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(0,0,0,0.04)',
    borderRadius: 4,
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  pagingBtn: {
    padding: 2,
  },
  pagingText: {
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  detailsBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
  },
  detailsBtnText: {
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  dismissBtn: {
    padding: 4,
    borderRadius: 4,
  },
});
