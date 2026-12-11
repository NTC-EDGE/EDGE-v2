"use client";

import React from "react";
import {
  Landmark,
  Edit2,
  GitBranch,
  Trash2,
  CheckCircle,
  XCircle,
  ArrowRight,
} from "lucide-react";
import { UacsAccountDto } from "@edge/api";
import { DataTable, ColumnDef } from "@/components/ui/data-table";

export interface UacsAccountsTableProps {
  accounts: UacsAccountDto[];
  totalCount: number;
  currentPage: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  loading: boolean;
  canManage: boolean;
  onEdit: (account: UacsAccountDto) => void;
  onRemap: (account: UacsAccountDto) => void;
  onToggleStatus: (account: UacsAccountDto) => void;
  onDelete: (account: UacsAccountDto) => void;
}

const NGCDS_BADGE_LABELS: Record<string, string> = {
  OtherFees: "All Other Fees",
  Suf: "SUF",
  Dst: "DST",
  Uplrf: "UPLRF",
};

export function UacsAccountsTable({
  accounts = [],
  totalCount,
  currentPage,
  pageSize,
  onPageChange,
  onPageSizeChange,
  loading,
  canManage,
  onEdit,
  onRemap,
  onToggleStatus,
  onDelete,
}: UacsAccountsTableProps) {
  const columns: ColumnDef<UacsAccountDto>[] = [
    {
      key: "code",
      header: "UACS Code",
      cell: (item) => (
        <div className="flex flex-col gap-0.5">
          <span className="font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400 tracking-wider select-all">
            {item.code}
          </span>
          {item.soaDisplayCode !== null &&
            item.soaDisplayCode !== undefined &&
            item.soaDisplayCode.trim().length > 0 &&
            item.soaDisplayCode !== item.code && (
              <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                SOA: {item.soaDisplayCode}
              </span>
            )}
        </div>
      ),
    },
    {
      key: "title",
      header: "Account Title",
      cell: (item) => (
        <div className="flex flex-col max-w-sm break-words whitespace-normal">
          <span className="font-semibold text-slate-900 dark:text-slate-100 leading-snug">
            {item.title}
          </span>
          {item.legalBasis !== null &&
            item.legalBasis !== undefined &&
            item.legalBasis.trim().length > 0 && (
              <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {item.legalBasis}
              </span>
            )}
        </div>
      ),
    },
    {
      key: "bucket",
      header: "Fund & Bucket",
      cell: (item) => {
        const bucketLabel = NGCDS_BADGE_LABELS[item.ngcdsBucket] ?? item.ngcdsBucket;
        return (
          <div className="flex flex-col gap-1">
            <span className="text-xs text-slate-700 dark:text-slate-300">
              {item.fundClusterLabel}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                  item.isTax || item.ngcdsBucket === "Dst"
                    ? "bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300"
                    : item.ngcdsBucket === "Suf"
                    ? "bg-sky-500/10 border-sky-500/30 text-sky-700 dark:text-sky-300"
                    : "bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                }`}
              >
                {bucketLabel}
              </span>
              <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                {item.dailyReportColumn}
              </span>
            </div>
          </div>
        );
      },
    },
    {
      key: "mapping",
      header: "Mapping",
      cell: (item) => (
        <div className="flex flex-col gap-1">
          {item.mappedToUacsAccountCode !== null &&
          item.mappedToUacsAccountCode !== undefined ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 w-fit">
              <ArrowRight className="w-3 h-3 shrink-0" />
              <span className="font-mono">{item.mappedToUacsAccountCode}</span>
            </span>
          ) : (
            <span className="text-xs text-slate-500 dark:text-slate-400">Direct</span>
          )}
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            {item.linkedFeeCount} linked fee{item.linkedFeeCount === 1 ? "" : "s"}
            {item.supersededAccountCount > 0
              ? ` • ${item.supersededAccountCount} mapped in`
              : ""}
          </span>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      cell: (item) => (
        <span
          className={`px-2.5 py-0.5 rounded-full text-xs border font-semibold inline-flex items-center gap-1 ${
            item.isActive
              ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-600 dark:text-emerald-400"
              : "bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400"
          }`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              item.isActive
                ? "bg-emerald-500 dark:bg-emerald-400"
                : "bg-slate-400 dark:bg-slate-500"
            }`}
          />
          {item.isActive ? "Active" : "Inactive"}
        </span>
      ),
    },
  ];

  const emptyState = {
    icon: <Landmark className="w-10 h-10 mx-auto text-slate-500 mb-2" />,
    title: "No UACS accounts found",
    description: "Add a UACS account or adjust your search.",
  };

  const pagination =
    totalCount > 0
      ? {
          currentPage,
          totalItems: totalCount,
          pageSize,
          onPageChange,
          onPageSizeChange,
          pageSizeOptions: [15, 25, 50, 100],
        }
      : undefined;

  return (
    <DataTable
      columns={columns}
      data={accounts}
      getItemKey={(item) => item.id}
      loading={loading}
      emptyState={emptyState}
      pagination={pagination}
      rowActionMenu={
        canManage
          ? (item) => [
              {
                label: "Edit Account",
                icon: Edit2,
                onClick: () => onEdit(item),
              },
              {
                label: "Remap to Another Account",
                icon: GitBranch,
                onClick: () => onRemap(item),
              },
              {
                label: item.isActive ? "Deactivate" : "Activate",
                icon: item.isActive ? XCircle : CheckCircle,
                onClick: () => onToggleStatus(item),
              },
              {
                label: "Delete",
                icon: Trash2,
                onClick: () => onDelete(item),
                variant: "destructive",
              },
            ]
          : undefined
      }
    />
  );
}
