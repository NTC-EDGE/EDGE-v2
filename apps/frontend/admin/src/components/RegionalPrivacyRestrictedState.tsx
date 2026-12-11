"use client";

import React from "react";
import { Lock, ShieldAlert } from "lucide-react";

interface RegionalPrivacyRestrictedStateProps {
  tenantName?: string;
  sectionLabel?: string;
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === "object" && val !== null;
}

export function isTenantDataPrivacyRestrictedError(error: unknown): boolean {
  if (!isRecord(error)) return false;

  const response = error["response"];
  if (isRecord(response) && response["status"] === 403) {
    const data = response["data"];
    if (isRecord(data) && data["code"] === "TENANT_DATA_PRIVACY_RESTRICTED") {
      return true;
    }
  }

  if (error["status"] === 403 && error["code"] === "TENANT_DATA_PRIVACY_RESTRICTED") {
    return true;
  }

  return false;
}

export function RegionalPrivacyRestrictedState({
  tenantName,
  sectionLabel = "operational and transaction data",
}: RegionalPrivacyRestrictedStateProps) {
  const officeLabel =
    tenantName !== undefined && tenantName.trim().length > 0
      ? tenantName
      : "This regional office";

  return (
    <div className="flex flex-col items-center justify-center min-h-[340px] text-center px-6 py-12">
      <div className="w-full max-w-md mx-auto flex flex-col items-center">
        <div className="relative mb-5">
          <div className="absolute inset-0 bg-amber-500/15 rounded-full blur-2xl scale-150" />
          <div className="relative p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30">
            <Lock className="w-9 h-9 text-amber-600 dark:text-amber-400" />
          </div>
        </div>

        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300 mb-3">
          <ShieldAlert className="w-3.5 h-3.5" />
          Regional Data Privacy Enabled
        </span>

        <h3 className="text-lg font-extrabold text-slate-900 dark:text-white mb-2">
          System Admin Access Restricted
        </h3>

        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          <span className="font-semibold text-slate-800 dark:text-slate-200">{officeLabel}</span>{" "}
          has configured its Regional Data Privacy setting to restrict central System Admins from viewing{" "}
          {sectionLabel}. Structural office administration (Employees, Offices, Schedules, and Roles) remains available.
        </p>

        <p className="mt-4 text-[11px] text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 leading-relaxed">
          Only an active Regional Administrator of this office can re-enable System Admin data visibility in{" "}
          <span className="font-semibold text-slate-700 dark:text-slate-200">
            Internal Portal &rarr; Settings &rarr; Regional Config
          </span>.
        </p>
      </div>
    </div>
  );
}
