import React, { useState } from "react";
import { Platform } from "react-native";
import { useUser, useAuth } from "@clerk/expo";
import { apiClient } from "@edge/api";
import { useApi } from "../../../../shared/hooks/useApi";
import { extractApiErrorMessage } from "../../../../shared/components/Toast";
import { NTCService } from "../../data/servicesData";
import {
  serializeCertificateApplicant,
} from "../../certificates";
export * from "../types/generalApplicantTypes";
import {
  GeneralApplicantData,
  initialGeneralApplicant,
  TenantInfo,
  OfficeInfo,
  ExamScheduleItem,
} from "../types/generalApplicantTypes";
import { isValidContactNumber, isValidEmailAddress } from "../../../../shared/helpers/fieldValidators";
import { extractUserProfile } from "../../../../shared/utils/userProfileHelper";
import { uploadRequirementsAfterSubmit } from "../helpers/requirementUploadHelper";
import {
  filterVisibleRequirementsForTenant,
  filterVisibleTenantsForService,
  filterVisibleVariantsForTenant,
  isAssessmentApplicationsAllowedForTenant,
  isCombinationApplicationsAllowedForTenant,
  parseClientServiceVisibility,
} from "../helpers/serviceVisibilityHelper";
import {
  mergeCombinationRequirements,
  CombinationRequirementInput,
} from "../helpers/combinationApplicationHelper";
import { isScheduleOpenForFiling } from "../components/ExamScheduleCard";
import { useServiceForm } from "./useServiceForm";
import {
  evaluateVisibilityCondition,
  isFieldRowVisible,
  isSectionVisibleForRole,
  resolveEffectiveFieldPolicy,
  resolveFieldForContext,
  extractSectionRepeatConfig,
  getRepeatableSectionInstanceCount,
  buildInstanceEvaluationValues,
  getFieldInstanceValue,
  serializeSectionInstanceValues,
  FormEvaluationContext,
} from "../../../../shared/components/dynamic-form/dynamicFormUtils";

const isGuid = (val?: string | null): boolean => {
  if (!val || typeof val !== "string") return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim());
};



export interface ServiceVariantInfo {
  id: string;
  name?: string;
  type?: string;
  description?: string;
  code?: string;
  [key: string]: unknown;
}

export interface ServiceVariantElementInfo {
  id: string;
  code?: string;
  description?: string;
  name?: string;
  [key: string]: unknown;
}

import {
  ServiceRequirementItem,
  isGeneralApplicantComplete,
  isRequirementMandatory,
  isRequirementUploaded,
} from "../helpers/applicantValidationHelper";
export * from "../helpers/applicantValidationHelper";

export interface UseGeneralServiceWizardOptions {
  service: NTCService;
  selectedRegionId?: string | null;
  setSelectedRegionId?: (id: string) => void;
  selectedOfficeId?: string | null;
  setSelectedOfficeId?: (id: string) => void;
  selectedScheduleId?: string | null;
  setSelectedScheduleId?: (id: string | null) => void;
  appMode?: "SINGLE" | "BULK" | "";
  applicants?: GeneralApplicantData[];
  setApplicants?: React.Dispatch<React.SetStateAction<GeneralApplicantData[]>>;
  currentApplicantIndex?: number;
  step?: number;
  existingDraftId?: string | null;
}

export function useGeneralServiceWizard(
  optionsOrService: UseGeneralServiceWizardOptions | NTCService,
  stepArg: number = 1
) {
  const api = useApi();
  const { user: clerkUser } = useUser();
  const { getToken } = useAuth();

  const isOptionsObject = typeof optionsOrService === "object" && "service" in optionsOrService;
  const service = isOptionsObject ? (optionsOrService as UseGeneralServiceWizardOptions).service : (optionsOrService as NTCService);
  const currentStep = isOptionsObject ? ((optionsOrService as UseGeneralServiceWizardOptions).step || 1) : stepArg;
  const appMode = isOptionsObject ? (optionsOrService as UseGeneralServiceWizardOptions).appMode : undefined;
  const existingDraftId = "service" in optionsOrService ? (optionsOrService.existingDraftId ?? null) : null;

  const [localApplicantIndex, setLocalApplicantIndex] = useState(0);
  const [localApplicants, setLocalApplicants] = useState<GeneralApplicantData[]>([
    initialGeneralApplicant(1),
  ]);

  const currentApplicantIndex = isOptionsObject && (optionsOrService as UseGeneralServiceWizardOptions).currentApplicantIndex !== undefined
    ? (optionsOrService as UseGeneralServiceWizardOptions).currentApplicantIndex!
    : localApplicantIndex;

  const applicants = isOptionsObject && (optionsOrService as UseGeneralServiceWizardOptions).applicants !== undefined
    ? (optionsOrService as UseGeneralServiceWizardOptions).applicants!
    : localApplicants;

  const setApplicants = isOptionsObject && (optionsOrService as UseGeneralServiceWizardOptions).setApplicants !== undefined
    ? (optionsOrService as UseGeneralServiceWizardOptions).setApplicants!
    : setLocalApplicants;

  const [localRegionId, setLocalRegionId] = useState<string>("");
  const [localOfficeId, setLocalOfficeId] = useState<string>("");

  const selectedRegionId = isOptionsObject && (optionsOrService as UseGeneralServiceWizardOptions).selectedRegionId !== undefined
    ? ((optionsOrService as UseGeneralServiceWizardOptions).selectedRegionId || "")
    : localRegionId;

  const setSelectedRegionId = isOptionsObject && (optionsOrService as UseGeneralServiceWizardOptions).setSelectedRegionId !== undefined
    ? (optionsOrService as UseGeneralServiceWizardOptions).setSelectedRegionId!
    : setLocalRegionId;

  const selectedOfficeId = isOptionsObject && (optionsOrService as UseGeneralServiceWizardOptions).selectedOfficeId !== undefined
    ? ((optionsOrService as UseGeneralServiceWizardOptions).selectedOfficeId || "")
    : localOfficeId;

  const setSelectedOfficeId = isOptionsObject && (optionsOrService as UseGeneralServiceWizardOptions).setSelectedOfficeId !== undefined
    ? (optionsOrService as UseGeneralServiceWizardOptions).setSelectedOfficeId!
    : setLocalOfficeId;

  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
  const [isAgreedToTerms, setIsAgreedToTerms] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isFeedbackModalOpen, setIsFeedbackModalOpen] = useState(false);
  const [feedbackRating, setFeedbackRating] = useState(0);
  const [feedbackComment, setFeedbackComment] = useState("");
  const [filingIntent, setFilingIntent] = useState<"Regular" | "AssessmentOnly">("Regular");

  const [rawTenants, setRawTenants] = useState<TenantInfo[]>([]);
  const [loadingTenants, setLoadingTenants] = useState(false);
  const [offices, setOffices] = useState<OfficeInfo[]>([]);
  const [loadingOffices, setLoadingOffices] = useState(false);

  const { data: clientVisibilityRaw, mutate: mutateClientVisibility } = api.useQuery<unknown>(
    "/api/v2/services/client-visibility",
    {
      revalidateOnFocus: true,
      revalidateOnReconnect: true,
      revalidateOnMount: true,
      dedupingInterval: 1000,
    }
  );
  const clientVisibility = React.useMemo(
    () => parseClientServiceVisibility(clientVisibilityRaw),
    [clientVisibilityRaw]
  );

  const tenants = React.useMemo(
    () => filterVisibleTenantsForService(rawTenants, service?.id, clientVisibility),
    [rawTenants, service?.id, clientVisibility]
  );

  const allowCombinationApplications = React.useMemo(
    () => isCombinationApplicationsAllowedForTenant(selectedRegionId, clientVisibility),
    [selectedRegionId, clientVisibility]
  );

  const isClientVisibilityLoaded = clientVisibilityRaw !== undefined;
  const allowAssessmentApplications = React.useMemo(() => {
    if (!isClientVisibilityLoaded || selectedRegionId.trim().length === 0) {
      return false;
    }
    return isAssessmentApplicationsAllowedForTenant(selectedRegionId, clientVisibility);
  }, [isClientVisibilityLoaded, selectedRegionId, clientVisibility]);

  // Revalidate regional client-visibility rules whenever the user changes Regional Office
  React.useEffect(() => {
    if (selectedRegionId.trim().length > 0) {
      void mutateClientVisibility();
    }
  }, [selectedRegionId, mutateClientVisibility]);

  // If the user switches to a Regional Office that has disabled Applications for Assessment,
  // automatically reset filingIntent back to Regular (Official Application).
  React.useEffect(() => {
    if (!allowAssessmentApplications && filingIntent === "AssessmentOnly") {
      setFilingIntent("Regular");
    }
  }, [allowAssessmentApplications, filingIntent]);

  // If the user switches to a Regional Office where Combination Applications are disabled (default),
  // automatically clear any combination modifiers so each action is filed separately.
  React.useEffect(() => {
    if (allowCombinationApplications) return;
    setApplicants((prev) => {
      const hasAnyCombo = prev.some(
        (app) =>
          Boolean(app.secondaryServiceVariantId) ||
          Boolean(app.includeModification) ||
          Boolean(app.includeDuplicate)
      );
      if (!hasAnyCombo) return prev;
      return prev.map((app) => ({
        ...app,
        secondaryServiceVariantId: undefined,
        secondaryServiceVariantName: undefined,
        includeModification: false,
        includeDuplicate: false,
      }));
    });
  }, [allowCombinationApplications, setApplicants]);

  React.useEffect(() => {
    if (rawTenants.length === 0) return;
    if (selectedRegionId && !tenants.some((t) => t.id === selectedRegionId)) {
      setSelectedRegionId("");
    }
  }, [rawTenants.length, tenants, selectedRegionId]);

  // Examination Schedule State
  const isExamService = Boolean(
    service?.category?.toLowerCase()?.includes("exam") ||
    service?.categoryCode?.toLowerCase()?.includes("exam") ||
    service?.serviceCategoryCode?.toLowerCase()?.includes("exam") ||
    service?.title?.toLowerCase()?.includes("exam") ||
    service?.title?.toLowerCase()?.includes("admission") ||
    service?.title?.toLowerCase()?.includes("operator examination") ||
    service?.serviceCategory?.type === "Exam" ||
    service?.serviceCategory?.type === 1 ||
    service?.code === "NTC_1_01" ||
    service?.id === "50000000-0000-0000-0000-000000000001"
  );
  const [schedules, setSchedules] = useState<ExamScheduleItem[]>([]);
  const [loadingSchedules, setLoadingSchedules] = useState(false);
  const [localScheduleId, setLocalScheduleId] = useState<string | null>(null);

  const selectedScheduleId = isOptionsObject && (optionsOrService as UseGeneralServiceWizardOptions).selectedScheduleId !== undefined
    ? ((optionsOrService as UseGeneralServiceWizardOptions).selectedScheduleId ?? null)
    : localScheduleId;

  const setSelectedScheduleId = isOptionsObject && (optionsOrService as UseGeneralServiceWizardOptions).setSelectedScheduleId !== undefined
    ? ((optionsOrService as UseGeneralServiceWizardOptions).setSelectedScheduleId ?? setLocalScheduleId)
    : setLocalScheduleId;

  // Fetch Examination Schedules when Region changes for exam services
  React.useEffect(() => {
    let active = true;
    async function fetchSchedules() {
      if (!isExamService || !selectedRegionId || !service?.id) {
        if (active) setSchedules([]);
        return;
      }
      setLoadingSchedules(true);
      try {
        const data = await api
          .get<unknown>(
            `/api/v2/schedules/client-view?serviceId=${service.id}&tenantId=${selectedRegionId}&pageSize=50`
          )
          .catch(async () => {
            return await api
              .get<unknown>(
                `/api/v2/schedules?serviceId=${service.id}&tenantId=${selectedRegionId}&pageSize=50`
              )
              .catch(() => null);
          });

        if (!active) return;
        if (!data) {
          setSchedules([]);
          return;
        }

        const dataObj = typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {};
        const rawItems = Array.isArray(data)
          ? data
          : Array.isArray(dataObj.items)
            ? (dataObj.items as unknown[])
            : Array.isArray(dataObj.data)
              ? (dataObj.data as unknown[])
              : [];

        const mappedSchedules: ExamScheduleItem[] = rawItems.map((rawItem: unknown) => {
          const item = typeof rawItem === "object" && rawItem !== null ? (rawItem as Record<string, unknown>) : {};
          const itemDate = typeof item.scheduledDate === "string" ? item.scheduledDate : undefined;
          const itemStart = typeof item.startTime === "string" ? item.startTime : undefined;
          const itemEnd = typeof item.endTime === "string" ? item.endTime : undefined;

          const startD = typeof item.startDate === "string" ? new Date(item.startDate) : new Date();
          const endD = typeof item.endDate === "string" ? new Date(item.endDate) : new Date();
          const scheduledDate = itemDate && itemDate.length > 0
            ? itemDate
            : !isNaN(startD.getTime())
              ? startD.toLocaleDateString("en-US", {
                weekday: "short",
                month: "short",
                day: "numeric",
                year: "numeric",
              })
              : "TBA";
          const startTime = itemStart && itemStart.length > 0
            ? itemStart
            : !isNaN(startD.getTime())
              ? startD.toLocaleTimeString("en-US", {
                hour: "numeric",
                minute: "2-digit",
                hour12: true,
              })
              : "08:00 AM";
          const endTime = itemEnd && itemEnd.length > 0
            ? itemEnd
            : !isNaN(endD.getTime())
              ? endD.toLocaleTimeString("en-US", {
                hour: "numeric",
                minute: "2-digit",
                hour12: true,
              })
              : "12:00 PM";

          return {
            id: String(item.id || ""),
            scheduledDate,
            startTime,
            endTime,
            venue: typeof item.venue === "string" ? item.venue : "NTC Regional Examination Center",
            maximumSlots: typeof item.maximumSlots === "number" ? item.maximumSlots : undefined,
            availableSlots: typeof item.availableSlots === "number" ? item.availableSlots : undefined,
            description: typeof item.description === "string" ? item.description : typeof item.remarks === "string" ? item.remarks : undefined,
            startDate: typeof item.startDate === "string" ? item.startDate : undefined,
            endDate: typeof item.endDate === "string" ? item.endDate : undefined,
            startApplication: typeof item.startApplication === "string" ? item.startApplication : undefined,
            endApplication: typeof item.endApplication === "string" ? item.endApplication : typeof item.applicationDeadline === "string" ? item.applicationDeadline : undefined,
            applicationDeadline: typeof item.applicationDeadline === "string" ? item.applicationDeadline : typeof item.endApplication === "string" ? item.endApplication : undefined,
            regionName: typeof item.regionName === "string" ? item.regionName : typeof item.tenantName === "string" ? item.tenantName : undefined,
            tenantName: typeof item.tenantName === "string" ? item.tenantName : typeof item.regionName === "string" ? item.regionName : undefined,
            serviceName: typeof item.serviceName === "string" ? item.serviceName : undefined,
            title: typeof item.title === "string" ? item.title : undefined,
            remarks: typeof item.remarks === "string" ? item.remarks : typeof item.description === "string" ? item.description : undefined,
          };
        });
        setSchedules(mappedSchedules);
        const currentSelectedSched = mappedSchedules.find((s) => s.id === selectedScheduleId);
        if (!currentSelectedSched || !isScheduleOpenForFiling(currentSelectedSched)) {
          const firstOpenSchedule = mappedSchedules.find((s) => isScheduleOpenForFiling(s));
          setSelectedScheduleId(firstOpenSchedule ? firstOpenSchedule.id : null);
        }
      } catch (err) {
        console.warn("[useGeneralServiceWizard] Failed to fetch exam schedules:", err);
        if (active) setSchedules([]);
      } finally {
        if (active) setLoadingSchedules(false);
      }
    }
    fetchSchedules();
    return () => { active = false; };
  }, [isExamService, selectedRegionId, service?.id]);

  const [rawVariants, setRawVariants] = useState<ServiceVariantInfo[]>([]);
  const [loadingVariants, setLoadingVariants] = useState(false);
  const [variantElements, setVariantElements] = useState<ServiceVariantElementInfo[]>([]);
  const [loadingElements, setLoadingElements] = useState(false);

  const variants = React.useMemo(
    () => filterVisibleVariantsForTenant(rawVariants, selectedRegionId, clientVisibility),
    [rawVariants, selectedRegionId, clientVisibility]
  );

  // Fetch variants when service changes so variant names are available across all steps (including Step 5 review)
  React.useEffect(() => {
    let active = true;
    const fetchServiceVariants = async () => {
      if (!service?.id) return;
      try {
        setLoadingVariants(true);
        const varRes = await api.get<unknown>(`/api/v2/services/${service.id}/variants`).catch(() => null);
        if (active) {
          let fetchedVariants: ServiceVariantInfo[] = [];
          const resObj = typeof varRes === "object" && varRes !== null ? (varRes as Record<string, unknown>) : {};
          if (resObj.succeeded && Array.isArray(resObj.data)) {
            fetchedVariants = resObj.data as ServiceVariantInfo[];
          } else if (Array.isArray(varRes)) {
            fetchedVariants = varRes as ServiceVariantInfo[];
          } else if (Array.isArray(resObj.items)) {
            fetchedVariants = resObj.items as ServiceVariantInfo[];
          }
          setRawVariants(fetchedVariants);
        }
      } catch (err) {
        console.warn("Failed to fetch service variants:", err);
      } finally {
        if (active) setLoadingVariants(false);
      }
    };
    fetchServiceVariants();
    return () => { active = false; };
  }, [service?.id]);

  // Keep selected applicant variant aligned with visible variants for the active regional office
  React.useEffect(() => {
    if (variants.length === 0) return;

    const buildReadableVariantName = (v: ServiceVariantInfo): string => {
      const desc = (v.description || v.name || "").trim();
      const typeStr =
        v.type &&
          typeof v.type === "string" &&
          v.type.toUpperCase() !== "NA" &&
          v.type.toUpperCase() !== "N/A"
          ? v.type.toUpperCase()
          : "";
      if (desc.length > 0 && typeStr.length > 0) {
        return desc.toUpperCase().includes(`(${typeStr})`) ? desc : `${desc} (${typeStr})`;
      }
      return desc || typeStr || "";
    };

    const firstVariant = variants[0];
    if (!firstVariant) return;

    setApplicants((prev) => {
      const firstCohortVariantId = prev.find((a) => Boolean(a.selectedVariantId))?.selectedVariantId;
      const cohortVariantObj =
        variants.find(
          (v) =>
            firstCohortVariantId !== undefined &&
            String(v.id).toLowerCase() === String(firstCohortVariantId).toLowerCase()
        ) || firstVariant;
      const cohortVariantName = buildReadableVariantName(cohortVariantObj);

      let changed = false;
      const next = prev.map((app) => {
        const matched = app.selectedVariantId
          ? variants.find(
              (v) => String(v.id).toLowerCase() === String(app.selectedVariantId).toLowerCase()
            )
          : undefined;
        if (!matched) {
          changed = true;
          return {
            ...app,
            selectedVariantId: cohortVariantObj.id,
            selectedVariantName: cohortVariantName,
          };
        }
        if (!app.selectedVariantName) {
          changed = true;
          return {
            ...app,
            selectedVariantName: buildReadableVariantName(matched),
          };
        }
        return app;
      });
      return changed ? next : prev;
    });
  }, [variants]);

  const activeApplicant = applicants[currentApplicantIndex] || initialGeneralApplicant(1);
  const cohortSelectedVariantId =
    activeApplicant.selectedVariantId ||
    applicants.find((a) => Boolean(a.selectedVariantId))?.selectedVariantId ||
    null;
  const effectiveVariantId = cohortSelectedVariantId || (variants[0] ? variants[0].id : null);
  const effectiveSecondaryVariantId = allowCombinationApplications
    ? (activeApplicant.secondaryServiceVariantId ||
      applicants.find((a) => Boolean(a.secondaryServiceVariantId))?.secondaryServiceVariantId ||
      null)
    : null;
  const effectiveIncludeModification = allowCombinationApplications
    ? Boolean(
        activeApplicant.includeModification ||
        applicants.some((a) => Boolean(a.includeModification))
      )
    : false;
  const effectiveIncludeDuplicate = allowCombinationApplications
    ? Boolean(
        activeApplicant.includeDuplicate ||
        applicants.some((a) => Boolean(a.includeDuplicate))
      )
    : false;
  const createdDraftIdRef = React.useRef<string | null>(null);
  const { form } = useServiceForm(service?.id, effectiveVariantId);

  React.useEffect(() => {
    let active = true;
    const fetchVariantElements = async () => {
      if ((currentStep !== 2 && currentStep !== 3) || !effectiveVariantId || !service?.id) {
        if (active) setVariantElements([]);
        return;
      }
      try {
        setLoadingElements(true);
        const elRes = await api
          .get<unknown>(`/api/v2/service-variant-elements?serviceVariantId=${effectiveVariantId}`)
          .catch(async () => {
            return await api.get<unknown>(`/api/v2/services/${service.id}/variants/${effectiveVariantId}/elements`).catch(() => null);
          });

        if (active) {
          const elObj = typeof elRes === "object" && elRes !== null ? (elRes as Record<string, unknown>) : {};
          if (elObj.succeeded && Array.isArray(elObj.data)) {
            setVariantElements(elObj.data as ServiceVariantElementInfo[]);
          } else if (Array.isArray(elRes)) {
            setVariantElements(elRes as ServiceVariantElementInfo[]);
          } else if (Array.isArray(elObj.items)) {
            setVariantElements(elObj.items as ServiceVariantElementInfo[]);
          } else {
            setVariantElements([]);
          }
        }
      } catch (err) {
        console.warn("Failed to fetch variant elements:", err);
        if (active) setVariantElements([]);
      } finally {
        if (active) setLoadingElements(false);
      }
    };
    fetchVariantElements();
    return () => { active = false; };
  }, [currentStep, effectiveVariantId, service?.id]);

  // Fetch variant requirements when variant or service changes
  const [variantRequirements, setVariantRequirements] = useState<Array<ServiceRequirementItem | string>>([]);
  const [loadingRequirements, setLoadingRequirements] = useState(false);

  React.useEffect(() => {
    let active = true;
    const fetchVariantRequirements = async () => {
      if (!service?.id) return;
      if (!effectiveVariantId) {
        if (active) {
          setVariantRequirements(service.requirements || []);
        }
        return;
      }
      try {
        setLoadingRequirements(true);
        const isCombinedRequest =
          Boolean(effectiveSecondaryVariantId) ||
          effectiveIncludeModification ||
          effectiveIncludeDuplicate;

        if (isCombinedRequest && isGuid(service.id) && isGuid(effectiveVariantId)) {
          const queryParts = [`primaryVariantId=${encodeURIComponent(effectiveVariantId)}`];
          if (effectiveSecondaryVariantId && isGuid(effectiveSecondaryVariantId)) {
            queryParts.push(`secondaryVariantId=${encodeURIComponent(effectiveSecondaryVariantId)}`);
          }
          if (effectiveIncludeModification) {
            queryParts.push("includeModification=true");
          }
          if (effectiveIncludeDuplicate) {
            queryParts.push("includeDuplicate=true");
          }
          if (selectedRegionId && isGuid(selectedRegionId)) {
            queryParts.push(`tenantId=${encodeURIComponent(selectedRegionId)}`);
          }

          const comboRes = await api
            .get<unknown>(`/api/v2/services/${service.id}/combination-requirements?${queryParts.join("&")}`)
            .catch(() => null);

          if (active && comboRes && typeof comboRes === "object" && comboRes !== null) {
            const comboEnvelope = "data" in comboRes && typeof comboRes.data === "object" && comboRes.data !== null
              ? comboRes.data
              : comboRes;
            if (
              comboEnvelope !== null &&
              typeof comboEnvelope === "object" &&
              "requirements" in comboEnvelope &&
              Array.isArray(comboEnvelope.requirements) &&
              comboEnvelope.requirements.length > 0
            ) {
              const mappedCombo: ServiceRequirementItem[] = comboEnvelope.requirements.map((entry: unknown) => {
                const eObj = typeof entry === "object" && entry !== null ? entry : {};
                const reqNested =
                  "requirement" in eObj && typeof eObj.requirement === "object" && eObj.requirement !== null
                    ? eObj.requirement
                    : null;
                const reqId =
                  "requirementId" in eObj && typeof eObj.requirementId === "string"
                    ? eObj.requirementId
                    : "id" in eObj && typeof eObj.id === "string"
                      ? eObj.id
                      : undefined;
                const svrId =
                  "serviceVariantRequirementId" in eObj && typeof eObj.serviceVariantRequirementId === "string"
                    ? eObj.serviceVariantRequirementId
                    : undefined;
                const nameStr =
                  reqNested !== null && "name" in reqNested && typeof reqNested.name === "string"
                    ? reqNested.name
                    : "name" in eObj && typeof eObj.name === "string"
                      ? eObj.name
                      : "Requirement";
                const rawDesc =
                  reqNested !== null && "description" in reqNested && typeof reqNested.description === "string"
                    ? reqNested.description
                    : undefined;
                const subNote =
                  "substitutionNote" in eObj && typeof eObj.substitutionNote === "string"
                    ? eObj.substitutionNote
                    : undefined;
                const isSubstituted =
                  "substitutedByAffidavitOfLoss" in eObj && eObj.substitutedByAffidavitOfLoss === true;
                const isReqBool =
                  "isRequired" in eObj && typeof eObj.isRequired === "boolean" ? eObj.isRequired : true;

                return {
                  id: reqId,
                  serviceVariantRequirementId: svrId,
                  name: nameStr,
                  description: isSubstituted
                    ? [rawDesc, subNote].filter((s): s is string => typeof s === "string" && s.length > 0).join(" — ")
                    : rawDesc,
                  isRequired: isReqBool,
                  substitutedByAffidavitOfLoss: isSubstituted,
                  substitutionNote: subNote,
                };
              });
              setVariantRequirements(mappedCombo);
              return;
            }
          }
        }

        const reqRes = await api
          .get<unknown>(`/api/v2/services/${service.id}/requirements?variantId=${effectiveVariantId || ""}`)
          .catch(async () => {
            return await api.get<unknown>(`/api/v2/service-variant-requirements?serviceVariantId=${effectiveVariantId || ""}`).catch(() => null);
          });

        if (active) {
          let list: Array<ServiceRequirementItem | string> = [];
          const resObj = typeof reqRes === "object" && reqRes !== null ? (reqRes as Record<string, unknown>) : {};
          const rawItems =
            resObj.succeeded && Array.isArray(resObj.data)
              ? (resObj.data as unknown[])
              : Array.isArray(reqRes)
                ? (reqRes as unknown[])
                : Array.isArray(resObj.items)
                  ? (resObj.items as unknown[])
                  : [];

          const visibleRawItems = filterVisibleRequirementsForTenant(
            rawItems,
            selectedRegionId,
            clientVisibility
          );

          if (visibleRawItems.length > 0) {
            list = visibleRawItems.map((r: unknown) => {
              if (typeof r === "string") return r;
              const rObj = typeof r === "object" && r !== null ? (r as Record<string, unknown>) : {};
              const idStr = typeof rObj.id === "string" ? rObj.id : typeof rObj.requirementId === "string" ? rObj.requirementId : undefined;
              const svrIdStr = typeof rObj.serviceVariantRequirementId === "string" ? rObj.serviceVariantRequirementId : undefined;
              const nameStr = typeof rObj.name === "string" ? rObj.name : typeof rObj.title === "string" ? rObj.title : typeof rObj.description === "string" ? rObj.description : "Requirement";
              const descStr = typeof rObj.description === "string" ? rObj.description : undefined;
              const isReqBool = typeof rObj.isRequired === "boolean" ? rObj.isRequired : true;

              return {
                id: idStr,
                serviceVariantRequirementId: svrIdStr,
                name: nameStr,
                description: descStr,
                isRequired: isReqBool,
              };
            });
          }

          if (rawItems.length === 0 && list.length === 0 && service.requirements && Array.isArray(service.requirements) && service.requirements.length > 0) {
            list = service.requirements;
          }

          if (effectiveIncludeDuplicate) {
            const normalizedInputs: CombinationRequirementInput[] = list.map((item) =>
              typeof item === "string"
                ? { name: item, isRequired: true }
                : {
                    id: item.id,
                    serviceVariantRequirementId:
                      typeof item.serviceVariantRequirementId === "string"
                        ? item.serviceVariantRequirementId
                        : undefined,
                    name: item.name,
                    label: item.label,
                    title: item.title,
                    description: item.description,
                    isRequired: item.isRequired,
                  }
            );
            list = mergeCombinationRequirements(normalizedInputs, [], true);
          }

          setVariantRequirements(list.filter(Boolean));
        }
      } catch (err) {
        console.warn("Failed to fetch variant requirements:", err);
      } finally {
        if (active) setLoadingRequirements(false);
      }
    };
    fetchVariantRequirements();
    return () => { active = false; };
  }, [
    effectiveVariantId,
    effectiveSecondaryVariantId,
    effectiveIncludeModification,
    effectiveIncludeDuplicate,
    service?.id,
    selectedRegionId,
    clientVisibility,
  ]);

  // Pre-fill user profile for single application (once on mount/auth)
  const hasPrefilledProfileRef = React.useRef(false);
  React.useEffect(() => {
    let active = true;
    async function loadUserProfileForPrefill() {
      if (!clerkUser || hasPrefilledProfileRef.current || appMode === "BULK") return;
      hasPrefilledProfileRef.current = true;

      // 1. Initial prefill from local storage / Clerk metadata
      const initialProfile = extractUserProfile(clerkUser, null);
      setApplicants((prev) =>
        prev.map((app, idx) => {
          if (idx !== 0) return app;
          const isBlank = !app.firstName && !app.lastName && !app.email && !app.contactNo && !app.selectedVariantId;
          const repFirst = app.representativeFirstName || initialProfile.representativeFirstName || initialProfile.firstName || initialProfile.fullName.split(" ")[0] || "";
          const repMiddle = app.representativeMiddleName || initialProfile.representativeMiddleName || initialProfile.middleName || "";
          const repLast = app.representativeLastName || initialProfile.representativeLastName || initialProfile.lastName || initialProfile.fullName.split(" ").slice(1).join(" ") || "";
          const repSuffix = app.representativeSuffix || initialProfile.representativeSuffix || initialProfile.suffix || "";
          const repName = app.representativeName || initialProfile.representativeName || [repFirst, repMiddle, repLast, repSuffix].filter(Boolean).join(" ") || initialProfile.fullName;
          const repPos = app.representativePosition || initialProfile.designation || initialProfile.position || "";
          const initialStreet = [initialProfile.unit, initialProfile.street].filter(Boolean).join(", ");
          return {
            ...app,
            firstName: app.firstName || initialProfile.firstName,
            lastName: app.lastName || initialProfile.lastName,
            middleName: app.middleName || initialProfile.middleName,
            suffix: app.suffix || initialProfile.suffix,
            email: app.email || initialProfile.email,
            contactNo: app.contactNo || initialProfile.phone,
            sex: app.sex || initialProfile.sex,
            civilStatus: app.civilStatus || initialProfile.civilStatus,
            nationality: app.nationality || initialProfile.nationality,
            zipCode: app.zipCode || initialProfile.zipCode,
            street: app.street || initialStreet,
            address: app.address || initialStreet,
            region: app.region || initialProfile.region,
            province: app.province || initialProfile.province,
            city: app.city || initialProfile.city,
            barangay: app.barangay || initialProfile.barangay,
            schoolName: isExamService ? (app.schoolName || initialProfile.schoolAttended) : app.schoolName,
            courseDegree: isExamService ? (app.courseDegree || initialProfile.courseTaken) : app.courseDegree,
            yearGraduated: isExamService ? (app.yearGraduated || initialProfile.yearGraduated) : app.yearGraduated,
            birthYear: isBlank ? initialProfile.birthYear : app.birthYear,
            birthMonth: isBlank ? initialProfile.birthMonth : app.birthMonth,
            birthDay: isBlank ? initialProfile.birthDay : app.birthDay,
            companyName: app.applicantType === "company" ? (app.companyName || initialProfile.companyName) : (app.companyName || ""),
            representativeFirstName: repFirst,
            representativeMiddleName: repMiddle,
            representativeLastName: repLast,
            representativeSuffix: repSuffix,
            representativeName: repName,
            representativePosition: repPos,
            dtiSecRegistration: app.dtiSecRegistration || "",
          };
        })
      );

      // 2. Enrich from backend database /api/v2/users/profile
      try {
        const dbRes = await api.get<unknown>("/api/v2/users/profile").catch((err) => {
          console.warn("[GeneralServiceWizard] Notice: Backend profile fetch failed or returned non-200. Using Clerk/local profile fallbacks.", err);
          return null;
        });
        if (!active || !dbRes) return;
        const resObj = typeof dbRes === "object" && dbRes !== null ? (dbRes as Record<string, unknown>) : {};
        const dbUser = (resObj.data && typeof resObj.data === "object") ? (resObj.data as Record<string, unknown>) : resObj;
        if (!dbUser) return;

        const enriched = extractUserProfile(clerkUser, dbUser);
        setApplicants((prev) =>
          prev.map((app, idx) => {
            if (idx !== 0) return app;
            const isBlank = !app.firstName && !app.lastName && !app.email && !app.contactNo && !app.selectedVariantId;
            const repFirst = app.representativeFirstName || enriched.representativeFirstName || enriched.firstName || enriched.fullName.split(" ")[0] || "";
            const repMiddle = app.representativeMiddleName || enriched.representativeMiddleName || enriched.middleName || "";
            const repLast = app.representativeLastName || enriched.representativeLastName || enriched.lastName || enriched.fullName.split(" ").slice(1).join(" ") || "";
            const repSuffix = app.representativeSuffix || enriched.representativeSuffix || enriched.suffix || "";
            const repName = app.representativeName || enriched.representativeName || [repFirst, repMiddle, repLast, repSuffix].filter(Boolean).join(" ") || enriched.fullName;
            const repPos = app.representativePosition || enriched.designation || enriched.position || "";
            const enrichedStreet = [enriched.unit, enriched.street].filter(Boolean).join(", ");
            const userEditedAddress = Boolean(app.street || app.address || app.barangay || app.city);
            return {
              ...app,
              firstName: app.firstName || enriched.firstName,
              lastName: app.lastName || enriched.lastName,
              middleName: app.middleName || enriched.middleName,
              suffix: app.suffix || enriched.suffix,
              email: app.email || enriched.email,
              contactNo: app.contactNo || enriched.phone,
              sex: app.sex || enriched.sex,
              civilStatus: app.civilStatus || enriched.civilStatus,
              nationality: app.nationality || enriched.nationality,
              zipCode: userEditedAddress && app.zipCode ? app.zipCode : (app.zipCode || enriched.zipCode),
              street: userEditedAddress ? (app.street || app.address) : (app.street || enrichedStreet),
              address: userEditedAddress ? (app.address || app.street || "") : (app.address || enrichedStreet || ""),
              region: userEditedAddress && app.region ? app.region : (app.region || enriched.region),
              province: userEditedAddress && app.province ? app.province : (app.province || enriched.province),
              city: userEditedAddress && app.city ? app.city : (app.city || enriched.city),
              barangay: userEditedAddress && app.barangay ? app.barangay : (app.barangay || enriched.barangay),
              schoolName: isExamService ? (app.schoolName || enriched.schoolAttended) : app.schoolName,
              courseDegree: isExamService ? (app.courseDegree || enriched.courseTaken) : app.courseDegree,
              yearGraduated: isExamService ? (app.yearGraduated || enriched.yearGraduated) : app.yearGraduated,
              birthYear: isBlank ? enriched.birthYear : app.birthYear,
              birthMonth: isBlank ? enriched.birthMonth : app.birthMonth,
              birthDay: isBlank ? enriched.birthDay : app.birthDay,
              companyName: app.applicantType === "company" ? (app.companyName || enriched.companyName) : (app.companyName || ""),
              representativeFirstName: repFirst,
              representativeMiddleName: repMiddle,
              representativeLastName: repLast,
              representativeSuffix: repSuffix,
              representativeName: repName,
              representativePosition: repPos,
              dtiSecRegistration: app.dtiSecRegistration || "",
            };
          })
        );
        hasPrefilledProfileRef.current = true;
      } catch (err) {
        console.warn("[GeneralServiceWizard] Failed to process backend profile data:", err);
      }
    }

    loadUserProfileForPrefill();
    return () => {
      active = false;
    };
  }, [clerkUser]);

  interface ApiResponseEnvelope<T> {
    succeeded?: boolean;
    data?: T;
    items?: T;
  }

  const hasFetchedTenantsRef = React.useRef(false);
  React.useEffect(() => {
    if (hasFetchedTenantsRef.current) return;
    async function fetchTenants() {
      setLoadingTenants(true);
      try {
        const res = await api.get<ApiResponseEnvelope<TenantInfo[]> | TenantInfo[]>("/api/v2/tenants?pageSize=100&isActive=true");
        let list: TenantInfo[] = [];
        if (res && !Array.isArray(res) && res.succeeded && Array.isArray(res.data)) {
          list = res.data;
        } else if (Array.isArray(res)) {
          list = res;
        } else if (res && !Array.isArray(res) && Array.isArray(res.items)) {
          list = res.items;
        }
        const activeList = list.filter((t) => t.isActive !== false);
        setRawTenants(activeList);
        hasFetchedTenantsRef.current = true;
      } catch (err) {
        console.error("Failed to fetch tenants from API:", err);
        setRawTenants([]);
      } finally {
        setLoadingTenants(false);
      }
    }
    fetchTenants();
  }, []);

  React.useEffect(() => {
    async function fetchOffices() {
      if (!selectedRegionId) {
        setOffices([]);
        return;
      }
      setLoadingOffices(true);
      try {
        const res = await api
          .get<ApiResponseEnvelope<OfficeInfo[]> | OfficeInfo[]>(`/api/v2/tenants/${selectedRegionId}/field-offices?isActive=true`)
          .catch(async () => {
            return await api.get<ApiResponseEnvelope<OfficeInfo[]> | OfficeInfo[]>(`/api/v2/field-offices?tenantId=${selectedRegionId}&isActive=true`).catch(() => null);
          });

        let officeList: OfficeInfo[] = [];
        if (res && !Array.isArray(res) && res.succeeded && Array.isArray(res.data)) {
          officeList = res.data;
        } else if (Array.isArray(res)) {
          officeList = res;
        } else if (res && !Array.isArray(res) && Array.isArray(res.items)) {
          officeList = res.items;
        }
        setOffices(officeList);
        if (selectedOfficeId && !officeList.some((o) => o.id === selectedOfficeId)) {
          setSelectedOfficeId("");
        }
      } catch (err) {
        console.error("Failed to fetch offices from API:", err);
        setOffices([]);
      } finally {
        setLoadingOffices(false);
      }
    }
    fetchOffices();
  }, [selectedRegionId]);

  const updateActiveApplicant = (
    fields: Partial<GeneralApplicantData> | ((prevApp: GeneralApplicantData) => Partial<GeneralApplicantData>)
  ) => {
    setApplicants((prev) =>
      prev.map((app, idx) => {
        if (idx !== currentApplicantIndex) return app;
        const resolved = typeof fields === "function" ? fields(app) : fields;
        return { ...app, ...resolved };
      })
    );
  };

  const submitApplicationPayload = async (isDraft = false) => {
    if (!selectedRegionId || !isGuid(selectedRegionId)) {
      throw new Error(
        "Please select an active NTC Regional Office before submitting your application."
      );
    }

    if (tenants.length > 0 && !tenants.some((t) => t.id === selectedRegionId && t.isActive !== false)) {
      throw new Error(
        "The selected NTC Regional Office is currently inactive and cannot accept applications. Please select an active Regional Office."
      );
    }

    if (!isDraft) {
      const incompleteCount = applicants.filter(
        (app) => !isGeneralApplicantComplete(app, service, variantRequirements)
      ).length;
      if (incompleteCount > 0) {
        throw new Error(
          `Cannot submit: ${incompleteCount} of ${applicants.length} applicant(s) are incomplete. Please complete all required personal details and document uploads before submitting.`
        );
      }
    }

    const cohortElementSource =
      (activeApplicant.selectedElementId ? activeApplicant : undefined) ??
      applicants.find((a) => Boolean(a.selectedElementId));
    const cohortElementId = cohortElementSource?.selectedElementId;
    const cohortElementVariantId = cohortElementSource?.selectedVariantId;

    const normalizedApplicants = applicants.map((app) => {
      const resolvedVariantId = app.selectedVariantId || effectiveVariantId || undefined;
      const canInheritCohortElement =
        Boolean(cohortElementId) &&
        (!cohortElementVariantId || !resolvedVariantId || String(cohortElementVariantId) === String(resolvedVariantId));
      return {
        ...app,
        selectedVariantId: resolvedVariantId,
        secondaryServiceVariantId: allowCombinationApplications
          ? (app.secondaryServiceVariantId || effectiveSecondaryVariantId || undefined)
          : undefined,
        includeModification: allowCombinationApplications
          ? (app.includeModification ?? effectiveIncludeModification)
          : false,
        includeDuplicate: allowCombinationApplications
          ? (app.includeDuplicate ?? effectiveIncludeDuplicate)
          : false,
        selectedElementId: app.selectedElementId || (canInheritCohortElement ? cohortElementId : undefined),
      };
    });

    const prepareApplicantForSerialization = (app: GeneralApplicantData) => {
      const emptyVisibleFields: Array<{
        id?: string;
        fieldId?: string;
        label?: string;
        validationRules?: string | null;
        repeaterColumns?: unknown[];
      }> = [];
      if (!form?.sections || form.sections.length === 0) {
        return {
          sanitizedApplicant: app,
          visibleFields: emptyVisibleFields,
        };
      }
      const matchedVariantItem = variants.find((v) => String(v.id) === String(app.selectedVariantId));
      const matchedSecondaryVariantItem = app.secondaryServiceVariantId
        ? variants.find((v) => String(v.id) === String(app.secondaryServiceVariantId))
        : undefined;
      const matchedElementItem = variantElements.find((e) => String(e.id) === String(app.selectedElementId));
      const effectiveVarName =
        matchedVariantItem?.name ||
        (matchedVariantItem?.description && matchedVariantItem?.type
          ? `${matchedVariantItem.description} (${matchedVariantItem.type})`
          : matchedVariantItem?.description || matchedVariantItem?.type || app.selectedVariantName);
      const effectiveSecVarName =
        matchedSecondaryVariantItem?.name ||
        (matchedSecondaryVariantItem?.description && matchedSecondaryVariantItem?.type
          ? `${matchedSecondaryVariantItem.description} (${matchedSecondaryVariantItem.type})`
          : matchedSecondaryVariantItem?.description || matchedSecondaryVariantItem?.type || app.secondaryServiceVariantName);

      const valMap: Record<string, string> = {};
      (app.formFieldValues || []).forEach((fv) => {
        if (fv.fieldId && fv.value !== undefined && fv.value !== null) {
          valMap[fv.fieldId] = fv.value;
          valMap[fv.fieldId.toLowerCase().trim()] = fv.value;
        }
        if (fv.fieldLabel && fv.value !== undefined && fv.value !== null) {
          valMap[fv.fieldLabel] = fv.value;
          valMap[fv.fieldLabel.toLowerCase().trim()] = fv.value;
        }
      });

      const evalCtx: FormEvaluationContext = {
        serviceCategory: service.category,
        serviceTitle: service.title,
        serviceName: form.serviceName || service.title,
        serviceCode: form.serviceCode || service.code,
        applicationType: matchedVariantItem?.type ? String(matchedVariantItem.type) : effectiveVarName,
        variantType: matchedVariantItem?.type ? String(matchedVariantItem.type) : undefined,
        variantId: app.selectedVariantId,
        variantName: effectiveVarName,
        variantDescription: matchedVariantItem?.description || effectiveVarName,
        secondaryVariantId: app.secondaryServiceVariantId,
        secondaryVariantType: matchedSecondaryVariantItem?.type
          ? String(matchedSecondaryVariantItem.type)
          : app.includeModification
            ? "Modification"
            : undefined,
        secondaryVariantName: effectiveSecVarName,
        secondaryVariantDescription: matchedSecondaryVariantItem?.description || effectiveSecVarName,
        includeModification: Boolean(app.includeModification),
        includeDuplicate: Boolean(app.includeDuplicate),
        elementCodes: matchedElementItem?.code
          ? [matchedElementItem.code]
          : variantElements
            .map((e) => (typeof e.code === "string" ? e.code : undefined))
            .filter((c): c is string => Boolean(c)),
        elementNames: matchedElementItem?.description
          ? [matchedElementItem.description]
          : variantElements
            .map((e) => (typeof e.description === "string" ? e.description : undefined))
            .filter((d): d is string => Boolean(d)),
        applicantType: app.applicantType,
        formValues: valMap,
      };

      const visibleFields: Array<{
        id?: string;
        fieldId?: string;
        label?: string;
        validationRules?: string | null;
        repeaterColumns?: unknown[];
      }> = [];
      const sanitizedInstanceOverrides = new Map<string, string>();

      form.sections.forEach((sec) => {
        if (!sec) return;
        if (!isSectionVisibleForRole(sec, evalCtx, "client")) return;
        if (!evaluateVisibilityCondition(sec.visibilityCondition, evalCtx)) return;

        const repeatCfg = extractSectionRepeatConfig(sec);
        if (repeatCfg?.enabled) {
          const instanceCount = getRepeatableSectionInstanceCount(sec, valMap, Math.max(1, repeatCfg.minInstances ?? 1));
          (sec.fields || []).forEach((rawField) => {
            if (!rawField) return;
            const fid = (rawField.fieldId || rawField.id || "").trim();
            if (!fid) return;
            const rawStored =
              valMap[fid] ??
              valMap[fid.toLowerCase()] ??
              (rawField.label ? valMap[rawField.label] ?? valMap[rawField.label.toLowerCase().trim()] : undefined) ??
              "";
            let anyVisible = false;
            const cleanedInstances: string[] = [];
            for (let instIdx = 0; instIdx < instanceCount; instIdx++) {
              const instValues = buildInstanceEvaluationValues(sec, valMap, instIdx);
              const instEvalCtx: FormEvaluationContext = { ...evalCtx, formValues: instValues };
              const resolvedField = resolveFieldForContext(rawField, instEvalCtx);
              const policy = resolveEffectiveFieldPolicy(resolvedField, sec, instEvalCtx, "client");
              if (policy.visible && !policy.disabled) {
                anyVisible = true;
                cleanedInstances.push(getFieldInstanceValue(rawStored, instIdx));
              } else {
                cleanedInstances.push("");
              }
            }
            if (anyVisible) {
              visibleFields.push(resolveFieldForContext(rawField, evalCtx));
              sanitizedInstanceOverrides.set(fid.toLowerCase(), serializeSectionInstanceValues(cleanedInstances));
            }
          });
          return;
        }

        (sec.fields || []).forEach((rawField) => {
          if (!rawField) return;
          const resolvedField = resolveFieldForContext(rawField, evalCtx);
          const policy = resolveEffectiveFieldPolicy(resolvedField, sec, evalCtx, "client");
          if (!policy.visible || policy.disabled) return;
          visibleFields.push(resolvedField);
        });
      });

      const sanitizedFormFieldValues =
        sanitizedInstanceOverrides.size > 0
          ? (app.formFieldValues || []).map((fv) => {
              const override = sanitizedInstanceOverrides.get((fv.fieldId || "").toLowerCase().trim());
              return override !== undefined ? { ...fv, value: override } : fv;
            })
          : app.formFieldValues;

      return {
        sanitizedApplicant:
          sanitizedFormFieldValues !== app.formFieldValues
            ? { ...app, formFieldValues: sanitizedFormFieldValues }
            : app,
        visibleFields,
      };
    };

    let mappedApplicants: ReturnType<typeof serializeCertificateApplicant>[] = [];
    try {
      mappedApplicants = normalizedApplicants.map((app) => {
        const { sanitizedApplicant, visibleFields } = prepareApplicantForSerialization(app);
        return serializeCertificateApplicant(sanitizedApplicant, service, visibleFields);
      });
    } catch (serializationErr: unknown) {
      const serializationMsg =
        serializationErr instanceof Error
          ? serializationErr.message
          : "Failed to serialize applicant form data.";
      throw new Error(`Data Serialization Error: ${serializationMsg}`);
    }

    let effectiveScheduleId = selectedScheduleId && isGuid(selectedScheduleId) ? selectedScheduleId : undefined;

    if (isExamService && !isDraft && (!effectiveScheduleId || !isGuid(effectiveScheduleId))) {
      throw new Error(
        "Examination Schedule is required for exam service applications. Please select an open Examination Schedule & Venue before submitting."
      );
    }

    if (!isDraft) {
      const effectiveRequirements: Array<ServiceRequirementItem | string> =
        variantRequirements && variantRequirements.length > 0
          ? variantRequirements
          : service.requirements && service.requirements.length > 0
            ? service.requirements
            : [];

      const mandatoryList = effectiveRequirements
        .map((req, idx) => ({ req, idx }))
        .filter(({ req }) => isRequirementMandatory(req));

      if (mandatoryList.length > 0) {
        const applicantsToValidate =
          appMode === "BULK" || mappedApplicants.length > 1 ? applicants : [activeApplicant];

        for (let i = 0; i < applicantsToValidate.length; i++) {
          const appToVal = applicantsToValidate[i];
          const missing = mandatoryList.filter(
            ({ req, idx }) => !isRequirementUploaded(req, idx, appToVal.uploads)
          );
          if (missing.length > 0) {
            const missingNames = missing.map(({ req, idx }) => {
              if (typeof req === "string") return req.replace(/\*$/, "").trim();
              return (req.name || req.label || req.title || `Requirement #${idx + 1}`).replace(/\*$/, "").trim();
            });
            const applicantLabel =
              [appToVal.firstName, appToVal.lastName].filter(Boolean).join(" ") || `Applicant #${i + 1}`;
            throw new Error(
              `Mandatory supporting documents are missing for ${applicantLabel}: ${missingNames.join(", ")}. Please upload all required attachments before submitting.`
            );
          }
        }
      }
    }

    const resolvedExistingDraftId =
      (existingDraftId && isGuid(existingDraftId) ? existingDraftId : null) ||
      (createdDraftIdRef.current && isGuid(createdDraftIdRef.current) ? createdDraftIdRef.current : undefined);

    const payload = {
      tenantId: selectedRegionId,
      submissionMode: appMode === "BULK" || mappedApplicants.length > 1 ? "Bulk" : "Single",
      intent: allowAssessmentApplications ? filingIntent : "Regular",
      serviceId: service.id,
      fieldOfficeId: selectedOfficeId,
      serviceVariantId: effectiveVariantId || null,
      secondaryServiceVariantId: effectiveSecondaryVariantId && isGuid(effectiveSecondaryVariantId)
        ? effectiveSecondaryVariantId
        : null,
      includeModification: effectiveIncludeModification,
      includeDuplicate: effectiveIncludeDuplicate,
      serviceVariantElementIds: cohortElementId && isGuid(cohortElementId)
        ? [cohortElementId]
        : [],
      scheduleId: effectiveScheduleId || (isExamService ? null : undefined),
      isDraft: true,
      existingDraftId: resolvedExistingDraftId,
      applicants: mappedApplicants,
    };

    try {
      const submitRes = await api.post<unknown>(`/api/v2/tenants/${selectedRegionId}/applications`, payload);
      const resObj = typeof submitRes === "object" && submitRes !== null ? (submitRes as Record<string, unknown>) : {};
      const applicationId =
        typeof submitRes === "string" && submitRes.trim() !== ""
          ? submitRes
          : resObj.succeeded === true && typeof resObj.data === "string"
            ? resObj.data
            : typeof resObj.id === "string"
              ? resObj.id
              : null;

      if (!applicationId) {
        throw new Error("Application creation returned no identifier.");
      }
      createdDraftIdRef.current = applicationId;

      if (!isDraft) {
        const allApplicantsForUpload =
          appMode === "BULK" || mappedApplicants.length > 1 ? normalizedApplicants : [normalizedApplicants[currentApplicantIndex] || activeApplicant];
        await uploadRequirementsAfterSubmit({
          api,
          applicationId,
          tenantId: selectedRegionId,
          applicants: allApplicantsForUpload,
          getToken,
        });

        const finalizeRes = await api.post<unknown>(`/api/v2/applications/${applicationId}/submit`, {});
        const finObj = typeof finalizeRes === "object" && finalizeRes !== null ? (finalizeRes as Record<string, unknown>) : {};
        if (finObj.succeeded === false) {
          throw new Error((typeof finObj.message === "string" && finObj.message) || "Failed to finalize application submission.");
        }
        createdDraftIdRef.current = null;
      }
    } catch (err: unknown) {
      throw new Error(extractApiErrorMessage(err) || "Network request failed while submitting application.");
    }
  };

  const submitFeedback = async (rating: number, comment: string) => {
    if (rating <= 0) return;
    try {
      const applicantName =
        [activeApplicant.firstName, activeApplicant.lastName].filter(Boolean).join(" ") || "Applicant";
      const applicantEmail = activeApplicant.email || "applicant@domain.com";

      await api.post("/api/v2/feedback", {
        senderName: applicantName,
        senderEmail: applicantEmail,
        subject: `Filing Feedback - ${service.title || "NTC Service"}`,
        message:
          comment && comment.trim().length > 0
            ? comment.trim()
            : `Applicant rated filing experience ${rating}/5 stars.`,
        rating: rating,
        isAnonymous: false,
      });
    } catch (err) {
      console.warn("Failed to submit feedback:", err);
    }
  };

  return {
    activeApplicant,
    updateActiveApplicant,
    tenants,
    loadingTenants,
    offices,
    loadingOffices,
    isExamService,
    schedules,
    loadingSchedules,
    selectedScheduleId,
    setSelectedScheduleId,
    variants,
    loadingVariants,
    variantElements,
    loadingElements,
    variantRequirements,
    loadingRequirements,
    allowCombinationApplications,
    allowAssessmentApplications,
    isConfirmModalOpen,
    setIsConfirmModalOpen,
    isAgreedToTerms,
    setIsAgreedToTerms,
    isSubmitting,
    setIsSubmitting,
    isFeedbackModalOpen,
    setIsFeedbackModalOpen,
    feedbackRating,
    setFeedbackRating,
    feedbackComment,
    setFeedbackComment,
    filingIntent,
    setFilingIntent,
    submitApplicationPayload,
    submitFeedback,
  };
}
