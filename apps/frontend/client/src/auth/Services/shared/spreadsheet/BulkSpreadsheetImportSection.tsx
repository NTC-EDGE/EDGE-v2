import React, { useState, useMemo, useRef, useEffect, useCallback } from "react";
import { View, Text, TouchableOpacity, Modal, ScrollView, StyleSheet, ActivityIndicator, Alert, Platform } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { Icon } from "@edge/ui";
import { useToast } from "../../../../shared/components/Toast";
import { COLORS, TYPOGRAPHY, RADIUS, SHADOWS } from "../../../../shared/theme/tokens";
import { NTCService } from "../../data/servicesData";
import { GeneralApplicantData } from "../hooks/useGeneralServiceWizard";
import { getSpreadsheetTemplateForService } from "./spreadsheetTemplates";
import { downloadTemplateFile, readPickedSpreadsheetText } from "./fileDownloadHelper";
import { parseSpreadsheetContent, CsvParseResult } from "./csvParser";
import { useServiceForm } from "../hooks/useServiceForm";
import { FormEvaluationContext } from "../../../../shared/components/dynamic-form/dynamicFormUtils";
import { isServiceVariantIndividual } from "../helpers/applicantDisplayHelper";
import {
  BulkImportConfirmModal,
  BulkImportMode,
  hasManualApplicantEntries,
  getManualEntriesCount,
} from "./BulkImportConfirmModal";

interface BulkSpreadsheetImportSectionProps {
  service: NTCService;
  appMode: "SINGLE" | "BULK" | "";
  setAppMode: (mode: "SINGLE" | "BULK") => void;
  bulkMethod: "MANUAL" | "EXCEL";
  setBulkMethod: (method: "MANUAL" | "EXCEL") => void;
  isFileUploaded: boolean;
  setIsFileUploaded: (val: boolean) => void;
  uploadedFileName: string;
  setUploadedFileName: (name: string) => void;
  applicants?: GeneralApplicantData[];
  onApplicantsImported: (applicants: GeneralApplicantData[], mode?: BulkImportMode) => void;
  selectedVariantId?: string;
  selectedVariantName?: string;
  applicantType?: "individual" | "company";
}

export function BulkSpreadsheetImportSection({
  service,
  appMode,
  setAppMode,
  bulkMethod,
  setBulkMethod,
  isFileUploaded,
  setIsFileUploaded,
  uploadedFileName,
  setUploadedFileName,
  applicants = [],
  onApplicantsImported,
  selectedVariantId,
  selectedVariantName,
  applicantType,
}: BulkSpreadsheetImportSectionProps) {
  const [loading, setLoading] = useState(false);
  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [previewPage, setPreviewPage] = useState(1);
  const [isDraggingBulkFile, setIsDraggingBulkFile] = useState(false);
  const [confirmModeModalOpen, setConfirmModeModalOpen] = useState(false);
  const [parseResult, setParseResult] = useState<CsvParseResult | null>(null);
  const bulkDropRef = useRef<HTMLDivElement | null>(null);

  const { form } = useServiceForm(service?.id, selectedVariantId);
  const isIndividualService = isServiceVariantIndividual(
    service,
    undefined,
    selectedVariantId || form?.serviceVariantId,
    selectedVariantName || form?.serviceVariantName
  );
  const evaluationContext = useMemo<FormEvaluationContext>(
    () => ({
      serviceCategory: service?.category,
      serviceTitle: service?.title,
      serviceName: form?.serviceName || service?.title,
      serviceCode: form?.serviceCode || service?.code,
      variantId: selectedVariantId || form?.serviceVariantId,
      variantName: selectedVariantName || form?.serviceVariantName || service?.title,
      applicantType: isIndividualService ? "individual" : (applicantType || "company"),
    }),
    [selectedVariantId, selectedVariantName, applicantType, isIndividualService, form, service]
  );
  const templateConfig = useMemo(
    () => getSpreadsheetTemplateForService(service, form, evaluationContext),
    [service, form, evaluationContext]
  );
  const toast = useToast();

  // ── Download Template Handler ───────────────────────────────────────────────
  const handleDownloadTemplate = () => {
    downloadTemplateFile(templateConfig);
    toast.success("Template Downloaded", `Downloaded ${templateConfig.filename} with Excel dropdown validations.`);
  };

  const processPickedAsset = useCallback(
    async (asset: { file?: File; uri?: string; name?: string }) => {
      try {
        setLoading(true);
        setUploadedFileName(asset.name || "uploaded_spreadsheet.xlsx");

        const fileText = await readPickedSpreadsheetText(asset);

        if (!fileText || fileText.trim().length === 0) {
          toast.error("Empty File", "The selected file is empty. Please upload a valid Excel (.xlsx) or CSV file with applicant data.");
          setLoading(false);
          return;
        }

        const result = parseSpreadsheetContent(fileText, service, form, evaluationContext);
        if (result.totalRows === 0) {
          toast.error("No Records Found", "Could not parse applicant rows. Make sure the header columns match the official template.");
          setLoading(false);
          return;
        }

        setParseResult(result);
        setPreviewPage(1);
        setIsFileUploaded(true);
        setPreviewModalOpen(true);

        if (result.invalidCount > 0 && result.validCount === 0) {
          toast.error("Invalid Spreadsheet Data", `All ${result.totalRows} detected entry/entries failed validation. Review the errors below.`);
        } else if (result.invalidCount > 0) {
          toast.warning("Partial Validation Notice", `Found ${result.validCount} valid and ${result.invalidCount} invalid entry/entries. Only valid entries will be imported.`);
        } else {
          toast.success("Spreadsheet Parsed", `All ${result.validCount} applicant entry/entries are valid and ready to import.`);
        }
      } catch (err) {
        console.error("Failed to parse spreadsheet:", err);
        toast.error("Import Error", "Failed to parse the uploaded file. Please verify Excel/CSV formatting.");
      } finally {
        setLoading(false);
      }
    },
    [service, form, evaluationContext, setUploadedFileName, setIsFileUploaded, toast]
  );

  // Native Web Drag & Drop for Bulk Applicant Excel/CSV Import
  useEffect(() => {
    if (Platform.OS !== "web" || appMode !== "BULK" || bulkMethod !== "EXCEL") return;
    const el = bulkDropRef.current;
    if (el === null) return;

    const onDragOver = (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDraggingBulkFile(true);
    };
    const onDragLeave = (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDraggingBulkFile(false);
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDraggingBulkFile(false);
      const droppedFile = e.dataTransfer?.files?.[0];
      if (droppedFile) {
        void processPickedAsset({ file: droppedFile, name: droppedFile.name });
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
  }, [appMode, bulkMethod, processPickedAsset]);

  // ── File Pick & Parse Handler ───────────────────────────────────────────────
  const handlePickSpreadsheet = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: [
          "text/csv",
          "text/comma-separated-values",
          "application/vnd.ms-excel",
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "text/plain",
          "*/*",
        ],
        copyToCacheDirectory: true,
      });

      if (res.canceled || !res.assets || res.assets.length === 0) {
        return;
      }

      const asset = res.assets[0];
      if (!asset) return;

      await processPickedAsset(asset);
    } catch (err) {
      console.error("Failed to pick spreadsheet:", err);
      toast.error("Import Error", "Failed to open file picker.");
    }
  };

  const finalizeImport = (mode: BulkImportMode) => {
    if (!parseResult || (parseResult.applicants?.length ?? 0) === 0) return;
    onApplicantsImported(parseResult.applicants, mode);
    setConfirmModeModalOpen(false);
    setPreviewModalOpen(false);

    if (parseResult.invalidCount > 0) {
      toast.warning(
        "Partial Import Completed",
        mode === "APPEND"
          ? `Retained existing entries and added ${parseResult.validCount} valid applicant(s). ${parseResult.invalidCount} row(s) had errors and were skipped.`
          : `Successfully populated ${parseResult.validCount} valid applicant(s). ${parseResult.invalidCount} row(s) had errors and were skipped.`
      );
    } else {
      toast.success(
        "Import Successful",
        mode === "APPEND"
          ? `Retained existing manual entries and added ${parseResult.validCount} imported applicant(s) into the filing cohort.`
          : `Successfully populated all ${parseResult.validCount} applicant entries into the filing cohort.`
      );
    }
  };

  const handleApplyApplicants = () => {
    if (!parseResult || (parseResult.applicants?.length ?? 0) === 0) {
      toast.error("Cannot Import", "There are no valid applicant entries to import into the filing cohort.");
      return;
    }

    if (hasManualApplicantEntries(applicants, isIndividualService)) {
      setPreviewModalOpen(false);
      setConfirmModeModalOpen(true);
      return;
    }

    finalizeImport("REPLACE");
  };

  return (
    <View style={styles.container}>
      <Text style={styles.sectionSubtitle}>SELECT YOUR BULK DATA ENTRY METHOD</Text>
      <Text style={styles.infoDesc}>
        Choose between manually entering applicant profiles or importing an Excel / CSV spreadsheet template.
      </Text>

      {/* Mode Selection Cards */}
      <View style={styles.cardsRow}>
        {/* Option A: Manual Encoding */}
        <TouchableOpacity
          onPress={() => {
            setAppMode("BULK");
            setBulkMethod("MANUAL");
          }}
          style={[
            styles.configCard,
            appMode === "BULK" && bulkMethod === "MANUAL" && styles.configCardActive,
          ]}
        >
          <View
            style={[
              styles.badgeCircle,
              appMode === "BULK" && bulkMethod === "MANUAL" && styles.badgeCircleActive,
            ]}
          >
            <Text
              style={[
                styles.badgeText,
                appMode === "BULK" && bulkMethod === "MANUAL" && styles.badgeTextActive,
              ]}
            >
              A
            </Text>
          </View>
          <Text style={styles.cardTitle}>MANUAL ENCODING BOARD</Text>
          <Text style={styles.cardDesc}>
            Directly input each applicant's personal details, documents, and service options within the portal interface.
          </Text>
          <View
            style={[
              styles.cardBtn,
              appMode === "BULK" && bulkMethod === "MANUAL" && styles.cardBtnActive,
            ]}
          >
            <Text
              style={[
                styles.cardBtnText,
                appMode === "BULK" && bulkMethod === "MANUAL" && styles.cardBtnTextActive,
              ]}
            >
              {appMode === "BULK" && bulkMethod === "MANUAL" ? "ACTIVE" : "SELECT MANUAL"}
            </Text>
          </View>
        </TouchableOpacity>

        {/* Option B: Excel/CSV Import */}
        <TouchableOpacity
          onPress={() => {
            setAppMode("BULK");
            setBulkMethod("EXCEL");
          }}
          style={[
            styles.configCard,
            appMode === "BULK" && bulkMethod === "EXCEL" && styles.configCardActive,
          ]}
        >
          <View
            style={[
              styles.badgeCircle,
              appMode === "BULK" && bulkMethod === "EXCEL" && styles.badgeCircleActive,
            ]}
          >
            <Text
              style={[
                styles.badgeText,
                appMode === "BULK" && bulkMethod === "EXCEL" && styles.badgeTextActive,
              ]}
            >
              B
            </Text>
          </View>
          <Text style={styles.cardTitle}>EXCEL / CSV IMPORT</Text>
          <Text style={styles.cardDesc}>
            Download our official pre-formatted spreadsheet template, fill it out in Excel/Sheets, and upload to auto-populate all entries.
          </Text>
          <View
            style={[
              styles.cardBtn,
              appMode === "BULK" && bulkMethod === "EXCEL" && styles.cardBtnActive,
            ]}
          >
            <Text
              style={[
                styles.cardBtnText,
                appMode === "BULK" && bulkMethod === "EXCEL" && styles.cardBtnTextActive,
              ]}
            >
              {appMode === "BULK" && bulkMethod === "EXCEL" ? "ACTIVE" : "SELECT SPREADSHEET IMPORT"}
            </Text>
          </View>
        </TouchableOpacity>
      </View>

      {/* Spreadsheet Actions & Schema Spec (Visible when Option B is selected) */}
      {appMode === "BULK" && bulkMethod === "EXCEL" && (
        <View style={{ marginTop: 16 }}>
          {/* Action Buttons Toolbar */}
          <View style={styles.bulkActionRow}>
            <TouchableOpacity onPress={handleDownloadTemplate} style={styles.downloadBtn}>
              <Icon name="download" size={16} color="#ffffff" style={{ marginRight: 8 }} />
              <Text style={styles.downloadBtnText}>Download Template Spreadsheet (.xlsx)</Text>
            </TouchableOpacity>

            {Platform.OS === "web" ? (
              <div
                ref={bulkDropRef}
                onClick={() => !loading && void handlePickSpreadsheet()}
                style={{
                  flex: 1,
                  minWidth: 240,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                  padding: "12px 16px",
                  borderRadius: 8,
                  border: isDraggingBulkFile ? "2px dashed #16A34A" : "1.5px dashed #94A3B8",
                  backgroundColor: isDraggingBulkFile ? "#F0FDF4" : "#F1F5F9",
                  cursor: loading ? "wait" : "pointer",
                }}
              >
                {loading ? (
                  <ActivityIndicator size="small" color={COLORS.brand[800]} />
                ) : (
                  <Icon name="upload-cloud" size={16} color={COLORS.neutral[800]} />
                )}
                <span style={{ fontSize: 13, fontWeight: 700, color: "#1E293B" }}>
                  {isDraggingBulkFile
                    ? "Drop Excel / CSV here"
                    : isFileUploaded
                      ? `Re-upload or Drop (${uploadedFileName})`
                      : "Drag & Drop or Upload Excel/CSV"}
                </span>
              </div>
            ) : (
              <TouchableOpacity onPress={handlePickSpreadsheet} disabled={loading} style={styles.uploadBtn}>
                {loading ? (
                  <ActivityIndicator size="small" color={COLORS.brand[800]} style={{ marginRight: 8 }} />
                ) : (
                  <Icon name="upload" size={16} color={COLORS.neutral[800]} style={{ marginRight: 8 }} />
                )}
                <Text style={styles.uploadBtnText}>
                  {isFileUploaded ? `Re-upload (${uploadedFileName})` : "Upload Filled Excel/CSV"}
                </Text>
              </TouchableOpacity>
            )}
          </View>

          {/* If file uploaded, show preview button */}
          {parseResult && (
            <TouchableOpacity onPress={() => setPreviewModalOpen(true)} style={styles.previewBtn}>
              <Icon name="eye" size={16} color={COLORS.brand[800]} style={{ marginRight: 6 }} />
              <Text style={styles.previewBtnText}>
                View Parsed Results ({parseResult.validCount} Valid, {parseResult.invalidCount} Invalid)
              </Text>
            </TouchableOpacity>
          )}

          {/* Required Schema Card */}
          <View style={styles.specCard}>
            <View style={styles.specTitleWrapper}>
              <Icon name="file-text" size={18} color={COLORS.brand[800]} />
              <Text style={styles.specTitle}>SPREADSHEET SCHEMA SPECIFICATION</Text>
            </View>
            <Text style={styles.specDesc}>
              {templateConfig.description} Column names in row 1 must match the expected headers below:
            </Text>

            <ScrollView horizontal showsHorizontalScrollIndicator={true} style={{ marginTop: 10 }}>
              <View style={styles.table}>
                <View style={styles.tableHeaderRow}>
                  {templateConfig.headers?.slice(0, 8)?.map((h, i) => (
                    <Text key={i} style={styles.tableCellHeader}>
                      {h}
                    </Text>
                  ))}
                  {templateConfig.headers.length > 8 && (
                    <Text style={styles.tableCellHeader}>
                      ... {templateConfig.headers.length - 8} more columns
                    </Text>
                  )}
                </View>
                {templateConfig.sampleRows?.slice(0, 2)?.map((row, rIdx) => (
                  <View key={rIdx} style={styles.tableRow}>
                    {row?.slice(0, 8)?.map((cell, cIdx) => (
                      <Text key={cIdx} style={styles.tableCell} numberOfLines={1}>
                        {cell || "—"}
                      </Text>
                    ))}
                    {row.length > 8 && <Text style={styles.tableCell}>...</Text>}
                  </View>
                ))}
              </View>
            </ScrollView>

            {/* Strict Dropdown Field Constraints */}
            {Boolean(templateConfig.dropdownValidations && templateConfig.dropdownValidations.length > 0) && (
              <View style={styles.dropdownConstraintsSection}>
                <View style={styles.dropdownConstraintsHeader}>
                  <Icon name="check-circle" size={14} color={COLORS.brand[800]} style={{ marginRight: 6 }} />
                  <Text style={styles.dropdownConstraintsTitle}>
                    STRICT DROPDOWN FIELD CONSTRAINTS ({(templateConfig.dropdownValidations?.length ?? 0)} FIELDS)
                  </Text>
                </View>
                <Text style={styles.dropdownConstraintsDesc}>
                  Spreadsheet cells for these columns must strictly match one of the allowed options listed below. Values will be automatically normalized upon import:
                </Text>
                <View style={styles.dropdownFieldsList}>
                  {templateConfig.dropdownValidations?.map((item, idx) => (
                    <View key={item.fieldId || idx} style={styles.dropdownFieldCard}>
                      <View style={styles.dropdownFieldHeaderRow}>
                        <Text style={styles.dropdownFieldName}>{item.label}</Text>
                        <Text style={styles.dropdownFieldOptionCount}>
                          {item.allowedOptions.length} allowed {item.allowedOptions.length === 1 ? "option" : "options"}
                        </Text>
                      </View>
                      <View style={styles.dropdownChipsRow}>
                        {item.allowedOptions.map((opt, oIdx) => (
                          <View key={oIdx} style={styles.dropdownChip}>
                            <Text style={styles.dropdownChipText}>{opt}</Text>
                          </View>
                        ))}
                      </View>
                    </View>
                  ))}
                </View>
              </View>
            )}
          </View>
        </View>
      )}

      {/* Real-time Import Preview Modal */}
      <Modal visible={previewModalOpen} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Spreadsheet Ingestion Preview</Text>
                <Text style={styles.modalSub}>
                  {uploadedFileName} • {parseResult?.totalRows || 0} Total Rows Detected
                </Text>
              </View>
              <TouchableOpacity onPress={() => setPreviewModalOpen(false)} style={styles.closeBtn}>
                <Icon name="x" size={20} color={COLORS.neutral[600]} />
              </TouchableOpacity>
            </View>

            {/* Metrics Chips */}
            <View style={styles.metricsRow}>
              <View style={[styles.metricBadge, { backgroundColor: "#dcfce7", borderColor: "#bbf7d0" }]}>
                <Text style={[styles.metricText, { color: "#166534" }]}>
                  ✔ {parseResult?.validCount || 0} Valid Rows
                </Text>
              </View>
              <View style={[styles.metricBadge, { backgroundColor: "#fee2e2", borderColor: "#fecaca" }]}>
                <Text style={[styles.metricText, { color: "#991b1b" }]}>
                  ⚠ {parseResult?.invalidCount || 0} Invalid Rows
                </Text>
              </View>
            </View>

            {/* Paginated Rows Table (25 per page so large imports stay instant) */}
            {(() => {
              const allRows = parseResult?.results ?? [];
              const pageSize = 25;
              const totalPages = Math.max(1, Math.ceil(allRows.length / pageSize));
              const safePage = Math.min(previewPage, totalPages);
              const slice = allRows.slice((safePage - 1) * pageSize, safePage * pageSize);
              return (
                <>
                  {totalPages > 1 && (
                    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 8 }}>
                      <Text style={{ fontSize: 12, color: COLORS.neutral[600] }}>
                        Showing {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, allRows.length)} of {allRows.length}
                      </Text>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                        <TouchableOpacity
                          disabled={safePage <= 1}
                          onPress={() => setPreviewPage((p) => Math.max(1, p - 1))}
                          style={[styles.modalCancelBtn, { paddingVertical: 4, paddingHorizontal: 10, opacity: safePage <= 1 ? 0.45 : 1 }]}
                        >
                          <Text style={styles.modalCancelText}>Prev</Text>
                        </TouchableOpacity>
                        <Text style={{ fontSize: 12, fontWeight: "700", color: COLORS.neutral[700] }}>
                          {safePage} / {totalPages}
                        </Text>
                        <TouchableOpacity
                          disabled={safePage >= totalPages}
                          onPress={() => setPreviewPage((p) => Math.min(totalPages, p + 1))}
                          style={[styles.modalCancelBtn, { paddingVertical: 4, paddingHorizontal: 10, opacity: safePage >= totalPages ? 0.45 : 1 }]}
                        >
                          <Text style={styles.modalCancelText}>Next</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}
                  <ScrollView style={{ maxHeight: 340, marginVertical: 12 }}>
                    {slice.map((r) => (
                      <View key={r.rowNumber} style={styles.previewRowCard}>
                        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                          <Text style={styles.rowName}>
                            #{r.rowNumber} - {r.name}
                          </Text>
                          <View
                            style={[
                              styles.statusTag,
                              r.status === "Valid" ? styles.statusValid : styles.statusInvalid,
                            ]}
                          >
                            <Text
                              style={[
                                styles.statusTagText,
                                r.status === "Valid" ? { color: "#15803d" } : { color: "#b91c1c" },
                              ]}
                            >
                              {r.status}
                            </Text>
                          </View>
                        </View>
                        <Text style={styles.rowEmail}>{r.email}</Text>
                        {(r.remarks?.length ?? 0) > 0 && (
                          <View style={{ marginTop: 6 }}>
                            {r.remarks?.map((rem, remIdx) => (
                              <Text key={remIdx} style={styles.errorRemark}>
                                • {rem}
                              </Text>
                            ))}
                          </View>
                        )}
                      </View>
                    ))}
                  </ScrollView>
                </>
              );
            })()}

            {/* Modal Actions */}
            <View style={styles.modalFooter}>
              <TouchableOpacity onPress={() => setPreviewModalOpen(false)} style={styles.modalCancelBtn}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleApplyApplicants} style={styles.modalApplyBtn}>
                <Icon name="check" size={16} color="#ffffff" style={{ marginRight: 6 }} />
                <Text style={styles.modalApplyText}>
                  Populate {parseResult?.applicants?.length || 0} Entries to Filing Cohort
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <BulkImportConfirmModal
        visible={confirmModeModalOpen}
        existingCount={getManualEntriesCount(applicants, isIndividualService)}
        importedCount={parseResult?.applicants?.length ?? 0}
        onRetainAndAdd={() => finalizeImport("APPEND")}
        onDisregardAndReplace={() => finalizeImport("REPLACE")}
        onCancel={() => setConfirmModeModalOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: "100%",
  },
  sectionSubtitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.neutral[500],
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  infoDesc: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    color: COLORS.neutral[700],
    marginBottom: 16,
  },
  cardsRow: {
    flexDirection: "row",
    gap: 16,
    flexWrap: "wrap",
  },
  configCard: {
    flex: 1,
    minWidth: 260,
    backgroundColor: COLORS.neutral.white,
    borderRadius: RADIUS.card,
    borderWidth: 2,
    borderColor: COLORS.neutral[200],
    padding: 20,
    ...SHADOWS.card,
  },
  configCardActive: {
    borderColor: COLORS.brand[800],
    backgroundColor: "#f0f7ff",
  },
  badgeCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.neutral[100],
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  badgeCircleActive: {
    backgroundColor: COLORS.brand[800],
  },
  badgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.neutral[700],
  },
  badgeTextActive: {
    color: "#ffffff",
  },
  cardTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 15,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.neutral[900],
    marginBottom: 6,
  },
  cardDesc: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    color: COLORS.neutral[600],
    lineHeight: 18,
    marginBottom: 16,
    minHeight: 54,
  },
  cardBtn: {
    borderWidth: 1,
    borderColor: COLORS.neutral[300],
    borderRadius: RADIUS.button,
    paddingVertical: 10,
    alignItems: "center",
    backgroundColor: COLORS.neutral.white,
  },
  cardBtnActive: {
    backgroundColor: COLORS.brand[800],
    borderColor: COLORS.brand[800],
  },
  cardBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.neutral[700],
  },
  cardBtnTextActive: {
    color: "#ffffff",
  },
  bulkActionRow: {
    flexDirection: "row",
    gap: 12,
    flexWrap: "wrap",
    marginBottom: 16,
  },
  downloadBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.brand[800],
    borderRadius: RADIUS.button,
    paddingVertical: 12,
    paddingHorizontal: 16,
    flex: 1,
    minWidth: 240,
  },
  downloadBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: "#ffffff",
  },
  uploadBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.neutral[100],
    borderWidth: 1,
    borderColor: COLORS.neutral[300],
    borderRadius: RADIUS.button,
    paddingVertical: 12,
    paddingHorizontal: 16,
    flex: 1,
    minWidth: 240,
  },
  uploadBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.neutral[800],
  },
  previewBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#eff6ff",
    borderWidth: 1,
    borderColor: "#bfdbfe",
    borderRadius: RADIUS.button,
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginBottom: 16,
  },
  previewBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.brand[800],
  },
  specCard: {
    backgroundColor: COLORS.neutral.white,
    borderWidth: 1,
    borderColor: COLORS.neutral[200],
    borderRadius: RADIUS.card,
    padding: 16,
    ...SHADOWS.card,
  },
  specTitleWrapper: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 6,
  },
  specTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.brand[800],
    letterSpacing: 0.5,
  },
  specDesc: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    color: COLORS.neutral[600],
    lineHeight: 18,
  },
  table: {
    borderWidth: 1,
    borderColor: COLORS.neutral[200],
    borderRadius: RADIUS.input,
    overflow: "hidden",
  },
  tableHeaderRow: {
    flexDirection: "row",
    backgroundColor: "#f8fafc",
    borderBottomWidth: 1,
    borderColor: COLORS.neutral[200],
  },
  tableCellHeader: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.neutral[700],
    paddingHorizontal: 10,
    paddingVertical: 8,
    width: 140,
  },
  tableRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderColor: COLORS.neutral[100],
  },
  tableCell: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    color: COLORS.neutral[600],
    paddingHorizontal: 10,
    paddingVertical: 8,
    width: 140,
  },
  dropdownConstraintsSection: {
    marginTop: 16,
    padding: 14,
    backgroundColor: "#f8fafc",
    borderRadius: RADIUS.input,
    borderWidth: 1,
    borderColor: COLORS.neutral[200],
  },
  dropdownConstraintsHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 4,
  },
  dropdownConstraintsTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.brand[800],
    letterSpacing: 0.5,
  },
  dropdownConstraintsDesc: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: COLORS.neutral[600],
    marginBottom: 10,
  },
  dropdownFieldsList: {
    gap: 8,
  },
  dropdownFieldCard: {
    backgroundColor: COLORS.neutral.white,
    borderRadius: RADIUS.input,
    padding: 10,
    borderWidth: 1,
    borderColor: COLORS.neutral[200],
  },
  dropdownFieldHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 6,
  },
  dropdownFieldName: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.neutral[800],
  },
  dropdownFieldOptionCount: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    color: COLORS.neutral[500],
  },
  dropdownChipsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  dropdownChip: {
    backgroundColor: "#eff6ff",
    borderWidth: 1,
    borderColor: "#bfdbfe",
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  dropdownChipText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weights.medium,
    color: COLORS.brand[800],
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    alignItems: "center",
    justifyContent: "center",
    padding: 16,
  },
  modalContent: {
    width: "100%",
    maxWidth: 700,
    backgroundColor: COLORS.neutral.white,
    borderRadius: RADIUS.card,
    padding: 24,
    ...SHADOWS.modal,
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    borderBottomWidth: 1,
    borderColor: COLORS.neutral[200],
    paddingBottom: 12,
  },
  modalTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 18,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.neutral[900],
  },
  modalSub: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    color: COLORS.neutral[500],
    marginTop: 2,
  },
  closeBtn: {
    padding: 4,
  },
  metricsRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 12,
  },
  metricBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 9999,
    borderWidth: 1,
  },
  metricText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  previewRowCard: {
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: COLORS.neutral[200],
    borderRadius: RADIUS.input,
    padding: 12,
    marginBottom: 8,
  },
  rowName: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.neutral[800],
  },
  rowEmail: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: COLORS.neutral[500],
    marginTop: 2,
  },
  statusTag: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 4,
  },
  statusValid: {
    backgroundColor: "#dcfce7",
  },
  statusInvalid: {
    backgroundColor: "#fee2e2",
  },
  statusTagText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  errorRemark: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    color: COLORS.semantic.error,
  },
  modalFooter: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 12,
    borderTopWidth: 1,
    borderColor: COLORS.neutral[200],
    paddingTop: 16,
    marginTop: 8,
  },
  modalCancelBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: RADIUS.button,
    borderWidth: 1,
    borderColor: COLORS.neutral[300],
  },
  modalCancelText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.neutral[700],
  },
  modalApplyBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.brand[800],
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: RADIUS.button,
  },
  modalApplyText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: "#ffffff",
  },
});
