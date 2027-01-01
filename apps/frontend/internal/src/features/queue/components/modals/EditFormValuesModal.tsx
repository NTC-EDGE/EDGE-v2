import React, { useState, useEffect } from "react";
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  useWindowDimensions,
} from "react-native";
import { useTheme, COLORS, SPACING, RADIUS, TYPOGRAPHY, Icon, toast, DatePickerInput } from "@edge/ui";
import {
  applicationService,
  formatDisplayScalar,
  isSpreadsheetFieldType,
  isSpreadsheetPayloadString,
  parseApiError,
  parseSectionInstancesSafe,
  unwrapJsonValue,
  useGeographicLocations,
} from "@edge/api";
import { LocationSuggestionInput } from "./LocationSuggestionInput";
import { EvaluatorRepeaterEditor } from "./EvaluatorRepeaterEditor";
import { EvaluatorSpreadsheetEditor } from "./EvaluatorSpreadsheetEditor";
import {
  extractFieldDefaultValueFromRules,
  hydrateRepeaterRowDefaults,
} from "./evaluatorRepeaterUtils";
import {
  isSectionConditionVisibleForPreview,
  isFieldConditionVisibleForPreview,
} from "../../../../shared/formPreview/core/buildDynamicSections";
import { BuildDynamicSectionsOptions } from "../../../../shared/formPreview/core/formPreviewTypes";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

interface ParsedAccessPolicy {
  mode: "client_editable" | "client_readonly" | "evaluator_only" | "readonly_all";
  clientDisabledNotice?: string;
  requiredForEvaluator?: boolean;
}

function parseJsonObj(raw?: string | null): Record<string, unknown> | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function parseAccessPolicy(raw: unknown): ParsedAccessPolicy | undefined {
  if (!isRecord(raw)) return undefined;
  const rawMode = typeof raw["mode"] === "string" ? raw["mode"].trim().toLowerCase() : "";
  if (
    rawMode !== "client_editable" &&
    rawMode !== "client_readonly" &&
    rawMode !== "evaluator_only" &&
    rawMode !== "readonly_all"
  ) {
    return undefined;
  }
  return {
    mode: rawMode,
    clientDisabledNotice:
      typeof raw["clientDisabledNotice"] === "string" ? raw["clientDisabledNotice"] : undefined,
    requiredForEvaluator:
      typeof raw["requiredForEvaluator"] === "boolean" ? raw["requiredForEvaluator"] : undefined,
  };
}

function extractFieldOptionsFromRules(validationRules?: string | null): Array<{ label: string; value: string }> {
  const obj = parseJsonObj(validationRules);
  if (!obj || !Array.isArray(obj["options"])) return [];
  const opts: Array<{ label: string; value: string }> = [];
  for (const item of obj["options"]) {
    if (typeof item === "string" && item.trim().length > 0) {
      opts.push({ label: item.trim(), value: item.trim() });
    } else if (isRecord(item)) {
      const lbl = typeof item["label"] === "string" ? item["label"] : typeof item["value"] === "string" ? item["value"] : "";
      const val = typeof item["value"] === "string" ? item["value"] : lbl;
      if (lbl.length > 0 || val.length > 0) {
        opts.push({ label: lbl || val, value: val || lbl });
      }
    }
  }
  return opts;
}

function isSpreadsheetFormField(field: EditFormFieldItem): boolean {
  if (isSpreadsheetFieldType(field.fieldType)) return true;
  return isSpreadsheetPayloadString(field.value);
}

function isRepeaterFormField(field: EditFormFieldItem): boolean {
  if (isSpreadsheetFormField(field)) return false;
  const fType = (field.fieldType || "").toLowerCase().trim();
  if (fType === "repeater" || fType === "table" || fType === "array") return true;
  const obj = parseJsonObj(field.validationRules);
  if (obj && (Array.isArray(obj["repeaterColumns"]) || Array.isArray(obj["columns"]))) {
    return true;
  }
  const trimmedVal = (field.value || "").trim();
  if (trimmedVal.startsWith("[{") && trimmedVal.endsWith("}]")) {
    return true;
  }
  return false;
}

function parseSectionInstancesEnvelope(raw: string): string[] | null {
  return parseSectionInstancesSafe(raw);
}

function parseMultiChoiceSelection(rawVal: string): string[] {
  const unwrapped = unwrapJsonValue(rawVal);
  if (Array.isArray(unwrapped)) {
    return unwrapped
      .map((item) => formatDisplayScalar(item).trim())
      .filter((s) => s.length > 0);
  }
  return rawVal
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function extractError(err: unknown): string {
  console.error("[EditFormValuesModal] Error:", err);
  return parseApiError(err, "An unexpected error occurred. Please try again.");
}

interface EditFormFieldItem {
  fieldId: string;
  fieldKey?: string;
  fieldLabel: string;
  fieldType?: string;
  validationRules?: string | null;
  visibilityCondition?: string | null;
  repeaterColumns?: unknown[];
  isRequired?: boolean;
  accessPolicy?: ParsedAccessPolicy;
  value: string;
}

function isDateFormField(field: EditFormFieldItem): boolean {
  const fType = (field.fieldType || "").toLowerCase().trim();
  if (fType === "date" || fType === "datepicker" || fType === "datetime") {
    return true;
  }
  const lbl = (field.fieldLabel || "").toLowerCase().trim();
  if (
    lbl.includes("birth") ||
    lbl === "dob" ||
    lbl.includes("date of") ||
    lbl.includes("issue date") ||
    lbl.includes("date issued") ||
    lbl.includes("expiry date") ||
    lbl.includes("expiration date") ||
    lbl.includes("validity date") ||
    lbl.includes("check date") ||
    (/\bdate\b/.test(lbl) && !lbl.includes("update") && !lbl.includes("up to date") && !lbl.includes("candidate"))
  ) {
    return true;
  }
  const val = (field.value || "").trim();
  if (/^\d{4}-\d{2}-\d{2}(T.*)?$/.test(val)) {
    return true;
  }
  return false;
}

function getLocationFieldKind(field: EditFormFieldItem): "province" | "municipality" | "barangay" | null {
  const lbl = (field.fieldLabel || "").toLowerCase().trim();
  if (lbl === "province" || lbl === "province / state" || lbl.endsWith("province")) {
    return "province";
  }
  if (
    lbl === "city" ||
    lbl === "municipality" ||
    lbl === "city / municipality" ||
    lbl === "city/municipality" ||
    lbl === "municipality / city" ||
    lbl.endsWith("city / municipality") ||
    lbl.endsWith("municipality")
  ) {
    return "municipality";
  }
  if (lbl === "barangay" || lbl.endsWith("barangay")) {
    return "barangay";
  }
  return null;
}

interface EditFormSectionItem {
  id?: string;
  title?: string;
  description?: string;
  accessPolicy?: ParsedAccessPolicy;
  fields: EditFormFieldItem[];
}

interface EditFormValuesModalProps {
  visible: boolean;
  onClose: () => void;
  applicationId: string;
  applicantId: string;
  applicantName?: string;
  submissionId?: string | null;
  formSections?: Array<{
    id?: string;
    title?: string;
    description?: string;
    metadataJson?: string | null;
    visibilityCondition?: string | null;
    fields: Array<{
      fieldId?: string;
      fieldKey?: string;
      id?: string;
      label?: string;
      type?: string;
      isRequired?: boolean;
      validationRules?: string | null;
      visibilityCondition?: string | null;
      repeaterColumns?: unknown[];
      value?: string | null;
    }>;
  }>;
  flatFormValues: EditFormFieldItem[];
  serviceTitle?: string | null;
  serviceCode?: string | null;
  selectedVariantName?: string | null;
  selectedVariantId?: string | null;
  secondaryVariantId?: string | null;
  secondaryVariantName?: string | null;
  includeModification?: boolean;
  includeDuplicate?: boolean;
  applicationType?: string | null;
  applicantType?: "individual" | "company" | null;
  onSuccess: () => Promise<void> | void;
}

export function EditFormValuesModal({
  visible,
  onClose,
  applicationId,
  applicantId,
  applicantName,
  submissionId,
  formSections,
  flatFormValues,
  serviceTitle,
  serviceCode,
  selectedVariantName,
  selectedVariantId,
  secondaryVariantId,
  secondaryVariantName,
  includeModification,
  includeDuplicate,
  applicationType,
  applicantType,
  onSuccess,
}: EditFormValuesModalProps) {
  const { colors, isDark } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const isCompactModal = windowWidth < 640;

  // Local state map: fieldId -> current edited value
  const [editedValues, setEditedValues] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Initialize values when opened
  useEffect(() => {
    const initialMap: Record<string, string> = {};

    for (const fv of flatFormValues) {
      if (fv.fieldId) {
        initialMap[fv.fieldId] = fv.value ?? "";
      }
    }

    if (formSections && formSections.length > 0) {
      for (const sec of formSections) {
        for (const f of sec.fields) {
          const fid = f.fieldId || f.id;
          if (!fid) continue;
          const existing = initialMap[fid] !== undefined ? initialMap[fid] : (f.value ?? "");
          const fieldItem: EditFormFieldItem = {
            fieldId: fid,
            fieldLabel: f.label || "",
            fieldType: f.type,
            validationRules: f.validationRules,
            value: existing,
          };
          const isSpreadsheet = isSpreadsheetFormField(fieldItem);
          const isRepeater = isRepeaterFormField(fieldItem);
          if (isSpreadsheet) {
            initialMap[fid] = existing;
          } else if (isRepeater) {
            initialMap[fid] = hydrateRepeaterRowDefaults(existing, f.validationRules);
          } else if (existing.trim().length === 0) {
            const stdVal = extractFieldDefaultValueFromRules(f.validationRules);
            initialMap[fid] = stdVal !== undefined ? stdVal : existing;
          } else if (initialMap[fid] === undefined) {
            initialMap[fid] = existing;
          }
        }
      }
    }

    setEditedValues(initialMap);
    setErrorMessage(null);
  }, [flatFormValues, formSections, visible]);

  const handleFieldChange = (fieldId: string, val: string) => {
    setEditedValues((prev) => ({
      ...prev,
      [fieldId]: val,
    }));
  };

  // Build live visibility-filtered display sections matching the application form schema
  const displaySections: EditFormSectionItem[] = React.useMemo(() => {
    if (formSections && formSections.length > 0) {
      const schemaLabelCounts = new Map<string, number>();
      for (const sec of formSections) {
        for (const f of sec.fields) {
          const lbl = (f.label || "").toLowerCase().trim();
          if (lbl.length > 0) {
            schemaLabelCounts.set(lbl, (schemaLabelCounts.get(lbl) ?? 0) + 1);
          }
        }
      }
      const isUniqueLabel = (lbl: string | undefined): boolean => {
        const norm = (lbl || "").toLowerCase().trim();
        return norm.length > 0 && schemaLabelCounts.get(norm) === 1;
      };

      const liveValuesMap: Record<string, string> = {};
      for (const fv of flatFormValues) {
        const val = editedValues[fv.fieldId] ?? fv.value ?? "";
        if (fv.fieldKey) {
          liveValuesMap[fv.fieldKey] = val;
          liveValuesMap[fv.fieldKey.toLowerCase().trim()] = val;
        }
        if (fv.fieldId) {
          liveValuesMap[fv.fieldId] = val;
          liveValuesMap[fv.fieldId.toLowerCase().trim()] = val;
        }
        if (fv.fieldLabel && isUniqueLabel(fv.fieldLabel)) {
          liveValuesMap[fv.fieldLabel] = val;
          liveValuesMap[fv.fieldLabel.toLowerCase().trim()] = val;
        }
      }
      for (const sec of formSections) {
        for (const f of sec.fields) {
          const fid = f.fieldId || f.id || "";
          const val = (fid ? editedValues[fid] : undefined) ?? f.value ?? "";
          if (typeof f.fieldKey === "string" && f.fieldKey.trim().length > 0) {
            const fKey = f.fieldKey.trim();
            liveValuesMap[fKey] = val;
            liveValuesMap[fKey.toLowerCase()] = val;
          }
          if (fid) {
            liveValuesMap[fid] = val;
            liveValuesMap[fid.toLowerCase().trim()] = val;
          }
          if (f.id) {
            liveValuesMap[f.id] = val;
            liveValuesMap[f.id.toLowerCase().trim()] = val;
          }
          if (f.label && isUniqueLabel(f.label)) {
            liveValuesMap[f.label] = val;
            liveValuesMap[f.label.toLowerCase().trim()] = val;
          }
        }
      }

      const evalOptions: BuildDynamicSectionsOptions = {
        actorRole: "evaluator",
        serviceTitle,
        serviceCode,
        selectedVariantName,
        selectedVariantId,
        secondaryVariantId,
        secondaryVariantName,
        includeModification,
        includeDuplicate,
        applicationType,
        applicantType,
        formValuesMap: liveValuesMap,
      };

      const filtered: EditFormSectionItem[] = [];
      formSections.forEach((sec, idx) => {
        if (!isSectionConditionVisibleForPreview(sec, evalOptions)) {
          return;
        }
        const secMeta = parseJsonObj(sec.metadataJson);
        const firstRules = parseJsonObj(sec.fields?.[0]?.validationRules);
        const secPolicy =
          parseAccessPolicy(secMeta?.["accessPolicy"]) ??
          parseAccessPolicy(firstRules?.["sectionAccessPolicy"]);

        const visibleFields: EditFormFieldItem[] = [];
        sec.fields.forEach((f, fIdx) => {
          if (!isFieldConditionVisibleForPreview(f, evalOptions)) {
            return;
          }
          const fid = f.fieldId || f.id || `field-${idx}-${fIdx}`;
          const rulesObj = parseJsonObj(f.validationRules);
          const fieldPolicy = parseAccessPolicy(rulesObj?.["accessPolicy"]) ?? secPolicy;
          visibleFields.push({
            fieldId: fid,
            fieldLabel: f.label || "Field",
            fieldType: f.type,
            validationRules: f.validationRules,
            visibilityCondition: f.visibilityCondition,
            repeaterColumns: f.repeaterColumns,
            isRequired: f.isRequired,
            accessPolicy: fieldPolicy,
            value: editedValues[fid] ?? f.value ?? "",
          });
        });

        if (visibleFields.length > 0) {
          filtered.push({
            id: sec.id || `sec-${idx}`,
            title: sec.title || `Section ${idx + 1}`,
            description: sec.description,
            accessPolicy: secPolicy,
            fields: visibleFields,
          });
        }
      });

      return filtered;
    }

    // Fallback if no schema sections: group all flatFormValues
    return [
      {
        id: "default-section",
        title: "Service Form Specifications",
        fields: flatFormValues.map((fv) => ({
          fieldId: fv.fieldId,
          fieldLabel: fv.fieldLabel,
          value: editedValues[fv.fieldId] ?? fv.value ?? "",
        })),
      },
    ];
  }, [
    formSections,
    flatFormValues,
    editedValues,
    serviceTitle,
    serviceCode,
    selectedVariantName,
    selectedVariantId,
    secondaryVariantId,
    secondaryVariantName,
    includeModification,
    includeDuplicate,
    applicationType,
    applicantType,
  ]);

  const activeGeoContext = React.useMemo(() => {
    let provinceName = "";
    let municipalityName = "";
    let provinceFieldId = "";
    let municipalityFieldId = "";
    let barangayFieldId = "";

    for (const sec of displaySections) {
      for (const f of sec.fields) {
        const kind = getLocationFieldKind(f);
        const val = (editedValues[f.fieldId] ?? f.value ?? "").trim();
        if (kind === "province") {
          provinceFieldId = f.fieldId;
          if (val) provinceName = val;
        } else if (kind === "municipality") {
          municipalityFieldId = f.fieldId;
          if (val) municipalityName = val;
        } else if (kind === "barangay") {
          barangayFieldId = f.fieldId;
        }
      }
    }

    return {
      provinceName,
      municipalityName,
      provinceFieldId,
      municipalityFieldId,
      barangayFieldId,
    };
  }, [displaySections, editedValues]);

  const {
    provinces,
    municipalities,
    barangays,
    resolvedMunicipalityId,
    loadingProvinces,
    loadingMunicipalities,
    loadingBarangays,
  } = useGeographicLocations({
    provinceName: activeGeoContext.provinceName,
    municipalityName: activeGeoContext.municipalityName,
  });

  const provinceOptions = React.useMemo(
    () =>
      provinces.map((p) => ({
        id: p.id,
        name: p.name,
        subtitle: p.region?.code || p.region?.name,
      })),
    [provinces]
  );

  const municipalityOptions = React.useMemo(
    () =>
      municipalities.map((m) => ({
        id: m.id,
        name: m.name,
        subtitle: m.province?.name,
      })),
    [municipalities]
  );

  const barangayOptions = React.useMemo(
    () =>
      barangays.map((b) => ({
        id: b.id,
        name: b.name,
      })),
    [barangays]
  );

  const handleSave = async () => {
    setIsSaving(true);
    setErrorMessage(null);

    // Build fields array for backend
    const updatedFields: Array<{ fieldId: string; fieldLabel: string; value: string }> = [];

    for (const sec of displaySections) {
      for (const f of sec.fields) {
        const currentVal = editedValues[f.fieldId] ?? f.value ?? "";
        updatedFields.push({
          fieldId: f.fieldId,
          fieldLabel: f.fieldLabel,
          value: currentVal,
        });
      }
    }

    try {
      const [, err] = await applicationService.adminUpdateFormValues(
        applicationId,
        applicantId,
        updatedFields,
        submissionId ? submissionId : undefined
      );

      if (err !== null) {
        setErrorMessage(extractError(err));
        return;
      }

      toast.success("Form Values Updated");
      await onSuccess();
      onClose();
    } catch (e: unknown) {
      setErrorMessage(extractError(e));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={[modalStyles.overlay, isCompactModal && { padding: 8 }]}>
        <View
          style={[
            modalStyles.container,
            {
              backgroundColor: isDark ? colors.neutral[900] : COLORS.neutral.white,
              borderColor: isDark ? colors.neutral[700] : colors.neutral[200],
            },
          ]}
        >
          {/* Header */}
          <View
            style={[
              modalStyles.header,
              { borderBottomColor: isDark ? colors.neutral[800] : colors.neutral[200] },
            ]}
          >
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={modalStyles.titleRow}>
                <Icon name="sliders" size={18} color="#1D4ED8" />
                <Text
                  style={[
                    modalStyles.title,
                    { color: isDark ? colors.neutral[100] : colors.neutral[900] },
                  ]}
                >
                  Edit Technical Specifications & Form Fields
                </Text>
              </View>
              <Text
                style={[
                  modalStyles.subtitle,
                  { color: isDark ? colors.neutral[400] : colors.neutral[500] },
                ]}
              >
                Evaluator corrections for {applicantName || "Application Submission"}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={modalStyles.closeBtn} disabled={isSaving}>
              <Icon name="x" size={18} color={isDark ? colors.neutral[400] : colors.neutral[500]} />
            </TouchableOpacity>
          </View>

          {/* Error Banner */}
          {errorMessage && (
            <View style={modalStyles.errorBanner}>
              <Icon name="alert-circle" size={16} color="#DC2626" />
              <Text style={modalStyles.errorText}>{errorMessage}</Text>
            </View>
          )}

          {/* Form Fields Scroll */}
          <ScrollView
            style={modalStyles.scrollBody}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {displaySections.map((sec, secIdx) => (
              <View key={sec.id || `sec-${secIdx}`} style={modalStyles.sectionBlock}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
                  <Text
                    style={[
                      modalStyles.sectionHeader,
                      { color: isDark ? colors.brand[400] : colors.brand[700] },
                    ]}
                  >
                    {sec.title}
                  </Text>
                  {sec.accessPolicy?.mode === "evaluator_only" && (
                    <View style={{ backgroundColor: "#F3E8FF", borderColor: "#D8B4FE", borderWidth: 1, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2 }}>
                      <Text style={{ fontSize: 10, fontWeight: "700", color: "#6B21A8" }}>EVALUATOR ONLY SECTION</Text>
                    </View>
                  )}
                  {sec.accessPolicy?.mode === "client_readonly" && (
                    <View style={{ backgroundColor: "#EFF6FF", borderColor: "#BFDBFE", borderWidth: 1, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2 }}>
                      <Text style={{ fontSize: 10, fontWeight: "700", color: "#1D4ED8" }}>OFFICIAL USE · EVALUATOR EDITABLE</Text>
                    </View>
                  )}
                </View>
                {sec.description ? (
                  <Text
                    style={[
                      modalStyles.sectionDesc,
                      { color: isDark ? colors.neutral[400] : colors.neutral[500] },
                    ]}
                  >
                    {sec.description}
                  </Text>
                ) : null}

                <View style={{ gap: 12, marginTop: 8 }}>
                  {sec.fields.map((f, fIdx) => {
                    const currentVal = editedValues[f.fieldId] ?? f.value ?? "";
                    const fTypeLower = (f.fieldType || "").toLowerCase().trim();
                    const isSpreadsheet = isSpreadsheetFormField({ ...f, value: currentVal });
                    const isRepeater = !isSpreadsheet && isRepeaterFormField({ ...f, value: currentVal });
                    const isTabular = isSpreadsheet || isRepeater;
                    const sectionInstances = !isSpreadsheet ? parseSectionInstancesEnvelope(currentVal) : null;
                    const isReadOnlyAll = f.accessPolicy?.mode === "readonly_all";
                    const isEvalManaged =
                      f.accessPolicy?.mode === "client_readonly" ||
                      f.accessPolicy?.mode === "evaluator_only";
                    const isEvalActionNeeded =
                      Boolean(f.accessPolicy?.requiredForEvaluator) && currentVal.trim().length === 0;
                    const choiceOptions = !isTabular ? extractFieldOptionsFromRules(f.validationRules) : [];
                    const isSingleChoice =
                      (fTypeLower === "select" || fTypeLower === "dropdown" || fTypeLower === "radio") &&
                      choiceOptions.length > 0;
                    const isMultiCheckbox = fTypeLower === "checkbox" && choiceOptions.length > 0;
                    const locationKind = !isTabular && !isSingleChoice && !isMultiCheckbox ? getLocationFieldKind(f) : null;
                    const isDate = !isTabular && !isSingleChoice && !isMultiCheckbox && !locationKind && isDateFormField({ ...f, value: currentVal });
                    const isLongText =
                      !isTabular &&
                      !locationKind &&
                      !isDate &&
                      (fTypeLower === "textarea" || currentVal.length > 50 || currentVal.includes("\n"));

                    return (
                      <View
                        key={f.fieldId}
                        style={[
                          modalStyles.fieldGroup,
                          locationKind ? { zIndex: 100 - fIdx } : undefined,
                        ]}
                      >
                        {!isTabular && (
                          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
                            <Text
                              style={[
                                modalStyles.fieldLabel,
                                { color: isDark ? colors.neutral[300] : colors.neutral[700] },
                              ]}
                            >
                              {f.fieldLabel}
                              {f.accessPolicy?.requiredForEvaluator ? " *" : ""}
                            </Text>
                            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                              {f.accessPolicy?.mode === "evaluator_only" && (
                                <View style={{ backgroundColor: "#F3E8FF", borderColor: "#D8B4FE", borderWidth: 1, borderRadius: 4, paddingHorizontal: 6, paddingVertical: 1 }}>
                                  <Text style={{ fontSize: 9.5, fontWeight: "700", color: "#6B21A8" }}>Evaluator Only</Text>
                                </View>
                              )}
                              {f.accessPolicy?.mode === "client_readonly" && (
                                <View style={{ backgroundColor: "#EFF6FF", borderColor: "#BFDBFE", borderWidth: 1, borderRadius: 4, paddingHorizontal: 6, paddingVertical: 1 }}>
                                  <Text style={{ fontSize: 9.5, fontWeight: "700", color: "#1D4ED8" }}>Client Locked · Evaluator</Text>
                                </View>
                              )}
                              {isEvalActionNeeded && (
                                <View style={{ backgroundColor: "#FEF3C7", borderColor: "#FCD34D", borderWidth: 1, borderRadius: 4, paddingHorizontal: 6, paddingVertical: 1 }}>
                                  <Text style={{ fontSize: 9.5, fontWeight: "700", color: "#92400E" }}>Action Needed</Text>
                                </View>
                              )}
                            </View>
                          </View>
                        )}
                        {sectionInstances !== null ? (
                          <View style={{ gap: 8 }}>
                            {sectionInstances.map((instVal, instIdx) => (
                              <View
                                key={`${f.fieldId}-inst-${instIdx}`}
                                style={{
                                  padding: 10,
                                  borderRadius: 8,
                                  borderWidth: 1,
                                  borderColor: isDark ? colors.neutral[700] : colors.neutral[300],
                                  backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50],
                                  gap: 6,
                                }}
                              >
                                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                                  <Text style={{ fontSize: 11, fontWeight: "700", color: isDark ? colors.neutral[300] : colors.neutral[600] }}>
                                    Section Entry #{instIdx + 1}
                                  </Text>
                                  {!isReadOnlyAll && sectionInstances.length > 1 && (
                                    <TouchableOpacity
                                      onPress={() => {
                                        const nextArr = sectionInstances.filter((_, idx) => idx !== instIdx);
                                        handleFieldChange(f.fieldId, JSON.stringify({ __sectionInstances: nextArr }));
                                      }}
                                    >
                                      <Text style={{ fontSize: 11, fontWeight: "600", color: "#DC2626" }}>Remove</Text>
                                    </TouchableOpacity>
                                  )}
                                </View>
                                <TextInput
                                  editable={!isReadOnlyAll}
                                  value={instVal}
                                  onChangeText={(txt) => {
                                    const nextArr = sectionInstances.map((v, idx) => (idx === instIdx ? txt : v));
                                    handleFieldChange(f.fieldId, JSON.stringify({ __sectionInstances: nextArr }));
                                  }}
                                  placeholder={`Enter ${f.fieldLabel} for Entry #${instIdx + 1}...`}
                                  placeholderTextColor={isDark ? colors.neutral[500] : colors.neutral[400]}
                                  style={[
                                    modalStyles.input,
                                    {
                                      color: isDark ? colors.neutral[100] : colors.neutral[900],
                                      backgroundColor: isDark ? colors.neutral[800] : "#FFFFFF",
                                      borderColor: isDark ? colors.neutral[700] : colors.neutral[300],
                                    },
                                  ]}
                                />
                              </View>
                            ))}
                            {!isReadOnlyAll && (
                              <TouchableOpacity
                                onPress={() => {
                                  const nextArr = [...sectionInstances, ""];
                                  handleFieldChange(f.fieldId, JSON.stringify({ __sectionInstances: nextArr }));
                                }}
                                style={{
                                  alignSelf: "flex-start",
                                  paddingHorizontal: 10,
                                  paddingVertical: 5,
                                  borderRadius: 6,
                                  backgroundColor: "#ECFDF5",
                                  borderWidth: 1,
                                  borderColor: "#A7F3D0",
                                }}
                              >
                                <Text style={{ fontSize: 11, fontWeight: "700", color: "#047857" }}>
                                  + Add Section Entry
                                </Text>
                              </TouchableOpacity>
                            )}
                          </View>
                        ) : isSpreadsheet ? (
                          <EvaluatorSpreadsheetEditor
                            fieldLabel={f.fieldLabel}
                            isRequired={Boolean(f.isRequired || f.accessPolicy?.requiredForEvaluator)}
                            value={currentVal}
                            validationRules={f.validationRules}
                            directColumns={f.repeaterColumns}
                            accessPolicyMode={f.accessPolicy?.mode}
                            isActionNeeded={isEvalActionNeeded}
                            disabled={isReadOnlyAll}
                            onChange={(nextJson) => handleFieldChange(f.fieldId, nextJson)}
                          />
                        ) : isRepeater ? (
                          <EvaluatorRepeaterEditor
                            fieldLabel={f.fieldLabel}
                            isRequired={Boolean(f.isRequired || f.accessPolicy?.requiredForEvaluator)}
                            value={currentVal}
                            validationRules={f.validationRules}
                            directColumns={f.repeaterColumns}
                            accessPolicyMode={f.accessPolicy?.mode}
                            isActionNeeded={isEvalActionNeeded}
                            disabled={isReadOnlyAll}
                            onChange={(nextJson) => handleFieldChange(f.fieldId, nextJson)}
                          />
                        ) : isSingleChoice ? (
                          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                            {choiceOptions.map((opt) => {
                              const selected = currentVal.trim().toLowerCase() === opt.value.trim().toLowerCase();
                              return (
                                <TouchableOpacity
                                  key={opt.value}
                                  disabled={isReadOnlyAll}
                                  onPress={() => handleFieldChange(f.fieldId, opt.value)}
                                  style={{
                                    paddingHorizontal: 10,
                                    paddingVertical: 6,
                                    borderRadius: 8,
                                    borderWidth: 1,
                                    borderColor: selected ? "#1D4ED8" : isDark ? colors.neutral[700] : colors.neutral[300],
                                    backgroundColor: selected ? "#EFF6FF" : isDark ? colors.neutral[800] : colors.neutral[50],
                                    opacity: isReadOnlyAll ? 0.6 : 1,
                                  }}
                                >
                                  <Text style={{ fontSize: 12, fontWeight: selected ? "700" : "500", color: selected ? "#1D4ED8" : isDark ? colors.neutral[200] : colors.neutral[800] }}>
                                    {opt.label}
                                  </Text>
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                        ) : isMultiCheckbox ? (
                          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                            {choiceOptions.map((opt) => {
                              const selectedList = parseMultiChoiceSelection(currentVal);
                              const isChecked = selectedList.some(
                                (s) => s.toLowerCase() === opt.value.trim().toLowerCase()
                              );
                              const toggleChoice = () => {
                                const next = isChecked
                                  ? selectedList.filter((s) => s.toLowerCase() !== opt.value.trim().toLowerCase())
                                  : [...selectedList, opt.value];
                                handleFieldChange(f.fieldId, next.join(", "));
                              };
                              return (
                                <TouchableOpacity
                                  key={opt.value}
                                  disabled={isReadOnlyAll}
                                  onPress={toggleChoice}
                                  style={{
                                    paddingHorizontal: 10,
                                    paddingVertical: 6,
                                    borderRadius: 8,
                                    borderWidth: 1,
                                    borderColor: isChecked ? "#1D4ED8" : isDark ? colors.neutral[700] : colors.neutral[300],
                                    backgroundColor: isChecked ? "#EFF6FF" : isDark ? colors.neutral[800] : colors.neutral[50],
                                    opacity: isReadOnlyAll ? 0.6 : 1,
                                  }}
                                >
                                  <Text style={{ fontSize: 12, fontWeight: isChecked ? "700" : "500", color: isChecked ? "#1D4ED8" : isDark ? colors.neutral[200] : colors.neutral[800] }}>
                                    {isChecked ? "☑ " : "☐ "}
                                    {opt.label}
                                  </Text>
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                        ) : locationKind === "province" ? (
                          <LocationSuggestionInput
                            value={currentVal}
                            onChangeText={(text) => handleFieldChange(f.fieldId, text)}
                            onSelectOption={(opt) => {
                              handleFieldChange(f.fieldId, opt.name);
                            }}
                            options={provinceOptions}
                            loading={loadingProvinces}
                            placeholder="Select or type province"
                            emptyHint="No matching province found"
                          />
                        ) : locationKind === "municipality" ? (
                          <LocationSuggestionInput
                            value={currentVal}
                            onChangeText={(text) => handleFieldChange(f.fieldId, text)}
                            onSelectOption={(opt) => {
                              handleFieldChange(f.fieldId, opt.name);
                              const matchedMuni = municipalities.find((m) => m.id === opt.id);
                              if (matchedMuni?.province?.name && activeGeoContext.provinceFieldId) {
                                handleFieldChange(activeGeoContext.provinceFieldId, matchedMuni.province.name);
                              }
                            }}
                            options={municipalityOptions}
                            loading={loadingMunicipalities}
                            placeholder="Select or type city / municipality"
                            emptyHint="No matching city / municipality found"
                          />
                        ) : locationKind === "barangay" ? (
                          <LocationSuggestionInput
                            value={currentVal}
                            onChangeText={(text) => handleFieldChange(f.fieldId, text)}
                            onSelectOption={(opt) => {
                              handleFieldChange(f.fieldId, opt.name);
                            }}
                            options={barangayOptions}
                            loading={loadingBarangays}
                            placeholder="Select or type barangay"
                            emptyHint={
                              !resolvedMunicipalityId
                                ? "Select a valid City / Municipality first to load barangays"
                                : "No matching barangay found"
                            }
                          />
                        ) : isDate ? (
                          <DatePickerInput
                            value={currentVal}
                            onChangeText={(text) => handleFieldChange(f.fieldId, text)}
                            placeholder="YYYY-MM-DD"
                          />
                        ) : (
                          <TextInput
                            style={[
                              modalStyles.input,
                              isLongText && modalStyles.textArea,
                              {
                                backgroundColor: isReadOnlyAll
                                  ? isDark ? colors.neutral[800] : "#F1F5F9"
                                  : isDark ? colors.neutral[800] : colors.neutral[50],
                                color: isDark ? colors.neutral[100] : colors.neutral[900],
                                borderColor: isEvalManaged
                                  ? "#6366F1"
                                  : isDark ? colors.neutral[700] : colors.neutral[300],
                              },
                            ]}
                            value={currentVal}
                            editable={!isReadOnlyAll}
                            onChangeText={(text) => handleFieldChange(f.fieldId, text)}
                            placeholder={`Enter ${f.fieldLabel.toLowerCase()}`}
                            placeholderTextColor="#94A3B8"
                            multiline={isLongText}
                          />
                        )}
                      </View>
                    );
                  })}
                </View>
              </View>
            ))}

            <View style={{ height: 24 }} />
          </ScrollView>

          {/* Footer Actions */}
          <View
            style={[
              modalStyles.footer,
              { borderTopColor: isDark ? colors.neutral[800] : colors.neutral[200] },
            ]}
          >
            <TouchableOpacity
              onPress={onClose}
              style={[modalStyles.btnCancel, { borderColor: isDark ? colors.neutral[700] : colors.neutral[300] }]}
              disabled={isSaving}
            >
              <Text
                style={[
                  modalStyles.btnCancelText,
                  { color: isDark ? colors.neutral[300] : colors.neutral[700] },
                ]}
              >
                Cancel
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleSave}
              style={[modalStyles.btnSave, isSaving && { opacity: 0.7 }]}
              disabled={isSaving}
            >
              {isSaving ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Icon name="check" size={16} color="#FFFFFF" />
              )}
              <Text style={modalStyles.btnSaveText}>
                {isSaving ? "Saving Field Values..." : "Save Field Values"}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const modalStyles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.55)",
    justifyContent: "center",
    alignItems: "center",
    padding: 16,
  },
  container: {
    width: "100%",
    maxWidth: 960,
    maxHeight: "92%",
    borderRadius: RADIUS.dialog,
    borderWidth: 1,
    overflow: "hidden",
    display: "flex",
    flexDirection: "column",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  title: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 17,
    fontWeight: "700",
    flexShrink: 1,
  },
  subtitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    marginTop: 2,
  },
  closeBtn: {
    padding: 6,
    borderRadius: 6,
  },
  errorBanner: {
    backgroundColor: "#FEE2E2",
    borderColor: "#FCA5A5",
    borderWidth: 1,
    marginHorizontal: 20,
    marginTop: 12,
    padding: 10,
    borderRadius: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  errorText: {
    color: "#B91C1C",
    fontSize: 12,
    fontWeight: "600",
    flex: 1,
  },
  scrollBody: {
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  sectionBlock: {
    marginBottom: 20,
  },
  sectionHeader: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 0.3,
    textTransform: "uppercase",
  },
  sectionDesc: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    marginTop: 2,
    marginBottom: 6,
  },
  fieldGroup: {
    marginBottom: 8,
  },
  fieldLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: "600",
    marginBottom: 4,
  },
  input: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
  },
  textArea: {
    minHeight: 64,
    textAlignVertical: "top",
  },
  footer: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "flex-end",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderTopWidth: 1,
    gap: 8,
  },
  btnCancel: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  btnCancelText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: "600",
  },
  btnSave: {
    backgroundColor: "#1D4ED8",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 8,
  },
  btnSaveText: {
    color: "#FFFFFF",
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: "700",
  },
});
