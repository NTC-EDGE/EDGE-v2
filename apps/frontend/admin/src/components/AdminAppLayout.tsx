"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { Toaster } from "sonner";
import { recordSharedActivity } from "@edge/api";
import { SidebarNav } from "@/components/SidebarNav";
import { BackendStatusIndicator } from "@/components/BackendStatusIndicator";
import { ForbiddenAccessToast } from "@/components/ForbiddenAccessToast";
import { ThemeToggle } from "@/components/ThemeToggle";
import { AdminNotificationBell } from "@/components/AdminNotificationBell";
import { GlobalLoadingModal } from "@/components/GlobalLoadingModal";
import { UserButton } from "@clerk/nextjs";

import { AdminAuthGuard } from "@/components/AdminAuthGuard";

export function AdminAppLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isAuthPage = pathname.startsWith("/sign-in") || pathname.startsWith("/sign-up");

  // Broadcast throttled admin user activity to shared localStorage so background Internal/Client tabs never kill the Clerk session
  useEffect(() => {
    if (isAuthPage || typeof window === "undefined") {
      return;
    }

    recordSharedActivity(Date.now(), { force: true });
    const markActive = () => {
      recordSharedActivity(Date.now());
    };

    const windowEvents = ["mousemove", "keydown", "pointerdown", "touchstart", "input", "focus"];
    for (const evt of windowEvents) {
      window.addEventListener(evt, markActive, { passive: true });
    }
    if (typeof document !== "undefined") {
      document.addEventListener("scroll", markActive, { capture: true, passive: true });
    }

    return () => {
      for (const evt of windowEvents) {
        window.removeEventListener(evt, markActive);
      }
      if (typeof document !== "undefined") {
        document.removeEventListener("scroll", markActive, { capture: true });
      }
    };
  }, [isAuthPage]);

  return (
    <>
      <GlobalLoadingModal />
      {isAuthPage ? (
        <main className="h-full w-full overflow-y-auto bg-background">
          <Toaster position="top-right" richColors closeButton />
          {children}
        </main>
      ) : (
        <AdminAuthGuard>
          <div className="h-full w-full flex flex-col md:flex-row overflow-hidden">
            {/* Sidebar Navigation */}
            <SidebarNav />

            {/* Global Toaster & 403 Listener */}
            <Toaster position="top-right" richColors closeButton />
            <ForbiddenAccessToast />

            {/* Main Area */}
            <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
              {/* Top Header */}
              <header className="relative z-30 h-16 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 px-4 md:px-6 bg-white/80 dark:bg-slate-900/80 backdrop-blur-md flex-shrink-0 transition-colors duration-200">
                <div className="min-w-0 flex-1">
                  <BackendStatusIndicator />
                </div>
                <div className="flex items-center gap-2 sm:gap-4 shrink-0">
                  <AdminNotificationBell />
                  <ThemeToggle />
                  <UserButton />
                </div>
              </header>

              {/* Content Area */}
              <main className="flex-1 overflow-y-auto p-4 md:p-6 bg-background">
                <div className="w-full space-y-6">
                  {children}
                </div>
              </main>
            </div>
          </div>
        </AdminAuthGuard>
      )}
    </>
  );
}
