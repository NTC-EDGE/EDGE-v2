import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { Icon, RADIUS, TYPOGRAPHY, useTheme } from "@edge/ui";
import {
  SpreadsheetColumnDef,
  deduplicateSpreadsheetRows,
  exportSpreadsheetToCsv,
  extractCsvFromXlsxBytesAsync,
  generateXlsxBytes,
  isXlsxBinary,
  parseDelimitedClipboardText,
  parseSpreadsheetPayload,
  removeSpreadsheetRowsByIndices,
  serializeSpreadsheetPayload,
} from "@edge/api";
import { extractSpreadsheetConfigFromRules } from "./evaluatorRepeaterUtils";

interface EvaluatorSpreadsheetEditorProps {
  fieldLabel: string;
  isRequired?: boolean;
  value: string;
  validationRules?: string | null;
  directColumns?: unknown[];
  accessPolicyMode?: "client_editable" | "client_readonly" | "evaluator_only" | "readonly_all";
  isActionNeeded?: boolean;
  disabled?: boolean;
  onChange: (nextJson: string) => void;
}

const PAGE_SIZE_OPTIONS = [25, 50, 100] as const;

function decodeSpreadsheetTextBytes(bytes: Uint8Array): string {
  if (typeof TextDecoder !== "undefined") {
    return new TextDecoder("utf-8").decode(bytes);
  }
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i] ?? 0);
  }
  return out;
}

async function readPickedFileText(asset: {
  file?: File;
  uri?: string;
  name?: string;
}): Promise<string> {
  if (Platform.OS === "web" && asset.file && typeof asset.file.arrayBuffer === "function") {
    const ab = await asset.file.arrayBuffer();
    const bytes = new Uint8Array(ab);
    if (isXlsxBinary(bytes)) {
      return await extractCsvFromXlsxBytesAsync(bytes);
    }
    return decodeSpreadsheetTextBytes(bytes);
  }

  if (asset.uri) {
    const response = await fetch(asset.uri);
    if (typeof response.arrayBuffer === "function") {
      const ab = await response.arrayBuffer();
      const bytes = new Uint8Array(ab);
      if (isXlsxBinary(bytes)) {
        return await extractCsvFromXlsxBytesAsync(bytes);
      }
      return decodeSpreadsheetTextBytes(bytes);
    }
    return await response.text();
  }

  return "";
}

function triggerWebBlobDownload(blob: Blob, filename: string): boolean {
  if (Platform.OS !== "web" || typeof document === "undefined" || typeof URL === "undefined") {
    return false;
  }
  try {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}

export function EvaluatorSpreadsheetEditor({
  fieldLabel,
  isRequired = false,
  value,
  validationRules,
  directColumns,
  accessPolicyMode,
  isActionNeeded = false,
  disabled = false,
  onChange,
}: EvaluatorSpreadsheetEditorProps) {
  const { colors, isDark } = useTheme();
  const [searchQuery, setSearchQuery] = useState("");
  const [pageSize, setPageSize] = useState<number>(50);
  const [page, setPage] = useState<number>(1);
  const [pasteText, setPasteText] = useState("");
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(() => new Set());
  const [isDragging, setIsDragging] = useState(false);
  const [isParsingFile, setIsParsingFile] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ text: string; isError?: boolean } | null>(null);

  const sheetConfig = useMemo(
    () => extractSpreadsheetConfigFromRules(validationRules, directColumns),
    [validationRules, directColumns]
  );

  const schemaColumns = useMemo<SpreadsheetColumnDef[]>(() => {
    if (sheetConfig.columns.length > 0) {
      return sheetConfig.columns.map((c) => ({
        key: c.key,
        label: c.label || c.key,
        type: c.type,
        required: c.required,
        placeholder: c.placeholder,
        options: c.options,
      }));
    }
    return [{ key: "frequency", label: fieldLabel || "Frequency (MHz)", type: "text" }];
  }, [sheetConfig.columns, fieldLabel]);

  const initialParsed = useMemo(
    () => parseSpreadsheetPayload(value, schemaColumns),
    [value, schemaColumns]
  );

  const effectiveColumns = useMemo<SpreadsheetColumnDef[]>(() => {
    if (sheetConfig.columns.length > 0) {
      return schemaColumns;
    }
    if (initialParsed && initialParsed.columns.length > 0) {
      return initialParsed.columns;
    }
    return schemaColumns;
  }, [sheetConfig.columns.length, schemaColumns, initialParsed]);

  const maxRows = sheetConfig.maxRows;
  const allowCsvImport = sheetConfig.allowCsvImport;

  const [rows, setRows] = useState<string[][]>(() => initialParsed?.rows ?? []);
  const lastEmittedRef = useRef<string | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dropZoneRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (lastEmittedRef.current === value) {
      return;
    }
    const parsed = parseSpreadsheetPayload(value, schemaColumns);
    setRows(parsed?.rows ?? []);
    setSelectedIndices(new Set());
    setPage(1);
  }, [value, schemaColumns]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  const flashStatus = useCallback((text: string, isError = false) => {
    setStatusMessage({ text, isError });
    setTimeout(() => {
      setStatusMessage((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  }, []);

  const commitRows = useCallback(
    (nextRows: string[][], immediate: boolean) => {
      setRows(nextRows);
      if (debounceTimerRef.current !== null) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      const emit = () => {
        const serialized = serializeSpreadsheetPayload(effectiveColumns, nextRows);
        lastEmittedRef.current = serialized;
        onChange(serialized);
      };
      if (immediate) {
        emit();
      } else {
        debounceTimerRef.current = setTimeout(emit, 250);
      }
    },
    [effectiveColumns, onChange]
  );

  const applyImportedRows = useCallback(
    (incomingRows: string[][], mode: "replace" | "append", sourceLabel: string) => {
      if (incomingRows.length === 0) {
        flashStatus(`No data rows detected from ${sourceLabel}.`, true);
        return;
      }
      const combined = mode === "append" ? [...rows, ...incomingRows] : incomingRows;
      const truncated = combined.length > maxRows;
      const capped = truncated ? combined.slice(0, maxRows) : combined;
      setSelectedIndices(new Set());
      setPage(1);
      commitRows(capped, true);
      const verb = mode === "append" ? "Added" : "Loaded";
      flashStatus(
        truncated
          ? `${verb} ${capped.length.toLocaleString()} rows (capped at ${maxRows.toLocaleString()}).`
          : `${verb} ${incomingRows.length.toLocaleString()} row(s) from ${sourceLabel}.`
      );
    },
    [rows, maxRows, commitRows, flashStatus]
  );

  const handleProcessFileAsset = useCallback(
    async (asset: { file?: File; uri?: string; name?: string }, mode: "replace" | "append" = "replace") => {
      if (disabled) return;
      try {
        setIsParsingFile(true);
        const text = await readPickedFileText(asset);
        if (!text || text.trim().length === 0) {
          flashStatus("Uploaded file is empty.", true);
          return;
        }
        const parsed = parseDelimitedClipboardText(text, effectiveColumns);
        applyImportedRows(parsed.rows, mode, asset.name || "Excel / CSV file");
      } catch (err) {
        console.error("[EvaluatorSpreadsheetEditor] File parse error:", err);
        flashStatus("Could not read file. Use .xlsx, .csv, or .tsv format.", true);
      } finally {
        setIsParsingFile(false);
      }
    },
    [disabled, effectiveColumns, applyImportedRows, flashStatus]
  );

  const handlePickFile = async () => {
    if (disabled || isParsingFile) return;
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: [
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "application/vnd.ms-excel",
          "text/csv",
          "text/tab-separated-values",
          "text/plain",
          "*/*",
        ],
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets || res.assets.length === 0) return;
      const asset = res.assets[0];
      if (!asset) return;
      await handleProcessFileAsset(asset, rows.length > 0 ? "append" : "replace");
    } catch (err) {
      console.error("[EvaluatorSpreadsheetEditor] DocumentPicker failed:", err);
      flashStatus("Unable to open file picker.", true);
    }
  };

  // Native HTML5 Drag & Drop on Web matching Client FormSpreadsheetGrid
  useEffect(() => {
    if (Platform.OS !== "web" || !allowCsvImport || disabled) return;
    const el = dropZoneRef.current;
    if (el === null) return;

    const onDragOver = (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(true);
    };
    const onDragLeave = (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      const droppedFile = e.dataTransfer?.files?.[0];
      if (droppedFile) {
        void handleProcessFileAsset(
          { file: droppedFile, name: droppedFile.name },
          rows.length > 0 ? "append" : "replace"
        );
      }
    };

    el.addEventListener("dragover", onDragOver);
    el.addEventListener("dragleave", onDragLeave);
    el.addEventListener("drop", onDrop);
    return () => {
      el.removeEventListener("dragover", onDragOver);
      el.removeEventListener("dragleave", onDragLeave);
      el.removeEventListener("drop", onDrop);
    };
  }, [allowCsvImport, disabled, handleProcessFileAsset, rows.length]);

  const handleDownloadTemplate = () => {
    const safeSlug =
      fieldLabel.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "bulk_schedule";
    const xlsxBytes = generateXlsxBytes({
      headers: effectiveColumns.map((c) => c.label || c.key),
      sampleRows: [
        effectiveColumns.map((c, idx) => {
          const k = `${c.key} ${c.label}`.toLowerCase();
          if (k.includes("freq") || idx === 0) return "145.000";
          if (k.includes("band")) return "12.5 kHz";
          if (k.includes("power") || k.includes("watt")) return "50 W";
          if (k.includes("loc") || k.includes("site")) return "Manila";
          return c.placeholder || "";
        }),
      ],
      dropdownValidations: effectiveColumns
        .filter((c) => c.options && c.options.length > 0)
        .map((c) => ({
          header: c.label || c.key,
          label: c.label || c.key,
          allowedOptions: (c.options ?? []).map((o) => o.label || o.value),
        })),
    });
    const copyBuf = new ArrayBuffer(xlsxBytes.byteLength);
    new Uint8Array(copyBuf).set(xlsxBytes);
    const blob = new Blob([copyBuf], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const ok = triggerWebBlobDownload(blob, `${safeSlug}_template.xlsx`);
    flashStatus(ok ? "Downloaded Excel (.xlsx) template." : "Template download is available on web.");
  };

  const handleCellChange = (rowIdx: number, colIdx: number, text: string) => {
    const nextRows = rows.slice();
    const existingRow = nextRows[rowIdx]
      ? nextRows[rowIdx].slice()
      : new Array<string>(effectiveColumns.length).fill("");
    while (existingRow.length < effectiveColumns.length) {
      existingRow.push("");
    }
    existingRow[colIdx] = text;
    nextRows[rowIdx] = existingRow;
    commitRows(nextRows, false);
  };

  const handleAddRow = () => {
    if (disabled) return;
    if (rows.length >= maxRows) {
      flashStatus(`Maximum limit of ${maxRows.toLocaleString()} rows reached.`, true);
      return;
    }
    const blankRow = new Array<string>(effectiveColumns.length).fill("");
    const nextRows = [...rows, blankRow];
    commitRows(nextRows, true);
    setPage(Math.max(1, Math.ceil(nextRows.length / pageSize)));
  };

  const handleDeleteRow = (rowIdx: number) => {
    const res = removeSpreadsheetRowsByIndices(rows, new Set([rowIdx]));
    if (res.removedCount === 0) return;
    setSelectedIndices((prev) => {
      if (prev.size === 0) return prev;
      const shifted = new Set<number>();
      prev.forEach((selectedIdx) => {
        if (selectedIdx < rowIdx) shifted.add(selectedIdx);
        else if (selectedIdx > rowIdx) shifted.add(selectedIdx - 1);
      });
      return shifted;
    });
    commitRows(res.rows, true);
  };

  const handleDeleteSelected = () => {
    if (disabled || selectedIndices.size === 0) return;
    const res = removeSpreadsheetRowsByIndices(rows, selectedIndices);
    setSelectedIndices(new Set());
    commitRows(res.rows, true);
    flashStatus(
      `Deleted ${res.removedCount.toLocaleString()} ${res.removedCount === 1 ? "row" : "rows"}.`
    );
  };

  const handleApplyPaste = (mode: "replace" | "append") => {
    if (disabled || pasteText.trim().length === 0) return;
    const parsedClip = parseDelimitedClipboardText(pasteText, effectiveColumns);
    applyImportedRows(parsedClip.rows, mode, "clipboard");
    setPasteText("");
  };

  const handleDedupe = () => {
    const deduped = deduplicateSpreadsheetRows(rows);
    if (deduped.removedCount === 0) {
      flashStatus("No duplicate rows found.");
      return;
    }
    setSelectedIndices(new Set());
    commitRows(deduped.rows, true);
    setPage(1);
    flashStatus(`Removed ${deduped.removedCount.toLocaleString()} duplicate row(s).`);
  };

  const handleClear = () => {
    setSelectedIndices(new Set());
    commitRows([], true);
    setPage(1);
    flashStatus("Cleared all rows.");
  };

  const handleExportCsv = () => {
    const csv = exportSpreadsheetToCsv(effectiveColumns, rows);
    const safeName =
      fieldLabel.trim().replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "spreadsheet";
    const ok = triggerWebBlobDownload(
      new Blob([csv], { type: "text/csv;charset=utf-8;" }),
      `${safeName}_${rows.length}_rows.csv`
    );
    flashStatus(ok ? "CSV exported." : "Export is available on web.");
  };

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const out: Array<{ rowIdx: number; cells: string[] }> = [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!row) continue;
      if (q.length === 0 || row.some((c) => c.toLowerCase().includes(q))) {
        out.push({ rowIdx: i, cells: row });
      }
    }
    return out;
  }, [rows, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredEntries.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const visibleRows = filteredEntries.slice(startIdx, startIdx + pageSize);

  const allOnPageSelected =
    visibleRows.length > 0 && visibleRows.every((entry) => selectedIndices.has(entry.rowIdx));

  const handleToggleSelectRow = (rowIdx: number) => {
    if (disabled) return;
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(rowIdx)) next.delete(rowIdx);
      else next.add(rowIdx);
      return next;
    });
  };

  const handleToggleSelectPage = () => {
    if (disabled || visibleRows.length === 0) return;
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) {
        visibleRows.forEach((entry) => next.delete(entry.rowIdx));
      } else {
        visibleRows.forEach((entry) => next.add(entry.rowIdx));
      }
      return next;
    });
  };

  const handleSelectAllMatching = () => {
    if (disabled) return;
    const next = new Set<number>();
    for (let i = 0; i < filteredEntries.length; i++) {
      const entry = filteredEntries[i];
      if (entry) next.add(entry.rowIdx);
    }
    setSelectedIndices(next);
  };

  return (
    <View
      style={[
        styles.wrapper,
        {
          backgroundColor: isDark ? colors.neutral[800] : "#FFFFFF",
          borderColor: isDark ? colors.neutral[700] : "#CBD5E1",
        },
      ]}
    >
      {/* Client-matching Header Row */}
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <Text style={[styles.label, { color: isDark ? colors.neutral[100] : "#0F172A" }]}>
            {fieldLabel}
            {isRequired && !disabled ? <Text style={styles.requiredStar}> *</Text> : null}
          </Text>
          {sheetConfig.helpText ? (
            <Text style={[styles.instruction, { color: isDark ? colors.neutral[400] : "#64748B" }]}>
              {sheetConfig.helpText}
            </Text>
          ) : null}
        </View>
        <View style={styles.headerBadges}>
          {accessPolicyMode === "evaluator_only" && (
            <View style={styles.evalOnlyBadge}>
              <Text style={styles.evalOnlyBadgeText}>Evaluator Only</Text>
            </View>
          )}
          {accessPolicyMode === "client_readonly" && (
            <View style={styles.clientLockedBadge}>
              <Text style={styles.clientLockedBadgeText}>Client Locked · Evaluator</Text>
            </View>
          )}
          {isActionNeeded && (
            <View style={styles.actionNeededBadge}>
              <Text style={styles.actionNeededBadgeText}>Action Needed</Text>
            </View>
          )}
          <View style={styles.countBadge}>
            <Text style={styles.countBadgeText}>
              {rows.length.toLocaleString()} / {maxRows.toLocaleString()} rows
            </Text>
          </View>
        </View>
      </View>

      {/* Drag & Drop + Copy-Paste Controls matching Client FormSpreadsheetGrid */}
      {!disabled && (
        <View style={styles.inputArea}>
          {allowCsvImport && Platform.OS === "web" && (
            <div
              ref={dropZoneRef}
              onClick={() => void handlePickFile()}
              style={{
                border: isDragging ? "2px dashed #16A34A" : "1.5px dashed #94A3B8",
                backgroundColor: isDragging
                  ? "#F0FDF4"
                  : isDark
                  ? "#1E293B"
                  : "#F8FAFC",
                borderRadius: 10,
                padding: "11px 14px",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                flexWrap: "wrap",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                {isParsingFile ? (
                  <ActivityIndicator size="small" color="#1D4ED8" />
                ) : (
                  <Icon name="upload-cloud" size={18} color="#1D4ED8" />
                )}
                <div>
                  <div
                    style={{
                      fontSize: 12.5,
                      fontWeight: 700,
                      color: isDark ? "#F1F5F9" : "#0F172A",
                    }}
                  >
                    {isDragging
                      ? "Drop Excel / CSV file here"
                      : "Drag & drop Excel (.xlsx) or CSV here, or click to browse"}
                  </div>
                  <div style={{ fontSize: 11, color: "#64748B" }}>
                    Columns: {effectiveColumns.map((c) => c.label || c.key).join(" • ")}
                  </div>
                </div>
              </div>
              <Pressable
                style={styles.templateBtn}
                onPress={(e) => {
                  e.stopPropagation();
                  handleDownloadTemplate();
                }}
              >
                <Icon name="download" size={12} color="#1D4ED8" />
                <Text style={styles.templateBtnText}>Template (.xlsx)</Text>
              </Pressable>
            </div>
          )}

          {allowCsvImport && Platform.OS !== "web" && (
            <View style={styles.actionRow}>
              <TouchableOpacity onPress={() => void handlePickFile()} style={styles.primaryBtn}>
                <Icon name="upload" size={12} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>Upload .xlsx / .csv</Text>
              </TouchableOpacity>
            </View>
          )}

          <TextInput
            multiline
            numberOfLines={3}
            value={pasteText}
            onChangeText={setPasteText}
            placeholder="Or copy & paste rows from Excel, Google Sheets, or Notepad here (supports 10,000+ rows)..."
            placeholderTextColor="#94A3B8"
            style={[
              styles.pasteInput,
              {
                backgroundColor: isDark ? colors.neutral[900] : "#F8FAFC",
                color: isDark ? colors.neutral[100] : "#0F172A",
                borderColor: isDark ? colors.neutral[700] : "#CBD5E1",
              },
            ]}
          />

          <View style={styles.actionRow}>
            <TouchableOpacity
              disabled={pasteText.trim().length === 0}
              onPress={() => handleApplyPaste("replace")}
              style={[styles.primaryBtn, pasteText.trim().length === 0 && styles.btnDisabled]}
            >
              <Icon name="clipboard" size={12} color="#FFFFFF" />
              <Text style={styles.primaryBtnText}>Paste (Replace)</Text>
            </TouchableOpacity>

            <TouchableOpacity
              disabled={pasteText.trim().length === 0}
              onPress={() => handleApplyPaste("append")}
              style={[styles.accentSecondaryBtn, pasteText.trim().length === 0 && styles.btnDisabled]}
            >
              <Icon name="plus" size={12} color="#1D4ED8" />
              <Text style={styles.accentSecondaryBtnText}>Append Pasted</Text>
            </TouchableOpacity>

            <TouchableOpacity onPress={handleAddRow} style={styles.accentSecondaryBtn}>
              <Icon name="plus" size={12} color="#1D4ED8" />
              <Text style={styles.accentSecondaryBtnText}>Add Row</Text>
            </TouchableOpacity>

            {selectedIndices.size > 0 ? (
              <TouchableOpacity onPress={handleDeleteSelected} style={styles.dangerSolidBtn}>
                <Icon name="trash-2" size={12} color="#FFFFFF" />
                <Text style={styles.dangerSolidBtnText}>
                  Delete Selected ({selectedIndices.size.toLocaleString()})
                </Text>
              </TouchableOpacity>
            ) : null}

            {rows.length > 0 ? (
              <>
                <TouchableOpacity onPress={handleDedupe} style={styles.secondaryBtn}>
                  <Text style={styles.secondaryBtnText}>Remove Duplicates</Text>
                </TouchableOpacity>
                {Platform.OS === "web" ? (
                  <TouchableOpacity onPress={handleExportCsv} style={styles.secondaryBtn}>
                    <Icon name="download" size={12} color="#334155" />
                    <Text style={styles.secondaryBtnText}>Export CSV</Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity onPress={handleClear} style={styles.dangerBtn}>
                  <Icon name="trash-2" size={12} color="#DC2626" />
                  <Text style={styles.dangerBtnText}>Clear</Text>
                </TouchableOpacity>
              </>
            ) : null}
          </View>
        </View>
      )}

      {statusMessage ? (
        <Text style={[styles.statusText, statusMessage.isError && styles.statusError]}>
          {statusMessage.text}
        </Text>
      ) : null}

      {/* Paginated Editable Table */}
      {rows.length > 0 ? (
        <View
          style={[
            styles.tableOuter,
            {
              borderColor: isDark ? colors.neutral[700] : "#E2E8F0",
              backgroundColor: isDark ? colors.neutral[900] : "#FFFFFF",
            },
          ]}
        >
          <View
            style={[
              styles.tableTopBar,
              {
                backgroundColor: isDark ? colors.neutral[800] : "#F8FAFC",
                borderBottomColor: isDark ? colors.neutral[700] : "#E2E8F0",
              },
            ]}
          >
            <TextInput
              value={searchQuery}
              onChangeText={(txt) => {
                setSearchQuery(txt);
                setPage(1);
              }}
              placeholder={`Search ${rows.length.toLocaleString()} rows...`}
              placeholderTextColor="#94A3B8"
              style={[
                styles.searchInput,
                {
                  backgroundColor: isDark ? colors.neutral[900] : "#FFFFFF",
                  color: isDark ? colors.neutral[100] : "#0F172A",
                  borderColor: isDark ? colors.neutral[700] : "#CBD5E1",
                },
              ]}
            />
            <View style={styles.actionRow}>
              <View style={styles.pageSizeRow}>
                {PAGE_SIZE_OPTIONS.map((size) => {
                  const active = pageSize === size;
                  return (
                    <TouchableOpacity
                      key={size}
                      onPress={() => {
                        setPageSize(size);
                        setPage(1);
                      }}
                      style={[styles.pageSizeBtn, active && styles.pageSizeBtnActive]}
                    >
                      <Text style={[styles.pageSizeText, active && styles.pageSizeTextActive]}>
                        {size}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <TouchableOpacity
                disabled={safePage <= 1}
                onPress={() => setPage((p) => Math.max(1, p - 1))}
                style={[styles.secondaryBtn, safePage <= 1 && styles.btnDisabled]}
              >
                <Text style={styles.secondaryBtnText}>Prev</Text>
              </TouchableOpacity>
              <Text style={styles.footerInfo}>
                {safePage} / {totalPages}
              </Text>
              <TouchableOpacity
                disabled={safePage >= totalPages}
                onPress={() => setPage((p) => Math.min(totalPages, p + 1))}
                style={[styles.secondaryBtn, safePage >= totalPages && styles.btnDisabled]}
              >
                <Text style={styles.secondaryBtnText}>Next</Text>
              </TouchableOpacity>
            </View>
          </View>

          {!disabled && allOnPageSelected && filteredEntries.length > selectedIndices.size ? (
            <View style={styles.selectionBanner}>
              <Text style={styles.selectionBannerText}>
                {selectedIndices.size.toLocaleString()} selected on this page.
              </Text>
              <View style={styles.actionRow}>
                <TouchableOpacity onPress={handleSelectAllMatching}>
                  <Text style={styles.selectionBannerLink}>
                    Select all {filteredEntries.length.toLocaleString()} matching
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setSelectedIndices(new Set())}>
                  <Text style={styles.selectionBannerClear}>Clear selection</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : null}

          <ScrollView horizontal showsHorizontalScrollIndicator>
            <View style={styles.tableWrap}>
              <View
                style={[
                  styles.tableHeader,
                  {
                    backgroundColor: isDark ? colors.neutral[800] : "#F1F5F9",
                    borderBottomColor: isDark ? colors.neutral[700] : "#CBD5E1",
                  },
                ]}
              >
                {!disabled ? (
                  <TouchableOpacity
                    onPress={handleToggleSelectPage}
                    style={styles.selectCol}
                    accessibilityLabel="Select all rows on page"
                  >
                    <View style={[styles.checkboxBox, allOnPageSelected && styles.checkboxChecked]}>
                      {allOnPageSelected ? <Icon name="check" size={11} color="#FFFFFF" /> : null}
                    </View>
                  </TouchableOpacity>
                ) : null}
                <View style={styles.numCol}>
                  <Text style={styles.headerText}>#</Text>
                </View>
                {effectiveColumns.map((col, idx) => (
                  <View key={`${col.key}-${idx}`} style={styles.dataCol}>
                    <Text numberOfLines={1} style={styles.headerText}>
                      {col.label || col.key}
                      {col.required ? " *" : ""}
                    </Text>
                  </View>
                ))}
                {!disabled ? (
                  <View style={styles.delCol}>
                    <Text style={styles.headerText}>Del</Text>
                  </View>
                ) : null}
              </View>

              <ScrollView style={styles.bodyScroll} nestedScrollEnabled>
                {visibleRows.length === 0 ? (
                  <View style={{ padding: 14, alignItems: "center" }}>
                    <Text style={styles.emptyText}>No rows match &ldquo;{searchQuery}&rdquo;.</Text>
                  </View>
                ) : (
                  visibleRows.map((entry, vIdx) => {
                    const isSelected = selectedIndices.has(entry.rowIdx);
                    return (
                      <View
                        key={`eval-ss-row-${entry.rowIdx}`}
                        style={[
                          styles.tableRow,
                          {
                            backgroundColor: isSelected
                              ? isDark
                                ? "#450A0A"
                                : "#FEF2F2"
                              : vIdx % 2 === 0
                              ? isDark
                                ? colors.neutral[900]
                                : "#FFFFFF"
                              : isDark
                              ? colors.neutral[800]
                              : "#F8FAFC",
                            borderBottomColor: isDark ? colors.neutral[700] : "#F1F5F9",
                          },
                        ]}
                      >
                        {!disabled ? (
                          <TouchableOpacity
                            onPress={() => handleToggleSelectRow(entry.rowIdx)}
                            style={styles.selectCol}
                            accessibilityLabel={`Select row ${entry.rowIdx + 1}`}
                          >
                            <View style={[styles.checkboxBox, isSelected && styles.checkboxChecked]}>
                              {isSelected ? <Icon name="check" size={11} color="#FFFFFF" /> : null}
                            </View>
                          </TouchableOpacity>
                        ) : null}
                        <View style={styles.numCol}>
                          <Text style={styles.rowNumText}>{entry.rowIdx + 1}</Text>
                        </View>
                        {effectiveColumns.map((col, cIdx) => {
                          const cellVal = entry.cells[cIdx] ?? "";
                          const colType = (col.type || "text").toLowerCase();
                          return (
                            <View key={`${entry.rowIdx}-${col.key}-${cIdx}`} style={styles.dataCol}>
                              {disabled ? (
                                <Text numberOfLines={1} style={styles.readonlyCell}>
                                  {cellVal || "—"}
                                </Text>
                              ) : (
                                <TextInput
                                  value={cellVal}
                                  onChangeText={(txt) => handleCellChange(entry.rowIdx, cIdx, txt)}
                                  keyboardType={colType === "number" ? "numeric" : "default"}
                                  placeholder={col.placeholder || col.label || "—"}
                                  placeholderTextColor="#CBD5E1"
                                  style={[
                                    styles.cellInput,
                                    {
                                      color: isDark ? colors.neutral[100] : "#0F172A",
                                      backgroundColor: isDark ? colors.neutral[900] : "#FFFFFF",
                                      borderColor: isDark ? colors.neutral[700] : "#E2E8F0",
                                    },
                                  ]}
                                />
                              )}
                            </View>
                          );
                        })}
                        {!disabled ? (
                          <View style={styles.delCol}>
                            <TouchableOpacity
                              onPress={() => handleDeleteRow(entry.rowIdx)}
                              style={{ padding: 4 }}
                              accessibilityLabel={`Delete row ${entry.rowIdx + 1}`}
                            >
                              <Icon name="x" size={13} color="#EF4444" />
                            </TouchableOpacity>
                          </View>
                        ) : null}
                      </View>
                    );
                  })
                )}
              </ScrollView>
            </View>
          </ScrollView>
        </View>
      ) : (
        <View
          style={[
            styles.emptyBox,
            {
              backgroundColor: isDark ? colors.neutral[900] : "#F8FAFC",
              borderColor: isDark ? colors.neutral[700] : "#E2E8F0",
            },
          ]}
        >
          <Text style={styles.emptyText}>
            No rows yet. Drag &amp; drop an Excel/CSV file or paste rows above
            {sheetConfig.minRows > 0 ? ` (minimum ${sheetConfig.minRows} row required)` : ""}.
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    borderWidth: 1,
    borderRadius: RADIUS.card,
    padding: 14,
    gap: 10,
  },
  headerRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 8,
  },
  headerLeft: {
    flex: 1,
    minWidth: 180,
    gap: 2,
  },
  label: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13.5,
    fontWeight: "700",
  },
  requiredStar: {
    color: "#DC2626",
  },
  instruction: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
  },
  headerBadges: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
  },
  evalOnlyBadge: {
    backgroundColor: "#F3E8FF",
    borderColor: "#D8B4FE",
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  evalOnlyBadgeText: {
    fontSize: 9.5,
    fontWeight: "700",
    color: "#6B21A8",
  },
  clientLockedBadge: {
    backgroundColor: "#EFF6FF",
    borderColor: "#BFDBFE",
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  clientLockedBadgeText: {
    fontSize: 9.5,
    fontWeight: "700",
    color: "#1D4ED8",
  },
  actionNeededBadge: {
    backgroundColor: "#FEF3C7",
    borderColor: "#FCD34D",
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  actionNeededBadgeText: {
    fontSize: 9.5,
    fontWeight: "700",
    color: "#92400E",
  },
  countBadge: {
    backgroundColor: "#DCFCE7",
    borderWidth: 1,
    borderColor: "#86EFAC",
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  countBadgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: "700",
    color: "#15803D",
  },
  inputArea: {
    gap: 8,
  },
  templateBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#93C5FD",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  templateBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: "700",
    color: "#1D4ED8",
  },
  pasteInput: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    minHeight: 68,
    textAlignVertical: "top",
  },
  actionRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
  },
  primaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#1D4ED8",
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 8,
  },
  primaryBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  accentSecondaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  accentSecondaryBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    fontWeight: "600",
    color: "#1D4ED8",
  },
  secondaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#F1F5F9",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 7,
  },
  secondaryBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: "600",
    color: "#334155",
  },
  dangerBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 7,
  },
  dangerBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: "600",
    color: "#DC2626",
  },
  dangerSolidBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#DC2626",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  dangerSolidBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  btnDisabled: {
    opacity: 0.45,
  },
  statusText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    fontWeight: "600",
    color: "#15803D",
  },
  statusError: {
    color: "#B91C1C",
  },
  tableOuter: {
    borderWidth: 1,
    borderRadius: 8,
    overflow: "hidden",
  },
  tableTopBar: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    padding: 8,
    borderBottomWidth: 1,
  },
  searchInput: {
    flex: 1,
    minWidth: 160,
    maxWidth: 280,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 9,
    paddingVertical: 5,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
  },
  pageSizeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  pageSizeBtn: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    backgroundColor: "#FFFFFF",
  },
  pageSizeBtnActive: {
    borderColor: "#1D4ED8",
    backgroundColor: "#1D4ED8",
  },
  pageSizeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: "600",
    color: "#475569",
  },
  pageSizeTextActive: {
    color: "#FFFFFF",
  },
  selectionBanner: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: "#FEF2F2",
    borderBottomWidth: 1,
    borderColor: "#FECACA",
  },
  selectionBannerText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: "600",
    color: "#7F1D1D",
  },
  selectionBannerLink: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: "700",
    color: "#1D4ED8",
  },
  selectionBannerClear: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: "600",
    color: "#64748B",
  },
  tableWrap: {
    minWidth: "100%",
  },
  tableHeader: {
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
  },
  bodyScroll: {
    maxHeight: 320,
  },
  tableRow: {
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
  },
  selectCol: {
    width: 36,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 6,
  },
  checkboxBox: {
    width: 16,
    height: 16,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: "#94A3B8",
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  checkboxChecked: {
    backgroundColor: "#1D4ED8",
    borderColor: "#1D4ED8",
  },
  numCol: {
    width: 50,
    paddingHorizontal: 6,
    paddingVertical: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  dataCol: {
    width: 170,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  delCol: {
    width: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  headerText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: "700",
    color: "#334155",
  },
  rowNumText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: "600",
    color: "#64748B",
  },
  cellInput: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    borderWidth: 1,
    borderRadius: 5,
    paddingHorizontal: 7,
    paddingVertical: 4,
  },
  readonlyCell: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: "#334155",
    paddingHorizontal: 4,
  },
  emptyBox: {
    padding: 14,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: "center",
  },
  emptyText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: "#64748B",
    textAlign: "center",
  },
  footerInfo: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: "600",
    color: "#475569",
  },
});
