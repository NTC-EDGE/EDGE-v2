import { useState, useMemo, useEffect, useRef } from "react";
import { Alert, useWindowDimensions, Platform, BackHandler } from "react-native";
import { useAppNavigation } from "../../../navigation";
import { useUser, useAuth } from "@clerk/expo";
import { useApi } from "../../../shared/hooks/useApi";
import { useToast, extractApiErrorMessage } from "../../../shared/components/Toast";
import { NTCService } from "../data/servicesData";
import {
  ApplicantData,
  initialApplicant,
} from "../accreditation/customer-premises";
import {
  ExamApplicantData,
  initialExamApplicant,
} from "../exams/radio-operator";
import {
  GeneralApplicantData,
  initialGeneralApplicant,
} from "../shared/GeneralServiceWizard";
import { ServiceRequirementItem } from "../shared/hooks/useGeneralServiceWizard";
import { isServiceVariantIndividual } from "../shared/helpers/applicantDisplayHelper";
import { uploadRequirementsAfterSubmit } from "../shared/helpers/requirementUploadHelper";
import { resolveEffectiveTenantId } from "../../../shared/helpers/tenantHelper";
import {
  consumePendingDraftId,
  subscribeToPendingDraft,
} from "../../../shared/helpers/pendingDraftNavigationHelper";
import {
  saveLocalAutoSavedDraft,
  loadLocalAutoSavedDraft,
  clearLocalAutoSavedDraft,
  AutoSaveWizardKind,
} from "../shared/helpers/localDraftAutoSave";
import { beginManualActivity, CurrentUserProfile } from "@edge/api";
import { synthesizeAllApplicantFieldValues } from "../shared/helpers/applicantFieldSynthesizer";
import {
  filterVisibleRequirementsForTenant,
  filterVisibleServicesCatalog,
  parseClientServiceVisibility,
} from "../shared/helpers/serviceVisibilityHelper";

const isGuid = (val?: string | null): boolean => {
  if (!val || typeof val !== "string") return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim());
};

export interface DraftApplication {
  id: string;
  wizardService: "cpe-accreditation" | "radio-operator-exam" | "general-service";
  service: NTCService | null;
  step: number;
  selectedRegionId: string;
  selectedOfficeId: string;
  selectedScheduleId?: string | null;
  appMode: "SINGLE" | "BULK" | "";
  bulkMethod: "MANUAL" | "EXCEL";
  isFileUploaded: boolean;
  uploadedFileName: string;
  applicants: any[];
  examApplicants: any[];
  generalApplicants: GeneralApplicantData[];
  currentApplicantIndex: number;
  currentExamApplicantIndex: number;
  currentGeneralApplicantIndex: number;
  timestamp: string;
}

export function useServices() {
  const { width } = useWindowDimensions();
  const isMobile = width < 640;
  const navigation = useAppNavigation();
  const api = useApi();
  const toast = useToast();

  // Clerk Contexts
  const { user: clerkUser } = useUser();
  const { signOut, getToken } = useAuth();

  // Current User Auth Profile Query
  const { data: currentUserProfile } = api.useQuery<CurrentUserProfile>("/api/v2/users/me");
  const isSubmissionRestricted = Boolean(
    currentUserProfile?.isInternalUser && currentUserProfile?.canSubmitApplication === false
  );
  const [requestAccessModalVisible, setRequestAccessModalVisible] = useState(false);

  const handleRequestAccess = () => {
    setRequestAccessModalVisible(false);
    toast.success(
      "Access Request Submitted",
      "Your request for application submission access has been sent to your administrator for review."
    );
  };

  // Search & Navigation States
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(
    null,
  );
  const [selectedService, setSelectedService] = useState<NTCService | null>(
    null,
  );
  const [serviceId, setServiceId] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [activeWizardService, setActiveWizardService] = useState<string | null>(
    null,
  );
  const [isDetailsExpanded, setIsDetailsExpanded] = useState(false);

  // Backend Categories Query (with draft counts per category)
  const { data: categoriesApiResponse, mutate: refetchCategories } = api.useQuery<{ succeeded: boolean; data: any[] }>("/api/v2/service-categories");
  const backendCategories = categoriesApiResponse?.succeeded ? categoriesApiResponse.data : null;

  // Client Service & Prerequisite Visibility Rules
  const { data: clientVisibilityRaw } = api.useQuery<unknown>(
    "/api/v2/services/client-visibility",
    {
      revalidateOnFocus: true,
      revalidateOnReconnect: true,
      dedupingInterval: 1000,
    }
  );
  const clientVisibility = useMemo(
    () => parseClientServiceVisibility(clientVisibilityRaw),
    [clientVisibilityRaw]
  );

  // Backend Services Query (all services for counting)
  const { data: allServicesApiResponse } = api.useQuery<{ succeeded: boolean; data: any[] }>("/api/v2/services?pageSize=9999");
  const allBackendServices = useMemo(() => {
    if (!allServicesApiResponse?.succeeded || !Array.isArray(allServicesApiResponse.data)) {
      return null;
    }
    return filterVisibleServicesCatalog(allServicesApiResponse.data, clientVisibility);
  }, [allServicesApiResponse, clientVisibility]);

  // Backend Services Query (filtered by selected category's serviceId as serviceCategoryId)
  const { data: servicesApiResponse } = api.useQuery<{ succeeded: boolean; data: any[] }>(
    serviceId ? `/api/v2/services?serviceCategoryId=${serviceId}&pageSize=9999` : null
  );
  const backendServices = useMemo(() => {
    if (!servicesApiResponse?.succeeded || !Array.isArray(servicesApiResponse.data)) {
      return null;
    }
    return filterVisibleServicesCatalog(servicesApiResponse.data, clientVisibility);
  }, [servicesApiResponse, clientVisibility]);

  // Backend Service Informations Query (Paginated API)
  const { data: serviceInfosApiResponse } = api.useQuery<{ succeeded: boolean; data: any[]; totalCount: number }>("/api/v2/service-informations?pageSize=9999");
  const backendServiceInfos = serviceInfosApiResponse?.data ?? [];

  // Shared Wizard States
  const [wizardStep, setWizardStep] = useState(1);
  const [selectedRegionId, setSelectedRegionId] = useState("");
  const [selectedOfficeId, setSelectedOfficeId] = useState("");
  const [selectedScheduleId, setSelectedScheduleId] = useState<string | null>(null);
  const [appMode, setAppMode] = useState<"SINGLE" | "BULK" | "">("SINGLE");

  // Navigation Guard confirmation states
  const [confirmModalVisible, setConfirmModalVisible] = useState(false);
  const [pendingConfirmAction, setPendingConfirmAction] = useState<(() => void) | null>(null);
  const [bulkMethod, setBulkMethod] = useState<"MANUAL" | "EXCEL">("MANUAL");
  const [isFileUploaded, setIsFileUploaded] = useState(false);
  const [uploadedFileName, setUploadedFileName] = useState("");
  const [applicants, setApplicants] = useState<ApplicantData[]>([
    initialApplicant(1),
  ]);
  const [currentApplicantIndex, setCurrentApplicantIndex] = useState(0);
  const [examWizardStep, setExamWizardStep] = useState(1);
  const [examApplicants, setExamApplicants] = useState<ExamApplicantData[]>([
    initialExamApplicant(1),
  ]);
  const [currentExamApplicantIndex, setCurrentExamApplicantIndex] = useState(0);
  const [isBulkSubmitOpen, setIsBulkSubmitOpen] = useState(false);

  const [generalApplicants, setGeneralApplicants] = useState<GeneralApplicantData[]>([
    initialGeneralApplicant(1),
  ]);
  const [currentGeneralApplicantIndex, setCurrentGeneralApplicantIndex] = useState(0);
  const [triggerOpenApplicant, setTriggerOpenApplicant] = useState(0);
  const [triggerBulkSubmit, setTriggerBulkSubmit] = useState(0);
  const [variantRequirements, setVariantRequirements] = useState<Array<ServiceRequirementItem | string>>([]);

  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const [viewingDraftsCategory, setViewingDraftsCategory] = useState<string | null>(null);
  const [autoSaveStatus, setAutoSaveStatus] = useState<
    "idle" | "saving" | "saved-local" | "saved-synced" | "offline-saved"
  >("idle");
  const [lastAutoSavedAt, setLastAutoSavedAt] = useState<string | null>(null);
  const [restoredFromAutoSave, setRestoredFromAutoSave] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() => {
    if (Platform.OS === "web" && typeof navigator !== "undefined" && typeof navigator.onLine === "boolean") {
      return navigator.onLine;
    }
    return true;
  });
  const pendingServerSyncRef = useRef(false);
  const isSilentSyncRunningRef = useRef(false);
  const skipAutoRestoreRef = useRef(false);

  // Backend Drafts Query
  const { data: draftsApiResponse, mutate: refetchDrafts, isLoading: isLoadingDrafts } = api.useQuery<{ succeeded: boolean; data: any[] }>(
    "/api/v2/applications/me/drafts"
  );
  const drafts = draftsApiResponse?.succeeded ? (draftsApiResponse.data || []) : [];

  const resetWizardState = () => {
    setActiveDraftId(null);
    setWizardStep(1);
    setExamWizardStep(1);
    setSelectedRegionId("");
    setSelectedOfficeId("");
    setSelectedScheduleId(null);
    setAppMode("SINGLE");
    setBulkMethod("MANUAL");
    setIsFileUploaded(false);
    setUploadedFileName("");
    setApplicants([initialApplicant(1)]);
    setExamApplicants([initialExamApplicant(1)]);
    setGeneralApplicants([initialGeneralApplicant(1)]);
    setCurrentApplicantIndex(0);
    setCurrentExamApplicantIndex(0);
    setCurrentGeneralApplicantIndex(0);
    setIsBulkSubmitOpen(false);
    setServiceId(null);
    setAutoSaveStatus("idle");
    setLastAutoSavedAt(null);
    setRestoredFromAutoSave(false);
    pendingServerSyncRef.current = false;
    void clearLocalAutoSavedDraft(clerkUser?.id);

    if (Platform.OS === "web" && typeof window !== "undefined") {
      if (window.sessionStorage) {
        window.sessionStorage.removeItem("edge_active_wizard_session");
      }
      const params = new URLSearchParams(window.location.search);
      params.delete("step");
      params.delete("wizard");
      params.delete("serviceId");
      const newUrl = params.toString() ? `${window.location.pathname}?${params.toString()}` : window.location.pathname;
      window.history.replaceState(null, "", newUrl);
    }
  };

  // Restore unfinished application automatically from durable localStorage + IndexedDB (survives power outage / browser close)
  const isHydrated = useRef(false);

  useEffect(() => {
    if (isHydrated.current || skipAutoRestoreRef.current) return;
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    const currentUserId = clerkUser?.id;
    if (!currentUserId) return;

    let cancelled = false;
    const params = new URLSearchParams(window.location.search);
    const urlServiceId = params.get("serviceId");
    const urlWizard = params.get("wizard");
    const urlStep = params.get("step");

    const restoreAsync = async () => {
      try {
        const saved = await loadLocalAutoSavedDraft(currentUserId);
        if (cancelled || skipAutoRestoreRef.current) return;

        if (saved !== null && (!urlServiceId || saved.service.id === urlServiceId)) {
          setSelectedService(saved.service);
          setServiceId(saved.service.id ?? null);
          if (saved.selectedCategoryId) setSelectedCategoryId(saved.selectedCategoryId);
          setActiveWizardService(saved.activeWizardService);
          setActiveDraftId(saved.activeDraftId);
          setWizardStep(saved.wizardStep);
          setExamWizardStep(saved.examWizardStep);
          setSelectedRegionId(saved.selectedRegionId);
          setSelectedOfficeId(saved.selectedOfficeId);
          setSelectedScheduleId(saved.selectedScheduleId);
          setAppMode(saved.appMode || "SINGLE");
          setBulkMethod(saved.bulkMethod);
          setCurrentApplicantIndex(saved.currentApplicantIndex);
          setCurrentExamApplicantIndex(saved.currentExamApplicantIndex);
          setCurrentGeneralApplicantIndex(saved.currentGeneralApplicantIndex);
          if (saved.generalApplicants.length > 0) {
            setGeneralApplicants(saved.generalApplicants);
          }
          if (saved.examApplicants.length > 0) {
            setExamApplicants(saved.examApplicants);
          }
          if (saved.applicants.length > 0) {
            setApplicants(saved.applicants);
          }
          pendingServerSyncRef.current = saved.pendingServerSync;
          setLastAutoSavedAt(saved.savedAt);
          setRestoredFromAutoSave(true);
          const onlineNow = typeof navigator !== "undefined" && typeof navigator.onLine === "boolean" ? navigator.onLine : true;
          setAutoSaveStatus(onlineNow ? (saved.pendingServerSync ? "saved-local" : "saved-synced") : "offline-saved");
          isHydrated.current = true;
          return;
        }
      } catch {
        // Fallback to URL matching below
      }

      if (cancelled || skipAutoRestoreRef.current) return;

      if ((urlServiceId || urlWizard || urlStep) && allBackendServices && urlServiceId) {
        const matched = allBackendServices.find((s: any) => s.id === urlServiceId);
        if (matched) {
          setSelectedService({
            id: matched.id,
            code: matched.code,
            title: matched.name || matched.title,
            description: matched.description,
            serviceCategoryId: matched.serviceCategoryId,
            requirements: matched.requirements?.map((r: any) => r.name) || [],
            fee: matched.feeDescription || undefined,
            time: matched.estimatedDuration || undefined,
          });
          const wizType = urlWizard || "general-service";
          setActiveWizardService(wizType);
          const stepNum = parseInt(urlStep || "1", 10);
          if (!isNaN(stepNum) && stepNum > 0) {
            setWizardStep(stepNum);
            setExamWizardStep(stepNum);
          }
          isHydrated.current = true;
        }
      } else if (allBackendServices) {
        isHydrated.current = true;
      }
    };

    void restoreAsync();
    return () => {
      cancelled = true;
    };
  }, [clerkUser?.id, allBackendServices]);

  const flushLocalAutoSaveRef = useRef<() => void>(() => {});
  flushLocalAutoSaveRef.current = () => {
    const currentUserId = clerkUser?.id;
    if (!currentUserId || !activeWizardService || !selectedService) return;
    if (
      activeWizardService !== "general-service" &&
      activeWizardService !== "radio-operator-exam" &&
      activeWizardService !== "cpe-accreditation"
    ) {
      return;
    }
    const kind: AutoSaveWizardKind = activeWizardService;
    const savedAt = saveLocalAutoSavedDraft(currentUserId, {
      pendingServerSync: pendingServerSyncRef.current,
      activeDraftId,
      selectedCategoryId,
      service: selectedService,
      activeWizardService: kind,
      wizardStep,
      examWizardStep,
      selectedRegionId,
      selectedOfficeId,
      selectedScheduleId,
      appMode,
      bulkMethod,
      currentApplicantIndex,
      currentExamApplicantIndex,
      currentGeneralApplicantIndex,
      generalApplicants,
      examApplicants,
      applicants,
    });
    if (savedAt !== null) {
      setLastAutoSavedAt(savedAt);
    }
  };

  // Debounced durable localStorage + IndexedDB auto-save on every edit
  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    if (!clerkUser?.id || !activeWizardService || !selectedService) return;

    pendingServerSyncRef.current = true;
    const timer = setTimeout(() => {
      flushLocalAutoSaveRef.current();
      setAutoSaveStatus(isOnline ? "saved-local" : "offline-saved");
    }, 600);

    return () => clearTimeout(timer);
  }, [
    clerkUser?.id,
    activeWizardService,
    selectedService,
    selectedCategoryId,
    activeDraftId,
    wizardStep,
    examWizardStep,
    selectedRegionId,
    selectedOfficeId,
    selectedScheduleId,
    appMode,
    bulkMethod,
    currentApplicantIndex,
    currentExamApplicantIndex,
    currentGeneralApplicantIndex,
    generalApplicants,
    examApplicants,
    applicants,
    isOnline,
  ]);

  // Immediate flush before browser close, tab hide, or sudden OS sleep/shutdown
  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    const handleFlush = () => {
      flushLocalAutoSaveRef.current();
    };
    const handleVisibility = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        flushLocalAutoSaveRef.current();
      }
    };
    window.addEventListener("pagehide", handleFlush);
    window.addEventListener("beforeunload", handleFlush);
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibility);
    }
    return () => {
      window.removeEventListener("pagehide", handleFlush);
      window.removeEventListener("beforeunload", handleFlush);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibility);
      }
    };
  }, []);

  // Compute active step across all wizard types
  const currentActiveStep = useMemo(() => {
    if (activeWizardService === "radio-operator-exam") return examWizardStep;
    if (activeWizardService === "cpe-accreditation" || activeWizardService === "general-service") return wizardStep;
    return 1;
  }, [activeWizardService, wizardStep, examWizardStep]);

  // Sync URL history state on Web when wizard step or service changes
  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;

    const params = new URLSearchParams(window.location.search);
    const currentServiceId = selectedService?.id || serviceId;

    if (activeWizardService && currentServiceId) {
      params.set("serviceId", currentServiceId);
      params.set("wizard", activeWizardService);
      params.set("step", String(currentActiveStep));
      const newUrl = `${window.location.pathname}?${params.toString()}`;
      if (window.location.search !== `?${params.toString()}`) {
        window.history.pushState({ serviceId: currentServiceId, wizard: activeWizardService, step: currentActiveStep }, "", newUrl);
      }
    }
  }, [activeWizardService, selectedService?.id, serviceId, currentActiveStep]);

  // Fetch dynamic variant requirements for selected service
  useEffect(() => {
    let active = true;
    const fetchRequirements = async () => {
      if (!selectedService?.id) {
        if (active) {
          setVariantRequirements([]);
        }
        return;
      }
      const effectiveVariantId =
        generalApplicants[currentGeneralApplicantIndex]?.selectedVariantId ||
        generalApplicants.find((a) => Boolean(a.selectedVariantId))?.selectedVariantId ||
        "";
      if (!effectiveVariantId) {
        if (active) {
          setVariantRequirements(selectedService.requirements || []);
        }
        return;
      }
      try {
        const reqRes = await api
          .get<any>(`/api/v2/services/${selectedService.id}/requirements?variantId=${effectiveVariantId || ""}`)
          .catch(async () => {
            return await api.get<any>(`/api/v2/service-variant-requirements?serviceVariantId=${effectiveVariantId || ""}`).catch(() => null);
          });

        if (active) {
          let list: Array<ServiceRequirementItem | string> = [];
          const rawItems =
            reqRes && reqRes.succeeded && Array.isArray(reqRes.data)
              ? reqRes.data
              : Array.isArray(reqRes)
              ? reqRes
              : reqRes && Array.isArray(reqRes.items)
              ? reqRes.items
              : [];

          const visibleRawItems = filterVisibleRequirementsForTenant(
            rawItems,
            selectedRegionId,
            clientVisibility
          );

          if (visibleRawItems.length > 0) {
            list = visibleRawItems.map((r: any) => {
              if (typeof r === "string") return r;
              const rObj = typeof r === "object" && r !== null ? r : {};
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

          if (rawItems.length === 0 && list.length === 0 && selectedService.requirements && Array.isArray(selectedService.requirements) && selectedService.requirements.length > 0) {
            list = selectedService.requirements;
          }
          setVariantRequirements(list.filter(Boolean));
        }
      } catch (err) {
        console.warn("Failed to fetch requirements in useServices:", err);
      }
    };
    fetchRequirements();
    return () => { active = false; };
  }, [selectedService?.id, selectedRegionId, clientVisibility, generalApplicants[currentGeneralApplicantIndex]?.selectedVariantId, generalApplicants[0]?.selectedVariantId]);

  // Handle Hardware Back (Android) and Browser Back (PopState) for wizard steps
  useEffect(() => {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      const handlePopState = () => {
        if (activeWizardService !== null) {
          if (currentActiveStep > 1) {
            if (activeWizardService === "radio-operator-exam") {
              setExamWizardStep((prev) => Math.max(1, prev - 1));
            } else {
              setWizardStep((prev) => Math.max(1, prev - 1));
            }
          } else {
            setActiveWizardService(null);
            setSelectedService(null);
          }
        }
      };

      window.addEventListener("popstate", handlePopState);
      return () => window.removeEventListener("popstate", handlePopState);
    } else if (Platform.OS !== "web") {
      const backHandler = BackHandler.addEventListener("hardwareBackPress", () => {
        if (activeWizardService !== null) {
          if (currentActiveStep > 1) {
            if (activeWizardService === "radio-operator-exam") {
              setExamWizardStep((prev) => Math.max(1, prev - 1));
            } else {
              setWizardStep((prev) => Math.max(1, prev - 1));
            }
            return true;
          } else {
            setActiveWizardService(null);
            setSelectedService(null);
            return true;
          }
        }
        return false;
      });

      return () => backHandler.remove();
    }
  }, [activeWizardService, currentActiveStep]);

  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [draftErrorMessage, setDraftErrorMessage] = useState<string | null>(null);

  const deleteDraft = async (draftId: string): Promise<boolean> => {
    try {
      await api.del(`/api/v2/applications/me/drafts/${draftId}`);
      toast.success("Draft Deleted", "The draft has been permanently removed.");
      await refetchDrafts();
      await refetchCategories();
      return true;
    } catch (err: unknown) {
      toast.error("Failed to Delete Draft", extractApiErrorMessage(err));
      return false;
    }
  };

  const deleteDrafts = async (draftIds: string[]): Promise<boolean> => {
    if (!draftIds.length) return true;
    try {
      try {
        await api.post(`/api/v2/applications/me/drafts/batch-delete`, { ids: draftIds });
      } catch {
        // Fallback to parallel single deletion
        await Promise.all(draftIds.map((id) => api.del(`/api/v2/applications/me/drafts/${id}`)));
      }
      toast.success(
        "Drafts Deleted",
        `${draftIds.length} ${draftIds.length === 1 ? "draft has" : "drafts have"} been permanently removed.`
      );
      await refetchDrafts();
      await refetchCategories();
      return true;
    } catch (err: unknown) {
      toast.error("Failed to Delete Drafts", extractApiErrorMessage(err));
      return false;
    }
  };

  const removeActiveDraftOnSubmit = async () => {
    pendingServerSyncRef.current = false;
    setAutoSaveStatus("idle");
    setLastAutoSavedAt(null);
    setRestoredFromAutoSave(false);
    await clearLocalAutoSavedDraft(clerkUser?.id);
    if (activeDraftId) {
      setActiveDraftId(null);
      await refetchDrafts();
      await refetchCategories();
    }
  };

  const dismissRestoredNotice = () => {
    setRestoredFromAutoSave(false);
  };

  const discardAutoSavedDraft = () => {
    resetWizardState();
    setActiveWizardService(null);
    setSelectedService(null);
    toast.success("Draft Cleared", "Your previous unfinished draft has been discarded.");
  };

  const saveActiveAsDraft = async (): Promise<boolean> => {
    if (isSavingDraft) return false;
    if (!activeWizardService) return true;
    setDraftErrorMessage(null);

    if (isSubmissionRestricted) {
      const errMsg = "Your internal staff account does not have permission to submit service applications. Please request application submission access from your administrator.";
      setDraftErrorMessage(errMsg);
      toast.error("Submission Restricted", errMsg);
      setRequestAccessModalVisible(true);
      return false;
    }

    setIsSavingDraft(true);

    const isGuid = (val?: string): boolean =>
      Boolean(val && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(val));

    const effectiveTenantId = resolveEffectiveTenantId(selectedRegionId);
    if (!effectiveTenantId) {
      toast.error("Region Required", "Please select an NTC Regional Office before saving your draft.");
      setIsSavingDraft(false);
      return false;
    }

    try {
      const months: Record<string, string> = {
        January: "01", February: "02", March: "03", April: "04", May: "05", June: "06",
        July: "07", August: "08", September: "09", October: "10", November: "11", December: "12"
      };

      let mappedApplicants: Array<{
        serviceId?: string | null;
        serviceVariantId?: string | null;
        firstName: string;
        lastName: string;
        email: string;
        contactNumber: string;
        address: string;
        birthDate?: string;
        formFieldValues: Array<{ fieldId: string; value: string }>;
      }> = [];
      let svId: string | null = null;
      let sveIds: string[] = [];

      if (activeWizardService === "cpe-accreditation") {
        mappedApplicants = applicants.map(app => {
          const compAddress = [app.unitBldgNo, app.street, app.barangay, app.city, app.province].filter(Boolean).join(", ");
          return {
            serviceId: selectedService?.id && isGuid(selectedService.id) ? selectedService.id : null,
            firstName: app.businessName?.trim() || "",
            lastName: app.entityType?.trim() || "",
            email: app.email?.trim() || "",
            contactNumber: app.contactNo?.trim() || "",
            address: compAddress,
            birthDate: undefined,
            formFieldValues: []
          };
        });
      } else if (activeWizardService === "radio-operator-exam") {
        const activeApp = examApplicants[currentExamApplicantIndex];
        if (activeApp) {
          svId = activeApp.selectedVariantId || null;
          sveIds = activeApp.selectedElementId ? [activeApp.selectedElementId] : [];
        }
        mappedApplicants = examApplicants.map(app => {
          const hasBirth = Boolean(app.birthYear && app.birthMonth && app.birthDay);
          const monthNum = months[app.birthMonth] || "01";
          const day = (app.birthDay || "1").padStart(2, '0');
          const compAddress = [app.street, app.barangay, app.city, app.province].filter(Boolean).join(", ");
          return {
            serviceId: selectedService?.id && isGuid(selectedService.id) ? selectedService.id : null,
            serviceVariantId: app.selectedVariantId && isGuid(app.selectedVariantId) ? app.selectedVariantId : (svId && isGuid(svId) ? svId : null),
            firstName: app.firstName?.trim() || "",
            lastName: app.lastName?.trim() || "",
            email: app.email?.trim() || "",
            contactNumber: app.contactNo?.trim() || "",
            address: compAddress,
            birthDate: hasBirth ? `${app.birthYear}-${monthNum}-${day}` : undefined,
            formFieldValues: []
          };
        });
      } else if (activeWizardService === "general-service") {
        const activeApp = generalApplicants[currentGeneralApplicantIndex];
        if (activeApp) {
          svId = activeApp.selectedVariantId || null;
          sveIds = activeApp.selectedElementId ? [activeApp.selectedElementId] : [];
        }
        mappedApplicants = generalApplicants.map(app => {
          const hasBirth = Boolean(app.birthYear && app.birthMonth && app.birthDay);
          const monthNum = months[app.birthMonth] || "01";
          const day = (app.birthDay || "1").padStart(2, '0');

          const fullNameField = app.formFieldValues?.find(
            (fv) => fv.fieldId === "fd000000-0000-0000-0000-000000000001"
          )?.value || "";
          const addressField = app.formFieldValues?.find(
            (fv) => fv.fieldId === "fd000000-0000-0000-0000-000000000003"
          )?.value || "";
          const contactNoField = app.formFieldValues?.find(
            (fv) => fv.fieldId === "fd000000-0000-0000-0000-000000000004"
          )?.value || "";
          const emailField = app.formFieldValues?.find(
            (fv) => fv.fieldId === "fd000000-0000-0000-0000-000000000005"
          )?.value || "";

          let firstName = app.firstName?.trim() || "";
          let lastName = app.lastName?.trim() || "";
          if (!firstName && !lastName && fullNameField.trim()) {
            const parts = fullNameField.trim().split(/\s+/);
            firstName = parts[0] || "";
            lastName = parts.slice(1).join(" ") || "";
          }

          return {
            serviceId: selectedService?.id && isGuid(selectedService.id) ? selectedService.id : null,
            serviceVariantId: app.selectedVariantId && isGuid(app.selectedVariantId) ? app.selectedVariantId : (svId && isGuid(svId) ? svId : null),
            firstName,
            lastName,
            email: emailField.trim() || app.email?.trim() || "",
            contactNumber: contactNoField.trim() || app.contactNo?.trim() || "",
            address: addressField.trim() || app.address?.trim() || "",
            birthDate: hasBirth ? `${app.birthYear}-${monthNum}-${day}` : undefined,
            sex: app.sex || undefined,
            civilStatus: app.civilStatus || undefined,
            nationality: app.nationality || undefined,
            zipCode: app.zipCode || undefined,
            schoolAttended: app.schoolName || app.schoolAttended || undefined,
            courseTaken: app.courseDegree || app.courseTaken || undefined,
            yearGraduated: app.yearGraduated || undefined,
            eSignature: app.signatureUrl || undefined,
            formFieldValues: Array.from(
              synthesizeAllApplicantFieldValues(app).reduce((map, fv) => {
                if (isGuid(fv.fieldId)) {
                  map.set(fv.fieldId, fv.value || "");
                }
                return map;
              }, new Map<string, string>()).entries()
            ).map(([fieldId, value]) => ({ fieldId, value }))
          };
        });
      }

      const payload = {
        tenantId: effectiveTenantId,
        submissionMode: appMode === "BULK" ? "Bulk" : "Single",
        serviceId: selectedService?.id && isGuid(selectedService.id) ? selectedService.id : null,
        scheduleId: selectedScheduleId && isGuid(selectedScheduleId) ? selectedScheduleId : null,
        fieldOfficeId: selectedOfficeId && isGuid(selectedOfficeId) ? selectedOfficeId : null,
        serviceVariantId: svId && isGuid(svId) ? svId : null,
        serviceVariantElementIds: (sveIds || []).filter(isGuid),
        isDraft: true,
        existingDraftId: activeDraftId && isGuid(activeDraftId) ? activeDraftId : null,
        applicants: mappedApplicants,
      };

      const res = await api.post<{ succeeded: boolean; data: string }>(`/api/v2/applications`, payload);
      if (res?.data) {
        setActiveDraftId(res.data);
        const currentHolders =
          activeWizardService === "cpe-accreditation"
            ? applicants
            : activeWizardService === "radio-operator-exam"
            ? examApplicants
            : generalApplicants;
        if (typeof res.data === "string" && isGuid(res.data) && effectiveTenantId && currentHolders.length > 0) {
          try {
            await uploadRequirementsAfterSubmit({
              api,
              applicationId: res.data,
              tenantId: effectiveTenantId,
              applicants: currentHolders,
              getToken,
            });
          } catch (upErr: unknown) {
            console.warn("Draft requirement upload warning:", upErr);
          }
        }
      }
      toast.success("Draft Saved", "Your application draft has been saved to the server.");
      await refetchDrafts();
      await refetchCategories();
      setIsSavingDraft(false);
      return true;
    } catch (err: unknown) {
      console.error("Failed to save draft to backend:", err);
      const errMsg = extractApiErrorMessage(err) || "Failed to save draft to server.";
      setDraftErrorMessage(errMsg);
      toast.error("Draft Save Failed", errMsg);
      setIsSavingDraft(false);
      return false;
    }
  };

  const loadDraft = async (draft: any) => {
    // Close the drafts modal immediately to avoid native modal collision
    setViewingDraftsCategory(null);

    let fullDraft = draft;
    if (!draft.applicants || draft.applicants.length === 0 || !Array.isArray(draft.requirements)) {
      const endLoad = beginManualActivity("Loading draft...");
      try {
        const fullRes = await api.get<{ succeeded: boolean; data: any }>(`/api/v2/applications/${draft.id}`);
        if (fullRes?.succeeded && fullRes.data) {
          fullDraft = fullRes.data;
        } else {
          toast.error("Failed to Load Draft", "Could not retrieve full draft details from the server.");
        }
      } catch (err) {
        console.warn("Failed to fetch full application details for draft:", err);
        toast.error("Failed to Load Draft", extractApiErrorMessage(err) || "Network error loading draft details.");
      } finally {
        endLoad();
      }
    }

    // Slightly delay the confirmation dialog to allow drafts modal to finish transition
    setTimeout(() => {
      confirmSwitchService(() => {
        setActiveDraftId(fullDraft.id);

        const draftServiceId = fullDraft.serviceId || fullDraft.applicants?.[0]?.serviceId;
        const matchedService = allBackendServices?.find((s: any) => s.id === draftServiceId) || null;

        const effectiveService: NTCService = matchedService || {
          id: draftServiceId || "50000000-0000-0000-0000-000000000001",
          title: fullDraft.serviceName || "Radio Operator Examination",
          category: fullDraft.serviceCategory || "Examination Services",
          categoryCode: fullDraft.serviceCategoryCode || "EXAM",
          code: fullDraft.serviceCode || "NTC_EXAM_01",
          description: fullDraft.serviceDescription || "Examination Service",
          icon: "file-text",
          serviceCategoryId: fullDraft.serviceCategoryId || fullDraft.categoryId || "",
          processingDays: 5,
        };

        setSelectedService(effectiveService);
        if (draftServiceId) {
          setServiceId(draftServiceId);
        }

        const draftCategoryId = fullDraft.serviceCategoryId || matchedService?.serviceCategoryId || effectiveService.serviceCategoryId;
        if (draftCategoryId) {
          setSelectedCategoryId(draftCategoryId);
        }

        const draftScheduleId =
          fullDraft.scheduleId ||
          fullDraft.ScheduleId ||
          fullDraft.schedule?.id ||
          fullDraft.applicants?.[0]?.scheduleId ||
          null;

        if (draftScheduleId && isGuid(draftScheduleId)) {
          setSelectedScheduleId(draftScheduleId);
        } else {
          setSelectedScheduleId(null);
        }

        setSelectedRegionId(fullDraft.tenantId || fullDraft.regionId || "");
        setSelectedOfficeId(fullDraft.fieldOfficeId || fullDraft.office || "");
        setAppMode(fullDraft.submissionMode?.toUpperCase() === "BULK" ? "BULK" : "SINGLE");
        setBulkMethod("MANUAL");
        setIsFileUploaded(false);
        setUploadedFileName("");
        setCurrentApplicantIndex(0);
        setCurrentExamApplicantIndex(0);
        setCurrentGeneralApplicantIndex(0);

        const categoryCode =
          fullDraft.serviceCategoryCode?.toUpperCase() ||
          matchedService?.categoryCode?.toUpperCase() ||
          effectiveService.categoryCode?.toUpperCase() ||
          "";
        const serviceName = (
          fullDraft.serviceName ||
          matchedService?.title ||
          effectiveService.title ||
          ""
        ).toLowerCase();

        // Use unified modern wizard across all services so the review summary UI is identical to fresh filing
        let wizType = "general-service";
        if (categoryCode === "EXAM" || serviceName.includes("radio operator") || serviceName.includes("exam")) {
          wizType = "general-service";
        } else if (serviceName.includes("cpe") || serviceName.includes("customer premise")) {
          wizType = "cpe-accreditation";
        }
        setActiveWizardService(wizType);

        if (fullDraft.applicants && fullDraft.applicants.length > 0) {
          const isDraftRecord = (val: unknown): val is Record<string, unknown> =>
            typeof val === "object" && val !== null;

          const rawDraftReqs: Array<Record<string, unknown>> = [];
          if (Array.isArray(fullDraft.requirements)) {
            fullDraft.requirements.forEach((item: unknown) => {
              if (isDraftRecord(item)) rawDraftReqs.push(item);
            });
          }

          const buildDraftUploadsMap = (applicantObj: unknown, totalCount: number, isCpeMode: boolean) => {
            const uploadsMap: Record<
              string,
              | { name: string; uri: string; type?: string; storedFileId?: string; submittedRequirementId?: string }
              | Array<{ name: string; uri: string; type?: string; storedFileId?: string; submittedRequirementId?: string }>
            > = {};
            const appIdCandidate = isDraftRecord(applicantObj) && typeof applicantObj.id === "string"
              ? applicantObj.id
              : isDraftRecord(applicantObj) && typeof applicantObj.applicantId === "string"
              ? applicantObj.applicantId
              : "";

            const perAppReqs: Array<Record<string, unknown>> = [];
            if (isDraftRecord(applicantObj) && Array.isArray(applicantObj.requirements)) {
              applicantObj.requirements.forEach((item: unknown) => {
                if (isDraftRecord(item)) perAppReqs.push(item);
              });
            }

            const matchedReqs = rawDraftReqs.filter((r) => {
              const rAppId = typeof r.applicantId === "string" ? r.applicantId : "";
              return (
                (appIdCandidate !== "" && rAppId === appIdCandidate) ||
                (totalCount <= 1 && (!rAppId || rAppId === fullDraft.id || rAppId === "00000000-0000-0000-0000-000000000000"))
              );
            });

            const combinedReqs = matchedReqs.length > 0 ? matchedReqs : perAppReqs;
            const groupedSlotIndexByReq = new Map<string, string>();
            let nextCpeSlotIdx = 0;

            combinedReqs.forEach((r, rIdx) => {
              const storedFileId = typeof r.storedFileId === "string" && r.storedFileId.trim() !== ""
                ? r.storedFileId.trim()
                : undefined;
              const rawUrl = typeof r.url === "string" ? r.url.trim() : "";
              if (!storedFileId && !rawUrl) return;

              const reqName = typeof r.requirementName === "string" ? r.requirementName.trim() : "";
              const fileName = typeof r.fileName === "string" && r.fileName.trim() !== ""
                ? r.fileName.trim()
                : (reqName || `Document_${rIdx + 1}`);
              const contentType = typeof r.contentType === "string" ? r.contentType : undefined;
              const resolvedUri = rawUrl || (storedFileId && fullDraft.tenantId
                ? `/api/v2/tenants/${fullDraft.tenantId}/storage/files/${storedFileId}`
                : "");
              const submittedRequirementId = typeof r.id === "string" && r.id.trim() !== ""
                ? r.id.trim()
                : undefined;

              const reqId = typeof r.requirementId === "string" && r.requirementId.trim() !== "" ? r.requirementId.trim() : "";
              const svrId = typeof r.serviceVariantRequirementId === "string" && r.serviceVariantRequirementId.trim() !== "" ? r.serviceVariantRequirementId.trim() : "";

              let slotKey: string;
              if (isCpeMode) {
                const groupIdentity = reqId || svrId || reqName || `idx-${rIdx}`;
                const existingKey = groupedSlotIndexByReq.get(groupIdentity);
                if (existingKey !== undefined) {
                  slotKey = existingKey;
                } else {
                  slotKey = String(nextCpeSlotIdx++);
                  groupedSlotIndexByReq.set(groupIdentity, slotKey);
                }
              } else {
                slotKey = reqId ? `req-${reqId}` : svrId ? `req-${svrId}` : `req-${rIdx}`;
              }

              const nextItem = {
                name: fileName,
                uri: resolvedUri,
                type: contentType,
                storedFileId,
                submittedRequirementId,
              };

              const existing = uploadsMap[slotKey];
              if (existing === undefined) {
                uploadsMap[slotKey] = nextItem;
              } else if (Array.isArray(existing)) {
                uploadsMap[slotKey] = [...existing, nextItem];
              } else {
                uploadsMap[slotKey] = [existing, nextItem];
              }
            });
            return uploadsMap;
          };

          const totalDraftApplicants = fullDraft.applicants.length;

          if (wizType === "cpe-accreditation") {
            const mappedCpeApps = fullDraft.applicants.map((a: any, idx: number) => {
              const d = a.details || a || {};
              return {
                id: idx + 1,
                appType: "NEW" as const,
                years: "1",
                variation: "",
                accreditationNo: "",
                businessName: d.lastName || d.name || "",
                entityType: "",
                dtiNo: "",
                regionName: "",
                province: "",
                city: "",
                barangay: "",
                street: d.address || "",
                zone: "",
                unitBldgNo: "",
                zipCode: d.zipCode || "",
                contactNo: d.contactNumber || a.contactNumber || "",
                email: d.emailAddress || a.email || "",
                engineerName: "",
                eceNo: "",
                technicianName: "",
                ectNo: "",
                expiryMonth: "",
                expiryYear: "",
                uploads: buildDraftUploadsMap(a, totalDraftApplicants, true),
                files: {},
              };
            });
            setApplicants(mappedCpeApps);
          } else {
            const mappedGeneralApps = fullDraft.applicants.map((a: any, idx: number) => {
              const d = a.details || a || {};
              const birthParts = (d.birthDate || "").split("-");
              const rawFormFieldValues = (a.formFieldValues || []).map((fv: any) => ({
                fieldId: fv.fieldId,
                fieldLabel: fv.fieldLabel,
                value: fv.value || "",
              }));
              const findDraftField = (predicate: (lbl: string, id: string) => boolean): string => {
                const found = rawFormFieldValues.find((fv: { fieldId?: string; fieldLabel?: string; value?: string }) =>
                  predicate((fv.fieldLabel || "").toLowerCase(), (fv.fieldId || "").toLowerCase())
                );
                return found?.value || "";
              };
              const schoolVal =
                d.schoolAttended ||
                d.schoolName ||
                a.schoolAttended ||
                a.schoolName ||
                findDraftField((lbl, id) => id.includes("0061") || lbl.includes("school") || lbl.includes("university"));
              const courseVal =
                d.courseTaken ||
                d.courseDegree ||
                a.courseTaken ||
                a.courseDegree ||
                findDraftField((lbl, id) => id.includes("0062") || lbl.includes("course") || lbl.includes("degree") || lbl.includes("program"));
              const yearGradVal =
                d.yearGraduated ||
                a.yearGraduated ||
                findDraftField((lbl, id) => id.includes("0063") || lbl.includes("graduat"));

              const companyObj = isDraftRecord(a.company)
                ? a.company
                : isDraftRecord(d.company)
                ? d.company
                : null;
              const readCompanyStr = (key: string): string => {
                if (companyObj && typeof companyObj[key] === "string") {
                  return String(companyObj[key]);
                }
                return "";
              };
              const rawApplicantType = typeof a.applicantType === "string" ? a.applicantType.toLowerCase() : "";
              const resolvedApplicantType: "individual" | "company" =
                rawApplicantType === "company" ||
                readCompanyStr("name").trim().length > 0 ||
                (typeof a.companyName === "string" && a.companyName.trim().length > 0)
                  ? "company"
                  : "individual";
              const resolvedCompanyName =
                readCompanyStr("name") ||
                (typeof a.companyName === "string" ? a.companyName : "") ||
                (typeof d.companyName === "string" ? d.companyName : "");
              const resolvedCompanyAddress =
                readCompanyStr("address") ||
                (typeof a.companyAddress === "string" ? a.companyAddress : "");
              const resolvedCompanyEmail =
                readCompanyStr("email") ||
                (typeof a.companyEmail === "string" ? a.companyEmail : "");
              const resolvedCompanyContact =
                readCompanyStr("contactNumber") ||
                (typeof a.companyContactNumber === "string" ? a.companyContactNumber : "");
              const resolvedRegNo =
                readCompanyStr("registrationNumber") ||
                (typeof a.dtiSecRegistration === "string" ? a.dtiSecRegistration : "");

              return {
                id: idx + 1,
                applicantType: resolvedApplicantType,
                companyName: resolvedCompanyName || undefined,
                companyAddress: resolvedCompanyAddress || undefined,
                companyEmail: resolvedCompanyEmail || undefined,
                companyContactNumber: resolvedCompanyContact || undefined,
                dtiSecRegistration: resolvedRegNo || undefined,
                firstName: d.firstName || "",
                lastName: d.lastName || "",
                middleName: d.middleName || "",
                suffix: d.suffix || "",
                representativeFirstName: resolvedApplicantType === "company" ? d.firstName || undefined : undefined,
                representativeMiddleName: resolvedApplicantType === "company" ? d.middleName || undefined : undefined,
                representativeLastName: resolvedApplicantType === "company" ? d.lastName || undefined : undefined,
                representativeSuffix: resolvedApplicantType === "company" ? d.suffix || undefined : undefined,
                representativeEmail: resolvedApplicantType === "company" ? (d.emailAddress || d.email || a.email || undefined) : undefined,
                representativeContactNumber: resolvedApplicantType === "company" ? (d.contactNumber || d.contactNo || a.contactNumber || undefined) : undefined,
                email: d.emailAddress || d.email || a.email || "",
                contactNo: d.contactNumber || d.contactNo || a.contactNumber || "",
                address: d.address || d.streetAddress || "",
                street: d.street || d.address || d.streetAddress || "",
                barangay: d.barangay || findDraftField((lbl, id) => id.includes("0054") || lbl === "barangay"),
                city: d.city || d.municipality || findDraftField((lbl, id) => id.includes("0053") || lbl.includes("city") || lbl.includes("municipality")),
                province: d.province || findDraftField((lbl, id) => id.includes("0052") || lbl === "province"),
                region: d.region || findDraftField((lbl, id) => id.includes("0051") || lbl === "region"),
                zipCode: d.zipCode || findDraftField((lbl, id) => id.includes("0056") || lbl.includes("zip") || lbl.includes("postal")),
                sex: d.sex || d.gender || findDraftField((lbl, id) => id.includes("0041") || lbl === "sex" || lbl === "gender"),
                civilStatus: d.civilStatus || findDraftField((lbl, id) => id.includes("0042") || lbl.includes("civil status")),
                nationality: d.nationality || d.citizenship || findDraftField((lbl, id) => id.includes("0043") || lbl.includes("nationality") || lbl.includes("citizenship")),
                schoolName: schoolVal,
                schoolAttended: schoolVal,
                courseDegree: courseVal,
                courseTaken: courseVal,
                yearGraduated: yearGradVal,
                signatureUrl: d.eSignature || d.signatureUrl || a.eSignature || findDraftField((lbl, id) => id.includes("0012") || lbl.includes("signature")),
                birthYear: birthParts[0] || "",
                birthMonth: birthParts[1] ? ["January","February","March","April","May","June","July","August","September","October","November","December"][parseInt(birthParts[1], 10) - 1] || "" : "",
                birthDay: birthParts[2] ? String(parseInt(birthParts[2], 10)) : "",
                notes: "",
                selectedVariantId: a.serviceVariantId || fullDraft.serviceVariantId || "",
                selectedVariantName: a.serviceVariantName || fullDraft.serviceVariantName || fullDraft.serviceVariantType || undefined,
                formFieldValues: rawFormFieldValues,
                uploads: buildDraftUploadsMap(a, totalDraftApplicants, false),
                files: {},
              };
            });
            setGeneralApplicants(mappedGeneralApps);
          }
        }

        const targetStep = 3;
        setWizardStep(targetStep);
        setExamWizardStep(targetStep);
      });
    }, Platform.OS === "web" ? 0 : 300);
  };

  const syncDraftToServerSilently = async () => {
    if (isSilentSyncRunningRef.current || isSavingDraft || isSubmissionRestricted) return;
    if (!activeWizardService || !selectedService) return;
    if (currentActiveStep < 2) return;
    if (Platform.OS === "web" && typeof navigator !== "undefined" && navigator.onLine === false) {
      setAutoSaveStatus("offline-saved");
      return;
    }

    const effectiveTenantId = resolveEffectiveTenantId(selectedRegionId);
    if (!effectiveTenantId) return;

    isSilentSyncRunningRef.current = true;
    setAutoSaveStatus("saving");
    try {
      const months: Record<string, string> = {
        January: "01", February: "02", March: "03", April: "04", May: "05", June: "06",
        July: "07", August: "08", September: "09", October: "10", November: "11", December: "12",
      };

      let svId: string | null = null;
      let sveIds: string[] = [];
      let mappedApplicants: Array<Record<string, unknown>> = [];

      if (activeWizardService === "general-service") {
        const activeApp = generalApplicants[currentGeneralApplicantIndex];
        if (activeApp) {
          svId = activeApp.selectedVariantId || null;
          sveIds = activeApp.selectedElementId ? [activeApp.selectedElementId] : [];
        }
        mappedApplicants = generalApplicants.map((app) => {
          const hasBirth = Boolean(app.birthYear && app.birthMonth && app.birthDay);
          const monthNum = months[app.birthMonth] || "01";
          const day = (app.birthDay || "1").padStart(2, "0");
          return {
            serviceId: selectedService.id && isGuid(selectedService.id) ? selectedService.id : null,
            serviceVariantId: app.selectedVariantId && isGuid(app.selectedVariantId) ? app.selectedVariantId : (svId && isGuid(svId) ? svId : null),
            firstName: app.firstName?.trim() || "",
            lastName: app.lastName?.trim() || "",
            email: app.email?.trim() || "",
            contactNumber: app.contactNo?.trim() || "",
            address: app.address?.trim() || "",
            birthDate: hasBirth ? `${app.birthYear}-${monthNum}-${day}` : undefined,
            sex: app.sex || undefined,
            civilStatus: app.civilStatus || undefined,
            nationality: app.nationality || undefined,
            zipCode: app.zipCode || undefined,
            schoolAttended: app.schoolName || app.schoolAttended || undefined,
            courseTaken: app.courseDegree || app.courseTaken || undefined,
            yearGraduated: app.yearGraduated || undefined,
            eSignature: app.signatureUrl || undefined,
            formFieldValues: Array.from(
              synthesizeAllApplicantFieldValues(app)
                .reduce((map, fv) => {
                  if (isGuid(fv.fieldId)) {
                    map.set(fv.fieldId, fv.value || "");
                  }
                  return map;
                }, new Map<string, string>())
                .entries()
            ).map(([fieldId, value]) => ({ fieldId, value })),
          };
        });
      } else if (activeWizardService === "radio-operator-exam") {
        const activeApp = examApplicants[currentExamApplicantIndex];
        if (activeApp) {
          svId = activeApp.selectedVariantId || null;
          sveIds = activeApp.selectedElementId ? [activeApp.selectedElementId] : [];
        }
        mappedApplicants = examApplicants.map((app) => ({
          serviceId: selectedService.id && isGuid(selectedService.id) ? selectedService.id : null,
          serviceVariantId: app.selectedVariantId && isGuid(app.selectedVariantId) ? app.selectedVariantId : (svId && isGuid(svId) ? svId : null),
          firstName: app.firstName?.trim() || "",
          lastName: app.lastName?.trim() || "",
          email: app.email?.trim() || "",
          contactNumber: app.contactNo?.trim() || "",
          address: [app.street, app.barangay, app.city, app.province].filter(Boolean).join(", "),
          formFieldValues: [],
        }));
      } else if (activeWizardService === "cpe-accreditation") {
        mappedApplicants = applicants.map((app) => ({
          serviceId: selectedService.id && isGuid(selectedService.id) ? selectedService.id : null,
          firstName: app.businessName?.trim() || "",
          lastName: app.entityType?.trim() || "",
          email: app.email?.trim() || "",
          contactNumber: app.contactNo?.trim() || "",
          address: [app.unitBldgNo, app.street, app.barangay, app.city, app.province].filter(Boolean).join(", "),
          formFieldValues: [],
        }));
      }

      if (mappedApplicants.length === 0) return;

      const payload = {
        tenantId: effectiveTenantId,
        submissionMode: appMode === "BULK" ? "Bulk" : "Single",
        serviceId: selectedService.id && isGuid(selectedService.id) ? selectedService.id : null,
        scheduleId: selectedScheduleId && isGuid(selectedScheduleId) ? selectedScheduleId : null,
        fieldOfficeId: selectedOfficeId && isGuid(selectedOfficeId) ? selectedOfficeId : null,
        serviceVariantId: svId && isGuid(svId) ? svId : null,
        serviceVariantElementIds: sveIds.filter(isGuid),
        isDraft: true,
        existingDraftId: activeDraftId && isGuid(activeDraftId) ? activeDraftId : null,
        applicants: mappedApplicants,
      };

      const res = await api.post<{ succeeded: boolean; data: string }>("/api/v2/applications", payload, { silent: true });
      if (res?.data && typeof res.data === "string" && isGuid(res.data)) {
        if (res.data !== activeDraftId) {
          setActiveDraftId(res.data);
        }
      }
      pendingServerSyncRef.current = false;
      setAutoSaveStatus("saved-synced");
      flushLocalAutoSaveRef.current();
    } catch {
      pendingServerSyncRef.current = true;
      const onlineNow = Platform.OS === "web" && typeof navigator !== "undefined" && typeof navigator.onLine === "boolean"
        ? navigator.onLine
        : true;
      setAutoSaveStatus(onlineNow ? "saved-local" : "offline-saved");
    } finally {
      isSilentSyncRunningRef.current = false;
    }
  };

  const syncDraftRef = useRef(syncDraftToServerSilently);
  syncDraftRef.current = syncDraftToServerSilently;

  // Debounced background server draft sync while online (8 seconds after last change)
  useEffect(() => {
    if (!isOnline || !activeWizardService || !selectedService || currentActiveStep < 2) return;
    if (!resolveEffectiveTenantId(selectedRegionId)) return;

    const timer = setTimeout(() => {
      if (pendingServerSyncRef.current) {
        void syncDraftRef.current();
      }
    }, 8000);

    return () => clearTimeout(timer);
  }, [
    isOnline,
    activeWizardService,
    selectedService,
    currentActiveStep,
    selectedRegionId,
    selectedOfficeId,
    selectedScheduleId,
    appMode,
    generalApplicants,
    examApplicants,
    applicants,
  ]);

  // Listen to browser online/offline transitions and automatically sync pending drafts on reconnect
  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    const handleOnline = () => {
      setIsOnline(true);
      if (pendingServerSyncRef.current) {
        void syncDraftRef.current();
      }
    };
    const handleOffline = () => {
      setIsOnline(false);
      if (activeWizardService !== null) {
        flushLocalAutoSaveRef.current();
        setAutoSaveStatus("offline-saved");
      }
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [activeWizardService]);

  const loadDraftRef = useRef(loadDraft);
  loadDraftRef.current = loadDraft;

  useEffect(() => {
    const pendingId = consumePendingDraftId();
    if (pendingId) {
      skipAutoRestoreRef.current = true;
      void loadDraftRef.current({ id: pendingId });
    }
    const unsubscribe = subscribeToPendingDraft((draftId) => {
      skipAutoRestoreRef.current = true;
      void loadDraftRef.current({ id: draftId });
    });
    return unsubscribe;
  }, []);

  const handleAddGeneralApplicant = () => {
    const nextId = generalApplicants.length + 1;
    const baseApp = generalApplicants[0];
    const isIndiv = isServiceVariantIndividual(
      selectedService,
      undefined,
      baseApp?.selectedVariantId,
      baseApp?.selectedVariantName
    );
    const newApp: GeneralApplicantData = {
      ...initialGeneralApplicant(nextId),
      selectedVariantId: baseApp?.selectedVariantId,
      selectedVariantName: baseApp?.selectedVariantName,
      selectedElementId: baseApp?.selectedElementId,
      selectedElementTitle: baseApp?.selectedElementTitle,
      applicantType: isIndiv ? "individual" : (baseApp?.applicantType || "company"),
      representativeName: baseApp?.representativeName,
      representativePosition: baseApp?.representativePosition,
      representativeFirstName: baseApp?.representativeFirstName,
      representativeMiddleName: baseApp?.representativeMiddleName,
      representativeLastName: baseApp?.representativeLastName,
      representativeSuffix: baseApp?.representativeSuffix,
      representativeEmail: baseApp?.representativeEmail,
      representativeContactNumber: baseApp?.representativeContactNumber,
      companyName: isIndiv ? (baseApp?.companyName || "") : "",
      dtiSecRegistration: isIndiv ? (baseApp?.dtiSecRegistration || "") : "",
      companyAddress: isIndiv ? (baseApp?.companyAddress || "") : "",
      companyRegion: isIndiv ? (baseApp?.companyRegion || "") : "",
      companyProvince: isIndiv ? (baseApp?.companyProvince || "") : "",
      companyCity: isIndiv ? (baseApp?.companyCity || "") : "",
      companyBarangay: isIndiv ? (baseApp?.companyBarangay || "") : "",
      companyStreet: isIndiv ? (baseApp?.companyStreet || "") : "",
      companyZipCode: isIndiv ? (baseApp?.companyZipCode || "") : "",
    };
    setGeneralApplicants((prev) => [...prev, newApp]);
    setCurrentGeneralApplicantIndex(generalApplicants.length);
    setWizardStep(3);
    setTriggerOpenApplicant((prev: number) => prev + 1);
  };

  const handleRemoveGeneralApplicant = (idx: number) => {
    setGeneralApplicants((prev) => {
      const updated = prev.filter((_, i) => i !== idx);
      setCurrentGeneralApplicantIndex(0);
      return updated;
    });
  };

  const handleRemoveMultipleGeneralApplicants = (indices: number[]) => {
    const toDeleteSet = new Set(indices);
    setGeneralApplicants((prev) => {
      const updated = prev.filter((_, i) => !toDeleteSet.has(i));
      setCurrentGeneralApplicantIndex(0);
      return updated;
    });
  };

  const handleAddExamApplicant = () => {
    const nextId = examApplicants.length + 1;
    const baseApp = examApplicants[0];
    const newApp: ExamApplicantData = {
      ...initialExamApplicant(nextId),
      selectedVariantId: baseApp?.selectedVariantId || "",
      selectedElementId: baseApp?.selectedElementId || "",
    };
    setExamApplicants((prev) => [...prev, newApp]);
    setCurrentExamApplicantIndex(examApplicants.length);
    setExamWizardStep(3);
  };

  const handleRemoveExamApplicant = (idx: number) => {
    setExamApplicants((prev) => {
      const updated = prev.filter((_, i) => i !== idx);
      setCurrentExamApplicantIndex(0);
      return updated;
    });
  };

  const handleRemoveMultipleExamApplicants = (indices: number[]) => {
    const toDeleteSet = new Set(indices);
    setExamApplicants((prev) => {
      const updated = prev.filter((_, i) => !toDeleteSet.has(i));
      setCurrentExamApplicantIndex(0);
      return updated;
    });
  };

  const handleRemoveApplicant = (idx: number) => {
    setApplicants((prev) => {
      const updated = prev.filter((_, i) => i !== idx);
      setCurrentApplicantIndex(0);
      return updated;
    });
  };

  const handleRemoveMultipleApplicants = (indices: number[]) => {
    const toDeleteSet = new Set(indices);
    setApplicants((prev) => {
      const updated = prev.filter((_, i) => !toDeleteSet.has(i));
      setCurrentApplicantIndex(0);
      return updated;
    });
  };

  const isLeftColumnHiddenOnMobile =
    isMobile && (selectedCategoryId !== null || selectedService !== null || activeWizardService !== null);

  const isWizardActive = activeWizardService !== null;
  const hideSidebar = isMobile;
  const hideCategories =
    (isWizardActive && isDetailsExpanded) ||
    (isWizardActive && width < 1024) ||
    isLeftColumnHiddenOnMobile;

  // Auto-select first category on desktop if none is currently selected
  const hasAutoSelectedCategory = useRef(false);
  useEffect(() => {
    if (hasAutoSelectedCategory.current) return;
    if (!isMobile && !selectedCategoryId && backendCategories && backendCategories.length > 0) {
      hasAutoSelectedCategory.current = true;
      setSelectedCategoryId(backendCategories[0].id);
      setServiceId(backendCategories[0].id);
    }
  }, [isMobile, backendCategories, selectedCategoryId]);

  const userProfile = useMemo(() => {
    if (clerkUser !== null && clerkUser !== undefined) {
      return {
        name:
          clerkUser.fullName ||
          clerkUser.primaryEmailAddress?.emailAddress?.split("@")[0] ||
          "Client User",
        email: clerkUser.primaryEmailAddress?.emailAddress ?? "",
      };
    }
    return null;
  }, [clerkUser]);

  const handleSignOut = async () => {
    await signOut();
  };

  const activeCategory = useMemo(() => {
    let catId = selectedCategoryId;
    if (catId === null && selectedService) {
      catId = selectedService.serviceCategoryId || selectedService.serviceCategory?.id || null;
    }
    if (catId === null || !backendCategories) return null;
    const category = backendCategories.find((c: any) => {
      if (c.id === catId) return true;
      if (typeof c.code === "string" && typeof catId === "string") {
        const cCode = c.code.toLowerCase();
        const catLower = catId.toLowerCase();
        if (cCode === catLower) return true;
        if (catLower === "exams" && cCode === "exam") return true;
        if (catLower === "certificates" && cCode === "cert") return true;
        if (catLower === "licenses" && cCode === "lic") return true;
        if (catLower === "permits" && cCode === "prm") return true;
        if (catLower === "accreditations" && cCode === "accr") return true;
        if (catLower === "complaints" && (cCode === "req" || c.type === "RequestsAndComplaints")) return true;
      }
      return false;
    });
    if (!category) return null;

    const rawServices = (backendServices && backendServices.length > 0)
      ? backendServices
      : (allBackendServices ? allBackendServices.filter((s: any) => s.serviceCategoryId === category.id) : []);

    const servicesList = rawServices.map((bs: any) => {
      const backendInfo = (backendServiceInfos || []).find(
        (x: any) => x.serviceId === bs.id ||
                    x.serviceTitle?.toLowerCase() === bs.name.toLowerCase() ||
                    bs.name.toLowerCase().includes((x.serviceTitle || "").toLowerCase()) ||
                    (x.serviceTitle || "").toLowerCase().includes(bs.name.toLowerCase())
      );

      return {
        id: bs.id,
        code: bs.code,
        serviceCategoryId: category.id,
        category: category.name,
        title: bs.name,
        description: backendInfo?.information || bs.description || bs.name,
        whoMayAvail: backendInfo?.whoMayAvail || undefined,
        requirements: bs.requirements?.map((r: any) => r.name) || [],
        fee: bs.feeDescription || undefined,
        time: bs.estimatedDuration || undefined
      };
    });

    const code = category.code?.toUpperCase();
    const icon = code === "EXAM" ? "award"
               : code === "CERT" ? "file-text"
               : code === "LIC" ? "shield"
               : code === "PRM" ? "key"
               : code === "ACCR" ? "activity"
               : "help-circle";

    return {
      id: category.id,
      title: category.name,
      icon: icon as any,
      description: category.description || `NTC ${category.name} services.`,
      services: servicesList
    };
  }, [selectedCategoryId, selectedService, backendCategories, backendServices, allBackendServices, backendServiceInfos]);

  const searchResults = useMemo(() => {
    if (searchQuery.trim() === "" || !allBackendServices) return null;
    const query = searchQuery.toLowerCase();
    const results: { categoryTitle: string; service: NTCService }[] = [];

    allBackendServices.forEach((bs: any) => {
      if (
        bs.name.toLowerCase().includes(query) ||
        (bs.description && bs.description.toLowerCase().includes(query))
      ) {
        const cat = backendCategories?.find((c: any) => c.id === bs.serviceCategoryId);
        const backendInfo = (backendServiceInfos || []).find(
          (x: any) => x.serviceId === bs.id ||
                      x.serviceTitle?.toLowerCase() === bs.name.toLowerCase() ||
                      bs.name.toLowerCase().includes((x.serviceTitle || "").toLowerCase()) ||
                      (x.serviceTitle || "").toLowerCase().includes(bs.name.toLowerCase())
        );

        results.push({
          categoryTitle: cat?.name || "Services",
          service: {
            id: bs.id,
            code: bs.code,
            serviceCategoryId: bs.serviceCategoryId,
            category: cat?.name || "Services",
            title: bs.name,
            description: backendInfo?.information || bs.description || bs.name,
            whoMayAvail: backendInfo?.whoMayAvail || undefined,
            requirements: bs.requirements?.map((r: any) => r.name) || [],
            fee: bs.feeDescription || undefined,
            time: bs.estimatedDuration || undefined
          }
        });
      }
    });
    return results;
  }, [searchQuery, allBackendServices, backendCategories, backendServiceInfos]);

  const handleBackToCategories = () => {
    setSelectedCategoryId(null);
    setSelectedService(null);
    setServiceId(null);
  };

  const handleBackToServices = () => {
    setSelectedService(null);
    if (isMobile && selectedCategoryId === "search-active") {
      setSelectedCategoryId(null);
      setServiceId(null);
    }
  };

  const handleClearSearch = () => {
    setSearchQuery("");
    setSelectedCategoryId(null);
    setSelectedService(null);
    setServiceId(null);
  };

  const hasUnsavedChanges = () => {
    if (activeWizardService === null) return false;

    // Check if the wizard is on the success/completed screen
    if (activeWizardService === "cpe-accreditation" && wizardStep >= 8) return false;
    if (activeWizardService === "radio-operator-exam" && examWizardStep >= 7) return false;
    if (activeWizardService === "general-service" && wizardStep >= 6) return false;

    // Check if CPE Accreditation has actual changes
    if (activeWizardService === "cpe-accreditation") {
      if (wizardStep <= 2) return false;
      const app = applicants[0];
      if (!app) return false;
      return (
        applicants.length > 1 ||
        app.businessName.trim() !== "" ||
        app.dtiNo.trim() !== "" ||
        app.engineerName.trim() !== "" ||
        app.technicianName.trim() !== ""
      );
    }

    // Check if Radio Operator Exam has actual changes
    if (activeWizardService === "radio-operator-exam") {
      if (examWizardStep <= 2) return false;
      const app = examApplicants[0];
      if (!app) return false;
      return (
        examApplicants.length > 1 ||
        app.lastName.trim() !== "" ||
        app.firstName.trim() !== "" ||
        app.email.trim() !== ""
      );
    }

    // Check if General Service has actual changes
    if (activeWizardService === "general-service") {
      if (wizardStep <= 3) return false;
      const app = generalApplicants[0];
      if (!app) return false;
      return (
        generalApplicants.length > 1 ||
        app.firstName.trim() !== "" ||
        app.lastName.trim() !== "" ||
        app.email.trim() !== ""
      );
    }

    return false;
  };

  const confirmSwitchService = (onConfirm: () => void) => {
    if (activeWizardService !== null) {
      // Check if wizard is on final success screen
      const isSuccessStep =
        (activeWizardService === "cpe-accreditation" && wizardStep >= 8) ||
        (activeWizardService === "radio-operator-exam" && examWizardStep >= 7) ||
        (activeWizardService === "general-service" && wizardStep >= 6);

      if (isSuccessStep) {
        resetWizardState();
        setActiveWizardService(null);
        setSelectedService(null);
        onConfirm();
      } else {
        setPendingConfirmAction(() => () => {
          resetWizardState();
          setActiveWizardService(null);
          setSelectedService(null);
          onConfirm();
        });
        setConfirmModalVisible(true);
      }
    } else {
      onConfirm();
    }
  };

  const handleFormSubmit = async (formData: {
    applicantName: string;
    email: string;
    notes: string;
  }) => {
    if (selectedService === null) return;
    setSubmitting(true);
    try {
      await api.post(
        "/api/v2/applications",
        {
          title: selectedService.title,
          applicantName: formData.applicantName,
          email: formData.email,
          notes: formData.notes,
        }
      );
      removeActiveDraftOnSubmit();
      setIsModalOpen(false);
      toast.success(
        "Application Submitted",
        "Your application has been submitted successfully."
      );
    } catch (err: unknown) {
      console.error(err);
      toast.error("Submission Failed", extractApiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return {
    isMobile,
    width,
    navigation,
    searchQuery,
    setSearchQuery,
    selectedCategoryId,
    setSelectedCategoryId,
    selectedService,
    setSelectedService,
    serviceId,
    setServiceId,
    backendCategories,
    allBackendServices,
    isModalOpen,
    setIsModalOpen,
    submitting,
    activeWizardService,
    setActiveWizardService,
    isDetailsExpanded,
    setIsDetailsExpanded,
    wizardStep,
    setWizardStep,
    selectedRegionId,
    setSelectedRegionId,
    selectedOfficeId,
    setSelectedOfficeId,
    selectedScheduleId,
    setSelectedScheduleId,
    appMode,
    setAppMode,
    confirmModalVisible,
    setConfirmModalVisible,
    pendingConfirmAction,
    setPendingConfirmAction,
    bulkMethod,
    setBulkMethod,
    isFileUploaded,
    setIsFileUploaded,
    uploadedFileName,
    setUploadedFileName,
    applicants,
    setApplicants,
    currentApplicantIndex,
    setCurrentApplicantIndex,
    examWizardStep,
    setExamWizardStep,
    examApplicants,
    setExamApplicants,
    currentExamApplicantIndex,
    setCurrentExamApplicantIndex,
    isBulkSubmitOpen,
    setIsBulkSubmitOpen,
    generalApplicants,
    setGeneralApplicants,
    currentGeneralApplicantIndex,
    setCurrentGeneralApplicantIndex,
    triggerOpenApplicant,
    setTriggerOpenApplicant,
    triggerBulkSubmit,
    setTriggerBulkSubmit,
    variantRequirements,
    drafts,
    activeDraftId,
    removeActiveDraftOnSubmit,
    viewingDraftsCategory,
    setViewingDraftsCategory,
    resetWizardState,
    saveActiveAsDraft,
    deleteDraft,
    deleteDrafts,
    isSavingDraft,
    setIsSavingDraft,
    autoSaveStatus,
    lastAutoSavedAt,
    restoredFromAutoSave,
    isOnline,
    dismissRestoredNotice,
    discardAutoSavedDraft,
    draftErrorMessage,
    setDraftErrorMessage,
    loadDraft,
    handleAddGeneralApplicant,
    handleRemoveGeneralApplicant,
    handleRemoveMultipleGeneralApplicants,
    handleAddExamApplicant,
    handleRemoveExamApplicant,
    handleRemoveMultipleExamApplicants,
    handleRemoveApplicant,
    handleRemoveMultipleApplicants,
    isLeftColumnHiddenOnMobile,
    isWizardActive,
    hideSidebar,
    hideCategories,
    userProfile,
    handleSignOut,
    activeCategory,
    searchResults,
    handleBackToCategories,
    handleBackToServices,
    handleClearSearch,
    isSubmissionRestricted,
    requestAccessModalVisible,
    setRequestAccessModalVisible,
    handleRequestAccess,
    currentUserProfile,
    confirmSwitchService,
    handleFormSubmit,
  };
}

export type ServicesState = ReturnType<typeof useServices>;
