import React, { useState, useMemo, useCallback, useEffect } from 'react';
import {
  Image,
  ImageSourcePropType,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  ViewStyle,
  useWindowDimensions,
} from 'react-native';
import {
  COLORS,
  Icon as Lucide,
  RADIUS,
  SHADOWS,
  SPACING,
  TYPOGRAPHY,
  ThemeToggle,
  toast,
  useTheme,
} from '@edge/ui';
import {
  useNotifications,
  useStaffAnnouncements,
  SystemAnnouncementDto,
  getAnnouncementScopeLabel,
  RealtimeNotificationPayload,
} from '@edge/api';
import { InternalAnnouncementModal } from '../../announcements/components/InternalAnnouncementModal';
import { UserRole, NAV_GROUP_ORDER, ROLE_NAVIGATION_LINKS, NavigationLink } from '../context/RoleContext';
import { UserProfile as UserProfileType } from '../../auth/context/AuthContext';
import { EditAccountModal } from '../../auth/components/EditAccountModal';
import { requestAccountSettingsTab } from '../../settings/utils/settingsUtils';
import { openQueueApplication } from '../../queue/data/internalApplicationNavigationHelper';
import { GlobalSearchBar } from './GlobalSearchBar';

// ─── Constants & Storage ──────────────────────────────────────────────────────

const NOTIF_STORAGE_PREFIX = 'edge_internal_read_notifications';

function getStoredReadNotifs(userId?: string): Set<string> {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return new Set();
  try {
    const key = userId !== undefined && userId !== '' ? `${NOTIF_STORAGE_PREFIX}_${userId}` : NOTIF_STORAGE_PREFIX;
    const raw = window.localStorage.getItem(key);
    if (raw !== null && raw !== '') {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return new Set(parsed);
      }
    }
  } catch {
    // ignore
  }
  return new Set();
}

function saveStoredReadNotifs(set: Set<string>, userId?: string): void {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  try {
    const key = userId !== undefined && userId !== '' ? `${NOTIF_STORAGE_PREFIX}_${userId}` : NOTIF_STORAGE_PREFIX;
    window.localStorage.setItem(key, JSON.stringify(Array.from(set)));
  } catch {
    // ignore
  }
}

function formatTimeAgo(dateString?: string): string {
  if (!dateString) return 'Just now';
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMinutes = Math.floor(diffMs / 60000);
  if (diffMinutes < 1) return 'Just now';
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d ago`;
}

// ─── Asset ───────────────────────────────────────────────────────────────────

const footerLogoAsset: ImageSourcePropType = require('../../../../assets/footer-logo.png');

// ─── Types ───────────────────────────────────────────────────────────────────

interface HeaderProps {
  currentRole: UserRole;
  activeScreen: string;
  onRoleSelect: (role: UserRole) => void;
  showRoleDropdown: boolean;
  toggleRoleDropdown: () => void;
  closeRoleDropdown: () => void;
  isSwitcherHovered: boolean;
  setIsSwitcherHovered: (v: boolean) => void;
  isLogoutHovered: boolean;
  setIsLogoutHovered: (v: boolean) => void;
  user: UserProfileType | null;
  onLogout: () => void | Promise<void>;
  isMobile?: boolean;
  onMenuPress?: () => void;
  onNavigate?: (screenName: string) => void;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function getInitials(name: string): string {
  if (!name || name === 'User') return 'U';
  const parts = name.trim().split(' ');
  if (parts.length >= 2 && parts[0] !== undefined && parts[1] !== undefined) {
    const first = parts[0][0];
    const second = parts[1][0];
    if (first !== undefined && second !== undefined) {
      return `${first}${second}`.toUpperCase();
    }
  }
  return name.slice(0, 2).toUpperCase();
}

/**
 * Given an activeScreen name and a role, resolve the breadcrumb:
 * group label (e.g. "Administration") + screen name (e.g. "Users")
 */
function getBreadcrumb(
  activeScreen: string,
  currentRole: UserRole,
): { group: string; screen: string } | null {
  const links: readonly NavigationLink[] = ROLE_NAVIGATION_LINKS[currentRole];
  const found = links.find((l) => l.screen === activeScreen);
  if (found === undefined) return null;
  return { group: found.group, screen: found.name };
}

function getApplicationNotificationDetails(
  app: {
    referenceNumber?: string | null;
    applicationNumber?: string | null;
    serviceName?: string | null;
    serviceCategory?: string | null;
    status?: string | null;
  },
  role: UserRole
): { title: string; description: string } | null {
  const ref = app.referenceNumber ?? app.applicationNumber ?? 'N/A';
  const name = app.serviceName ?? 'Application';
  const status = (app.status ?? '').trim().toLowerCase();

  switch (role) {
    case 'Evaluator': {
      // 1. Application Submitted: Notify the Evaluator responsible for reviewing the application.
      if (status === 'submitted') {
        return {
          title: 'Application Submitted',
          description: `Ref #${ref}: ${name} awaiting technical evaluation`,
        };
      }
      if (status === 'returnedforevaluation') {
        return {
          title: 'Returned for Evaluation',
          description: `Ref #${ref}: ${name} returned for re-evaluation / SOA revision`,
        };
      }
      return null;
    }

    case 'Accountant': {
      // 2. Application Approved by Evaluator or Returned by Cashier: Notify the Accountant.
      if (status === 'foraccountant') {
        return {
          title: 'Application Approved by Evaluator',
          description: `Ref #${ref}: ${name} awaiting accounting review & Order of Payment (OP)`,
        };
      }
      if (status === 'returnedforop') {
        return {
          title: 'Returned for OP',
          description: `Ref #${ref}: ${name} returned by Cashier for Order of Payment revision`,
        };
      }
      return null;
    }

    case 'Cashier': {
      // 3. Client Proceeds to Payment: Notify the Cashier to process the payment.
      if (status === 'pendingpayment') {
        return {
          title: 'Client Proceeds to Payment',
          description: `Ref #${ref}: ${name} awaiting payment receipt & Official Receipt (OR) issuance`,
        };
      }
      return null;
    }

    case 'Chief of EOD':
    case 'Regional Director': {
      if (status === 'forissuance') {
        return {
          title: 'Document Ready for Issuance',
          description: `Ref #${ref}: ${name} awaiting final endorsement & document release`,
        };
      }
      return null;
    }

    case 'Legal': {
      const isLegal =
        (app.serviceCategory !== null && app.serviceCategory !== undefined && (app.serviceCategory.toLowerCase().includes('complaint') || app.serviceCategory.toLowerCase().includes('request'))) ||
        (app.serviceName !== null && app.serviceName !== undefined && (app.serviceName.toLowerCase().includes('complaint') || app.serviceName.toLowerCase().includes('request')));

      if (isLegal && (status === 'submitted' || status === 'evaluating')) {
        return {
          title: 'Legal Assessment Required',
          description: `Ref #${ref}: ${name} awaiting legal review`,
        };
      }
      return null;
    }

    case 'Admin': {
      if (status === 'submitted') {
        return {
          title: 'Application Submitted',
          description: `Ref #${ref}: ${name} awaiting evaluation`,
        };
      }
      if (status === 'foraccountant') {
        return {
          title: 'Application Approved by Evaluator',
          description: `Ref #${ref}: ${name} awaiting accounting review & OP`,
        };
      }
      if (status === 'pendingpayment') {
        return {
          title: 'Client Proceeds to Payment',
          description: `Ref #${ref}: ${name} awaiting payment receipt & OR`,
        };
      }
      if (status === 'forissuance') {
        return {
          title: 'Document Ready for Issuance',
          description: `Ref #${ref}: ${name} awaiting document release`,
        };
      }
      if (status === 'returned') {
        return {
          title: 'Returned to Client',
          description: `Ref #${ref}: ${name} returned to applicant for compliance`,
        };
      }
      if (status === 'returnedforevaluation') {
        return {
          title: 'Returned for Evaluation',
          description: `Ref #${ref}: ${name} returned to Evaluator for revision`,
        };
      }
      if (status === 'returnedforop') {
        return {
          title: 'Returned for OP',
          description: `Ref #${ref}: ${name} returned to Accountant for OP revision`,
        };
      }
      return null;
    }

    default:
      return null;
  }
}

// ─── Component ───────────────────────────────────────────────────────────────

export function Header({
  currentRole,
  activeScreen,
  onRoleSelect: _onRoleSelect,
  showRoleDropdown: _showRoleDropdown,
  toggleRoleDropdown: _toggleRoleDropdown,
  closeRoleDropdown: _closeRoleDropdown,
  isSwitcherHovered: _isSwitcherHovered,
  setIsSwitcherHovered: _setIsSwitcherHovered,
  isLogoutHovered: _isLogoutHovered,
  setIsLogoutHovered: _setIsLogoutHovered,
  user,
  onLogout,
  isMobile = false,
  onMenuPress,
  onNavigate,
}: HeaderProps) {
  const { colors, isDark } = useTheme();
  const { width } = useWindowDimensions();
  const isVeryNarrow = width < 360;
  const clampedNotifWidth = Math.min(320, Math.max(240, width - 24));
  const [profileOpen, setProfileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [selectedAnnouncement, setSelectedAnnouncement] = useState<SystemAnnouncementDto | null>(null);
  const [readNotifIds, setReadNotifIds] = useState<Set<string>>(() => getStoredReadNotifs(user?.email));
  const [notifSortOrder, setNotifSortOrder] = useState<'newest' | 'oldest'>('newest');

  useEffect(() => {
    if (!isMobile && mobileSearchOpen) {
      setMobileSearchOpen(false);
    }
  }, [isMobile, mobileSearchOpen]);

  useEffect(() => {
    if (user?.email !== undefined && user?.email !== '') {
      setReadNotifIds(getStoredReadNotifs(user.email));
    }
  }, [user?.email]);

  const profileName = user?.name ?? 'User';
  const profileEmail = user?.email ?? '';
  const initials = getInitials(profileName);
  const breadcrumb = getBreadcrumb(activeScreen, currentRole);

  // Role-scoped real-time notifications from backend UserNotifications + /hubs/notifications + sound
  const handleLiveNotification = useCallback((payload: RealtimeNotificationPayload) => {
    const summary = payload.body ? `${payload.title} — ${payload.body}` : payload.title;
    if (payload.typeName === 'ApplicationReturned') {
      toast.warning(summary);
    } else if (payload.typeName === 'ApplicationIncoming' || payload.typeName === 'ApplicationEndorsed') {
      toast.success(summary);
    } else {
      toast.info(summary);
    }
  }, []);

  const {
    notifications: serverNotifications,
    unreadCount: serverUnreadCount,
    hasMore: hasMoreNotifications,
    loadMore: loadMoreNotifications,
    markAsRead: markServerNotifAsRead,
    markAllAsRead: markAllServerNotifsAsRead,
    soundMuted,
    toggleSoundMuted,
    testSound,
  } = useNotifications({
    tenantId: user?.tenantId,
    userKey: user?.id ?? user?.email,
    pageSize: 20,
    enabled: user !== null,
    enableSound: true,
    onLiveNotification: handleLiveNotification,
  });

  const { announcements } = useStaffAnnouncements({
    tenantId: user?.tenantId,
    refreshInterval: 60000,
    revalidateOnFocus: true,
    enabled: user !== null,
  });

  const notifications = useMemo(() => {
    const list: Array<{
      id: string;
      serverId?: string;
      appId?: string;
      title: string;
      description: string;
      timestamp?: string;
      type: 'incoming' | 'endorsed' | 'returned' | 'evaluation' | 'announcement' | 'meeting' | 'chat';
      screen: string;
      isRead: boolean;
      rawAnnouncement?: SystemAnnouncementDto;
    }> = [];

    for (const notif of serverNotifications) {
      let screen = 'Activities';
      let appId: string | undefined;
      let kind: 'incoming' | 'endorsed' | 'returned' | 'evaluation' | 'announcement' | 'meeting' | 'chat' = 'evaluation';

      if (notif.typeName === 'ChatMessage' || notif.typeName === 'GroupMention') {
        screen = 'Chat';
        kind = 'chat';
      } else if (notif.typeName === 'MeetingInvite' || notif.typeName === 'MeetingStarted') {
        screen = 'Meet';
        kind = 'meeting';
      } else if (notif.typeName === 'SystemAnnouncement') {
        screen = 'Announcements';
        kind = 'announcement';
      } else {
        if (notif.typeName === 'ApplicationIncoming') kind = 'incoming';
        else if (notif.typeName === 'ApplicationEndorsed') kind = 'endorsed';
        else if (notif.typeName === 'ApplicationReturned') kind = 'returned';
        if (typeof notif.actionUrl === 'string') {
          const match = notif.actionUrl.match(/applicationId=([0-9a-fA-F-]{36})/);
          if (match && match[1]) {
            appId = match[1];
          }
        }
      }

      list.push({
        id: `srv_${notif.id}`,
        serverId: notif.id,
        appId,
        title: notif.title,
        description: notif.body,
        timestamp: notif.createdAt,
        type: kind,
        screen,
        isRead: notif.isRead,
      });
    }

    if (Array.isArray(announcements)) {
      for (const item of announcements) {
        if (item.isActive) {
          const origin = getAnnouncementScopeLabel(item);
          list.push({
            id: `ann_${item.id}`,
            title: `[${origin}] ${item.title}`,
            description: item.message,
            timestamp: item.createdAt,
            type: 'announcement',
            screen: 'Announcements',
            isRead: readNotifIds.has(`ann_${item.id}`),
            rawAnnouncement: item,
          });
        }
      }
    }

    list.sort((a, b) => {
      const ta = a.timestamp ? new Date(a.timestamp).getTime() : 0;
      const tb = b.timestamp ? new Date(b.timestamp).getTime() : 0;
      const safeA = Number.isNaN(ta) ? 0 : ta;
      const safeB = Number.isNaN(tb) ? 0 : tb;
      return notifSortOrder === 'newest' ? safeB - safeA : safeA - safeB;
    });

    return list;
  }, [serverNotifications, announcements, readNotifIds, notifSortOrder]);

  const unreadCount = useMemo(() => {
    const unreadAnnouncements = notifications.filter((n) => n.type === 'announcement' && !n.isRead).length;
    return serverUnreadCount + unreadAnnouncements;
  }, [notifications, serverUnreadCount]);

  const markAllAsRead = useCallback(() => {
    void markAllServerNotifsAsRead();
    const nextSet = new Set(readNotifIds);
    for (const n of notifications) {
      if (!n.serverId) {
        nextSet.add(n.id);
      }
    }
    setReadNotifIds(nextSet);
    saveStoredReadNotifs(nextSet, user?.email);
  }, [markAllServerNotifsAsRead, notifications, readNotifIds, user?.email]);

  const markAsRead = useCallback(
    (id: string, serverId?: string) => {
      if (serverId !== undefined && serverId.length > 0) {
        void markServerNotifAsRead(serverId);
        return;
      }
      const nextSet = new Set(readNotifIds);
      nextSet.add(id);
      setReadNotifIds(nextSet);
      saveStoredReadNotifs(nextSet, user?.email);
    },
    [markServerNotifAsRead, readNotifIds, user?.email]
  );

  const dropdownBg = isDark ? colors.neutral[900] : colors.cardBg;
  const dropdownBorder = isDark ? colors.neutral[800] : colors.border;
  const dropdownText = colors.text;

  const headerBorderColor = '#D97706';
  const iconColor = '#FFFFFF';
  const iconBtnBg = 'rgba(255, 255, 255, 0.12)';
  const breadcrumbGroupColor = 'rgba(255, 255, 255, 0.75)';
  const breadcrumbChevronColor = 'rgba(255, 255, 255, 0.5)';
  const breadcrumbScreenColor = '#FFFFFF';
  const dividerColor = 'rgba(255, 255, 255, 0.2)';
  const avatarBg = '#FFFFFF';
  const avatarBorder = 'rgba(255, 255, 255, 0.3)';
  const avatarTextColor = '#0F2C59';
  const nameColor = '#FFFFFF';
  const roleColor = 'rgba(255, 255, 255, 0.75)';
  const chevronColor = 'rgba(255, 255, 255, 0.75)';

  const headerDynamicStyle: ViewStyle = Platform.select({
    web: {
      backgroundColor: '#0F2C59',
      backgroundImage: 'linear-gradient(135deg, #0F2C59 0%, #1E3E62 60%, #1E40AF 100%)',
      boxShadow: '0 4px 16px rgba(15, 44, 89, 0.25)',
      borderBottomColor: '#D97706',
      borderBottomWidth: 3,
      flexShrink: 0,
    },
    default: {
      backgroundColor: '#0F2C59',
      borderBottomColor: '#D97706',
      borderBottomWidth: 3,
    },
  }) ?? {};

  return (
    <View
      style={[
        styles.header,
        headerDynamicStyle,
        isMobile && styles.headerMobile,
        isVeryNarrow && styles.headerVeryNarrow,
      ]}
    >
      {/* ── Left: Hamburger (mobile) + Logo ─────────────────────────────── */}
      <View style={[styles.left, isVeryNarrow && styles.leftVeryNarrow]}>
        {isMobile && onMenuPress !== undefined && (
          <Pressable onPress={onMenuPress} style={[styles.iconBtn, { backgroundColor: iconBtnBg }]}>
            <Lucide name="menu" size={18} color={iconColor} />
          </Pressable>
        )}
        <Image
          source={footerLogoAsset}
          style={isVeryNarrow ? styles.logoVeryNarrow : isMobile ? styles.logoMobile : styles.logo}
          resizeMode="contain"
        />
      </View>

      {/* ── Center: Breadcrumb ───────────────────────────────────────────── */}
      {!isMobile && breadcrumb !== null && (
        <View style={styles.breadcrumb} pointerEvents="none">
          <Text style={[styles.breadcrumbGroup, { color: breadcrumbGroupColor }]}>{breadcrumb.group}</Text>
          <Lucide
            name="chevron-right"
            size={12}
            color={breadcrumbChevronColor}
          />
          <Text style={[styles.breadcrumbScreen, { color: breadcrumbScreenColor }]}>{breadcrumb.screen}</Text>
        </View>
      )}

      {/* ── Right: Controls ─────────────────────────────────────────────── */}
      <View style={[styles.right, isVeryNarrow && styles.rightVeryNarrow]}>
        {/* Role-based Inline Global Search Bar (no modal) */}
        {!(isMobile && mobileSearchOpen) && (
          <GlobalSearchBar
            onNavigate={onNavigate}
            isMobile={isMobile}
            mobileExpanded={false}
            onMobileExpandedChange={setMobileSearchOpen}
          />
        )}

        {/* Theme toggle — icon only */}
        <ThemeToggle
          variant="icon"
          size="sm"
          iconColor="#FFFFFF"
          style={{
            backgroundColor: 'rgba(255, 255, 255, 0.12)',
            borderColor: 'rgba(255, 255, 255, 0.2)',
          }}
        />

        {/* Notifications bell */}
        <View style={styles.bellWrap}>
          <Pressable
            onPress={() => setNotifOpen((prev) => !prev)}
            style={[styles.iconBtn, { backgroundColor: iconBtnBg }]}
          >
            <Lucide name="bell" size={16} color={iconColor} />
          </Pressable>
          {unreadCount > 0 && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>
                {unreadCount > 9 ? '9+' : String(unreadCount)}
              </Text>
            </View>
          )}

          {/* Notifications Dropdown Modal */}
          <Modal
            visible={notifOpen}
            transparent
            animationType="none"
            onRequestClose={() => setNotifOpen(false)}
          >
            <Pressable
              style={[styles.modalOverlay, isMobile && styles.modalOverlayMobile]}
              onPress={() => setNotifOpen(false)}
            >
              <Pressable
                style={[
                  styles.notifDropdown,
                  SHADOWS.modal,
                  {
                    width: clampedNotifWidth,
                    backgroundColor: dropdownBg,
                    borderColor: dropdownBorder,
                  },
                ]}
                onPress={(e) => e.stopPropagation?.()}
              >
                <View style={[styles.notifHeader, { borderBottomColor: dropdownBorder }]}>
                  <View style={styles.notifHeaderTitleRow}>
                    <Text style={[styles.notifTitle, { color: dropdownText }]}>
                      Notifications
                    </Text>
                    {unreadCount > 0 && (
                      <View style={styles.unreadBadge}>
                        <Text style={styles.unreadBadgeText}>{unreadCount} new</Text>
                      </View>
                    )}
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Pressable
                      onPress={() => setNotifSortOrder((prev) => (prev === 'newest' ? 'oldest' : 'newest'))}
                      accessibilityLabel={notifSortOrder === 'newest' ? 'Sort oldest first' : 'Sort newest first'}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 5, paddingVertical: 2, borderRadius: 4, backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }}
                    >
                      <Lucide
                        name={notifSortOrder === 'newest' ? 'arrow-down' : 'arrow-up'}
                        size={11}
                        color={isDark ? '#CBD5E1' : '#475569'}
                      />
                      <Text style={{ fontSize: 11, fontWeight: '600', color: isDark ? '#CBD5E1' : '#475569' }}>
                        {notifSortOrder === 'newest' ? 'Newest' : 'Oldest'}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={toggleSoundMuted}
                      accessibilityLabel={soundMuted ? 'Unmute notification sound' : 'Mute notification sound'}
                      style={{ padding: 2 }}
                    >
                      <Lucide
                        name={soundMuted ? 'volume-x' : 'volume-2'}
                        size={14}
                        color={soundMuted ? (isDark ? '#64748B' : '#94A3B8') : colors.brand[500]}
                      />
                    </Pressable>
                    {!soundMuted && (
                      <Pressable onPress={() => testSound('incoming_application')}>
                        <Text style={[styles.markAllReadText, { color: isDark ? '#94A3B8' : '#64748B' }]}>
                          Test
                        </Text>
                      </Pressable>
                    )}
                    {unreadCount > 0 && (
                      <Pressable onPress={markAllAsRead}>
                        <Text style={[styles.markAllReadText, { color: colors.brand[500] }]}>
                          Mark all
                        </Text>
                      </Pressable>
                    )}
                  </View>
                </View>

                <ScrollView style={styles.notifList} showsVerticalScrollIndicator={false}>
                  {notifications.length === 0 ? (
                    <View style={styles.notifEmpty}>
                      <Lucide name="bell-off" size={24} color={isDark ? '#64748B' : '#94A3B8'} />
                      <Text style={[styles.notifEmptyText, { color: isDark ? '#64748B' : '#94A3B8' }]}>
                        No notifications right now
                      </Text>
                    </View>
                  ) : (
                    <>
                    {notifications.map((item) => (
                      <Pressable
                        key={item.id}
                        onPress={() => {
                          markAsRead(item.id, item.serverId);
                          setNotifOpen(false);
                          if (item.type === 'announcement' && item.rawAnnouncement !== undefined) {
                            setSelectedAnnouncement(item.rawAnnouncement);
                            return;
                          }
                          if (item.appId !== undefined && item.appId !== null && item.appId !== '') {
                            openQueueApplication(item.appId);
                          }
                          if (onNavigate !== undefined) {
                            onNavigate(item.screen);
                          }
                        }}
                        style={[
                          styles.notifItem,
                          !item.isRead && {
                            backgroundColor:
                              item.type === 'returned'
                                ? isDark
                                  ? 'rgba(245, 158, 11, 0.12)'
                                  : 'rgba(245, 158, 11, 0.08)'
                                : isDark
                                ? 'rgba(59, 130, 246, 0.08)'
                                : 'rgba(59, 130, 246, 0.04)',
                          },
                        ]}
                      >
                        <View style={styles.notifItemIconWrap}>
                          <Lucide
                            name={
                              item.type === 'announcement'
                                ? 'volume-2'
                                : item.type === 'meeting'
                                ? 'video'
                                : item.type === 'chat'
                                ? 'message-square'
                                : item.type === 'returned'
                                ? 'rotate-ccw'
                                : item.type === 'endorsed'
                                ? 'send'
                                : item.type === 'incoming'
                                ? 'inbox'
                                : 'activity'
                            }
                            size={14}
                            color={
                              item.isRead
                                ? isDark ? '#64748B' : '#94A3B8'
                                : item.type === 'returned'
                                ? '#D97706'
                                : item.type === 'endorsed'
                                ? '#059669'
                                : isDark ? colors.brand[400] : colors.brand[600]
                            }
                          />
                        </View>
                        <View style={styles.notifItemContent}>
                          <View style={styles.notifItemHeaderRow}>
                            <Text
                              style={[
                                styles.notifItemTitle,
                                {
                                  color: dropdownText,
                                  fontWeight: item.isRead
                                    ? TYPOGRAPHY.weights.regular
                                    : TYPOGRAPHY.weights.semibold,
                                },
                              ]}
                              numberOfLines={1}
                            >
                              {item.title}
                            </Text>
                            {!item.isRead && (
                              <View style={[styles.unreadDot, { backgroundColor: item.type === 'returned' ? '#D97706' : colors.brand[500] }]} />
                            )}
                          </View>
                          <Text
                            style={[styles.notifItemDesc, { color: isDark ? '#94A3B8' : '#64748B' }]}
                            numberOfLines={2}
                          >
                            {item.description}
                          </Text>
                          {item.timestamp !== undefined && (
                            <Text style={[styles.notifItemTime, { color: isDark ? '#64748B' : '#94A3B8' }]}>
                              {formatTimeAgo(item.timestamp)}
                            </Text>
                          )}
                        </View>
                      </Pressable>
                    ))}
                    {hasMoreNotifications && (
                      <Pressable
                        onPress={() => void loadMoreNotifications()}
                        style={{ paddingVertical: 10, alignItems: 'center' }}
                      >
                        <Text style={[styles.markAllReadText, { color: colors.brand[500] }]}>
                          Load earlier notifications
                        </Text>
                      </Pressable>
                    )}
                    </>
                  )}
                </ScrollView>
              </Pressable>
            </Pressable>
          </Modal>
        </View>

        {/* Vertical divider */}
        <View style={[styles.divider, isVeryNarrow && styles.dividerVeryNarrow, { backgroundColor: dividerColor }]} />

        {/* Profile */}
        {!isMobile ? (
          <View>
            <Pressable
              onPress={() => setProfileOpen((v) => !v)}
              style={styles.profileBtn}
            >
              <View style={[styles.profileAvatar, { backgroundColor: avatarBg, borderColor: avatarBorder }]}>
                <Text style={[styles.profileAvatarText, { color: avatarTextColor }]}>{initials}</Text>
              </View>
              <View style={styles.profileInfo}>
                <Text style={[styles.profileName, { color: nameColor }]} numberOfLines={1}>
                  {profileName}
                </Text>
                <Text style={[styles.profileRole, { color: roleColor }]} numberOfLines={1}>
                  {currentRole}
                </Text>
              </View>
              <Lucide
                name={profileOpen ? 'chevron-up' : 'chevron-down'}
                size={13}
                color={chevronColor}
              />
            </Pressable>

            {/* Profile dropdown */}
            <Modal
              visible={profileOpen}
              transparent
              animationType="none"
              onRequestClose={() => setProfileOpen(false)}
            >
              <Pressable style={styles.modalOverlay} onPress={() => setProfileOpen(false)}>
                <Pressable
                  style={[
                    styles.dropdown,
                    SHADOWS.modal,
                    {
                      backgroundColor: dropdownBg,
                      borderColor: dropdownBorder,
                    },
                  ]}
                  onPress={(e) => e.stopPropagation?.()}
                >
                  {/* Identity */}
                  <View style={styles.dropdownIdent}>
                    <Text style={[styles.dropdownName, { color: dropdownText }]}>
                      {profileName}
                    </Text>
                    <Text
                      style={[
                        styles.dropdownEmail,
                        { color: isDark ? '#64748B' : '#94A3B8' },
                      ]}
                    >
                      {profileEmail}
                    </Text>
                  </View>

                  <View
                    style={[
                      styles.dropdownDivider,
                      { backgroundColor: dropdownBorder },
                    ]}
                  />

                  {/* Account Settings */}
                  <Pressable
                    style={styles.dropdownItem}
                    onPress={() => {
                      setProfileOpen(false);
                      requestAccountSettingsTab('profile');
                      if (onNavigate !== undefined) {
                        onNavigate('AccountSettings');
                      } else {
                        setSettingsModalOpen(true);
                      }
                    }}
                  >
                    <Lucide name="settings" size={13} color={dropdownText} />
                    <Text style={[styles.dropdownItemText, { color: dropdownText }]}>
                      Account Settings
                    </Text>
                  </Pressable>

                  {/* Device-Local Printer & Accountable Forms Setup */}
                  {onNavigate !== undefined && (
                    <Pressable
                      style={styles.dropdownItem}
                      onPress={() => {
                        setProfileOpen(false);
                        requestAccountSettingsTab('printers');
                        onNavigate('AccountSettings');
                      }}
                    >
                      <Lucide name="printer" size={13} color={dropdownText} />
                      <Text style={[styles.dropdownItemText, { color: dropdownText }]}>
                        Printers &amp; Forms
                      </Text>
                    </Pressable>
                  )}

                  <View
                    style={[
                      styles.dropdownDivider,
                      { backgroundColor: dropdownBorder },
                    ]}
                  />

                  {/* Logout */}
                  <Pressable
                    style={styles.dropdownItem}
                    onPress={() => {
                      setProfileOpen(false);
                      const result = onLogout();
                      if (result instanceof Promise) {
                        result.catch((err: unknown) =>
                          console.error('Logout error:', err),
                        );
                      }
                    }}
                  >
                    <Lucide
                      name="log-out"
                      size={13}
                      color={isDark ? '#F87171' : '#EF4444'}
                    />
                    <Text
                      style={[
                        styles.dropdownItemText,
                        { color: isDark ? '#F87171' : '#EF4444' },
                      ]}
                    >
                      Sign out
                    </Text>
                  </Pressable>
                </Pressable>
              </Pressable>
            </Modal>
          </View>
        ) : (
          /* Mobile avatar */
          <Pressable
            onPress={() => {
              if (onNavigate !== undefined) {
                onNavigate('AccountSettings');
              } else {
                setSettingsModalOpen(true);
              }
            }}
          >
            <View style={[styles.profileAvatar, styles.profileAvatarMobile, { backgroundColor: avatarBg, borderColor: avatarBorder }]}>
              <Text style={[styles.profileAvatarText, { color: avatarTextColor }]}>{initials}</Text>
            </View>
          </Pressable>
        )}
      </View>

      {/* Inline Full-Width Mobile Search Bar inside Header (no modal) */}
      {isMobile && mobileSearchOpen && (
        <GlobalSearchBar
          onNavigate={onNavigate}
          isMobile={true}
          mobileExpanded={true}
          onMobileExpandedChange={setMobileSearchOpen}
        />
      )}

      <EditAccountModal
        visible={settingsModalOpen}
        onClose={() => setSettingsModalOpen(false)}
      />
      <InternalAnnouncementModal
        visible={selectedAnnouncement !== null}
        announcement={selectedAnnouncement}
        onClose={() => setSelectedAnnouncement(null)}
      />
    </View>
  );
}

// ─── Styles ──────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  header: {
    position: 'relative',
    height: 64,
    backgroundColor: '#0F2C59',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING[16],
    zIndex: 200,
    overflow: 'visible',
    borderBottomWidth: 3,
    borderBottomColor: '#D97706',
    gap: SPACING[12],
  },
  headerMobile: {
    paddingHorizontal: SPACING[12],
    height: 56,
  },
  headerVeryNarrow: {
    paddingHorizontal: SPACING[8],
    gap: SPACING[6],
  },
  left: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[10],
    flexShrink: 0,
  },
  leftVeryNarrow: {
    gap: SPACING[6],
  },
  logo: {
    height: 40,
    width: 130,
  },
  logoMobile: {
    height: 34,
    width: 110,
  },
  logoVeryNarrow: {
    height: 28,
    width: 84,
  },
  breadcrumb: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    justifyContent: 'center',
  },
  breadcrumbGroup: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: TYPOGRAPHY.sizes.caption,
    fontWeight: TYPOGRAPHY.weights.medium,
  },
  breadcrumbScreen: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: TYPOGRAPHY.sizes.caption,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[8],
    marginLeft: 'auto',
    overflow: 'visible',
    zIndex: 210,
  },
  rightVeryNarrow: {
    gap: SPACING[4],
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    ...Platform.select({
      web: {
        cursor: 'pointer',
        transition: 'background-color 120ms ease',
      },
    }),
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'transparent',
    alignItems: 'flex-end',
    paddingTop: 54,
    paddingRight: 16,
  },
  modalOverlayMobile: {
    paddingRight: 12,
    paddingLeft: 12,
  },
  bellWrap: {
    position: 'relative',
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#DC2626',
    borderWidth: 1.5,
    borderColor: '#0F2C59',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  badgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    fontWeight: '700',
    color: '#FFFFFF',
    lineHeight: 12,
  },
  divider: {
    width: 1,
    height: 20,
    marginHorizontal: 4,
  },
  dividerVeryNarrow: {
    marginHorizontal: 2,
  },
  profileBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[8],
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    ...Platform.select({
      web: {
        cursor: 'pointer',
        transition: 'background-color 120ms ease',
      },
    }),
  },
  profileAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileAvatarMobile: {
    width: 28,
    height: 28,
    borderRadius: 14,
  },
  profileAvatarText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: '700',
  },
  profileInfo: {
    alignItems: 'flex-start',
  },
  profileName: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.semibold,
    maxWidth: 100,
  },
  profileRole: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weights.regular,
  },
  dropdown: {
    width: 220,
    borderRadius: RADIUS.card,
    borderWidth: 1,
    overflow: 'hidden',
  },
  dropdownIdent: {
    padding: 12,
  },
  dropdownName: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: TYPOGRAPHY.sizes.body,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  dropdownEmail: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: TYPOGRAPHY.sizes.caption,
    marginTop: 2,
  },
  dropdownDivider: {
    height: 1,
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    ...Platform.select({
      web: { cursor: 'pointer' },
    }),
  },
  dropdownItemText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: TYPOGRAPHY.sizes.body,
    fontWeight: TYPOGRAPHY.weights.medium,
  },
  notifDropdown: {
    width: 320,
    maxHeight: 380,
    borderRadius: RADIUS.card,
    borderWidth: 1,
    overflow: 'hidden',
  },
  notifHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  notifHeaderTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  notifTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: TYPOGRAPHY.sizes.body,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  unreadBadge: {
    backgroundColor: 'rgba(59, 130, 246, 0.15)',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 10,
  },
  unreadBadgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: '#3B82F6',
  },
  markAllReadText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weights.medium,
    ...Platform.select({
      web: { cursor: 'pointer' },
    }),
  },
  notifList: {
    maxHeight: 320,
  },
  notifEmpty: {
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  notifEmptyText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
  },
  notifItem: {
    flexDirection: 'row',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.04)',
    gap: 10,
    alignItems: 'flex-start',
    ...Platform.select({
      web: { cursor: 'pointer' },
    }),
  },
  notifItemIconWrap: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(59, 130, 246, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
    flexShrink: 0,
  },
  notifItemContent: {
    flex: 1,
  },
  notifItemHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  notifItemTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    flex: 1,
  },
  unreadDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  notifItemDesc: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    marginTop: 2,
    lineHeight: 15,
  },
  notifItemTime: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 9,
    marginTop: 4,
  },
});

