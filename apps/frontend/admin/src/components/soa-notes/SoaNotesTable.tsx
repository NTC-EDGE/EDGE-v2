"use client";

import React, { useState } from "react";
import { FileText, Edit2, Trash2, Calendar, ChevronDown, ChevronUp, Copy, Check, Eye } from "lucide-react";
import { SoaNote } from "@edge/api";
import { RichNotePreview, stripRichNoteFormatting } from "@/components/ui/rich-note-editor";
import { DataTable, ColumnDef } from "@/components/ui/data-table";

export interface SoaNotesTableProps {
  notes: SoaNote[];
  totalCount: number;
  currentPage: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  loading: boolean;
  canManage: boolean;
  onViewDetails?: (item: SoaNote) => void;
  onEdit: (item: SoaNote) => void;
  onDelete: (item: SoaNote) => void;
}

export function SoaNotesTable({
  notes,
  totalCount,
  currentPage,
  pageSize,
  onPageChange,
  onPageSizeChange,
  loading,
  canManage,
  onViewDetails,
  onEdit,
  onDelete,
}: SoaNotesTableProps) {
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const columns: ColumnDef<SoaNote>[] = [
    {
      key: "code",
      header: "Code",
      cell: (item) => (
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 px-2 py-0.5 rounded tracking-wider uppercase">
            {item.code || "—"}
          </span>
          {(item.code === "DEFAULT" || (item.title && item.title.toLowerCase().includes("default"))) && (
            <span className="font-sans text-[10px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 px-1.5 py-0.5 rounded uppercase tracking-wider">
              Default
            </span>
          )}
        </div>
      ),
    },
    {
      key: "title",
      header: "Title / Name",
      cell: (item) => (
        <div className="flex flex-col">
          {onViewDetails ? (
            <button
              type="button"
              onClick={() => onViewDetails(item)}
              className="text-left font-semibold text-slate-900 dark:text-slate-200 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
            >
              {item.title || <span className="text-slate-400 italic">Untitled Template</span>}
            </button>
          ) : (
            <span className="font-semibold text-slate-900 dark:text-slate-200">
              {item.title || <span className="text-slate-400 italic">Untitled Template</span>}
            </span>
          )}
        </div>
      ),
    },
    {
      key: "tenant",
      header: "Scope",
      cell: (item) => (
        <div className="flex flex-col gap-0.5">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
            {item.tenantName || (item.tenantId ? `Tenant ${item.tenantId.substring(0, 8)}` : <span className="text-slate-400 italic">Global / All</span>)}
          </span>
          {item.serviceName && (
            <span className="text-[11px] text-indigo-600 dark:text-indigo-400 font-medium">
              {item.serviceName}
            </span>
          )}
        </div>
      ),
    },
    {
      key: "notes",
      header: "Note Content / Terms",
      cell: (item) => {
        const isExpanded = expandedRowId === item.id;
        const plainLength = stripRichNoteFormatting(item.notes).length;
        const isLong = plainLength > 140;
        return (
          <div className="flex flex-col gap-1 max-w-xl">
            <div className={!isExpanded && isLong ? "line-clamp-2" : undefined}>
              <RichNotePreview
                value={item.notes}
                className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-wrap break-words"
              />
            </div>
            {isLong && (
              <button
                type="button"
                onClick={() => setExpandedRowId(isExpanded ? null : item.id)}
                className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1 self-start"
              >
                {isExpanded ? (
                  <>
                    <ChevronUp className="h-3 w-3" /> Show less
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-3 w-3" /> Show full note
                  </>
                )}
              </button>
            )}
          </div>
        );
      },
    },
    {
      key: "createdAt",
      header: "Created",
      cell: (item) => (
        <div className="flex items-center gap-1 text-xs text-slate-500 font-mono">
          <Calendar className="h-3.5 w-3.5 text-slate-400" />
          <span>{item.createdAt ? new Date(item.createdAt).toLocaleDateString() : "—"}</span>
        </div>
      ),
    },
  ];

  return (
    <DataTable
      data={notes}
      columns={columns}
      pagination={{
        currentPage,
        totalItems: totalCount,
        pageSize,
        onPageChange,
        onPageSizeChange,
      }}
      loading={loading}
      getItemKey={(item) => item.id}
      rowActionMenu={(item) => [
        ...(onViewDetails
          ? [
              {
                label: "View Details",
                icon: Eye,
                onClick: () => onViewDetails(item),
              },
            ]
          : []),
        {
          label: copiedId === item.id ? "Copied" : "Copy Content",
          icon: copiedId === item.id ? Check : Copy,
          onClick: () => handleCopy(item.notes, item.id),
        },
        ...(canManage
          ? [
              {
                label: "Edit Template",
                icon: Edit2,
                onClick: () => onEdit(item),
              },
              {
                label: "Delete Template",
                icon: Trash2,
                variant: "destructive" as const,
                onClick: () => onDelete(item),
              },
            ]
          : []),
      ]}
      emptyState={{
        icon: <FileText className="w-8 h-8 text-slate-400" />,
        title: "No SOA note templates found",
        description: "Configure your regional/tenant Statement of Account notes and payment instructions.",
      }}
    />
  );
}
