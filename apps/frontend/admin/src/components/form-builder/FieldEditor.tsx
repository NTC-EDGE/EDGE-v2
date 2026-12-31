"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  FileText,
  Layout,
  EyeOff,
  Sparkles,
  ShieldCheck,
  Repeat,
  Lock,
  Unlock,
  KeyRound,
  AlertCircle,
  SplitSquareVertical,
  ArrowLeft,
  GitBranch,
  SlidersHorizontal,
  Coins,
  ExternalLink,
} from "lucide-react";
import { useFeesService } from "@/services/feesService";
import { FieldType, FormField, FormSchema, ServiceVariantToolbarItem } from "./types";
import { ConditionBuilder } from "./ConditionBuilder";
import { getFieldLabel, getFieldIcon, findFieldKeyConflict } from "./utils";
import { findParentChoiceBranch } from "./utils/optionBranchUtils";
import { analyzeFieldRepeaterConversion } from "./utils/fieldConversions";
import { LabeledSection, inputClass, FIELDS_WITH_PLACEHOLDER, FIELDS_WITH_OPTIONS } from "./field-editor/FieldEditorPrimitives";
import { FormOverviewPanel } from "./field-editor/FormOverviewPanel";
import { FieldConstraintsEditor } from "./field-editor/FieldConstraintsEditor";
import { RepeaterColumnsEditor } from "./field-editor/RepeaterColumnsEditor";
import { FieldOptionsEditor, OptionBranchActionCallbacks } from "./field-editor/FieldOptionsEditor";
import { AccessPolicyEditor } from "./field-editor/AccessPolicyEditor";

const SCALAR_FIELD_TYPES: ReadonlyArray<{ type: FieldType; label: string }> = [
  { type: "text", label: "Short Text" },
  { type: "textarea", label: "Paragraph / Long Text" },
  { type: "number", label: "Number" },
  { type: "email", label: "Email Address" },
  { type: "phone", label: "Phone Number" },
  { type: "date", label: "Date Picker" },
  { type: "time", label: "Time Picker" },
  { type: "select", label: "Dropdown Select" },
  { type: "radio", label: "Radio Group" },
  { type: "checkbox", label: "Checkboxes" },
  { type: "file", label: "File Upload" },
];

function inferFieldSignalKeys(label: string): string[] {
  const l = label.trim().toLowerCase();
  const keys: string[] = [];
  if (l.includes("station class") || l.includes("class of station") || l.includes("station type")) keys.push("stationClass");
  if (l.includes("power") || l.includes("watt") || l.includes("erp")) {
    keys.push("powerTier", "powerWatts");
  }
  if (l.includes("configuration") || l.includes("operation mode") || l.includes("simplex") || l.includes("duplex")) keys.push("operationMode");
  if (l.includes("transmission") || l.includes("telephony") || l.includes("telegraphy")) keys.push("transmissionMode");
  if (l.includes("amateur class") || l.includes("class of amateur")) keys.push("amateurClass");
  if (l.includes("modification") && (l.includes("scope") || l.includes("type") || l.includes("due to") || l.includes("reason"))) keys.push("modificationScope");
  if (l.includes("bandwidth")) keys.push("bandwidthKHz");
  if (l.includes("spectrum area") || l.includes("area tier")) keys.push("spectrumAreaTier");
  if (l.includes("frequency band")) keys.push("frequencyBand");
  return keys;
}

function parseScalarFieldType(raw: string): FieldType | null {
  const matched = SCALAR_FIELD_TYPES.find((t) => t.type === raw);
  return matched ? matched.type : null;
}

interface FieldEditorProps {
  field: FormField | null;
  form?: FormSchema | null;
  formVariants?: ServiceVariantToolbarItem[];
  onUpdateField: (updates: Partial<FormField>) => void;
  onConvertFieldType?: (fieldId: string, targetType: FieldType) => void;
  onConvertSectionToRepeater?: (sectionHeaderId: string) => void;
  onUnpackRepeater?: (repeaterFieldId: string) => void;
  optionBranchActions?: OptionBranchActionCallbacks;
  onUpdateForm?: (updates: Partial<FormSchema>) => void;
  onSelectField?: (fieldId: string | null) => void;
  onRequestSetActive?: () => void;
  selectedVariant?: string;
  isVariantEditMode?: boolean;
  isReadOnly?: boolean;
  globalFieldKeyMap?: ReadonlyMap<string, string>;
}

export function FieldEditor({
  field,
  form,
  formVariants = [],
  onUpdateField,
  onConvertFieldType,
  onConvertSectionToRepeater,
  onUnpackRepeater,
  optionBranchActions,
  onUpdateForm,
  onSelectField,
  onRequestSetActive,
  selectedVariant = "ALL",
  isReadOnly = false,
  globalFieldKeyMap,
}: FieldEditorProps) {
  const [confirmFieldRepeater, setConfirmFieldRepeater] = useState(false);
  const [isKeyUnlocked, setIsKeyUnlocked] = useState(false);
  const { useFormFieldFeeRuleLinks } = useFeesService();
  const { data: formFeeLinks = [] } = useFormFieldFeeRuleLinks(
    form?.serviceId ?? null,
    form?.id ?? null,
    Boolean(form?.serviceId || form?.id)
  );

  const matchedFeeLinks = useMemo(() => {
    if (!field || field.type === "section-header" || field.type === "divider") return [];
    const signalKeys = inferFieldSignalKeys(field.label ?? "");
    return formFeeLinks.filter((link) => {
      if (
        link.fieldKey &&
        field.fieldKey &&
        link.fieldKey.toLowerCase() === field.fieldKey.toLowerCase()
      ) {
        return true;
      }
      if (link.fieldId && link.fieldId.toLowerCase() === field.id.toLowerCase()) return true;
      if (link.signalKey && signalKeys.includes(link.signalKey)) return true;
      return false;
    });
  }, [field, formFeeLinks]);

  const fieldKeyConflict = useMemo(() => {
    if (!field || field.type === "section-header") return null;
    return findFieldKeyConflict(field.fieldKey, field.id, form?.fields ?? [], globalFieldKeyMap);
  }, [field, form?.fields, globalFieldKeyMap]);

  const feeLinkedOptionValues = useMemo(() => {
    const set = new Set<string>();
    for (const link of matchedFeeLinks) {
      for (const val of link.referencedValues) {
        set.add(val.trim().toLowerCase());
      }
    }
    return set;
  }, [matchedFeeLinks]);

  const uniqueFeeRuleCount = useMemo(() => {
    return new Set(matchedFeeLinks.map((l) => l.ruleId)).size;
  }, [matchedFeeLinks]);

  useEffect(() => {
    setConfirmFieldRepeater(false);
    setIsKeyUnlocked(false);
  }, [field?.id]);

  const parentChoiceBranch = useMemo(() => {
    if (!field || !form?.fields) return null;
    return findParentChoiceBranch(form.fields, field);
  }, [field, form?.fields]);

  const repeaterBranchAnalysis = useMemo(() => {
    if (!field || !form?.fields || field.type === "repeater" || field.type === "section-header" || field.type === "divider") {
      return null;
    }
    return analyzeFieldRepeaterConversion(form.fields, field.id);
  }, [field, form?.fields]);

  if (!field) {
    return (
      <FormOverviewPanel
        form={form}
        onUpdateForm={onUpdateForm}
        onSelectField={onSelectField}
        onRequestSetActive={onRequestSetActive}
      />
    );
  }

  const hasPlaceholder = FIELDS_WITH_PLACEHOLDER.includes(field.type);
  const hasOptions = FIELDS_WITH_OPTIONS.includes(field.type);
  const canConvertFieldType =
    !isReadOnly &&
    field.type !== "section-header" &&
    field.type !== "divider" &&
    Boolean(onConvertFieldType);

  return (
    <div className="h-full overflow-y-auto bg-slate-50 dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 flex flex-col">
      <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 flex-shrink-0 flex items-center justify-between">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-base">{getFieldIcon(field.type)}</span>
          <div className="min-w-0">
            <h2 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider truncate">
              {getFieldLabel(field.type)}
            </h2>
            <p className="text-[10px] text-slate-400 font-mono truncate">
              {field.type !== "section-header" && field.fieldKey
                ? `Key: ${field.fieldKey}`
                : `ID: ${field.id}`}
            </p>
          </div>
        </div>
        {onSelectField && (
          <button
            type="button"
            onClick={() => onSelectField(null)}
            className="text-[10px] text-indigo-600 dark:text-indigo-400 hover:underline shrink-0"
            title="Deselect to view Form Overview"
          >
            Form Overview
          </button>
        )}
      </div>

      {isReadOnly && (
        <div className="p-2.5 mx-4 mt-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs flex items-center gap-2">
          <Lock className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <div>
            <p className="font-bold">Read-Only Version Snapshot</p>
            <p className="text-[11px] text-amber-700 dark:text-amber-300 mt-0.5">
              Property editing is locked. Create a new Draft version to modify this form.
            </p>
          </div>
        </div>
      )}

      {parentChoiceBranch && onSelectField && (
        <div className="mx-4 mt-3">
          <button
            type="button"
            onClick={() => onSelectField(parentChoiceBranch.parentField.id)}
            className="w-full p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-indigo-800 dark:text-indigo-200 text-[11px] font-semibold flex items-center justify-between gap-2 transition-colors"
          >
            <span className="flex items-center gap-1.5 truncate">
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                Back to <strong>{parentChoiceBranch.parentField.label}</strong>
              </span>
            </span>
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[9px] font-bold shrink-0">
              <GitBranch className="w-2.5 h-2.5" />
              {parentChoiceBranch.optionValue}
            </span>
          </button>
        </div>
      )}

      {uniqueFeeRuleCount > 0 && (
        <div className="mx-4 mt-3 p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200 text-xs flex items-start justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0">
            <Coins className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
            <div className="min-w-0">
              <p className="font-semibold truncate">
                Synced with {uniqueFeeRuleCount} fee {uniqueFeeRuleCount === 1 ? "rule" : "rules"}
              </p>
              <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                Option renames auto-sync on save; deletions flag drift in Fees.
              </p>
            </div>
          </div>
          <a
            href="/fees?tab=conditional-rules"
            target="_blank"
            rel="noopener noreferrer"
            className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 hover:underline inline-flex items-center gap-1 shrink-0"
          >
            <span>Rules</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      )}

      {selectedVariant && selectedVariant !== "ALL" && (
        <div className="p-2.5 mx-4 mt-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-indigo-900 dark:text-indigo-200 text-xs flex items-center gap-2">
          <Sparkles className="w-4 h-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
          <div>
            <p className="font-bold">Variant Scoped Editing: {selectedVariant}</p>
            <p className="text-[11px] text-indigo-700 dark:text-indigo-300 mt-0.5">
              Changes will apply only to this service variant and will not affect other variants.
            </p>
          </div>
        </div>
      )}

      <fieldset disabled={isReadOnly} className="flex-1 p-4 space-y-5 overflow-y-auto min-w-0">
        {field.type === "section-header" ? (
          <>
            <LabeledSection
              title="Section Title"
              icon={Layout}
              description="Heading displayed on the section card and client form."
            >
              <input
                type="text"
                value={
                  (selectedVariant !== "ALL" && field.variantTitles?.[selectedVariant]) ||
                  field.sectionTitle ||
                  field.label ||
                  ""
                }
                onChange={(e) => {
                  const val = e.target.value;
                  if (selectedVariant !== "ALL") {
                    onUpdateField({ variantTitles: { ...(field.variantTitles ?? {}), [selectedVariant]: val } });
                  } else {
                    const prevTitle = (field.sectionTitle || field.label || "").trim();
                    const nextUpdates: Partial<FormField> = { label: val, sectionTitle: val };
                    if (field.repeatConfig?.enabled) {
                      const curBtn = (field.repeatConfig.addButtonLabel || "").trim();
                      const isAutoBtn =
                        curBtn === "" ||
                        curBtn === `Add New ${prevTitle}` ||
                        curBtn === `Add Another ${prevTitle}`;
                      if (isAutoBtn) {
                        nextUpdates.repeatConfig = {
                          ...field.repeatConfig,
                          enabled: true,
                          addButtonLabel: val.trim() ? `Add New ${val.trim()}` : undefined,
                        };
                      }
                    }
                    onUpdateField(nextUpdates);
                  }
                }}
                className={inputClass}
                placeholder="e.g. Part I: Applicant Information"
              />
            </LabeledSection>
            <LabeledSection
              title="Repeater Mode"
              icon={Repeat}
              description="Convert this section to a Repeatable Form Section so clients can re-create it below as #1, #2, etc."
            >
              {!field.repeatConfig?.enabled ? (
                <button
                  type="button"
                  onClick={() => {
                    const baseTitle = (field.sectionTitle || field.label || "Section").trim();
                    onUpdateField({
                      repeatConfig: {
                        enabled: true,
                        minInstances: 1,
                        maxInstances: 20,
                        addButtonLabel: `Add New ${baseTitle}`,
                      },
                    });
                  }}
                  className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-700 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors"
                >
                  <Repeat className="w-3.5 h-3.5" />
                  Convert Section to Repeater
                </button>
              ) : (
                <div className="p-3 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[10px] text-emerald-800 dark:text-emerald-200 flex flex-wrap items-center gap-1.5">
                      <span className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 font-bold">
                        {field.sectionTitle || field.label || "Section"} #1
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 font-bold">
                        {field.sectionTitle || field.label || "Section"} #2
                      </span>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider mb-1">
                      Add Button Text
                    </label>
                    <input
                      type="text"
                      value={field.repeatConfig.addButtonLabel ?? ""}
                      onChange={(e) =>
                        onUpdateField({
                          repeatConfig: {
                            ...field.repeatConfig,
                            enabled: true,
                            addButtonLabel: e.target.value,
                          },
                        })
                      }
                      className={inputClass}
                      placeholder={`e.g. Add New ${field.sectionTitle || field.label || "Section"}`}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider mb-1">
                        Min Entries
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={50}
                        value={field.repeatConfig.minInstances ?? 1}
                        onChange={(e) => {
                          const parsed = parseInt(e.target.value, 10);
                          const nextMin = Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
                          const curMax = field.repeatConfig?.maxInstances ?? 20;
                          onUpdateField({
                            repeatConfig: {
                              ...field.repeatConfig,
                              enabled: true,
                              minInstances: nextMin,
                              maxInstances: Math.max(nextMin, curMax),
                            },
                          });
                        }}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider mb-1">
                        Max Entries
                      </label>
                      <input
                        type="number"
                        min={field.repeatConfig.minInstances ?? 1}
                        max={100}
                        value={field.repeatConfig.maxInstances ?? 20}
                        onChange={(e) => {
                          const parsed = parseInt(e.target.value, 10);
                          const curMin = field.repeatConfig?.minInstances ?? 1;
                          const nextMax = Number.isFinite(parsed) && parsed >= curMin ? parsed : curMin;
                          onUpdateField({
                            repeatConfig: {
                              ...field.repeatConfig,
                              enabled: true,
                              maxInstances: nextMax,
                            },
                          });
                        }}
                        className={inputClass}
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onUpdateField({ repeatConfig: undefined })}
                    className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:border-rose-400 hover:text-rose-600 transition-colors"
                  >
                    <SplitSquareVertical className="w-3.5 h-3.5" />
                    Convert to Standard Section
                  </button>
                </div>
              )}
            </LabeledSection>

            <LabeledSection
              title="Section Key (Contract Key)"
              icon={FileText}
              description="Optional machine key matching service contract requiredSections (auto-generated from title if blank)."
            >
              {field.contractRequired && (
                <div className="mb-2 p-2.5 rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 text-teal-900 dark:text-teal-200 text-[11px] flex items-start gap-2">
                  <ShieldCheck className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" />
                  <span>
                    <strong>Contract Linked Section:</strong> This section key is referenced by the Service Contract schema. Keep the exact key intact unless updating the backend contract.
                  </span>
                </div>
              )}
              <input
                type="text"
                value={field.sectionKey ?? ""}
                onChange={(e) => {
                  const sanitized = e.target.value
                    .toLowerCase()
                    .replace(/[^a-z0-9_]/g, "_")
                    .slice(0, 100);
                  onUpdateField({ sectionKey: sanitized });
                }}
                className={`${inputClass} font-mono`}
                placeholder="e.g. station_equipment"
              />
            </LabeledSection>
          </>
        ) : (
          <>
            <LabeledSection
              title="Field Label"
              icon={FileText}
              description="The question or title displayed above the input."
            >
              <input
                type="text"
                value={field.label}
                onChange={(e) => onUpdateField({ label: e.target.value })}
                className={inputClass}
                placeholder="e.g. Full Legal Name, Business Address..."
              />
            </LabeledSection>

            <LabeledSection
              title="Field Key"
              icon={KeyRound}
              badge={
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                    field.isPersisted
                      ? "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300"
                      : "bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300"
                  }`}
                >
                  {field.isPersisted ? "Existing" : "New"}
                </span>
              }
              description={
                field.isPersisted
                  ? "Existing key is preserved while editing."
                  : "New key auto-generated from label until saved."
              }
            >
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={field.fieldKey ?? ""}
                  disabled={Boolean(field.isPersisted && !isKeyUnlocked)}
                  onChange={(e) => {
                    const sanitized = e.target.value
                      .toLowerCase()
                      .replace(/[^a-z0-9_]/g, "_")
                      .slice(0, 100);
                    onUpdateField({ fieldKey: sanitized, isFieldKeyManual: true });
                  }}
                  className={`${inputClass} font-mono ${
                    fieldKeyConflict !== null
                      ? "border-rose-400 dark:border-rose-600 focus:ring-rose-500"
                      : ""
                  } ${
                    field.isPersisted && !isKeyUnlocked
                      ? "bg-slate-100 dark:bg-slate-800/70 text-slate-500 cursor-not-allowed"
                      : ""
                  }`}
                  placeholder="e.g. station_class"
                />
                {field.isPersisted && !isReadOnly && (
                  <button
                    type="button"
                    onClick={() => setIsKeyUnlocked((prev) => !prev)}
                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 hover:text-indigo-600 hover:border-indigo-300 transition-colors shrink-0"
                    title={isKeyUnlocked ? "Lock Field Key" : "Unlock to rename Field Key"}
                  >
                    {isKeyUnlocked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                  </button>
                )}
              </div>
              {fieldKeyConflict !== null && (
                <p className="mt-1 text-[11px] font-medium text-rose-600 dark:text-rose-400 flex items-center gap-1">
                  <AlertCircle className="w-3 h-3 shrink-0" />
                  <span>{fieldKeyConflict.message}</span>
                </p>
              )}
            </LabeledSection>

            {canConvertFieldType && onConvertFieldType && (
              <>
                <LabeledSection
                  title="Repeater Mode"
                  icon={Repeat}
                  description="Convert this field to or from a multi-row Repeater Field."
                >
                  {field.type !== "repeater" ? (
                    !confirmFieldRepeater ? (
                      <button
                        type="button"
                        onClick={() => setConfirmFieldRepeater(true)}
                        className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-700 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors"
                      >
                        <Repeat className="w-3.5 h-3.5" />
                        Convert Field to Repeater
                      </button>
                    ) : (
                      <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 space-y-2">
                        {repeaterBranchAnalysis?.hasBranches ? (
                          <div className="space-y-1.5">
                            <p className="text-[10px] font-bold text-indigo-800 dark:text-indigo-200 flex items-center gap-1">
                              <GitBranch className="w-3 h-3 shrink-0" />
                              <span>
                                Includes {repeaterBranchAnalysis.branchFieldCount} conditional branch{" "}
                                {repeaterBranchAnalysis.branchFieldCount === 1 ? "field" : "fields"}
                                {repeaterBranchAnalysis.branchSectionCount > 0
                                  ? ` (${repeaterBranchAnalysis.branchSectionCount} branch ${
                                      repeaterBranchAnalysis.branchSectionCount === 1 ? "section" : "sections"
                                    })`
                                  : ""}
                              </span>
                            </p>
                            <p className="text-[10px] text-amber-900 dark:text-amber-200 leading-snug">
                              All child branch fields will move inside this Repeater with their option-branch visibility preserved per row.
                            </p>
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {repeaterBranchAnalysis.optionSummaries.map((sum) => (
                                <span
                                  key={sum.optionValue}
                                  className="px-1.5 py-0.5 rounded bg-white/80 dark:bg-slate-900/70 border border-indigo-200 dark:border-indigo-800 text-[9px] font-semibold text-indigo-700 dark:text-indigo-300"
                                >
                                  &ldquo;{sum.optionValue}&rdquo; → {sum.labels.join(", ")}
                                </span>
                              ))}
                            </div>
                          </div>
                        ) : (
                          <p className="text-[10px] text-amber-900 dark:text-amber-200 leading-snug">
                            Converting to a Repeater Field generates a new Field ID (auto-remapping intra-form dependencies) so existing client submissions remain safe.
                          </p>
                        )}
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              onConvertFieldType(field.id, "repeater");
                              setConfirmFieldRepeater(false);
                            }}
                            className="flex-1 py-1.5 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold"
                          >
                            Confirm Convert
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmFieldRepeater(false)}
                            className="py-1.5 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )
                  ) : (
                    onUnpackRepeater &&
                    (field.repeaterColumns?.length ?? 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => onUnpackRepeater(field.id)}
                        className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:border-indigo-400 hover:text-indigo-600 transition-colors"
                      >
                        <SplitSquareVertical className="w-3.5 h-3.5" />
                        Convert to Normal Fields ({field.repeaterColumns?.length})
                      </button>
                    )
                  )}
                </LabeledSection>

                {field.type !== "repeater" && (
                  <LabeledSection
                    title="Input Type"
                    icon={SlidersHorizontal}
                    description="Change the input control used for this field."
                  >
                    <select
                      value={field.type}
                      onChange={(e) => {
                        const nextType = parseScalarFieldType(e.target.value);
                        if (nextType && nextType !== field.type) {
                          onConvertFieldType(field.id, nextType);
                        }
                      }}
                      className={inputClass}
                    >
                      {SCALAR_FIELD_TYPES.map((opt) => (
                        <option key={opt.type} value={opt.type}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </LabeledSection>
                )}
              </>
            )}
          </>
        )}

        {hasPlaceholder && (
          <LabeledSection
            title="Placeholder Text"
            description="Subtle example text shown inside the input before typing."
          >
            <input
              type="text"
              value={field.placeholder ?? ""}
              onChange={(e) => onUpdateField({ placeholder: e.target.value })}
              className={inputClass}
              placeholder="e.g. Enter your complete address..."
            />
          </LabeledSection>
        )}

        {field.type !== "section-header" &&
          field.type !== "divider" &&
          field.type !== "repeater" &&
          field.type !== "file" && (
            <LabeledSection
              title="Standard Value (Default)"
              description="Pre-filled value shown on client and evaluator forms (editable by evaluator when set to Evaluator Edit Only)."
            >
              {(field.type === "select" || field.type === "radio") &&
              (field.options?.length ?? 0) > 0 ? (
                <select
                  value={field.defaultValue ?? ""}
                  onChange={(e) =>
                    onUpdateField({
                      defaultValue: e.target.value.length > 0 ? e.target.value : undefined,
                    })
                  }
                  className={inputClass}
                >
                  <option value="">None</option>
                  {(field.options ?? []).map((opt) => (
                    <option key={opt.id} value={opt.value || opt.label}>
                      {opt.label || opt.value}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={field.defaultValue ?? ""}
                  onChange={(e) =>
                    onUpdateField({
                      defaultValue: e.target.value.length > 0 ? e.target.value : undefined,
                    })
                  }
                  className={inputClass}
                  placeholder="Optional pre-filled standard value..."
                />
              )}
            </LabeledSection>
          )}

        {field.type !== "section-header" && field.type !== "divider" && (
          <LabeledSection
            title="Help / Guidance Text"
            description="Helper instructions displayed underneath the input for end users."
          >
            <input
              type="text"
              value={field.helpText ?? ""}
              onChange={(e) => onUpdateField({ helpText: e.target.value })}
              className={inputClass}
              placeholder="e.g. Please provide your registered address per official ID"
            />
          </LabeledSection>
        )}

        {hasOptions && (
          <FieldOptionsEditor
            field={field}
            form={form}
            isReadOnly={isReadOnly}
            onUpdateField={onUpdateField}
            onSelectField={onSelectField}
            branchActions={optionBranchActions}
            feeLinkedOptionValues={feeLinkedOptionValues}
          />
        )}

        <FieldConstraintsEditor
          field={field}
          onUpdateField={onUpdateField}
          isReadOnly={isReadOnly}
        />

        {field.type !== "divider" && (
          <AccessPolicyEditor
            policy={field.accessPolicy}
            isSection={field.type === "section-header"}
            disabled={isReadOnly}
            onChange={(nextPolicy) => onUpdateField({ accessPolicy: nextPolicy })}
          />
        )}

        {(field.type === "repeater" || field.type === "spreadsheet") && (
          <RepeaterColumnsEditor field={field} onUpdateField={onUpdateField} />
        )}

        {field.type !== "divider" && (
          <LabeledSection
            title={
              field.type === "section-header"
                ? "Section Visibility & Conditional Rules"
                : "Conditional Visibility & Role Rules"
            }
            icon={EyeOff}
            description={field.type === "section-header"
              ? "Control when this section appears or locks on Client based on Service, Variant, Element, Applicant Type, or field answers."
              : "Control when this field appears or locks on Client based on Service, Variant, Element, Applicant Type, or field answers."}
          >
            <ConditionBuilder
              field={field}
              form={form}
              formVariants={formVariants}
              onUpdateField={onUpdateField}
            />
          </LabeledSection>
        )}
      </fieldset>
    </div>
  );
}
