"use client";

import React from "react";
import { Plus, Table } from "lucide-react";
import { FormField, RepeaterColumn } from "../types";
import { generateId } from "../utils";
import { LabeledSection, inputClass } from "./FieldEditorPrimitives";
import { RepeaterPresetsBar } from "./RepeaterPresetsBar";
import { RepeaterColumnItem } from "./RepeaterColumnItem";
import { applyRepeaterOptionRename } from "../utils/repeaterColumnHelpers";

export function RepeaterColumnsEditor({
  field,
  onUpdateField,
}: {
  field: FormField;
  onUpdateField: (updates: Partial<FormField>) => void;
}) {
  const columns: RepeaterColumn[] = field.repeaterColumns ?? [];

  const handleAddColumn = () => {
    let nextIdx = columns.length + 1;
    while (columns.some((c) => c.key === `col_${nextIdx}`)) nextIdx++;
    const newCol: RepeaterColumn = {
      id: generateId(),
      key: `col_${nextIdx}`,
      label: `Column ${nextIdx}`,
      type: "text",
      required: false,
    };
    onUpdateField({ repeaterColumns: [...columns, newCol] });
  };

  const handleUpdateColumn = (colId: string, updates: Partial<RepeaterColumn>) => {
    onUpdateField({
      repeaterColumns: columns.map((c) => (c.id === colId ? { ...c, ...updates } : c)),
    });
  };

  const handleRenameOption = (
    colId: string,
    colKey: string,
    optId: string,
    prevVal: string,
    nextText: string
  ) => {
    onUpdateField({
      repeaterColumns: applyRepeaterOptionRename(
        columns,
        colId,
        colKey,
        optId,
        prevVal,
        nextText
      ),
    });
  };

  const handleAddBranchColumn = (parentColKey: string, optionValue: string) => {
    let nextIdx = columns.length + 1;
    while (columns.some((c) => c.key === `col_${nextIdx}`)) nextIdx++;
    const newCol: RepeaterColumn = {
      id: generateId(),
      key: `col_${nextIdx}`,
      label: `${optionValue} Field`,
      type: "text",
      required: false,
      condition: {
        columnKey: parentColKey,
        operator: "equals",
        value: optionValue,
      },
    };
    // Insert right after the last existing branch column for this option (or after the parent column)
    const parentIdx = columns.findIndex((c) => c.key === parentColKey);
    let insertIdx = parentIdx >= 0 ? parentIdx + 1 : columns.length;
    for (let i = insertIdx; i < columns.length; i++) {
      const candidate = columns[i];
      if (
        candidate?.condition?.columnKey === parentColKey &&
        (candidate.condition.value ?? "").trim().toLowerCase() === optionValue.trim().toLowerCase()
      ) {
        insertIdx = i + 1;
      }
    }
    const nextCols = [...columns];
    nextCols.splice(insertIdx, 0, newCol);
    onUpdateField({ repeaterColumns: nextCols });
  };

  const handleRemoveColumn = (colId: string) => {
    const removed = columns.find((c) => c.id === colId);
    const remaining = columns
      .filter((c) => c.id !== colId)
      .map((c) =>
        removed && c.condition?.columnKey === removed.key
          ? { ...c, condition: undefined }
          : c
      );
    onUpdateField({ repeaterColumns: remaining });
  };

  const handleMoveColumn = (colId: string, direction: "up" | "down") => {
    const idx = columns.findIndex((c) => c.id === colId);
    if (idx < 0) return;
    const targetIdx = direction === "up" ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= columns.length) return;
    const newCols = [...columns];
    const temp = newCols[idx];
    const swap = newCols[targetIdx];
    if (!temp || !swap) return;
    newCols[idx] = swap;
    newCols[targetIdx] = temp;
    onUpdateField({ repeaterColumns: newCols });
  };

  const isSpreadsheet = field.type === "spreadsheet";

  return (
    <LabeledSection
      title={isSpreadsheet ? "Excel / Spreadsheet Columns" : "Table Columns & Equipment Fields"}
      icon={Table}
      description={
        isSpreadsheet
          ? "Add, remove, or reorder columns for Excel drag-drop and bulk copy-paste (supports 10,000+ rows)."
          : "Define the table columns for each repeatable equipment entry."
      }
    >
      {/* Optional non-destructive mode switcher between Card Repeater and Excel / Bulk Spreadsheet */}
      <div className="mb-2.5 p-2 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
        <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 block mb-1.5">
          Entry Mode (Preserves All Columns)
        </span>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => onUpdateField({ type: "repeater" })}
            className={`py-1.5 px-2 rounded-lg border text-[11px] font-semibold transition-colors ${
              !isSpreadsheet
                ? "bg-indigo-600 text-white border-indigo-600"
                : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400"
            }`}
          >
            Card Repeater
          </button>
          <button
            type="button"
            onClick={() =>
              onUpdateField({
                type: "spreadsheet",
                maxRows: field.maxRows && field.maxRows >= 100 ? field.maxRows : 10000,
                allowCsvImport: field.allowCsvImport !== false,
                feeCountTarget: field.feeCountTarget ?? "channels",
              })
            }
            className={`py-1.5 px-2 rounded-lg border text-[11px] font-semibold transition-colors ${
              isSpreadsheet
                ? "bg-emerald-600 text-white border-emerald-600"
                : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-400"
            }`}
          >
            Excel / Bulk Grid
          </button>
        </div>
      </div>

      <RepeaterPresetsBar onUpdateField={onUpdateField} />

      <div className="space-y-2">
        {columns.map((col, idx) => (
          <RepeaterColumnItem
            key={col.id}
            col={col}
            idx={idx}
            totalColumns={columns.length}
            allColumns={columns}
            onMoveColumn={handleMoveColumn}
            onUpdateColumn={handleUpdateColumn}
            onRenameOption={handleRenameOption}
            onAddBranchColumn={handleAddBranchColumn}
            onRemoveColumn={handleRemoveColumn}
          />
        ))}
        <button
          type="button"
          onClick={handleAddColumn}
          className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border border-dashed border-indigo-300 dark:border-indigo-800 text-xs text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 font-semibold transition-colors"
        >
          <Plus className="w-4 h-4" />
          Add Table Column
        </button>
      </div>

      <div className="pt-2 space-y-2 border-t border-slate-200 dark:border-slate-800">
        <div>
          <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
            Add Button Label
          </label>
          <input
            type="text"
            value={field.addButtonLabel ?? ""}
            onChange={(e) => onUpdateField({ addButtonLabel: e.target.value })}
            className={inputClass}
            placeholder={`Add ${field.label || "Row"}`}
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
              Min Rows Required
            </label>
            <input
              type="number"
              min={0}
              value={field.minRows ?? 1}
              onChange={(e) => onUpdateField({ minRows: e.target.value ? parseInt(e.target.value, 10) : 0 })}
              className={inputClass}
            />
          </div>
          <div>
            <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
              Max Rows Allowed
            </label>
            <input
              type="number"
              min={1}
              max={50000}
              value={field.maxRows ?? (isSpreadsheet ? 10000 : "")}
              onChange={(e) =>
                onUpdateField({ maxRows: e.target.value ? parseInt(e.target.value, 10) : undefined })
              }
              className={inputClass}
              placeholder={isSpreadsheet ? "10000" : "Unlimited"}
            />
          </div>
        </div>

        {isSpreadsheet && (
          <div className="pt-2 space-y-2 border-t border-slate-200 dark:border-slate-800">
            <div>
              <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
                Fee Computation Row Count Target
              </label>
              <select
                value={field.feeCountTarget ?? "channels"}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === "none" || val === "units" || val === "channels") {
                    onUpdateField({ feeCountTarget: val });
                  }
                }}
                className={inputClass}
              >
                <option value="channels">Count as Channels / Frequencies</option>
                <option value="units">Count as Units / Equipment</option>
                <option value="none">None (Data List Only)</option>
              </select>
            </div>

            <label className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
              <span>Allow Drag &amp; Drop / File Upload (.xlsx, .csv)</span>
              <input
                type="checkbox"
                checked={field.allowCsvImport !== false}
                onChange={(e) => onUpdateField({ allowCsvImport: e.target.checked })}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
            </label>
          </div>
        )}
      </div>
    </LabeledSection>
  );
}
