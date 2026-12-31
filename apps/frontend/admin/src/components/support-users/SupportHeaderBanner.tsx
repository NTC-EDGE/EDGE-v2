import React from "react";
import { LifeBuoy, User, Lock, ShieldCheck, Ticket, RefreshCw, Loader2 } from "lucide-react";
import { AdminPageHeader } from "@/components/ui/page-header";

interface SupportHeaderBannerProps {
  metrics: {
    total: number;
    locked: number;
    mfaCount: number;
    openTickets: number;
  };
  onSyncClerk?: () => Promise<void>;
  syncLoading?: boolean;
}

export function SupportHeaderBanner({ metrics, onSyncClerk, syncLoading = false }: SupportHeaderBannerProps) {
  return (
    <AdminPageHeader
      title="Global User Directory"
      description="Search and diagnose accounts, lockouts, sessions, and regional access across all offices."
      icon={LifeBuoy}
      accent="cyan"
      actions={
        onSyncClerk !== undefined ? (
          <button
            type="button"
            onClick={() => {
              void onSyncClerk();
            }}
            disabled={syncLoading}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-medium text-sm shadow-sm transition-all duration-200 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
          >
            {syncLoading ? (
              <Loader2 className="w-4 h-4 animate-spin text-white" />
            ) : (
              <RefreshCw className="w-4 h-4 text-white" />
            )}
            <span>{syncLoading ? "Syncing Users..." : "Sync Directory Users"}</span>
          </button>
        ) : undefined
      }
    >
      {/* Global Key Metrics Dashboard */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl bg-slate-50/80 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/80">
          <div className="text-xs text-slate-600 dark:text-slate-400 font-medium flex items-center justify-between">
            <span>Total Global Users</span>
            <User className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1">{metrics.total}</div>
          <div className="text-[10px] text-slate-500 mt-0.5">Across all regions</div>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-50/80 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/80">
          <div className="text-xs text-slate-600 dark:text-slate-400 font-medium flex items-center justify-between">
            <span>Locked Accounts</span>
            <Lock className="w-4 h-4 text-rose-500 dark:text-rose-400" />
          </div>
          <div className="text-2xl font-bold text-rose-600 dark:text-rose-400 mt-1">{metrics.locked}</div>
          <div className="text-[10px] text-rose-600/80 dark:text-rose-500/80 mt-0.5">Require Support Unlock</div>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-50/80 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/80">
          <div className="text-xs text-slate-600 dark:text-slate-400 font-medium flex items-center justify-between">
            <span>MFA Enrolled</span>
            <ShieldCheck className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
          </div>
          <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
            {metrics.total > 0 ? `${Math.round((metrics.mfaCount / metrics.total) * 100)}%` : "0%"}
          </div>
          <div className="text-[10px] text-emerald-600/80 dark:text-emerald-500/80 mt-0.5">{metrics.mfaCount} protected accounts</div>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-50/80 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/80">
          <div className="text-xs text-slate-600 dark:text-slate-400 font-medium flex items-center justify-between">
            <span>Open Support Tickets</span>
            <Ticket className="w-4 h-4 text-amber-500 dark:text-amber-400" />
          </div>
          <div className="text-2xl font-bold text-amber-600 dark:text-amber-400 mt-1">{metrics.openTickets}</div>
          <div className="text-[10px] text-amber-600/80 dark:text-amber-500/80 mt-0.5">Pending resolution</div>
        </div>
      </div>
    </AdminPageHeader>
  );
}
