"use client";

import React from "react";
import Link from "next/link";
import { ArrowLeft, type LucideIcon } from "lucide-react";

export type AdminPageHeaderAccent =
  | "indigo"
  | "cyan"
  | "emerald"
  | "rose"
  | "purple"
  | "violet"
  | "amber"
  | "sky";

const ACCENT_ICON_CLASSES: Record<AdminPageHeaderAccent, string> = {
  indigo:
    "bg-indigo-50 dark:bg-indigo-500/10 border-indigo-200/80 dark:border-indigo-500/25 text-indigo-600 dark:text-indigo-400",
  cyan:
    "bg-cyan-50 dark:bg-cyan-500/10 border-cyan-200/80 dark:border-cyan-500/25 text-cyan-600 dark:text-cyan-400",
  emerald:
    "bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200/80 dark:border-emerald-500/25 text-emerald-600 dark:text-emerald-400",
  rose:
    "bg-rose-50 dark:bg-rose-500/10 border-rose-200/80 dark:border-rose-500/25 text-rose-600 dark:text-rose-400",
  purple:
    "bg-purple-50 dark:bg-purple-500/10 border-purple-200/80 dark:border-purple-500/25 text-purple-600 dark:text-purple-400",
  violet:
    "bg-violet-50 dark:bg-violet-500/10 border-violet-200/80 dark:border-violet-500/25 text-violet-600 dark:text-violet-400",
  amber:
    "bg-amber-50 dark:bg-amber-500/10 border-amber-200/80 dark:border-amber-500/25 text-amber-600 dark:text-amber-400",
  sky:
    "bg-sky-50 dark:bg-sky-500/10 border-sky-200/80 dark:border-sky-500/25 text-sky-600 dark:text-sky-400",
};

export interface AdminPageHeaderProps {
  title: string;
  description?: React.ReactNode;
  icon: LucideIcon;
  accent?: AdminPageHeaderAccent;
  badges?: React.ReactNode;
  actions?: React.ReactNode;
  backHref?: string;
  backLabel?: string;
  breadcrumb?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}

/**
 * Canonical in-flow page header for all Admin portal pages.
 * Intentionally avoids `sticky`, `backdrop-blur`, and `z-*` elevation so
 * page headers stay cleanly beneath the shell top bar and notification popover.
 */
export function AdminPageHeader({
  title,
  description,
  icon: Icon,
  accent = "indigo",
  badges,
  actions,
  backHref,
  backLabel = "Back",
  breadcrumb,
  children,
  className = "",
}: AdminPageHeaderProps) {
  const iconBoxClasses = ACCENT_ICON_CLASSES[accent];
  const hasTopNav = backHref !== undefined || breadcrumb !== undefined;

  return (
    <section
      className={`w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/90 p-5 md:p-6 shadow-sm transition-colors duration-200 ${className}`.trim()}
    >
      {hasTopNav && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mb-3 pb-3 border-b border-slate-100 dark:border-slate-800/80">
          {backHref !== undefined && (
            <Link
              href={backHref}
              className="inline-flex items-center gap-1.5 font-medium text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>{backLabel}</span>
            </Link>
          )}
          {backHref !== undefined && breadcrumb !== undefined && (
            <span className="text-slate-300 dark:text-slate-700">/</span>
          )}
          {breadcrumb !== undefined && (
            <div className="flex items-center gap-1.5 min-w-0 truncate">{breadcrumb}</div>
          )}
        </div>
      )}

      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className={`p-3 rounded-xl border shrink-0 ${iconBoxClasses}`}>
            <Icon className="h-6 w-6" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white truncate">
                {title}
              </h1>
              {badges !== undefined && (
                <div className="flex flex-wrap items-center gap-1.5">{badges}</div>
              )}
            </div>

            {description !== undefined && (
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                {description}
              </p>
            )}
          </div>
        </div>

        {actions !== undefined && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>
        )}
      </div>

      {children !== undefined && (
        <div className="mt-5 pt-5 border-t border-slate-200 dark:border-slate-800/80">
          {children}
        </div>
      )}
    </section>
  );
}
