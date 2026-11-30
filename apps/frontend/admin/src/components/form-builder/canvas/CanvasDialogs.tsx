"use client";

import React, { useMemo } from "react";
import { AlertTriangle, Repeat, X } from "lucide-react";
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
  onConfirmConvertSectionToRepeater,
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
  onConfirmConvertSectionToRepeater?: (sectionHeaderId: string) => void;
}) {
  const contractNotice = sectionDeleteTarget?.contractRequired
    ? " Warning: This section is linked to the Service Contract schema — removing or renaming its key may affect backend contract validation."
    : "";

  const convertAnalysis = useMemo(() => {
    if (!sectionConvertTargetId) return null;
    return analyzeSectionConversionImpact(form.fields, sectionConvertTargetId);
  }, [form.fields, sectionConvertTargetId]);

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
      {sectionConvertTargetId && convertAnalysis && onCloseSectionConvert && onConfirmConvertSectionToRepeater && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
          onClick={onCloseSectionConvert}
        >
          <div
            className="w-full bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-emerald-200 dark:border-emerald-800/70 flex flex-col overflow-hidden"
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
                    Convert Section into Repeater Table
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

            <div className="p-5 space-y-3 max-h-[60vh] overflow-y-auto">
              {convertAnalysis.convertibleFields.length > 0 ? (
                <>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    The following <strong>{convertAnalysis.convertibleFields.length}</strong> field
                    {convertAnalysis.convertibleFields.length === 1 ? "" : "s"} will be combined into a multi-row Repeater Table inside this section:
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {convertAnalysis.convertibleFields.map((cf) => (
                      <span
                        key={cf.id}
                        className="text-[11px] px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-indigo-800 dark:text-indigo-200 font-medium"
                      >
                        {cf.label} ({cf.type})
                      </span>
                    ))}
                  </div>
                </>
              ) : (
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  This section has no normal fields yet. Converting it will insert a ready-to-use <strong>Repeater Table</strong> with a starter column so you can immediately add or customize repeatable columns.
                </p>
              )}

              {convertAnalysis.skippedFields.length > 0 && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Preserved / skipped:{" "}
                  {convertAnalysis.skippedFields.map((s) => `${s.field.label} (${s.reason})`).join(", ")}
                </p>
              )}

              {convertAnalysis.externalDependencies.length > 0 && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-[11px] text-amber-800 dark:text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    <strong>Dependency Warning:</strong>{" "}
                    {convertAnalysis.externalDependencies
                      .map((d) => `"${d.dependentFieldLabel}" depends on "${d.targetFieldLabel}"`)
                      .join("; ")}
                    . Please update those conditions after conversion.
                  </span>
                </div>
              )}

              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                A new Repeater Field ID will be generated to keep historical client submissions safe. Your section header
                {convertAnalysis.contractRequired ? " and Service Contract key" : ""} will remain intact.
              </p>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 flex justify-end gap-2">
              <button
                type="button"
                onClick={onCloseSectionConvert}
                className="px-3.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-semibold hover:bg-white dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => onConfirmConvertSectionToRepeater(sectionConvertTargetId)}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer"
              >
                <Repeat className="w-3.5 h-3.5" />
                <span>Convert to Repeater Table</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
