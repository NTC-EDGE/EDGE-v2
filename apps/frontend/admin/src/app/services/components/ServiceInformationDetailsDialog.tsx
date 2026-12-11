"use client";

import { useState } from "react";
import { X, Info, Users, Copy, Check, Edit2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ServiceInformationItem } from "@/services/serviceInformationService";

export interface ServiceInformationDetailsDialogProps {
  item: ServiceInformationItem | null;
  onClose: () => void;
  onEdit?: (item: ServiceInformationItem) => void;
  canManage: boolean;
}

export function ServiceInformationDetailsDialog({
  item,
  onClose,
  onEdit,
  canManage,
}: ServiceInformationDetailsDialogProps) {
  const [copiedField, setCopiedField] = useState<"info" | "avail" | null>(null);

  if (item === null) return null;

  const handleCopy = (text: string, field: "info" | "avail") => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(text);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 2000);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-start justify-between p-5 border-b border-slate-200 dark:border-slate-800 gap-3">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-xl bg-indigo-500/10 dark:bg-indigo-600/20 border border-indigo-500/20 dark:border-indigo-500/30 mt-0.5">
              <Info className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            </div>
            <div className="space-y-1">
              <span className="inline-block text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-500/30">
                {item.categoryName || "Uncategorized"}
              </span>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
                {item.serviceTitle || "Service Information"}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-white rounded-lg transition-colors"
            aria-label="Close preview"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5 overflow-y-auto">
          {/* Information Section */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5 text-indigo-500" />
                Service Information
              </h3>
              <button
                type="button"
                onClick={() => handleCopy(item.information, "info")}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400"
              >
                {copiedField === "info" ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-500" /> Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" /> Copy
                  </>
                )}
              </button>
            </div>
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
              {item.information}
            </div>
          </div>

          {/* Who May Avail Section */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-emerald-500" />
                Who May Avail
              </h3>
              <button
                type="button"
                onClick={() => handleCopy(item.whoMayAvail, "avail")}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400"
              >
                {copiedField === "avail" ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-500" /> Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" /> Copy
                  </>
                )}
              </button>
            </div>
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
              {item.whoMayAvail}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 p-4 border-t border-slate-200 dark:border-slate-800">
          {canManage && onEdit !== undefined && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                onClose();
                onEdit(item);
              }}
              className="text-xs"
            >
              <Edit2 className="w-3.5 h-3.5 mr-1.5" /> Edit
            </Button>
          )}
          <Button type="button" onClick={onClose} className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs">
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}
