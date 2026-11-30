"use client";

import React, { useMemo, useState } from "react";
import {
  FileText,
  Layout,
  EyeOff,
  Sparkles,
  ShieldCheck,
  Repeat,
  ArrowLeftRight,
  Lock,
  AlertTriangle,
  SplitSquareVertical,
  ArrowLeft,
  GitBranch,
} from "lucide-react";
import { FieldType, FormField, FormSchema, ServiceVariantToolbarItem } from "./types";
import { ConditionBuilder } from "./ConditionBuilder";
import { getFieldLabel, getFieldIcon } from "./utils";
import {
  analyzeSectionConversionImpact,
  isStructuralConversion,
} from "./utils/fieldConversions";
import { findParentChoiceBranch } from "./utils/optionBranchUtils";
import { LabeledSection, inputClass, FIELDS_WITH_PLACEHOLDER, FIELDS_WITH_OPTIONS } from "./field-editor/FieldEditorPrimitives";
import { FormOverviewPanel } from "./field-editor/FormOverviewPanel";
import { FieldConstraintsEditor } from "./field-editor/FieldConstraintsEditor";
import { RepeaterColumnsEditor } from "./field-editor/RepeaterColumnsEditor";
import { FieldOptionsEditor, OptionBranchActionCallbacks } from "./field-editor/FieldOptionsEditor";
import { AccessPolicyEditor } from "./field-editor/AccessPolicyEditor";

const CONVERTIBLE_FIELD_TYPES: ReadonlyArray<{ type: FieldType; label: string }> = [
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
  { type: "repeater", label: "Repeater Table (Multi-Row)" },
];

function parseConvertibleFieldType(raw: string): FieldType | null {
  const matched = CONVERTIBLE_FIELD_TYPES.find((t) => t.type === raw);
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
}: FieldEditorProps) {
  const [pendingTypeConversion, setPendingTypeConversion] = useState<FieldType | null>(null);
  const [showSectionConvertConfirm, setShowSectionConvertConfirm] = useState(false);

  const sectionImpact = useMemo(() => {
    if (!field || field.type !== "section-header" || !form?.fields) return null;
    return analyzeSectionConversionImpact(form.fields, field.id);
  }, [field, form?.fields]);

  const parentChoiceBranch = useMemo(() => {
    if (!field || !form?.fields) return null;
    return findParentChoiceBranch(form.fields, field);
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
            <p className="text-[10px] text-slate-400 font-mono truncate">ID: {field.id}</p>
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
              title="Section Heading Title"
              icon={Layout}
              description="Heading text displayed on the section card header and form outline."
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
                    onUpdateField({ label: val, sectionTitle: val });
                  }
                }}
                className={inputClass}
                placeholder="e.g. Part I: Applicant Information"
              />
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
                onChange={(e) => onUpdateField({ sectionKey: e.target.value })}
                className={`${inputClass} font-mono`}
                placeholder="e.g. applicant_information"
              />
            </LabeledSection>

            {!isReadOnly && onConvertSectionToRepeater && sectionImpact && (
              <LabeledSection
                title="Repeatable Section / Table Mode"
                icon={Repeat}
                description="Turn this section into a multi-row Repeater Table while keeping the section header and contract key intact."
              >
                {sectionImpact.existingRepeaterId && sectionImpact.convertibleFields.length === 0 ? (
                  <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 space-y-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-800 dark:text-emerald-200">
                      <Repeat className="w-3.5 h-3.5" />
                      <span>Repeatable Section Active</span>
                    </div>
                    <p className="text-[10px] text-emerald-700 dark:text-emerald-300 leading-snug">
                      This section already contains {sectionImpact.existingRepeaterCount} Repeater Table
                      {sectionImpact.existingRepeaterCount === 1 ? "" : "s"}.
                    </p>
                    {onSelectField && (
                      <button
                        type="button"
                        onClick={() => onSelectField(sectionImpact.existingRepeaterId)}
                        className="w-full py-1.5 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold transition-colors"
                      >
                        Edit Repeater Columns →
                      </button>
                    )}
                  </div>
                ) : sectionImpact.convertibleFields.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => onConvertSectionToRepeater(field.id)}
                    className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors"
                  >
                    <Repeat className="w-3.5 h-3.5" />
                    Make Repeatable Section (Add Repeater Table)
                  </button>
                ) : !showSectionConvertConfirm ? (
                  <button
                    type="button"
                    onClick={() => setShowSectionConvertConfirm(true)}
                    className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-xs font-bold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors"
                  >
                    <Repeat className="w-3.5 h-3.5" />
                    Convert {sectionImpact.convertibleFields.length} Field
                    {sectionImpact.convertibleFields.length === 1 ? "" : "s"} into Repeater Table
                  </button>
                ) : (
                  <div className="p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-300 dark:border-indigo-700 space-y-2.5">
                    <p className="text-[11px] font-bold text-indigo-950 dark:text-indigo-100">
                      Preview: {sectionImpact.convertibleFields.length} Repeater Column
                      {sectionImpact.convertibleFields.length === 1 ? "" : "s"}
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {sectionImpact.convertibleFields.map((cf) => (
                        <span
                          key={cf.id}
                          className="text-[10px] px-2 py-0.5 rounded-full bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 text-slate-700 dark:text-slate-200 font-medium"
                        >
                          {cf.label} ({cf.type})
                        </span>
                      ))}
                    </div>
                    {sectionImpact.skippedFields.length > 0 && (
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">
                        Preserved / skipped:{" "}
                        {sectionImpact.skippedFields.map((s) => `${s.field.label} (${s.reason})`).join(", ")}
                      </p>
                    )}
                    {sectionImpact.externalDependencies.length > 0 && (
                      <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-[10px] text-amber-800 dark:text-amber-200 flex items-start gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>
                          <strong>Warning:</strong>{" "}
                          {sectionImpact.externalDependencies
                            .map((d) => `"${d.dependentFieldLabel}" depends on "${d.targetFieldLabel}"`)
                            .join("; ")}
                          . Update those conditions after conversion.
                        </span>
                      </div>
                    )}
                    <p className="text-[10px] text-indigo-800 dark:text-indigo-300 leading-snug">
                      A new Repeater Field ID will be generated so historical submissions remain safe. Your section header
                      {sectionImpact.contractRequired ? " & contract key" : ""} will be preserved.
                    </p>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          onConvertSectionToRepeater(field.id);
                          setShowSectionConvertConfirm(false);
                        }}
                        className="flex-1 py-1.5 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold transition-colors"
                      >
                        Confirm Conversion
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowSectionConvertConfirm(false)}
                        className="py-1.5 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-[11px] font-semibold hover:bg-white dark:hover:bg-slate-800"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </LabeledSection>
            )}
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

            {canConvertFieldType && onConvertFieldType && (
              <LabeledSection
                title="Field Type & Repeater Conversion"
                icon={ArrowLeftRight}
                description="Switch input type or convert this field to/from a multi-row Repeater Table."
              >
                <div className="space-y-2">
                  <select
                    value={pendingTypeConversion ?? field.type}
                    onChange={(e) => {
                      const nextType = parseConvertibleFieldType(e.target.value);
                      if (!nextType || nextType === field.type) {
                        setPendingTypeConversion(null);
                        return;
                      }
                      if (isStructuralConversion(field.type, nextType)) {
                        setPendingTypeConversion(nextType);
                      } else {
                        onConvertFieldType(field.id, nextType);
                        setPendingTypeConversion(null);
                      }
                    }}
                    className={inputClass}
                  >
                    {CONVERTIBLE_FIELD_TYPES.map((opt) => (
                      <option key={opt.type} value={opt.type}>
                        {opt.label}
                      </option>
                    ))}
                  </select>

                  {pendingTypeConversion && (
                    <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 space-y-2">
                      <p className="text-[10px] text-amber-900 dark:text-amber-200 leading-snug">
                        <strong>Structural Conversion:</strong> Converting between a single field and a Repeater Table generates a new Field ID (auto-remapping intra-form dependencies) so existing client submissions remain safe.
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            onConvertFieldType(field.id, pendingTypeConversion);
                            setPendingTypeConversion(null);
                          }}
                          className="flex-1 py-1.5 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold"
                        >
                          Confirm Convert to {getFieldLabel(pendingTypeConversion)}
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingTypeConversion(null)}
                          className="py-1.5 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {field.type !== "repeater" && !pendingTypeConversion && (
                    <button
                      type="button"
                      onClick={() => setPendingTypeConversion("repeater")}
                      className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg border border-dashed border-indigo-300 dark:border-indigo-700 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/30 transition-colors"
                    >
                      <Repeat className="w-3.5 h-3.5" />
                      Convert Field to Repeater Table
                    </button>
                  )}

                  {field.type === "repeater" && onUnpackRepeater && (field.repeaterColumns?.length ?? 0) > 0 && (
                    <button
                      type="button"
                      onClick={() => onUnpackRepeater(field.id)}
                      className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:border-indigo-400 hover:text-indigo-600 transition-colors"
                    >
                      <SplitSquareVertical className="w-3.5 h-3.5" />
                      Unpack {field.repeaterColumns?.length} Columns to Normal Fields
                    </button>
                  )}
                </div>
              </LabeledSection>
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

        {field.type === "repeater" && (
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
