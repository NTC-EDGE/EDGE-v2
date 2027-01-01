"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Play,
  Loader2,
  CheckCircle2,
  Sparkles,
  RotateCcw,
  Plus,
  Trash2,
  SlidersHorizontal,
  ChevronDown,
  ChevronRight,
  EyeOff,
  Layers,
  FileText,
} from "lucide-react";
import {
  ConnectedFormFieldSummaryDto,
  FormDto,
  FormFieldDto,
  SimulatedFeeCalculationResultDto,
  SimulateVariantComputationPayload,
  VariantElementOptionDto,
  parseApiError,
} from "@edge/api";
import { Button } from "@/components/ui/button";
import { useFeesService } from "@/services/feesService";
import { AdminSpreadsheetPreviewControl } from "@/components/form-builder/shared/AdminSpreadsheetPreviewControl";
import {
  buildDefaultRepeaterRow,
  buildInitialSimulatorValues,
  buildLabelToFieldIdMap,
  isRepeaterColumnVisible,
  isSimulatorFieldVisible,
  isSimulatorSectionVisible,
  parseClientFieldMeta,
  parseSimulatorRepeaterRows,
  pruneHiddenRepeaterRowValues,
  pruneSimulatorValuesByVisibility,
  serializeSimulatorRepeaterRows,
} from "@/components/form-builder/shared/clientFormRuntimeUtils";

export interface FeeComputationSimulatorPanelProps {
  serviceVariantId: string;
  connectedFormSchema?: FormDto | null;
  connectedFormFields: ConnectedFormFieldSummaryDto[];
  variantElements?: VariantElementOptionDto[];
  applicationType?: string | null;
}

interface SimulatorFieldControlProps {
  field: FormFieldDto;
  value: string;
  onChange: (nextVal: string) => void;
}

const INPUT_CLASS =
  "w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500";

function SimulatorRepeaterControl({ field, value, onChange }: SimulatorFieldControlProps) {
  const meta = useMemo(() => parseClientFieldMeta(field), [field]);
  const columns = useMemo(
    () =>
      meta.repeaterColumns.filter((col) => col.accessPolicy?.mode !== "evaluator_only"),
    [meta.repeaterColumns]
  );

  const rows = useMemo(
    () => parseSimulatorRepeaterRows(value, meta.minRows, columns),
    [value, meta.minRows, columns]
  );

  const commitRows = (nextRows: typeof rows) => {
    onChange(serializeSimulatorRepeaterRows(nextRows));
  };

  const handleAddRow = () => {
    if (rows.length >= meta.maxRows) return;
    commitRows([
      ...rows,
      {
        id: `row-${Date.now()}-${rows.length + 1}`,
        values: buildDefaultRepeaterRow(columns),
      },
    ]);
  };

  const handleRemoveRow = (rowId: string) => {
    if (rows.length <= meta.minRows) return;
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

  if (columns.length === 0) {
    return null;
  }

  return (
    <div className="sm:col-span-2 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label className="font-semibold text-slate-700 dark:text-slate-300">
          {field.label}
          {field.isRequired && <span className="text-rose-500 ml-0.5">*</span>}
        </label>
        <span className="text-[10px] text-slate-400">
          {rows.length} {rows.length === 1 ? "row" : "rows"}
        </span>
      </div>

      <div className="space-y-2">
        {rows.map((row, idx) => {
          const visibleCols = columns.filter((col) =>
            isRepeaterColumnVisible(col, columns, row.values)
          );
          return (
            <div
              key={row.id}
              className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2"
            >
              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
                  {field.label} #{idx + 1}
                </span>
                {rows.length > meta.minRows && (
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

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {visibleCols.map((col) => {
                  const cellVal = row.values[col.key] ?? "";
                  return (
                    <div
                      key={col.id}
                      className={col.type === "textarea" ? "sm:col-span-3" : "col-span-1"}
                    >
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-0.5 truncate">
                        {col.label}
                        {col.required && <span className="text-rose-500 ml-0.5">*</span>}
                      </label>
                      {col.type === "select" || col.type === "radio" ? (
                        <select
                          value={cellVal}
                          onChange={(e) => handleCellChange(row.id, col.key, e.target.value)}
                          className={INPUT_CLASS}
                        >
                          <option value="">-- Select --</option>
                          {(col.options ?? []).map((opt) => (
                            <option key={opt.id} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      ) : col.type === "checkbox" ? (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {(col.options ?? []).map((opt) => {
                            const selected = cellVal
                              .split(",")
                              .map((s) => s.trim())
                              .filter(Boolean);
                            const isChecked = selected.includes(opt.value);
                            return (
                              <label
                                key={opt.id}
                                className="inline-flex items-center gap-1 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => {
                                    const next = isChecked
                                      ? selected.filter((v) => v !== opt.value)
                                      : [...selected, opt.value];
                                    handleCellChange(row.id, col.key, next.join(", "));
                                  }}
                                  className="rounded border-slate-300 text-indigo-600"
                                />
                                <span>{opt.label}</span>
                              </label>
                            );
                          })}
                        </div>
                      ) : col.type === "textarea" ? (
                        <textarea
                          value={cellVal}
                          onChange={(e) => handleCellChange(row.id, col.key, e.target.value)}
                          placeholder={col.placeholder || col.label}
                          className={`${INPUT_CLASS} h-14`}
                        />
                      ) : (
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
                          value={cellVal}
                          onChange={(e) => handleCellChange(row.id, col.key, e.target.value)}
                          placeholder={col.placeholder || col.label}
                          className={INPUT_CLASS}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {rows.length < meta.maxRows && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={handleAddRow}
          className="h-7 text-[11px] px-2.5 rounded-lg"
        >
          <Plus className="w-3 h-3 mr-1" />
          {meta.addButtonLabel || `Add ${field.label}`}
        </Button>
      )}
    </div>
  );
}

function SimulatorFieldControl({ field, value, onChange }: SimulatorFieldControlProps) {
  const meta = useMemo(() => parseClientFieldMeta(field), [field]);
  const fieldType = field.type.trim().toLowerCase();

  if (fieldType === "spreadsheet" || fieldType === "bulk-table" || fieldType === "bulk_table" || fieldType === "excel") {
    return (
      <AdminSpreadsheetPreviewControl
        label={field.label}
        required={field.isRequired}
        helpText={meta.helpText}
        columns={meta.repeaterColumns.map((c) => ({
          key: c.key,
          label: c.label,
          type: c.type,
          required: c.required,
        }))}
        maxRows={meta.maxRows >= 100 ? meta.maxRows : 10000}
        value={value}
        onChange={onChange}
      />
    );
  }

  if (fieldType === "repeater") {
    return <SimulatorRepeaterControl field={field} value={value} onChange={onChange} />;
  }

  if (fieldType === "file") {
    return null;
  }

  const colSpanClass = meta.cols === 2 || fieldType === "textarea" ? "sm:col-span-2" : "col-span-1";

  const labelEl = (
    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1 truncate">
      {field.label}
      {field.isRequired && <span className="text-rose-500 ml-0.5">*</span>}
    </label>
  );

  if (fieldType === "select") {
    return (
      <div className={colSpanClass}>
        {labelEl}
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={INPUT_CLASS}
        >
          <option value="">{meta.placeholder || "-- Please Select --"}</option>
          {meta.options.map((opt) => (
            <option key={opt.id ?? opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>
    );
  }

  if (fieldType === "radio") {
    return (
      <div className={colSpanClass}>
        {labelEl}
        <div className="flex flex-wrap gap-3 pt-1">
          {meta.options.map((opt) => (
            <label
              key={opt.id ?? opt.value}
              className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer"
            >
              <input
                type="radio"
                name={`sim-${field.fieldId}`}
                value={opt.value}
                checked={value === opt.value}
                onChange={() => onChange(opt.value)}
                className="text-indigo-600 border-slate-300"
              />
              <span>{opt.label}</span>
            </label>
          ))}
        </div>
      </div>
    );
  }

  if (fieldType === "checkbox") {
    const selected = value
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    return (
      <div className={colSpanClass}>
        {labelEl}
        <div className="flex flex-wrap gap-3 pt-1">
          {meta.options.length > 0 ? (
            meta.options.map((opt) => {
              const isChecked = selected.includes(opt.value);
              return (
                <label
                  key={opt.id ?? opt.value}
                  className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => {
                      const next = isChecked
                        ? selected.filter((v) => v !== opt.value)
                        : [...selected, opt.value];
                      onChange(next.join(", "));
                    }}
                    className="rounded border-slate-300 text-indigo-600"
                  />
                  <span>{opt.label}</span>
                </label>
              );
            })
          ) : (
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={value === "true"}
                onChange={(e) => onChange(e.target.checked ? "true" : "")}
                className="rounded border-slate-300 text-indigo-600"
              />
              <span>{meta.placeholder || field.label}</span>
            </label>
          )}
        </div>
      </div>
    );
  }

  if (fieldType === "textarea") {
    return (
      <div className={colSpanClass}>
        {labelEl}
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={meta.placeholder || `Enter ${field.label.toLowerCase()}...`}
          className={`${INPUT_CLASS} h-16`}
        />
      </div>
    );
  }

  const inputType =
    fieldType === "number"
      ? "number"
      : fieldType === "date"
      ? "date"
      : fieldType === "time"
      ? "time"
      : fieldType === "email"
      ? "email"
      : fieldType === "phone"
      ? "tel"
      : "text";

  return (
    <div className={colSpanClass}>
      {labelEl}
      <input
        type={inputType}
        min={meta.min}
        max={meta.max}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={meta.placeholder || `Enter ${field.label.toLowerCase()}...`}
        className={INPUT_CLASS}
      />
    </div>
  );
}

export function FeeComputationSimulatorPanel({
  serviceVariantId,
  connectedFormSchema,
  connectedFormFields,
  variantElements = [],
}: FeeComputationSimulatorPanelProps) {
  const { simulateVariantComputation } = useFeesService();

  const schemaKey = `${serviceVariantId}:${connectedFormSchema?.formId ?? "none"}:${connectedFormSchema?.version ?? ""}:${connectedFormFields.length}`;

  const [formValues, setFormValues] = useState<Record<string, string>>(() =>
    buildInitialSimulatorValues(connectedFormSchema)
  );
  const [selectedElement, setSelectedElement] = useState("");
  const [applicantType, setApplicantType] = useState<"individual" | "company">("individual");

  // Optional overrides drawer (minimized by default)
  const [overridesOpen, setOverridesOpen] = useState(false);
  const [overrideYears, setOverrideYears] = useState("");
  const [overrideUnits, setOverrideUnits] = useState("");
  const [overrideChannels, setOverrideChannels] = useState("");
  const [overrideCopies, setOverrideCopies] = useState("");
  const [expirationDate, setExpirationDate] = useState("");
  const [overrideAnnualSufRate, setOverrideAnnualSufRate] = useState("");
  const [includeModification, setIncludeModification] = useState(false);
  const [includeDuplicate, setIncludeDuplicate] = useState(false);

  const [running, setRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<SimulatedFeeCalculationResultDto | null>(null);

  // Keep form values synced when variant or Form Builder schema updates
  useEffect(() => {
    setFormValues(buildInitialSimulatorValues(connectedFormSchema));
    setSelectedElement("");
    setResult(null);
    setErrorMsg(null);
  }, [schemaKey, connectedFormSchema]);

  const labelToFieldId = useMemo(
    () => buildLabelToFieldIdMap(connectedFormSchema),
    [connectedFormSchema]
  );

  const visibleSections = useMemo(() => {
    if (!connectedFormSchema) return [];
    return connectedFormSchema.sections
      .filter((sec) =>
        isSimulatorSectionVisible(sec, formValues, applicantType, labelToFieldId)
      )
      .map((sec) => ({
        section: sec,
        fields: sec.fields.filter((f) => {
          if (f.type.toLowerCase() === "file") return false;
          return isSimulatorFieldVisible(f, formValues, applicantType, labelToFieldId);
        }),
      }))
      .filter((entry) => entry.fields.length > 0);
  }, [connectedFormSchema, formValues, applicantType, labelToFieldId]);

  const handleFieldChange = (fieldId: string, val: string) => {
    setFormValues((prev) => ({ ...prev, [fieldId]: val }));
  };

  const handleReset = () => {
    setFormValues(buildInitialSimulatorValues(connectedFormSchema));
    setSelectedElement("");
    setOverrideYears("");
    setOverrideUnits("");
    setOverrideChannels("");
    setOverrideCopies("");
    setExpirationDate("");
    setOverrideAnnualSufRate("");
    setIncludeModification(false);
    setIncludeDuplicate(false);
    setResult(null);
    setErrorMsg(null);
  };

  const handleRunSimulation = async () => {
    setRunning(true);
    setErrorMsg(null);

    const { visibleValues } = pruneSimulatorValuesByVisibility(
      connectedFormSchema,
      formValues,
      applicantType
    );

    const visibleValuesByKey: Record<string, string> = {};
    if (connectedFormSchema) {
      for (const sec of connectedFormSchema.sections) {
        for (const f of sec.fields) {
          const val = visibleValues[f.fieldId];
          if (val !== undefined && typeof f.fieldKey === "string" && f.fieldKey.trim().length > 0) {
            visibleValuesByKey[f.fieldKey.trim()] = val;
          }
        }
      }
    }

    const parseOptionalInt = (raw: string, minVal: number): number | null => {
      if (raw.trim() === "") return null;
      const n = Number.parseInt(raw, 10);
      return Number.isFinite(n) && n >= minVal ? n : null;
    };

    const parsedSuf =
      overrideAnnualSufRate.trim() !== "" ? Number(overrideAnnualSufRate) : null;

    const payload: SimulateVariantComputationPayload = {
      element: selectedElement || null,
      validityYears: parseOptionalInt(overrideYears, 0),
      noOfUnits: parseOptionalInt(overrideUnits, 1),
      noOfChannels: parseOptionalInt(overrideChannels, 1),
      noOfCopies: parseOptionalInt(overrideCopies, 1),
      expirationDate: expirationDate ? `${expirationDate}T00:00:00Z` : null,
      overrideAnnualSufRate:
        parsedSuf !== null && Number.isFinite(parsedSuf) && parsedSuf > 0 ? parsedSuf : null,
      fieldValuesById: visibleValues,
      fieldValuesByKey: visibleValuesByKey,
      applicantType,
      includeModification,
      includeDuplicate,
    };

    try {
      const res = await simulateVariantComputation(serviceVariantId, payload);
      setResult(res);
    } catch (err: unknown) {
      console.error("[FeeComputationSimulatorPanel] Simulation failed:", err);
      setErrorMsg(parseApiError(err, "Simulation failed."));
    } finally {
      setRunning(false);
    }
  };

  const extractedParamEntries = useMemo(() => {
    if (!result?.extractedParameters) return [];
    return Object.entries(result.extractedParameters);
  }, [result]);

  return (
    <div className="space-y-4 text-xs">
      <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-4">
        {/* Top Row: Variant Elements (if any) & Applicant Type */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {variantElements.length > 0 && (
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Classification / Element
              </label>
              <select
                value={selectedElement}
                onChange={(e) => setSelectedElement(e.target.value)}
                className={INPUT_CLASS}
              >
                <option value="">-- Auto / Default --</option>
                {variantElements.map((el) => (
                  <option key={el.id} value={el.code}>
                    {el.name !== el.code ? `${el.code} — ${el.name}` : el.code}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Applicant Type
            </label>
            <select
              value={applicantType}
              onChange={(e) =>
                setApplicantType(e.target.value === "company" ? "company" : "individual")
              }
              className={INPUT_CLASS}
            >
              <option value="individual">Individual</option>
              <option value="company">Company / Organization</option>
            </select>
          </div>
        </div>

        {/* Live Client Application Form Sections */}
        {visibleSections.length > 0 ? (
          <div className="space-y-3">
            {visibleSections.map(({ section, fields }) => (
              <div
                key={section.key}
                className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/60 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100 dark:border-slate-800">
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                    {section.title}
                  </h4>
                  <span className="text-[10px] text-slate-400">
                    {fields.length} {fields.length === 1 ? "field" : "fields"}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {fields.map((field) => (
                    <SimulatorFieldControl
                      key={field.fieldId}
                      field={field}
                      value={formValues[field.fieldId] ?? ""}
                      onChange={(val) => handleFieldChange(field.fieldId, val)}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-center text-slate-500">
            <FileText className="w-5 h-5 mx-auto mb-1 text-slate-400" />
            <p className="font-medium">No active Form Builder fields for this variant.</p>
          </div>
        )}

        {/* Collapsible Optional Overrides Drawer */}
        <div className="border-t border-slate-200 dark:border-slate-800 pt-2.5">
          <button
            type="button"
            onClick={() => setOverridesOpen((prev) => !prev)}
            className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-300"
          >
            {overridesOpen ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Overrides & Edge Cases (Optional)</span>
          </button>

          {overridesOpen && (
            <div className="mt-2.5 grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Years
                </label>
                <input
                  type="number"
                  min={0}
                  placeholder="Auto"
                  value={overrideYears}
                  onChange={(e) => setOverrideYears(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Units
                </label>
                <input
                  type="number"
                  min={1}
                  placeholder="Auto"
                  value={overrideUnits}
                  onChange={(e) => setOverrideUnits(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Channels
                </label>
                <input
                  type="number"
                  min={1}
                  placeholder="Auto"
                  value={overrideChannels}
                  onChange={(e) => setOverrideChannels(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Copies
                </label>
                <input
                  type="number"
                  min={1}
                  placeholder="Auto"
                  value={overrideCopies}
                  onChange={(e) => setOverrideCopies(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Expiry Date
                </label>
                <input
                  type="date"
                  value={expirationDate}
                  onChange={(e) => setExpirationDate(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  SUF Rate / yr (₱)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="Auto"
                  value={overrideAnnualSufRate}
                  onChange={(e) => setOverrideAnnualSufRate(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
              <div className="col-span-2 flex flex-wrap items-center gap-4 pt-4">
                <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeModification}
                    onChange={(e) => setIncludeModification(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600"
                  />
                  <span>+ Modification</span>
                </label>
                <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeDuplicate}
                    onChange={(e) => setIncludeDuplicate(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600"
                  />
                  <span>+ Duplicate</span>
                </label>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleReset}
            disabled={running}
            className="rounded-xl px-3"
          >
            <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
            Reset
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={handleRunSimulation}
            disabled={running}
            className="bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl px-4"
          >
            {running ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
            ) : (
              <Play className="w-3.5 h-3.5 mr-1.5" />
            )}
            Run Simulation
          </Button>
        </div>
      </div>

      {errorMsg !== null && (
        <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">{errorMsg}</p>
      )}

      {result !== null && (
        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800/70 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
          <div className="px-4 py-2.5 bg-emerald-50/70 dark:bg-emerald-950/40 border-b border-emerald-200/70 dark:border-emerald-800/50 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              {result.matchedRuleName ? (
                <span className="font-bold text-emerald-800 dark:text-emerald-200 flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5" />
                  Matched: {result.matchedRuleName}
                </span>
              ) : (
                <span className="font-bold text-slate-700 dark:text-slate-200">
                  Statutory Fallback Calculation
                </span>
              )}
              {(result.multiParticularCount ?? 1) > 1 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold">
                  <Layers className="w-3 h-3" />
                  {result.multiParticularCount} Particulars • {result.totalSoaSheets ?? 1} SOA Sheet
                  {(result.totalSoaSheets ?? 1) === 1 ? "" : "s"}
                </span>
              )}
            </div>
            <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300 text-sm">
              Total: ₱
              {result.totalAmount.toLocaleString(undefined, {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </span>
          </div>

          <div className="px-4 py-2 bg-slate-50/70 dark:bg-slate-950/40 border-b border-slate-200 dark:border-slate-800 space-y-1.5">
            <div className="font-mono text-[11px] text-indigo-700 dark:text-indigo-300">
              {result.formulaApplied}
            </div>

            {extractedParamEntries.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {extractedParamEntries.map(([k, v]) => (
                  <span
                    key={k}
                    className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] text-slate-600 dark:text-slate-300"
                  >
                    <span className="font-semibold">{k}:</span> {v}
                  </span>
                ))}
              </div>
            )}

            {result.ignoredHiddenFieldLabels && result.ignoredHiddenFieldLabels.length > 0 && (
              <div className="flex items-center gap-1.5 text-[10px] text-slate-500">
                <EyeOff className="w-3 h-3 shrink-0" />
                <span>
                  Ignored hidden branch fields: {result.ignoredHiddenFieldLabels.join(", ")}
                </span>
              </div>
            )}
          </div>

          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase text-slate-500">
                {(result.multiParticularCount ?? 1) > 1 && <th className="py-2 px-3">Col</th>}
                <th className="py-2 px-3">Code</th>
                <th className="py-2 px-3">Particular</th>
                <th className="py-2 px-3">Basis</th>
                <th className="py-2 px-3 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
              {result.lineItems.map((li, idx) => (
                <tr key={idx}>
                  {(result.multiParticularCount ?? 1) > 1 && (
                    <td className="py-2 px-3 text-[11px] font-semibold text-slate-500">
                      {li.particularGroupHeader || `P${li.particularColumnIndex ?? 1}`}
                    </td>
                  )}
                  <td className="py-2 px-3 font-mono font-bold text-indigo-600 dark:text-indigo-400">
                    {li.itemCode}
                  </td>
                  <td className="py-2 px-3 font-medium text-slate-800 dark:text-slate-200">
                    {li.particular}
                  </td>
                  <td className="py-2 px-3 text-slate-500 dark:text-slate-400">
                    {li.calculationNote ?? "—"}
                  </td>
                  <td className="py-2 px-3 text-right font-mono font-bold">
                    ₱
                    {li.amount.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
