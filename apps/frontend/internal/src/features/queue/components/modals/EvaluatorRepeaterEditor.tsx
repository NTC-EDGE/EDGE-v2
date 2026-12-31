import React, { useMemo, useState } from "react";
import {
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { COLORS, DatePickerInput, Icon, RADIUS, TYPOGRAPHY, useTheme } from "@edge/ui";
import { formatDisplayScalar, isInternalFormMetadataKey } from "@edge/api";
import {
  EvaluatorEquipmentUnitEntry,
  EvaluatorRepeaterColumn,
  EvaluatorRepeaterOption,
  EvaluatorSerialEntry,
  extractRepeaterColumnsFromRules,
  extractRepeaterConfigFromRules,
  humanizeColumnKey,
  isEvaluatorRepeaterColumnVisible,
  parseEvaluatorEquipmentEntries,
  parseEvaluatorSerialEntries,
  parseMultiSelectCellValues,
  parseRepeaterRowsSafe,
  resolveRepeaterCellValue,
  serializeRepeaterRows,
} from "./evaluatorRepeaterUtils";

export type { EvaluatorRepeaterColumn, EvaluatorRepeaterOption };
export { extractRepeaterColumnsFromRules, parseRepeaterRowsSafe, serializeRepeaterRows };

interface EvaluatorRepeaterEditorProps {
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

export function EvaluatorRepeaterEditor({
  fieldLabel,
  isRequired = false,
  value,
  validationRules,
  directColumns,
  accessPolicyMode,
  isActionNeeded = false,
  disabled = false,
  onChange,
}: EvaluatorRepeaterEditorProps) {
  const { colors, isDark } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const isTwoCol = windowWidth >= 640;

  const [openDropdownKey, setOpenDropdownKey] = useState<string | null>(null);

  const parsed = useMemo(() => parseRepeaterRowsSafe(value), [value]);
  const repeaterConfig = useMemo(
    () => extractRepeaterConfigFromRules(validationRules, directColumns),
    [validationRules, directColumns]
  );

  // Combine Form Builder schema columns with any keys present in existing rows so no legacy data is hidden
  const effectiveColumns = useMemo<EvaluatorRepeaterColumn[]>(() => {
    const map = new Map<string, EvaluatorRepeaterColumn>();
    const schemaNormalizedKeys = new Map<string, string>();
    for (const col of repeaterConfig.columns) {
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
          if (
            canonicalKey &&
            row[canonicalKey] !== undefined &&
            row[canonicalKey] !== null &&
            String(row[canonicalKey]).trim().length > 0
          ) {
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
  }, [repeaterConfig.columns, parsed.rows]);

  const isDeviceTable = effectiveColumns.some((c) => c.type === "serials" || c.key === "deviceType");
  const isStationParticularsTable = effectiveColumns.some(
    (c) =>
      c.key === "stationClass" &&
      effectiveColumns.some((col) => col.key === "exactLocation" || col.type === "equipments")
  );
  const isPurchaseClassOnly =
    effectiveColumns.length === 1 &&
    (effectiveColumns[0]?.key === "classOfStation" || effectiveColumns[0]?.key === "stationClass");
  const isEquipmentsTable =
    !isStationParticularsTable &&
    effectiveColumns.some((c) => c.type === "equipments" || c.key === "equipments");

  const cleanLabel =
    fieldLabel.replace(/Details|Particulars|Information|Technical/gi, "").trim() || "Item";
  const addBtnLabel =
    repeaterConfig.addButtonLabel ||
    (isStationParticularsTable || isPurchaseClassOnly
      ? "Add Station / Class Particulars"
      : isDeviceTable
      ? "Add Another Equipment Device Group"
      : isEquipmentsTable
      ? "Add Another Equipment (Make/Type/Model)"
      : `Add ${cleanLabel}`);
  const rowUnit = isStationParticularsTable
    ? "station profile"
    : isPurchaseClassOnly
    ? "station class"
    : isDeviceTable
    ? "device group"
    : isEquipmentsTable
    ? "equipment"
    : cleanLabel.toLowerCase();
  const rowUnitPlural = isStationParticularsTable
    ? "station profiles"
    : isPurchaseClassOnly
    ? "station classes"
    : isDeviceTable
    ? "device groups"
    : isEquipmentsTable
    ? "equipments"
    : `${cleanLabel.toLowerCase()}s`;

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
    if (parsed.rows.length >= repeaterConfig.maxRows) return;
    const blankRow: Record<string, unknown> = {
      _id: `row-${Date.now()}-${parsed.rows.length + 1}`,
    };
    for (const col of effectiveColumns) {
      blankRow[col.key] = col.defaultValue ?? "";
    }
    onChange(serializeRepeaterRows([...parsed.rows, blankRow]));
  };

  const handleRemoveRow = (rowIdx: number) => {
    if (parsed.rows.length <= repeaterConfig.minRows) return;
    const nextRows = parsed.rows.filter((_, i) => i !== rowIdx);
    onChange(serializeRepeaterRows(nextRows));
  };

  const handleSerialsUpdate = (
    rowIdx: number,
    colKey: string,
    nextEntries: EvaluatorSerialEntry[]
  ) => {
    handleCellChange(rowIdx, colKey, JSON.stringify(nextEntries));
  };

  const handleEquipmentsUpdate = (
    rowIdx: number,
    colKey: string,
    nextUnits: EvaluatorEquipmentUnitEntry[]
  ) => {
    handleCellChange(rowIdx, colKey, JSON.stringify(nextUnits));
  };

  const getRowTitle = (rowIdx: number): string => {
    if (isStationParticularsTable) return `Station Profile #${rowIdx + 1}`;
    if (isPurchaseClassOnly) return `Station Class #${rowIdx + 1}`;
    if (isDeviceTable) return `Device Group #${rowIdx + 1}`;
    if (isEquipmentsTable) return `Equipment Item #${rowIdx + 1}`;
    return `#${rowIdx + 1}`;
  };

  const getRemoveLabel = (): string => {
    if (isStationParticularsTable) return "Remove Station";
    if (isPurchaseClassOnly) return "Remove Station Class";
    if (isDeviceTable) return "Remove Group";
    if (isEquipmentsTable) return "Remove Equipment";
    return "Remove";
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
      {/* Client-matching Repeater Header */}
      <View style={styles.headerRow}>
        <View style={styles.titleWrapper}>
          <View style={styles.iconBadge}>
            <Icon name="layers" size={14} color="#0F2C59" />
          </View>
          <Text style={[styles.mainLabel, { color: isDark ? colors.neutral[100] : "#0F2C59" }]}>
            {fieldLabel}
            {isRequired && !disabled ? <Text style={styles.requiredAsterisk}> *</Text> : null}
          </Text>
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
              {parsed.rows.length} {parsed.rows.length === 1 ? rowUnit : rowUnitPlural}
            </Text>
          </View>
        </View>
      </View>

      {repeaterConfig.helpText ? (
        <Text style={[styles.instructionText, { color: isDark ? colors.neutral[400] : "#64748B" }]}>
          {repeaterConfig.helpText}
        </Text>
      ) : null}

      {parsed.rows.length === 0 ? (
        <View
          style={[
            styles.emptyBox,
            {
              backgroundColor: isDark ? colors.neutral[900] : "#F8FAFC",
              borderColor: isDark ? colors.neutral[700] : "#E2E8F0",
            },
          ]}
        >
          <Text style={[styles.emptyText, { color: isDark ? colors.neutral[400] : "#64748B" }]}>
            No entries recorded yet for {fieldLabel}.
          </Text>
        </View>
      ) : (
        <View style={{ gap: 12 }}>
          {parsed.rows.map((row, rowIdx) => {
            const visibleCols = effectiveColumns.filter((col) =>
              isEvaluatorRepeaterColumnVisible(col, effectiveColumns, row)
            );
            const hasEquipmentsCol = visibleCols.some(
              (c) => c.key === "equipments" || c.type === "equipments"
            );

            return (
              <View
                key={typeof row["_id"] === "string" ? row["_id"] : `eval-row-${rowIdx}`}
                style={[
                  styles.rowCard,
                  {
                    backgroundColor: isDark ? colors.neutral[900] : "#F8FAFC",
                    borderColor: isDark ? colors.neutral[700] : "#CBD5E1",
                  },
                ]}
              >
                <View style={styles.rowHeader}>
                  <View style={styles.rowNumberPill}>
                    <Text style={styles.rowNumberText}>{getRowTitle(rowIdx)}</Text>
                  </View>
                  {!disabled && parsed.rows.length > repeaterConfig.minRows && (
                    <TouchableOpacity
                      onPress={() => handleRemoveRow(rowIdx)}
                      style={styles.removeBtn}
                      activeOpacity={0.7}
                    >
                      <Icon name="trash-2" size={12} color="#DC2626" />
                      <Text style={styles.removeBtnText}>{getRemoveLabel()}</Text>
                    </TouchableOpacity>
                  )}
                </View>

                <View style={styles.gridWrap}>
                  {visibleCols.map((col) => {
                    const rawCellVal = resolveRepeaterCellValue(row, col.key);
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

                    const colType = col.type.toLowerCase().trim();
                    const isEquipmentsCol = colType === "equipments";
                    const isSerialsCol = colType === "serials";
                    const isDateCol = colType === "date";
                    const isTextareaCol = colType === "textarea";
                    const isCheckboxCol =
                      colType === "checkbox" && Array.isArray(col.options) && col.options.length > 0;
                    const isChoiceCol =
                      (colType === "select" || colType === "radio") &&
                      Array.isArray(col.options) &&
                      col.options.length > 0;
                    const isLongSelect = isChoiceCol && (col.options?.length ?? 0) > 4;
                    const isFileCol =
                      colType === "file" ||
                      colType === "attachment" ||
                      col.key === "attachment_file" ||
                      col.key === "attachment";

                    const isFullWidth =
                      !isTwoCol ||
                      isEquipmentsCol ||
                      isSerialsCol ||
                      isTextareaCol ||
                      isCheckboxCol ||
                      col.key === "exactLocation" ||
                      col.key === "remarks" ||
                      col.key === "antennaRemarks" ||
                      col.key === "makeTypeModel" ||
                      visibleCols.length === 1;

                    const isAntennaDivider =
                      (col.key === "antennaType" || col.key === "type") && hasEquipmentsCol;
                    const dividerTitle = col.branchSectionTitle
                      ? col.branchSectionTitle
                      : isAntennaDivider
                      ? "Particulars of Antenna"
                      : null;

                    const dropdownId = `${rowIdx}-${col.key}`;
                    const isDropdownOpen = openDropdownKey === dropdownId;

                    const renderColumnBody = () => {
                      if (isEquipmentsCol) {
                        const units = parseEvaluatorEquipmentEntries(rawCellVal);
                        const hasCallSign = units.some((u) => Boolean(u.callSign));
                        return (
                          <View style={styles.nestedBox}>
                            <View style={styles.nestedHeader}>
                              <Text style={styles.nestedCount}>
                                {units.length} {units.length === 1 ? "unit" : "units"}
                              </Text>
                            </View>
                            <View style={{ gap: 8 }}>
                              {units.map((unit, uIdx) => (
                                <View
                                  key={unit.id || `u-${uIdx}`}
                                  style={[
                                    styles.unitSubCard,
                                    {
                                      backgroundColor: isDark ? colors.neutral[800] : "#FFFFFF",
                                      borderColor: isDark ? colors.neutral[700] : "#E2E8F0",
                                    },
                                  ]}
                                >
                                  <View style={styles.unitSubHeader}>
                                    <Text style={styles.unitSubTitle}>Unit #{uIdx + 1}</Text>
                                    {!colReadOnly && units.length > 1 && (
                                      <TouchableOpacity
                                        onPress={() => {
                                          const next = units.filter((_, i) => i !== uIdx);
                                          handleEquipmentsUpdate(rowIdx, col.key, next);
                                        }}
                                        style={styles.removeBtn}
                                      >
                                        <Icon name="trash-2" size={11} color="#DC2626" />
                                        <Text style={styles.removeBtnText}>Remove Unit</Text>
                                      </TouchableOpacity>
                                    )}
                                  </View>
                                  <View style={styles.gridWrap}>
                                    <View style={isTwoCol ? styles.halfCol : styles.fullCol}>
                                      <Text style={styles.subFieldLabel}>Serial Number *</Text>
                                      <TextInput
                                        editable={!colReadOnly}
                                        value={unit.serialNumber}
                                        onChangeText={(txt) => {
                                          const next = units.map((u, i) =>
                                            i === uIdx ? { ...u, serialNumber: txt } : u
                                          );
                                          handleEquipmentsUpdate(rowIdx, col.key, next);
                                        }}
                                        placeholder="e.g. SN-9821034"
                                        placeholderTextColor="#94A3B8"
                                        style={[
                                          styles.input,
                                          {
                                            backgroundColor: isDark ? colors.neutral[900] : "#FFFFFF",
                                            color: isDark ? colors.neutral[100] : "#0F172A",
                                            borderColor: isDark ? colors.neutral[700] : "#CBD5E1",
                                          },
                                        ]}
                                      />
                                    </View>
                                    <View style={isTwoCol ? styles.halfCol : styles.fullCol}>
                                      <Text style={styles.subFieldLabel}>
                                        Frequency / Frequency Range *
                                      </Text>
                                      <TextInput
                                        editable={!colReadOnly}
                                        value={unit.frequency}
                                        onChangeText={(txt) => {
                                          const next = units.map((u, i) =>
                                            i === uIdx ? { ...u, frequency: txt } : u
                                          );
                                          handleEquipmentsUpdate(rowIdx, col.key, next);
                                        }}
                                        placeholder="e.g. 118.0 - 136.975 MHz"
                                        placeholderTextColor="#94A3B8"
                                        style={[
                                          styles.input,
                                          {
                                            backgroundColor: isDark ? colors.neutral[900] : "#FFFFFF",
                                            color: isDark ? colors.neutral[100] : "#0F172A",
                                            borderColor: isDark ? colors.neutral[700] : "#CBD5E1",
                                          },
                                        ]}
                                      />
                                    </View>
                                    {hasCallSign && (
                                      <View style={styles.fullCol}>
                                        <Text style={styles.subFieldLabel}>Call Sign</Text>
                                        <TextInput
                                          editable={!colReadOnly}
                                          value={unit.callSign ?? ""}
                                          onChangeText={(txt) => {
                                            const next = units.map((u, i) =>
                                              i === uIdx ? { ...u, callSign: txt } : u
                                            );
                                            handleEquipmentsUpdate(rowIdx, col.key, next);
                                          }}
                                          placeholder="e.g. 4F1XXX"
                                          placeholderTextColor="#94A3B8"
                                          style={[
                                            styles.input,
                                            {
                                              backgroundColor: isDark ? colors.neutral[900] : "#FFFFFF",
                                              color: isDark ? colors.neutral[100] : "#0F172A",
                                              borderColor: isDark ? colors.neutral[700] : "#CBD5E1",
                                            },
                                          ]}
                                        />
                                      </View>
                                    )}
                                  </View>
                                </View>
                              ))}
                            </View>
                            {!colReadOnly && (
                              <TouchableOpacity
                                onPress={() =>
                                  handleEquipmentsUpdate(rowIdx, col.key, [
                                    ...units,
                                    { id: `unit-${Date.now()}`, serialNumber: "", frequency: "" },
                                  ])
                                }
                                style={styles.addSubBtn}
                              >
                                <Icon name="plus" size={12} color="#1D4ED8" />
                                <Text style={styles.addSubBtnText}>Add Equipment Unit</Text>
                              </TouchableOpacity>
                            )}
                          </View>
                        );
                      }

                      if (isSerialsCol) {
                        const serials = parseEvaluatorSerialEntries(rawCellVal);
                        return (
                          <View style={styles.nestedBox}>
                            <View style={styles.nestedHeader}>
                              <Text style={styles.nestedCount}>
                                {serials.length} {serials.length === 1 ? "serial" : "serials"}
                              </Text>
                            </View>
                            <View style={{ gap: 6 }}>
                              {serials.map((entry, sIdx) => (
                                <View key={entry.id || `s-${sIdx}`} style={styles.serialRow}>
                                  <TextInput
                                    editable={!colReadOnly}
                                    value={entry.serialNumber}
                                    onChangeText={(txt) => {
                                      const next = serials.map((s, i) =>
                                        i === sIdx ? { ...s, serialNumber: txt } : s
                                      );
                                      handleSerialsUpdate(rowIdx, col.key, next);
                                    }}
                                    placeholder={`Serial No. ${sIdx + 1}`}
                                    placeholderTextColor="#94A3B8"
                                    style={[
                                      styles.input,
                                      {
                                        flex: 1,
                                        backgroundColor: isDark ? colors.neutral[800] : "#FFFFFF",
                                        color: isDark ? colors.neutral[100] : "#0F172A",
                                        borderColor: isDark ? colors.neutral[700] : "#CBD5E1",
                                      },
                                    ]}
                                  />
                                  {!colReadOnly && serials.length > 1 && (
                                    <TouchableOpacity
                                      onPress={() => {
                                        const next = serials.filter((_, i) => i !== sIdx);
                                        handleSerialsUpdate(rowIdx, col.key, next);
                                      }}
                                      style={styles.iconDeleteBtn}
                                    >
                                      <Icon name="trash-2" size={13} color="#DC2626" />
                                    </TouchableOpacity>
                                  )}
                                </View>
                              ))}
                            </View>
                            {!colReadOnly && (
                              <TouchableOpacity
                                onPress={() =>
                                  handleSerialsUpdate(rowIdx, col.key, [
                                    ...serials,
                                    { id: `sn-${Date.now()}`, serialNumber: "" },
                                  ])
                                }
                                style={styles.addSubBtn}
                              >
                                <Icon name="plus" size={12} color="#1D4ED8" />
                                <Text style={styles.addSubBtnText}>Add Serial Number</Text>
                              </TouchableOpacity>
                            )}
                          </View>
                        );
                      }

                      if (isDateCol) {
                        return (
                          <DatePickerInput
                            value={cellStr}
                            onChangeText={(txt) => {
                              if (!colReadOnly) handleCellChange(rowIdx, col.key, txt);
                            }}
                            placeholder="YYYY-MM-DD"
                          />
                        );
                      }

                      if (isCheckboxCol && col.options) {
                        const selectedValues = parseMultiSelectCellValues(rawCellVal);
                        return (
                          <View style={styles.chipRow}>
                            {col.options.map((opt) => {
                              const isChecked = selectedValues.some(
                                (s) =>
                                  s.toLowerCase() === opt.value.toLowerCase() ||
                                  s.toLowerCase() === opt.label.toLowerCase()
                              );
                              const toggleOpt = () => {
                                const next = isChecked
                                  ? selectedValues.filter(
                                      (s) =>
                                        s.toLowerCase() !== opt.value.toLowerCase() &&
                                        s.toLowerCase() !== opt.label.toLowerCase()
                                    )
                                  : [...selectedValues, opt.value];
                                handleCellChange(rowIdx, col.key, next.join(", "));
                              };
                              return (
                                <TouchableOpacity
                                  key={opt.value}
                                  disabled={colReadOnly}
                                  onPress={toggleOpt}
                                  style={[
                                    styles.choiceChip,
                                    isChecked && styles.choiceChipSelected,
                                    colReadOnly && { opacity: 0.6 },
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.choiceChipText,
                                      isChecked && styles.choiceChipTextSelected,
                                    ]}
                                  >
                                    {isChecked ? "☑ " : "☐ "}
                                    {opt.label}
                                  </Text>
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                        );
                      }

                      if (isLongSelect && col.options) {
                        const matchedOpt = col.options.find(
                          (o) =>
                            o.value.toLowerCase() === cellStr.toLowerCase() ||
                            o.label.toLowerCase() === cellStr.toLowerCase()
                        );
                        return (
                          <View style={{ gap: 4 }}>
                            <TouchableOpacity
                              disabled={colReadOnly}
                              onPress={() =>
                                setOpenDropdownKey((prev) => (prev === dropdownId ? null : dropdownId))
                              }
                              style={[
                                styles.dropdownTrigger,
                                {
                                  backgroundColor: isDark ? colors.neutral[800] : "#FFFFFF",
                                  borderColor: isEvalCol
                                    ? "#6366F1"
                                    : isDark
                                    ? colors.neutral[700]
                                    : "#CBD5E1",
                                  opacity: colReadOnly ? 0.6 : 1,
                                },
                              ]}
                            >
                              <Text
                                numberOfLines={1}
                                style={[
                                  styles.dropdownTriggerText,
                                  {
                                    color: matchedOpt || cellStr
                                      ? isDark
                                        ? colors.neutral[100]
                                        : "#0F172A"
                                      : "#94A3B8",
                                  },
                                ]}
                              >
                                {matchedOpt?.label || cellStr || col.placeholder || `Select ${col.label}...`}
                              </Text>
                              <Icon
                                name={isDropdownOpen ? "chevron-up" : "chevron-down"}
                                size={14}
                                color="#64748B"
                              />
                            </TouchableOpacity>
                            {isDropdownOpen && !colReadOnly && (
                              <View
                                style={[
                                  styles.dropdownMenu,
                                  {
                                    backgroundColor: isDark ? colors.neutral[800] : "#FFFFFF",
                                    borderColor: isDark ? colors.neutral[700] : "#CBD5E1",
                                  },
                                ]}
                              >
                                {col.options.map((opt) => {
                                  const selected =
                                    cellStr.toLowerCase() === opt.value.toLowerCase() ||
                                    cellStr.toLowerCase() === opt.label.toLowerCase();
                                  return (
                                    <TouchableOpacity
                                      key={opt.value}
                                      onPress={() => {
                                        handleCellChange(rowIdx, col.key, opt.value);
                                        setOpenDropdownKey(null);
                                      }}
                                      style={[
                                        styles.dropdownOption,
                                        selected && styles.dropdownOptionSelected,
                                      ]}
                                    >
                                      <Text
                                        style={[
                                          styles.dropdownOptionText,
                                          selected && styles.dropdownOptionTextSelected,
                                        ]}
                                      >
                                        {opt.label}
                                      </Text>
                                    </TouchableOpacity>
                                  );
                                })}
                              </View>
                            )}
                          </View>
                        );
                      }

                      if (isChoiceCol && col.options) {
                        return (
                          <View style={styles.chipRow}>
                            {col.options.map((opt) => {
                              const selected =
                                cellStr.toLowerCase() === opt.value.toLowerCase() ||
                                cellStr.toLowerCase() === opt.label.toLowerCase();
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
                        );
                      }

                      if (isFileCol) {
                        return (
                          <View style={styles.filePill}>
                            <Icon name="paperclip" size={12} color="#1D4ED8" />
                            <Text numberOfLines={1} style={styles.filePillText}>
                              {cellStr || "No attachment"}
                            </Text>
                          </View>
                        );
                      }

                      return (
                        <TextInput
                          style={[
                            styles.input,
                            isTextareaCol && styles.textArea,
                            {
                              backgroundColor: isDark ? colors.neutral[800] : "#FFFFFF",
                              color: isDark ? colors.neutral[100] : colors.neutral[900],
                              borderColor: isEvalCol
                                ? "#6366F1"
                                : isDark
                                ? colors.neutral[700]
                                : "#CBD5E1",
                            },
                          ]}
                          value={cellStr}
                          editable={!colReadOnly}
                          multiline={isTextareaCol}
                          keyboardType={
                            colType === "number"
                              ? "numeric"
                              : colType === "phone" || colType === "tel"
                              ? "phone-pad"
                              : colType === "email"
                              ? "email-address"
                              : "default"
                          }
                          placeholder={
                            col.placeholder ||
                            (colType === "time"
                              ? "HH:MM"
                              : `Enter ${col.label.toLowerCase()}...`)
                          }
                          placeholderTextColor="#94A3B8"
                          onChangeText={(txt) => handleCellChange(rowIdx, col.key, txt)}
                        />
                      );
                    };

                    return (
                      <React.Fragment key={col.key}>
                        {dividerTitle ? (
                          <View style={styles.subSectionDivider}>
                            <Icon name="radio" size={13} color="#0F2C59" />
                            <Text style={styles.subSectionTitle}>{dividerTitle}</Text>
                          </View>
                        ) : null}
                        <View style={isFullWidth ? styles.fullCol : styles.halfCol}>
                          <View style={styles.colLabelRow}>
                            <Text
                              style={[
                                styles.colLabel,
                                { color: isDark ? colors.neutral[300] : "#334155" },
                              ]}
                            >
                              {col.label}
                              {col.required ? <Text style={styles.requiredAsterisk}> *</Text> : null}
                            </Text>
                            {isEvalCol && (
                              <View style={styles.evalPill}>
                                <Text style={styles.evalPillText}>
                                  {col.accessMode === "evaluator_only"
                                    ? "Evaluator Only"
                                    : "Official Field"}
                                </Text>
                              </View>
                            )}
                          </View>
                          {renderColumnBody()}
                        </View>
                      </React.Fragment>
                    );
                  })}
                </View>
              </View>
            );
          })}
        </View>
      )}

      {/* Client-matching bottom Add button */}
      {!disabled && parsed.rows.length < repeaterConfig.maxRows && (
        <TouchableOpacity
          onPress={handleAddRow}
          style={styles.addRowButton}
          activeOpacity={0.8}
        >
          <Icon name="plus" size={14} color="#0F2C59" />
          <Text style={styles.addRowButtonText}>{addBtnLabel}</Text>
        </TouchableOpacity>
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
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  titleWrapper: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexShrink: 1,
  },
  iconBadge: {
    width: 26,
    height: 26,
    borderRadius: 7,
    backgroundColor: "#E0E7FF",
    alignItems: "center",
    justifyContent: "center",
  },
  mainLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13.5,
    fontWeight: "700",
    flexShrink: 1,
  },
  requiredAsterisk: {
    color: "#DC2626",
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
    backgroundColor: "#F1F5F9",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  countBadgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: "700",
    color: "#334155",
  },
  instructionText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
  },
  emptyBox: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    alignItems: "center",
  },
  emptyText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
  },
  rowCard: {
    borderWidth: 1,
    borderRadius: RADIUS.card,
    padding: 12,
    gap: 10,
  },
  rowHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },
  rowNumberPill: {
    backgroundColor: "#0F2C59",
    borderRadius: 6,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  rowNumberText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  removeBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
  },
  removeBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: "600",
    color: "#DC2626",
  },
  gridWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  halfCol: {
    width: "48%",
    flexGrow: 1,
    minWidth: 220,
    gap: 4,
  },
  fullCol: {
    width: "100%",
    gap: 4,
  },
  subSectionDivider: {
    width: "100%",
    marginTop: 6,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  subSectionTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: "700",
    color: "#0F2C59",
  },
  colLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  colLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    fontWeight: "600",
  },
  subFieldLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10.5,
    fontWeight: "600",
    color: "#475569",
    marginBottom: 2,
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
  dropdownTrigger: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 8,
  },
  dropdownTriggerText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    flex: 1,
  },
  dropdownMenu: {
    borderWidth: 1,
    borderRadius: 8,
    overflow: "hidden",
    maxHeight: 200,
  },
  dropdownOption: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#E2E8F0",
  },
  dropdownOptionSelected: {
    backgroundColor: "#EFF6FF",
  },
  dropdownOptionText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: "#334155",
  },
  dropdownOptionTextSelected: {
    color: "#1D4ED8",
    fontWeight: "700",
  },
  nestedBox: {
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 8,
    padding: 10,
    gap: 8,
    backgroundColor: "#FFFFFF",
  },
  nestedHeader: {
    flexDirection: "row",
    justifyContent: "flex-end",
  },
  nestedCount: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10.5,
    fontWeight: "700",
    color: "#1D4ED8",
  },
  unitSubCard: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    gap: 8,
  },
  unitSubHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  unitSubTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    fontWeight: "700",
    color: "#0F2C59",
  },
  serialRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  iconDeleteBtn: {
    padding: 7,
    borderRadius: 6,
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
  },
  addSubBtn: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
  },
  addSubBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: "700",
    color: "#1D4ED8",
  },
  filePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#BFDBFE",
    backgroundColor: "#EFF6FF",
  },
  filePillText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: "600",
    color: "#1D4ED8",
    flex: 1,
  },
  addRowButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 8,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: "#94A3B8",
    backgroundColor: "#F8FAFC",
  },
  addRowButtonText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: "700",
    color: "#0F2C59",
  },
  input: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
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
