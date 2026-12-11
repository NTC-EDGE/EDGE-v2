"use client";

import React from "react";
import { GitBranch, Settings2, Tag } from "lucide-react";
import { ComputationRuleVariantGroupDto } from "@edge/api";
import { Button } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { formatApplicationType } from "./ServiceVariantFeesTable";

export interface ComputationRuleVariantsTableProps {
  groups: ComputationRuleVariantGroupDto[];
  totalCount: number;
  currentPage: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
  loading: boolean;
  canManage: boolean;
  onManageVariant: (group: ComputationRuleVariantGroupDto) => void;
}

export function ComputationRuleVariantsTable({
  groups,
  totalCount,
  currentPage,
  pageSize,
  onPageChange,
  onPageSizeChange,
  loading,
  canManage,
  onManageVariant,
}: ComputationRuleVariantsTableProps) {
  if (loading && groups.length === 0) {
    return (
      <div className="p-12 text-center text-slate-400 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl">
        <p className="text-sm font-medium">Loading conditional computation rules...</p>
      </div>
    );
  }

  if (groups.length === 0) {
    return (
      <div className="py-12 text-center text-slate-400 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl">
        <GitBranch className="w-10 h-10 mx-auto text-slate-500 mb-2" />
        <p className="font-semibold text-slate-700 dark:text-slate-300">No conditional rules found</p>
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/70 text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              <th className="py-3.5 px-6">Service & Variant</th>
              <th className="py-3.5 px-6">Type</th>
              <th className="py-3.5 px-6">Conditional Rules</th>
              <th className="py-3.5 px-6">Primary Formula</th>
              <th className="py-3.5 px-6 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
            {groups.map((group) => (
              <tr
                key={group.serviceVariantId}
                className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30 transition-colors cursor-pointer"
                onClick={() => onManageVariant(group)}
              >
                <td className="py-3.5 px-6 min-w-[220px] max-w-sm">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="p-2 rounded-xl bg-purple-50 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400 border border-purple-200 dark:border-purple-800/60 shrink-0">
                      <GitBranch className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <span className="font-bold text-sm text-slate-900 dark:text-white block truncate">
                        {group.variantName}
                      </span>
                      {group.serviceName && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {group.serviceName}
                        </p>
                      )}
                    </div>
                  </div>
                </td>

                <td className="py-3.5 px-6 whitespace-nowrap">
                  <span className="px-2.5 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-xs font-semibold border border-indigo-200/80 dark:border-indigo-800/60 inline-flex items-center gap-1.5">
                    <Tag className="w-3 h-3" />
                    {formatApplicationType(group.applicationType)}
                  </span>
                </td>

                <td className="py-3.5 px-6 whitespace-nowrap">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="px-2.5 py-1 rounded-lg bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 font-bold border border-purple-200 dark:border-purple-800/60">
                      {group.activeRuleCount} {group.activeRuleCount === 1 ? "Rule" : "Rules"}
                    </span>
                    {group.hasSpectrumUserFee && (
                      <span className="px-1.5 py-0.5 rounded bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 text-[10px] font-semibold">
                        SUF
                      </span>
                    )}
                    {group.hasLateRenewalSurcharge && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 text-[10px] font-semibold">
                        SUR
                      </span>
                    )}
                  </div>
                </td>

                <td className="py-3.5 px-6 max-w-xs">
                  <span className="font-mono font-bold text-[11px] bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 px-2.5 py-1 rounded-lg border border-indigo-200 dark:border-indigo-800/60 inline-block break-all">
                    {group.primaryFormula ?? "Conditional"}
                  </span>
                </td>

                <td className="py-3.5 px-6 text-right">
                  <Button
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      onManageVariant(group);
                    }}
                    className="bg-slate-100 hover:bg-indigo-600 hover:text-white text-slate-700 dark:bg-slate-800 dark:text-slate-200 font-semibold text-xs px-3.5 py-1.5 rounded-xl inline-flex items-center gap-1.5"
                  >
                    <Settings2 className="w-3.5 h-3.5" />
                    <span>{canManage ? "Rules & Simulator" : "View Rules"}</span>
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {totalCount > 0 && (
        <Pagination
          currentPage={currentPage}
          totalItems={totalCount}
          pageSize={pageSize}
          onPageChange={onPageChange}
          onPageSizeChange={onPageSizeChange}
          pageSizeOptions={[10, 25, 50, 100]}
        />
      )}
    </div>
  );
}
