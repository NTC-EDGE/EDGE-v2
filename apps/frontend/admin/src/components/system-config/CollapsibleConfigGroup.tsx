"use client";

import type { ReactNode } from "react";
import { ChevronDown, type LucideIcon } from "lucide-react";

export type ConfigSummaryTone = "neutral" | "success" | "warning" | "danger";

interface CollapsibleConfigGroupProps {
  id: string;
  title: string;
  icon: LucideIcon;
  summaryLabel?: string;
  summaryTone?: ConfigSummaryTone;
  dirtyCount?: number;
  isExpanded: boolean;
  onToggle: () => void;
  children: ReactNode;
}

const TONE_BADGE_CLASSES: Record<ConfigSummaryTone, string> = {
  neutral:
    "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
  success:
    "bg-emerald-500/10 text-emerald-700 border-emerald-500/30 dark:text-emerald-300",
  warning:
    "bg-amber-500/10 text-amber-700 border-amber-500/30 dark:text-amber-300",
  danger:
    "bg-rose-500/10 text-rose-700 border-rose-500/30 dark:text-rose-300",
};

const TONE_DOT_CLASSES: Record<ConfigSummaryTone, string> = {
  neutral: "bg-slate-400",
  success: "bg-emerald-500",
  warning: "bg-amber-500",
  danger: "bg-rose-500 animate-pulse",
};

export function CollapsibleConfigGroup({
  id,
  title,
  icon: Icon,
  summaryLabel,
  summaryTone = "neutral",
  dirtyCount = 0,
  isExpanded,
  onToggle,
  children,
}: CollapsibleConfigGroupProps) {
  const contentId = `config-group-content-${id}`;
  const hasDirty = dirtyCount > 0;
  const showToneDot = summaryTone !== "neutral";

  return (
    <section
      id={`config-group-${id}`}
      className={`rounded-2xl border bg-white dark:bg-slate-900 shadow-sm transition-colors duration-200 scroll-mt-6 ${
        hasDirty
          ? "border-amber-400/70 dark:border-amber-500/50"
          : "border-slate-200 dark:border-slate-800"
      }`}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isExpanded}
        aria-controls={contentId}
        className={`w-full flex items-center justify-between gap-3 px-4 py-3.5 sm:px-6 sm:py-4 text-left transition-colors rounded-2xl hover:bg-slate-50/80 dark:hover:bg-slate-800/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${
          isExpanded ? "rounded-b-none border-b border-slate-200 dark:border-slate-800" : ""
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`p-2 rounded-xl shrink-0 transition-colors ${
              isExpanded
                ? "bg-indigo-600 text-white shadow-sm shadow-indigo-600/20"
                : "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400"
            }`}
          >
            <Icon className="h-4 w-4" />
          </div>
          <span className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
            {title}
          </span>
        </div>

        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          {hasDirty && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" />
              {dirtyCount} Unsaved
            </span>
          )}

          {summaryLabel !== undefined && summaryLabel.trim().length > 0 && (
            <span
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border max-w-[220px] truncate ${TONE_BADGE_CLASSES[summaryTone]}`}
              title={summaryLabel}
            >
              {showToneDot && (
                <span className={`h-2 w-2 rounded-full shrink-0 ${TONE_DOT_CLASSES[summaryTone]}`} />
              )}
              <span className="truncate">{summaryLabel}</span>
            </span>
          )}

          <span className="p-1 rounded-lg text-slate-400 dark:text-slate-500">
            <ChevronDown
              className={`h-4 w-4 transition-transform duration-200 ${
                isExpanded ? "rotate-180 text-indigo-600 dark:text-indigo-400" : ""
              }`}
            />
          </span>
        </div>
      </button>

      {isExpanded && (
        <div id={contentId} className="p-4 sm:p-6">
          {children}
        </div>
      )}
    </section>
  );
}
