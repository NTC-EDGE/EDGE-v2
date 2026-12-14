"use client";

import React, { Suspense, useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useApiActivity } from "@edge/api";
import { EDGE_LOGO_DARK_DATA_URI, EDGE_LOGO_LIGHT_DATA_URI } from "./edgeLogoDataUri";

const mountedAdminModalOwners: number[] = [];
const adminOwnerListeners = new Set<() => void>();
let nextAdminModalOwnerId = 1;

function notifyAdminModalOwners(): void {
  adminOwnerListeners.forEach((listener) => {
    listener();
  });
}

function claimAdminModalOwnership(ownerId: number): () => void {
  if (!mountedAdminModalOwners.includes(ownerId)) {
    mountedAdminModalOwners.push(ownerId);
    notifyAdminModalOwners();
  }
  return () => {
    const idx = mountedAdminModalOwners.indexOf(ownerId);
    if (idx !== -1) {
      mountedAdminModalOwners.splice(idx, 1);
      notifyAdminModalOwners();
    }
  };
}

function isPrimaryAdminModalOwner(ownerId: number): boolean {
  return mountedAdminModalOwners.length > 0 && mountedAdminModalOwners[0] === ownerId;
}

function RouteTransitionWatcher({ onRouteChange }: { onRouteChange: () => void }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const searchKey = searchParams.toString();

  useEffect(() => {
    onRouteChange();
  }, [pathname, searchKey, onRouteChange]);

  return null;
}

export function GlobalLoadingModal() {
  const { activeMutations, activeForegroundGets, manualBusyCount, manualMessage } = useApiActivity();
  const ownerIdRef = useRef<number | null>(null);
  if (ownerIdRef.current === null) {
    ownerIdRef.current = nextAdminModalOwnerId;
    nextAdminModalOwnerId += 1;
  }
  const ownerId = ownerIdRef.current;

  const [isPrimaryOwner, setIsPrimaryOwner] = useState(true);
  const [logoFailed, setLogoFailed] = useState(false);
  const [isNavigating, setIsNavigating] = useState(false);
  const [rendered, setRendered] = useState(false);
  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState(14);

  useEffect(() => {
    const release = claimAdminModalOwnership(ownerId);
    setIsPrimaryOwner(isPrimaryAdminModalOwner(ownerId));
    const listener = () => {
      setIsPrimaryOwner(isPrimaryAdminModalOwner(ownerId));
    };
    adminOwnerListeners.add(listener);
    return () => {
      adminOwnerListeners.delete(listener);
      release();
    };
  }, [ownerId]);

  const shownAtRef = useRef<number>(0);
  const showTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unmountTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const navFailsafeRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const creepTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isVisibleRef = useRef<boolean>(false);

  // Track internal link clicks for Next.js App Router transitions
  useEffect(() => {
    const handleClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target === "_blank" || anchor.hasAttribute("download")) return;

      try {
        const nextUrl = new URL(anchor.href, window.location.href);
        if (nextUrl.origin !== window.location.origin) return;
        if (nextUrl.pathname === window.location.pathname && nextUrl.search === window.location.search) {
          return;
        }
        setIsNavigating(true);
        if (navFailsafeRef.current !== null) clearTimeout(navFailsafeRef.current);
        navFailsafeRef.current = setTimeout(() => {
          setIsNavigating(false);
        }, 12000);
      } catch {
        // Ignore malformed href
      }
    };

    document.addEventListener("click", handleClick, true);
    return () => {
      document.removeEventListener("click", handleClick, true);
      if (navFailsafeRef.current !== null) clearTimeout(navFailsafeRef.current);
    };
  }, []);

  const handleRouteSettled = React.useCallback(() => {
    setIsNavigating(false);
    if (navFailsafeRef.current !== null) {
      clearTimeout(navFailsafeRef.current);
      navFailsafeRef.current = null;
    }
  }, []);

  const hasMutationOrManual = activeMutations > 0 || manualBusyCount > 0;
  const hasAnyBusy =
    isPrimaryOwner && (hasMutationOrManual || activeForegroundGets > 0 || isNavigating);

  const statusLabel =
    manualMessage !== null && manualMessage.trim().length > 0
      ? manualMessage.trim()
      : activeMutations > 0
        ? "Processing..."
        : "Loading...";

  useEffect(() => {
    const clearShowTimer = () => {
      if (showTimerRef.current !== null) {
        clearTimeout(showTimerRef.current);
        showTimerRef.current = null;
      }
    };

    const clearHideTimers = () => {
      if (hideTimerRef.current !== null) {
        clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      if (unmountTimerRef.current !== null) {
        clearTimeout(unmountTimerRef.current);
        unmountTimerRef.current = null;
      }
    };

    const stopCreep = () => {
      if (creepTimerRef.current !== null) {
        clearInterval(creepTimerRef.current);
        creepTimerRef.current = null;
      }
    };

    const startCreep = () => {
      stopCreep();
      creepTimerRef.current = setInterval(() => {
        setProgress((prev) => {
          const remaining = 92 - prev;
          if (remaining <= 0.5) return prev;
          return Math.min(92, prev + Math.max(1.8, remaining * 0.17));
        });
      }, 360);
    };

    if (hasAnyBusy) {
      clearHideTimers();
      if (isVisibleRef.current) {
        setVisible(true);
        if (creepTimerRef.current === null) {
          startCreep();
        }
        return;
      }

      const delay = hasMutationOrManual ? 80 : isNavigating ? 120 : 220;
      if (showTimerRef.current === null) {
        showTimerRef.current = setTimeout(() => {
          showTimerRef.current = null;
          isVisibleRef.current = true;
          shownAtRef.current = Date.now();
          setProgress(14);
          setRendered(true);
          requestAnimationFrame(() => setVisible(true));
          startCreep();
        }, delay);
      }
      return;
    }

    clearShowTimer();
    if (!isVisibleRef.current) return;

    stopCreep();
    setProgress(100);
    const elapsed = Date.now() - shownAtRef.current;
    const waitRemaining = Math.max(0, 400 - elapsed);

    clearHideTimers();
    hideTimerRef.current = setTimeout(() => {
      hideTimerRef.current = null;
      isVisibleRef.current = false;
      setVisible(false);
      unmountTimerRef.current = setTimeout(() => {
        unmountTimerRef.current = null;
        if (!isVisibleRef.current) {
          setRendered(false);
        }
      }, 200);
    }, waitRemaining + 140);
  }, [hasAnyBusy, hasMutationOrManual, isNavigating]);

  useEffect(() => {
    return () => {
      if (showTimerRef.current !== null) clearTimeout(showTimerRef.current);
      if (hideTimerRef.current !== null) clearTimeout(hideTimerRef.current);
      if (unmountTimerRef.current !== null) clearTimeout(unmountTimerRef.current);
      if (creepTimerRef.current !== null) clearInterval(creepTimerRef.current);
    };
  }, []);

  const roundedProgress = Math.min(100, Math.max(0, Math.round(progress)));

  return (
    <>
      <Suspense fallback={null}>
        <RouteTransitionWatcher onRouteChange={handleRouteSettled} />
      </Suspense>

      {isPrimaryOwner && rendered ? (
        <div
          role="progressbar"
          aria-label={statusLabel}
          aria-valuenow={roundedProgress}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-busy="true"
          className={`fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/45 backdrop-blur-[4px] transition-opacity duration-200 ${
            visible ? "opacity-100" : "opacity-0 pointer-events-none"
          }`}
        >
          <div className="w-[260px] rounded-[20px] border border-slate-200/90 dark:border-slate-700/80 bg-white/98 dark:bg-slate-900/98 px-5 py-6 shadow-2xl flex flex-col items-center gap-4">
            <div className="relative h-20 w-20 flex items-center justify-center">
              <div className="absolute h-16 w-16 rounded-full bg-blue-500/20 dark:bg-blue-400/20 animate-pulse" />
              <div
                className="absolute h-20 w-20 rounded-full border-[3px] border-blue-900/15 dark:border-slate-700/60 border-t-blue-800 border-r-blue-500 dark:border-t-blue-400 dark:border-r-sky-300 animate-spin"
                style={{ animationDuration: "1.45s" }}
              />
              <div
                className="absolute h-16 w-16 rounded-full border-[1.5px] border-transparent border-b-blue-500/80 border-l-blue-800/70 dark:border-b-sky-300/80 dark:border-l-blue-400/70 animate-spin"
                style={{ animationDuration: "2.4s", animationDirection: "reverse" }}
              />
              {logoFailed ? (
                <span className="relative rounded-md border border-blue-700 dark:border-blue-400 px-1.5 py-0.5 text-[11px] font-bold tracking-wider text-blue-700 dark:text-blue-400">
                  EDGE
                </span>
              ) : (
                <>
                  <img
                    src={EDGE_LOGO_LIGHT_DATA_URI}
                    alt="EDGE"
                    onError={() => setLogoFailed(true)}
                    className="relative h-7 w-[52px] object-contain dark:hidden animate-pulse"
                  />
                  <img
                    src={EDGE_LOGO_DARK_DATA_URI}
                    alt="EDGE"
                    onError={() => setLogoFailed(true)}
                    className="relative hidden h-7 w-[52px] object-contain dark:block animate-pulse"
                  />
                </>
              )}
            </div>

            <div className="w-full space-y-2">
              <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-slate-800 border border-slate-300/90 dark:border-slate-700 overflow-hidden shadow-inner">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-blue-800 via-blue-600 to-sky-400 dark:from-blue-500 dark:via-blue-400 dark:to-sky-300 transition-[width] duration-300 ease-out shadow-[0_0_10px_rgba(37,99,235,0.45)]"
                  style={{ width: `${roundedProgress}%` }}
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <p className="text-[13px] font-semibold tracking-wide text-slate-800 dark:text-slate-100 truncate">
                  {statusLabel}
                </p>
                <span className="text-xs font-bold tabular-nums text-blue-700 dark:text-blue-300 shrink-0">
                  {roundedProgress}%
                </span>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
