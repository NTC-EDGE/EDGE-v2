"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { ClipboardPaste, Download, Plus, Trash2 } from "lucide-react";
import {
  SpreadsheetColumnDef,
  deduplicateSpreadsheetRows,
  exportSpreadsheetToCsv,
  parseDelimitedClipboardText,
  parseSpreadsheetPayload,
  removeSpreadsheetRowsByIndices,
  serializeSpreadsheetPayload,
} from "@edge/api";

interface AdminSpreadsheetPreviewControlProps {
  label: string;
  required?: boolean;
  helpText?: string;
  columns: SpreadsheetColumnDef[];
  maxRows?: number;
  value: string;
  onChange: (serialized: string) => void;
  disabled?: boolean;
}

const PAGE_SIZE = 25;

export function AdminSpreadsheetPreviewControl({
  label,
  required = false,
  helpText,
  columns,
  maxRows = 10000,
  value,
  onChange,
  disabled = false,
}: AdminSpreadsheetPreviewControlProps) {
  const effectiveCols = useMemo<SpreadsheetColumnDef[]>(
    () =>
      columns.length > 0
        ? columns
        : [{ key: "frequency", label: "Frequency (MHz)" }],
    [columns]
  );

  const [rows, setRows] = useState<string[][]>(() => {
    const parsed = parseSpreadsheetPayload(value, effectiveCols);
    return parsed?.rows ?? [];
  });
  const [pasteText, setPasteText] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(() => new Set());
  const [lastSelectedIdx, setLastSelectedIdx] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const lastEmittedRef = useRef<string>(value);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (value === lastEmittedRef.current) return;
    lastEmittedRef.current = value;
    const parsed = parseSpreadsheetPayload(value, effectiveCols);
    setRows(parsed?.rows ?? []);
    setSelectedIndices(new Set());
    setLastSelectedIdx(null);
    setPage(1);
  }, [value, effectiveCols]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  const flashNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => {
      setNotice((prev) => (prev === msg ? null : prev));
    }, 3000);
  };

  const emitImmediate = (nextRows: string[][]) => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    const serialized = serializeSpreadsheetPayload(effectiveCols, nextRows);
    lastEmittedRef.current = serialized;
    onChange(serialized);
  };

  const emitDebounced = (nextRows: string[][]) => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(() => {
      const serialized = serializeSpreadsheetPayload(effectiveCols, nextRows);
      lastEmittedRef.current = serialized;
      onChange(serialized);
      debounceTimerRef.current = null;
    }, 250);
  };

  const commitRows = (nextRows: string[][], msg?: string, resetPage = true) => {
    const capped = nextRows.slice(0, maxRows);
    setRows(capped);
    setSelectedIndices(new Set());
    setLastSelectedIdx(null);
    if (resetPage) {
      setPage(1);
    }
    emitImmediate(capped);
    if (msg) {
      flashNotice(msg);
    }
  };

  const handleApplyPaste = (mode: "replace" | "append") => {
    if (!pasteText.trim() || disabled) return;
    const res = parseDelimitedClipboardText(pasteText, effectiveCols);
    if (res.rows.length === 0) return;
    const combined = mode === "append" ? [...rows, ...res.rows] : res.rows;
    commitRows(
      combined,
      `${mode === "append" ? "Appended" : "Loaded"} ${res.rows.length.toLocaleString()} row(s).`
    );
    setPasteText("");
  };

  const handleAddRow = () => {
    if (disabled) return;
    if (rows.length >= maxRows) {
      flashNotice(`Maximum limit of ${maxRows.toLocaleString()} rows reached.`);
      return;
    }
    const emptyRow = effectiveCols.map(() => "");
    const next = [...rows, emptyRow];
    setRows(next);
    const lastPage = Math.max(1, Math.ceil(next.length / PAGE_SIZE));
    setPage(lastPage);
    emitImmediate(next);
  };

  const handleCellChange = (rowIdx: number, colIdx: number, nextVal: string) => {
    if (disabled) return;
    setRows((prev) => {
      const next = prev.slice();
      const target = next[rowIdx] ? [...next[rowIdx]] : effectiveCols.map(() => "");
      target[colIdx] = nextVal;
      next[rowIdx] = target;
      emitDebounced(next);
      return next;
    });
  };

  const handleDeleteSingleRow = (rowIdx: number) => {
    if (disabled) return;
    const res = removeSpreadsheetRowsByIndices(rows, new Set([rowIdx]));
    if (res.removedCount === 0) return;
    setRows(res.rows);
    setSelectedIndices((prev) => {
      if (prev.size === 0) return prev;
      const shifted = new Set<number>();
      prev.forEach((selectedIdx) => {
        if (selectedIdx < rowIdx) shifted.add(selectedIdx);
        else if (selectedIdx > rowIdx) shifted.add(selectedIdx - 1);
      });
      return shifted;
    });
    setLastSelectedIdx(null);
    emitImmediate(res.rows);
  };

  const handleDeleteSelected = () => {
    if (disabled || selectedIndices.size === 0) return;
    const res = removeSpreadsheetRowsByIndices(rows, selectedIndices);
    commitRows(
      res.rows,
      `Deleted ${res.removedCount.toLocaleString()} ${res.removedCount === 1 ? "row" : "rows"}.`,
      false
    );
  };

  const handleDedupe = () => {
    const res = deduplicateSpreadsheetRows(rows);
    commitRows(
      res.rows,
      res.removedCount > 0
        ? `Removed ${res.removedCount.toLocaleString()} duplicate row(s).`
        : "No duplicate rows found."
    );
  };

  const handleDownloadCsv = () => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    const csv = exportSpreadsheetToCsv(effectiveCols, rows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${label.toLowerCase().replace(/[^a-z0-9]+/g, "_") || "spreadsheet"}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const filteredIndexed = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return rows.map((r, idx) => ({ idx, row: r }));
    }
    const matched: Array<{ idx: number; row: string[] }> = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (r && r.some((cell) => cell.toLowerCase().includes(q))) {
        matched.push({ idx: i, row: r });
      }
    }
    return matched;
  }, [rows, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredIndexed.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageSlice = filteredIndexed.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const allOnPageSelected =
    pageSlice.length > 0 && pageSlice.every((entry) => selectedIndices.has(entry.idx));

  const toggleSelectRow = (rowIdx: number, shiftKey: boolean) => {
    if (disabled) return;
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (shiftKey && lastSelectedIdx !== null) {
        const pageIndices = pageSlice.map((entry) => entry.idx);
        const startPos = pageIndices.indexOf(lastSelectedIdx);
        const endPos = pageIndices.indexOf(rowIdx);
        if (startPos !== -1 && endPos !== -1) {
          const from = Math.min(startPos, endPos);
          const to = Math.max(startPos, endPos);
          for (let i = from; i <= to; i++) {
            const targetIdx = pageIndices[i];
            if (targetIdx !== undefined) {
              next.add(targetIdx);
            }
          }
          return next;
        }
      }
      if (next.has(rowIdx)) {
        next.delete(rowIdx);
      } else {
        next.add(rowIdx);
      }
      return next;
    });
    setLastSelectedIdx(rowIdx);
  };

  const toggleSelectPage = () => {
    if (disabled || pageSlice.length === 0) return;
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) {
        pageSlice.forEach((entry) => next.delete(entry.idx));
      } else {
        pageSlice.forEach((entry) => next.add(entry.idx));
      }
      return next;
    });
    setLastSelectedIdx(null);
  };

  const handleSelectAllMatching = () => {
    if (disabled) return;
    const next = new Set<number>();
    for (let i = 0; i < filteredIndexed.length; i++) {
      const entry = filteredIndexed[i];
      if (entry) next.add(entry.idx);
    }
    setSelectedIndices(next);
  };

  return (
    <div className="sm:col-span-2 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/20 dark:bg-emerald-950/10 p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
            {label}
            {required && <span className="text-rose-500 ml-0.5">*</span>}
          </p>
          {helpText && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">{helpText}</p>
          )}
        </div>
        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300">
          {rows.length.toLocaleString()} / {maxRows.toLocaleString()} rows
        </span>
      </div>

      {!disabled && (
        <div className="space-y-1.5">
          <textarea
            rows={3}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder="Paste rows directly from Excel / Google Sheets (tab, comma, or newline separated)..."
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleApplyPaste("replace")}
              disabled={!pasteText.trim()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-semibold hover:bg-emerald-700 disabled:opacity-40"
            >
              <ClipboardPaste className="w-3 h-3" />
              Paste (Replace)
            </button>
            <button
              type="button"
              onClick={() => handleApplyPaste("append")}
              disabled={!pasteText.trim()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold hover:bg-emerald-50 dark:hover:bg-emerald-950/40 disabled:opacity-40"
            >
              <Plus className="w-3 h-3" />
              Append
            </button>
            <button
              type="button"
              onClick={handleAddRow}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Plus className="w-3 h-3" />
              Add Row
            </button>
            {selectedIndices.size > 0 && (
              <button
                type="button"
                onClick={handleDeleteSelected}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-semibold hover:bg-rose-700"
              >
                <Trash2 className="w-3 h-3" />
                Delete Selected ({selectedIndices.size.toLocaleString()})
              </button>
            )}
            {rows.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={handleDedupe}
                  className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Dedupe
                </button>
                <button
                  type="button"
                  onClick={handleDownloadCsv}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Download className="w-3 h-3" />
                  CSV
                </button>
                <button
                  type="button"
                  onClick={() => commitRows([], "Cleared all rows.")}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-rose-200 dark:border-rose-800 text-[11px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50"
                >
                  <Trash2 className="w-3 h-3" />
                  Clear
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {notice && (
        <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">{notice}</p>
      )}

      {rows.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search pasted rows..."
              className="w-56 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px]"
            />
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40"
              >
                Prev
              </button>
              <span>
                Page {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>

          {!disabled && allOnPageSelected && filteredIndexed.length > selectedIndices.size && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] text-slate-600 dark:text-slate-300">
              <span>{selectedIndices.size.toLocaleString()} selected on this page.</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSelectAllMatching}
                  className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                >
                  Select all {filteredIndexed.length.toLocaleString()} matching
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIndices(new Set())}
                  className="text-slate-500 hover:underline"
                >
                  Clear selection
                </button>
              </div>
            </div>
          )}

          <div className="overflow-x-auto max-h-56 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
            <table className="w-full text-[11px] text-left">
              <thead className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 sticky top-0">
                <tr>
                  {!disabled && (
                    <th className="px-2 py-1 w-8 text-center">
                      <input
                        type="checkbox"
                        checked={allOnPageSelected}
                        onChange={toggleSelectPage}
                        aria-label="Select all rows on page"
                        className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                      />
                    </th>
                  )}
                  <th className="px-2 py-1 w-10 text-center">#</th>
                  {effectiveCols.map((c) => (
                    <th key={c.key} className="px-2 py-1 font-semibold">
                      {c.label}
                    </th>
                  ))}
                  {!disabled && <th className="px-2 py-1 w-9 text-center">Del</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {pageSlice.map(({ idx, row }) => {
                  const isSelected = selectedIndices.has(idx);
                  return (
                    <tr
                      key={idx}
                      className={isSelected ? "bg-rose-50/60 dark:bg-rose-950/20" : undefined}
                    >
                      {!disabled && (
                        <td className="px-2 py-1 text-center">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onClick={(e) => toggleSelectRow(idx, e.shiftKey)}
                            onChange={() => {}}
                            aria-label={`Select row ${idx + 1}`}
                            className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                          />
                        </td>
                      )}
                      <td className="px-2 py-1 text-center text-slate-400 font-mono">{idx + 1}</td>
                      {effectiveCols.map((c, cIdx) => (
                        <td key={c.key} className="px-1.5 py-0.5 text-slate-700 dark:text-slate-200 max-w-[220px]">
                          {disabled ? (
                            <span className="block truncate px-0.5">{row[cIdx] ?? ""}</span>
                          ) : (
                            <input
                              type="text"
                              value={row[cIdx] ?? ""}
                              onChange={(e) => handleCellChange(idx, cIdx, e.target.value)}
                              placeholder={c.placeholder || c.label}
                              className="w-full bg-transparent px-1 py-0.5 rounded focus:bg-slate-50 dark:focus:bg-slate-800 focus:outline-none focus:ring-1 focus:ring-emerald-500 text-[11px]"
                            />
                          )}
                        </td>
                      ))}
                      {!disabled && (
                        <td className="px-2 py-1 text-center">
                          <button
                            type="button"
                            onClick={() => handleDeleteSingleRow(idx)}
                            aria-label={`Delete row ${idx + 1}`}
                            className="inline-flex items-center justify-center p-1 rounded text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
