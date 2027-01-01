"use client";

import React, { useEffect, useState } from "react";
import { Plus, Trash2, GitBranch, Calculator, AlertTriangle } from "lucide-react";
import {
  ConnectedFormFieldSummaryDto,
  FormRuleSyncIssueDto,
  ServiceVariantComputationRuleDto,
  UpsertComputationRulePayload,
  parseApiError,
} from "@edge/api";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  CANONICAL_TECHNICAL_SIGNALS,
  FeeRateRow,
  parseConditionsJson,
  parseFeeRatesJson,
  parseOperator,
  RULE_OPERATORS,
  RulePredicateItem,
  serializeConditionsJson,
  serializeFeeRatesJson,
} from "./computationRuleHelpers";

export interface ComputationRuleEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rule: ServiceVariantComputationRuleDto | null;
  connectedFormId?: string | null;
  connectedFormFields: ConnectedFormFieldSummaryDto[];
  syncIssues?: FormRuleSyncIssueDto[];
  onSave: (payload: UpsertComputationRulePayload, existingRuleId: string | null) => Promise<void>;
}

const COMMON_FEE_CODES = ["FF", "CPF", "LF", "IF", "MOD", "PUR", "POS", "SUF", "FC", "SC", "DUP", "DST"];

export function ComputationRuleEditorDialog({
  open,
  onOpenChange,
  rule,
  connectedFormId,
  connectedFormFields,
  syncIssues = [],
  onSave,
}: ComputationRuleEditorDialogProps) {
  const [ruleName, setRuleName] = useState("");
  const [priority, setPriority] = useState("10");
  const [ruleMode, setRuleMode] = useState<"Primary" | "Addon">("Primary");
  const [combinator, setCombinator] = useState<"AND" | "OR">("AND");
  const [predicates, setPredicates] = useState<RulePredicateItem[]>([]);
  const [formulaExpression, setFormulaExpression] = useState("");
  const [rateRows, setRateRows] = useState<FeeRateRow[]>([]);
  const [applyLateRenewalSurcharge, setApplyLateRenewalSurcharge] = useState(false);
  const [applySpectrumUserFee, setApplySpectrumUserFee] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [scopeToForm, setScopeToForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (rule !== null) {
      setRuleName(rule.ruleName);
      setPriority(String(rule.priority));
      setRuleMode(rule.ruleMode === "Addon" ? "Addon" : "Primary");
      const parsed = parseConditionsJson(rule.conditionsJson);
      setCombinator(parsed.combinator);
      setPredicates(parsed.predicates);
      setFormulaExpression(rule.formulaExpression);
      const parsedRates = parseFeeRatesJson(rule.feeRatesJson);
      setRateRows(parsedRates.length > 0 ? parsedRates : [{ code: "LF", amount: "480" }]);
      setApplyLateRenewalSurcharge(rule.applyLateRenewalSurcharge);
      setApplySpectrumUserFee(rule.applySpectrumUserFee);
      setIsActive(rule.isActive);
      setScopeToForm(Boolean(rule.formId));
    } else {
      setRuleName("");
      setPriority("15");
      setRuleMode("Primary");
      setCombinator("AND");
      setPredicates([
        { source: "signal", key: "stationClass", operator: "equals", value: "ML" },
      ]);
      setFormulaExpression("FEERSL = (CPF)(UNIT) + (LF)(CH_UNIT)(YR) + (IF)(UNIT)(YR) + DST");
      setRateRows([
        { code: "CPF", amount: "240" },
        { code: "LF", amount: "480" },
        { code: "IF", amount: "240" },
        { code: "DST", amount: "30" },
      ]);
      setApplyLateRenewalSurcharge(false);
      setApplySpectrumUserFee(false);
      setIsActive(true);
      setScopeToForm(false);
    }
    setErrorMsg(null);
  }, [open, rule]);

  const handleAddPredicate = (source: "signal" | "field") => {
    if (source === "field" && connectedFormFields.length > 0) {
      const firstField = connectedFormFields[0];
      if (firstField !== undefined) {
        const firstRepeaterCol =
          (firstField.fieldType.toLowerCase() === "repeater" ||
            firstField.fieldType.toLowerCase() === "spreadsheet") &&
          Array.isArray(firstField.repeaterColumns) &&
          firstField.repeaterColumns.length > 0
            ? firstField.repeaterColumns[0]
            : undefined;
        const firstValue = firstRepeaterCol
          ? firstRepeaterCol.options[0]?.value ?? ""
          : firstField.optionItems?.[0]?.value ?? firstField.options[0] ?? "";
        setPredicates((prev) => [
          ...prev,
          {
            source: "field",
            fieldId: firstField.fieldId,
            fieldKey: firstField.fieldKey ?? undefined,
            columnKey: firstRepeaterCol?.key,
            key: firstField.label,
            operator: "equals",
            value: firstValue,
          },
        ]);
        return;
      }
    }
    setPredicates((prev) => [
      ...prev,
      { source: "signal", key: "powerTier", operator: "equals", value: "High" },
    ]);
  };

  const updatePredicate = (idx: number, patch: Partial<RulePredicateItem>) => {
    setPredicates((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, ...patch } : item))
    );
  };

  const removePredicate = (idx: number) => {
    setPredicates((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleAddRateRow = () => {
    setRateRows((prev) => [...prev, { code: "FF", amount: "180" }]);
  };

  const updateRateRow = (idx: number, patch: Partial<FeeRateRow>) => {
    setRateRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const removeRateRow = (idx: number) => {
    setRateRows((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async () => {
    if (ruleName.trim().length === 0) {
      setErrorMsg("Rule name is required.");
      return;
    }
    if (formulaExpression.trim().length === 0) {
      setErrorMsg("Formula expression is required.");
      return;
    }
    const parsedPriority = Number.parseInt(priority, 10);
    if (!Number.isFinite(parsedPriority) || parsedPriority < 0) {
      setErrorMsg("Priority must be a non-negative integer.");
      return;
    }

    const payload: UpsertComputationRulePayload = {
      formId: scopeToForm && connectedFormId ? connectedFormId : null,
      ruleName: ruleName.trim(),
      description: ruleName.trim(),
      priority: parsedPriority,
      ruleMode,
      conditionsJson: serializeConditionsJson({ combinator, predicates }),
      formulaExpression: formulaExpression.trim(),
      feeRatesJson: serializeFeeRatesJson(rateRows),
      applyLateRenewalSurcharge,
      applySpectrumUserFee,
      isActive,
    };

    setSaving(true);
    setErrorMsg(null);
    try {
      await onSave(payload, rule ? rule.id : null);
      onOpenChange(false);
    } catch (err: unknown) {
      console.error("[ComputationRuleEditorDialog] Save failed:", err);
      setErrorMsg(parseApiError(err, "Failed to save rule."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-1.5rem)] sm:w-full max-w-2xl max-h-[90vh] flex flex-col p-0 gap-0 overflow-hidden bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 rounded-2xl">
        <DialogHeader className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/70">
          <DialogTitle className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>{rule ? "Edit Conditional Rule" : "New Conditional Rule"}</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-500 dark:text-slate-400">
            Bind form inputs or technical signals to fee rates and formula.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 text-xs">
          {/* Basic Details */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-6 space-y-1">
              <label className="font-semibold text-slate-700 dark:text-slate-300">Rule Name</label>
              <input
                type="text"
                value={ruleName}
                onChange={(e) => setRuleName(e.target.value)}
                placeholder="e.g. FLM — Land Mobile (ML) Medium Duplex"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>

            <div className="sm:col-span-3 space-y-1">
              <label className="font-semibold text-slate-700 dark:text-slate-300">Priority</label>
              <input
                type="number"
                min={0}
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono"
              />
            </div>

            <div className="sm:col-span-3 space-y-1">
              <label className="font-semibold text-slate-700 dark:text-slate-300">Mode</label>
              <select
                value={ruleMode}
                onChange={(e) => setRuleMode(e.target.value === "Addon" ? "Addon" : "Primary")}
                className="w-full px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              >
                <option value="Primary">Primary</option>
                <option value="Addon">Add-on</option>
              </select>
            </div>
          </div>

          {/* Conditions Builder */}
          <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-800 dark:text-slate-200">Conditions</span>
                {predicates.length > 1 && (
                  <select
                    value={combinator}
                    onChange={(e) => setCombinator(e.target.value === "OR" ? "OR" : "AND")}
                    className="px-2 py-0.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-bold"
                  >
                    <option value="AND">Match ALL (AND)</option>
                    <option value="OR">Match ANY (OR)</option>
                  </select>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => handleAddPredicate("signal")}
                  className="h-7 text-[11px] px-2.5 rounded-lg"
                >
                  <Plus className="w-3 h-3 mr-1" />
                  Signal
                </Button>
                {connectedFormFields.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => handleAddPredicate("field")}
                    className="h-7 text-[11px] px-2.5 rounded-lg border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300"
                  >
                    <Plus className="w-3 h-3 mr-1" />
                    Form Field
                  </Button>
                )}
              </div>
            </div>

            {predicates.length === 0 ? (
              <p className="text-[11px] text-slate-500 italic">
                No conditions — acts as default fallback rule for this variant.
              </p>
            ) : (
              <div className="space-y-2">
                {predicates.map((pred, idx) => {
                  const selectedSignal =
                    pred.source === "signal"
                      ? CANONICAL_TECHNICAL_SIGNALS.find((s) => s.key === pred.key)
                      : undefined;
                  const selectedField =
                    pred.source === "field"
                      ? connectedFormFields.find(
                          (f) =>
                            (pred.fieldKey &&
                              f.fieldKey &&
                              f.fieldKey.toLowerCase() === pred.fieldKey.toLowerCase()) ||
                            (pred.fieldId && f.fieldId === pred.fieldId)
                        )
                      : undefined;
                  const isRepeaterField =
                    selectedField !== undefined &&
                    (selectedField.fieldType.toLowerCase() === "repeater" ||
                      selectedField.fieldType.toLowerCase() === "spreadsheet") &&
                    Array.isArray(selectedField.repeaterColumns) &&
                    selectedField.repeaterColumns.length > 0;
                  const selectedRepeaterCol = isRepeaterField
                    ? selectedField.repeaterColumns?.find((c) => c.key === pred.columnKey) ??
                      selectedField.repeaterColumns?.[0]
                    : undefined;

                  const fieldOptionItems = selectedRepeaterCol
                    ? selectedRepeaterCol.options
                    : selectedField?.optionItems && selectedField.optionItems.length > 0
                    ? selectedField.optionItems
                    : (selectedField?.options ?? []).map((opt) => ({ label: opt, value: opt }));
                  const signalOptionItems = (selectedSignal?.options ?? []).map((opt) => ({
                    label: opt,
                    value: opt,
                  }));
                  const valueOptionItems =
                    pred.source === "field" ? fieldOptionItems : signalOptionItems;

                  const fieldMissing =
                    pred.source === "field" &&
                    Boolean(pred.fieldKey || pred.fieldId) &&
                    selectedField === undefined;
                  const valueMissing =
                    pred.source === "field" &&
                    !fieldMissing &&
                    pred.operator === "equals" &&
                    Boolean(pred.value) &&
                    valueOptionItems.length > 0 &&
                    !valueOptionItems.some(
                      (o) =>
                        o.value.toLowerCase() === (pred.value ?? "").toLowerCase() ||
                        o.label.toLowerCase() === (pred.value ?? "").toLowerCase()
                    );
                  const matchedRuleIssue =
                    rule !== null
                      ? syncIssues.find(
                          (issue) =>
                            issue.ruleId === rule.id &&
                            issue.fieldId === pred.fieldId &&
                            (issue.code === "MissingField" || issue.code === "MissingOption")
                        )
                      : undefined;

                  return (
                    <div
                      key={idx}
                      className={`space-y-1.5 p-2 rounded-lg bg-white dark:bg-slate-900 border ${
                        fieldMissing || valueMissing || matchedRuleIssue
                          ? "border-amber-300 dark:border-amber-700"
                          : "border-slate-200 dark:border-slate-800"
                      }`}
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                        <div className="sm:col-span-4 space-y-1">
                          {pred.source === "field" ? (
                            <>
                              <select
                                value={selectedField?.fieldId ?? pred.fieldId ?? ""}
                                onChange={(e) => {
                                  const nextField = connectedFormFields.find(
                                    (f) => f.fieldId === e.target.value
                                  );
                                  const nextCol =
                                    (nextField?.fieldType.toLowerCase() === "repeater" ||
                                      nextField?.fieldType.toLowerCase() === "spreadsheet") &&
                                    nextField.repeaterColumns &&
                                    nextField.repeaterColumns.length > 0
                                      ? nextField.repeaterColumns[0]
                                      : undefined;
                                  const nextVal = nextCol
                                    ? nextCol.options[0]?.value ?? ""
                                    : nextField?.optionItems?.[0]?.value ??
                                      nextField?.options[0] ??
                                      "";
                                  updatePredicate(idx, {
                                    fieldId: e.target.value,
                                    fieldKey: nextField?.fieldKey ?? undefined,
                                    columnKey: nextCol?.key,
                                    key: nextField?.label ?? "",
                                    value: nextVal,
                                  });
                                }}
                                className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px]"
                              >
                                {fieldMissing && (pred.fieldId || pred.fieldKey) && (
                                  <option value={pred.fieldId ?? pred.fieldKey ?? ""}>
                                    [Removed] {pred.key ?? pred.fieldKey ?? pred.fieldId}
                                  </option>
                                )}
                                {connectedFormFields.map((f) => (
                                  <option key={f.fieldId} value={f.fieldId}>
                                    {f.label} ({f.fieldKey || f.sectionTitle})
                                  </option>
                                ))}
                              </select>
                              {isRepeaterField && selectedField.repeaterColumns && (
                                <select
                                  value={pred.columnKey ?? selectedRepeaterCol?.key ?? ""}
                                  onChange={(e) => {
                                    const nextCol = selectedField.repeaterColumns?.find(
                                      (c) => c.key === e.target.value
                                    );
                                    updatePredicate(idx, {
                                      columnKey: e.target.value,
                                      value: nextCol?.options[0]?.value ?? "",
                                    });
                                  }}
                                  className="w-full px-2 py-1 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/40 dark:bg-indigo-950/40 text-[11px]"
                                >
                                  {selectedField.repeaterColumns.map((col) => (
                                    <option key={col.key} value={col.key}>
                                      Column: {col.label}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </>
                          ) : (
                            <select
                              value={pred.key ?? "stationClass"}
                              onChange={(e) => {
                                const nextSig = CANONICAL_TECHNICAL_SIGNALS.find(
                                  (s) => s.key === e.target.value
                                );
                                updatePredicate(idx, {
                                  key: e.target.value,
                                  value: nextSig?.options?.[0] ?? "",
                                });
                              }}
                              className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px]"
                            >
                              {CANONICAL_TECHNICAL_SIGNALS.map((sig) => (
                                <option key={sig.key} value={sig.key}>
                                  {sig.label}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>

                        <div className="sm:col-span-3">
                          <select
                            value={pred.operator}
                            onChange={(e) =>
                              updatePredicate(idx, { operator: parseOperator(e.target.value) })
                            }
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px]"
                          >
                            {RULE_OPERATORS.map((op) => (
                              <option key={op.value} value={op.value}>
                                {op.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-4">
                          {pred.operator === "is_empty" || pred.operator === "is_not_empty" ? (
                            <span className="text-[11px] text-slate-400 italic px-1">
                              No value needed
                            </span>
                          ) : pred.operator === "between" ? (
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                placeholder="Min"
                                value={pred.min ?? ""}
                                onChange={(e) =>
                                  updatePredicate(idx, {
                                    min: e.target.value === "" ? undefined : Number(e.target.value),
                                  })
                                }
                                className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px]"
                              />
                              <input
                                type="number"
                                placeholder="Max"
                                value={pred.max ?? ""}
                                onChange={(e) =>
                                  updatePredicate(idx, {
                                    max: e.target.value === "" ? undefined : Number(e.target.value),
                                  })
                                }
                                className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px]"
                              />
                            </div>
                          ) : pred.operator === "equals" && valueOptionItems.length > 0 ? (
                            <select
                              value={pred.value ?? ""}
                              onChange={(e) => updatePredicate(idx, { value: e.target.value })}
                              className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px]"
                            >
                              <option value="">Select value...</option>
                              {valueMissing && pred.value && (
                                <option value={pred.value}>[Removed] {pred.value}</option>
                              )}
                              {valueOptionItems.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label !== opt.value
                                    ? `${opt.label} (${opt.value})`
                                    : opt.label}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              type="text"
                              placeholder={pred.operator === "in" ? "FB, FX/FB" : "Expected value"}
                              value={
                                pred.operator === "in" && pred.values
                                  ? pred.values.join(", ")
                                  : pred.value ?? ""
                              }
                              onChange={(e) =>
                                updatePredicate(idx, {
                                  value: e.target.value,
                                  values:
                                    pred.operator === "in"
                                      ? e.target.value
                                          .split(",")
                                          .map((s) => s.trim())
                                          .filter((s) => s.length > 0)
                                      : undefined,
                                })
                              }
                              className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px]"
                            />
                          )}
                        </div>

                        <div className="sm:col-span-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() => removePredicate(idx)}
                            className="p-1.5 text-slate-400 hover:text-rose-500 rounded-lg"
                            title="Remove condition"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {(fieldMissing || valueMissing) && (
                        <div className="flex items-center gap-1.5 text-[10px] font-medium text-amber-700 dark:text-amber-300 px-1">
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                          <span>
                            {fieldMissing
                              ? "Field was removed in Form Builder — select an active field."
                              : "Saved option no longer exists in Form Builder — select an active option."}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Formula Expression */}
          <div className="space-y-1">
            <label className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <Calculator className="w-3.5 h-3.5 text-indigo-500" />
              <span>Formula</span>
            </label>
            <input
              type="text"
              value={formulaExpression}
              onChange={(e) => setFormulaExpression(e.target.value)}
              placeholder="FEERSL = (CPF)(UNIT) + (LF)(CH_UNIT)(YR) + (IF)(UNIT)(YR) + DST"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs text-slate-900 dark:text-white"
            />
          </div>

          {/* Fee Rates Table */}
          <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-800 dark:text-slate-200">Fee Rates (₱)</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleAddRateRow}
                className="h-7 text-[11px] px-2.5 rounded-lg"
              >
                <Plus className="w-3 h-3 mr-1" />
                Add Rate
              </Button>
            </div>

            <div className="space-y-1.5">
              {rateRows.map((row, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <select
                    value={COMMON_FEE_CODES.includes(row.code) ? row.code : "CUSTOM"}
                    onChange={(e) => {
                      if (e.target.value !== "CUSTOM") {
                        updateRateRow(idx, { code: e.target.value });
                      }
                    }}
                    className="w-28 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-[11px] font-bold"
                  >
                    {COMMON_FEE_CODES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={row.amount}
                    onChange={(e) => updateRateRow(idx, { amount: e.target.value })}
                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => removeRateRow(idx)}
                    className="p-1.5 text-slate-400 hover:text-rose-500 rounded-lg"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Toggles */}
          <div className="flex flex-wrap items-center gap-4 pt-1">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={applyLateRenewalSurcharge}
                onChange={(e) => setApplyLateRenewalSurcharge(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>Late Surcharge</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={applySpectrumUserFee}
                onChange={(e) => setApplySpectrumUserFee(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>Spectrum User Fee (SUF)</span>
            </label>
            {connectedFormId && (
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={scopeToForm}
                  onChange={(e) => setScopeToForm(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>Bind to Active Form Only</span>
              </label>
            )}
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>Active</span>
            </label>
          </div>

          {errorMsg !== null && (
            <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">{errorMsg}</p>
          )}
        </div>

        <DialogFooter className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/70">
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleSubmit}
            disabled={saving}
            className="bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl"
          >
            {saving ? "Saving..." : "Save Rule"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
