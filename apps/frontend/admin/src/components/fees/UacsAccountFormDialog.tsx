"use client";

import React, { useEffect, useState } from "react";
import { AlertCircle } from "lucide-react";
import { CreateUacsAccountPayload, UacsAccountDto } from "@edge/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";

export interface UacsAccountFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  account: UacsAccountDto | null;
  allAccounts: UacsAccountDto[];
  onSubmit: (payload: CreateUacsAccountPayload, editId: string | null) => Promise<void>;
}

const ACCOUNT_CATEGORY_OPTIONS = [
  { value: "ServiceIncome", label: "Service Income" },
  { value: "BusinessIncome", label: "Business Income" },
  { value: "NonOperatingIncome", label: "Non-Operating Income" },
  { value: "TaxTrustLiability", label: "Tax / Trust Liability" },
];

const NGCDS_BUCKET_OPTIONS = [
  { value: "OtherFees", label: "All Other Fees (BTr-NGAs)" },
  { value: "Suf", label: "SUF (BTr-NTC DICT-SAGF)" },
  { value: "Dst", label: "DST (BTr-BIR-Doc Stamp)" },
  { value: "Uplrf", label: "UPLRF (BTr-Other than IATF)" },
];

const DAILY_COLUMN_OPTIONS = [
  { value: "PermitPp", label: "Permit (PP)" },
  { value: "ConstCp", label: "Construction Permit (CP)" },
  { value: "RslLf", label: "License (RSL/LF)" },
  { value: "RocCf", label: "Operator Cert (ROC/CF)" },
  { value: "Reg", label: "Registration (REG)" },
  { value: "SurFines", label: "Surcharge / Fines" },
  { value: "InspIf", label: "Inspection (IF)" },
  { value: "AppAf", label: "Filing / Application (AF)" },
  { value: "Srf", label: "Supervision (SRF)" },
  { value: "Suf", label: "Spectrum (SUF)" },
  { value: "Dst", label: "DST" },
  { value: "MiscDup", label: "Misc / Others" },
];

export function UacsAccountFormDialog({
  open,
  onOpenChange,
  account,
  allAccounts,
  onSubmit,
}: UacsAccountFormDialogProps) {
  const isEditing = account !== null;

  const [code, setCode] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [legalBasis, setLegalBasis] = useState("");
  const [fundClusterLabel, setFundClusterLabel] = useState("BTr-NGAs Fees & Charges");
  const [accountCategory, setAccountCategory] = useState("ServiceIncome");
  const [ngcdsBucket, setNgcdsBucket] = useState("OtherFees");
  const [dailyReportColumn, setDailyReportColumn] = useState("MiscDup");
  const [soaDisplayCode, setSoaDisplayCode] = useState("");
  const [legacyAliasCodes, setLegacyAliasCodes] = useState("");
  const [mappedToUacsAccountId, setMappedToUacsAccountId] = useState("");
  const [displayOrder, setDisplayOrder] = useState(100);
  const [isTax, setIsTax] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    if (account !== null) {
      setCode(account.code);
      setTitle(account.title);
      setDescription(account.description ?? "");
      setLegalBasis(account.legalBasis ?? "");
      setFundClusterLabel(account.fundClusterLabel);
      setAccountCategory(account.accountCategory);
      setNgcdsBucket(account.ngcdsBucket);
      setDailyReportColumn(account.dailyReportColumn);
      setSoaDisplayCode(account.soaDisplayCode ?? "");
      setLegacyAliasCodes(account.legacyAliasCodes ?? "");
      setMappedToUacsAccountId(account.mappedToUacsAccountId ?? "");
      setDisplayOrder(account.displayOrder);
      setIsTax(account.isTax);
      setIsActive(account.isActive);
    } else {
      setCode("");
      setTitle("");
      setDescription("");
      setLegalBasis("");
      setFundClusterLabel("BTr-NGAs Fees & Charges");
      setAccountCategory("ServiceIncome");
      setNgcdsBucket("OtherFees");
      setDailyReportColumn("MiscDup");
      setSoaDisplayCode("");
      setLegacyAliasCodes("");
      setMappedToUacsAccountId("");
      setDisplayOrder(150);
      setIsTax(false);
      setIsActive(true);
    }
  }, [open, account]);

  const targetOptions = allAccounts.filter(
    (item) => account === null || item.id !== account.id
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (code.trim().length === 0 || title.trim().length === 0) {
      setErrorMsg("Code and Title are required.");
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    try {
      await onSubmit(
        {
          code: code.trim().toUpperCase(),
          title: title.trim(),
          description: description.trim().length > 0 ? description.trim() : null,
          legalBasis: legalBasis.trim().length > 0 ? legalBasis.trim() : null,
          fundClusterLabel:
            fundClusterLabel.trim().length > 0
              ? fundClusterLabel.trim()
              : "BTr-NGAs Fees & Charges",
          accountCategory,
          ngcdsBucket,
          dailyReportColumn,
          soaDisplayCode: soaDisplayCode.trim().length > 0 ? soaDisplayCode.trim() : null,
          legacyAliasCodes: legacyAliasCodes.trim().length > 0 ? legacyAliasCodes.trim() : null,
          mappedToUacsAccountId:
            mappedToUacsAccountId.trim().length > 0 ? mappedToUacsAccountId : null,
          displayOrder,
          isTax,
          isActive,
        },
        account !== null ? account.id : null
      );
      onOpenChange(false);
    } catch (err) {
      const msg =
        err instanceof Error && err.message.trim().length > 0
          ? err.message
          : "Failed to save UACS account.";
      setErrorMsg(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white">
        <DialogHeader>
          <DialogTitle className="text-lg font-bold text-slate-900 dark:text-white">
            {isEditing ? "Edit UACS Account" : "Add UACS Account"}
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-600 dark:text-slate-400">
            Configure UACS codes for SOA, receipts, and Treasury reports.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 py-2">
          {errorMsg !== null && (
            <div className="p-3 bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs rounded-xl flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                UACS Code *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. 4-02-01-980"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Display Order
              </label>
              <input
                type="number"
                min={0}
                max={9999}
                value={displayOrder}
                onChange={(e) => setDisplayOrder(Number(e.target.value) || 0)}
                className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Title *
            </label>
            <input
              type="text"
              required
              placeholder="e.g. Satellite Broadband Regulatory Fees"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Legal Basis
              </label>
              <input
                type="text"
                placeholder="e.g. EO 546 / NTC MC"
                value={legalBasis}
                onChange={(e) => setLegalBasis(e.target.value)}
                className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Fund Cluster
              </label>
              <input
                type="text"
                placeholder="BTr-NGAs Fees & Charges"
                value={fundClusterLabel}
                onChange={(e) => setFundClusterLabel(e.target.value)}
                className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Category
              </label>
              <select
                value={accountCategory}
                onChange={(e) => setAccountCategory(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {ACCOUNT_CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                NGCDS Bucket
              </label>
              <select
                value={ngcdsBucket}
                onChange={(e) => setNgcdsBucket(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {NGCDS_BUCKET_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Daily Column
              </label>
              <select
                value={dailyReportColumn}
                onChange={(e) => setDailyReportColumn(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {DAILY_COLUMN_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                SOA Display Code
              </label>
              <input
                type="text"
                placeholder="Optional (defaults to UACS Code)"
                value={soaDisplayCode}
                onChange={(e) => setSoaDisplayCode(e.target.value)}
                className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Legacy Alias Codes
              </label>
              <input
                type="text"
                placeholder="Comma-separated (e.g. 4-02-02-100)"
                value={legacyAliasCodes}
                onChange={(e) => setLegacyAliasCodes(e.target.value)}
                className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Remap Target (Optional)
            </label>
            <select
              value={mappedToUacsAccountId}
              onChange={(e) => setMappedToUacsAccountId(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="">None (Direct active account)</option>
              {targetOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.code} — {opt.title}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Description
            </label>
            <textarea
              rows={2}
              placeholder="Optional description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-6 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={isTax}
                onChange={(e) => setIsTax(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span>Tax / Trust Liability (e.g. BIR DST)</span>
            </label>

            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span>Active</span>
            </label>
          </div>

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
              {submitting ? "Saving..." : isEditing ? "Save Changes" : "Create Account"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
