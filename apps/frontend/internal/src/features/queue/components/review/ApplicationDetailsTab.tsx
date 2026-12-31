import React, { useState, useMemo, useEffect, useCallback } from "react";
import { View, Text, ScrollView, Pressable, Platform, Linking } from "react-native";
import { useTheme, COLORS, SPACING, TYPOGRAPHY, Icon as Lucide, toast } from "@edge/ui";
import { applicationService, scheduleService, useAdminSchedules } from "@edge/api";
import { ApplicationDetailsTabProps } from "./reviewTypes";
import { InfoRow } from "./reviewComponents";
import { FormsAttachmentSection } from "./FormsAttachmentSection";
import { BulkApplicantsRosterSection } from "./BulkApplicantsRosterSection";
import { HeroReviewHeader } from "../HeroReviewHeader";
import { CompanyDetailsSection } from "./CompanyDetailsSection";
import { PrimaryApplicantDetailsSection } from "./PrimaryApplicantDetailsSection";
import { ServiceNotesCard } from "./ServiceNotesCard";
import { reviewStyles as styles } from "./reviewStyles";
import { ApplicantVerdictType } from "../modals/ApplicantVerdictModal";
import { BatchActionType } from "../modals/BatchConfirmationModal";
import { ApplicationFormPdfPreviewModal } from "../modals/ApplicationFormPdfPreviewModal";
import { ApplicantItem, ApplicationFormAttachment } from "../../../../types/application";
import {
  detectCanonicalForm,
  resolvePreviewVariant,
  resolvePreviewApplicationType,
  resolvePreviewElements,
} from "../../../../shared/formPreview";

export function ApplicationDetailsTab({
  app,
  isEditable,
  canAmendServiceNotes = false,
  updateApplication,
  onInspectApplicant,
  onPrintAccountableForm,
}: ApplicationDetailsTabProps) {
  const { colors, isDark } = useTheme();
  const [isEditingSection, setIsEditingSection] = useState(false);
  const [refDraft, setRefDraft] = useState(app.referenceNumber);
  const [applicationDraft, setApplicationDraft] = useState(app.applicationNumber);
  const [emailDraft, setEmailDraft] = useState(app.contactDetails?.email ?? "");
  const [nameDraft, setNameDraft] = useState(app.applicant ?? "");
  const [contactDraft, setContactDraft] = useState(app.contactDetails?.contactNumber ?? "");
  const [addressDraft, setAddressDraft] = useState(app.address?.address ?? app.address?.streetAddress ?? "");
  const [compNameDraft, setCompNameDraft] = useState(app.companyDetails?.name ?? app.applicant);
  const [compRegNoDraft, setCompRegNoDraft] = useState(app.companyDetails?.registrationNumber ?? "");
  const [compAddrDraft, setCompAddrDraft] = useState(app.companyDetails?.address ?? "");

  const isExamService = useMemo(() => {
    const cat = (app.category || "").toLowerCase();
    const title = (app.serviceName || app.permitTitle || "").toLowerCase();
    return cat.includes("exam") || title.includes("exam") || title.includes("admission") || title.includes("operator examination");
  }, [app.category, app.serviceName, app.permitTitle]);

  const effectiveVariant = useMemo(() => {
    return resolvePreviewVariant({
      variantName: app.serviceVariantName,
      serviceVariantName:
        app.services?.[0]?.serviceVariantName ||
        app.applicantsList?.[0]?.serviceVariantName,
      variant: app.services?.[0]?.serviceVariantName,
      formFieldValues: app.formFieldValues,
    });
  }, [app.serviceVariantName, app.services, app.applicantsList, app.formFieldValues]);

  const effectiveAppType = useMemo(() => {
    return (
      resolvePreviewApplicationType({
        applicationType:
          app.serviceVariantType ||
          app.services?.[0]?.applicationType ||
          app.applicantsList?.[0]?.applicationType,
        element:
          app.element ||
          app.elements ||
          app.applicantsList?.[0]?.element ||
          app.serviceVariantName,
        formFieldValues: app.formFieldValues,
      }) || "New"
    );
  }, [
    app.serviceVariantType,
    app.services,
    app.applicantsList,
    app.element,
    app.elements,
    app.serviceVariantName,
    app.formFieldValues,
  ]);

  const effectiveElements = useMemo(() => {
    return resolvePreviewElements({
      element:
        app.services?.[0]?.element ||
        app.services?.[0]?.elements ||
        app.element ||
        app.elements ||
        app.applicantsList?.[0]?.element ||
        app.applicantsList?.[0]?.elements,
      elements:
        app.services?.[0]?.elements ||
        app.services?.[0]?.element ||
        app.elements ||
        app.applicantsList?.[0]?.elements,
      formFieldValues: app.formFieldValues,
      variantName: effectiveVariant || app.serviceVariantName,
    });
  }, [app.services, app.element, app.elements, app.applicantsList, app.formFieldValues, effectiveVariant, app.serviceVariantName]);

  const appliedServices = useMemo(() => {
    const defaultName = app.serviceName || app.permitTitle || `${app.serviceCategory || app.category} Application`;
    const rootIsCombined =
      Boolean(app.includeModification) ||
      Boolean(app.includeDuplicate) ||
      Boolean(app.secondaryServiceVariantId) ||
      Boolean(app.combinationLabel && app.combinationLabel.includes("+"));
    const rootCombinationVariant =
      rootIsCombined && app.combinationLabel
        ? app.combinationLabel
        : effectiveVariant || app.serviceVariantName || undefined;

    if (!app.services?.length) {
      return [{
        name: defaultName,
        category: app.serviceCategory || app.category,
        variant: rootCombinationVariant,
        applicationType: rootIsCombined && app.combinationLabel ? app.combinationLabel : (effectiveAppType ?? undefined),
        element: effectiveElements ?? undefined,
      }];
    }
    const map = new Map<string, { id?: string; name: string; category?: string; variant?: string; applicationType?: string; element?: string }>();
    for (const s of app.services) {
      const name = s.serviceName || defaultName;
      const matchedApplicant = app.applicantsList?.find((a) => a.id === s.applicantId) || app.applicantsList?.[0];
      const itemFormFields = matchedApplicant?.formFieldValues?.length ? matchedApplicant.formFieldValues : app.formFieldValues;

      const itemCombinationLabel =
        s.combinationLabel ||
        matchedApplicant?.combinationLabel ||
        (rootIsCombined ? app.combinationLabel : undefined);
      const itemIsCombined =
        Boolean(s.includeModification) ||
        Boolean(s.includeDuplicate) ||
        Boolean(s.secondaryServiceVariantId) ||
        Boolean(matchedApplicant?.includeModification) ||
        Boolean(matchedApplicant?.includeDuplicate) ||
        Boolean(matchedApplicant?.secondaryServiceVariantId) ||
        Boolean(itemCombinationLabel && itemCombinationLabel.includes("+")) ||
        rootIsCombined;

      const itemVariant =
        (itemIsCombined && itemCombinationLabel ? itemCombinationLabel : undefined) ||
        resolvePreviewVariant({
          variantName: s.serviceVariantName,
          serviceVariantName: matchedApplicant?.serviceVariantName || effectiveVariant,
          variant: app.serviceVariantName,
          formFieldValues: itemFormFields,
        }) ||
        s.serviceVariantName ||
        effectiveVariant ||
        undefined;

      const itemAppType =
        (itemIsCombined && itemCombinationLabel ? itemCombinationLabel : undefined) ||
        resolvePreviewApplicationType({
          applicationType: s.applicationType || matchedApplicant?.applicationType || app.serviceVariantType,
          element: s.element || s.elements || matchedApplicant?.element || s.serviceVariantName,
          formFieldValues: itemFormFields,
        }) ||
        effectiveAppType ||
        undefined;

      const itemElement =
        resolvePreviewElements({
          element: s.element || s.elements || matchedApplicant?.element || effectiveElements,
          elements: s.elements || s.element || matchedApplicant?.elements,
          formFieldValues: itemFormFields,
          variantName: itemVariant || s.serviceVariantName || effectiveVariant,
        }) ||
        effectiveElements ||
        undefined;

      const key = `${s.serviceId ?? ""}-${name}-${itemVariant ?? ""}-${itemAppType ?? ""}-${itemElement ?? ""}`;
      if (!map.has(key)) {
        map.set(key, {
          id: s.id,
          name,
          category: s.serviceCategory || app.category,
          variant: itemVariant,
          applicationType: itemAppType,
          element: itemElement,
        });
      }
    }
    return Array.from(map.values());
  }, [
    app.services,
    app.applicantsList,
    app.serviceName,
    app.permitTitle,
    app.serviceCategory,
    app.category,
    app.serviceVariantName,
    app.serviceVariantType,
    app.includeModification,
    app.includeDuplicate,
    app.secondaryServiceVariantId,
    app.combinationLabel,
    effectiveVariant,
    effectiveAppType,
    effectiveElements,
    app.formFieldValues,
  ]);

  const [fetchedScheduleVenue, setFetchedScheduleVenue] = useState<string | null>(null);
  const { schedules: tenantSchedules } = useAdminSchedules(
    isExamService
      ? {
          tenantId: app.tenantId,
          pageSize: 50,
        }
      : undefined
  );

  useEffect(() => {
    let isMounted = true;
    setFetchedScheduleVenue(null);

    if (!isExamService || !app.scheduleId) {
      return () => {
        isMounted = false;
      };
    }

    const loadSchedule = async () => {
      const [sched] = await scheduleService.getScheduleById(app.scheduleId ?? "");
      if (isMounted && sched && typeof sched.venue === "string" && sched.venue.trim().length > 0) {
        setFetchedScheduleVenue(sched.venue.trim());
      }
    };

    void loadSchedule();

    return () => {
      isMounted = false;
    };
  }, [isExamService, app.scheduleId]);

  const scheduleSummaryText = useMemo(() => {
    if (isExamService) {
      if (app.scheduleVenue && app.scheduleVenue.trim().length > 0) {
        return app.scheduleVenue.trim();
      }
      if (fetchedScheduleVenue && fetchedScheduleVenue.trim().length > 0) {
        return fetchedScheduleVenue.trim();
      }
      if (tenantSchedules.length > 0) {
        const matchedById = app.scheduleId
          ? tenantSchedules.find((s) => s.id === app.scheduleId)
          : undefined;
        if (matchedById?.venue && matchedById.venue.trim().length > 0) {
          return matchedById.venue.trim();
        }
        const matchedByService = app.serviceId
          ? tenantSchedules.find(
              (s) =>
                s.serviceId === app.serviceId &&
                typeof s.venue === "string" &&
                s.venue.trim().length > 0
            )
          : undefined;
        if (matchedByService?.venue && matchedByService.venue.trim().length > 0) {
          return matchedByService.venue.trim();
        }
      }
      const venueFromFields = (app.formFieldValues ?? []).find((f) => {
        const lbl = (f.fieldLabel || "").toLowerCase();
        return (
          lbl.includes("exam venue") ||
          lbl.includes("examination venue") ||
          lbl.includes("testing venue") ||
          lbl === "venue"
        );
      })?.value;
      if (venueFromFields && venueFromFields.trim().length > 0) {
        return venueFromFields.trim();
      }
    }
    if (app.office && app.office.trim().length > 0) return `NTC Field Office • ${app.office}`;
    return null;
  }, [
    isExamService,
    app.scheduleVenue,
    app.scheduleId,
    app.serviceId,
    app.formFieldValues,
    app.office,
    fetchedScheduleVenue,
    tenantSchedules,
  ]);

  const handleSaveDetails = async () => {
    await updateApplication(app.id, {
      referenceNumber: refDraft,
      applicationNumber: applicationDraft,
      applicant: nameDraft,
      contactDetails: {
        ...app.contactDetails,
        email: emailDraft,
        contactNumber: contactDraft,
      },
      address: {
        ...app.address,
        address: addressDraft,
        streetAddress: addressDraft,
      },
      companyDetails: app.companyDetails ? {
        ...app.companyDetails,
        name: compNameDraft,
        registrationNumber: compRegNoDraft,
        address: compAddrDraft,
      } : undefined,
    });
    setIsEditingSection(false);
  };

  const handleUpdateApplicantVerdict = async (index: number, verdict: ApplicantVerdictType, remarks?: string) => {
    const list = [...(app.applicantsList ?? [])];
    const target = list[index];
    if (target) {
      list[index] = { ...target, status: verdict, evaluationRemarks: remarks ?? target.evaluationRemarks };
      await updateApplication(app.id, { applicantsList: list });
      toast.success(`Applicant #${index + 1} marked as ${verdict}.`);
    }
  };

  const handleBatchAction = async (action: BatchActionType) => {
    const targetVerdict: ApplicantVerdictType = action === "MarkAllComplete" ? "Complete" : "ForEndorsement";
    const list = (app.applicantsList ?? []).map((a: ApplicantItem) => ({ ...a, status: targetVerdict }));
    await updateApplication(app.id, { applicantsList: list });
    toast.success(`All ${list.length} applicants marked as ${targetVerdict}.`);
  };

  const accountableForms = app.forms.filter((f: ApplicationFormAttachment) => f.section === "ACCOUNTABLE FORM");

  const canonicalForm = useMemo(() => {
    return detectCanonicalForm(
      {
        id: app.serviceId || app.services?.[0]?.serviceId || "",
        title: app.serviceName || app.permitTitle,
        category: app.serviceCategory || app.category,
      },
      effectiveVariant || app.serviceVariantName
    );
  }, [app.serviceId, app.services, app.serviceName, app.permitTitle, app.serviceCategory, app.category, effectiveVariant, app.serviceVariantName]);

  const [isFormPdfPreviewOpen, setIsFormPdfPreviewOpen] = useState(false);

  const handlePrintFormAction = useCallback(
    async (form: ApplicationFormAttachment) => {
      if (form.section === "ACCOUNTABLE FORM" && onPrintAccountableForm) {
        onPrintAccountableForm(form);
        return;
      }
      if (Platform.OS === "web" && typeof window !== "undefined") {
        try {
          const [blob, err] = await applicationService.previewApplicationFormPdf(app.id);
          if (blob !== null && err === null) {
            const blobUrl = window.URL.createObjectURL(blob);
            const win = window.open(blobUrl, "_blank");
            if (win !== null) {
              win.focus();
              return;
            }
          }
          const errDetail =
            typeof err === "string" && err.trim().length > 0
              ? err
              : "Unable to open the application form PDF for printing. Please retry.";
          toast.error(errDetail);
          return;
        } catch {
          toast.error("Unable to open the application form PDF for printing. Please retry.");
          return;
        }
      } else {
        setIsFormPdfPreviewOpen(true);
      }
    },
    [onPrintAccountableForm, app.id]
  );

  const handleDownloadFormAction = useCallback(async () => {
    const formCode = canonicalForm?.formNumber || "NTC Application Form";
    const cleanCode = (canonicalForm?.code || "NTC_Form").replace(/[^a-zA-Z0-9_-]/g, "_");
    const rawRef = app.referenceNumber || app.applicationNumber || app.id.slice(0, 8).toUpperCase();
    const cleanRef = rawRef.replace(/[^a-zA-Z0-9_-]/g, "_");

    try {
      const [blob, err] = await applicationService.downloadApplicationFormPdf(app.id);
      if (
        blob !== null &&
        err === null &&
        Platform.OS === "web" &&
        typeof window !== "undefined" &&
        typeof document !== "undefined"
      ) {
        const blobUrl = window.URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = blobUrl;
        link.download = `${cleanCode}_${cleanRef}.pdf`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => window.URL.revokeObjectURL(blobUrl), 10000);
        toast.success(`${formCode} downloaded successfully.`);
        return;
      }

      if (Platform.OS === "web") {
        const errDetail =
          typeof err === "string" && err.trim().length > 0
            ? err
            : `Unable to download ${formCode}. Please retry.`;
        toast.error(errDetail);
        return;
      }
    } catch {
      if (Platform.OS === "web") {
        toast.error(`Unable to download ${formCode}. Please retry.`);
        return;
      }
    }

    const url = applicationService.getApplicationFormDownloadUrl(app.id);
    void Linking.openURL(url);
  }, [canonicalForm, app.referenceNumber, app.applicationNumber, app.id]);

  const handleOpenCompanionDuplicateForm = useCallback(async (download: boolean) => {
    const rawRef = app.referenceNumber || app.applicationNumber || app.id.slice(0, 8).toUpperCase();
    const cleanRef = rawRef.replace(/[^a-zA-Z0-9_-]/g, "_");
    try {
      const [blob, err] = download
        ? await applicationService.downloadApplicationFormPdf(app.id, undefined, "NTC_1_21")
        : await applicationService.previewApplicationFormPdf(app.id, undefined, "NTC_1_21");

      if (blob !== null && err === null && Platform.OS === "web" && typeof window !== "undefined") {
        const blobUrl = window.URL.createObjectURL(blob);
        if (download && typeof document !== "undefined") {
          const link = document.createElement("a");
          link.href = blobUrl;
          link.download = `NTC_1_21_Companion_Duplicate_${cleanRef}.pdf`;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          setTimeout(() => window.URL.revokeObjectURL(blobUrl), 10000);
          toast.success("Companion NTC 1-21 (Duplicate / Affidavit of Loss) downloaded.");
          return;
        }
        const win = window.open(blobUrl, "_blank");
        if (win !== null) {
          win.focus();
          return;
        }
      }
      if (Platform.OS === "web") {
        toast.error(typeof err === "string" && err.trim().length > 0 ? err : "Unable to load Companion NTC 1-21 PDF.");
        return;
      }
    } catch {
      if (Platform.OS === "web") {
        toast.error("Unable to load Companion NTC 1-21 PDF.");
        return;
      }
    }

    const url = download
      ? applicationService.getApplicationFormDownloadUrl(app.id, undefined, "NTC_1_21")
      : applicationService.getApplicationFormPrintUrl(app.id, undefined, "NTC_1_21");
    void Linking.openURL(url);
  }, [app.id, app.referenceNumber, app.applicationNumber]);

  const isCombinedTransaction =
    Boolean(app.includeDuplicate) ||
    Boolean(app.secondaryServiceVariantId) ||
    Boolean(app.combinationLabel && app.combinationLabel.includes("+"));

  const isIndividual = (app.applicantType || "").toLowerCase() === "individual";
  const isCompanyApplication =
    !isIndividual &&
    (
      (app.applicantType || "").toLowerCase() === "company" ||
      app.applicationType === "BULK" ||
      Boolean(app.companyDetails?.name) ||
      app.filingUser?.accountType === "Company"
    );

  const editAction = isEditable ? (
    isEditingSection ? (
      <View style={{ flexDirection: "row", gap: 6 }}>
        <Pressable style={[styles.inspectBtn, { backgroundColor: isDark ? colors.neutral[700] : colors.neutral[200], paddingHorizontal: 10 }]} onPress={() => setIsEditingSection(false)}>
          <Text style={[styles.inspectBtnText, { color: isDark ? colors.neutral[200] : colors.neutral[800] }]}>Cancel</Text>
        </Pressable>
        <Pressable style={[styles.inspectBtn, { backgroundColor: isDark ? colors.brand[500] : colors.brand[700], paddingHorizontal: 12 }]} onPress={handleSaveDetails}>
          <Text style={[styles.inspectBtnText, { color: COLORS.neutral.white, fontWeight: "700" }]}>Save</Text>
        </Pressable>
      </View>
    ) : (
      <Pressable style={[styles.inspectBtn, { backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100], borderColor: isDark ? colors.brand[500] : colors.brand[600], borderWidth: 1, paddingHorizontal: 10 }]} onPress={() => setIsEditingSection(true)}>
        <Lucide name="edit-2" size={12} color={isDark ? colors.brand[400] : colors.brand[700]} />
        <Text style={[styles.inspectBtnText, { color: isDark ? colors.brand[400] : colors.brand[700], fontWeight: "600" }]}>Edit</Text>
      </Pressable>
    )
  ) : null;

  return (
    <ScrollView style={styles.tabContent} showsVerticalScrollIndicator={false}>
      <View style={{ paddingHorizontal: SPACING[16], paddingTop: SPACING[16] }}>
        <HeroReviewHeader
          services={appliedServices}
          serviceName={app.serviceName || app.permitTitle || `${app.serviceCategory || app.category} Application`}
          category={app.serviceCategory || app.category}
          isExamService={isExamService}
          variantLabel={
            isCombinedTransaction && app.combinationLabel
              ? app.combinationLabel
              : effectiveVariant || app.serviceVariantName || "Standard"
          }
          applicationType={effectiveAppType ?? undefined}
          element={effectiveElements ?? undefined}
          scheduleSummaryText={scheduleSummaryText}
          mode={app.applicationType === "BULK" ? "Bulk" : "Single"}
          totalApplicants={app.applicantsList?.length || 1}
          isAssessmentOnly={app.isAssessmentOnly || app.intent === "AssessmentOnly"}
        />

        {isCombinedTransaction && (
          <View
            style={{
              marginTop: SPACING[10],
              padding: SPACING[12],
              borderRadius: 10,
              borderWidth: 1,
              borderColor: isDark ? "#065F46" : "#A7F3D0",
              backgroundColor: isDark ? "rgba(16, 185, 129, 0.12)" : "#ECFDF5",
              gap: 4,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Lucide name="layers" size={14} color={isDark ? "#34D399" : "#047857"} />
                <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, fontWeight: "700", color: isDark ? "#6EE7B7" : "#065F46" }}>
                  COMBINED NTC/ARTA FILING: {(app.combinationLabel || "Combined Application").toUpperCase()}
                </Text>
              </View>
              {app.artaProcessingTier ? (
                <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11, fontWeight: "600", color: isDark ? "#93C5FD" : "#1D4ED8" }}>
                  ARTA: {app.artaProcessingTier}
                </Text>
              ) : null}
            </View>
            <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11.5, color: isDark ? "#A7F3D0" : "#047857" }}>
              Unified single-transaction assessment with stacked component fees and consolidated single ₱30.00 DST.
              {app.includeDuplicate ? " Duplicate replacement included — verify Notarized Affidavit of Loss." : ""}
            </Text>
          </View>
        )}
        {app.priorLicenseSummary !== undefined && (
          <View
            style={{
              marginTop: SPACING[10],
              padding: SPACING[12],
              borderRadius: 10,
              borderWidth: 1,
              borderColor: isDark ? "#1E3A8A" : "#BFDBFE",
              backgroundColor: isDark ? "rgba(37, 99, 235, 0.12)" : "#EFF6FF",
              gap: 6,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Lucide name="refresh-cw" size={14} color={isDark ? "#60A5FA" : "#1D4ED8"} />
                <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, fontWeight: "700", color: isDark ? "#93C5FD" : "#1E3A8A" }}>
                  Renewed License Reference
                </Text>
              </View>
              {app.priorLicenseSummary.issuingRegionName ? (
                <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11, fontWeight: "600", color: isDark ? "#BFDBFE" : "#1D4ED8" }}>
                  Issued by {app.priorLicenseSummary.issuingRegionName}
                </Text>
              ) : null}
            </View>

            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14 }}>
              {app.priorLicenseSummary.licenseNumber ? (
                <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, color: isDark ? "#E2E8F0" : "#1E293B" }}>
                  License / Permit No.: <Text style={{ fontWeight: "700" }}>{app.priorLicenseSummary.licenseNumber}</Text>
                </Text>
              ) : null}
              {app.priorLicenseSummary.documentType ? (
                <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, color: isDark ? "#E2E8F0" : "#1E293B" }}>
                  Type: <Text style={{ fontWeight: "700" }}>{app.priorLicenseSummary.documentType}</Text>
                </Text>
              ) : null}
              {app.priorLicenseSummary.callSign ? (
                <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, color: isDark ? "#E2E8F0" : "#1E293B" }}>
                  Call Sign: <Text style={{ fontWeight: "700" }}>{app.priorLicenseSummary.callSign}</Text>
                </Text>
              ) : null}
              {app.priorLicenseSummary.issueDate ? (
                <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, color: isDark ? "#E2E8F0" : "#1E293B" }}>
                  Issued: <Text style={{ fontWeight: "700" }}>{new Date(app.priorLicenseSummary.issueDate).toLocaleDateString()}</Text>
                </Text>
              ) : null}
              {app.priorLicenseSummary.expiryDate ? (
                <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, color: isDark ? "#FCA5A5" : "#B91C1C" }}>
                  Expired: <Text style={{ fontWeight: "700" }}>{new Date(app.priorLicenseSummary.expiryDate).toLocaleDateString()}</Text>
                </Text>
              ) : null}
            </View>
          </View>
        )}
      </View>

      <View style={styles.infoBlock}>
        <Text style={[styles.fieldGroupLabel, { color: isDark ? colors.neutral[500] : colors.neutral[400] }]}>
          REFERENCE NUMBER
        </Text>
        <InfoRow label="Reference Number:" value={app.referenceNumber} isEditing={isEditingSection} editValue={refDraft} onEditChange={setRefDraft} />

        <Text style={[styles.fieldGroupLabel, { marginTop: SPACING[12], color: isDark ? colors.neutral[500] : colors.neutral[400] }]}>
          DOCUMENT NUMBER
        </Text>
        <InfoRow label="Application Number:" value={app.applicationNumber} isEditing={isEditingSection} editValue={applicationDraft} onEditChange={setApplicationDraft} />
      </View>

      {/* Consolidated Downloadable Forms & Official Documents Section (Row 95) */}
      <View
        style={{
          marginHorizontal: SPACING[16],
          marginBottom: SPACING[12],
          padding: SPACING[12],
          borderRadius: 10,
          borderWidth: 1,
          borderColor: isDark ? colors.neutral[700] : colors.neutral[200],
          backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50],
          gap: 10,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Lucide name="file-text" size={14} color={isDark ? colors.brand[400] : colors.brand[700]} />
            <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, fontWeight: "700", color: isDark ? colors.neutral[100] : colors.neutral[900] }}>
              Downloadable Forms
            </Text>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <Pressable
              onPress={() => setIsFormPdfPreviewOpen(true)}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 5,
                paddingHorizontal: 10,
                paddingVertical: 6,
                borderRadius: 7,
                backgroundColor: isDark ? colors.neutral[800] : colors.neutral.white,
                borderWidth: 1,
                borderColor: isDark ? colors.neutral[700] : colors.neutral[300],
              }}
            >
              <Lucide name="eye" size={12} color={isDark ? colors.brand[300] : colors.brand[700]} />
              <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11, fontWeight: "600", color: isDark ? colors.brand[300] : colors.brand[700] }}>
                View Application Form
              </Text>
            </Pressable>
            <Pressable
              onPress={() => void handleDownloadFormAction()}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 5,
                paddingHorizontal: 10,
                paddingVertical: 6,
                borderRadius: 7,
                backgroundColor: colors.brand[700],
              }}
            >
              <Lucide name="download" size={12} color={colors.neutral.white} />
              <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11, fontWeight: "600", color: colors.neutral.white }}>
                Download PDF
              </Text>
            </Pressable>
          </View>
        </View>

        {accountableForms.length > 0 && (
          <FormsAttachmentSection
            accountableForms={accountableForms}
            onViewForm={() => setIsFormPdfPreviewOpen(true)}
            onPrintForm={(form) => void handlePrintFormAction(form)}
            onDownloadForm={() => void handleDownloadFormAction()}
          />
        )}

        {Boolean(app.includeDuplicate) && (
          <View
            style={{
              padding: SPACING[10],
              borderRadius: 8,
              borderWidth: 1,
              borderColor: isDark ? colors.neutral[700] : "#BFDBFE",
              backgroundColor: isDark ? colors.neutral[800] : "#EFF6FF",
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 8,
            }}
          >
            <View style={{ flex: 1, minWidth: 180 }}>
              <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, fontWeight: "700", color: isDark ? colors.neutral[100] : "#1E3A8A" }}>
                Companion Form NTC 1-21 (Duplicate Replacement)
              </Text>
              <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11, color: isDark ? colors.neutral[400] : "#1D4ED8" }}>
                Supporting duplicate request sheet for COA / audit filing alongside the primary form.
            </Text>
          </View>
          <View style={{ flexDirection: "row", gap: 6 }}>
            <Pressable
              onPress={() => void handleOpenCompanionDuplicateForm(false)}
              style={[
                styles.inspectBtn,
                { backgroundColor: isDark ? colors.neutral[700] : COLORS.neutral.white, borderWidth: 1, borderColor: isDark ? colors.neutral[600] : "#93C5FD", paddingHorizontal: 10 },
              ]}
            >
              <Lucide name="printer" size={12} color={isDark ? colors.brand[400] : "#1D4ED8"} />
              <Text style={[styles.inspectBtnText, { color: isDark ? colors.brand[400] : "#1D4ED8", fontWeight: "600" }]}>
                Print 1-21
              </Text>
            </Pressable>
            <Pressable
              onPress={() => void handleOpenCompanionDuplicateForm(true)}
              style={[
                styles.inspectBtn,
                { backgroundColor: isDark ? colors.brand[600] : "#1D4ED8", paddingHorizontal: 10 },
              ]}
            >
              <Lucide name="download" size={12} color={COLORS.neutral.white} />
              <Text style={[styles.inspectBtnText, { color: COLORS.neutral.white, fontWeight: "600" }]}>
                Download
              </Text>
            </Pressable>
          </View>
        </View>
      )}
      </View>

      <ServiceNotesCard
        app={app}
        isEditable={isEditable}
        canAmend={canAmendServiceNotes}
        onUpdated={(nextNotes, nextNoteId) => {
          updateApplication(app.id, {
            serviceNotes: nextNotes,
            serviceNoteId: nextNoteId,
          });
        }}
      />

      {isCompanyApplication && (
        <CompanyDetailsSection
          app={app}
          isEditingSection={isEditingSection}
          emailDraft={emailDraft}
          setEmailDraft={setEmailDraft}
          compNameDraft={compNameDraft}
          setCompNameDraft={setCompNameDraft}
          compRegNoDraft={compRegNoDraft}
          setCompRegNoDraft={setCompRegNoDraft}
          compAddrDraft={compAddrDraft}
          setCompAddrDraft={setCompAddrDraft}
          editAction={editAction}
        />
      )}

      {app.applicationType === "BULK" && (app.applicantsList?.length ?? 0) > 0 && (
        <BulkApplicantsRosterSection
          app={app}
          localApplicants={app.applicantsList ?? []}
          isEditable={isEditable}
          onInspectApplicant={onInspectApplicant}
          onUpdateApplicantVerdict={handleUpdateApplicantVerdict}
          onBatchAction={handleBatchAction}
        />
      )}

      {app.applicationType !== "BULK" && (
        <PrimaryApplicantDetailsSection
          app={app}
          isCompanyApplication={isCompanyApplication}
          isEditingSection={isEditingSection}
          emailDraft={emailDraft}
          setEmailDraft={setEmailDraft}
          nameDraft={nameDraft}
          setNameDraft={setNameDraft}
          contactDraft={contactDraft}
          setContactDraft={setContactDraft}
          addressDraft={addressDraft}
          setAddressDraft={setAddressDraft}
          editAction={editAction}
          onInspectApplicant={onInspectApplicant}
        />
      )}
      <ApplicationFormPdfPreviewModal
        visible={isFormPdfPreviewOpen}
        app={app}
        canonicalForm={canonicalForm}
        onClose={() => setIsFormPdfPreviewOpen(false)}
      />
      <View style={{ height: 40 }} />
    </ScrollView>
  );
}
