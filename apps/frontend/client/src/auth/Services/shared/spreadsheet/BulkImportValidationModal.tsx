import React, { useMemo, useState } from "react";
import {
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { Icon, TYPOGRAPHY } from "@edge/ui";
import { CsvParseResult } from "./csvParser";
import { downloadCsvFile } from "./fileDownloadHelper";

export interface BulkImportValidationModalProps {
  visible: boolean;
  parseResult: CsvParseResult | null;
  serviceName?: string;
  onProceedValidOnly?: () => void;
  onClose: () => void;
}

function escapeCsvCell(value: string): string {
  const safe = value.replace(/"/g, '""');
  return /[",\r\n]/.test(safe) ? `"${safe}"` : safe;
}

export function BulkImportValidationModal({
  visible,
  parseResult,
  serviceName,
  onProceedValidOnly,
  onClose,
}: BulkImportValidationModalProps) {
  const [filterMode, setFilterMode] = useState<"errors" | "all">("errors");

  const displayedRows = useMemo(() => {
    if (!parseResult) return [];
    if (filterMode === "errors") {
      return parseResult.results.filter((r) => r.status === "Invalid");
    }
    return parseResult.results;
  }, [parseResult, filterMode]);

  if (!visible || !parseResult) return null;

  const handleDownloadErrorReport = () => {
    const invalidRows = parseResult.results.filter((r) => r.status === "Invalid");
    const rowsToExport = invalidRows.length > 0 ? invalidRows : parseResult.results;
    const header = ["Excel Row", "Applicant / Company", "Status", "Validation Errors"];
    const csvLines = [header.map(escapeCsvCell).join(",")];

    for (const row of rowsToExport) {
      const excelRow = row.rowNumber + 1;
      const errorsText =
        row.remarks.length > 0
          ? row.remarks.join(" | ")
          : row.status === "Valid"
          ? "OK"
          : "Invalid formatting or missing required field";
      csvLines.push(
        [
          `Row ${excelRow}`,
          row.name || `Applicant #${row.rowNumber}`,
          row.status,
          errorsText,
        ]
          .map(escapeCsvCell)
          .join(",")
      );
    }

    const safeSlug = (serviceName || "bulk_upload")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "")
      .slice(0, 32);
    downloadCsvFile(`${safeSlug}_validation_errors.csv`, csvLines.join("\r\n"));
  };

  const hasValidRows = parseResult.validCount > 0;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View style={styles.card}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerTitleRow}>
              <View
                style={[
                  styles.iconBadge,
                  { backgroundColor: hasValidRows ? "#FEF3C7" : "#FEE2E2" },
                ]}
              >
                <Icon
                  name={hasValidRows ? "alert-triangle" : "alert-circle"}
                  size={18}
                  color={hasValidRows ? "#D97706" : "#DC2626"}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.title}>
                  {hasValidRows
                    ? "Import Validation Warnings"
                    : "Bulk Upload Validation Errors"}
                </Text>
                <Text style={styles.subtitle}>
                  Review the affected Excel rows and fields below before re-uploading.
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityLabel="Close validation summary"
            >
              <Icon name="x" size={18} color="#64748B" />
            </TouchableOpacity>
          </View>

          {/* Summary Strip */}
          <View style={styles.summaryStrip}>
            <View style={styles.summaryPill}>
              <Text style={styles.summaryPillLabel}>Total Rows</Text>
              <Text style={styles.summaryPillValue}>{parseResult.totalRows}</Text>
            </View>
            <View style={[styles.summaryPill, { backgroundColor: "#ECFDF5", borderColor: "#A7F3D0" }]}>
              <Text style={[styles.summaryPillLabel, { color: "#047857" }]}>Valid</Text>
              <Text style={[styles.summaryPillValue, { color: "#047857" }]}>
                {parseResult.validCount}
              </Text>
            </View>
            <View style={[styles.summaryPill, { backgroundColor: "#FEF2F2", borderColor: "#FECACA" }]}>
              <Text style={[styles.summaryPillLabel, { color: "#B91C1C" }]}>With Errors</Text>
              <Text style={[styles.summaryPillValue, { color: "#B91C1C" }]}>
                {parseResult.invalidCount}
              </Text>
            </View>
          </View>

          {/* Filter & Download Controls */}
          <View style={styles.controlsRow}>
            <View style={styles.filterGroup}>
              <TouchableOpacity
                onPress={() => setFilterMode("errors")}
                style={[
                  styles.filterTab,
                  filterMode === "errors" && styles.filterTabActive,
                ]}
              >
                <Text
                  style={[
                    styles.filterTabText,
                    filterMode === "errors" && styles.filterTabTextActive,
                  ]}
                >
                  Errors Only ({parseResult.invalidCount})
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setFilterMode("all")}
                style={[
                  styles.filterTab,
                  filterMode === "all" && styles.filterTabActive,
                ]}
              >
                <Text
                  style={[
                    styles.filterTabText,
                    filterMode === "all" && styles.filterTabTextActive,
                  ]}
                >
                  All Rows ({parseResult.totalRows})
                </Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              onPress={handleDownloadErrorReport}
              style={styles.downloadBtn}
            >
              <Icon name="download" size={13} color="#1D4ED8" />
              <Text style={styles.downloadBtnText}>Download Error Report (.csv)</Text>
            </TouchableOpacity>
          </View>

          {/* Row Details List */}
          <ScrollView style={styles.rowsList} contentContainerStyle={styles.rowsListContent}>
            {displayedRows.map((row) => {
              const isInvalid = row.status === "Invalid";
              const excelRowNum = row.rowNumber + 1;
              return (
                <View
                  key={`val-row-${row.rowNumber}`}
                  style={[
                    styles.rowCard,
                    isInvalid ? styles.rowCardError : styles.rowCardValid,
                  ]}
                >
                  <View style={styles.rowHeader}>
                    <View style={styles.rowTitleGroup}>
                      <View
                        style={[
                          styles.rowNumBadge,
                          { backgroundColor: isInvalid ? "#FEE2E2" : "#DCFCE7" },
                        ]}
                      >
                        <Text
                          style={[
                            styles.rowNumText,
                            { color: isInvalid ? "#B91C1C" : "#15803D" },
                          ]}
                        >
                          Row {excelRowNum}
                        </Text>
                      </View>
                      <Text style={styles.rowName} numberOfLines={1}>
                        {row.name || `Applicant #${row.rowNumber}`}
                      </Text>
                    </View>
                    <Text
                      style={[
                        styles.rowStatusText,
                        { color: isInvalid ? "#DC2626" : "#16A34A" },
                      ]}
                    >
                      {isInvalid ? "Invalid" : "Valid"}
                    </Text>
                  </View>

                  {isInvalid ? (
                    <View style={styles.remarksList}>
                      {(row.remarks.length > 0
                        ? row.remarks
                        : ["Row contains missing required fields or invalid formatting."]
                      ).map((remark, idx) => (
                        <View key={`rem-${row.rowNumber}-${idx}`} style={styles.remarkItem}>
                          <Text style={styles.remarkBullet}>•</Text>
                          <Text style={styles.remarkText}>{remark}</Text>
                        </View>
                      ))}
                    </View>
                  ) : (
                    <Text style={styles.validNote}>Passed all required field checks.</Text>
                  )}
                </View>
              );
            })}
          </ScrollView>

          {/* Footer */}
          <View style={styles.footer}>
            <TouchableOpacity onPress={onClose} style={styles.secondaryBtn}>
              <Text style={styles.secondaryBtnText}>Close & Fix File</Text>
            </TouchableOpacity>
            {hasValidRows && onProceedValidOnly !== undefined && (
              <TouchableOpacity
                onPress={onProceedValidOnly}
                style={styles.primaryBtn}
              >
                <Icon name="check" size={14} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>
                  Import {parseResult.validCount} Valid Row(s)
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.55)",
    justifyContent: "center",
    alignItems: "center",
    padding: 16,
  },
  card: {
    width: "100%",
    maxWidth: 680,
    maxHeight: "88%",
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    overflow: "hidden",
    ...Platform.select({
      web: {
        boxShadow: "0 20px 40px rgba(15, 23, 42, 0.25)",
      },
    }),
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
    gap: 12,
  },
  headerTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    flex: 1,
  },
  iconBadge: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 15,
    fontWeight: "700",
    color: "#0F172A",
  },
  subtitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: "#64748B",
    marginTop: 2,
  },
  closeBtn: {
    padding: 4,
  },
  summaryStrip: {
    flexDirection: "row",
    gap: 10,
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 8,
  },
  summaryPill: {
    flex: 1,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
    alignItems: "center",
  },
  summaryPillLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: "600",
    color: "#64748B",
  },
  summaryPillValue: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 16,
    fontWeight: "700",
    color: "#0F172A",
    marginTop: 2,
  },
  controlsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingVertical: 8,
    gap: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
  },
  filterGroup: {
    flexDirection: "row",
    gap: 6,
  },
  filterTab: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: "#F1F5F9",
  },
  filterTabActive: {
    backgroundColor: "#1E3A8A",
  },
  filterTabText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: "600",
    color: "#475569",
  },
  filterTabTextActive: {
    color: "#FFFFFF",
  },
  downloadBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
  },
  downloadBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: "600",
    color: "#1D4ED8",
  },
  rowsList: {
    maxHeight: 340,
  },
  rowsListContent: {
    padding: 16,
    gap: 10,
  },
  rowCard: {
    borderRadius: 10,
    borderWidth: 1,
    padding: 12,
    gap: 6,
  },
  rowCardError: {
    backgroundColor: "#FFFBFB",
    borderColor: "#FECACA",
  },
  rowCardValid: {
    backgroundColor: "#F8FAFC",
    borderColor: "#E2E8F0",
  },
  rowHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  rowTitleGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  rowNumBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 5,
  },
  rowNumText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: "700",
  },
  rowName: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: "700",
    color: "#0F172A",
    flexShrink: 1,
  },
  rowStatusText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: "700",
  },
  remarksList: {
    gap: 4,
    paddingLeft: 4,
  },
  remarkItem: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
  },
  remarkBullet: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: "700",
    color: "#DC2626",
    lineHeight: 17,
  },
  remarkText: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: "#7F1D1D",
    lineHeight: 17,
  },
  validNote: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: "#15803D",
  },
  footer: {
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
    backgroundColor: "#F8FAFC",
  },
  secondaryBtn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    backgroundColor: "#FFFFFF",
  },
  secondaryBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: "600",
    color: "#334155",
  },
  primaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 8,
    backgroundColor: "#0F2C59",
  },
  primaryBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: "600",
    color: "#FFFFFF",
  },
});
