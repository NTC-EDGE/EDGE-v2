import React, { useMemo } from "react";
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from "react-native";
import { useTheme, COLORS, RADIUS, TYPOGRAPHY, Icon, DatePickerInput } from "@edge/ui";
import { formatDisplayScalar, isInternalFormMetadataKey } from "@edge/api";
import {
  EvaluatorRepeaterColumn,
  EvaluatorRepeaterOption,
  extractRepeaterColumnsFromRules,
  humanizeColumnKey,
  isEvaluatorRepeaterColumnVisible,
  parseRepeaterRowsSafe,
  serializeRepeaterRows,
} from "./evaluatorRepeaterUtils";

export type { EvaluatorRepeaterColumn, EvaluatorRepeaterOption };
export { extractRepeaterColumnsFromRules, parseRepeaterRowsSafe, serializeRepeaterRows };

interface EvaluatorRepeaterEditorProps {
  fieldLabel: string;
  value: string;
  validationRules?: string | null;
  disabled?: boolean;
  onChange: (nextJson: string) => void;
}

export function EvaluatorRepeaterEditor({
  fieldLabel,
  value,
  validationRules,
  disabled = false,
  onChange,
}: EvaluatorRepeaterEditorProps) {
  const { colors, isDark } = useTheme();
  const parsed = useMemo(() => parseRepeaterRowsSafe(value), [value]);
  const schemaColumns = useMemo(() => extractRepeaterColumnsFromRules(validationRules), [validationRules]);

  // Combine schema columns with any keys present in existing rows so no legacy data is hidden
  const effectiveColumns = useMemo<EvaluatorRepeaterColumn[]>(() => {
    const map = new Map<string, EvaluatorRepeaterColumn>();
    const schemaNormalizedKeys = new Map<string, string>();
    for (const col of schemaColumns) {
      map.set(col.key, col);
      const normKey = col.key.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (normKey) schemaNormalizedKeys.set(normKey, col.key);
      const normLabel = col.label.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (normLabel && !schemaNormalizedKeys.has(normLabel)) {
        schemaNormalizedKeys.set(normLabel, col.key);
      }
    }
    for (const row of parsed.rows) {
      for (const key of Object.keys(row)) {
        if (isInternalFormMetadataKey(key)) continue;
        if (!map.has(key)) {
          const normKey = key.toLowerCase().replace(/[^a-z0-9]/g, "");
          const canonicalKey = schemaNormalizedKeys.get(normKey);
          if (canonicalKey && row[canonicalKey] !== undefined && row[canonicalKey] !== null && String(row[canonicalKey]).trim().length > 0) {
            continue;
          }
          map.set(key, {
            key,
            label: humanizeColumnKey(key),
            type: "text",
          });
        }
      }
    }
    return Array.from(map.values());
  }, [schemaColumns, parsed.rows]);

  if (parsed.isMalformed) {
    return (
      <View style={styles.malformedBox}>
        <Text style={styles.malformedNote}>
          Legacy / non-JSON value detected. Edit text directly or clear to switch to structured rows:
        </Text>
        <TextInput
          style={[
            styles.input,
            styles.textArea,
            {
              backgroundColor: isDark ? colors.neutral[800] : colors.neutral[50],
              color: isDark ? colors.neutral[100] : colors.neutral[900],
              borderColor: isDark ? colors.neutral[700] : colors.neutral[300],
            },
          ]}
          value={value}
          editable={!disabled}
          multiline
          onChangeText={onChange}
        />
      </View>
    );
  }

  const handleCellChange = (rowIdx: number, colKey: string, nextVal: string) => {
    const nextRows = parsed.rows.map((row, i) =>
      i === rowIdx ? { ...row, [colKey]: nextVal } : row
    );
    onChange(serializeRepeaterRows(nextRows));
  };

  const handleAddRow = () => {
    const blankRow: Record<string, unknown> = { _id: `row-${Date.now()}-${parsed.rows.length + 1}` };
    for (const col of effectiveColumns) {
      blankRow[col.key] = col.defaultValue ?? "";
    }
    onChange(serializeRepeaterRows([...parsed.rows, blankRow]));
  };

  const handleRemoveRow = (rowIdx: number) => {
    const nextRows = parsed.rows.filter((_, i) => i !== rowIdx);
    onChange(serializeRepeaterRows(nextRows));
  };

  return (
    <View
      style={[
        styles.wrapper,
        {
          backgroundColor: isDark ? colors.neutral[800] : "#F8FAFC",
          borderColor: isDark ? colors.neutral[700] : "#CBD5E1",
        },
      ]}
    >
      <View style={styles.topRow}>
        <Text style={[styles.countText, { color: isDark ? colors.neutral[300] : "#475569" }]}>
          {parsed.rows.length} {parsed.rows.length === 1 ? "Entry" : "Entries"}
        </Text>
        {!disabled && (
          <TouchableOpacity onPress={handleAddRow} style={styles.addBtn} activeOpacity={0.8}>
            <Icon name="plus" size={13} color="#FFFFFF" />
            <Text style={styles.addBtnText}>Add Row</Text>
          </TouchableOpacity>
        )}
      </View>

      {parsed.rows.length === 0 ? (
        <Text style={[styles.emptyText, { color: isDark ? colors.neutral[400] : "#64748B" }]}>
          No entries recorded yet for {fieldLabel}. Tap &quot;Add Row&quot; to add an entry.
        </Text>
      ) : (
        <View style={{ gap: 10 }}>
          {parsed.rows.map((row, rowIdx) => (
            <View
              key={typeof row["_id"] === "string" ? row["_id"] : `eval-row-${rowIdx}`}
              style={[
                styles.rowCard,
                {
                  backgroundColor: isDark ? colors.neutral[900] : COLORS.neutral.white,
                  borderColor: isDark ? colors.neutral[700] : "#E2E8F0",
                },
              ]}
            >
              <View style={styles.rowHeader}>
                <Text style={[styles.rowTitle, { color: isDark ? colors.brand[400] : colors.brand[700] }]}>
                  Entry #{rowIdx + 1}
                </Text>
                {!disabled && (
                  <TouchableOpacity
                    onPress={() => handleRemoveRow(rowIdx)}
                    style={styles.removeBtn}
                    activeOpacity={0.7}
                  >
                    <Icon name="trash-2" size={12} color="#DC2626" />
                    <Text style={styles.removeBtnText}>Remove</Text>
                  </TouchableOpacity>
                )}
              </View>

              <View style={{ gap: 8 }}>
                {effectiveColumns
                  .filter((col) => isEvaluatorRepeaterColumnVisible(col, effectiveColumns, row))
                  .map((col) => {
                  const rawCellVal = row[col.key];
                  const trimmedRaw = typeof rawCellVal === "string" ? rawCellVal.trim() : "";
                  const looksLikeStructuredJson =
                    (trimmedRaw.startsWith("{") && trimmedRaw.endsWith("}")) ||
                    (trimmedRaw.startsWith("[") && trimmedRaw.endsWith("]"));
                  const cellStr =
                    rawCellVal === undefined || rawCellVal === null
                      ? ""
                      : typeof rawCellVal === "string"
                      ? looksLikeStructuredJson
                        ? formatDisplayScalar(rawCellVal) || rawCellVal
                        : rawCellVal
                      : typeof rawCellVal === "number" || typeof rawCellVal === "boolean"
                      ? String(rawCellVal)
                      : formatDisplayScalar(rawCellVal) || JSON.stringify(rawCellVal);
                  const isEvalCol =
                    col.accessMode === "client_readonly" || col.accessMode === "evaluator_only";
                  const colReadOnly = disabled || col.accessMode === "readonly_all";
                  const isDateCol = col.type === "date";
                  const isTextareaCol = col.type === "textarea";
                  const hasChoiceOpts =
                    (col.type === "select" || col.type === "radio") &&
                    Array.isArray(col.options) &&
                    col.options.length > 0;

                  return (
                    <View key={col.key} style={{ gap: 4 }}>
                      <View style={styles.colLabelRow}>
                        <Text style={[styles.colLabel, { color: isDark ? colors.neutral[300] : "#334155" }]}>
                          {col.label}
                          {col.required ? " *" : ""}
                        </Text>
                        {isEvalCol && (
                          <View style={styles.evalPill}>
                            <Text style={styles.evalPillText}>
                              {col.accessMode === "evaluator_only" ? "Evaluator Only" : "Official Field"}
                            </Text>
                          </View>
                        )}
                      </View>

                      {isDateCol ? (
                        <DatePickerInput
                          value={cellStr}
                          onChangeText={(txt) => {
                            if (!colReadOnly) handleCellChange(rowIdx, col.key, txt);
                          }}
                          placeholder="YYYY-MM-DD"
                        />
                      ) : hasChoiceOpts && col.options ? (
                        <View style={styles.chipRow}>
                          {col.options.map((opt) => {
                            const selected = cellStr.toLowerCase() === opt.value.toLowerCase();
                            return (
                              <TouchableOpacity
                                key={opt.value}
                                disabled={colReadOnly}
                                onPress={() => handleCellChange(rowIdx, col.key, opt.value)}
                                style={[
                                  styles.choiceChip,
                                  selected && styles.choiceChipSelected,
                                  colReadOnly && { opacity: 0.6 },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.choiceChipText,
                                    selected && styles.choiceChipTextSelected,
                                  ]}
                                >
                                  {opt.label}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      ) : (
                        <TextInput
                          style={[
                            styles.input,
                            isTextareaCol && styles.textArea,
                            {
                              backgroundColor: isDark ? colors.neutral[800] : colors.neutral[50],
                              color: isDark ? colors.neutral[100] : colors.neutral[900],
                              borderColor: isEvalCol
                                ? "#6366F1"
                                : isDark
                                ? colors.neutral[700]
                                : colors.neutral[300],
                            },
                          ]}
                          value={cellStr}
                          editable={!colReadOnly}
                          multiline={isTextareaCol}
                          keyboardType={col.type === "number" ? "numeric" : "default"}
                          placeholder={col.placeholder || `Enter ${col.label.toLowerCase()}`}
                          placeholderTextColor="#94A3B8"
                          onChangeText={(txt) => handleCellChange(rowIdx, col.key, txt)}
                        />
                      )}
                    </View>
                  );
                })}
              </View>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    borderWidth: 1,
    borderRadius: RADIUS.dialog,
    padding: 12,
    gap: 10,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  countText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: "600",
  },
  addBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#1D4ED8",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  addBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  emptyText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontStyle: "italic",
  },
  rowCard: {
    borderWidth: 1,
    borderRadius: RADIUS.card,
    padding: 10,
    gap: 8,
  },
  rowHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },
  rowTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: "700",
  },
  removeBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: "#FEF2F2",
  },
  removeBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: "600",
    color: "#DC2626",
  },
  colLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  colLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: "600",
  },
  evalPill: {
    backgroundColor: "#EEF2FF",
    borderWidth: 1,
    borderColor: "#C7D2FE",
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
  },
  evalPillText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 9.5,
    fontWeight: "700",
    color: "#4338CA",
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  choiceChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    backgroundColor: "#FFFFFF",
  },
  choiceChipSelected: {
    borderColor: "#1D4ED8",
    backgroundColor: "#EFF6FF",
  },
  choiceChipText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    fontWeight: "500",
    color: "#334155",
  },
  choiceChipTextSelected: {
    color: "#1D4ED8",
    fontWeight: "700",
  },
  input: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
  },
  textArea: {
    minHeight: 72,
    textAlignVertical: "top",
  },
  malformedBox: {
    gap: 6,
  },
  malformedNote: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    color: "#B45309",
    fontStyle: "italic",
  },
});
