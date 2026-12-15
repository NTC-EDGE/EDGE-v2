import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { Icon } from "@edge/ui";
import {
  SpreadsheetColumnDef,
  deduplicateSpreadsheetRows,
  exportSpreadsheetToCsv,
  parseDelimitedClipboardText,
  parseSpreadsheetPayload,
  removeSpreadsheetRowsByIndices,
  serializeSpreadsheetPayload,
} from "@edge/api";
import {
  downloadCsvFile,
  downloadTemplateFile,
  readPickedSpreadsheetText,
} from "../../auth/Services/shared/spreadsheet/fileDownloadHelper";
import { COLORS, RADIUS, TYPOGRAPHY } from "../theme/tokens";

export interface FormSpreadsheetGridProps {
  label: string;
  isRequired?: boolean;
  value: string;
  columns?: SpreadsheetColumnDef[];
  instruction?: string;
  minRows?: number;
  maxRows?: number;
  allowCsvImport?: boolean;
  disabled?: boolean;
  disabledNotice?: string;
  onChange: (serialized: string) => void;
  error?: string;
}

const PAGE_SIZE_OPTIONS = [25, 50, 100] as const;

export function FormSpreadsheetGrid({
  label,
  isRequired = false,
  value,
  columns,
  instruction,
  minRows,
  maxRows = 10000,
  allowCsvImport = true,
  disabled = false,
  disabledNotice,
  onChange,
  error,
}: FormSpreadsheetGridProps) {
  const effectiveColumns = useMemo<SpreadsheetColumnDef[]>(() => {
    if (columns && columns.length > 0) {
      return columns;
    }
    return [{ key: "frequency", label: "Frequency (MHz)" }];
  }, [columns]);

  const [rows, setRows] = useState<string[][]>(() => {
    const parsed = parseSpreadsheetPayload(value, effectiveColumns);
    return parsed?.rows ?? [];
  });
  const [pasteInput, setPasteInput] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(50);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [isParsingFile, setIsParsingFile] = useState<boolean>(false);
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(() => new Set());
  const [statusNotice, setStatusNotice] = useState<{ text: string; isError?: boolean } | null>(null);

  const lastEmittedRef = useRef<string>(value);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dropZoneRef = useRef<HTMLDivElement | null>(null);

  // Sync external value changes (e.g. draft hydrate or bulk applicant import)
  useEffect(() => {
    if (value === lastEmittedRef.current) return;
    lastEmittedRef.current = value;
    const parsed = parseSpreadsheetPayload(value, effectiveColumns);
    setRows(parsed?.rows ?? []);
    setSelectedIndices(new Set());
    setPage(1);
  }, [value, effectiveColumns]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  const showNotice = useCallback((text: string, isError = false) => {
    setStatusNotice({ text, isError });
    setTimeout(() => {
      setStatusNotice((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  const emitImmediate = useCallback(
    (nextRows: string[][]) => {
      if (debounceTimerRef.current !== null) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      const serialized = serializeSpreadsheetPayload(effectiveColumns, nextRows);
      lastEmittedRef.current = serialized;
      onChange(serialized);
    },
    [effectiveColumns, onChange]
  );

  const emitDebounced = useCallback(
    (nextRows: string[][]) => {
      if (debounceTimerRef.current !== null) {
        clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = setTimeout(() => {
        const serialized = serializeSpreadsheetPayload(effectiveColumns, nextRows);
        lastEmittedRef.current = serialized;
        onChange(serialized);
        debounceTimerRef.current = null;
      }, 300);
    },
    [effectiveColumns, onChange]
  );

  const applyImportedRows = useCallback(
    (incomingRows: string[][], mode: "replace" | "append", sourceLabel: string) => {
      if (incomingRows.length === 0) {
        showNotice(`No data rows detected from ${sourceLabel}.`, true);
        return;
      }

      const combined = mode === "append" ? [...rows, ...incomingRows] : incomingRows;
      const truncated = combined.length > maxRows;
      const capped = truncated ? combined.slice(0, maxRows) : combined;

      setRows(capped);
      setSelectedIndices(new Set());
      setPage(1);
      emitImmediate(capped);

      const actionWord = mode === "append" ? "Added" : "Loaded";
      showNotice(
        truncated
          ? `${actionWord} ${capped.length.toLocaleString()} rows (capped at max ${maxRows.toLocaleString()}).`
          : `${actionWord} ${incomingRows.length.toLocaleString()} row(s) from ${sourceLabel}.`
      );
    },
    [rows, maxRows, emitImmediate, showNotice]
  );

  const handleApplyPaste = (mode: "replace" | "append") => {
    if (disabled || pasteInput.trim().length === 0) return;
    const parsed = parseDelimitedClipboardText(pasteInput, effectiveColumns);
    applyImportedRows(parsed.rows, mode, "clipboard");
    setPasteInput("");
  };

  const handleProcessFileAsset = useCallback(
    async (asset: { file?: File; uri?: string; name?: string }, mode: "replace" | "append" = "replace") => {
      if (disabled) return;
      try {
        setIsParsingFile(true);
        const text = await readPickedSpreadsheetText(asset);
        if (!text || text.trim().length === 0) {
          showNotice("Uploaded file is empty.", true);
          return;
        }
        const parsed = parseDelimitedClipboardText(text, effectiveColumns);
        applyImportedRows(parsed.rows, mode, asset.name || "Excel / CSV file");
      } catch (err) {
        console.error("[FormSpreadsheetGrid] File parse error:", err);
        showNotice("Could not read file. Use .xlsx, .csv, or .tsv format.", true);
      } finally {
        setIsParsingFile(false);
      }
    },
    [disabled, effectiveColumns, applyImportedRows, showNotice]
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
      console.error("[FormSpreadsheetGrid] DocumentPicker failed:", err);
      showNotice("Unable to open file picker.", true);
    }
  };

  // Native HTML5 Drag & Drop support on Web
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
    const safeSlug = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "bulk_schedule";
    downloadTemplateFile({
      filename: `${safeSlug}_template.xlsx`,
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
      description: `Bulk template for ${label}`,
      dropdownValidations: effectiveColumns
        .filter((c) => c.options && c.options.length > 0)
        .map((c) => ({
          header: c.label || c.key,
          label: c.label || c.key,
          allowedOptions: (c.options ?? []).map((o) => o.label || o.value),
        })),
    });
    showNotice("Downloaded Excel (.xlsx) template.");
  };

  const handleExportCsv = () => {
    if (rows.length === 0) return;
    const safeSlug = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "bulk_schedule";
    const csv = exportSpreadsheetToCsv(effectiveColumns, rows);
    downloadCsvFile(`${safeSlug}_${rows.length}_rows.csv`, csv);
  };

  const handleAddSingleRow = () => {
    if (disabled) return;
    if (rows.length >= maxRows) {
      showNotice(`Maximum limit of ${maxRows.toLocaleString()} rows reached.`, true);
      return;
    }
    const emptyRow = effectiveColumns.map(() => "");
    const next = [...rows, emptyRow];
    setRows(next);
    const lastPage = Math.max(1, Math.ceil(next.length / pageSize));
    setPage(lastPage);
    emitImmediate(next);
  };

  const handleCellChange = (rowIdx: number, colIdx: number, nextVal: string) => {
    if (disabled) return;
    setRows((prev) => {
      const next = prev.slice();
      const target = next[rowIdx] ? [...next[rowIdx]] : effectiveColumns.map(() => "");
      target[colIdx] = nextVal;
      next[rowIdx] = target;
      emitDebounced(next);
      return next;
    });
  };

  const handleDeleteRow = (rowIdx: number) => {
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
    emitImmediate(res.rows);
  };

  const handleDeleteSelected = () => {
    if (disabled || selectedIndices.size === 0) return;
    const res = removeSpreadsheetRowsByIndices(rows, selectedIndices);
    setRows(res.rows);
    setSelectedIndices(new Set());
    emitImmediate(res.rows);
    showNotice(
      `Deleted ${res.removedCount.toLocaleString()} ${res.removedCount === 1 ? "row" : "rows"}.`
    );
  };

  const handleDedupe = () => {
    if (disabled || rows.length === 0) return;
    const res = deduplicateSpreadsheetRows(rows);
    setRows(res.rows);
    setSelectedIndices(new Set());
    setPage(1);
    emitImmediate(res.rows);
    showNotice(
      res.removedCount > 0
        ? `Removed ${res.removedCount.toLocaleString()} duplicate row(s).`
        : "No duplicate rows found."
    );
  };

  const handleClearAll = () => {
    if (disabled) return;
    setRows([]);
    setSelectedIndices(new Set());
    setPage(1);
    emitImmediate([]);
    showNotice("Cleared all rows.");
  };

  const filteredIndexed = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q.length === 0) {
      return rows.map((row, idx) => ({ idx, row }));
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

  const totalPages = Math.max(1, Math.ceil(filteredIndexed.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const visibleSlice = filteredIndexed.slice((safePage - 1) * pageSize, safePage * pageSize);

  const allOnPageSelected =
    visibleSlice.length > 0 && visibleSlice.every((entry) => selectedIndices.has(entry.idx));

  const handleToggleSelectRow = (rowIdx: number) => {
    if (disabled) return;
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(rowIdx)) {
        next.delete(rowIdx);
      } else {
        next.add(rowIdx);
      }
      return next;
    });
  };

  const handleToggleSelectPage = () => {
    if (disabled || visibleSlice.length === 0) return;
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) {
        visibleSlice.forEach((entry) => next.delete(entry.idx));
      } else {
        visibleSlice.forEach((entry) => next.add(entry.idx));
      }
      return next;
    });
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
    <View style={[styles.container, error ? styles.containerError : null]}>
      {/* Header Row */}
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <Text style={styles.label}>
            {label}
            {isRequired ? <Text style={styles.requiredStar}> *</Text> : null}
          </Text>
          {instruction ? <Text style={styles.instruction}>{instruction}</Text> : null}
        </View>
        <View style={styles.countBadge}>
          <Text style={styles.countBadgeText}>
            {rows.length.toLocaleString()} / {maxRows.toLocaleString()} rows
          </Text>
        </View>
      </View>

      {disabled && disabledNotice ? (
        <Text style={styles.disabledNotice}>{disabledNotice}</Text>
      ) : null}

      {/* Drag & Drop + Copy-Paste Controls */}
      {!disabled && (
        <View style={styles.inputArea}>
          {allowCsvImport && Platform.OS === "web" && (
            <div
              ref={dropZoneRef}
              onClick={() => void handlePickFile()}
              style={{
                border: isDragging ? "2px dashed #16A34A" : "1.5px dashed #94A3B8",
                backgroundColor: isDragging ? "#F0FDF4" : "#F8FAFC",
                borderRadius: 10,
                padding: "12px 14px",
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
                  <ActivityIndicator size="small" color={COLORS.brand[700]} />
                ) : (
                  <Icon name="upload-cloud" size={18} color={COLORS.brand[700]} />
                )}
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: "#0F172A" }}>
                    {isDragging
                      ? "Drop Excel / CSV file here"
                      : "Drag & drop Excel (.xlsx) or CSV here, or click to browse"}
                  </div>
                  <div style={{ fontSize: 11, color: "#64748B" }}>
                    Columns: {effectiveColumns.map((c) => c.label).join(" • ")}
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
                <Icon name="download" size={12} color={COLORS.brand[800]} />
                <Text style={styles.templateBtnText}>Template (.xlsx)</Text>
              </Pressable>
            </div>
          )}

          {allowCsvImport && Platform.OS !== "web" && (
            <View style={styles.toolbarRow}>
              <Pressable style={styles.primaryActionBtn} onPress={() => void handlePickFile()}>
                <Icon name="upload" size={13} color="#FFFFFF" />
                <Text style={styles.primaryActionText}>Upload .xlsx / .csv</Text>
              </Pressable>
              <Pressable style={styles.templateBtn} onPress={handleDownloadTemplate}>
                <Icon name="download" size={12} color={COLORS.brand[800]} />
                <Text style={styles.templateBtnText}>Template (.xlsx)</Text>
              </Pressable>
            </View>
          )}

          {/* Direct Copy & Paste Box */}
          <TextInput
            multiline
            numberOfLines={3}
            value={pasteInput}
            onChangeText={setPasteInput}
            placeholder="Or copy & paste rows from Excel, Google Sheets, or Notepad here (supports 10,000+ rows)..."
            placeholderTextColor="#94A3B8"
            style={styles.pasteInput}
          />

          <View style={styles.toolbarRow}>
            <Pressable
              style={[
                styles.primaryActionBtn,
                pasteInput.trim().length === 0 ? styles.btnDisabled : null,
              ]}
              disabled={pasteInput.trim().length === 0}
              onPress={() => handleApplyPaste("replace")}
            >
              <Icon name="clipboard" size={13} color="#FFFFFF" />
              <Text style={styles.primaryActionText}>Paste (Replace)</Text>
            </Pressable>

            <Pressable
              style={[
                styles.secondaryBtn,
                pasteInput.trim().length === 0 ? styles.btnDisabled : null,
              ]}
              disabled={pasteInput.trim().length === 0}
              onPress={() => handleApplyPaste("append")}
            >
              <Icon name="plus" size={13} color={COLORS.brand[800]} />
              <Text style={styles.secondaryBtnText}>Append Pasted</Text>
            </Pressable>

            <Pressable style={styles.secondaryBtn} onPress={handleAddSingleRow}>
              <Icon name="plus" size={13} color={COLORS.brand[800]} />
              <Text style={styles.secondaryBtnText}>Add Row</Text>
            </Pressable>

            {selectedIndices.size > 0 && (
              <Pressable style={styles.dangerSolidBtn} onPress={handleDeleteSelected}>
                <Icon name="trash-2" size={12} color="#FFFFFF" />
                <Text style={styles.dangerSolidBtnText}>
                  Delete Selected ({selectedIndices.size.toLocaleString()})
                </Text>
              </Pressable>
            )}

            {rows.length > 0 && (
              <>
                <Pressable style={styles.neutralBtn} onPress={handleDedupe}>
                  <Text style={styles.neutralBtnText}>Remove Duplicates</Text>
                </Pressable>
                <Pressable style={styles.neutralBtn} onPress={handleExportCsv}>
                  <Icon name="download" size={12} color="#334155" />
                  <Text style={styles.neutralBtnText}>Export CSV</Text>
                </Pressable>
                <Pressable style={styles.dangerBtn} onPress={handleClearAll}>
                  <Icon name="trash-2" size={12} color="#B91C1C" />
                  <Text style={styles.dangerBtnText}>Clear</Text>
                </Pressable>
              </>
            )}
          </View>
        </View>
      )}

      {statusNotice !== null && (
        <Text style={[styles.noticeText, statusNotice.isError ? styles.noticeError : null]}>
          {statusNotice.text}
        </Text>
      )}

      {/* Paginated Data Table */}
      {rows.length > 0 ? (
        <View style={styles.tableWrapper}>
          <View style={styles.tableTopBar}>
            <View style={styles.searchBox}>
              <Icon name="search" size={13} color="#64748B" />
              <TextInput
                value={searchQuery}
                onChangeText={(txt) => {
                  setSearchQuery(txt);
                  setPage(1);
                }}
                placeholder={`Search ${rows.length.toLocaleString()} rows...`}
                placeholderTextColor="#94A3B8"
                style={styles.searchInput}
              />
            </View>

            <View style={styles.paginationControls}>
              <View style={styles.pageSizeRow}>
                {PAGE_SIZE_OPTIONS.map((sz) => (
                  <Pressable
                    key={sz}
                    style={[styles.pageSizePill, pageSize === sz ? styles.pageSizePillActive : null]}
                    onPress={() => {
                      setPageSize(sz);
                      setPage(1);
                    }}
                  >
                    <Text
                      style={[
                        styles.pageSizeText,
                        pageSize === sz ? styles.pageSizeTextActive : null,
                      ]}
                    >
                      {sz}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Pressable
                style={[styles.pageBtn, safePage <= 1 ? styles.btnDisabled : null]}
                disabled={safePage <= 1}
                onPress={() => setPage((p) => Math.max(1, p - 1))}
              >
                <Text style={styles.pageBtnText}>Prev</Text>
              </Pressable>
              <Text style={styles.pageIndicator}>
                {safePage} / {totalPages}
              </Text>
              <Pressable
                style={[styles.pageBtn, safePage >= totalPages ? styles.btnDisabled : null]}
                disabled={safePage >= totalPages}
                onPress={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                <Text style={styles.pageBtnText}>Next</Text>
              </Pressable>
            </View>
          </View>

          {!disabled && allOnPageSelected && filteredIndexed.length > selectedIndices.size && (
            <View style={styles.selectionBanner}>
              <Text style={styles.selectionBannerText}>
                {selectedIndices.size.toLocaleString()} selected on this page.
              </Text>
              <View style={styles.selectionBannerActions}>
                <Pressable onPress={handleSelectAllMatching}>
                  <Text style={styles.selectionBannerLink}>
                    Select all {filteredIndexed.length.toLocaleString()} matching
                  </Text>
                </Pressable>
                <Pressable onPress={() => setSelectedIndices(new Set())}>
                  <Text style={styles.selectionBannerClear}>Clear selection</Text>
                </Pressable>
              </View>
            </View>
          )}

          <ScrollView horizontal showsHorizontalScrollIndicator>
            <View style={styles.gridTable}>
              <View style={styles.gridHeaderRow}>
                {!disabled && (
                  <Pressable
                    style={styles.selectCol}
                    onPress={handleToggleSelectPage}
                    accessibilityLabel="Select all rows on page"
                  >
                    <View style={[styles.checkboxBox, allOnPageSelected ? styles.checkboxChecked : null]}>
                      {allOnPageSelected ? <Icon name="check" size={11} color="#FFFFFF" /> : null}
                    </View>
                  </Pressable>
                )}
                <Text style={[styles.gridHeaderCell, styles.rowNumCol]}>#</Text>
                {effectiveColumns.map((col) => (
                  <Text key={col.key} style={styles.gridHeaderCell} numberOfLines={1}>
                    {col.label}
                    {col.required ? " *" : ""}
                  </Text>
                ))}
                {!disabled && <Text style={[styles.gridHeaderCell, styles.actionCol]}>Del</Text>}
              </View>

              <ScrollView style={styles.gridBodyScroll} nestedScrollEnabled>
                {visibleSlice.length === 0 ? (
                  <View style={styles.emptySearchRow}>
                    <Text style={styles.emptySearchText}>No rows match &ldquo;{searchQuery}&rdquo;.</Text>
                  </View>
                ) : (
                  visibleSlice.map(({ idx, row }) => {
                    const isSelected = selectedIndices.has(idx);
                    return (
                      <View
                        key={idx}
                        style={[styles.gridDataRow, isSelected ? styles.gridDataRowSelected : null]}
                      >
                        {!disabled && (
                          <Pressable
                            style={styles.selectCol}
                            onPress={() => handleToggleSelectRow(idx)}
                            accessibilityLabel={`Select row ${idx + 1}`}
                          >
                            <View style={[styles.checkboxBox, isSelected ? styles.checkboxChecked : null]}>
                              {isSelected ? <Icon name="check" size={11} color="#FFFFFF" /> : null}
                            </View>
                          </Pressable>
                        )}
                        <Text style={[styles.rowNumText, styles.rowNumCol]}>{idx + 1}</Text>
                        {effectiveColumns.map((col, cIdx) => (
                          <View key={col.key} style={styles.gridDataCell}>
                            {disabled ? (
                              <Text style={styles.readonlyCellText} numberOfLines={1}>
                                {row[cIdx] ?? ""}
                              </Text>
                            ) : (
                              <TextInput
                                value={row[cIdx] ?? ""}
                                onChangeText={(txt) => handleCellChange(idx, cIdx, txt)}
                                placeholder={col.placeholder || col.label}
                                placeholderTextColor="#CBD5E1"
                                style={styles.cellInput}
                              />
                            )}
                          </View>
                        ))}
                        {!disabled && (
                          <Pressable
                            style={[styles.deleteRowBtn, styles.actionCol]}
                            onPress={() => handleDeleteRow(idx)}
                            accessibilityLabel={`Delete row ${idx + 1}`}
                          >
                            <Icon name="x" size={13} color="#EF4444" />
                          </Pressable>
                        )}
                      </View>
                    );
                  })
                )}
              </ScrollView>
            </View>
          </ScrollView>
        </View>
      ) : (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyText}>
            No rows yet. Drag &amp; drop an Excel/CSV file or paste rows above
            {minRows && minRows > 0 ? ` (minimum ${minRows} row required)` : ""}.
          </Text>
        </View>
      )}

      {error ? <Text style={styles.errorText}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: "100%",
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: RADIUS.card,
    padding: 14,
    gap: 10,
  },
  containerError: {
    borderColor: "#EF4444",
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    flexWrap: "wrap",
    gap: 8,
  },
  headerLeft: {
    flex: 1,
    minWidth: 200,
    gap: 2,
  },
  label: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    fontWeight: "700",
    color: "#0F172A",
  },
  requiredStar: {
    color: "#EF4444",
  },
  instruction: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: "#64748B",
  },
  countBadge: {
    backgroundColor: "#DCFCE7",
    borderWidth: 1,
    borderColor: "#86EFAC",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  countBadgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: "700",
    color: "#15803D",
  },
  disabledNotice: {
    fontSize: 11,
    color: "#64748B",
    fontStyle: "italic",
  },
  inputArea: {
    gap: 8,
  },
  pasteInput: {
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 8,
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 12,
    color: "#0F172A",
    minHeight: 68,
    textAlignVertical: "top",
  },
  toolbarRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
  },
  primaryActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: COLORS.brand[800],
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  primaryActionText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "700",
  },
  secondaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  secondaryBtnText: {
    color: COLORS.brand[800],
    fontSize: 12,
    fontWeight: "600",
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
    color: COLORS.brand[800],
    fontSize: 11,
    fontWeight: "700",
  },
  neutralBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#F1F5F9",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  neutralBtnText: {
    color: "#334155",
    fontSize: 11,
    fontWeight: "600",
  },
  dangerBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  dangerBtnText: {
    color: "#B91C1C",
    fontSize: 11,
    fontWeight: "600",
  },
  dangerSolidBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#DC2626",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  dangerSolidBtnText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "700",
  },
  selectionBanner: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: "#FEF2F2",
    borderBottomWidth: 1,
    borderColor: "#FECACA",
  },
  selectionBannerText: {
    fontSize: 11,
    color: "#7F1D1D",
    fontWeight: "600",
  },
  selectionBannerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  selectionBannerLink: {
    fontSize: 11,
    color: COLORS.brand[800],
    fontWeight: "700",
  },
  selectionBannerClear: {
    fontSize: 11,
    color: "#64748B",
    fontWeight: "600",
  },
  selectCol: {
    width: 36,
    alignItems: "center",
    justifyContent: "center",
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
    backgroundColor: COLORS.brand[800],
    borderColor: COLORS.brand[800],
  },
  gridDataRowSelected: {
    backgroundColor: "#FEF2F2",
  },
  btnDisabled: {
    opacity: 0.45,
  },
  noticeText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#15803D",
  },
  noticeError: {
    color: "#B91C1C",
  },
  tableWrapper: {
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 8,
    overflow: "hidden",
    backgroundColor: "#FFFFFF",
  },
  tableTopBar: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    padding: 8,
    backgroundColor: "#F8FAFC",
    borderBottomWidth: 1,
    borderColor: "#E2E8F0",
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    minWidth: 180,
    flex: 1,
    maxWidth: 280,
  },
  searchInput: {
    flex: 1,
    fontSize: 12,
    color: "#0F172A",
    backgroundColor: "transparent",
    borderWidth: 0,
    padding: 0,
  },
  paginationControls: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexWrap: "wrap",
  },
  pageSizeRow: {
    flexDirection: "row",
    gap: 4,
  },
  pageSizePill: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    backgroundColor: "#FFFFFF",
  },
  pageSizePillActive: {
    backgroundColor: COLORS.brand[800],
    borderColor: COLORS.brand[800],
  },
  pageSizeText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#475569",
  },
  pageSizeTextActive: {
    color: "#FFFFFF",
  },
  pageBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    backgroundColor: "#FFFFFF",
  },
  pageBtnText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#334155",
  },
  pageIndicator: {
    fontSize: 11,
    fontWeight: "600",
    color: "#475569",
    minWidth: 48,
    textAlign: "center",
  },
  gridTable: {
    minWidth: "100%",
  },
  gridHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F1F5F9",
    borderBottomWidth: 1,
    borderColor: "#E2E8F0",
    paddingVertical: 7,
  },
  gridHeaderCell: {
    width: 170,
    paddingHorizontal: 8,
    fontSize: 11,
    fontWeight: "700",
    color: "#334155",
  },
  rowNumCol: {
    width: 52,
    textAlign: "center",
  },
  actionCol: {
    width: 44,
    alignItems: "center",
    justifyContent: "center",
    textAlign: "center",
  },
  gridBodyScroll: {
    maxHeight: 320,
  },
  gridDataRow: {
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: "#E2E8F0",
    paddingVertical: 4,
  },
  rowNumText: {
    fontSize: 11,
    color: "#64748B",
    fontWeight: "600",
  },
  gridDataCell: {
    width: 170,
    paddingHorizontal: 6,
  },
  cellInput: {
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 5,
    paddingHorizontal: 7,
    paddingVertical: 4,
    fontSize: 12,
    color: "#0F172A",
    backgroundColor: "#FFFFFF",
  },
  readonlyCellText: {
    fontSize: 12,
    color: "#334155",
    paddingHorizontal: 4,
  },
  deleteRowBtn: {
    padding: 4,
  },
  emptyBox: {
    padding: 14,
    backgroundColor: "#F8FAFC",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    alignItems: "center",
  },
  emptyText: {
    fontSize: 12,
    color: "#64748B",
    textAlign: "center",
  },
  emptySearchRow: {
    padding: 16,
    alignItems: "center",
  },
  emptySearchText: {
    fontSize: 12,
    color: "#64748B",
  },
  errorText: {
    fontSize: 12,
    color: "#DC2626",
    fontWeight: "600",
  },
});
