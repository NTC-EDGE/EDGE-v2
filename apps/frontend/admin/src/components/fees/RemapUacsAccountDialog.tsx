"use client";

import React, { useEffect, useState } from "react";
import { AlertCircle, GitBranch } from "lucide-react";
import { RemapUacsAccountPayload, UacsAccountDto } from "@edge/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";

export interface RemapUacsAccountDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sourceAccount: UacsAccountDto | null;
  allAccounts: UacsAccountDto[];
  onSubmit: (sourceId: string, payload: RemapUacsAccountPayload) => Promise<void>;
}

export function RemapUacsAccountDialog({
  open,
  onOpenChange,
  sourceAccount,
  allAccounts,
  onSubmit,
}: RemapUacsAccountDialogProps) {
  const [targetAccountId, setTargetAccountId] = useState("");
  const [migrateLinkedFees, setMigrateLinkedFees] = useState(true);
  const [deactivateSource, setDeactivateSource] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open || sourceAccount === null) return;
    setErrorMsg(null);
    setTargetAccountId(sourceAccount.mappedToUacsAccountId ?? "");
    setMigrateLinkedFees(sourceAccount.linkedFeeCount > 0);
    setDeactivateSource(false);
  }, [open, sourceAccount]);

  if (sourceAccount === null) {
    return null;
  }

  const targetCandidates = allAccounts.filter(
    (item) => item.id !== sourceAccount.id && item.isActive
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);

    const normalizedTarget = targetAccountId.trim().length > 0 ? targetAccountId : null;

    try {
      await onSubmit(sourceAccount.id, {
        targetAccountId: normalizedTarget,
        migrateLinkedFees: normalizedTarget !== null ? migrateLinkedFees : false,
        deactivateSource: normalizedTarget !== null ? deactivateSource : false,
      });
      onOpenChange(false);
    } catch (err) {
      const msg =
        err instanceof Error && err.message.trim().length > 0
          ? err.message
          : "Failed to remap UACS account.";
      setErrorMsg(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white">
        <DialogHeader>
          <DialogTitle className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-indigo-500" />
            <span>Remap UACS Account</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-600 dark:text-slate-400">
            Roll collections for{" "}
            <span className="font-mono font-semibold text-slate-900 dark:text-white">
              {sourceAccount.code}
            </span>{" "}
            ({sourceAccount.title}) into a target account on reports.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 py-2">
          {errorMsg !== null && (
            <div className="p-3 bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs rounded-xl flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Target UACS Account
            </label>
            <select
              value={targetAccountId}
              onChange={(e) => setTargetAccountId(e.target.value)}
              className="w-full px-3 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="">None (Clear remapping)</option>
              {targetCandidates.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.code} — {opt.title}
                </option>
              ))}
            </select>
          </div>

          {targetAccountId.trim().length > 0 && (
            <div className="space-y-2.5 pt-1">
              <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={migrateLinkedFees}
                  onChange={(e) => setMigrateLinkedFees(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>
                  Also migrate {sourceAccount.linkedFeeCount} linked Master Fee
                  {sourceAccount.linkedFeeCount === 1 ? "" : "s"} to the target account
                </span>
              </label>

              <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={deactivateSource}
                  onChange={(e) => setDeactivateSource(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>Deactivate {sourceAccount.code} after remapping</span>
              </label>
            </div>
          )}

          <DialogFooter className="pt-3 border-t border-slate-200 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={submitting}
              className="bg-indigo-600 hover:bg-indigo-500 text-white"
            >
              {submitting ? "Applying..." : "Save Remapping"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
