"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import { useAuth, useUser } from "@clerk/nextjs";
import {
  Bell,
  BellOff,
  CheckCheck,
  Inbox,
  LifeBuoy,
  MessageSquare,
  RotateCcw,
  Send,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  RealtimeNotificationPayload,
  realTimeService,
  useNotifications,
} from "@edge/api";
import { showToast } from "@/components/ui/toast-notification";

const DROPDOWN_MAX_WIDTH = 360;
const VIEWPORT_GUTTER = 12;
const TRIGGER_GAP = 8;

interface DropdownPosition {
  top: number;
  left: number;
  width: number;
  maxListHeight: number;
}

function formatRelativeTime(isoDate: string): string {
  const dt = new Date(isoDate);
  if (Number.isNaN(dt.getTime())) return "Just now";
  const mins = Math.floor((Date.now() - dt.getTime()) / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function computeDropdownPosition(triggerEl: HTMLButtonElement): DropdownPosition {
  const rect = triggerEl.getBoundingClientRect();
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;

  const width = Math.min(DROPDOWN_MAX_WIDTH, Math.max(240, viewportWidth - VIEWPORT_GUTTER * 2));
  const idealLeft = rect.right - width;
  const maxLeft = Math.max(VIEWPORT_GUTTER, viewportWidth - width - VIEWPORT_GUTTER);
  const left = Math.min(Math.max(idealLeft, VIEWPORT_GUTTER), maxLeft);
  const top = Math.min(rect.bottom + TRIGGER_GAP, Math.max(VIEWPORT_GUTTER, viewportHeight - 160));
  const maxListHeight = Math.min(340, Math.max(160, viewportHeight - top - 64));

  return { top, left, width, maxListHeight };
}

export function AdminNotificationBell() {
  const router = useRouter();
  const pathname = usePathname();
  const { isSignedIn } = useAuth();
  const { user } = useUser();
  // Store the pathname where the popover was opened so route changes auto-dismiss without an effect
  const [openedPathname, setOpenedPathname] = useState<string | null>(null);
  const [position, setPosition] = useState<DropdownPosition | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  const isOpen = openedPathname === pathname;

  const closeDropdown = useCallback(() => {
    setOpenedPathname(null);
  }, []);

  const toggleDropdown = useCallback(() => {
    if (openedPathname === pathname) {
      setOpenedPathname(null);
      return;
    }
    if (typeof window !== "undefined" && triggerRef.current !== null) {
      setPosition(computeDropdownPosition(triggerRef.current));
    }
    setOpenedPathname(pathname);
  }, [openedPathname, pathname]);

  // Disconnect SignalR cleanly if user signs out
  useEffect(() => {
    if (isSignedIn === false) {
      void realTimeService.disconnectAll();
    }
  }, [isSignedIn]);

  // Keep anchored on resize/scroll and dismiss on outside click or Escape
  useEffect(() => {
    if (!isOpen) return;

    const onPointerDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }
      const insideTrigger = triggerRef.current !== null && triggerRef.current.contains(target);
      const insideDropdown = dropdownRef.current !== null && dropdownRef.current.contains(target);
      if (!insideTrigger && !insideDropdown) {
        closeDropdown();
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeDropdown();
      }
    };

    const onReposition = () => {
      if (triggerRef.current !== null) {
        setPosition(computeDropdownPosition(triggerRef.current));
      }
    };

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  }, [isOpen, closeDropdown]);

  const handleLiveNotification = useCallback((payload: RealtimeNotificationPayload) => {
    const msg = payload.body ? `${payload.title} — ${payload.body}` : payload.title;
    if (payload.typeName === "ApplicationReturned") {
      showToast.info(msg);
    } else {
      showToast.success(msg);
    }
  }, []);

  const {
    notifications,
    unreadCount,
    hasMore,
    loadMore,
    markAsRead,
    markAllAsRead,
    soundMuted,
    toggleSoundMuted,
    testSound,
  } = useNotifications({
    userKey: user?.id ?? null,
    pageSize: 20,
    enabled: Boolean(isSignedIn),
    enableSound: true,
    onLiveNotification: handleLiveNotification,
  });

  const renderIcon = (typeName: string, isRead: boolean) => {
    const colorClass = isRead
      ? "text-slate-400"
      : typeName === "ApplicationReturned"
      ? "text-amber-500"
      : typeName === "ApplicationEndorsed"
      ? "text-emerald-600 dark:text-emerald-400"
      : "text-indigo-600 dark:text-indigo-400";

    if (typeName === "SupportTicketUpdate") return <LifeBuoy className={`w-4 h-4 ${colorClass}`} />;
    if (typeName === "ChatMessage") return <MessageSquare className={`w-4 h-4 ${colorClass}`} />;
    if (typeName === "ApplicationReturned") return <RotateCcw className={`w-4 h-4 ${colorClass}`} />;
    if (typeName === "ApplicationEndorsed") return <Send className={`w-4 h-4 ${colorClass}`} />;
    return <Inbox className={`w-4 h-4 ${colorClass}`} />;
  };

  const dropdownPortal =
    isOpen && position !== null && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={dropdownRef}
            role="dialog"
            aria-label="Notifications"
            style={{
              top: position.top,
              left: position.left,
              width: position.width,
            }}
            className="fixed z-[45] rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-900 dark:text-white">
                  Notifications
                </span>
                {unreadCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold">
                    {unreadCount} new
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleSoundMuted}
                  title={soundMuted ? "Unmute sound" : "Mute sound"}
                  className="p-1 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  {soundMuted ? (
                    <VolumeX className="w-3.5 h-3.5" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                  )}
                </button>
                {!soundMuted && (
                  <button
                    type="button"
                    onClick={() => testSound("incoming_application")}
                    className="text-[11px] font-medium text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400"
                  >
                    Test
                  </button>
                )}
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void markAllAsRead()}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    <span>Mark all</span>
                  </button>
                )}
              </div>
            </div>

            <div
              style={{ maxHeight: position.maxListHeight }}
              className="overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70"
            >
              {notifications.length === 0 ? (
                <div className="py-10 px-4 text-center text-slate-400">
                  <BellOff className="w-6 h-6 mx-auto mb-2 text-slate-400" />
                  <p className="text-xs font-medium">No notifications right now</p>
                </div>
              ) : (
                <>
                  {notifications.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        void markAsRead(item.id);
                        closeDropdown();
                        if (item.actionUrl && item.actionUrl.startsWith("/")) {
                          router.push(item.actionUrl);
                        }
                      }}
                      className={`w-full text-left px-4 py-3 flex items-start gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors ${
                        !item.isRead ? "bg-indigo-50/40 dark:bg-indigo-950/20" : ""
                      }`}
                    >
                      <div className="mt-0.5 shrink-0">
                        {renderIcon(item.typeName, item.isRead)}
                      </div>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <p
                            className={`text-xs truncate ${
                              item.isRead
                                ? "font-medium text-slate-700 dark:text-slate-300"
                                : "font-bold text-slate-900 dark:text-white"
                            }`}
                          >
                            {item.title}
                          </p>
                          {!item.isRead && (
                            <span className="w-2 h-2 rounded-full bg-indigo-600 shrink-0" />
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                          {item.body}
                        </p>
                        <p className="text-[10px] text-slate-400">
                          {formatRelativeTime(item.createdAt)}
                        </p>
                      </div>
                    </button>
                  ))}
                  {hasMore && (
                    <div className="py-2 text-center">
                      <button
                        type="button"
                        onClick={() => void loadMore()}
                        className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                      >
                        Load earlier
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={toggleDropdown}
        aria-label="Notifications"
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        className="relative p-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {dropdownPortal}
    </div>
  );
}
