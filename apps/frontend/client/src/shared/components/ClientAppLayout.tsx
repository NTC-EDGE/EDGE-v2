import React, { useState, useMemo, useCallback, useEffect } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  Image,
  Modal,
  ScrollView,
  useWindowDimensions,
  Platform,
  StyleSheet,
} from "react-native";
import { Icon, COLORS, TYPOGRAPHY, SPACING, useIsFocused } from "@edge/ui";
import {
  ApiResponse,
  PagedApplicationListDto,
  ApplicationSummaryDto,
  StatementOfAccountDto,
  RealtimeNotificationPayload,
  realTimeService,
  useNotifications,
  useClientAnnouncements,
  usePublicSystemConfig,
  SystemAnnouncementDto,
  getAnnouncementScopeLabel,
  getSharedLastActivityTs,
  recordSharedActivity,
  subscribeSharedActivity,
} from "@edge/api";
import { useUser, useAuth } from "@clerk/expo";
import { useApi } from "../hooks/useApi";
import { useToast } from "./Toast";
import { useAppNavigation } from "../../navigation";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { openApplicationDetail } from "../helpers/applicationNavigationHelper";
import { setConfiguredRenewalWindowDays } from "../../auth/MyApplications/data/applicationsData";
import { ClientFooter } from "./ClientFooter";
import { ConfirmationDialog } from "./ConfirmationDialog";
import { ClientAnnouncementBanner } from "./ClientAnnouncementBanner";
import { ClientAnnouncementModal } from "./ClientAnnouncementModal";

const ntcLogo = require("../../../assets/footer-logo.png");

const CLIENT_NOTIF_STORAGE_PREFIX = "edge_client_read_notifications";

function getStoredClientReadNotifs(userId?: string): Set<string> {
  if (Platform.OS !== "web") return new Set();
  try {
    const key = userId !== undefined && userId !== "" ? `${CLIENT_NOTIF_STORAGE_PREFIX}_${userId}` : CLIENT_NOTIF_STORAGE_PREFIX;
    const raw = window.localStorage.getItem(key);
    if (raw !== null && raw !== "") {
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

function saveStoredClientReadNotifs(set: Set<string>, userId?: string): void {
  if (Platform.OS !== "web") return;
  try {
    const key = userId !== undefined && userId !== "" ? `${CLIENT_NOTIF_STORAGE_PREFIX}_${userId}` : CLIENT_NOTIF_STORAGE_PREFIX;
    window.localStorage.setItem(key, JSON.stringify(Array.from(set)));
  } catch {
    // ignore
  }
}

function formatClientTimeAgo(dateString?: string): string {
  if (!dateString) return "Just now";
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMinutes = Math.floor(diffMs / 60000);
  if (diffMinutes < 1) return "Just now";
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d ago`;
}

interface ClientAppLayoutProps {
  activeTab: "services" | "my-applications" | "settings";
  hideSidebar?: boolean;
  onBeforeNavigate?: (targetTab: "services" | "my-applications" | "settings", proceed: () => void) => void;
  children: React.ReactNode;
}

export function ClientAppLayout({
  activeTab,
  hideSidebar = false,
  onBeforeNavigate,
  children,
}: ClientAppLayoutProps) {
  const { width } = useWindowDimensions();
  const isMobile = width < 640;
  const isNarrowMobile = width < 400;
  const isMobileNotif = width < 768;
  const showBottomNav = width < 1024;
  const showSidebar = width >= 1024;
  const insets = useSafeAreaInsets();
  const notifDropdownWidth = Math.min(330, width - 24);
  const navigation = useAppNavigation();
  const isScreenFocused = useIsFocused();

  // Clerk Auth
  const { user: clerkUser } = useUser();
  const { signOut } = useAuth();

  const api = useApi();
  const { showToast: showClientToast } = useToast();

  const handleLiveClientNotification = useCallback(
    (payload: RealtimeNotificationPayload) => {
      if (!isScreenFocused) return;
      const toastType =
        payload.typeName === "ApplicationReturned"
          ? "warning"
          : payload.typeName === "ApplicationApproved"
            ? "success"
            : "info";
      showClientToast({
        type: toastType,
        title: payload.title,
        message: payload.body,
      });
    },
    [showClientToast, isScreenFocused]
  );

  // Server-persisted, real-time notifications via /api/v2/notifications + /hubs/notifications + sound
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
    userKey: clerkUser?.id ?? null,
    pageSize: 20,
    enabled: isScreenFocused && clerkUser !== null && clerkUser !== undefined,
    enableSound: isScreenFocused,
    onLiveNotification: handleLiveClientNotification,
  });

  // Active renewal fallback query (for licenses expiring soon)
  const { data: myAppsData } = api.useQuery<ApiResponse<PagedApplicationListDto>>(
    isScreenFocused && clerkUser !== null && clerkUser !== undefined
      ? "/api/v2/applications/me?pageNumber=1&pageSize=25"
      : null,
    { revalidateOnFocus: true, refreshInterval: isScreenFocused ? 60000 : 0 }
  );

  // Active Announcements published for clients (System-Wide + regions where client has transactions)
  const { announcements } = useClientAnnouncements({
    portal: clerkUser !== null && clerkUser !== undefined ? "client" : "public",
    revalidateOnFocus: isScreenFocused,
    refreshInterval: isScreenFocused ? 60000 : 0,
  });

  // Public System Configuration (General, Renewal, Security, Upload, Maintenance)
  const { config: publicConfig } = usePublicSystemConfig({
    revalidateOnFocus: isScreenFocused,
    refreshInterval: isScreenFocused ? 120000 : 0,
  });

  useEffect(() => {
    setConfiguredRenewalWindowDays(publicConfig.renewalMaxDaysBeforeExpiration);
  }, [publicConfig.renewalMaxDaysBeforeExpiration]);

  // Enforce configured SESSION_TIMEOUT_MINS idle session timeout on web with cross-tab activity sync
  useEffect(() => {
    if (
      Platform.OS !== "web" ||
      typeof window === "undefined" ||
      clerkUser === null ||
      clerkUser === undefined ||
      publicConfig.sessionTimeoutMins <= 0
    ) {
      return;
    }

    const timeoutMs = publicConfig.sessionTimeoutMins * 60 * 1000;
    let localLastActivityMs = Date.now();
    recordSharedActivity(localLastActivityMs, { force: true });

    const markActive = () => {
      const now = Date.now();
      localLastActivityMs = now;
      recordSharedActivity(now);
    };

    const windowEvents = ["mousemove", "keydown", "pointerdown", "touchstart", "input", "focus"];
    for (const evt of windowEvents) {
      window.addEventListener(evt, markActive, { passive: true });
    }
    if (typeof document !== "undefined") {
      document.addEventListener("scroll", markActive, { capture: true, passive: true });
    }

    const unsubscribeCrossTab = subscribeSharedActivity((sharedTs) => {
      if (sharedTs > localLastActivityMs) {
        localLastActivityMs = sharedTs;
      }
    });

    const intervalId = setInterval(() => {
      // Do not trigger global Clerk signOut from a backgrounded Client tab while the user may be active in Admin/Internal portals (Row 82)
      if (typeof document !== "undefined" && document.visibilityState !== "visible") {
        return;
      }
      const lastActivity = Math.max(localLastActivityMs, getSharedLastActivityTs());
      if (Date.now() - lastActivity >= timeoutMs) {
        clearInterval(intervalId);
        void signOut();
      }
    }, 5000);

    return () => {
      clearInterval(intervalId);
      unsubscribeCrossTab();
      for (const evt of windowEvents) {
        window.removeEventListener(evt, markActive);
      }
      if (typeof document !== "undefined") {
        document.removeEventListener("scroll", markActive, { capture: true });
      }
    };
  }, [clerkUser, publicConfig.sessionTimeoutMins, signOut]);

  const [selectedModalAnnouncement, setSelectedModalAnnouncement] = useState<SystemAnnouncementDto | null>(null);
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [readNotifIds, setReadNotifIds] = useState<Set<string>>(() => getStoredClientReadNotifs(clerkUser?.id));
  const [notifSortOrder, setNotifSortOrder] = useState<"newest" | "oldest">("newest");

  useEffect(() => {
    if (clerkUser?.id !== undefined) {
      setReadNotifIds(getStoredClientReadNotifs(clerkUser.id));
    }
  }, [clerkUser?.id]);

  const clientNotifications = useMemo(() => {
    const list: Array<{
      id: string;
      serverId?: string;
      appId?: string;
      title: string;
      description: string;
      timestamp?: string;
      type: "returned" | "payment" | "status" | "renewal" | "announcement";
      targetTab: "services" | "my-applications" | "settings";
      isRead: boolean;
      rawAnnouncement?: SystemAnnouncementDto;
    }> = [];

    // 1. Persisted server notifications (authoritative, real-time, cross-device read state)
    const serverCoveredAppIds = new Set<string>();
    for (const notif of serverNotifications) {
      let appId: string | undefined;
      if (typeof notif.actionUrl === "string") {
        const match = notif.actionUrl.match(/applicationId=([0-9a-fA-F-]{36})/);
        if (match && match[1]) {
          appId = match[1];
          serverCoveredAppIds.add(match[1]);
        }
      }

      let mappedType: "returned" | "payment" | "status" | "renewal" | "announcement" = "status";
      if (notif.typeName === "ApplicationReturned") mappedType = "returned";
      else if (notif.typeName === "ApplicationRenewalReminder") mappedType = "renewal";
      else if (notif.typeName === "SystemAnnouncement") mappedType = "announcement";
      else if (notif.title.toLowerCase().includes("payment required") || notif.title.toLowerCase().includes("order of payment")) {
        mappedType = "payment";
      }

      list.push({
        id: `srv_${notif.id}`,
        serverId: notif.id,
        appId,
        title: notif.title,
        description: notif.body,
        timestamp: notif.createdAt,
        type: mappedType,
        targetTab: "my-applications",
        isRead: notif.isRead,
      });
    }

    // 2. Active published announcements for client audience
    if (Array.isArray(announcements)) {
      const now = new Date();
      for (const ann of announcements) {
        if (!ann.isActive) continue;
        const aud = (ann.targetAudience || "").toLowerCase();
        const isForClients =
          aud.length === 0 ||
          aud.includes("all") ||
          aud.includes("client") ||
          aud.includes("applicant") ||
          aud.includes("public");
        if (!isForClients) continue;

        if (ann.startDate) {
          const s = new Date(ann.startDate);
          if (!isNaN(s.getTime()) && now < s) continue;
        }
        if (ann.endDate) {
          const e = new Date(ann.endDate);
          if (!isNaN(e.getTime()) && now > e) continue;
        }

        const notifId = `client_ann_${ann.id}`;
        const scopeLabel = getAnnouncementScopeLabel(ann);
        list.push({
          id: notifId,
          title: `[${scopeLabel}] ${ann.title}`,
          description: ann.message,
          timestamp: ann.createdAt,
          type: "announcement",
          targetTab: activeTab,
          isRead: readNotifIds.has(notifId),
          rawAnnouncement: ann,
        });
      }
    }

    // 3. Renewal / Expiry reminders (fixed so Approved/Completed apps are NEVER shadowed by old Approved SOAs)
    const payload = myAppsData?.data;
    const items: ApplicationSummaryDto[] = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.items)
      ? payload.items
      : [];

    for (const app of items) {
      if (app.status === "Approved" || app.status === "Completed") {
        const doc =
          Array.isArray(app.issuedDocumentDetails) && app.issuedDocumentDetails.length > 0
            ? app.issuedDocumentDetails.find((d) => d.expiryDate) ?? app.issuedDocumentDetails[0]
            : undefined;

        if (doc?.expiryDate && !app.hasActiveRenewal) {
          const expiry = new Date(doc.expiryDate);
          const now = new Date();
          const daysRemaining = Math.ceil((expiry.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
          if (daysRemaining <= publicConfig.renewalMaxDaysBeforeExpiration) {
            const isExpired = daysRemaining <= 0;
            const isOnDay = daysRemaining === 0;
            const expiryFormatted = expiry.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
            list.push({
              id: `client_renew_${app.id}`,
              appId: app.id,
              title: isExpired
                ? isOnDay
                  ? "Notice: Application Expired Today"
                  : "Notice: Application Expired"
                : `Permit/License Expiring Soon (${daysRemaining}d remaining)`,
              description: isExpired
                ? `Ref #${app.referenceNumber ?? app.applicationNumber ?? "N/A"}: Expired on ${expiryFormatted}. Please submit your renewal application.`
                : `Ref #${app.referenceNumber ?? app.applicationNumber ?? "N/A"}: Your ${doc.documentType || "license"} expires in ${daysRemaining} day(s) (${expiryFormatted}).`,
              timestamp: doc.issueDate ?? app.createdAt,
              type: "renewal",
              targetTab: "my-applications",
              isRead: readNotifIds.has(`client_renew_${app.id}`),
            });
          }
        }
      } else if (!serverCoveredAppIds.has(app.id)) {
        // Fallback only for historical applications created before UserNotification persistence existed
        const isInternalBounce =
          app.status === "ReturnedForEvaluation" ||
          app.status === "ReturnedForOp";
        const isPendingPayment =
          !isInternalBounce &&
          (app.status === "PendingPayment" ||
            (app.status !== "ForIssuance" &&
              app.status !== "Returned" &&
              Array.isArray(app.statementsOfAccount) &&
              app.statementsOfAccount.some((s: StatementOfAccountDto) => s.status === "Approved")));

        if (app.status === "Returned") {
          list.push({
            id: `client_ret_${app.id}`,
            appId: app.id,
            title: "Application Returned for Correction",
            description: `Ref #${app.referenceNumber ?? app.applicationNumber ?? "N/A"}: ${app.remarks ?? "Please check required corrections."}`,
            timestamp: app.createdAt,
            type: "returned",
            targetTab: "my-applications",
            isRead: readNotifIds.has(`client_ret_${app.id}`),
          });
        } else if (isPendingPayment) {
          list.push({
            id: `client_pay_${app.id}`,
            appId: app.id,
            title: "Payment Required – Order of Payment Ready",
            description: `Ref #${app.referenceNumber ?? app.applicationNumber ?? "N/A"}: Your Order of Payment is ready.`,
            timestamp: app.createdAt,
            type: "payment",
            targetTab: "my-applications",
            isRead: readNotifIds.has(`client_pay_${app.id}`),
          });
        }
      }
    }

    list.sort((a, b) => {
      const ta = a.timestamp ? new Date(a.timestamp).getTime() : 0;
      const tb = b.timestamp ? new Date(b.timestamp).getTime() : 0;
      const safeA = Number.isNaN(ta) ? 0 : ta;
      const safeB = Number.isNaN(tb) ? 0 : tb;
      return notifSortOrder === "newest" ? safeB - safeA : safeA - safeB;
    });

    return list;
  }, [serverNotifications, myAppsData, readNotifIds, announcements, activeTab, publicConfig.renewalMaxDaysBeforeExpiration, notifSortOrder]);

  const unreadCount = useMemo(() => {
    const localUnread = clientNotifications.filter((n) => !n.serverId && !n.isRead).length;
    return serverUnreadCount + localUnread;
  }, [clientNotifications, serverUnreadCount]);

  const markAllAsRead = useCallback(() => {
    void markAllServerNotifsAsRead();
    const nextSet = new Set(readNotifIds);
    for (const n of clientNotifications) {
      if (!n.serverId) {
        nextSet.add(n.id);
      }
    }
    setReadNotifIds(nextSet);
    saveStoredClientReadNotifs(nextSet, clerkUser?.id);
  }, [markAllServerNotifsAsRead, clientNotifications, readNotifIds, clerkUser?.id]);

  const markAsRead = useCallback(
    (id: string, serverId?: string) => {
      if (serverId !== undefined && serverId.length > 0) {
        void markServerNotifAsRead(serverId);
        return;
      }
      const nextSet = new Set(readNotifIds);
      nextSet.add(id);
      setReadNotifIds(nextSet);
      saveStoredClientReadNotifs(nextSet, clerkUser?.id);
    },
    [markServerNotifAsRead, readNotifIds, clerkUser?.id]
  );

  // Local UI States
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isNoticeDismissed, setIsNoticeDismissed] = useState(false);
  const [isLogoutConfirmVisible, setIsLogoutConfirmVisible] = useState(false);
  const [isProfileVisible, setIsProfileVisible] = useState(false);

  // User Profile
  const userProfile = useMemo(() => {
    if (clerkUser !== null && clerkUser !== undefined) {
      return {
        name:
          clerkUser.fullName ??
          clerkUser.primaryEmailAddress?.emailAddress?.split("@")[0] ??
          "Client User",
        email: clerkUser.primaryEmailAddress?.emailAddress ?? "",
      };
    }
    return null;
  }, [clerkUser]);

  const handleSignOutPress = () => {
    setIsLogoutConfirmVisible(true);
  };

  const handleConfirmSignOut = async () => {
    setIsLogoutConfirmVisible(false);
    try {
      await realTimeService.disconnectAll();
    } catch {
      // Ignore SignalR disconnect errors on sign-out
    }
    await signOut();
  };

  const handleTabClick = (targetTab: "services" | "my-applications" | "settings") => {
    if (targetTab === activeTab) return;

    const navigate = () => {
      if (targetTab === "services") {
        navigation.navigate("Services");
      } else if (targetTab === "my-applications") {
        navigation.navigate("MyApplications");
      } else {
        navigation.navigate("Settings");
      }
    };

    if (onBeforeNavigate) {
      onBeforeNavigate(targetTab, navigate);
    } else {
      navigate();
    }
  };

  const renderNotifPanelContent = () => (
    <>
      <View style={styles.clientNotifHeader}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1 }}>
          <Text style={styles.clientNotifTitle}>Notifications</Text>
          {unreadCount > 0 && (
            <View style={styles.clientUnreadBadge}>
              <Text style={styles.clientUnreadBadgeText}>{unreadCount} new</Text>
            </View>
          )}
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <TouchableOpacity
            onPress={() => setNotifSortOrder((prev) => (prev === "newest" ? "oldest" : "newest"))}
            accessibilityLabel={notifSortOrder === "newest" ? "Sort oldest first" : "Sort newest first"}
            style={{ flexDirection: "row", alignItems: "center", gap: 3, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, backgroundColor: "#F1F5F9" }}
          >
            <Icon
              name={notifSortOrder === "newest" ? "arrow-down" : "arrow-up"}
              size={11}
              color="#475569"
            />
            <Text style={{ fontSize: 11, fontWeight: "600", color: "#475569" }}>
              {notifSortOrder === "newest" ? "Newest" : "Oldest"}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={toggleSoundMuted}
            accessibilityLabel={soundMuted ? "Unmute sound" : "Mute sound"}
            style={{ padding: 2 }}
          >
            <Icon
              name={soundMuted ? "volume-x" : "volume-2"}
              size={14}
              color={soundMuted ? "#94A3B8" : "#2563EB"}
            />
          </TouchableOpacity>
          {!soundMuted && (
            <TouchableOpacity onPress={() => testSound("returned_application")}>
              <Text style={[styles.clientMarkAllText, { color: "#64748B" }]}>Test</Text>
            </TouchableOpacity>
          )}
          {unreadCount > 0 && (
            <TouchableOpacity onPress={markAllAsRead}>
              <Text style={styles.clientMarkAllText}>Mark all</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      <ScrollView
        style={{ maxHeight: 320 }}
        nestedScrollEnabled
        showsVerticalScrollIndicator
      >
        {clientNotifications.length === 0 ? (
          <View style={styles.clientNotifEmpty}>
            <Icon name="bell-off" size={24} color="#94A3B8" />
            <Text style={styles.clientNotifEmptyText}>
              No notifications right now
            </Text>
          </View>
        ) : (
          <>
          {clientNotifications.map((item) => (
            <TouchableOpacity
              key={item.id}
              onPress={() => {
                markAsRead(item.id, item.serverId);
                setIsNotifOpen(false);
                if (item.rawAnnouncement !== undefined) {
                  setSelectedModalAnnouncement(item.rawAnnouncement);
                  return;
                }
                if (item.appId !== undefined && item.appId !== null) {
                  openApplicationDetail(item.appId);
                }
                handleTabClick(item.targetTab);
              }}
              style={[
                styles.clientNotifItem,
                !item.isRead && styles.clientNotifItemUnread,
              ]}
              activeOpacity={0.7}
            >
              <View style={styles.clientNotifIconWrap}>
                <Icon
                  name={
                    item.type === "announcement"
                      ? "volume-2"
                      : item.type === "returned"
                      ? "alert-circle"
                      : item.type === "renewal"
                      ? "refresh-cw"
                      : item.type === "payment"
                      ? "credit-card"
                      : "file-text"
                  }
                  size={14}
                  color={
                    item.isRead
                      ? "#94A3B8"
                      : item.type === "announcement"
                      ? "#7C3AED"
                      : item.type === "renewal"
                      ? "#D97706"
                      : item.type === "returned"
                      ? "#EF4444"
                      : "#2563EB"
                  }
                />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                  <Text
                    style={[
                      styles.clientNotifItemTitle,
                      { fontWeight: item.isRead ? "500" : "700" },
                    ]}
                    numberOfLines={1}
                  >
                    {item.title}
                  </Text>
                  {!item.isRead && <View style={styles.clientUnreadDot} />}
                </View>
                <Text style={styles.clientNotifItemDesc} numberOfLines={2}>
                  {item.description}
                </Text>
                {item.timestamp !== undefined && (
                  <Text style={styles.clientNotifItemTime}>
                    {formatClientTimeAgo(item.timestamp)}
                  </Text>
                )}
              </View>
            </TouchableOpacity>
          ))}
          {hasMoreNotifications && (
            <TouchableOpacity
              onPress={() => void loadMoreNotifications()}
              style={{ paddingVertical: 10, alignItems: "center" }}
            >
              <Text style={styles.clientMarkAllText}>Load earlier</Text>
            </TouchableOpacity>
          )}
          </>
        )}
      </ScrollView>
    </>
  );

  return (
    <View style={styles.rootContainer}>
      {/* ── 1. Top Header ──────────────────────────────────────────────── */}
      <View
        style={[
          styles.topHeader,
          isMobile && { paddingHorizontal: isNarrowMobile ? 10 : 12 },
        ]}
      >
        <View style={[styles.logoWrapper, { flexShrink: 1, minWidth: 0 }]}>
          <Image
            source={ntcLogo}
            style={{
              width: isNarrowMobile ? 88 : isMobile ? 102 : 118,
              height: isNarrowMobile ? 26 : isMobile ? 30 : 34,
              marginRight: isNarrowMobile ? 4 : 6,
            }}
            resizeMode="contain"
          />
          {!isNarrowMobile && (
            <View style={{ flexDirection: "column", flexShrink: 1, minWidth: 0 }}>
              <View style={{ flexDirection: "row", alignItems: "center" }}>
                <View style={styles.goldBadgePill}>
                  <Text style={styles.goldBadgeText}>PORTAL</Text>
                </View>
              </View>
              {!isMobile && (
                <Text style={styles.brandAgencySubtext}>
                  National Telecommunications Commission · Republic of the Philippines
                </Text>
              )}
            </View>
          )}
        </View>

        {userProfile !== null && (
          <View
            style={[
              styles.headerRight,
              isNarrowMobile && { gap: 6 },
            ]}
          >
            {/* Notification Bell */}
            <View style={{ position: "relative" }}>
              <TouchableOpacity
                onPress={() => setIsNotifOpen((prev) => !prev)}
                style={[
                  styles.bellBtn,
                  isNarrowMobile && { width: 32, height: 32 },
                ]}
                activeOpacity={0.7}
              >
                <Icon name="bell" size={16} color="#FFFFFF" />
                {unreadCount > 0 && (
                  <View style={styles.bellBadge}>
                    <Text style={styles.bellBadgeText}>
                      {unreadCount > 9 ? "9+" : unreadCount}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>

              {/* Desktop Notifications Dropdown (>= 768px) */}
              {isNotifOpen && !isMobileNotif && (
                <>
                  <TouchableOpacity
                    style={styles.dropdownBackdrop}
                    onPress={() => setIsNotifOpen(false)}
                    activeOpacity={1}
                  />
                  <View
                    style={[
                      styles.clientNotifDropdown,
                      { width: notifDropdownWidth, right: 0, maxWidth: width - 24 },
                    ]}
                  >
                    {renderNotifPanelContent()}
                  </View>
                </>
              )}
            </View>

            <TouchableOpacity
              onPress={() => setIsProfileVisible(true)}
              style={[
                styles.profileAvatarBtn,
                isMobile && { paddingHorizontal: isNarrowMobile ? 3 : 5, paddingVertical: 3 },
              ]}
              activeOpacity={0.7}
            >
              <View
                style={[
                  styles.avatarCircle,
                  isNarrowMobile && { width: 30, height: 30, borderRadius: 15 },
                ]}
              >
                <Text style={[styles.avatarText, isNarrowMobile && { fontSize: 13 }]}>
                  {userProfile.name.charAt(0).toUpperCase()}
                </Text>
              </View>
              {!isMobile && (
                <Text style={{ color: "#ffffff", fontSize: 13, fontWeight: "600" }}>
                  {userProfile.name}
                </Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleSignOutPress}
              style={[
                styles.topLogoutBtn,
                isMobile && {
                  paddingHorizontal: isNarrowMobile ? 8 : 10,
                  paddingVertical: 0,
                  height: isNarrowMobile ? 32 : 34,
                  minWidth: isNarrowMobile ? 32 : 34,
                  justifyContent: "center",
                },
              ]}
              activeOpacity={0.8}
            >
              <Icon
                name="log-out"
                size={14}
                color="#FFFFFF"
                style={isMobile ? undefined : { marginRight: 6 }}
              />
              {!isMobile && <Text style={styles.topLogoutText}>Sign Out</Text>}
            </TouchableOpacity>
          </View>
        )}
      </View>

      {/* Mobile Notifications Modal Overlay (< 768px) */}
      <Modal
        visible={isNotifOpen && isMobileNotif}
        transparent
        animationType="fade"
        onRequestClose={() => setIsNotifOpen(false)}
      >
        <View style={styles.mobileNotifOverlay}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            onPress={() => setIsNotifOpen(false)}
            activeOpacity={1}
          />
          <View
            style={[
              styles.mobileNotifPanel,
              { top: 64 + (insets.top > 0 ? insets.top : 0) },
            ]}
          >
            {renderNotifPanelContent()}
          </View>
        </View>
      </Modal>

      {/* ── 2. Portal Maintenance Mode Banner (from System Configuration) ─ */}
      {publicConfig.clientMaintenanceMode && (
        <View
          style={{
            backgroundColor: "#FEF2F2",
            borderBottomWidth: 1,
            borderBottomColor: "#FECACA",
            paddingVertical: 10,
            paddingHorizontal: isMobile ? 12 : 20,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", flex: 1, gap: 10 }}>
            <Icon name="alert-triangle" size={16} color="#DC2626" />
            <Text
              style={{
                fontFamily: TYPOGRAPHY.fonts.primary,
                fontSize: 12,
                color: "#991B1B",
                lineHeight: 17,
                flex: 1,
              }}
            >
              <Text style={{ fontWeight: "700", color: "#7F1D1D" }}>
                {publicConfig.systemName} – Scheduled Maintenance Mode Active:{" "}
              </Text>
              The portal is currently undergoing scheduled system maintenance. New application submissions or status updates may experience temporary delays. For urgent inquiries, contact{" "}
              <Text style={{ fontWeight: "700" }}>{publicConfig.supportEmail}</Text>.
            </Text>
          </View>
        </View>
      )}

      {/* ── 2b. Active Published Announcement Banner (from API) ──────────── */}
      <ClientAnnouncementBanner
        userId={clerkUser?.id}
        isAuthenticated={clerkUser !== null && clerkUser !== undefined}
        isMobile={isMobile}
      />

      {/* ── 3. Dismissable Processing Hours Notice ────────────────────────── */}
      {!isNoticeDismissed && (
        <View style={[styles.noticeAlert, isMobile && { padding: 12, paddingRight: 10 }]}>
          <View style={{ flexDirection: "row", alignItems: "center", flex: 1, paddingRight: 12 }}>
            <Icon name="info" size={16} color="#d97706" style={{ marginRight: 10 }} />
            <Text style={styles.noticeText}>
              <Text style={{ fontWeight: "700", color: "#0F2C59" }}>Official NTC Processing Hours: </Text>
              Applications are processed on business weekdays, 8:00 AM–5:00 PM PST.
              Submissions outside operating hours will be queued for the next business day.
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => setIsNoticeDismissed(true)}
            style={{ padding: 4 }}
            activeOpacity={0.7}
          >
            <Icon name="x" size={16} color="#92400E" />
          </TouchableOpacity>
        </View>
      )}

      {/* ── 3. Main Body Area (Left Sidebar + Content) ────────────────────── */}
      <View style={styles.mainLayout}>
        {/* Left Sidebar Panel */}
        {showSidebar && !hideSidebar && (
          <View
            style={[
              styles.sidebar,
              isSidebarCollapsed && styles.sidebarCollapsed,
            ]}
          >
            <TouchableOpacity
              onPress={() => setIsSidebarCollapsed((prev) => !prev)}
              style={styles.collapseToggle}
            >
              <Icon
                name={isSidebarCollapsed ? "chevron-right" : "chevron-left"}
                size={16}
                color="#64748B"
              />
            </TouchableOpacity>

            <View style={styles.sidebarItems}>
              <TouchableOpacity
                onPress={() => handleTabClick("services")}
                style={[
                  styles.sidebarItem,
                  activeTab === "services" && styles.sidebarItemActive,
                ]}
                activeOpacity={0.8}
              >
                <Icon
                  name="radio"
                  size={20}
                  color={activeTab === "services" ? "#FFFFFF" : "#64748B"}
                />
                {!isSidebarCollapsed && (
                  <Text
                    style={
                      activeTab === "services"
                        ? styles.sidebarItemTextActive
                        : styles.sidebarItemText
                    }
                  >
                    Services
                  </Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => handleTabClick("my-applications")}
                style={[
                  styles.sidebarItem,
                  activeTab === "my-applications" && styles.sidebarItemActive,
                ]}
                activeOpacity={0.8}
              >
                <Icon
                  name="credit-card"
                  size={20}
                  color={activeTab === "my-applications" ? "#FFFFFF" : "#64748B"}
                />
                {!isSidebarCollapsed && (
                  <Text
                    style={
                      activeTab === "my-applications"
                        ? styles.sidebarItemTextActive
                        : styles.sidebarItemText
                    }
                  >
                    My Applications
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* Dynamic Content Body (Blocked during Maintenance Mode) */}
        <View style={{ flex: 1, minWidth: 0 }}>
          {publicConfig.clientMaintenanceMode ? (
            <View
              style={{
                flex: 1,
                justifyContent: "center",
                alignItems: "center",
                padding: 24,
                backgroundColor: "#F8FAFC",
              }}
            >
              <View
                style={{
                  width: "100%",
                  maxWidth: 440,
                  alignSelf: "center",
                  backgroundColor: "#FFFFFF",
                  borderRadius: 16,
                  padding: 24,
                  borderWidth: 1,
                  borderColor: "#FECACA",
                  alignItems: "center",
                  gap: 12,
                }}
              >
                <Icon name="lock" size={28} color="#DC2626" />
                <Text
                  style={{
                    fontFamily: TYPOGRAPHY.fonts.primary,
                    fontSize: 18,
                    fontWeight: "800",
                    color: "#0F172A",
                    textAlign: "center",
                  }}
                >
                  Account Interaction Disabled During Maintenance
                </Text>
                <Text
                  style={{
                    fontFamily: TYPOGRAPHY.fonts.primary,
                    fontSize: 13,
                    lineHeight: 19,
                    color: "#475569",
                    textAlign: "center",
                  }}
                >
                  {publicConfig.systemName} is currently under scheduled maintenance. All account actions, application filings, and payment submissions are locked until maintenance is completed.
                </Text>
              </View>
            </View>
          ) : (
            children
          )}
        </View>
      </View>

      {/* ── 4. Bottom Navigation Bar (Mobile & Portrait iPad <1024px) ────────────── */}
      {showBottomNav && !publicConfig.clientMaintenanceMode && (
        <View style={[
          styles.mobileBottomNav,
          {
            height: 56 + (insets.bottom > 0 ? insets.bottom : 0),
            paddingBottom: insets.bottom > 0 ? insets.bottom : 0,
          },
        ]}>
          <TouchableOpacity
            onPress={() => handleTabClick("services")}
            style={[
              styles.mobileNavItem,
              activeTab === "services" && styles.mobileNavItemActive,
            ]}
            activeOpacity={0.7}
          >
            <Icon
              name="radio"
              size={20}
              color={activeTab === "services" ? "#0F2C59" : "#64748B"}
            />
            <Text
              style={[
                styles.mobileNavText,
                activeTab === "services" && styles.mobileNavTextActive,
              ]}
            >
              Services
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => handleTabClick("my-applications")}
            style={[
              styles.mobileNavItem,
              activeTab === "my-applications" && styles.mobileNavItemActive,
            ]}
            activeOpacity={0.7}
          >
            <Icon
              name="credit-card"
              size={20}
              color={activeTab === "my-applications" ? "#0F2C59" : "#64748B"}
            />
            <Text
              style={[
                styles.mobileNavText,
                activeTab === "my-applications" && styles.mobileNavTextActive,
              ]}
            >
              My Applications
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => handleTabClick("settings")}
            style={[
              styles.mobileNavItem,
              activeTab === "settings" && styles.mobileNavItemActive,
            ]}
            activeOpacity={0.7}
          >
            <Icon
              name="settings"
              size={20}
              color={activeTab === "settings" ? "#0F2C59" : "#64748B"}
            />
            <Text
              style={[
                styles.mobileNavText,
                activeTab === "settings" && styles.mobileNavTextActive,
              ]}
            >
              Settings
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* ── 5. Footer Banner ────────────────────────────────────────────── */}
      <ClientFooter />

      {/* Profile Detail Modal */}
      <Modal
        visible={isProfileVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setIsProfileVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.profileCard, isMobile && { padding: 20 }]}>
            <View style={styles.profileAccentLine} />
            <View style={styles.profileHeader}>
              <View style={styles.profileIconContainer}>
                <Icon name="user" size={28} color="#2563EB" />
              </View>
              <Text style={styles.profileTitle}>User Profile</Text>
            </View>

            <View style={styles.profileDetails}>
              <View style={styles.profileDetailRow}>
                <Text style={styles.profileDetailLabel}>Full Name</Text>
                <Text style={styles.profileDetailValue}>{userProfile?.name || "N/A"}</Text>
              </View>
              <View style={styles.profileDetailRow}>
                <Text style={styles.profileDetailLabel}>Email Address</Text>
                <Text style={styles.profileDetailValue}>{userProfile?.email || "N/A"}</Text>
              </View>
            </View>

            <TouchableOpacity
              onPress={() => {
                setIsProfileVisible(false);
                handleTabClick("settings");
              }}
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                backgroundColor: "#F1F5F9",
                paddingVertical: 10,
                borderRadius: 8,
                marginBottom: 10,
              }}
              activeOpacity={0.7}
            >
              <Icon name="settings" size={16} color="#0F2C59" />
              <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13, fontWeight: "600", color: "#0F2C59" }}>
                Manage Account & Settings
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setIsProfileVisible(false)}
              style={styles.profileCloseButton}
            >
              <Text style={styles.profileCloseButtonText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Sign Out Confirmation Dialog */}
      <ConfirmationDialog
        visible={isLogoutConfirmVisible}
        title="Sign Out"
        message="Are you sure you want to sign out of your account?"
        iconName="log-out"
        onClose={() => setIsLogoutConfirmVisible(false)}
        actions={[
          {
            text: "Cancel",
            style: "cancel",
            onPress: () => setIsLogoutConfirmVisible(false),
          },
          {
            text: "Yes, Sign Out",
            style: "destructive",
            onPress: handleConfirmSignOut,
          },
        ]}
      />

      {/* Announcement Details Modal */}
      <ClientAnnouncementModal
        visible={selectedModalAnnouncement !== null}
        announcement={selectedModalAnnouncement}
        onClose={() => setSelectedModalAnnouncement(null)}
        onAcknowledge={(id) => markAsRead(`client_ann_${id}`)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  rootContainer: {
    flex: 1,
    backgroundColor: COLORS.bg,
    flexDirection: "column",
  },
  topHeader: {
    height: 64,
    backgroundColor: "#0F2C59",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SPACING[20],
    borderBottomWidth: 3,
    borderBottomColor: "#D97706",
    zIndex: 1000,
    elevation: 10,
    position: "relative",
    overflow: "visible",
    ...Platform.select({
      web: {
        backgroundImage: "linear-gradient(135deg, #0F2C59 0%, #1E3E62 60%, #1E40AF 100%)",
        boxShadow: "0 4px 16px rgba(15, 44, 89, 0.25)",
      },
    }),
  },
  logoWrapper: {
    flexDirection: "row",
    alignItems: "center",
  },
  goldBadgePill: {
    backgroundColor: "rgba(217, 119, 6, 0.25)",
    borderColor: "#F59E0B",
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginLeft: 8,
  },
  goldBadgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    fontWeight: "800",
    color: "#FCD34D",
    letterSpacing: 0.8,
  },
  brandAgencySubtext: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    color: "rgba(255, 255, 255, 0.75)",
    letterSpacing: 0.3,
    marginTop: 1,
  },
  headerRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    zIndex: 1001,
    position: "relative",
    overflow: "visible",
  },
  dropdownBackdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 9998,
    backgroundColor: "transparent",
  },
  bellBtn: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: "rgba(255, 255, 255, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.2)",
    justifyContent: "center",
    alignItems: "center",
    position: "relative",
  },
  bellBadge: {
    position: "absolute",
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: "#DC2626",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 4,
    borderWidth: 1.5,
    borderColor: "#0F2C59",
  },
  bellBadgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "700",
    lineHeight: 12,
  },
  clientNotifDropdown: {
    position: "absolute",
    top: 44,
    right: 0,
    width: 330,
    maxHeight: 390,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    backgroundColor: "#FFFFFF",
    zIndex: 99999,
    elevation: 25,
    overflow: "hidden",
    ...Platform.select({
      web: {
        boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.2), 0 10px 10px -5px rgba(0, 0, 0, 0.1)",
      },
    }),
  },
  mobileNotifOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.35)",
  },
  mobileNotifPanel: {
    position: "absolute",
    left: 12,
    right: 12,
    top: 64,
    maxHeight: 400,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    backgroundColor: "#FFFFFF",
    overflow: "hidden",
    elevation: 25,
    ...Platform.select({
      web: {
        boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.25), 0 10px 10px -5px rgba(0, 0, 0, 0.12)",
      },
    }),
  },
  clientNotifHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
    backgroundColor: "#FAFAFC",
  },
  clientNotifTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: "700",
    color: "#0F2C59",
  },
  clientUnreadBadge: {
    backgroundColor: "rgba(37, 99, 235, 0.1)",
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 10,
  },
  clientUnreadBadgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    fontWeight: "700",
    color: "#2563EB",
  },
  clientMarkAllText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: "600",
    color: "#2563EB",
  },
  clientNotifEmpty: {
    padding: 24,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  clientNotifEmptyText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: "#94A3B8",
  },
  clientNotifItem: {
    flexDirection: "row",
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
    gap: 10,
    alignItems: "flex-start",
    backgroundColor: "#FFFFFF",
  },
  clientNotifItemUnread: {
    backgroundColor: "#F8FAFC",
  },
  clientNotifIconWrap: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "rgba(37, 99, 235, 0.1)",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
    flexShrink: 0,
  },
  clientNotifItemTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: "#1E293B",
    flex: 1,
  },
  clientUnreadDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#2563EB",
  },
  clientNotifItemDesc: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    color: "#64748B",
    marginTop: 2,
    lineHeight: 15,
  },
  clientNotifItemTime: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 9,
    color: "#94A3B8",
    marginTop: 4,
  },
  profileAvatarBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 20,
    backgroundColor: "rgba(255, 255, 255, 0.12)",
  },
  avatarCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#FFFFFF",
    justifyContent: "center",
    alignItems: "center",
  },
  avatarText: {
    color: "#0F2C59",
    fontSize: 14,
    fontWeight: "bold",
  },
  topLogoutBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: "rgba(255,255,255,0.12)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.2)",
  },
  topLogoutText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    color: COLORS.neutral.white,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  noticeAlert: {
    backgroundColor: "#FFFBEB",
    borderColor: "#FDE68A",
    borderWidth: 1,
    borderLeftWidth: 4,
    borderLeftColor: "#D97706",
    padding: SPACING[16],
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  noticeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    color: "#0F2C59",
    lineHeight: 19,
    fontWeight: TYPOGRAPHY.weights.medium,
  },
  mainLayout: {
    flex: 1,
    flexDirection: "row",
  },
  sidebar: {
    width: 210,
    backgroundColor: "#FAFAFC",
    borderRightWidth: 1,
    borderRightColor: "#E2E8F0",
    paddingTop: SPACING[20],
    position: "relative",
    overflow: "visible",
  },
  sidebarCollapsed: {
    width: 64,
  },
  collapseToggle: {
    position: "absolute",
    right: -14,
    top: 24,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: COLORS.neutral.white,
    borderWidth: 1,
    borderColor: COLORS.neutral[200],
    justifyContent: "center",
    alignItems: "center",
    zIndex: 50,
    elevation: 3,
    ...Platform.select({
      web: {
        cursor: "pointer",
        boxShadow: "0 2px 4px rgba(0,0,0,0.08)",
      },
    }),
  },
  sidebarItems: {
    flexDirection: "column",
    paddingHorizontal: 10,
    gap: 8,
  },
  sidebarItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 10,
  },
  sidebarItemActive: {
    backgroundColor: "#0F2C59",
    borderLeftWidth: 4,
    borderLeftColor: "#F59E0B",
    ...Platform.select({
      web: {
        boxShadow: "0 4px 12px rgba(15, 44, 89, 0.18)",
      },
    }),
  },
  sidebarItemTextActive: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: "#FFFFFF",
    marginLeft: 12,
  },
  sidebarItemText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    fontWeight: TYPOGRAPHY.weights.medium,
    color: "#475569",
    marginLeft: 12,
  },
  mobileBottomNav: {
    height: 56,
    backgroundColor: "#FFFFFF",
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    paddingHorizontal: 16,
    shadowColor: "#0F2C59",
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 8,
  },
  mobileNavItem: {
    flex: 1,
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 6,
    gap: 2,
  },
  mobileNavItemActive: {
    borderTopWidth: 2,
    borderTopColor: "#0F2C59",
  },
  mobileNavText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: "600",
    color: "#64748B",
  },
  mobileNavTextActive: {
    color: "#0F2C59",
    fontWeight: "700",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.4)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  profileCard: {
    backgroundColor: "#FFFFFF",
    borderColor: "rgba(226, 232, 240, 0.8)",
    borderWidth: 1,
    borderRadius: 20,
    width: "100%",
    maxWidth: 420,
    padding: 32,
    position: "relative",
    overflow: "hidden",
    ...Platform.select({
      web: {
        boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)",
      },
    }),
  },
  profileAccentLine: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 4,
    backgroundColor: "#2563eb",
  },
  profileHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 24,
    gap: 16,
  },
  profileIconContainer: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: "#eff6ff",
    justifyContent: "center",
    alignItems: "center",
  },
  profileTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 20,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: "#0f172a",
    flex: 1,
  },
  profileDetails: {
    flexDirection: "column",
    gap: 16,
    marginBottom: 28,
  },
  profileDetailRow: {
    flexDirection: "column",
    gap: 4,
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
    paddingBottom: 10,
  },
  profileDetailLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: "#64748b",
    fontWeight: TYPOGRAPHY.weights.medium,
  },
  profileDetailValue: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    color: "#334155",
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  profileCloseButton: {
    height: 46,
    borderRadius: 8,
    backgroundColor: "#1d4ed8",
    alignItems: "center",
    justifyContent: "center",
    ...Platform.select({
      web: {
        cursor: "pointer",
      },
    }),
  },
  profileCloseButtonText: {
    color: "#FFFFFF",
    fontWeight: TYPOGRAPHY.weights.semibold,
    fontSize: 14,
  },
});
