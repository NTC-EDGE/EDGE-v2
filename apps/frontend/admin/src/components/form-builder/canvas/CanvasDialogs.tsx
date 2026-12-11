"use client";

import React, { useMemo, useState, useEffect } from "react";
import { Repeat, X, Plus, SplitSquareVertical } from "lucide-react";
import { FormSchema, LinkedServiceItem } from "../types";
import { ServiceItem, ServiceCategory } from "@/services/catalogService";
import { LinkServiceModal } from "../LinkServiceModal";
import { ConfirmActionDialog } from "@/components/ui/confirm-action-dialog";
import { analyzeSectionConversionImpact } from "../utils/fieldConversions";

export function CanvasDialogs({
  form,
  catalogServices,
  catalogCategories,
  selectedVariant,
  isLinkServiceModalOpen,
  onCloseLinkServiceModal,
  onSaveLinkedServices,
  isResetConfirmOpen,
  onCloseResetConfirm,
  onResetFromBaseForm,
  sectionDeleteTarget,
  onCloseSectionDelete,
  onDeleteField,
  sectionConvertTargetId,
  onCloseSectionConvert,
  onConfirmEnableRepeatableSection,
  onConfirmDisableRepeatableSection,
  fieldRepeaterTargetId,
  onCloseFieldRepeater,
  onConfirmConvertFieldToRepeater,
  onConfirmUnpackFieldRepeater,
}: {
  form: FormSchema;
  catalogServices: ServiceItem[];
  catalogCategories: ServiceCategory[];
  selectedVariant: string;
  isLinkServiceModalOpen: boolean;
  onCloseLinkServiceModal: () => void;
  onSaveLinkedServices: (services: LinkedServiceItem[], variants?: string[]) => void;
  isResetConfirmOpen: boolean;
  onCloseResetConfirm: () => void;
  onResetFromBaseForm?: () => void;
  sectionDeleteTarget: {
    id: string;
    title: string;
    childCount: number;
    contractRequired?: boolean;
  } | null;
  onCloseSectionDelete: () => void;
  onDeleteField: (id: string) => void;
  sectionConvertTargetId?: string | null;
  onCloseSectionConvert?: () => void;
  onConfirmEnableRepeatableSection?: (
    sectionHeaderId: string,
    config: {
      addButtonLabel: string;
      minInstances: number;
      maxInstances: number;
    }
  ) => void;
  onConfirmDisableRepeatableSection?: (sectionHeaderId: string) => void;
  fieldRepeaterTargetId?: string | null;
  onCloseFieldRepeater?: () => void;
  onConfirmConvertFieldToRepeater?: (fieldId: string) => void;
  onConfirmUnpackFieldRepeater?: (fieldId: string) => void;
}) {
  const [addButtonLabel, setAddButtonLabel] = useState("");
  const [minInstances, setMinInstances] = useState(1);
  const [maxInstances, setMaxInstances] = useState(20);

  const contractNotice = sectionDeleteTarget?.contractRequired
    ? " Warning: This section is linked to the Service Contract schema — removing or renaming its key may affect backend contract validation."
    : "";

  const convertAnalysis = useMemo(() => {
    if (!sectionConvertTargetId) return null;
    return analyzeSectionConversionImpact(form.fields, sectionConvertTargetId);
  }, [form.fields, sectionConvertTargetId]);

  const existingSectionHeader = useMemo(() => {
    if (!sectionConvertTargetId) return null;
    return form.fields.find((f) => f.id === sectionConvertTargetId && f.type === "section-header") ?? null;
  }, [form.fields, sectionConvertTargetId]);

  const isSectionAlreadyRepeatable = Boolean(existingSectionHeader?.repeatConfig?.enabled);

  const fieldRepeaterTarget = useMemo(() => {
    if (!fieldRepeaterTargetId) return null;
    return form.fields.find((f) => f.id === fieldRepeaterTargetId) ?? null;
  }, [form.fields, fieldRepeaterTargetId]);

  useEffect(() => {
    if (sectionConvertTargetId && convertAnalysis) {
      const secTitle = convertAnalysis.sectionTitle || "Section";
      setAddButtonLabel(existingSectionHeader?.repeatConfig?.addButtonLabel || `Add New ${secTitle}`);
      setMinInstances(existingSectionHeader?.repeatConfig?.minInstances ?? 1);
      setMaxInstances(existingSectionHeader?.repeatConfig?.maxInstances ?? 20);
    }
  }, [sectionConvertTargetId, convertAnalysis, existingSectionHeader]);

  return (
    <>
      <LinkServiceModal
        isOpen={isLinkServiceModalOpen}
        onClose={onCloseLinkServiceModal}
        form={form}
        catalogServices={catalogServices}
        catalogCategories={catalogCategories}
        onSaveLinkedServices={onSaveLinkedServices}
      />
      <ConfirmActionDialog
        isOpen={isResetConfirmOpen}
        onClose={onCloseResetConfirm}
        title="Reset Variant to Base Form Blueprint"
        description={`Are you sure you want to reset "${selectedVariant}" back to the base form ("${form.name || "Base Form"}")? This will remove any fields added exclusively for "${selectedVariant}" and restore any base sections or fields that were previously hidden for "${selectedVariant}".`}
        confirmLabel="Confirm & Reset Variant"
        cancelLabel="Keep Current View"
        loading={false}
        onConfirm={() => {
          onCloseResetConfirm();
          if (onResetFromBaseForm) onResetFromBaseForm();
        }}
      />
      <ConfirmActionDialog
        isOpen={Boolean(sectionDeleteTarget)}
        onClose={onCloseSectionDelete}
        title={selectedVariant === "ALL" ? "Delete Section" : `Remove Section from "${selectedVariant}"`}
        description={
          sectionDeleteTarget
            ? selectedVariant === "ALL"
              ? `Are you sure you want to permanently delete section "${sectionDeleteTarget.title}" and all ${sectionDeleteTarget.childCount} field(s) inside it from the Base Form?${contractNotice}`
              : `Are you sure you want to remove section "${sectionDeleteTarget.title}" and its ${sectionDeleteTarget.childCount} active field(s) from "${selectedVariant}"? This will hide the section for "${selectedVariant}" while keeping it intact on the shared Base Form for other Service Variants.${contractNotice}`
            : "Are you sure you want to delete this section?"
        }
        confirmLabel={selectedVariant === "ALL" ? "Delete Section & Fields" : "Remove from This Variant"}
        cancelLabel="Cancel"
        loading={false}
        onConfirm={() => {
          if (sectionDeleteTarget) {
            onDeleteField(sectionDeleteTarget.id);
            onCloseSectionDelete();
          }
        }}
      />
      {sectionConvertTargetId && convertAnalysis && onCloseSectionConvert && onConfirmEnableRepeatableSection && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
          onClick={onCloseSectionConvert}
        >
          <div
            className="w-full max-h-[90vh] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-emerald-200 dark:border-emerald-800/70 flex flex-col overflow-hidden"
            style={{ maxWidth: 520 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between bg-emerald-50/70 dark:bg-emerald-950/30">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-950/80 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
                  <Repeat className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    {isSectionAlreadyRepeatable ? "Repeatable Section Settings" : "Convert Section to Repeater"}
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                    Section: <strong>&ldquo;{convertAnalysis.sectionTitle}&rdquo;</strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onCloseSectionConvert}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 max-h-[65vh] overflow-y-auto">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2.5">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1">
                    Add Button Label
                  </label>
                  <input
                    type="text"
                    value={addButtonLabel}
                    onChange={(e) => setAddButtonLabel(e.target.value)}
                    placeholder={`Add New ${convertAnalysis.sectionTitle}`}
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1">
                      Min Entries
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={minInstances}
                      onChange={(e) => {
                        const nextMin = Math.max(1, parseInt(e.target.value, 10) || 1);
                        setMinInstances(nextMin);
                        if (maxInstances < nextMin) setMaxInstances(nextMin);
                      }}
                      className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1">
                      Max Entries
                    </label>
                    <input
                      type="number"
                      min={minInstances}
                      max={100}
                      value={maxInstances}
                      onChange={(e) => {
                        const nextMax = Math.max(minInstances, parseInt(e.target.value, 10) || minInstances);
                        setMaxInstances(nextMax);
                      }}
                      className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-xl border border-dashed border-emerald-300 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/20 flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[11px] text-slate-600 dark:text-slate-300">
                  Button preview:
                </span>
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold shadow-sm">
                  <Plus className="w-3.5 h-3.5" />
                  {addButtonLabel.trim() || `Add New ${convertAnalysis.sectionTitle}`}
                </span>
              </div>

              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                Clients will see <strong>{convertAnalysis.sectionTitle} #1</strong>, and clicking the button re-creates <strong>{convertAnalysis.sectionTitle} #2</strong>, <strong>#3</strong>, etc. below with all fields and nested repeaters intact.
              </p>
            </div>

            <div className="px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 flex flex-wrap items-center justify-between gap-2">
              <div>
                {isSectionAlreadyRepeatable && onConfirmDisableRepeatableSection && (
                  <button
                    type="button"
                    onClick={() => onConfirmDisableRepeatableSection(sectionConvertTargetId)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 text-xs font-semibold hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                  >
                    <SplitSquareVertical className="w-3.5 h-3.5" />
                    <span>Convert to Standard Section</span>
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onCloseSectionConvert}
                  className="px-3.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-semibold hover:bg-white dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onConfirmEnableRepeatableSection(sectionConvertTargetId, {
                      addButtonLabel: addButtonLabel.trim() || `Add New ${convertAnalysis.sectionTitle}`,
                      minInstances,
                      maxInstances,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  <Repeat className="w-3.5 h-3.5" />
                  <span>{isSectionAlreadyRepeatable ? "Save Repeater Settings" : "Convert Section to Repeater"}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {fieldRepeaterTarget && onCloseFieldRepeater && (onConfirmConvertFieldToRepeater || onConfirmUnpackFieldRepeater) && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
          onClick={onCloseFieldRepeater}
        >
          <div
            className="w-full max-h-[90vh] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-emerald-200 dark:border-emerald-800/70 flex flex-col overflow-hidden"
            style={{ maxWidth: 520 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between bg-emerald-50/70 dark:bg-emerald-950/30">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-950/80 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
                  <Repeat className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    {fieldRepeaterTarget.type === "repeater"
                      ? "Convert Repeater to Normal Fields"
                      : "Convert Field to Repeater"}
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                    Field: <strong>&ldquo;{fieldRepeaterTarget.label}&rdquo;</strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onCloseFieldRepeater}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-3 max-h-[65vh] overflow-y-auto">
              {fieldRepeaterTarget.type === "repeater" ? (
                <>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    Unpacking this Repeater Table will convert its{" "}
                    <strong>{fieldRepeaterTarget.repeaterColumns?.length ?? 0}</strong> column
                    {(fieldRepeaterTarget.repeaterColumns?.length ?? 0) === 1 ? "" : "s"} back into individual normal form fields inside this section while preserving labels, types, options, and access policies.
                  </p>
                  {(fieldRepeaterTarget.repeaterColumns?.length ?? 0) > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {(fieldRepeaterTarget.repeaterColumns ?? []).map((col) => (
                        <span
                          key={col.id}
                          className="text-[11px] px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-indigo-800 dark:text-indigo-200 font-medium"
                        >
                          {col.label} ({col.type})
                        </span>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    Converting <strong>&ldquo;{fieldRepeaterTarget.label}&rdquo;</strong> ({fieldRepeaterTarget.type}) into a multi-row <strong>Repeater Table</strong> preserves its label, options, required setting, and access policy as the first column, allowing clients to add multiple rows.
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    A fresh Field ID will be generated (auto-remapping intra-form dependencies) so existing client submissions remain safe.
                  </p>
                </>
              )}
            </div>

            <div className="px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={onCloseFieldRepeater}
                className="px-3.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-semibold hover:bg-white dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              {fieldRepeaterTarget.type === "repeater" ? (
                onConfirmUnpackFieldRepeater && (fieldRepeaterTarget.repeaterColumns?.length ?? 0) > 0 && (
                  <button
                    type="button"
                    onClick={() => onConfirmUnpackFieldRepeater(fieldRepeaterTarget.id)}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-colors cursor-pointer"
                  >
                    <SplitSquareVertical className="w-3.5 h-3.5" />
                    <span>Unpack to Normal Fields</span>
                  </button>
                )
              ) : (
                onConfirmConvertFieldToRepeater && (
                  <button
                    type="button"
                    onClick={() => onConfirmConvertFieldToRepeater(fieldRepeaterTarget.id)}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer"
                  >
                    <Repeat className="w-3.5 h-3.5" />
                    <span>Convert Field to Repeater</span>
                  </button>
                )
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
