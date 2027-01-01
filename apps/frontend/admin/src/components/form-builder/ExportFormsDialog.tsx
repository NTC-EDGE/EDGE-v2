"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Download, Loader2, X, Layers, Building2, FileText, GitBranch } from "lucide-react";
import { FormSchema, ServiceVariantToolbarItem } from "./types";
import { ServiceItem, ServiceVariantItem, useCatalogService } from "@/services/catalogService";
import {
  FormExportScope,
  useFormBuilderService,
} from "@/services/formBuilderService";
import { formatServiceVariantDisplayName } from "./utils/variantConditionUtils";
import { getErrorMessage } from "@/components/ui/toast-notification";

interface ExportFormsDialogProps {
  open: boolean;
  onClose: () => void;
  forms: FormSchema[];
  services: ServiceItem[];
  initialScope?: FormExportScope;
  initialFormId?: string;
  initialServiceId?: string;
  initialVariantId?: string;
  workspaceVariants?: ServiceVariantToolbarItem[];
  onExportSuccess?: (summary: string) => void;
  onExportError?: (message: string) => void;
}

function slugifyFilename(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned.length > 0 ? cleaned.slice(0, 60) : "forms";
}

function triggerJsonDownload(payload: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

const SCOPE_OPTIONS: ReadonlyArray<{
  value: FormExportScope;
  label: string;
  icon: typeof Layers;
}> = [
  { value: "all", label: "All Forms", icon: Layers },
  { value: "service", label: "By Service", icon: Building2 },
  { value: "form", label: "By Form", icon: FileText },
  { value: "variant", label: "By Variant", icon: GitBranch },
];

export function ExportFormsDialog({
  open,
  onClose,
  forms,
  services,
  initialScope = "all",
  initialFormId = "",
  initialServiceId = "",
  initialVariantId = "",
  workspaceVariants = [],
  onExportSuccess,
  onExportError,
}: ExportFormsDialogProps) {
  const { exportForms } = useFormBuilderService();
  const { getServiceVariantsByServiceId } = useCatalogService();
  const getVariantsRef = useRef(getServiceVariantsByServiceId);
  getVariantsRef.current = getServiceVariantsByServiceId;

  const [scope, setScope] = useState<FormExportScope>(initialScope);
  const [selectedFormId, setSelectedFormId] = useState<string>(initialFormId);
  const [selectedServiceId, setSelectedServiceId] = useState<string>(initialServiceId);
  const [selectedVariantId, setSelectedVariantId] = useState<string>(initialVariantId);
  const [includeCustomizedVariants, setIncludeCustomizedVariants] = useState<boolean>(true);
  const [loadedServiceVariants, setLoadedServiceVariants] = useState<ServiceVariantItem[]>([]);
  const [loadingVariants, setLoadingVariants] = useState<boolean>(false);
  const [showConfirm, setShowConfirm] = useState<boolean>(false);
  const [exporting, setExporting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const formsRef = useRef(forms);
  formsRef.current = forms;
  const servicesRef = useRef(services);
  servicesRef.current = services;

  useEffect(() => {
    if (!open) return;
    setScope(initialScope);
    setSelectedFormId(initialFormId || formsRef.current[0]?.id || "");
    setSelectedServiceId(initialServiceId || servicesRef.current[0]?.id || "");
    setSelectedVariantId(initialVariantId || "");
    setIncludeCustomizedVariants(true);
    setShowConfirm(false);
    setErrorMsg(null);
  }, [open, initialScope, initialFormId, initialServiceId, initialVariantId]);

  useEffect(() => {
    if (!open || scope !== "variant" || !selectedServiceId) return;
    let cancelled = false;
    setLoadingVariants(true);
    void getVariantsRef
      .current(selectedServiceId)
      .then((res) => {
        if (cancelled) return;
        const list = Array.isArray(res?.data) ? res.data : [];
        setLoadedServiceVariants(list);
        setSelectedVariantId((prev) =>
          list.length > 0 && !list.some((v) => v.id === prev)
            ? (list[0]?.id ?? "")
            : prev
        );
      })
      .catch(() => {
        if (!cancelled) setLoadedServiceVariants([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingVariants(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, scope, selectedServiceId]);

  const variantPickerOptions = useMemo(() => {
    if (loadedServiceVariants.length > 0) {
      return loadedServiceVariants.map((v) => ({
        id: v.id,
        label: formatServiceVariantDisplayName(v.description, v.type),
      }));
    }
    return workspaceVariants
      .filter((v) => !v.id.startsWith("var-") && !v.id.startsWith("default-"))
      .map((v) => ({ id: v.id, label: v.name }));
  }, [loadedServiceVariants, workspaceVariants]);

  if (!open) return null;

  const canExport =
    !exporting &&
    (scope === "all" ||
      (scope === "service" && selectedServiceId.length > 0) ||
      (scope === "form" && selectedFormId.length > 0) ||
      (scope === "variant" && selectedVariantId.length > 0));

  const handleDownload = async () => {
    setExporting(true);
    setErrorMsg(null);
    try {
      const res = await exportForms({
        scope,
        formId: scope === "form" ? selectedFormId : undefined,
        serviceId: scope === "service" ? selectedServiceId : undefined,
        serviceVariantId: scope === "variant" ? selectedVariantId : undefined,
        includeCustomizedVariants: scope !== "variant" ? includeCustomizedVariants : false,
      });

      if (!res || !res.succeeded || !res.data) {
        const msg = res?.message || "Failed to export forms.";
        setErrorMsg(msg);
        onExportError?.(msg);
        return;
      }

      const pkg = res.data;
      const dateStamp = new Date().toISOString().slice(0, 10);
      let labelPart = "all";
      if (scope === "form") {
        const f = forms.find((x) => x.id === selectedFormId);
        labelPart = slugifyFilename(f?.key || f?.serviceCode || f?.name || "form");
      } else if (scope === "service") {
        const s = services.find((x) => x.id === selectedServiceId);
        labelPart = slugifyFilename(s?.code || s?.name || "service");
      } else if (scope === "variant") {
        const v = variantPickerOptions.find((x) => x.id === selectedVariantId);
        labelPart = slugifyFilename(v?.label || "variant");
      }

      const filename = `edge_forms_${scope}_${labelPart}_${dateStamp}.json`;
      triggerJsonDownload(pkg, filename);

      const count = pkg.forms.length;
      const summary = `Exported ${count} ${count === 1 ? "form" : "forms"} to ${filename}.`;
      setShowConfirm(false);
      onExportSuccess?.(summary);
      onClose();
    } catch (err: unknown) {
      const msg = getErrorMessage(err, "Failed to export forms.");
      setShowConfirm(false);
      setErrorMsg(msg);
      onExportError?.(msg);
    } finally {
      setExporting(false);
    }
  };

  const scopeSummaryLabel =
    scope === "all"
      ? "All Forms (Full Backup)"
      : scope === "service"
      ? "By Service"
      : scope === "form"
      ? "By Form"
      : "By Service Variant";

  const targetSummaryLabel = (() => {
    if (scope === "all") return "All active forms in this environment";
    if (scope === "form") {
      const f = forms.find((x) => x.id === selectedFormId);
      return f ? `${f.name || f.serviceName || f.key} (v${f.version || "1.0"})` : "Selected form";
    }
    if (scope === "service") {
      const s = services.find((x) => x.id === selectedServiceId);
      return s ? (s.code ? `${s.code} — ${s.name}` : s.name) : "Selected service";
    }
    const s = services.find((x) => x.id === selectedServiceId);
    const v = variantPickerOptions.find((x) => x.id === selectedVariantId);
    const svcPrefix = s ? `${s.name} · ` : "";
    return `${svcPrefix}${v?.label || "Selected variant"}`;
  })();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
      onClick={() => !exporting && onClose()}
    >
      <div
        className="w-full bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden"
        style={{ maxWidth: 520 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <Download className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Export / Backup Forms</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Download portable JSON for environment transfer or backup.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={exporting}
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-2">
              Export Scope
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {SCOPE_OPTIONS.map((opt) => {
                const IconComp = opt.icon;
                const active = scope === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setScope(opt.value)}
                    className={`flex flex-col items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl border font-semibold transition-all ${
                      active
                        ? "bg-indigo-600 border-indigo-600 text-white shadow-sm"
                        : "bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-indigo-400"
                    }`}
                  >
                    <IconComp className="w-4 h-4" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {scope === "form" && (
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Form
              </label>
              <select
                value={selectedFormId}
                onChange={(e) => setSelectedFormId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              >
                <option value="">Select form...</option>
                {forms.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name || f.serviceName || f.key || f.id} (v{f.version || "1.0"})
                  </option>
                ))}
              </select>
            </div>
          )}

          {(scope === "service" || scope === "variant") && (
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Service
              </label>
              <select
                value={selectedServiceId}
                onChange={(e) => setSelectedServiceId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              >
                <option value="">Select service...</option>
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code ? `${s.code} — ${s.name}` : s.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {scope === "variant" && (
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Service Variant
              </label>
              {loadingVariants ? (
                <div className="flex items-center gap-2 py-2 text-slate-500">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Loading variants...</span>
                </div>
              ) : (
                <select
                  value={selectedVariantId}
                  onChange={(e) => setSelectedVariantId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                >
                  <option value="">Select service variant...</option>
                  {variantPickerOptions.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          {scope !== "variant" && (
            <label className="flex items-center gap-2.5 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={includeCustomizedVariants}
                onChange={(e) => setIncludeCustomizedVariants(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600"
              />
              <span className="font-medium text-slate-700 dark:text-slate-300">
                Include customized service variants
              </span>
            </label>
          )}

          {errorMsg !== null && (
            <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">{errorMsg}</p>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={exporting}
            onClick={onClose}
            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canExport}
            onClick={() => setShowConfirm(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold shadow-sm"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export JSON</span>
          </button>
        </div>
      </div>

      {showConfirm && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
          onClick={() => !exporting && setShowConfirm(false)}
        >
          <div
            className="w-full bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden"
            style={{ maxWidth: 440 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Confirm Export</h3>
              <button
                type="button"
                disabled={exporting}
                onClick={() => setShowConfirm(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs">
              <p className="text-slate-600 dark:text-slate-300">
                Includes all sections, fields, conditional branches, repeaters, and rules as a portable JSON backup.
              </p>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Scope</span>
                  <span className="font-semibold text-slate-900 dark:text-white">{scopeSummaryLabel}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Target</span>
                  <span className="font-semibold text-slate-900 dark:text-white text-right truncate max-w-[240px]">
                    {targetSummaryLabel}
                  </span>
                </div>
                {scope !== "variant" && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Customized Variants</span>
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {includeCustomizedVariants ? "Included" : "Base forms only"}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={exporting}
                onClick={() => setShowConfirm(false)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleDownload()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold shadow-sm"
              >
                {exporting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>{exporting ? "Exporting..." : "Confirm & Download"}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
