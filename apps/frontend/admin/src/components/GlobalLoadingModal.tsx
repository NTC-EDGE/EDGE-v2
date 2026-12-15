"use client";

import React, { useEffect, useRef, useState } from "react";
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
  const [rendered, setRendered] = useState(false);
  const [visible, setVisible] = useState(false);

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
  const isVisibleRef = useRef<boolean>(false);

  const hasMutationOrManual = activeMutations > 0 || manualBusyCount > 0;
  const hasAnyBusy = isPrimaryOwner && (hasMutationOrManual || activeForegroundGets > 0);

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

    if (hasAnyBusy) {
      clearHideTimers();
      if (isVisibleRef.current) {
        setVisible(true);
        return;
      }

      const delay = hasMutationOrManual ? 80 : 220;
      if (showTimerRef.current === null) {
        showTimerRef.current = setTimeout(() => {
          showTimerRef.current = null;
          isVisibleRef.current = true;
          shownAtRef.current = Date.now();
          setRendered(true);
          requestAnimationFrame(() => setVisible(true));
        }, delay);
      }
      return;
    }

    clearShowTimer();
    if (!isVisibleRef.current) return;

    const elapsed = Date.now() - shownAtRef.current;
    const waitRemaining = Math.max(0, 180 - elapsed);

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
      }, 160);
    }, waitRemaining);
  }, [hasAnyBusy, hasMutationOrManual]);

  useEffect(() => {
    return () => {
      if (showTimerRef.current !== null) clearTimeout(showTimerRef.current);
      if (hideTimerRef.current !== null) clearTimeout(hideTimerRef.current);
      if (unmountTimerRef.current !== null) clearTimeout(unmountTimerRef.current);
    };
  }, []);

  if (!isPrimaryOwner || !rendered) {
    return null;
  }

  return (
    <div
      role="status"
      aria-label={statusLabel}
      aria-busy={visible}
      className={`fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/40 backdrop-blur-[3px] transition-opacity duration-150 ${
        visible ? "opacity-100" : "opacity-0 pointer-events-none"
      }`}
    >
      <div className="w-[196px] rounded-[20px] border border-slate-200/90 dark:border-slate-700/80 bg-white/98 dark:bg-slate-900/98 px-5 py-6 shadow-2xl flex flex-col items-center gap-3">
        <div className="relative h-20 w-20 flex items-center justify-center">
          <div className="absolute h-16 w-16 rounded-full bg-blue-500/20 dark:bg-blue-400/20 animate-pulse" />
          <div
            className="absolute h-20 w-20 rounded-full border-[3px] border-blue-900/15 dark:border-slate-700/60 border-t-blue-800 border-r-blue-500 dark:border-t-blue-400 dark:border-r-sky-300 animate-spin"
            style={{ animationDuration: "1.35s" }}
          />
          <div
            className="absolute h-16 w-16 rounded-full border-[1.5px] border-transparent border-b-blue-500/80 border-l-blue-800/70 dark:border-b-sky-300/80 dark:border-l-blue-400/70 animate-spin"
            style={{ animationDuration: "2.2s", animationDirection: "reverse" }}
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

        <p className="text-[13px] font-semibold tracking-wide text-slate-800 dark:text-slate-100 text-center truncate w-full">
          {statusLabel}
        </p>
      </div>
    </div>
  );
}
