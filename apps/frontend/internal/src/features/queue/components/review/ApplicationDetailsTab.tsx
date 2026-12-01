import React, { useState, useMemo, useEffect, useCallback } from "react";
import { View, Text, ScrollView, Pressable, Platform, Linking } from "react-native";
import { useTheme, COLORS, SPACING, Icon as Lucide, toast } from "@edge/ui";
import { applicationService, scheduleService, useAdminSchedules } from "@edge/api";
import { ApplicationDetailsTabProps } from "./reviewTypes";
import { InfoRow } from "./reviewComponents";
import { FormsAttachmentSection } from "./FormsAttachmentSection";
import { BulkApplicantsRosterSection } from "./BulkApplicantsRosterSection";
import { HeroReviewHeader } from "../HeroReviewHeader";
import { CompanyDetailsSection } from "./CompanyDetailsSection";
import { PrimaryApplicantDetailsSection } from "./PrimaryApplicantDetailsSection";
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
    if (!app.services?.length) {
      return [{
        name: defaultName,
        category: app.serviceCategory || app.category,
        variant: effectiveVariant || app.serviceVariantName || undefined,
        applicationType: effectiveAppType ?? undefined,
        element: effectiveElements ?? undefined,
      }];
    }
    const map = new Map<string, { id?: string; name: string; category?: string; variant?: string; applicationType?: string; element?: string }>();
    for (const s of app.services) {
      const name = s.serviceName || defaultName;
      const matchedApplicant = app.applicantsList?.find((a) => a.id === s.applicantId) || app.applicantsList?.[0];
      const itemFormFields = matchedApplicant?.formFieldValues?.length ? matchedApplicant.formFieldValues : app.formFieldValues;

      const itemVariant =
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

  const handleSaveDetails = () => {
    setIsEditingSection(false);
    updateApplication(app.id, {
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
  };

  const handleUpdateApplicantVerdict = (index: number, verdict: ApplicantVerdictType, remarks?: string) => {
    const list = [...(app.applicantsList ?? [])];
    const target = list[index];
    if (target) {
      list[index] = { ...target, status: verdict, evaluationRemarks: remarks ?? target.evaluationRemarks };
      updateApplication(app.id, { applicantsList: list });
      toast.success(`Applicant #${index + 1} marked as ${verdict}.`);
    }
  };

  const handleBatchAction = (action: BatchActionType) => {
    const targetVerdict: ApplicantVerdictType = action === "MarkAllComplete" ? "Complete" : "ForEndorsement";
    const list = (app.applicantsList ?? []).map((a: ApplicantItem) => ({ ...a, status: targetVerdict }));
    updateApplication(app.id, { applicantsList: list });
    toast.success(`All ${list.length} applicants marked as ${targetVerdict}.`);
  };

  const accountableForms = app.forms.filter((f: ApplicationFormAttachment) => f.section === "ACCOUNTABLE FORM");
  const existingDownloadForms = app.forms.filter((f: ApplicationFormAttachment) => f.section === "DOWNLOAD FORM");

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

  const downloadForms = useMemo<ApplicationFormAttachment[]>(() => {
    if (existingDownloadForms.length > 0) return existingDownloadForms;
    if (!canonicalForm) return [];
    return [
      {
        name: `${canonicalForm.formNumber} — ${canonicalForm.title}.pdf`,
        section: "DOWNLOAD FORM",
        canView: true,
        canPrint: true,
        canDownload: true,
        canRefresh: false,
      },
    ];
  }, [existingDownloadForms, canonicalForm]);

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
          variantLabel={effectiveVariant || app.serviceVariantName || "Standard"}
          applicationType={effectiveAppType ?? undefined}
          element={effectiveElements ?? undefined}
          scheduleSummaryText={scheduleSummaryText}
          mode={app.applicationType === "BULK" ? "Bulk" : "Single"}
          totalApplicants={app.applicantsList?.length || 1}
          isAssessmentOnly={app.isAssessmentOnly || app.intent === "AssessmentOnly"}
        />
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

      <FormsAttachmentSection
        accountableForms={accountableForms}
        downloadForms={downloadForms}
        onViewForm={() => setIsFormPdfPreviewOpen(true)}
        onPrintForm={(form) => void handlePrintFormAction(form)}
        onDownloadForm={() => void handleDownloadFormAction()}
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
