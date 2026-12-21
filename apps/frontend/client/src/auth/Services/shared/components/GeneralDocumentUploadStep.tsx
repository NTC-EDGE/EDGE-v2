import React, { useState } from "react";
import { View, Text, TouchableOpacity, useWindowDimensions } from "react-native";
import { TYPOGRAPHY, COLORS, Icon } from "@edge/ui";
import { NTCService } from "../../data/servicesData";
import {
  GeneralApplicantData,
  ServiceRequirementItem,
  isRequirementMandatory,
} from "../hooks/useGeneralServiceWizard";
import { getApplicantDisplayName } from "../helpers/applicantDisplayHelper";
import { SharedDocumentUpload } from "../../../../shared/components/SharedDocumentUpload";
import { UploadedFileItem } from "../../../../shared/utils/uploadSlotHelpers";


interface GeneralDocumentUploadStepProps {
  service: NTCService;
  activeApplicant: GeneralApplicantData;
  variantRequirements?: Array<ServiceRequirementItem | string>;
  appMode?: "SINGLE" | "BULK" | "";
  applicants?: GeneralApplicantData[];
  currentApplicantIndex?: number;
  setCurrentApplicantIndex?: (idx: number) => void;
  isWeb: boolean;
  onUploadPress: (req: string, file: UploadedFileItem | UploadedFileItem[]) => void;
  onRemoveUpload: (req: string) => void;
  errors?: Record<string, string>;
}

export function GeneralDocumentUploadStep({
  service,
  activeApplicant,
  variantRequirements = [],
  appMode,
  applicants = [],
  currentApplicantIndex = 0,
  setCurrentApplicantIndex,
  isWeb,
  onUploadPress,
  onRemoveUpload,
  errors = {},
}: GeneralDocumentUploadStepProps) {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;
  const [showCombinedDocInfo, setShowCombinedDocInfo] = useState(false);
  const isLifetime =
    (service.title || "").toUpperCase().includes("LIFETIME AMATEUR") ||
    (activeApplicant.selectedVariantId && activeApplicant.selectedVariantId.includes("life"));

  // Requirements come exclusively from the backend:
  // 1. variantRequirements — fetched from the selected service variant (preferred)
  // 2. service.requirements — fetched from the service itself (fallback)
  const rawReqs: Array<ServiceRequirementItem | string> =
    variantRequirements && variantRequirements.length > 0
      ? variantRequirements
      : service.requirements && service.requirements.length > 0
      ? service.requirements
      : [];

  const reqList: Array<{ key: string; label: string; required: boolean; hint?: string; description?: string }> = rawReqs.map((req, idx) => {
    const isMandatory = isRequirementMandatory(req);
    if (typeof req === "string") {
      return {
        key: `req-${idx}`,
        label: req.replace(/\*$/, "").trim(),
        required: isMandatory,
      };
    }
    const key = req.id ? `req-${req.id}` : `req-${idx}`;
    return {
      key,
      label: (req.name || req.label || req.title || `Requirement ${idx + 1}`).replace(/\*$/, "").trim(),
      required: isMandatory,
      hint: req.description || req.hint,
      description: req.description,
    };
  });

  const mandatoryCount = reqList.filter((r) => r.required).length;
  const optionalCount = reqList.filter((r) => !r.required).length;

  return (
    <View style={{ gap: 16 }}>
      {appMode === "BULK" && applicants && applicants.length > 0 && (
        <View
          style={{
            backgroundColor: "#EFF6FF",
            borderWidth: 1,
            borderColor: "#93C5FD",
            borderRadius: 12,
            padding: 14,
            flexDirection: isDesktop ? "row" : "column",
            alignItems: isDesktop ? "center" : "flex-start",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 10,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flex: 1, minWidth: 200 }}>
            <View
              style={{
                width: 32,
                height: 32,
                borderRadius: 16,
                backgroundColor: "#1D4ED8",
                justifyContent: "center",
                alignItems: "center",
              }}
            >
              <Icon name="users" size={16} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13, fontWeight: "700", color: "#1E40AF" }}>
                BULK FILING COHORT — Document Uploads for Applicant {currentApplicantIndex + 1} of {applicants.length}
              </Text>
              <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11, color: "#2563EB", marginTop: 1 }} numberOfLines={1}>
                Uploading for: {getApplicantDisplayName(activeApplicant, currentApplicantIndex + 1)}
              </Text>
            </View>
          </View>

          <View style={{ flexDirection: "row", gap: 6, alignSelf: isDesktop ? "center" : "flex-start" }}>
            {currentApplicantIndex > 0 && setCurrentApplicantIndex && (
              <TouchableOpacity
                onPress={() => setCurrentApplicantIndex(currentApplicantIndex - 1)}
                style={{ backgroundColor: "#FFFFFF", paddingVertical: 6, paddingHorizontal: 10, borderRadius: 6, borderWidth: 1, borderColor: "#93C5FD" }}
              >
                <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11, fontWeight: "700", color: "#1D4ED8" }}>← Prev</Text>
              </TouchableOpacity>
            )}
            {currentApplicantIndex < applicants.length - 1 && setCurrentApplicantIndex && (
              <TouchableOpacity
                onPress={() => setCurrentApplicantIndex(currentApplicantIndex + 1)}
                style={{ backgroundColor: "#FFFFFF", paddingVertical: 6, paddingHorizontal: 10, borderRadius: 6, borderWidth: 1, borderColor: "#93C5FD" }}
              >
                <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11, fontWeight: "700", color: "#1D4ED8" }}>Next →</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}
      {/* Header Info Card */}
      <View
        style={{
          backgroundColor: "#FFFFFF",
          borderRadius: 14,
          padding: 16,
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
        <View
          style={{
            flexDirection: isDesktop ? "row" : "column",
            alignItems: isDesktop ? "center" : "flex-start",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 10,
            marginBottom: 8,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1 }}>
            <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: "#EFF6FF", justifyContent: "center", alignItems: "center" }}>
              <Icon name="upload-cloud" size={15} color="#0F2C59" />
            </View>
            <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 15, fontWeight: "700", color: "#0F2C59", flexShrink: 1 }}>
              Document Upload Requirements
            </Text>
          </View>
          <View
            style={{
              backgroundColor: mandatoryCount > 0 ? "#EFF6FF" : "#F0FDF4",
              borderColor: mandatoryCount > 0 ? "#BFDBFE" : "#BBF7D0",
              borderWidth: 1,
              borderRadius: 12,
              paddingHorizontal: 10,
              paddingVertical: 4,
              alignSelf: "flex-start",
            }}
          >
            <Text
              style={{
                fontFamily: TYPOGRAPHY.fonts.primary,
                fontSize: 11,
                fontWeight: "700",
                color: mandatoryCount > 0 ? "#1D4ED8" : "#15803D",
              }}
            >
              {mandatoryCount > 0
                ? `${mandatoryCount} Mandatory Document${mandatoryCount === 1 ? "" : "s"}${optionalCount > 0 ? ` (${optionalCount} Optional)` : ""}`
                : "No Mandatory Attachments Required"}
            </Text>
          </View>
        </View>
        <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, color: "#64748B", lineHeight: 18 }}>
          Upload clear scanned copies (PDF, JPG, or PNG formats up to 10MB per file) for each requirement below.
        </Text>
      </View>

      {isLifetime && (
        <View style={{ backgroundColor: "#FEF3C7", borderColor: "#F59E0B", borderWidth: 1, borderRadius: 10, padding: 14 }}>
          <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13, fontWeight: "700", color: "#92400E", marginBottom: 4 }}>
            Mandatory Lifetime Class A Document Requirements
          </Text>
          <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, color: "#78350F", lineHeight: 18 }}>
            Applicant showing original ID upon inspection. Applicant must be at least 60 years of age and have rendered 15+ consecutive years of amateur service.
          </Text>
        </View>
      )}

      {(Boolean(activeApplicant.includeModification && activeApplicant.secondaryServiceVariantId) ||
        Boolean(activeApplicant.includeDuplicate)) && (
        <View style={{ gap: 6 }}>
          <TouchableOpacity
            activeOpacity={0.75}
            onPress={() => setShowCombinedDocInfo((prev) => !prev)}
            accessibilityRole="button"
            accessibilityLabel="Toggle combined document checklist guidelines"
            style={{
              flexDirection: "row",
              alignItems: "center",
              alignSelf: "flex-start",
              gap: 6,
              paddingHorizontal: 10,
              paddingVertical: 6,
              borderRadius: 999,
              backgroundColor: showCombinedDocInfo ? "#DBEAFE" : "#F1F5F9",
              borderWidth: 1,
              borderColor: showCombinedDocInfo ? "#93C5FD" : "#CBD5E1",
            }}
          >
            <Icon name="info" size={13} color={showCombinedDocInfo ? "#1D4ED8" : "#475569"} />
            <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11.5, fontWeight: "600", color: showCombinedDocInfo ? "#1D4ED8" : "#475569" }}>
              {showCombinedDocInfo ? "Hide Combined Checklist Info" : "Combined Checklist Info"}
            </Text>
          </TouchableOpacity>
          {showCombinedDocInfo && (
            <View style={{ backgroundColor: "#EFF6FF", borderColor: "#93C5FD", borderWidth: 1, borderRadius: 10, padding: 12, gap: 4 }}>
              <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12.5, fontWeight: "700", color: "#1E40AF" }}>
                Combined Application Document Checklist (NTC Citizen&apos;s Charter &amp; ARTA)
              </Text>
              <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, color: "#1E3A8A", lineHeight: 17 }}>
                Requirements across your combined actions have been automatically merged and deduplicated below.
                {activeApplicant.includeDuplicate
                  ? " Because Duplicate Replacement is included, a Notarized Affidavit of Loss is required and substitutes for surrendering the previous original license/certificate."
                  : ""}
              </Text>
            </View>
          )}
        </View>
      )}

      <SharedDocumentUpload
        key={`doc-upload-applicant-${activeApplicant.id ?? currentApplicantIndex}`}
        requirements={reqList}
        uploads={activeApplicant.uploads}
        onUpload={onUploadPress}
        onRemove={onRemoveUpload}
        isWeb={isWeb}
        errors={errors}
      />
    </View>
  );
}
