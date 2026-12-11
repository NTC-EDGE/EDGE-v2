import React, { useState, useMemo } from "react";
import { View, Text, TouchableOpacity, Alert, Platform, ActivityIndicator, useWindowDimensions, ScrollView } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { Icon, COLORS, TYPOGRAPHY } from "@edge/ui";
import { Select } from "../../../../shared/components/Select";
import { ValidatedInput } from "../../../../shared/components/ValidatedInput";
import { useGeographicLocations } from "../../../../shared/hooks/useGeographicLocations";
import { NTCService } from "../../data/servicesData";
import {
  GeneralApplicantData,
  ServiceRequirementItem,
  isRequirementMandatory,
} from "../hooks/useGeneralServiceWizard";
import { isServiceVariantIndividual } from "../helpers/applicantDisplayHelper";
import {
  formatCombinationLabel,
  resolveArtaProcessingTier,
  resolveCombinationCapabilities,
} from "../helpers/combinationApplicationHelper";
import {
  getSpreadsheetTemplateForService,
  downloadTemplateFile,
  readPickedSpreadsheetText,
  parseSpreadsheetContent,
  CsvParseResult,
  BulkImportConfirmModal,
  BulkImportMode,
  hasManualApplicantEntries,
  getManualEntriesCount,
} from "../spreadsheet";
import { useServiceForm } from "../hooks/useServiceForm";
import { FormEvaluationContext } from "../../../../shared/components/dynamic-form/dynamicFormUtils";

export interface ServiceVariantItem {
  id: string;
  name?: string;
  type?: string;
  description?: string;
  [key: string]: unknown;
}

export interface ServiceVariantElementItem {
  id: string;
  code?: string;
  description?: string;
  [key: string]: unknown;
}

interface GeneralFilingModeStepProps {
  service: NTCService;
  variants?: ServiceVariantItem[];
  variantElements?: ServiceVariantElementItem[];
  variantRequirements?: Array<ServiceRequirementItem | string>;
  allowCombinationApplications?: boolean;
  selectedVariantId?: string;
  onSelectVariant?: (variantId: string, variantName: string) => void;
  selectedElementId?: string;
  onSelectElement?: (elementId: string, elementTitle: string) => void;
  applicantType?: "individual" | "company";
  onApplicantTypeChange?: (type: "individual" | "company") => void;
  companyName?: string;
  onCompanyNameChange?: (name: string) => void;
  dtiSecRegistration?: string;
  onDtiSecRegistrationChange?: (val: string) => void;
  representativeName?: string;
  onRepresentativeNameChange?: (val: string) => void;
  representativePosition?: string;
  onRepresentativePositionChange?: (val: string) => void;
  companyContactNo?: string;
  onCompanyContactNoChange?: (val: string) => void;
  activeApplicant?: GeneralApplicantData;
  updateActiveApplicant?: (
    fields: Partial<GeneralApplicantData> | ((prev: GeneralApplicantData) => Partial<GeneralApplicantData>)
  ) => void;
  appMode: "SINGLE" | "BULK" | "";
  onAppModeChange: (mode: "SINGLE" | "BULK") => void;
  bulkMethod?: "MANUAL" | "EXCEL";
  setBulkMethod?: (method: "MANUAL" | "EXCEL") => void;
  isFileUploaded?: boolean;
  setIsFileUploaded?: (val: boolean) => void;
  uploadedFileName?: string;
  setUploadedFileName?: (name: string) => void;
  applicants?: GeneralApplicantData[];
  onApplicantsImported?: (applicants: GeneralApplicantData[], mode?: BulkImportMode) => void;
  errors?: Record<string, string>;
}

const SUFFIX_OPTIONS = [
  { label: "None", value: "" },
  { label: "Jr.", value: "Jr." },
  { label: "Sr.", value: "Sr." },
  { label: "II", value: "II" },
  { label: "III", value: "III" },
  { label: "IV", value: "IV" },
  { label: "V", value: "V" },
];

const safeUpper = (str?: unknown): string => {
  if (typeof str === "string") return str.toUpperCase();
  if (str !== null && str !== undefined && typeof (str as { toString: () => string }).toString === "function") {
    return (str as { toString: () => string }).toString().toUpperCase();
  }
  return "";
};

export function GeneralFilingModeStep({
  service,
  variants = [],
  variantElements = [],
  variantRequirements = [],
  allowCombinationApplications = false,
  selectedVariantId = "",
  onSelectVariant,
  selectedElementId = "",
  onSelectElement,
  applicantType = "individual",
  onApplicantTypeChange,
  companyName = "",
  onCompanyNameChange,
  dtiSecRegistration = "",
  onDtiSecRegistrationChange,
  representativeName = "",
  onRepresentativeNameChange,
  representativePosition = "",
  onRepresentativePositionChange,
  companyContactNo = "",
  onCompanyContactNoChange,
  activeApplicant,
  updateActiveApplicant,
  appMode,
  onAppModeChange,
  isFileUploaded,
  setIsFileUploaded,
  uploadedFileName,
  setUploadedFileName,
  applicants = [],
  onApplicantsImported,
  errors = {},
}: GeneralFilingModeStepProps) {
  const { width } = useWindowDimensions();
  const isMobile = width < 640;
  const [loading, setLoading] = useState(false);
  const [showCombinationInfo, setShowCombinationInfo] = useState(false);
  const [pendingImportResult, setPendingImportResult] = useState<CsvParseResult | null>(null);
  const [localSelectedClassId, setLocalSelectedClassId] = useState<string>("");
  const [selectedGeoRegionId, setSelectedGeoRegionId] = useState<string>("");
  const [selectedGeoProvinceId, setSelectedGeoProvinceId] = useState<string>("");
  const [selectedGeoMunicipalityId, setSelectedGeoMunicipalityId] = useState<string>("");

  const {
    regions,
    provinces,
    municipalities,
    barangays,
    loadingRegions,
    loadingProvinces,
    loadingMunicipalities,
    loadingBarangays,
  } = useGeographicLocations(selectedGeoRegionId, selectedGeoProvinceId, selectedGeoMunicipalityId);

  const serviceTitle = safeUpper(service?.title || "");

  const isCompanyCertService =
    serviceTitle.includes("TVRO") ||
    serviceTitle.includes("CATV") ||
    serviceTitle.includes("VALUE-ADDED") ||
    serviceTitle.includes("VAS") ||
    serviceTitle.includes("RFID") ||
    serviceTitle.includes("SRD") ||
    serviceTitle.includes("WDN") ||
    serviceTitle.includes("CPE") ||
    serviceTitle.includes("ACCREDITATION") ||
    serviceTitle.includes("COMMERCIAL") ||
    serviceTitle.includes("CLUB") ||
    (service?.id !== undefined && (
      service.id.toLowerCase().includes("119") ||
      service.id.toLowerCase().includes("120") ||
      service.id.toLowerCase().includes("122") ||
      service.id.toLowerCase().includes("ntc_1_19") ||
      service.id.toLowerCase().includes("ntc_1_20") ||
      service.id.toLowerCase().includes("ntc_1_22")
    ));

  const currentVariant = variants.find(
    (v) => String(v.id) === String(selectedVariantId || activeApplicant?.selectedVariantId)
  );
  const isIndividualVariant = isServiceVariantIndividual(
    service,
    variants,
    selectedVariantId || activeApplicant?.selectedVariantId,
    currentVariant?.name || currentVariant?.description || activeApplicant?.selectedVariantName
  );
  const isMandatoryCompanyService = false;

  React.useEffect(() => {
    if (!appMode) {
      onAppModeChange("SINGLE");
    }
  }, [appMode, onAppModeChange]);

  const selectedClassId = selectedElementId || localSelectedClassId;

  const { form } = useServiceForm(service?.id, selectedVariantId);

  const evaluationContext = useMemo<FormEvaluationContext>(() => {
    const selectedElement = variantElements.find((e) => String(e.id) === String(selectedClassId));
    const effectiveVariantName =
      currentVariant?.name ||
      (currentVariant?.description && currentVariant?.type
        ? `${currentVariant.description} (${currentVariant.type})`
        : currentVariant?.description ||
          currentVariant?.type ||
          activeApplicant?.selectedVariantName ||
          form?.serviceVariantName ||
          service?.title);

    return {
      serviceCategory: service?.category,
      serviceTitle: service?.title,
      serviceName: form?.serviceName || service?.title,
      serviceCode: form?.serviceCode || service?.code,
      applicationType: currentVariant?.type
        ? String(currentVariant.type)
        : effectiveVariantName,
      variantId: selectedVariantId || activeApplicant?.selectedVariantId || form?.serviceVariantId,
      variantName: effectiveVariantName,
      variantDescription:
        currentVariant?.description || effectiveVariantName || form?.serviceVariantName,
      variantType: currentVariant?.type ? String(currentVariant.type) : undefined,
      applicantType: isIndividualVariant ? "individual" : "company",
      elementCodes: selectedElement?.code ? [selectedElement.code] : undefined,
      elementNames: selectedElement?.description
        ? [selectedElement.description]
        : activeApplicant?.selectedElementTitle
          ? [activeApplicant.selectedElementTitle]
          : undefined,
    };
  }, [
    selectedVariantId,
    activeApplicant,
    currentVariant,
    variantElements,
    selectedClassId,
    isIndividualVariant,
    form,
    service,
  ]);

  const templateConfig = useMemo(
    () => getSpreadsheetTemplateForService(service, form, evaluationContext),
    [service, form, evaluationContext]
  );

  const displayVariants: ServiceVariantItem[] =
    variants.length > 0
      ? variants
      : serviceTitle.includes("EXAM") || serviceTitle.includes("ADMISSION SLIP") || serviceTitle.includes("OPERATOR")
      ? [
          {
            id: "v-exam-new",
            name: `${service?.title || "Admission Slip for Radio Operator Examination"} (NEW)`,
            type: "New",
            description: "First-time examination filing for Radio Operator License / Admission Slip.",
            isIndividual: true,
          },
          {
            id: "v-exam-retake",
            name: `${service?.title || "Admission Slip for Radio Operator Examination"} (RETAKE)`,
            type: "Retake",
            description: "Re-examination / retake filing for previously unpassed radio elements.",
            isIndividual: true,
          },
          {
            id: "v-exam-special",
            name: `${service?.title || "Admission Slip for Radio Operator Examination"} (SPECIAL EXAM)`,
            type: "Special Exam",
            description: "Special radio operator examination schedule request.",
            isIndividual: true,
          },
        ]
      : serviceTitle.includes("AMATEUR") || serviceTitle.includes("LICENSE")
      ? [
          {
            id: "v-new-1",
            name: "Amateur Radio Station License (NEW)",
            type: "New",
            description: "For first-time applicants of Class A, B, C, or D Amateur Radio Station Licenses.",
            isIndividual: true,
          },
          {
            id: "v-ren-2",
            name: "Amateur Radio Station License (RENEWAL)",
            type: "Renewal",
            description: "For renewing an active or expiring Amateur Radio Station License.",
            isIndividual: true,
          },
          {
            id: "v-mod-3",
            name: "Amateur Radio Station License (MODIFICATION)",
            type: "Modification",
            description: "For amending station details, equipment changes, location moves, or class upgrades.",
            isIndividual: true,
          },
          {
            id: "v-life-4",
            name: "Lifetime Amateur Radio Station License for Class A",
            type: "Lifetime",
            description: "For Class A Radio Amateurs at least 60 years old with 15+ consecutive years of service.",
            isIndividual: true,
          },
          {
            id: "v-club-new",
            name: "Amateur Club Radio Station License (NEW)",
            type: "New",
            description: "For registered amateur radio clubs or associations applying for a club radio station license.",
            isIndividual: false,
          },
          {
            id: "v-club-ren",
            name: "Amateur Club Radio Station License (RENEWAL)",
            type: "Renewal",
            description: "For renewing an active amateur radio club radio station license.",
            isIndividual: false,
          },
          {
            id: "v-club-mod",
            name: "Amateur Club Radio Station License (MODIFICATION)",
            type: "Modification",
            description: "For modifying an existing amateur radio club station license.",
            isIndividual: false,
          },
        ]
      : serviceTitle.includes("VALUE-ADDED") || serviceTitle.includes("VAS") || serviceTitle.includes("NTC 1-20") || serviceTitle.includes("NTC_1_20")
      ? [
          {
            id: "v-vas-renewal",
            name: "Certificate of Registration as a Value-Added Service (VAS) Provider (RENEWAL)",
            type: "Renewal",
            description: "Renewal of Certificate of Registration as a Value-Added Service (VAS) Provider",
          },
        ]
      : [
          {
            id: "v-gen-new",
            name: `${service?.title || "Application"} (NEW)`,
            type: "New",
            description: "New filing / first-time issuance of permit or license.",
          },
          {
            id: "v-gen-ren",
            name: `${service?.title || "Application"} (RENEWAL)`,
            type: "Renewal",
            description: "Renewal of existing active or expired permit or license.",
          },
          {
            id: "v-gen-mod",
            name: `${service?.title || "Application"} (MODIFICATION)`,
            type: "Modification",
            description: "Modification or amendment of permit/license details.",
          },
        ];

  const activeVariantId = selectedVariantId || (displayVariants[0] ? displayVariants[0].id : "");
  const activeVariant = displayVariants.find((v) => v.id === activeVariantId) || displayVariants[0] || {
    id: "v-default",
    name: service?.title || "Standard Application",
    type: "New",
    description: "Standard filing concern",
  };

  const formatVariantLabel = (v: { description?: string; type?: string; name?: string } | null | undefined): string => {
    if (!v) return "Application Variant";

    const cleanStr = (s: string) =>
      s.replace(/\s*\(\s*N\/?A\s*\)/gi, "")
       .replace(/\bN\/?A\b/gi, "")
       .trim();

    const desc = v.description && typeof v.description === "string" ? v.description.trim() : "";
    const typeStr =
      v.type &&
      typeof v.type === "string" &&
      v.type.toUpperCase() !== "NA" &&
      v.type.toUpperCase() !== "N/A"
        ? safeUpper(v.type)
        : "";

    let rawLabel = "";
    if (desc.length > 0 && typeStr.length > 0) {
      if (desc.toUpperCase().includes(`(${typeStr})`)) {
        rawLabel = desc;
      } else {
        rawLabel = `${desc} (${typeStr})`;
      }
    } else if (desc.length > 0) {
      rawLabel = desc;
    } else if (typeStr.length > 0) {
      rawLabel = `${service?.title || "Application"} (${typeStr})`;
    } else if (v.name && typeof v.name === "string" && v.name.trim().length > 0) {
      rawLabel = v.name;
    } else {
      rawLabel = service?.title || "Application Variant";
    }

    return cleanStr(rawLabel);
  };

  const variantDropdownOptions = displayVariants.map((v) => ({
    label: formatVariantLabel(v),
    value: v.id,
  }));

  const handleVariantDropdownChange = (val: string) => {
    const matched = displayVariants.find((v) => v.id === val);
    if (matched && onSelectVariant) {
      onSelectVariant(matched.id, formatVariantLabel(matched));
    }
    if (updateActiveApplicant) {
      updateActiveApplicant({
        secondaryServiceVariantId: undefined,
        secondaryServiceVariantName: undefined,
        includeModification: false,
        includeDuplicate: false,
      });
    }
  };

  const combinationCapabilities = useMemo(
    () => resolveCombinationCapabilities(service, displayVariants, activeVariantId),
    [service, displayVariants, activeVariantId]
  );

  const isModificationCombined = Boolean(
    activeApplicant?.includeModification && combinationCapabilities.canIncludeModification
  );
  const isDuplicateCombined = Boolean(
    activeApplicant?.includeDuplicate && combinationCapabilities.canIncludeDuplicate
  );
  const hasActiveCombination = isModificationCombined || isDuplicateCombined;
  const activeCombinationLabel = useMemo(
    () =>
      formatCombinationLabel(
        combinationCapabilities.primaryVariantType,
        isModificationCombined,
        isDuplicateCombined,
        activeVariant ? formatVariantLabel(activeVariant) : undefined
      ),
    [combinationCapabilities.primaryVariantType, isModificationCombined, isDuplicateCombined, activeVariant]
  );
  const effectiveArtaTier = useMemo(
    () =>
      resolveArtaProcessingTier(
        service?.category,
        service?.code,
        service?.title,
        combinationCapabilities.primaryVariantType,
        isModificationCombined,
        isDuplicateCombined
      ),
    [
      service?.category,
      service?.code,
      service?.title,
      combinationCapabilities.primaryVariantType,
      isModificationCombined,
      isDuplicateCombined,
    ]
  );

  // Station Class / Element Options for component 2
  const activeVariantName = activeVariant?.name || activeVariant?.description || "";
  const isLifetimeSupplementary = safeUpper(activeVariantName).includes("LIFETIME") || (activeVariant?.id !== undefined && String(activeVariant.id).endsWith("35"));
  const isLifetime = safeUpper(activeVariantName).includes("LIFETIME");
  const isRenewal = safeUpper(activeVariantName).includes("RENEWAL");
  const isModification = safeUpper(activeVariantName).includes("MODIFICATION");

  const displayElements: ServiceVariantElementItem[] = variantElements;

  const classOptions = displayElements.map((elem) => ({
    id: elem.id,
    title: elem.code ? `${elem.code} — ${elem.description || ""}` : (elem.description || elem.id || ""),
    desc: elem.description || "",
  }));

  const hasElementsToDisplay = classOptions.length > 0 && !isLifetimeSupplementary;

  const handleDownloadTemplate = () => {
    downloadTemplateFile(templateConfig);
  };

  const finalizeSpreadsheetImport = (parseResult: CsvParseResult, mode: BulkImportMode) => {
    if ((parseResult.applicants?.length ?? 0) > 0 && onApplicantsImported) {
      onApplicantsImported(parseResult.applicants, mode);
    }
    if (setIsFileUploaded) {
      setIsFileUploaded(true);
    }
    Alert.alert(
      "Spreadsheet Imported",
      mode === "APPEND"
        ? `Retained existing manual entries and added ${parseResult.validCount} valid applicant(s) into the cohort.`
        : `Populated ${parseResult.totalRows} applicant entries (${parseResult.validCount} valid) into the system.`
    );
  };

  const handleUploadSpreadsheet = async () => {
    try {
      setLoading(true);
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
        setLoading(false);
        return;
      }

      const asset = res.assets[0];
      if (!asset) {
        setLoading(false);
        return;
      }

      if (setUploadedFileName) {
        setUploadedFileName(asset?.name || "applicants_template.xlsx");
      }

      const fileText = await readPickedSpreadsheetText(asset);

      if (fileText && fileText.trim().length > 0) {
        const parseResult = parseSpreadsheetContent(fileText, service, form, evaluationContext);
        if (
          (parseResult.applicants?.length ?? 0) > 0 &&
          hasManualApplicantEntries(applicants, isIndividualVariant)
        ) {
          setPendingImportResult(parseResult);
          return;
        }
        finalizeSpreadsheetImport(parseResult, "REPLACE");
      }
    } catch (err) {
      console.error("Failed to upload spreadsheet:", err);
      Alert.alert("Error", "Could not parse the selected file.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={{ gap: 20 }}>
      {/* ── 1. Select Application Variant / Service Type* ── */}
      <View
        style={{
          backgroundColor: "#FFFFFF",
          borderRadius: 14,
          padding: 20,
          borderWidth: 1,
          borderColor: "#CBD5E1",
          borderLeftWidth: 5,
          borderLeftColor: "#0F2C59",
          shadowColor: "#0F2C59",
          shadowOffset: { width: 0, height: 2 },
          shadowOpacity: 0.05,
          shadowRadius: 6,
          elevation: 2,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 10 }}>
          <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: "#EFF6FF", justifyContent: "center", alignItems: "center" }}>
            <Icon name="file-text" size={15} color="#0F2C59" />
          </View>
          <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 15, fontWeight: "700", color: "#0F2C59" }}>
            Application Variant & Service Type*
          </Text>
        </View>

        <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13, color: "#64748B", marginBottom: 14 }}>
          Select the transaction concern from the options below:
        </Text>

        <Select
          label="Application Variant / Service Type*"
          placeholder="Select Application Variant..."
          value={activeVariantId}
          error={errors?.["selectedVariantId"] || errors?.["variant"]}
          onValueChange={handleVariantDropdownChange}
          options={variantDropdownOptions}
          iconName="file-text"
        />

        {/* Concern Badge & Description Box */}
        {activeVariant && (
          <View
            style={{
              marginTop: 12,
              backgroundColor: "#F8FAFC",
              borderLeftWidth: 4,
              borderWidth: 1,
              borderColor: "#0F2C59",
              borderRadius: 10,
              padding: 14,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 }}>
              <Icon name="check-circle" size={15} color="#0F2C59" />
              <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13, fontWeight: "700", color: "#0F2C59" }}>
                Selected Concern: {formatVariantLabel(activeVariant)}
              </Text>
            </View>
            {activeVariant.description && (
              <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, color: "#475569", lineHeight: 17 }}>
                {activeVariant.description}
              </Text>
            )}
          </View>
        )}

        {/* NTC Citizen's Charter & ARTA Combination Modifiers (Optional — gated by Regional Office setting) */}
        {allowCombinationApplications && combinationCapabilities.canCombine && updateActiveApplicant && (
          <View
            style={{
              marginTop: 14,
              backgroundColor: "#F8FAFC",
              borderWidth: 1,
              borderColor: hasActiveCombination ? "#2563EB" : "#CBD5E1",
              borderRadius: 12,
              padding: 14,
              gap: 10,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
                <Icon name="layers" size={15} color="#1D4ED8" />
                <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13, fontWeight: "700", color: "#0F2C59" }}>
                  Combine Additional Request(s) — Optional
                </Text>
              </View>
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => setShowCombinationInfo((prev) => !prev)}
                accessibilityRole="button"
                accessibilityLabel="Toggle combination application regulations"
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 14,
                  backgroundColor: showCombinationInfo ? "#DBEAFE" : "#EFF6FF",
                  borderWidth: 1,
                  borderColor: showCombinationInfo ? "#3B82F6" : "#BFDBFE",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Icon name="info" size={14} color="#1D4ED8" />
              </TouchableOpacity>
            </View>

            {showCombinationInfo && (
              <View
                style={{
                  backgroundColor: "#EFF6FF",
                  borderWidth: 1,
                  borderColor: "#BFDBFE",
                  borderRadius: 8,
                  padding: 10,
                  gap: 4,
                }}
              >
                <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11.5, fontWeight: "700", color: "#1E40AF" }}>
                  NTC Citizen&apos;s Charter &amp; RA 11032 (ARTA) Single Filing
                </Text>
                <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11.5, color: "#1E3A8A", lineHeight: 16 }}>
                  Related actions on the same existing credential may be combined in one unified filing with one Statement of Account and a single ₱30.00 Documentary Stamp Tax (DST).
                  {isDuplicateCombined
                    ? " Duplicate Replacement requires a Notarized Affidavit of Loss in place of surrendering the original credential."
                    : ""}
                </Text>
                {hasActiveCombination && (
                  <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11.5, fontWeight: "600", color: "#047857", marginTop: 2 }}>
                    ARTA Processing Classification: {effectiveArtaTier}
                  </Text>
                )}
              </View>
            )}

            {combinationCapabilities.canIncludeModification && (
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => {
                  const nextVal = !isModificationCombined;
                  updateActiveApplicant({
                    includeModification: nextVal,
                    secondaryServiceVariantId: nextVal ? combinationCapabilities.modificationVariantId : undefined,
                    secondaryServiceVariantName: nextVal ? combinationCapabilities.modificationVariantName : undefined,
                  });
                }}
                style={{
                  flexDirection: "row",
                  alignItems: "flex-start",
                  gap: 10,
                  padding: 12,
                  borderRadius: 10,
                  borderWidth: isModificationCombined ? 1.5 : 1,
                  borderColor: isModificationCombined ? "#1D4ED8" : "#CBD5E1",
                  backgroundColor: isModificationCombined ? "#EFF6FF" : "#FFFFFF",
                }}
              >
                <View
                  style={{
                    width: 20,
                    height: 20,
                    borderRadius: 5,
                    borderWidth: 2,
                    borderColor: isModificationCombined ? "#1D4ED8" : "#94A3B8",
                    backgroundColor: isModificationCombined ? "#1D4ED8" : "#FFFFFF",
                    alignItems: "center",
                    justifyContent: "center",
                    marginTop: 1,
                  }}
                >
                  {isModificationCombined && <Icon name="check" size={12} color="#FFFFFF" />}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13, fontWeight: "700", color: "#0F2C59" }}>
                    Include Modification (+ Modification)
                  </Text>
                  <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11.5, color: "#64748B", marginTop: 2, lineHeight: 16 }}>
                    Also update personal/corporate details, station location, equipment, or technical particulars while renewing.
                  </Text>
                </View>
              </TouchableOpacity>
            )}

            {combinationCapabilities.canIncludeDuplicate && (
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => {
                  updateActiveApplicant({
                    includeDuplicate: !isDuplicateCombined,
                  });
                }}
                style={{
                  flexDirection: "row",
                  alignItems: "flex-start",
                  gap: 10,
                  padding: 12,
                  borderRadius: 10,
                  borderWidth: isDuplicateCombined ? 1.5 : 1,
                  borderColor: isDuplicateCombined ? "#1D4ED8" : "#CBD5E1",
                  backgroundColor: isDuplicateCombined ? "#EFF6FF" : "#FFFFFF",
                }}
              >
                <View
                  style={{
                    width: 20,
                    height: 20,
                    borderRadius: 5,
                    borderWidth: 2,
                    borderColor: isDuplicateCombined ? "#1D4ED8" : "#94A3B8",
                    backgroundColor: isDuplicateCombined ? "#1D4ED8" : "#FFFFFF",
                    alignItems: "center",
                    justifyContent: "center",
                    marginTop: 1,
                  }}
                >
                  {isDuplicateCombined && <Icon name="check" size={12} color="#FFFFFF" />}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13, fontWeight: "700", color: "#0F2C59" }}>
                    Include Duplicate Replacement (+ Duplicate / Lost or Mutilated)
                  </Text>
                  <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11.5, color: "#64748B", marginTop: 2, lineHeight: 16 }}>
                    Request replacement for a lost or mutilated credential. Requires a Notarized Affidavit of Loss (waives surrendering the original copy).
                  </Text>
                </View>
              </TouchableOpacity>
            )}

            {hasActiveCombination && (
              <View
                style={{
                  backgroundColor: "#ECFDF5",
                  borderWidth: 1,
                  borderColor: "#A7F3D0",
                  borderRadius: 8,
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <Icon name="layers" size={13} color="#047857" />
                <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, fontWeight: "700", color: "#065F46", flex: 1 }}>
                  Selected Combination: {activeCombinationLabel}
                </Text>
              </View>
            )}
          </View>
        )}
      </View>

      {/* ── 2. Select Service Variant Element / Class Option* ── */}
      {hasElementsToDisplay && (
      <View
        style={{
          backgroundColor: "#FFFFFF",
          borderRadius: 14,
          padding: 20,
          borderWidth: 1,
          borderColor: errors?.["selectedElementId"] || errors?.["element"] ? "#EF4444" : "#CBD5E1",
          borderLeftWidth: 5,
          borderLeftColor: errors?.["selectedElementId"] || errors?.["element"] ? "#EF4444" : "#3B82F6",
          shadowColor: "#3B82F6",
          shadowOffset: { width: 0, height: 2 },
          shadowOpacity: 0.05,
          shadowRadius: 6,
          elevation: 2,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 10 }}>
          <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: "#EFF6FF", justifyContent: "center", alignItems: "center" }}>
            <Icon name="shield" size={15} color="#1D4ED8" />
          </View>
          <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 15, fontWeight: "700", color: "#0F2C59" }}>
            Service Variant & Station Class*
          </Text>
        </View>

        <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13, color: "#64748B", marginBottom: 14 }}>
          Select the station class or radio element for this application:
        </Text>

        {classOptions.length > 5 ? (
          <ScrollView
            style={{ maxHeight: 280 }}
            contentContainerStyle={{ gap: 10 }}
            nestedScrollEnabled={true}
            showsVerticalScrollIndicator={true}
          >
            {classOptions.map((opt) => {
              const isSelected = selectedClassId === opt.id || (isLifetime && opt.id === "class-a-lifetime");
              return (
                <TouchableOpacity
                  key={opt.id}
                  onPress={() => {
                    setLocalSelectedClassId(opt.id);
                    onSelectElement?.(opt.id, opt.title);
                  }}
                  activeOpacity={0.7}
                  style={{
                    flexDirection: "row",
                    alignItems: "flex-start",
                    padding: 14,
                    borderRadius: 10,
                    borderWidth: isSelected ? 2 : 1,
                    borderColor: isSelected ? "#0F2C59" : "#CBD5E1",
                    backgroundColor: isSelected ? "#F0F9FF" : "#FFFFFF",
                  }}
                >
                  <View
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: 10,
                      borderWidth: 2,
                      borderColor: isSelected ? "#0F2C59" : "#94A3B8",
                      justifyContent: "center",
                      alignItems: "center",
                      marginRight: 12,
                      marginTop: 2,
                    }}
                  >
                    {isSelected && (
                      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: "#0F2C59" }} />
                    )}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13, fontWeight: "700", color: isSelected ? "#0F2C59" : "#1E293B", marginBottom: 2 }}>
                      {opt.title}
                    </Text>
                    <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, color: "#64748B", lineHeight: 16 }}>
                      {opt.desc}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        ) : (
          <View style={{ gap: 10 }}>
            {classOptions.map((opt) => {
              const isSelected = selectedClassId === opt.id || (isLifetime && opt.id === "class-a-lifetime");
              return (
                <TouchableOpacity
                  key={opt.id}
                  onPress={() => {
                    setLocalSelectedClassId(opt.id);
                    onSelectElement?.(opt.id, opt.title);
                  }}
                  activeOpacity={0.7}
                  style={{
                    flexDirection: "row",
                    alignItems: "flex-start",
                    padding: 14,
                    borderRadius: 10,
                    borderWidth: isSelected ? 2 : 1,
                    borderColor: isSelected ? "#0F2C59" : "#CBD5E1",
                    backgroundColor: isSelected ? "#F0F9FF" : "#FFFFFF",
                  }}
                >
                  <View
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: 10,
                      borderWidth: 2,
                      borderColor: isSelected ? "#0F2C59" : "#94A3B8",
                      justifyContent: "center",
                      alignItems: "center",
                      marginRight: 12,
                      marginTop: 2,
                    }}
                  >
                    {isSelected && (
                      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: "#0F2C59" }} />
                    )}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13, fontWeight: "700", color: isSelected ? "#0F2C59" : "#1E293B", marginBottom: 2 }}>
                      {opt.title}
                    </Text>
                    <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, color: "#64748B", lineHeight: 16 }}>
                      {opt.desc}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {(errors?.["selectedElementId"] || errors?.["element"]) && (
          <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, color: "#EF4444", marginTop: 8 }}>
            {errors?.["selectedElementId"] || errors?.["element"]}
          </Text>
        )}
      </View>
      )}

      {/* ── 3. Mandatory Requirements Checklist Preview ── */}
      <View
        style={{
          backgroundColor: "#F8FAFC",
          borderRadius: 14,
          padding: 18,
          borderWidth: 1,
          borderColor: "#CBD5E1",
          borderLeftWidth: 5,
          borderLeftColor: "#F59E0B",
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 10 }}>
          <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: "#FEF3C7", justifyContent: "center", alignItems: "center" }}>
            <Icon name="check-square" size={15} color="#92400E" />
          </View>
          <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 14, fontWeight: "700", color: "#0F2C59" }}>
            Mandatory Requirements Checklist
          </Text>
        </View>

        {(() => {
          const displayRequirements: Array<ServiceRequirementItem | string> =
            variantRequirements && variantRequirements.length > 0
              ? variantRequirements
              : service.requirements && service.requirements.length > 0
              ? service.requirements
              : [];

          if (displayRequirements.length === 0) {
            return (
              <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, color: "#64748B" }}>
                No mandatory requirements checklist specified for this service variant.
              </Text>
            );
          }

          return (
            <View style={{ gap: 8 }}>
              {displayRequirements.map((reqItem, idx) => {
                const label =
                  typeof reqItem === "string"
                    ? reqItem.replace(/\*$/, "").trim()
                    : (reqItem.name || reqItem.label || reqItem.title || reqItem.description || `Requirement ${idx + 1}`).replace(/\*$/, "").trim();
                const rawDesc =
                  typeof reqItem === "object" && reqItem !== null && reqItem.description
                    ? reqItem.description.replace(/\*$/, "").trim()
                    : "";
                const isDuplicateDesc =
                  !rawDesc ||
                  rawDesc.toLowerCase() === label.toLowerCase() ||
                  label.toLowerCase().includes(rawDesc.toLowerCase()) ||
                  rawDesc.toLowerCase().includes(label.toLowerCase());
                const desc = isDuplicateDesc ? null : rawDesc;
                const isMandatory = isRequirementMandatory(reqItem);

                return (
                  <View key={idx} style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
                    <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: isMandatory ? "#FEF3C7" : "#F1F5F9", justifyContent: "center", alignItems: "center", marginTop: 1 }}>
                      <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11, fontWeight: "700", color: isMandatory ? "#92400E" : "#64748B" }}>
                        {idx + 1}
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12.5, fontWeight: "600", color: "#1E293B", lineHeight: 18 }}>
                        {label} {!isMandatory && <Text style={{ color: "#94A3B8", fontStyle: "italic", fontWeight: "normal" }}>(Optional)</Text>}
                      </Text>
                      {desc && (
                        <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11.5, color: "#64748B", marginTop: 2, lineHeight: 16 }}>
                          {desc}
                        </Text>
                      )}
                    </View>
                  </View>
                );
              })}
            </View>
          );
        })()}
      </View>

      {/* ── 4. Select Applicant Classification (Individual vs Company)* ── */}
      <View
        style={{
          backgroundColor: "#FFFFFF",
          borderRadius: 14,
          padding: 20,
          borderWidth: 1,
          borderColor: "#CBD5E1",
          borderLeftWidth: 5,
          borderLeftColor: "#3B82F6",
          shadowColor: "#3B82F6",
          shadowOffset: { width: 0, height: 2 },
          shadowOpacity: 0.05,
          shadowRadius: 6,
          elevation: 2,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 12 }}>
          <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: "#EFF6FF", justifyContent: "center", alignItems: "center" }}>
            <Icon name="user-check" size={15} color="#1D4ED8" />
          </View>
          <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 15, fontWeight: "700", color: "#0F2C59" }}>
            Applicant Classification / Entity Type*
          </Text>
        </View>

        <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13, color: "#64748B", marginBottom: 14 }}>
          Select whether this application is filed for an individual person or on behalf of a company/corporation:
        </Text>

        <View style={{ gap: 10 }}>
          {/* Option A: Individual Applicant */}
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => {
              onApplicantTypeChange?.("individual");
              onAppModeChange("SINGLE");
            }}
            style={{
              flexDirection: "row",
              alignItems: "flex-start",
              padding: 14,
              borderRadius: 10,
              borderWidth: applicantType === "individual" ? 2 : 1,
              borderColor: applicantType === "individual" ? "#0F2C59" : "#CBD5E1",
              backgroundColor: applicantType === "individual" ? "#F0F9FF" : "#FFFFFF",
            }}
          >
            <View
              style={{
                width: 20,
                height: 20,
                borderRadius: 10,
                borderWidth: 2,
                borderColor: applicantType === "individual" ? "#0F2C59" : "#94A3B8",
                justifyContent: "center",
                alignItems: "center",
                marginRight: 12,
                marginTop: 2,
              }}
            >
              {applicantType === "individual" && (
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: "#0F2C59" }} />
              )}
            </View>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 2 }}>
                <Icon name="user" size={14} color={applicantType === "individual" ? "#0F2C59" : "#64748B"} />
                <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13, fontWeight: "700", color: applicantType === "individual" ? "#0F2C59" : "#1E293B" }}>
                  Individual Applicant
                </Text>
              </View>
              <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, color: "#64748B", lineHeight: 16 }}>
                Personal filing for yourself as a private individual / single applicant. Individual applications are processed as single transactions.
              </Text>
            </View>
          </TouchableOpacity>

          {/* Option B: Company / Corporation / Organization */}
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => {
              onApplicantTypeChange?.("company");
            }}
            style={{
              flexDirection: "row",
              alignItems: "flex-start",
              padding: 14,
              borderRadius: 10,
              borderWidth: applicantType === "company" ? 2 : 1,
              borderColor: applicantType === "company" ? "#0F2C59" : "#CBD5E1",
              backgroundColor: applicantType === "company" ? "#F0F9FF" : "#FFFFFF",
            }}
          >
            <View
              style={{
                width: 20,
                height: 20,
                borderRadius: 10,
                borderWidth: 2,
                borderColor: applicantType === "company" ? "#0F2C59" : "#94A3B8",
                justifyContent: "center",
                alignItems: "center",
                marginRight: 12,
                marginTop: 2,
              }}
            >
              {applicantType === "company" && (
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: "#0F2C59" }} />
              )}
            </View>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 2 }}>
                <Icon name="briefcase" size={14} color={applicantType === "company" ? "#0F2C59" : "#64748B"} />
                <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13, fontWeight: "700", color: applicantType === "company" ? "#0F2C59" : "#1E293B" }}>
                  Liaison (Organization / Company / Entity)
                </Text>
              </View>
              <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, color: "#64748B", lineHeight: 16 }}>
                Filing on behalf of an enterprise, company, club, association, program, or group entity.
              </Text>
            </View>
          </TouchableOpacity>
        </View>

        {/* Common Sections for Organization / Corporate Filing: Representative, Applicant Details, Address */}
        {applicantType === "company" && (
          <View style={{ marginTop: 16, gap: 14 }}>
            {/* Section 1: Authorized Representative */}
            <View
              style={{
                padding: 16,
                backgroundColor: "#F8FAFC",
                borderRadius: 12,
                borderWidth: 1,
                borderColor: "#CBD5E1",
                gap: 12,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 2 }}>
                <Icon name="user-check" size={15} color="#0F2C59" />
                <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13.5, fontWeight: "700", color: "#0F2C59" }}>
                  Authorized Representative Details
                </Text>
              </View>

              <View style={{ flexDirection: isMobile ? "column" : "row", gap: 12 }}>
                <View style={isMobile ? undefined : { flex: 1 }}>
                  <ValidatedInput
                    label="First Name"
                    required={true}
                    placeholder="e.g., Juan"
                    value={activeApplicant?.representativeFirstName ?? ""}
                    error={errors?.["representativeFirstName"]}
                    onChangeText={(text) => {
                      const currentMiddle = activeApplicant?.representativeMiddleName ?? "";
                      const currentLast = activeApplicant?.representativeLastName ?? "";
                      const currentSuffix = activeApplicant?.representativeSuffix ?? "";
                      const fullName = [text, currentMiddle, currentLast, currentSuffix].filter(Boolean).join(" ");
                      onRepresentativeNameChange?.(fullName);
                      updateActiveApplicant?.({
                        representativeFirstName: text,
                        representativeName: fullName,
                      });
                    }}
                  />
                </View>
                <View style={isMobile ? undefined : { flex: 1 }}>
                  <ValidatedInput
                    label="Middle Name"
                    placeholder="e.g., Protacio"
                    value={activeApplicant?.representativeMiddleName ?? ""}
                    onChangeText={(text) => {
                      const currentFirst = activeApplicant?.representativeFirstName ?? "";
                      const currentLast = activeApplicant?.representativeLastName ?? "";
                      const currentSuffix = activeApplicant?.representativeSuffix ?? "";
                      const fullName = [currentFirst, text, currentLast, currentSuffix].filter(Boolean).join(" ");
                      onRepresentativeNameChange?.(fullName);
                      updateActiveApplicant?.({
                        representativeMiddleName: text,
                        representativeName: fullName,
                      });
                    }}
                  />
                </View>
                <View style={isMobile ? undefined : { flex: 1 }}>
                  <ValidatedInput
                    label="Last Name"
                    required={true}
                    placeholder="e.g., Dela Cruz"
                    value={activeApplicant?.representativeLastName ?? ""}
                    error={errors?.["representativeLastName"]}
                    onChangeText={(text) => {
                      const currentFirst = activeApplicant?.representativeFirstName ?? "";
                      const currentMiddle = activeApplicant?.representativeMiddleName ?? "";
                      const currentSuffix = activeApplicant?.representativeSuffix ?? "";
                      const fullName = [currentFirst, currentMiddle, text, currentSuffix].filter(Boolean).join(" ");
                      onRepresentativeNameChange?.(fullName);
                      updateActiveApplicant?.({
                        representativeLastName: text,
                        representativeName: fullName,
                      });
                    }}
                  />
                </View>
                <View style={isMobile ? undefined : { flex: 0.8 }}>
                  <Select
                    label="Suffix"
                    options={SUFFIX_OPTIONS}
                    value={activeApplicant?.representativeSuffix ?? ""}
                    onValueChange={(val) => {
                      const currentFirst = activeApplicant?.representativeFirstName ?? "";
                      const currentMiddle = activeApplicant?.representativeMiddleName ?? "";
                      const currentLast = activeApplicant?.representativeLastName ?? "";
                      const fullName = [currentFirst, currentMiddle, currentLast, val].filter(Boolean).join(" ");
                      onRepresentativeNameChange?.(fullName);
                      updateActiveApplicant?.({
                        representativeSuffix: val,
                        representativeName: fullName,
                      });
                    }}
                  />
                </View>
              </View>

              <View style={{ flexDirection: isMobile ? "column" : "row", gap: 12 }}>
                <View style={isMobile ? undefined : { flex: 1 }}>
                  <ValidatedInput
                    label="Representative Position / Designation"
                    placeholder="e.g., Authorized Representative / Manager / Trustee / Liaison Officer"
                    value={activeApplicant?.representativePosition ?? representativePosition}
                    error={errors?.["representativePosition"]}
                    onChangeText={(text) => {
                      onRepresentativePositionChange?.(text);
                      updateActiveApplicant?.({ representativePosition: text });
                    }}
                  />
                </View>
              </View>

              <View style={{ flexDirection: isMobile ? "column" : "row", gap: 12 }}>
                <View style={isMobile ? undefined : { flex: 1 }}>
                  <ValidatedInput
                    label="Contact Number"
                    required={true}
                    placeholder="e.g., 09171234567"
                    keyboardType="phone-pad"
                    maxLength={13}
                    value={
                      activeApplicant?.representativeContactNumber ??
                      (appMode !== "BULK" ? (activeApplicant?.contactNo ?? companyContactNo) : "") ??
                      ""
                    }
                    error={errors?.["representativeContactNumber"]}
                    onChangeText={(text) => {
                      onCompanyContactNoChange?.(text);
                      updateActiveApplicant?.({
                        representativeContactNumber: text,
                        ...(appMode !== "BULK" && !isIndividualVariant ? { contactNo: text } : {}),
                      });
                    }}
                  />
                </View>
                <View style={isMobile ? undefined : { flex: 1 }}>
                  <ValidatedInput
                    label="Email Address"
                    required={true}
                    placeholder="e.g., representative@domain.com"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    value={
                      activeApplicant?.representativeEmail ??
                      (appMode !== "BULK" ? activeApplicant?.email : "") ??
                      ""
                    }
                    error={errors?.["representativeEmail"]}
                    onChangeText={(text) => {
                      updateActiveApplicant?.({
                        representativeEmail: text,
                        ...(appMode !== "BULK" && !isIndividualVariant ? { email: text } : {}),
                      });
                    }}
                  />
                </View>
              </View>
            </View>

            {/* Sections 2 & 3: Sponsoring Company / Applicant Details & Address (Rendered in Step 2 for Individual Services when Organization/Company is selected) */}
            {isIndividualVariant && (
              <>
                {/* Section 2: Sponsoring Company Details */}
                <View
                  style={{
                    padding: 16,
                    backgroundColor: "#F8FAFC",
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: "#CBD5E1",
                    gap: 12,
                  }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 2 }}>
                    <Icon name="briefcase" size={15} color="#0F2C59" />
                    <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13.5, fontWeight: "700", color: "#0F2C59" }}>
                      {appMode === "BULK" ? "Sponsoring Company / Organization Details" : "Applicant / Organization Details"}
                    </Text>
                  </View>

                  <ValidatedInput
                    label="Applicant / Organization Name"
                    required={true}
                    placeholder="e.g., Globe Telecom Inc., Smart Communications, Inc."
                    value={activeApplicant?.companyName ?? companyName}
                    error={errors?.["companyName"]}
                    onChangeText={(text) => {
                      onCompanyNameChange?.(text);
                      updateActiveApplicant?.({ companyName: text });
                    }}
                  />

                  <ValidatedInput
                    label="Registration / Identification Number"
                    placeholder="e.g., SEC CS201912345 / DTI 05943210"
                    value={activeApplicant?.dtiSecRegistration ?? dtiSecRegistration}
                    onChangeText={(text) => {
                      onDtiSecRegistrationChange?.(text);
                      updateActiveApplicant?.({ dtiSecRegistration: text });
                    }}
                  />
                </View>

                {/* Section 3: Address */}
                <View
                  style={{
                    padding: 16,
                    backgroundColor: "#F8FAFC",
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: "#CBD5E1",
                    gap: 12,
                  }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 2 }}>
                    <Icon name="map-pin" size={15} color="#0F2C59" />
                    <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13.5, fontWeight: "700", color: "#0F2C59" }}>
                      {appMode === "BULK" ? "Sponsoring Company / Organization Address" : "Organization / Filing Entity Address"}
                    </Text>
                  </View>

                  <View style={{ flexDirection: isMobile ? "column" : "row", gap: 12 }}>
                    <View style={isMobile ? undefined : { flex: 1 }}>
                      <Select
                        label="Region"
                        placeholder={loadingRegions ? "Loading regions..." : "Select Region..."}
                        value={activeApplicant?.companyRegion || (appMode !== "BULK" ? activeApplicant?.region : "") || ""}
                        options={regions.map((r) => ({
                          label: r.code ? `${r.name} (${r.code})` : r.name,
                          value: r.name,
                        }))}
                        onValueChange={(val: string) => {
                          const matched = regions.find((r) => r.name === val);
                          if (matched) {
                            setSelectedGeoRegionId(matched.id);
                          }
                          updateActiveApplicant?.({
                            companyRegion: val,
                            companyProvince: "",
                            companyCity: "",
                            companyBarangay: "",
                            companyAddress: [activeApplicant?.companyStreet, val].filter(Boolean).join(", "),
                            ...(appMode !== "BULK" && !isIndividualVariant
                              ? { region: val, province: "", city: "", barangay: "" }
                              : {}),
                          });
                        }}
                      />
                    </View>
                    <View style={isMobile ? undefined : { flex: 1 }}>
                      <Select
                        label="Province"
                        placeholder={
                          loadingProvinces
                            ? "Loading provinces..."
                            : !selectedGeoRegionId
                            ? "Select Region first..."
                            : "Select Province..."
                        }
                        value={activeApplicant?.companyProvince || (appMode !== "BULK" ? activeApplicant?.province : "") || ""}
                        options={provinces.map((p) => ({
                          label: p.name,
                          value: p.name,
                        }))}
                        onValueChange={(val: string) => {
                          const matched = provinces.find((p) => p.name === val);
                          if (matched) {
                            setSelectedGeoProvinceId(matched.id);
                          }
                          updateActiveApplicant?.({
                            companyProvince: val,
                            companyCity: "",
                            companyBarangay: "",
                            companyAddress: [
                              activeApplicant?.companyStreet,
                              val,
                              activeApplicant?.companyRegion,
                              activeApplicant?.companyZipCode,
                            ]
                              .filter(Boolean)
                              .join(", "),
                            ...(appMode !== "BULK" && !isIndividualVariant
                              ? { province: val, city: "", barangay: "" }
                              : {}),
                          });
                        }}
                      />
                    </View>
                  </View>

                  <View style={{ flexDirection: isMobile ? "column" : "row", gap: 12 }}>
                    <View style={isMobile ? undefined : { flex: 1 }}>
                      <Select
                        label="City / Municipality"
                        placeholder={
                          loadingMunicipalities
                            ? "Loading cities..."
                            : !selectedGeoProvinceId
                            ? "Select Province first..."
                            : "Select City / Municipality..."
                        }
                        value={activeApplicant?.companyCity || (appMode !== "BULK" ? activeApplicant?.city : "") || ""}
                        options={municipalities.map((m) => ({
                          label: m.name,
                          value: m.name,
                        }))}
                        onValueChange={(val: string) => {
                          const matched = municipalities.find((m) => m.name === val);
                          if (matched) {
                            setSelectedGeoMunicipalityId(matched.id);
                          }
                          updateActiveApplicant?.({
                            companyCity: val,
                            companyBarangay: "",
                            companyAddress: [
                              activeApplicant?.companyStreet,
                              val,
                              activeApplicant?.companyProvince,
                              activeApplicant?.companyRegion,
                              activeApplicant?.companyZipCode,
                            ]
                              .filter(Boolean)
                              .join(", "),
                            ...(appMode !== "BULK" && !isIndividualVariant
                              ? { city: val, barangay: "" }
                              : {}),
                          });
                        }}
                      />
                    </View>
                    <View style={isMobile ? undefined : { flex: 1 }}>
                      <Select
                        label="Barangay"
                        placeholder={
                          loadingBarangays
                            ? "Loading barangays..."
                            : !selectedGeoMunicipalityId
                            ? "Select City first..."
                            : "Select Barangay..."
                        }
                        value={activeApplicant?.companyBarangay || (appMode !== "BULK" ? activeApplicant?.barangay : "") || ""}
                        options={barangays.map((b) => ({
                          label: b.name,
                          value: b.name,
                        }))}
                        onValueChange={(val: string) => {
                          updateActiveApplicant?.({
                            companyBarangay: val,
                            companyAddress: [
                              activeApplicant?.companyStreet,
                              val,
                              activeApplicant?.companyCity,
                              activeApplicant?.companyProvince,
                              activeApplicant?.companyRegion,
                              activeApplicant?.companyZipCode,
                            ]
                              .filter(Boolean)
                              .join(", "),
                            ...(appMode !== "BULK" && !isIndividualVariant ? { barangay: val } : {}),
                          });
                        }}
                      />
                    </View>
                  </View>

                  <View style={{ flexDirection: isMobile ? "column" : "row", gap: 12 }}>
                    <View style={isMobile ? undefined : { flex: 2 }}>
                      <ValidatedInput
                        label="Street / Building / Unit No."
                        placeholder="e.g., 123 Ayala Avenue, Tower One"
                        value={
                          activeApplicant?.companyStreet ||
                          (appMode !== "BULK" ? (activeApplicant?.street || activeApplicant?.address) : "") ||
                          ""
                        }
                        onChangeText={(val) => {
                          updateActiveApplicant?.({
                            companyStreet: val,
                            companyAddress: [
                              val,
                              activeApplicant?.companyBarangay,
                              activeApplicant?.companyCity,
                              activeApplicant?.companyProvince,
                              activeApplicant?.companyRegion,
                              activeApplicant?.companyZipCode,
                            ]
                              .filter(Boolean)
                              .join(", "),
                            ...(appMode !== "BULK" && !isIndividualVariant
                              ? { street: val, address: val }
                              : {}),
                          });
                        }}
                      />
                    </View>
                    <View style={isMobile ? undefined : { flex: 1 }}>
                      <ValidatedInput
                        label="Zip Code"
                        placeholder="e.g., 1226"
                        value={activeApplicant?.companyZipCode || (appMode !== "BULK" ? activeApplicant?.zipCode : "") || ""}
                        onChangeText={(val) => {
                          updateActiveApplicant?.({
                            companyZipCode: val,
                            companyAddress: [
                              activeApplicant?.companyStreet,
                              activeApplicant?.companyBarangay,
                              activeApplicant?.companyCity,
                              activeApplicant?.companyProvince,
                              activeApplicant?.companyRegion,
                              val,
                            ]
                              .filter(Boolean)
                              .join(", "),
                            ...(appMode !== "BULK" && !isIndividualVariant ? { zipCode: val } : {}),
                          });
                        }}
                      />
                    </View>
                  </View>
                </View>
              </>
            )}
          </View>
        )}
      </View>

      {/* ── 5. Select Filing Mode* (Card 5) ── */}
      <View
        style={{
          backgroundColor: "#FFFFFF",
          borderRadius: 14,
          padding: 20,
          borderWidth: 1,
          borderColor: "#CBD5E1",
          borderLeftWidth: 5,
          borderLeftColor: "#10B981",
          shadowColor: "#10B981",
          shadowOffset: { width: 0, height: 2 },
          shadowOpacity: 0.05,
          shadowRadius: 6,
          elevation: 2,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 12 }}>
          <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: "#ECFDF5", justifyContent: "center", alignItems: "center" }}>
            <Icon name="users" size={15} color="#047857" />
          </View>
          <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 15, fontWeight: "700", color: "#0F2C59" }}>
            Filing Mode*
          </Text>
        </View>

        {applicantType === "individual" ? (
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              alignItems: "center",
              padding: 14,
              borderRadius: 10,
              borderWidth: 1.5,
              borderColor: "#10B981",
              backgroundColor: "#F0FDF4",
              gap: 12,
            }}
          >
            <View
              style={{
                width: 32,
                height: 32,
                borderRadius: 16,
                backgroundColor: "#DCFCE7",
                justifyContent: "center",
                alignItems: "center",
              }}
            >
              <Icon name="user" size={16} color="#15803D" />
            </View>
            <View style={{ flex: 1, minWidth: 160 }}>
              <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13, fontWeight: "700", color: "#15803D" }}>
                Single Application (1 Individual Applicant)
              </Text>
              <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, color: "#166534", marginTop: 2 }}>
                Individual applicant filings are processed strictly as single transactions.
              </Text>
            </View>
            <View
              style={{
                paddingVertical: 4,
                paddingHorizontal: 8,
                borderRadius: 6,
                backgroundColor: "#DCFCE7",
              }}
            >
              <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11, fontWeight: "700", color: "#15803D" }}>
                SINGLE ONLY
              </Text>
            </View>
          </View>
        ) : (
          <Select
            label="Filing Mode*"
            placeholder="Select Filing Mode..."
            value={appMode || "SINGLE"}
            onValueChange={(val) => {
              if (val === "SINGLE" || val === "BULK") {
                onAppModeChange(val);
              }
            }}
            options={[
              { label: "Single Application (1 Applicant under Company)", value: "SINGLE" },
              { label: "Bulk Application (Multiple Applicants / Spreadsheet Import)", value: "BULK" },
            ]}
            iconName="users"
          />
        )}
      </View>

      <BulkImportConfirmModal
        visible={pendingImportResult !== null}
        existingCount={getManualEntriesCount(applicants, isIndividualVariant)}
        importedCount={pendingImportResult?.applicants?.length ?? 0}
        onRetainAndAdd={() => {
          if (pendingImportResult) {
            finalizeSpreadsheetImport(pendingImportResult, "APPEND");
          }
          setPendingImportResult(null);
        }}
        onDisregardAndReplace={() => {
          if (pendingImportResult) {
            finalizeSpreadsheetImport(pendingImportResult, "REPLACE");
          }
          setPendingImportResult(null);
        }}
        onCancel={() => setPendingImportResult(null)}
      />
    </View>
  );
}
