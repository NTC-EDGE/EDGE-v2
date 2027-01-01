"use client";

import React, { useState } from "react";
import { Building2, Layers, CheckCircle2, Code2, Eye, Plus, Trash2, Sliders, Lock, ShieldCheck, User } from "lucide-react";
import { parseFieldCondition } from "./utils";
import { isRepeaterColumnVisible, pruneHiddenRepeaterRowValues } from "./utils/fieldConversions";
import {
  isFieldApplicableForVariant as checkFieldApplicableForVariant,
  resolveFieldForVariant,
} from "./utils/variantConditionUtils";
import { collectAllFormVariants } from "./canonicalFormServices";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FieldAccessPolicy, FieldCondition, FieldDependencyRule, FormSchema, FormField, RepeaterColumn } from "./types";
import { AdminSpreadsheetPreviewControl } from "./shared/AdminSpreadsheetPreviewControl";

interface FormPreviewModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  form: FormSchema;
}

type PreviewRole = "client" | "evaluator";

interface EffectivePreviewFieldState {
  visible: boolean;
  disabled: boolean;
  required: boolean;
  isEvaluatorManaged: boolean;
  isMasterPoolOnly?: boolean;
  disabledNotice?: string;
}

function evaluateDepRule(
  dep: FieldDependencyRule,
  formValues: Record<string, string>,
  keyToFieldId?: ReadonlyMap<string, string>
): boolean {
  const refKey = (dep.fieldKey || dep.fieldId || "").trim();
  const refLower = refKey.toLowerCase();
  const mappedId = keyToFieldId?.get(refLower);
  const parentVal = (
    formValues[refKey] ??
    formValues[refLower] ??
    (mappedId ? formValues[mappedId] : undefined) ??
    (dep.fieldId ? formValues[dep.fieldId] : undefined) ??
    ""
  ).trim();
  const targetVal = (dep.value ?? "").trim();
  const normParent = parentVal.toLowerCase();
  const normTarget = targetVal.toLowerCase();

  if (dep.operator === "is_not_empty") return parentVal.length > 0;
  if (dep.operator === "is_empty") return parentVal.length === 0;
  if (dep.operator === "equals") {
    if (!normTarget) return true;
    // Support comma-separated checkbox selections too
    const parts = normParent.split(",").map((p) => p.trim()).filter(Boolean);
    return normParent === normTarget || parts.includes(normTarget);
  }
  if (dep.operator === "not_equals") {
    if (!normTarget) return true;
    const parts = normParent.split(",").map((p) => p.trim()).filter(Boolean);
    return normParent !== normTarget && !parts.includes(normTarget);
  }
  if (dep.operator === "contains") {
    if (!normTarget) return true;
    return normParent.includes(normTarget);
  }
  return true;
}

function evaluateDependencies(
  deps: FieldDependencyRule[] | undefined,
  combinator: "AND" | "OR" | undefined,
  formValues: Record<string, string>,
  keyToFieldId?: ReadonlyMap<string, string>
): boolean {
  if (!deps || deps.length === 0) return true;
  if (combinator === "OR") {
    return deps.some((d) => evaluateDepRule(d, formValues, keyToFieldId));
  }
  if (combinator === "AND") {
    return deps.every((d) => evaluateDepRule(d, formValues, keyToFieldId));
  }
  // Unspecified combinator: group multiple `equals` rules targeting the SAME parent field with OR
  const sameFieldEquals = new Map<string, FieldDependencyRule[]>();
  const standalone: FieldDependencyRule[] = [];
  for (const d of deps) {
    const depRef = (d.fieldKey || d.fieldId || "").trim();
    if (d.operator === "equals" && depRef.length > 0) {
      const k = depRef.toLowerCase();
      const grp = sameFieldEquals.get(k) ?? [];
      grp.push(d);
      sameFieldEquals.set(k, grp);
    } else {
      standalone.push(d);
    }
  }
  for (const grp of sameFieldEquals.values()) {
    if (!grp.some((d) => evaluateDepRule(d, formValues, keyToFieldId))) return false;
  }
  return standalone.every((d) => evaluateDepRule(d, formValues, keyToFieldId));
}

function evaluatePreviewFieldState(
  field: FormField,
  sectionHeader: FormField | undefined,
  role: PreviewRole,
  selectedVariant: string,
  applicantType: "all" | "individual" | "company",
  formValues: Record<string, string>,
  keyToFieldId?: ReadonlyMap<string, string>
): EffectivePreviewFieldState {
  if (field.type === "divider") {
    return { visible: true, disabled: false, required: false, isEvaluatorManaged: false };
  }

  const checkCondVisible = (f: FormField): boolean => {
    if (!checkFieldApplicableForVariant(f, selectedVariant)) return false;
    const cond: FieldCondition | undefined =
      f.condition ?? (f.visibilityCondition ? parseFieldCondition(f.visibilityCondition) : undefined);
    if (!cond) return true;
    if (applicantType !== "all" && cond.applicantTypes && cond.applicantTypes.length > 0) {
      if (!cond.applicantTypes.includes(applicantType)) return false;
    }
    if (!evaluateDependencies(cond.fieldDependencies, cond.combinator, formValues, keyToFieldId)) {
      return false;
    }
    return true;
  };

  if (sectionHeader && !checkCondVisible(sectionHeader)) {
    return { visible: false, disabled: false, required: false, isEvaluatorManaged: false };
  }
  if (!checkCondVisible(field)) {
    return { visible: false, disabled: false, required: false, isEvaluatorManaged: false };
  }

  const ownCond: FieldCondition | undefined =
    field.condition ?? (field.visibilityCondition ? parseFieldCondition(field.visibilityCondition) : undefined);
  const isMasterPoolOnly =
    selectedVariant === "ALL" &&
    Array.isArray(ownCond?.variants) &&
    ownCond.variants.length > 0 &&
    ownCond.variants.every((v) => v.trim().toUpperCase() === "__NONE__");

  // Merge section accessPolicy and field accessPolicy (field overrides section, except evaluator_only on section hides on client)
  const effectivePolicy: FieldAccessPolicy | undefined =
    field.accessPolicy ?? sectionHeader?.accessPolicy;
  let visible = true;
  let disabled = false;
  let required = Boolean(field.required);
  let isEvaluatorManaged = false;
  let disabledNotice = effectivePolicy?.clientDisabledNotice;

  const mode = effectivePolicy?.mode ?? "client_editable";
  if (sectionHeader?.accessPolicy?.mode === "evaluator_only" && role === "client") {
    visible = false;
  } else if (mode === "evaluator_only") {
    isEvaluatorManaged = true;
    if (role === "client") {
      visible = false;
      required = false;
    } else {
      disabled = false;
      required = Boolean(effectivePolicy?.requiredForEvaluator ?? field.required);
    }
  } else if (mode === "client_readonly") {
    isEvaluatorManaged = true;
    if (role === "client") {
      disabled = true;
      required = false;
      disabledNotice = disabledNotice || "To be accomplished by NTC Evaluator";
    } else {
      disabled = false;
      required = Boolean(effectivePolicy?.requiredForEvaluator ?? field.required);
    }
  } else if (mode === "readonly_all") {
    disabled = true;
    required = false;
  }

  // Evaluate conditional behaviorRules on section and field
  const allBehaviorRules = [
    ...(sectionHeader?.condition?.behaviorRules ?? []),
    ...(field.condition?.behaviorRules ?? []),
  ];
  for (const rule of allBehaviorRules) {
    const varMatch =
      !rule.variants ||
      rule.variants.length === 0 ||
      selectedVariant === "ALL" ||
      rule.variants.some((v) => v.toLowerCase().trim() === selectedVariant.toLowerCase().trim());
    const appTypeMatch =
      !rule.applicantTypes ||
      rule.applicantTypes.length === 0 ||
      applicantType === "all" ||
      rule.applicantTypes.includes(applicantType);
    const depMatch = evaluateDependencies(rule.fieldDependencies, rule.combinator, formValues, keyToFieldId);
    if (varMatch && appTypeMatch && depMatch) {
      if (rule.action === "hide") {
        visible = false;
      } else if (rule.action === "evaluator_only") {
        isEvaluatorManaged = true;
        if (role === "client") {
          visible = false;
          required = false;
        }
      } else if (rule.action === "disable_on_client") {
        isEvaluatorManaged = true;
        if (role === "client") {
          disabled = true;
          required = false;
          disabledNotice = rule.noticeText || disabledNotice || "Locked on Client — Editable by NTC Evaluator";
        }
      } else if (rule.action === "require_on_client" && role === "client" && !disabled) {
        required = true;
      }
    }
  }

  return { visible, disabled, required, isEvaluatorManaged, isMasterPoolOnly, disabledNotice };
}

interface PreviewFieldProps {
  field: FormField;
  value?: string;
  onChange?: (val: string) => void;
  effectiveState: EffectivePreviewFieldState;
  role: PreviewRole;
}

function PreviewField({ field, value = "", onChange, effectiveState, role }: PreviewFieldProps) {
  const { disabled, required, isEvaluatorManaged, isMasterPoolOnly, disabledNotice } = effectiveState;

  const labelEl = (
    <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
        {field.label}
        {required && <span className="text-rose-500 ml-1 font-bold">*</span>}
      </label>
      <div className="flex flex-wrap items-center gap-1">
        {isMasterPoolOnly && (
          <span
            title="Stored in Master Pool only — not yet assigned to any Service Variant"
            className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-300 dark:border-slate-600"
          >
            Master Pool
          </span>
        )}
        {isEvaluatorManaged && role === "client" && (
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
            <Lock className="w-2.5 h-2.5" />
            For NTC Evaluator
          </span>
        )}
        {isEvaluatorManaged && role === "evaluator" && (
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-violet-100 dark:bg-violet-950/60 text-violet-800 dark:text-violet-300 border border-violet-300 dark:border-violet-700">
            <ShieldCheck className="w-2.5 h-2.5" />
            Evaluator Editable
          </span>
        )}
      </div>
    </div>
  );

  const inputClass = `w-full px-3 py-2 text-xs border rounded-lg transition-all focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
    disabled
      ? "bg-slate-100 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 cursor-not-allowed"
      : "bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white placeholder-slate-400"
  }`;

  const helpText = (
    <>
      {disabled && disabledNotice && (
        <p className="text-[11px] text-amber-700 dark:text-amber-300 mt-1 flex items-center gap-1">
          <Lock className="w-3 h-3 shrink-0" />
          <span>{disabledNotice}</span>
        </p>
      )}
      {field.helpText && (
        <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">{field.helpText}</p>
      )}
    </>
  );

  if (field.type === "section-header") {
    return (
      <div className="col-span-1 sm:col-span-2 pt-3 pb-1 border-b border-indigo-200 dark:border-indigo-800 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider">
          {field.sectionTitle || field.label}
        </h3>
        <div className="flex flex-wrap items-center gap-1">
          {isMasterPoolOnly && (
            <span
              title="Stored in Master Pool only — not yet assigned to any Service Variant"
              className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-300 dark:border-slate-600"
            >
              Master Pool
            </span>
          )}
          {isEvaluatorManaged && (
            <span
              className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                role === "client"
                  ? "bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700"
                  : "bg-violet-100 dark:bg-violet-950/60 text-violet-800 dark:text-violet-300 border-violet-300 dark:border-violet-700"
              }`}
            >
              {role === "client" ? (
                <>
                  <Lock className="w-2.5 h-2.5" />
                  Official Use Section (Locked)
                </>
              ) : (
                <>
                  <ShieldCheck className="w-2.5 h-2.5" />
                  Evaluator Section
                </>
              )}
            </span>
          )}
        </div>
      </div>
    );
  }

  if (field.type === "divider") {
    return <div className="col-span-1 sm:col-span-2"><hr className="border-slate-200 dark:border-slate-800 my-2" /></div>;
  }

  const colSpanClass = (field.cols ?? 2) === 1 ? "col-span-1" : "col-span-1 sm:col-span-2";

  if (field.type === "textarea") {
    return (
      <div className={colSpanClass}>
        {labelEl}
        <textarea
          placeholder={disabled && disabledNotice ? disabledNotice : field.placeholder || "Enter detailed text..."}
          className={`${inputClass} h-20 resize-vertical`}
          minLength={field.minLength}
          maxLength={field.maxLength}
          required={required}
          disabled={disabled}
          value={value}
          onChange={(e) => onChange?.(e.target.value)}
        />
        {helpText}
      </div>
    );
  }

  if (field.type === "select") {
    return (
      <div className={colSpanClass}>
        {labelEl}
        <select className={inputClass} required={required} disabled={disabled} value={value} onChange={(e) => onChange?.(e.target.value)}>
          <option value="">
            {disabled && disabledNotice ? disabledNotice : field.placeholder || "-- Please Select --"}
          </option>
          {(field.options ?? []).map((opt) => (
            <option key={opt.id} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        {helpText}
      </div>
    );
  }

  if (field.type === "radio") {
    return (
      <div className={colSpanClass}>
        {labelEl}
        <div className="space-y-1.5 pt-1">
          {(field.options ?? []).map((opt) => (
            <label key={opt.id} className={`flex items-center gap-2.5 text-xs ${disabled ? "text-slate-400 cursor-not-allowed" : "text-slate-700 dark:text-slate-300 cursor-pointer"}`}>
              <input
                type="radio"
                name={field.id}
                value={opt.value}
                checked={value === opt.value}
                disabled={disabled}
                onChange={() => onChange?.(opt.value)}
                required={required}
                className="w-3.5 h-3.5 text-indigo-600 border-slate-300 focus:ring-indigo-500"
              />
              <span>{opt.label}</span>
            </label>
          ))}
        </div>
        {helpText}
      </div>
    );
  }

  if (field.type === "checkbox") {
    const selectedItems = value
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const toggleItem = (optVal: string) => {
      const next = selectedItems.includes(optVal)
        ? selectedItems.filter((v) => v !== optVal)
        : [...selectedItems, optVal];
      onChange?.(next.join(", "));
    };

    return (
      <div className={colSpanClass}>
        {labelEl}
        <div className="space-y-1.5 pt-1">
          {(field.options ?? []).map((opt) => (
            <label key={opt.id} className={`flex items-center gap-2.5 text-xs ${disabled ? "text-slate-400 cursor-not-allowed" : "text-slate-700 dark:text-slate-300 cursor-pointer"}`}>
              <input
                type="checkbox"
                value={opt.value}
                disabled={disabled}
                checked={selectedItems.includes(opt.value)}
                onChange={() => toggleItem(opt.value)}
                className="w-3.5 h-3.5 text-indigo-600 border-slate-300 rounded focus:ring-indigo-500"
              />
              <span>{opt.label}</span>
            </label>
          ))}
          {(field.options ?? []).length === 0 && (
            <label className={`flex items-center gap-2.5 text-xs ${disabled ? "text-slate-400 cursor-not-allowed" : "text-slate-700 dark:text-slate-300 cursor-pointer"}`}>
              <input
                type="checkbox"
                value="true"
                disabled={disabled}
                checked={value === "true"}
                onChange={(e) => onChange?.(e.target.checked ? "true" : "")}
                className="w-3.5 h-3.5 text-indigo-600 border-slate-300 rounded focus:ring-indigo-500"
              />
              <span>{field.placeholder || field.label || "Checkbox option"}</span>
            </label>
          )}
        </div>
        {helpText}
      </div>
    );
  }

  if (field.type === "file") {
    return (
      <div className={colSpanClass}>
        {labelEl}
        <div className="relative">
          <input
            type="file"
            accept={field.acceptedFileTypes}
            required={required}
            disabled={disabled}
            className="w-full text-xs text-slate-500 dark:text-slate-400 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-indigo-50 dark:file:bg-indigo-900/30 file:text-indigo-600 dark:file:text-indigo-300 hover:file:bg-indigo-100 cursor-pointer border border-slate-200 dark:border-slate-700 rounded-lg p-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
          />
        </div>
        {field.maxFileSizeMb && (
          <p className="text-[10px] text-slate-400 mt-1">Maximum file size: {field.maxFileSizeMb}MB</p>
        )}
        {helpText}
      </div>
    );
  }

  if (field.type === "spreadsheet") {
    return (
      <AdminSpreadsheetPreviewControl
        label={field.label}
        required={field.required}
        helpText={field.helpText}
        columns={(field.repeaterColumns ?? []).map((c) => ({
          key: c.key,
          label: c.label,
          type: c.type,
          required: c.required,
        }))}
        maxRows={field.maxRows ?? 10000}
        value={typeof value === "string" ? value : ""}
        onChange={(nextVal) => onChange?.(nextVal)}
        disabled={disabled}
      />
    );
  }

  if (field.type === "repeater") {
    return (
      <RepeaterFieldPreview
        field={field}
        value={value}
        onChange={onChange}
        disabled={disabled}
        role={role}
      />
    );
  }

  const typeMap: Record<string, string> = {
    text: "text",
    number: "number",
    email: "email",
    phone: "tel",
    date: "date",
    time: "time",
  };

  return (
    <div className={colSpanClass}>
      {labelEl}
      <input
        type={typeMap[field.type] ?? "text"}
        placeholder={disabled && disabledNotice ? disabledNotice : field.placeholder || `Enter ${field.label.toLowerCase()}...`}
        required={required}
        disabled={disabled}
        value={value}
        onChange={(e) => onChange?.(e.target.value)}
        min={field.min}
        max={field.max}
        minLength={field.minLength}
        maxLength={field.maxLength}
        className={inputClass}
      />
      {helpText}
    </div>
  );
}

function buildDefaultRepeaterRowValues(
  columns: ReadonlyArray<RepeaterColumn>
): Record<string, string> {
  const vals: Record<string, string> = {};
  for (const col of columns) {
    if (typeof col.defaultValue === "string" && col.defaultValue.length > 0) {
      vals[col.key] = col.defaultValue;
    }
  }
  return vals;
}

function parsePreviewRepeaterRows(
  rawValue: string | undefined,
  minRows: number,
  columns: ReadonlyArray<RepeaterColumn> = []
): Array<{ id: string; values: Record<string, string> }> {
  const safeMin = Math.max(1, minRows);
  if (rawValue && rawValue.trim().startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(rawValue.trim());
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((entry, idx) => {
          const vals: Record<string, string> = {};
          if (typeof entry === "object" && entry !== null && !Array.isArray(entry)) {
            for (const [k, v] of Object.entries(entry)) {
              if (k !== "__rowId") {
                vals[k] = typeof v === "string" ? v : v !== null && v !== undefined ? String(v) : "";
              }
            }
          }
          const rawId =
            typeof entry === "object" && entry !== null && "__rowId" in entry
              ? Reflect.get(entry, "__rowId")
              : undefined;
          return {
            id: typeof rawId === "string" && rawId.length > 0 ? rawId : `row-${idx + 1}`,
            values: vals,
          };
        });
      }
    } catch {
      // Fall through to default empty rows
    }
  }
  return Array.from({ length: safeMin }, (_, i) => ({
    id: `row-${i + 1}`,
    values: buildDefaultRepeaterRowValues(columns),
  }));
}

function serializePreviewRepeaterRows(
  rows: Array<{ id: string; values: Record<string, string> }>
): string {
  return JSON.stringify(
    rows.map((r) => ({
      __rowId: r.id,
      ...r.values,
    }))
  );
}

function RepeaterFieldPreview({
  field,
  value,
  onChange,
  disabled = false,
  role = "client",
}: {
  field: FormField;
  value?: string;
  onChange?: (val: string) => void;
  disabled?: boolean;
  role?: PreviewRole;
}) {
  const columns =
    field.repeaterColumns && field.repeaterColumns.length > 0
      ? field.repeaterColumns
      : [
          { id: "col-1", key: "equipmentType", label: "Equipment Type", type: "text" as const, required: true },
          { id: "col-2", key: "make", label: "Make / Brand", type: "text" as const, required: true },
          { id: "col-3", key: "model", label: "Model No.", type: "text" as const, required: true },
          { id: "col-4", key: "serialNumber", label: "Serial Number", type: "text" as const, required: true },
        ];

  const minRows = field.minRows ?? 1;
  const maxRows = field.maxRows ?? 50;

  const [uncontrolledRows, setUncontrolledRows] = useState<Array<{ id: string; values: Record<string, string> }>>(() =>
    parsePreviewRepeaterRows(value, minRows, columns)
  );

  const isControlled = Boolean(onChange);
  const rows = isControlled ? parsePreviewRepeaterRows(value, minRows, columns) : uncontrolledRows;

  const commitRows = (nextRows: Array<{ id: string; values: Record<string, string> }>) => {
    if (isControlled && onChange) {
      onChange(serializePreviewRepeaterRows(nextRows));
    } else {
      setUncontrolledRows(nextRows);
    }
  };

  const handleAddRow = () => {
    if (rows.length >= maxRows) return;
    commitRows([
      ...rows,
      {
        id: `row-${Date.now()}-${rows.length + 1}`,
        values: buildDefaultRepeaterRowValues(columns),
      },
    ]);
  };

  const handleRemoveRow = (rowId: string) => {
    if (rows.length <= minRows) return;
    commitRows(rows.filter((r) => r.id !== rowId));
  };

  const handleCellChange = (rowId: string, colKey: string, cellValue: string) => {
    commitRows(
      rows.map((r) => {
        if (r.id !== rowId) return r;
        const nextValues = pruneHiddenRepeaterRowValues(columns, {
          ...r.values,
          [colKey]: cellValue,
        });
        return { ...r, values: nextValues };
      })
    );
  };

  const inputClass =
    "w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500 transition-all";

  const visibleColumns = columns.filter(
    (col) => !(role === "client" && col.accessPolicy?.mode === "evaluator_only")
  );
  const hasConditionalColumns = visibleColumns.some((col) => Boolean(col.condition));

  const renderColumnControl = (
    row: { id: string; values: Record<string, string> },
    col: (typeof visibleColumns)[number],
    colDisabled: boolean,
    colRequired: boolean,
    colInputClass: string
  ) => {
    if (col.type === "select" || col.type === "radio") {
      return (
        <select
          value={row.values[col.key] ?? ""}
          onChange={(e) => handleCellChange(row.id, col.key, e.target.value)}
          required={colRequired}
          disabled={colDisabled}
          className={colInputClass}
        >
          <option value="">-- Select --</option>
          {(col.options ?? []).map((o) => (
            <option key={o.id} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      );
    }
    if (col.type === "checkbox") {
      const selected = (row.values[col.key] ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      return (
        <div className="flex flex-wrap gap-2 pt-0.5">
          {(col.options ?? []).map((o) => {
            const isChecked = selected.includes(o.value);
            return (
              <label key={o.id} className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isChecked}
                  disabled={colDisabled}
                  onChange={() => {
                    const next = isChecked
                      ? selected.filter((v) => v !== o.value)
                      : [...selected, o.value];
                    handleCellChange(row.id, col.key, next.join(", "));
                  }}
                  className="w-3.5 h-3.5 text-indigo-600 rounded"
                />
                <span>{o.label}</span>
              </label>
            );
          })}
        </div>
      );
    }
    if (col.type === "textarea") {
      return (
        <textarea
          value={row.values[col.key] ?? ""}
          onChange={(e) => handleCellChange(row.id, col.key, e.target.value)}
          placeholder={colDisabled ? "NTC Evaluator only" : col.placeholder || col.label}
          required={colRequired}
          disabled={colDisabled}
          className={`${colInputClass} h-16 resize-vertical`}
        />
      );
    }
    if (col.type === "file") {
      return (
        <input
          type="file"
          disabled={colDisabled}
          onChange={(e) => handleCellChange(row.id, col.key, e.target.files?.[0]?.name ?? "")}
          required={colRequired}
          className={`${colInputClass} cursor-pointer file:mr-2 file:py-0.5 file:px-2 file:rounded file:border-0 file:text-[11px] file:bg-slate-100 dark:file:bg-slate-800`}
        />
      );
    }
    return (
      <input
        type={
          col.type === "number"
            ? "number"
            : col.type === "date"
            ? "date"
            : col.type === "time"
            ? "time"
            : col.type === "email"
            ? "email"
            : col.type === "phone"
            ? "tel"
            : "text"
        }
        value={row.values[col.key] ?? ""}
        onChange={(e) => handleCellChange(row.id, col.key, e.target.value)}
        placeholder={colDisabled ? "NTC Evaluator only" : col.placeholder || col.label}
        required={colRequired}
        disabled={colDisabled}
        className={colInputClass}
      />
    );
  };

  return (
    <div className="col-span-1 sm:col-span-2 space-y-2 pt-1">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            {field.label}
            {field.required && !disabled && <span className="text-rose-500 ml-1 font-bold">*</span>}
          </label>
          {disabled && role === "client" && (
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
              <Lock className="w-2.5 h-2.5" />
              Locked on Client
            </span>
          )}
        </div>
        <span className="text-[10px] text-slate-400">
          {rows.length} {rows.length === 1 ? "entry" : "entries"}
          {field.maxRows ? ` (Max: ${field.maxRows})` : ""}
        </span>
      </div>

      {field.helpText && (
        <p className="text-[11px] text-slate-400 dark:text-slate-500">{field.helpText}</p>
      )}

      <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden bg-slate-50/50 dark:bg-slate-900/30">
        {hasConditionalColumns ? (
          <div className="p-3 space-y-3">
            {rows.map((row, idx) => {
              const rowVisibleCols = visibleColumns.filter((col) =>
                isRepeaterColumnVisible(col, columns, row.values)
              );
              return (
                <div
                  key={row.id}
                  className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
                      {field.label || "Entry"} #{idx + 1}
                    </span>
                    {!disabled && rows.length > minRows && (
                      <button
                        type="button"
                        onClick={() => handleRemoveRow(row.id)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-900/20"
                      >
                        <Trash2 className="w-3 h-3" />
                        Remove
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {rowVisibleCols.map((col) => {
                      const colDisabled =
                        disabled ||
                        col.accessPolicy?.mode === "readonly_all" ||
                        (role === "client" && col.accessPolicy?.mode === "client_readonly");
                      const colRequired = Boolean(col.required) && !colDisabled;
                      const colInputClass = colDisabled
                        ? `${inputClass} bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed`
                        : inputClass;

                      return (
                        <div
                          key={col.id}
                          className={col.type === "textarea" ? "sm:col-span-2" : "col-span-1"}
                        >
                          <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            {col.label}
                            {colRequired && <span className="text-rose-500 ml-0.5">*</span>}
                          </label>
                          {renderColumnControl(row, col, colDisabled, colRequired, colInputClass)}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold border-b border-slate-200 dark:border-slate-700">
              <tr>
                <th className="px-3 py-2 w-10 text-center text-slate-400">#</th>
                {visibleColumns.map((col) => (
                  <th key={col.id} className="px-3 py-2 min-w-[130px]">
                    <span>{col.label}</span>
                    {col.required && !disabled && col.accessPolicy?.mode !== "client_readonly" && (
                      <span className="text-rose-500 ml-0.5">*</span>
                    )}
                    {col.accessPolicy?.mode === "client_readonly" && (
                      <span className="ml-1 text-[9px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                        {role === "client" ? "Locked" : "Eval"}
                      </span>
                    )}
                    {col.accessPolicy?.mode === "evaluator_only" && role === "evaluator" && (
                      <span className="ml-1 text-[9px] font-semibold px-1.5 py-0.5 rounded bg-violet-100 text-violet-800">
                        Eval Only
                      </span>
                    )}
                  </th>
                ))}
                {!disabled && <th className="px-2 py-2 w-12 text-center text-slate-400"></th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {rows.map((row, idx) => (
                <tr
                  key={row.id}
                  className="bg-white dark:bg-slate-900 hover:bg-slate-50/50 dark:hover:bg-slate-800/40"
                >
                  <td className="px-3 py-2 text-center text-slate-400 font-mono text-[11px]">
                    {idx + 1}
                  </td>
                  {visibleColumns.map((col) => {
                    const colDisabled =
                      disabled ||
                      col.accessPolicy?.mode === "readonly_all" ||
                      (role === "client" && col.accessPolicy?.mode === "client_readonly");
                    const colRequired = Boolean(col.required) && !colDisabled;
                    const colInputClass = colDisabled
                      ? `${inputClass} bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed`
                      : inputClass;

                    return (
                      <td key={col.id} className="px-2 py-1.5">
                        {renderColumnControl(row, col, colDisabled, colRequired, colInputClass)}
                      </td>
                    );
                  })}
                  {!disabled && (
                    <td className="px-2 py-1.5 text-center">
                      <button
                        type="button"
                        onClick={() => handleRemoveRow(row.id)}
                        disabled={rows.length <= minRows}
                        className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-900/20 disabled:opacity-20 disabled:cursor-not-allowed transition-colors"
                        title={
                          rows.length <= minRows
                            ? `Minimum ${minRows} row(s) required`
                            : "Delete row"
                        }
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        )}

        {!disabled && (
          <div className="p-2.5 bg-slate-100/60 dark:bg-slate-800/50 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between">
            <button
              type="button"
              onClick={handleAddRow}
              disabled={rows.length >= maxRows}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold shadow-sm transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{field.addButtonLabel || `Add ${field.label || "Row"}`}</span>
            </button>
            <span className="text-[10px] text-slate-400">
              Min: {minRows} {minRows === 1 ? "row" : "rows"}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

export function FormPreviewModal({ open, onOpenChange, form }: FormPreviewModalProps) {
  const [tab, setTab] = useState<"form" | "json">("form");
  const [previewRole, setPreviewRole] = useState<PreviewRole>("client");
  const [applicantType, setApplicantType] = useState<"all" | "individual" | "company">("all");
  const [submitted, setSubmitted] = useState(false);
  const [selectedVariant, setSelectedVariant] = useState<string>("ALL");
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [sectionInstanceValues, setSectionInstanceValues] = useState<
    Record<string, Array<{ instanceId: string; values: Record<string, string> }>>
  >({});

  const keyToFieldId = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const f of form.fields) {
      if (typeof f.fieldKey === "string" && f.fieldKey.trim().length > 0) {
        map.set(f.fieldKey.trim().toLowerCase(), f.id);
      }
    }
    return map;
  }, [form.fields]);

  const availableVariants = React.useMemo(() => {
    const all = collectAllFormVariants(form);
    return all.map((v) => v.name);
  }, [form]);

  const makeInitialInstances = (sectionId: string, minInstances: number) =>
    Array.from({ length: Math.max(1, minInstances) }, (_, idx) => ({
      instanceId: `${sectionId}-init-${idx}`,
      values: {},
    }));

  const getRepeatableInstances = (
    sectionId: string,
    minInstances: number
  ): Array<{ instanceId: string; values: Record<string, string> }> => {
    const existing = sectionInstanceValues[sectionId];
    const targetMin = Math.max(1, minInstances);
    if (!existing || existing.length === 0) {
      return makeInitialInstances(sectionId, targetMin);
    }
    if (existing.length < targetMin) {
      return [
        ...existing,
        ...Array.from({ length: targetMin - existing.length }, (_, idx) => ({
          instanceId: `${sectionId}-pad-${existing.length + idx}`,
          values: {},
        })),
      ];
    }
    return existing;
  };

  const handleAddSectionInstance = (sectionId: string, minInstances: number, maxInstances: number) => {
    setSectionInstanceValues((prev) => {
      const current = prev[sectionId] ?? makeInitialInstances(sectionId, minInstances);
      if (current.length >= maxInstances) return prev;
      return {
        ...prev,
        [sectionId]: [
          ...current,
          {
            instanceId: `${sectionId}-${Date.now()}-${current.length + 1}`,
            values: {},
          },
        ],
      };
    });
  };

  const handleRemoveSectionInstance = (sectionId: string, targetInstanceId: string, minInstances: number) => {
    setSectionInstanceValues((prev) => {
      const current = prev[sectionId] ?? makeInitialInstances(sectionId, minInstances);
      if (current.length <= Math.max(1, minInstances)) return prev;
      return {
        ...prev,
        [sectionId]: current.filter((inst) => inst.instanceId !== targetInstanceId),
      };
    });
  };

  const handleSectionInstanceFieldChange = (
    sectionId: string,
    sectionHeader: FormField,
    sectionFields: FormField[],
    instIdx: number,
    minInstances: number,
    fieldId: string,
    val: string
  ) => {
    setSectionInstanceValues((prev) => {
      const current = prev[sectionId]
        ? [...prev[sectionId]]
        : makeInitialInstances(sectionId, minInstances);
      while (current.length <= instIdx) {
        current.push({
          instanceId: `${sectionId}-ext-${current.length}`,
          values: {},
        });
      }
      const existingEntry = current[instIdx];
      const nextInst: Record<string, string> = { ...(existingEntry?.values ?? {}), [fieldId]: val };

      // Prune stale hidden intra-section values inside THIS instance only
      for (let pass = 0; pass < 3; pass++) {
        let removedAny = false;
        const merged = { ...formValues, ...nextInst };
        for (const sf of sectionFields) {
          if (sf.id === fieldId || !(sf.id in nextInst)) continue;
          const st = evaluatePreviewFieldState(
            sf,
            sectionHeader,
            previewRole,
            selectedVariant,
            applicantType,
            merged,
            keyToFieldId
          );
          if (!st.visible) {
            delete nextInst[sf.id];
            removedAny = true;
          }
        }
        if (!removedAny) break;
      }

      current[instIdx] = {
        instanceId: existingEntry?.instanceId ?? `${sectionId}-slot-${instIdx}`,
        values: nextInst,
      };
      return { ...prev, [sectionId]: current };
    });
  };

  const handleFieldValueChange = (fieldId: string, val: string) => {
    setFormValues((prev) => {
      const next: Record<string, string> = { ...prev, [fieldId]: val };

      // Prune values of fields that became hidden (up to 3 passes for nested option branches)
      for (let pass = 0; pass < 3; pass++) {
        let removedAny = false;
        let currentSecHeader: FormField | undefined = undefined;
        for (const rawField of form.fields) {
          const resolved =
            selectedVariant === "ALL" ? rawField : resolveFieldForVariant(rawField, selectedVariant);
          if (resolved.type === "section-header") {
            currentSecHeader = resolved;
            continue;
          }
          if (resolved.id === fieldId) continue;
          if (!(resolved.id in next)) continue;
          const st = evaluatePreviewFieldState(
            resolved,
            currentSecHeader,
            previewRole,
            selectedVariant,
            applicantType,
            next,
            keyToFieldId
          );
          if (!st.visible) {
            delete next[resolved.id];
            removedAny = true;
          }
        }
        if (!removedAny) break;
      }

      return next;
    });
  };

  React.useEffect(() => {
    if (open) {
      setSelectedVariant("ALL");
      setPreviewRole("client");
      setApplicantType("all");
      setFormValues({});
      setSectionInstanceValues({});
      setSubmitted(false);
    }
  }, [open, form.id]);

  const isFieldApplicableForVariant = (f: FormField, variant: string): boolean => {
    return checkFieldApplicableForVariant(f, variant);
  };

  const handleVariantChange = (newVariant: string) => {
    setSelectedVariant(newVariant);
    setSubmitted(false);
    setFormValues((prev) => {
      if (newVariant === "ALL") return prev;
      const next: Record<string, string> = {};
      for (const [key, val] of Object.entries(prev)) {
        const field = form.fields.find(
          (f) => f.id === key || f.id.toLowerCase() === key.toLowerCase()
        );
        if (field && isFieldApplicableForVariant(field, newVariant)) {
          next[key] = val;
        }
      }
      return next;
    });
  };

  const previewSectionGroups = React.useMemo(() => {
    const groups: Array<{
      id: string;
      header?: FormField;
      headerState?: EffectivePreviewFieldState;
      fields: FormField[];
    }> = [];

    let currentGroup: {
      id: string;
      header?: FormField;
      headerState?: EffectivePreviewFieldState;
      fields: FormField[];
    } | null = null;

    for (const rawField of form.fields) {
      const resolved = selectedVariant === "ALL" ? rawField : resolveFieldForVariant(rawField, selectedVariant);
      if (resolved.type === "section-header") {
        const secState = evaluatePreviewFieldState(
          resolved,
          undefined,
          previewRole,
          selectedVariant,
          applicantType,
          formValues,
          keyToFieldId
        );
        currentGroup = {
          id: resolved.id,
          header: resolved,
          headerState: secState,
          fields: [],
        };
        groups.push(currentGroup);
      } else {
        if (!currentGroup) {
          currentGroup = { id: "default-section", fields: [] };
          groups.push(currentGroup);
        }
        currentGroup.fields.push(resolved);
      }
    }

    return groups;
  }, [form.fields, selectedVariant, previewRole, applicantType, formValues]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    setTimeout(() => setSubmitted(false), 3000);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-24px)] sm:w-full sm:max-w-5xl xl:max-w-6xl max-h-[92vh] sm:max-h-[90vh] overflow-hidden flex flex-col p-0">
        <DialogHeader className="px-4 py-3 sm:px-6 sm:py-4 border-b border-slate-200 dark:border-slate-800 flex-shrink-0 bg-slate-50 dark:bg-slate-900/80 pr-10 sm:pr-12">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 mb-1.5">
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 font-semibold border border-indigo-200 dark:border-indigo-700 flex items-center gap-1">
                  <Eye className="w-3 h-3" />
                  Live Preview
                </span>
                {form.serviceName && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium flex items-center gap-1 max-w-[200px] truncate" title={form.serviceName}>
                    <Building2 className="w-3 h-3 text-indigo-500 shrink-0" />
                    <span className="truncate">{form.serviceName}</span>
                  </span>
                )}
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 font-mono">
                  <Layers className="w-3 h-3 inline mr-1" />
                  {form.fields.length} fields
                </span>
              </div>
              <DialogTitle className="text-base sm:text-lg font-bold break-words">{form.name || "Untitled Form"}</DialogTitle>
              {form.description && (
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 break-words">{form.description}</p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto shrink-0">
              {tab === "form" && (
                <div className="flex items-center rounded-lg bg-slate-200 dark:bg-slate-800 p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setPreviewRole("client")}
                    className={`px-2.5 py-1 rounded-md font-medium flex items-center gap-1 transition-colors ${
                      previewRole === "client"
                        ? "bg-white dark:bg-slate-700 text-indigo-700 dark:text-indigo-300 shadow-sm font-semibold"
                        : "text-slate-500 hover:text-slate-900 dark:hover:text-white"
                    }`}
                  >
                    <User className="w-3 h-3" />
                    Client View
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewRole("evaluator")}
                    className={`px-2.5 py-1 rounded-md font-medium flex items-center gap-1 transition-colors ${
                      previewRole === "evaluator"
                        ? "bg-violet-600 text-white shadow-sm font-semibold"
                        : "text-slate-500 hover:text-slate-900 dark:hover:text-white"
                    }`}
                  >
                    <ShieldCheck className="w-3 h-3" />
                    Evaluator View
                  </button>
                </div>
              )}
              <div className="flex items-center rounded-lg bg-slate-200 dark:bg-slate-800 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setTab("form")}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                    tab === "form"
                      ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm"
                      : "text-slate-500 hover:text-slate-900 dark:hover:text-white"
                  }`}
                >
                  Form
                </button>
                <button
                  type="button"
                  onClick={() => setTab("json")}
                  className={`px-2.5 py-1 rounded-md font-medium flex items-center gap-1 transition-colors ${
                    tab === "json"
                      ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm"
                      : "text-slate-500 hover:text-slate-900 dark:hover:text-white"
                  }`}
                >
                  <Code2 className="w-3 h-3" />
                  JSON
                </button>
              </div>
            </div>
          </div>
        </DialogHeader>

        {/* Variant Pills Toolbar for Interactive Preview Testing */}
        {tab === "form" && availableVariants.length > 0 && (
          <div className="px-4 py-2.5 sm:px-6 sm:py-3 bg-slate-100/70 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2 overflow-x-auto flex-shrink-0">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5 shrink-0">
              <Sliders className="w-3.5 h-3.5 text-indigo-500" />
              Variant View:
            </span>
            <button
              type="button"
              onClick={() => handleVariantChange("ALL")}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors shrink-0 ${
                selectedVariant === "ALL"
                  ? "bg-indigo-600 text-white font-semibold shadow-sm"
                  : "bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-600 border border-slate-200 dark:border-slate-600"
              }`}
            >
              All Variants ({form.fields.length})
            </button>
            {availableVariants.map((v) => {
              const isSelected = selectedVariant.toLowerCase().trim() === v.toLowerCase().trim();
              return (
                <button
                  key={v}
                  type="button"
                  onClick={() => handleVariantChange(v)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors shrink-0 ${
                    isSelected
                      ? "bg-indigo-600 text-white font-semibold shadow-sm"
                      : "bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-600 border border-slate-200 dark:border-slate-600"
                  }`}
                >
                  {v}
                </button>
              );
            })}
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          {tab === "json" ? (
            <pre className="p-3 sm:p-4 rounded-xl bg-slate-950 text-emerald-400 text-xs font-mono overflow-auto max-h-[450px]">
              {JSON.stringify(form, null, 2)}
            </pre>
          ) : form.fields.length === 0 ? (
            <div className="text-center py-16 text-slate-400">
              <p className="text-sm">This form has no fields yet.</p>
              <p className="text-xs text-slate-500 mt-1">Add fields from the palette to preview them here.</p>
            </div>
          ) : (
            <form id="preview-form" onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              {submitted && (
                <div className="col-span-1 sm:col-span-2 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center gap-2 text-xs text-emerald-800 dark:text-emerald-200">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Preview Submission Validated: All required fields were entered correctly!</span>
                </div>
              )}
              {previewSectionGroups.map((group) => {
                if (group.header && group.headerState && !group.headerState.visible) {
                  return null;
                }

                const repeatCfg = group.header?.repeatConfig;
                if (group.header && repeatCfg?.enabled) {
                  const minInst = Math.max(1, repeatCfg.minInstances ?? 1);
                  const maxInst = Math.max(minInst, repeatCfg.maxInstances ?? 20);
                  const instances = getRepeatableInstances(group.id, minInst);
                  const baseTitle = group.header.sectionTitle || group.header.label || "Repeatable Section";
                  const addLabel = repeatCfg.addButtonLabel?.trim() || `Add New ${baseTitle}`;

                  return (
                    <div
                      key={group.id}
                      className="col-span-1 sm:col-span-2 space-y-4 pt-2"
                    >
                      {instances.map((instEntry, instIdx) => {
                        const instVals = instEntry.values;
                        const mergedVals = { ...formValues, ...instVals };
                        const visibleInstFields = group.fields
                          .map((f) => ({
                            field: f,
                            state: evaluatePreviewFieldState(
                              f,
                              group.header,
                              previewRole,
                              selectedVariant,
                              applicantType,
                              mergedVals,
                              keyToFieldId
                            ),
                          }))
                          .filter((item) => item.state.visible);

                        const clonedHeading = `${baseTitle} #${instIdx + 1}`;

                        return (
                          <div
                            key={instEntry.instanceId}
                            className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70 p-4 space-y-3 shadow-sm"
                          >
                            <div className="flex items-center justify-between gap-2 pb-2 border-b border-indigo-200 dark:border-indigo-800">
                              <h3 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                                {clonedHeading}
                              </h3>
                              {instances.length > minInst && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveSectionInstance(group.id, instEntry.instanceId, minInst)}
                                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 hover:text-rose-700 px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 transition-colors"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  Remove
                                </button>
                              )}
                            </div>

                            {visibleInstFields.length === 0 ? (
                              <p className="text-xs text-slate-400 italic text-center py-2">
                                No visible fields inside this section instance.
                              </p>
                            ) : (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                                {visibleInstFields.map(({ field: sf, state: sfState }) => (
                                  <PreviewField
                                    key={`${sf.id}-${instEntry.instanceId}`}
                                    field={{ ...sf, id: `${sf.id}__${instEntry.instanceId}` }}
                                    value={instVals[sf.id] ?? ""}
                                    onChange={(val) =>
                                      group.header &&
                                      handleSectionInstanceFieldChange(
                                        group.id,
                                        group.header,
                                        group.fields,
                                        instIdx,
                                        minInst,
                                        sf.id,
                                        val
                                      )
                                    }
                                    effectiveState={sfState}
                                    role={previewRole}
                                  />
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}

                      {instances.length < maxInst && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => handleAddSectionInstance(group.id, minInst, maxInst)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-sm transition-colors"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>{addLabel}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                }

                const visibleChildren = group.fields
                  .map((f) => ({
                    field: f,
                    state: evaluatePreviewFieldState(
                      f,
                      group.header,
                      previewRole,
                      selectedVariant,
                      applicantType,
                      formValues,
                      keyToFieldId
                    ),
                  }))
                  .filter((item) => item.state.visible);

                const hadChildrenOriginally = group.fields.length > 0;
                const hideEmptyFilteredSection = hadChildrenOriginally && visibleChildren.length === 0;
                if (hideEmptyFilteredSection) {
                  return null;
                }

                return (
                  <React.Fragment key={group.id}>
                    {group.header && group.headerState && (
                      <PreviewField
                        field={group.header}
                        value={formValues[group.header.id]}
                        onChange={(val) => {
                          if (group.header) handleFieldValueChange(group.header.id, val);
                        }}
                        effectiveState={group.headerState}
                        role={previewRole}
                      />
                    )}
                    {group.header && visibleChildren.length === 0 && !hadChildrenOriginally && (
                      <div className="col-span-1 sm:col-span-2 p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-dashed border-amber-300 dark:border-amber-800 text-center">
                        <p className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                          Empty Section (0 fields)
                        </p>
                        <p className="text-[11px] text-amber-600 dark:text-amber-400 mt-0.5">
                          This section currently has no fields configured.
                        </p>
                      </div>
                    )}
                    {visibleChildren.map(({ field, state }) => (
                      <PreviewField
                        key={field.id}
                        field={field}
                        value={formValues[field.id] ?? field.defaultValue}
                        onChange={(val) => handleFieldValueChange(field.id, val)}
                        effectiveState={state}
                        role={previewRole}
                      />
                    ))}
                  </React.Fragment>
                );
              })}
            </form>
          )}
        </div>

        {tab === "form" && form.fields.length > 0 && (
          <div className="px-4 py-3 sm:px-6 sm:py-4 border-t border-slate-200 dark:border-slate-800 flex-shrink-0 bg-slate-50 dark:bg-slate-900/60">
            <button
              type="submit"
              form="preview-form"
              className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs sm:text-sm rounded-xl transition-colors shadow-lg shadow-indigo-600/20"
            >
              Test Form Submission
            </button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
