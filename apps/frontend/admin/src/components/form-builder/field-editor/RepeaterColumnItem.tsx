"use client";

import React from "react";
import { Trash2, ChevronUp, ChevronDown, GitBranch, Plus } from "lucide-react";
import { FieldAccessMode, RepeaterColumn, RepeaterColumnCondition } from "../types";
import { generateId } from "../utils";
import { inputClass, parseRepeaterColType } from "./FieldEditorPrimitives";

function parseAccessModeValue(val: string): FieldAccessMode {
  if (val === "client_readonly" || val === "evaluator_only" || val === "readonly_all") {
    return val;
  }
  return "client_editable";
}

function parseConditionOperator(
  raw: string
): RepeaterColumnCondition["operator"] {
  if (
    raw === "not_equals" ||
    raw === "contains" ||
    raw === "is_empty" ||
    raw === "is_not_empty"
  ) {
    return raw;
  }
  return "equals";
}

export function RepeaterColumnItem({
  col,
  idx,
  totalColumns,
  allColumns = [],
  onMoveColumn,
  onUpdateColumn,
  onRenameOption,
  onAddBranchColumn,
  onRemoveColumn,
}: {
  col: RepeaterColumn;
  idx: number;
  totalColumns: number;
  allColumns?: RepeaterColumn[];
  onMoveColumn: (colId: string, direction: "up" | "down") => void;
  onUpdateColumn: (colId: string, updates: Partial<RepeaterColumn>) => void;
  onRenameOption?: (
    colId: string,
    colKey: string,
    optId: string,
    prevVal: string,
    nextText: string
  ) => void;
  onAddBranchColumn?: (parentColKey: string, optionValue: string) => void;
  onRemoveColumn: (colId: string) => void;
}) {
  const triggerCandidates = allColumns.filter((c) => c.id !== col.id);
  const activeParentCol = col.condition
    ? allColumns.find((c) => c.key === col.condition?.columnKey)
    : undefined;
  const activeParentOptions = activeParentCol?.options ?? [];
  const needsValueInput =
    col.condition !== undefined &&
    col.condition.operator !== "is_empty" &&
    col.condition.operator !== "is_not_empty";

  return (
    <div
      className={`p-2.5 rounded-xl bg-white dark:bg-slate-900 border space-y-2 ${
        col.condition
          ? "border-indigo-200 dark:border-indigo-800/80 ml-2 border-l-4 border-l-indigo-500"
          : "border-slate-200 dark:border-slate-800"
      }`}
    >
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1 min-w-0">
          <button
            type="button"
            onClick={() => onMoveColumn(col.id, "up")}
            disabled={idx === 0}
            className="p-0.5 rounded text-slate-400 hover:text-slate-600 disabled:opacity-30"
            title="Move column up"
          >
            <ChevronUp className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onMoveColumn(col.id, "down")}
            disabled={idx === totalColumns - 1}
            className="p-0.5 rounded text-slate-400 hover:text-slate-600 disabled:opacity-30"
            title="Move column down"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
          <span className="text-[10px] font-bold text-slate-400 font-mono">#{idx + 1}</span>
          {col.condition && (
            <span
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[9px] font-semibold truncate"
              title={`Visible when ${activeParentCol?.label ?? col.condition.columnKey} ${col.condition.operator} ${col.condition.value ?? ""}`}
            >
              <GitBranch className="w-2.5 h-2.5 shrink-0" />
              <span className="truncate">
                {activeParentCol?.label ?? col.condition.columnKey}
                {col.condition.operator === "equals" && col.condition.value
                  ? ` = "${col.condition.value}"`
                  : col.condition.operator === "not_equals" && col.condition.value
                  ? ` ≠ "${col.condition.value}"`
                  : col.condition.operator === "contains" && col.condition.value
                  ? ` ∋ "${col.condition.value}"`
                  : col.condition.operator === "is_not_empty"
                  ? " is filled"
                  : " is empty"}
              </span>
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1 cursor-pointer text-[10px] text-slate-600 dark:text-slate-400">
            <input
              type="checkbox"
              checked={col.required ?? false}
              onChange={(e) => onUpdateColumn(col.id, { required: e.target.checked })}
              className="rounded text-indigo-600 focus:ring-0 w-3 h-3"
            />
            <span>Req</span>
          </label>
          <button
            type="button"
            onClick={() => onRemoveColumn(col.id)}
            className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-900/20"
            title="Delete column"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <div>
          <label className="text-[9px] font-semibold text-slate-400 block mb-0.5">Column Label</label>
          <input
            type="text"
            value={col.label}
            onChange={(e) => onUpdateColumn(col.id, { label: e.target.value })}
            className={inputClass}
            placeholder="Column Label"
          />
        </div>
        <div>
          <label className="text-[9px] font-semibold text-slate-400 block mb-0.5">Input Type</label>
          <select
            value={col.type}
            onChange={(e) => onUpdateColumn(col.id, { type: parseRepeaterColType(e.target.value) })}
            className={inputClass}
          >
            <option value="text">Text Input</option>
            <option value="textarea">Multi-line Text</option>
            <option value="number">Number</option>
            <option value="email">Email</option>
            <option value="phone">Phone</option>
            <option value="select">Dropdown</option>
            <option value="radio">Radio Group</option>
            <option value="checkbox">Checkbox</option>
            <option value="date">Date Picker</option>
            <option value="time">Time Picker</option>
            <option value="file">File Upload</option>
            <option value="equipments">Equipment Units (Freq &amp; Serial)</option>
            <option value="serials">Serial Number List</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <div>
          <label className="text-[9px] font-semibold text-slate-400 block mb-0.5">Placeholder</label>
          <input
            type="text"
            value={col.placeholder ?? ""}
            onChange={(e) => onUpdateColumn(col.id, { placeholder: e.target.value })}
            className={inputClass}
            placeholder="e.g. Motorola / IC-7300..."
          />
        </div>
        <div>
          <label className="text-[9px] font-semibold text-slate-400 block mb-0.5">Column Access</label>
          <select
            value={col.accessPolicy?.mode ?? "client_editable"}
            onChange={(e) => {
              const mode = parseAccessModeValue(e.target.value);
              onUpdateColumn(col.id, {
                accessPolicy:
                  mode === "client_editable"
                    ? undefined
                    : {
                        mode,
                        clientDisabledNotice:
                          mode === "client_readonly" ? "NTC Evaluator only" : undefined,
                      },
              });
            }}
            className={inputClass}
          >
            <option value="client_editable">Client &amp; Evaluator</option>
            <option value="client_readonly">Client Disabled · Evaluator</option>
            <option value="evaluator_only">Evaluator Only (Hidden)</option>
            <option value="readonly_all">Read-Only</option>
          </select>
        </div>
      </div>

      {col.type !== "file" && col.type !== "equipments" && (
        <div>
          <label className="text-[9px] font-semibold text-slate-400 block mb-0.5">
            Standard Value (Default)
          </label>
          {(col.type === "select" || col.type === "radio") && (col.options?.length ?? 0) > 0 ? (
            <select
              value={col.defaultValue ?? ""}
              onChange={(e) =>
                onUpdateColumn(col.id, {
                  defaultValue: e.target.value.length > 0 ? e.target.value : undefined,
                })
              }
              className={inputClass}
            >
              <option value="">None</option>
              {(col.options ?? []).map((opt) => (
                <option key={opt.id} value={opt.value || opt.label}>
                  {opt.label || opt.value}
                </option>
              ))}
            </select>
          ) : (
            <input
              type="text"
              value={col.defaultValue ?? ""}
              onChange={(e) =>
                onUpdateColumn(col.id, {
                  defaultValue: e.target.value.length > 0 ? e.target.value : undefined,
                })
              }
              className={inputClass}
              placeholder="Pre-filled value for new rows (optional)"
            />
          )}
        </div>
      )}

      {(col.type === "select" || col.type === "radio" || col.type === "checkbox") && (
        <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-[9px] font-semibold text-slate-400">Options &amp; Row Branches</label>
            <button
              type="button"
              onClick={() => {
                const currentOpts = col.options ?? [];
                const nextNum = currentOpts.length + 1;
                const label = `Option ${nextNum}`;
                const newOpt = { id: generateId(), label, value: label };
                onUpdateColumn(col.id, { options: [...currentOpts, newOpt] });
              }}
              className="text-[9px] text-indigo-600 dark:text-indigo-400 hover:underline font-semibold"
            >
              + Add Option
            </button>
          </div>
          <div className="space-y-1">
            {(col.options ?? []).map((opt, oIdx) => {
              const optVal = opt.value || opt.label;
              const linkedCount = allColumns.filter(
                (c) =>
                  c.condition?.columnKey === col.key &&
                  c.condition.operator === "equals" &&
                  (c.condition.value ?? "").trim().toLowerCase() === optVal.trim().toLowerCase()
              ).length;
              return (
                <div key={opt.id} className="flex items-center gap-1">
                  <input
                    type="text"
                    value={opt.label}
                    onChange={(e) => {
                      const nextText = e.target.value;
                      const prevVal = opt.value || opt.label;
                      if (onRenameOption) {
                        onRenameOption(col.id, col.key, opt.id, prevVal, nextText);
                      } else {
                        const updated = (col.options ?? []).map((o) =>
                          o.id === opt.id ? { ...o, label: nextText, value: nextText } : o
                        );
                        onUpdateColumn(col.id, { options: updated });
                      }
                    }}
                    className={inputClass}
                    placeholder={`Option ${oIdx + 1}`}
                  />
                  {onAddBranchColumn && optVal.trim().length > 0 && (
                    <button
                      type="button"
                      onClick={() => onAddBranchColumn(col.key, optVal)}
                      className="inline-flex items-center gap-0.5 px-1.5 py-1 rounded text-[9px] font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 shrink-0"
                      title={`Add a conditional child column shown when "${optVal}" is selected in this row`}
                    >
                      <Plus className="w-2.5 h-2.5" />
                      <span>{linkedCount > 0 ? `Branch (${linkedCount})` : "Branch"}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateColumn(col.id, {
                        options: (col.options ?? []).filter((o) => o.id !== opt.id),
                      })
                    }
                    className="p-1 text-slate-400 hover:text-rose-500 rounded shrink-0"
                    title="Delete option"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {triggerCandidates.length > 0 && (
        <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-[9px] font-semibold text-slate-400 flex items-center gap-1">
              <GitBranch className="w-2.5 h-2.5 text-indigo-500" />
              <span>Row Conditional Visibility</span>
            </label>
            {col.condition && (
              <button
                type="button"
                onClick={() => onUpdateColumn(col.id, { condition: undefined })}
                className="text-[9px] text-rose-500 hover:underline font-semibold"
              >
                Always Show
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <select
              value={col.condition?.columnKey ?? ""}
              onChange={(e) => {
                const nextKey = e.target.value;
                if (!nextKey) {
                  onUpdateColumn(col.id, { condition: undefined });
                  return;
                }
                const targetCol = allColumns.find((c) => c.key === nextKey);
                const firstOpt = targetCol?.options?.[0]?.value ?? "";
                onUpdateColumn(col.id, {
                  condition: {
                    columnKey: nextKey,
                    operator: col.condition?.operator ?? "equals",
                    value: firstOpt,
                  },
                });
              }}
              className={inputClass}
            >
              <option value="">Always visible in row</option>
              {triggerCandidates.map((tc) => (
                <option key={tc.id} value={tc.key}>
                  When &ldquo;{tc.label}&rdquo;...
                </option>
              ))}
            </select>

            {col.condition && (
              <select
                value={col.condition.operator}
                onChange={(e) => {
                  const currentCond = col.condition;
                  if (!currentCond) return;
                  onUpdateColumn(col.id, {
                    condition: {
                      columnKey: currentCond.columnKey,
                      value: currentCond.value,
                      operator: parseConditionOperator(e.target.value),
                    },
                  });
                }}
                className={inputClass}
              >
                <option value="equals">equals</option>
                <option value="not_equals">not equals</option>
                <option value="contains">contains</option>
                <option value="is_not_empty">is filled</option>
                <option value="is_empty">is empty</option>
              </select>
            )}
          </div>

          {needsValueInput && col.condition && (
            activeParentOptions.length > 0 ? (
              <select
                value={col.condition.value ?? ""}
                onChange={(e) =>
                  onUpdateColumn(col.id, {
                    condition: {
                      columnKey: col.condition?.columnKey ?? "",
                      operator: col.condition?.operator ?? "equals",
                      value: e.target.value,
                    },
                  })
                }
                className={inputClass}
              >
                <option value="">-- Select option --</option>
                {activeParentOptions.map((opt) => (
                  <option key={opt.id} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={col.condition.value ?? ""}
                onChange={(e) =>
                  onUpdateColumn(col.id, {
                    condition: {
                      columnKey: col.condition?.columnKey ?? "",
                      operator: col.condition?.operator ?? "equals",
                      value: e.target.value,
                    },
                  })
                }
                className={inputClass}
                placeholder="Match value..."
              />
            )
          )}
        </div>
      )}
    </div>
  );
}
