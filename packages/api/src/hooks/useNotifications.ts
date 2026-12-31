import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSWRConfig } from 'swr';
import { useAuthenticatedSWR } from '../apiClient';
import { matchesSwrKeyPrefix, emitRealtimeDomainEvent } from '../services/apiActivityTracker';
import {
  PaginatedApiResponse,
  RealtimeNotificationPayload,
  UserNotificationDto,
} from '../types';
import { notificationService } from '../services/notificationService';
import { realTimeService } from '../services/realtimeService';
import { getLatestToken } from '../services/tokenManager';
import {
  installNotificationAudioUnlock,
  isNotificationSoundMuted,
  playNotificationSound,
  setNotificationSoundMuted,
} from '../utils/notificationSound';

export interface UseNotificationsOptions {
  tenantId?: string | null;
  userKey?: string | null;
  pageSize?: number;
  enabled?: boolean;
  enableSound?: boolean;
  onLiveNotification?: (notification: RealtimeNotificationPayload) => void;
}

export interface UseNotificationsResult {
  notifications: UserNotificationDto[];
  unreadCount: number;
  totalCount: number;
  isLoading: boolean;
  hasMore: boolean;
  soundMuted: boolean;
  toggleSoundMuted: () => void;
  testSound: (soundEvent?: 'incoming_application' | 'endorsed_application' | 'returned_application' | 'chat_message') => void;
  loadMore: () => Promise<void>;
  markAsRead: (notificationId: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  refresh: () => Promise<void>;
}

export function useNotifications(options?: UseNotificationsOptions): UseNotificationsResult {
  const tenantId = options?.tenantId ?? null;
  const userKey = options?.userKey ?? null;
  const pageSize = options?.pageSize ?? 20;
  const enabled = options?.enabled ?? true;
  const enableSound = options?.enableSound ?? true;

  const { mutate: globalMutate } = useSWRConfig();

  const onLiveRef = useRef(options?.onLiveNotification);
  onLiveRef.current = options?.onLiveNotification;

  const [extraItems, setExtraItems] = useState<UserNotificationDto[]>([]);
  const [liveItems, setLiveItems] = useState<UserNotificationDto[]>([]);
  const [pageNumber, setPageNumber] = useState(1);
  const [liveUnreadOverride, setLiveUnreadOverride] = useState<number | null>(null);
  const [soundMuted, setSoundMuted] = useState<boolean>(() => isNotificationSoundMuted(userKey));

  useEffect(() => {
    setSoundMuted(isNotificationSoundMuted(userKey));
  }, [userKey]);

  useEffect(() => {
    if (enabled && enableSound) {
      installNotificationAudioUnlock();
    }
  }, [enabled, enableSound]);

  const listUrl = useMemo(() => {
    if (!enabled) return null;
    const params = new URLSearchParams();
    params.append('pageNumber', '1');
    params.append('pageSize', String(pageSize));
    if (tenantId) params.append('tenantId', tenantId);
    return `/api/v2/notifications?${params.toString()}`;
  }, [enabled, tenantId, pageSize]);

  const unreadUrl = useMemo(() => {
    if (!enabled) return null;
    return tenantId
      ? `/api/v2/notifications/unread-count?tenantId=${encodeURIComponent(tenantId)}`
      : '/api/v2/notifications/unread-count';
  }, [enabled, tenantId]);

  const {
    data: firstPageRes,
    isLoading,
    mutate: mutateList,
  } = useAuthenticatedSWR<PaginatedApiResponse<UserNotificationDto>>(listUrl, () => getLatestToken(), {
    revalidateOnFocus: true,
    refreshInterval: 60000,
    dedupingInterval: 3000,
  });

  const {
    data: unreadRes,
    mutate: mutateUnread,
  } = useAuthenticatedSWR<{ succeeded: boolean; data: number }>(unreadUrl, () => getLatestToken(), {
    revalidateOnFocus: true,
    refreshInterval: 60000,
    dedupingInterval: 3000,
  });

  // Reset extra pages when tenant changes
  useEffect(() => {
    setExtraItems([]);
    setLiveItems([]);
    setPageNumber(1);
    setLiveUnreadOverride(null);
  }, [tenantId, userKey]);

  // Subscribe to real-time targeted /hubs/notifications events
  useEffect(() => {
    if (!enabled) return;

    const unsubNotif = realTimeService.onNotificationReceived((payload) => {
      // Ignore notifications scoped to a different tenant when a tenant is explicitly selected
      if (tenantId && payload.tenantId && payload.tenantId !== tenantId) {
        return;
      }

      const incoming: UserNotificationDto = {
        id: payload.id,
        userId: '',
        tenantId: payload.tenantId ?? null,
        type: payload.type,
        typeName: payload.typeName,
        soundEvent: payload.soundEvent,
        title: payload.title,
        body: payload.body,
        actionUrl: payload.actionUrl ?? null,
        isRead: payload.isRead,
        readAt: null,
        referenceId: payload.referenceId ?? null,
        createdAt: payload.createdAt,
      };

      setLiveItems((prev) => {
        if (prev.some((n) => n.id === incoming.id)) return prev;
        return [incoming, ...prev].slice(0, 50);
      });

      setLiveUnreadOverride((prev) => (prev !== null ? prev + 1 : null));

      if (enableSound) {
        playNotificationSound(payload.soundEvent, { userKey });
      }

      onLiveRef.current?.(payload);

      // Revalidate list, unread count, and relevant domain feeds immediately
      void mutateList();
      void mutateUnread();
      if (
        payload.typeName === 'ApplicationIncoming' ||
        payload.typeName === 'ApplicationEndorsed' ||
        payload.typeName === 'ApplicationReturned' ||
        payload.typeName === 'ApplicationStatusUpdate' ||
        payload.typeName === 'ApplicationApproved' ||
        payload.typeName === 'PaymentConfirmed'
      ) {
        void globalMutate(
          (key: unknown) =>
            matchesSwrKeyPrefix(key, [
              '/api/v2/applications',
              '/api/v2/orders-of-payment',
              '/api/v2/receipts',
            ]),
          undefined,
          { revalidate: true }
        );
        emitRealtimeDomainEvent('applications');
        emitRealtimeDomainEvent('receipts');
      } else if (payload.typeName === 'ChatMessage') {
        void globalMutate(
          (key: unknown) => matchesSwrKeyPrefix(key, ['/api/v2/chat/conversations']),
          undefined,
          { revalidate: true }
        );
        emitRealtimeDomainEvent('chat');
      } else if (payload.typeName === 'MeetingInvite') {
        void globalMutate(
          (key: unknown) => matchesSwrKeyPrefix(key, ['/api/v2/meetings']),
          undefined,
          { revalidate: true }
        );
        emitRealtimeDomainEvent('meetings');
      } else if (payload.typeName === 'SystemAnnouncement') {
        void globalMutate(
          (key: unknown) => matchesSwrKeyPrefix(key, ['/api/v2/announcements']),
          undefined,
          { revalidate: true }
        );
        emitRealtimeDomainEvent('announcements');
      }
    });

    const unsubUnread = realTimeService.onUnreadCountUpdated((count) => {
      if (typeof count === 'number' && Number.isFinite(count) && count >= 0) {
        setLiveUnreadOverride(count);
      }
    });

    return () => {
      unsubNotif();
      unsubUnread();
    };
  }, [enabled, enableSound, tenantId, userKey, mutateList, mutateUnread, globalMutate]);

  const notifications = useMemo(() => {
    const serverFirstPage = firstPageRes?.data ?? [];
    const seen = new Set<string>();
    const merged: UserNotificationDto[] = [];

    // Merge server-authoritative first page first, then any brand-new live items not yet in first page, then extra pages
    for (const item of liveItems) {
      if (!seen.has(item.id)) {
        const serverVersion = serverFirstPage.find((s) => s.id === item.id);
        merged.push(serverVersion ?? item);
        seen.add(item.id);
      }
    }
    for (const item of serverFirstPage) {
      if (!seen.has(item.id)) {
        merged.push(item);
        seen.add(item.id);
      }
    }
    for (const item of extraItems) {
      if (!seen.has(item.id)) {
        merged.push(item);
        seen.add(item.id);
      }
    }
    return merged;
  }, [firstPageRes, liveItems, extraItems]);

  const totalCount = firstPageRes?.totalCount ?? notifications.length;
  const serverUnread = unreadRes?.data;
  const unreadCount =
    liveUnreadOverride !== null
      ? liveUnreadOverride
      : typeof serverUnread === 'number'
      ? serverUnread
      : notifications.filter((n) => !n.isRead).length;

  const hasMore = notifications.length < totalCount;

  const loadMore = useCallback(async () => {
    if (!enabled || !hasMore) return;
    const nextPage = pageNumber + 1;
    try {
      const res = await notificationService.getMyNotifications({
        tenantId,
        pageNumber: nextPage,
        pageSize,
      });
      const pageItems = res.data;
      if (Array.isArray(pageItems) && pageItems.length > 0) {
        setExtraItems((prev) => {
          const ids = new Set(prev.map((p) => p.id));
          const fresh = pageItems.filter((d) => !ids.has(d.id));
          return [...prev, ...fresh];
        });
        setPageNumber(nextPage);
      }
    } catch {
      // Ignore transient load-more errors
    }
  }, [enabled, hasMore, pageNumber, tenantId, pageSize]);

  const markAsRead = useCallback(
    async (notificationId: string) => {
      const target = notifications.find((n) => n.id === notificationId);
      const wasUnread = target ? !target.isRead : false;

      // Optimistic local state update
      const nowIso = new Date().toISOString();
      setLiveItems((prev) =>
        prev.map((n) => (n.id === notificationId ? { ...n, isRead: true, readAt: nowIso } : n))
      );
      setExtraItems((prev) =>
        prev.map((n) => (n.id === notificationId ? { ...n, isRead: true, readAt: nowIso } : n))
      );
      if (wasUnread) {
        setLiveUnreadOverride((prev) => Math.max(0, (prev ?? unreadCount) - 1));
      }

      try {
        await notificationService.markAsRead(notificationId);
        await Promise.all([mutateList(), mutateUnread()]);
      } catch {
        await Promise.all([mutateList(), mutateUnread()]);
      }
    },
    [notifications, unreadCount, mutateList, mutateUnread]
  );

  const markAllAsRead = useCallback(async () => {
    const nowIso = new Date().toISOString();
    setLiveItems((prev) => prev.map((n) => ({ ...n, isRead: true, readAt: nowIso })));
    setExtraItems((prev) => prev.map((n) => ({ ...n, isRead: true, readAt: nowIso })));
    setLiveUnreadOverride(0);

    try {
      await notificationService.markAllAsRead(tenantId);
      await Promise.all([mutateList(), mutateUnread()]);
    } catch {
      await Promise.all([mutateList(), mutateUnread()]);
    }
  }, [tenantId, mutateList, mutateUnread]);

  const refresh = useCallback(async () => {
    setLiveUnreadOverride(null);
    await Promise.all([mutateList(), mutateUnread()]);
  }, [mutateList, mutateUnread]);

  const toggleSoundMuted = useCallback(() => {
    setSoundMuted((prev) => {
      const next = !prev;
      setNotificationSoundMuted(next, userKey);
      return next;
    });
  }, [userKey]);

  const testSound = useCallback(
    (
      soundEvent:
        | 'incoming_application'
        | 'endorsed_application'
        | 'returned_application'
        | 'chat_message' = 'incoming_application'
    ) => {
      playNotificationSound(soundEvent, { userKey, bypassCooldown: true });
    },
    [userKey]
  );

  return {
    notifications,
    unreadCount,
    totalCount,
    isLoading,
    hasMore,
    soundMuted,
    toggleSoundMuted,
    testSound,
    loadMore,
    markAsRead,
    markAllAsRead,
    refresh,
  };
}
