"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Upload,
  Loader2,
  X,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  FileJson,
} from "lucide-react";
import { ServiceItem, ServiceVariantItem, useCatalogService } from "@/services/catalogService";
import {
  FormExportPackageApiDto,
  FormImportCommitResultApiDto,
  FormImportPreviewResultApiDto,
  FormImportPublishMode,
  useFormBuilderService,
} from "@/services/formBuilderService";
import { isRecord } from "./utils/fieldDefaults";
import { formatServiceVariantDisplayName } from "./utils/variantConditionUtils";
import { getErrorMessage } from "@/components/ui/toast-notification";

interface ImportFormsDialogProps {
  open: boolean;
  onClose: () => void;
  services: ServiceItem[];
  onImportComplete: (result: FormImportCommitResultApiDto) => Promise<void> | void;
}

function isExportPackageShape(val: unknown): val is FormExportPackageApiDto {
  if (!isRecord(val)) return false;
  if (typeof val["schemaVersion"] !== "string") return false;
  if (!Array.isArray(val["forms"])) return false;
  return true;
}

function formatPlannedAction(action: string, version: string): string {
  if (action === "update_active") return `Update Active (v${version})`;
  if (action === "create_active") return `Create Active (v${version})`;
  if (action === "create_draft") return `New Draft (v${version})`;
  return "Unmatched";
}

export function ImportFormsDialog({
  open,
  onClose,
  services,
  onImportComplete,
}: ImportFormsDialogProps) {
  const { previewImportForms, importForms } = useFormBuilderService();
  const { getServiceVariantsByServiceId } = useCatalogService();
  const previewImportFormsRef = useRef(previewImportForms);
  previewImportFormsRef.current = previewImportForms;
  const getVariantsRef = useRef(getServiceVariantsByServiceId);
  getVariantsRef.current = getServiceVariantsByServiceId;

  const [fileName, setFileName] = useState<string>("");
  const [parsedPackage, setParsedPackage] = useState<FormExportPackageApiDto | null>(null);
  const [publishMode, setPublishMode] = useState<FormImportPublishMode>("create_draft");
  const [targetServiceOverride, setTargetServiceOverride] = useState<string>("");
  const [targetVariantOverride, setTargetVariantOverride] = useState<string>("");
  const [overrideVariants, setOverrideVariants] = useState<ServiceVariantItem[]>([]);
  const [preview, setPreview] = useState<FormImportPreviewResultApiDto | null>(null);
  const [previewing, setPreviewing] = useState<boolean>(false);
  const [showConfirm, setShowConfirm] = useState<boolean>(false);
  const [importing, setImporting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFileName("");
    setParsedPackage(null);
    setPublishMode("create_draft");
    setTargetServiceOverride("");
    setTargetVariantOverride("");
    setOverrideVariants([]);
    setPreview(null);
    setShowConfirm(false);
    setErrorMsg(null);
  }, [open]);

  const isSingleItemPackage = parsedPackage !== null && parsedPackage.forms.length === 1;
  const singleFormItem = isSingleItemPackage ? parsedPackage.forms[0] : undefined;

  useEffect(() => {
    if (!targetServiceOverride) {
      setOverrideVariants([]);
      setTargetVariantOverride("");
      return;
    }
    let cancelled = false;
    void getVariantsRef
      .current(targetServiceOverride)
      .then((res) => {
        if (cancelled) return;
        setOverrideVariants(Array.isArray(res?.data) ? res.data : []);
      })
      .catch(() => {
        if (!cancelled) setOverrideVariants([]);
      });
    return () => {
      cancelled = true;
    };
  }, [targetServiceOverride]);

  useEffect(() => {
    if (!open || parsedPackage === null) return;
    let cancelled = false;
    setPreviewing(true);
    setErrorMsg(null);

    void previewImportFormsRef
      .current({
        package: parsedPackage,
        options: {
          publishMode,
          targetServiceIdOverride: targetServiceOverride || null,
          targetVariantIdOverride: targetVariantOverride || null,
          skipUnmatched: true,
        },
      })
      .then((res) => {
        if (cancelled) return;
        if (res && res.succeeded && res.data) {
          setPreview(res.data);
        } else {
          setPreview(null);
          setErrorMsg(res?.message || "Could not validate the uploaded JSON file.");
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setPreview(null);
          setErrorMsg(getErrorMessage(err, "Failed to preview import package."));
        }
      })
      .finally(() => {
        if (!cancelled) setPreviewing(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, parsedPackage, publishMode, targetServiceOverride, targetVariantOverride]);

  if (!open) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setPreview(null);
    setTargetServiceOverride("");
    setTargetVariantOverride("");
    setFileName(file.name);

    try {
      const text = await file.text();
      const raw: unknown = JSON.parse(text);
      if (!isExportPackageShape(raw)) {
        setParsedPackage(null);
        setErrorMsg("Invalid file format. Upload a JSON file exported from EDGE Form Builder.");
        return;
      }
      setParsedPackage(raw);
    } catch {
      setParsedPackage(null);
      setErrorMsg("Could not parse JSON file.");
    }
  };

  const handleConfirmImport = async () => {
    if (parsedPackage === null || preview === null || !preview.canImport) return;
    setImporting(true);
    setErrorMsg(null);
    try {
      const res = await importForms({
        package: parsedPackage,
        options: {
          publishMode,
          targetServiceIdOverride: targetServiceOverride || null,
          targetVariantIdOverride: targetVariantOverride || null,
          skipUnmatched: true,
        },
      });
      if (!res || !res.succeeded || !res.data) {
        setShowConfirm(false);
        setErrorMsg(res?.message || "Import failed.");
        return;
      }
      setShowConfirm(false);
      await onImportComplete(res.data);
      onClose();
    } catch (err: unknown) {
      setShowConfirm(false);
      setErrorMsg(getErrorMessage(err, "Failed to import forms."));
    } finally {
      setImporting(false);
    }
  };

  const readyItems = preview ? preview.items.filter((i) => i.isMatched && i.errors.length === 0) : [];
  const readyBaseCount = readyItems.filter((i) => !i.isVariantForm).length;
  const readyVariantCount = readyItems.filter((i) => i.isVariantForm).length;
  const totalReusedFields = readyItems.reduce((sum, i) => sum + i.fieldsReusedCount, 0);
  const totalNewFields = readyItems.reduce((sum, i) => sum + i.fieldsCreatedCount, 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
      onClick={() => !importing && onClose()}
    >
      <div
        className="w-full max-h-[90vh] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden"
        style={{ maxWidth: 680 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <Upload className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Import / Restore Forms</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Upload an exported Form Builder JSON file and review changes before importing.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={importing}
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {/* File Picker */}
          <label className="flex flex-col items-center justify-center gap-2 p-5 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-indigo-400 dark:hover:border-indigo-500 bg-slate-50/70 dark:bg-slate-950/40 cursor-pointer transition-colors">
            <FileJson className="w-7 h-7 text-indigo-500" />
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              {fileName || "Choose exported .json file"}
            </span>
            <span className="text-[11px] text-slate-500">
              Matches services, variants, and field keys automatically
            </span>
            <input
              type="file"
              accept=".json,application/json"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />
          </label>

          {/* Import Mode */}
          {parsedPackage !== null && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPublishMode("create_draft")}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    publishMode === "create_draft"
                      ? "bg-indigo-50 dark:bg-indigo-950/50 border-indigo-500 ring-1 ring-indigo-500"
                      : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700"
                  }`}
                >
                  <p className="font-bold text-slate-900 dark:text-white">
                    Save as Draft (Recommended)
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Creates a new draft version without affecting live applicants.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setPublishMode("update_active")}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    publishMode === "update_active"
                      ? "bg-amber-50 dark:bg-amber-950/40 border-amber-500 ring-1 ring-amber-500"
                      : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700"
                  }`}
                >
                  <p className="font-bold text-slate-900 dark:text-white">
                    Update Active Immediately
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Updates active forms right away and syncs fee rules.
                  </p>
                </button>
              </div>

              {/* Optional Target Override for Single-Form / Single-Variant Packages */}
              {isSingleItemPackage && singleFormItem !== undefined && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Target Service (Optional)
                    </label>
                    <select
                      value={targetServiceOverride}
                      onChange={(e) => {
                        setTargetServiceOverride(e.target.value);
                        setTargetVariantOverride("");
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                    >
                      <option value="">Auto-match by service code/name</option>
                      {services.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.code ? `${s.code} — ${s.name}` : s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  {singleFormItem.isVariantForm && (
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Target Variant (Optional)
                      </label>
                      <select
                        value={targetVariantOverride}
                        disabled={overrideVariants.length === 0}
                        onChange={(e) => setTargetVariantOverride(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs disabled:opacity-50"
                      >
                        <option value="">Auto-match by variant type/name</option>
                        {overrideVariants.map((v) => (
                          <option key={v.id} value={v.id}>
                            {formatServiceVariantDisplayName(v.description, v.type)}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {previewing && (
            <div className="flex items-center justify-center gap-2 py-6 text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
              <span>Validating package and matching targets...</span>
            </div>
          )}

          {errorMsg !== null && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-medium flex items-start gap-2">
              <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Dry-Run Preview Results */}
          {preview !== null && !previewing && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-slate-800 dark:text-slate-200">
                  Preview ({preview.importableFormsCount} of {preview.totalFormsInPackage} ready)
                </span>
                {preview.unmatchedFormsCount > 0 && (
                  <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                    {preview.unmatchedFormsCount} unmatched will be skipped
                  </span>
                )}
              </div>

              {preview.globalErrors.length > 0 && (
                <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 space-y-1">
                  {preview.globalErrors.map((ge, idx) => (
                    <p key={idx}>{ge}</p>
                  ))}
                </div>
              )}

              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {preview.items.map((item) => {
                  const hasErrors = item.errors.length > 0;
                  return (
                    <div
                      key={`${item.index}-${item.formKey}`}
                      className={`p-3 rounded-xl border ${
                        hasErrors || !item.isMatched
                          ? "bg-rose-50/40 dark:bg-rose-950/20 border-rose-200 dark:border-rose-800/70"
                          : "bg-slate-50/70 dark:bg-slate-950/50 border-slate-200 dark:border-slate-800"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {item.isMatched && !hasErrors ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            ) : (
                              <AlertTriangle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                            )}
                            <span className="font-bold text-slate-900 dark:text-white truncate">
                              {item.formName || item.formKey}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-[10px] font-semibold text-slate-700 dark:text-slate-300">
                              {item.isVariantForm ? "Variant" : "Base"}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            Target:{" "}
                            {item.isMatched
                              ? item.matchedVariantLabel
                                ? `${item.matchedServiceName} · ${item.matchedVariantLabel}`
                                : item.matchedServiceName
                              : item.sourceServiceLabel}
                          </p>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                            item.isMatched && !hasErrors
                              ? "bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300"
                              : "bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300"
                          }`}
                        >
                          {formatPlannedAction(item.plannedAction, item.plannedVersion)}
                        </span>
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                        <span>{item.sectionsCount} sections</span>
                        <span>
                          {item.fieldsCount} fields ({item.fieldsReusedCount} reused, {item.fieldsCreatedCount} new)
                        </span>
                      </div>

                      {item.warnings.map((w, wIdx) => (
                        <p key={`w-${wIdx}`} className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">
                          {w}
                        </p>
                      ))}
                      {item.errors.map((e, eIdx) => (
                        <p key={`e-${eIdx}`} className="mt-1 text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                          {e}
                        </p>
                      ))}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            disabled={importing}
            onClick={onClose}
            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={importing || previewing || preview === null || !preview.canImport}
            onClick={() => setShowConfirm(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold shadow-sm"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import ({preview?.importableFormsCount ?? 0})</span>
          </button>
        </div>
      </div>

      {showConfirm && preview !== null && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
          onClick={() => !importing && setShowConfirm(false)}
        >
          <div
            className="w-full bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden"
            style={{ maxWidth: 440 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                {publishMode === "update_active" ? (
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                ) : (
                  <Upload className="w-4 h-4 text-emerald-600 shrink-0" />
                )}
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {publishMode === "update_active" ? "Confirm Live Form Update" : "Confirm Form Import"}
                </h3>
              </div>
              <button
                type="button"
                disabled={importing}
                onClick={() => setShowConfirm(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs">
              {publishMode === "update_active" ? (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 font-medium">
                  Active live forms will be updated immediately and fee rules will sync. Export a backup first if needed.
                </div>
              ) : (
                <p className="text-slate-600 dark:text-slate-300">
                  Imported forms will be saved as new drafts without affecting live applicants.
                </p>
              )}

              <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Forms to Import</span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {preview.importableFormsCount} ({readyBaseCount} Base, {readyVariantCount} Variant)
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Mode</span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {publishMode === "update_active" ? "Update Active Immediately" : "Save as Draft"}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Fields</span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {totalReusedFields} reused, {totalNewFields} new
                  </span>
                </div>
                {preview.unmatchedFormsCount > 0 && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Skipped Unmatched</span>
                    <span className="font-semibold text-amber-700 dark:text-amber-300">
                      {preview.unmatchedFormsCount}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={importing}
                onClick={() => setShowConfirm(false)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={importing}
                onClick={() => void handleConfirmImport()}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl disabled:opacity-50 text-white text-xs font-semibold shadow-sm ${
                  publishMode === "update_active"
                    ? "bg-amber-600 hover:bg-amber-500"
                    : "bg-emerald-600 hover:bg-emerald-500"
                }`}
              >
                {importing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                <span>
                  {importing
                    ? "Importing..."
                    : publishMode === "update_active"
                    ? "Confirm & Update Active"
                    : "Confirm & Import Draft"}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
