"use client";

import React, { useState, useEffect, useMemo, Suspense } from "react";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import { CircleDollarSign, Plus, Search, Coins, Tag, Blocks, Scale, Landmark, Loader2, X, GitBranch } from "lucide-react";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { formatApplicationType } from "@/components/fees/ServiceVariantFeesTable";
import { useFeesService } from "@/services/feesService";
import { useAdminScope } from "@/lib/admin-scope-context";
import { useSWRConfig } from "swr";
import {
  Fee,
  ServiceFee,
  ServiceVariantFee,
  ServiceVariantElementFee,
  ServiceFeeGroup,
  ServiceVariantFeeGroup,
  ServiceVariantElementFeeGroup,
  Element,
  FeeCalculationMode,
  UacsAccountDto,
  CreateUacsAccountPayload,
  RemapUacsAccountPayload,
  ComputationRuleVariantGroupDto,
} from "@edge/api";
import { Button } from "@/components/ui/button";
import { FeesTable } from "@/components/fees/FeesTable";
import { UacsAccountsTable } from "@/components/fees/UacsAccountsTable";
import { UacsAccountFormDialog } from "@/components/fees/UacsAccountFormDialog";
import { RemapUacsAccountDialog } from "@/components/fees/RemapUacsAccountDialog";
import { ServiceFeesTable } from "@/components/fees/ServiceFeesTable";
import { ServiceVariantFeesTable } from "@/components/fees/ServiceVariantFeesTable";
import { ServiceVariantElementFeesTable } from "@/components/fees/ServiceVariantElementFeesTable";
import { ComputationRuleVariantsTable } from "@/components/fees/ComputationRuleVariantsTable";
import { ManageLinkedFeesDialog, ManageLinkedFeesEntityType } from "@/components/fees/ManageLinkedFeesDialog";
import { CreateRecordDialog } from "@/components/fees/CreateRecordDialog";
import { EditRecordDialog } from "@/components/fees/EditRecordDialog";
import { ConfirmActionDialog } from "@/components/ui/confirm-action-dialog";
import { isForbiddenError, PageForbiddenState } from "@/components/PageForbiddenState";
import { showToast, getErrorMessage } from "@/components/ui/toast-notification";

type FeeRecordTabType = "fees" | "service-fees" | "service-variant-fees" | "service-variant-element-fees";
type TabType = FeeRecordTabType | "uacs-accounts" | "conditional-rules";

const VALID_FEE_TABS: readonly TabType[] = [
  "fees",
  "uacs-accounts",
  "service-fees",
  "service-variant-fees",
  "conditional-rules",
  "service-variant-element-fees",
];

const isValidFeeTab = (val: string | null): val is TabType => {
  if (val === null) return false;
  return VALID_FEE_TABS.some((t) => t === val);
};

const APPLICATION_TYPE_OPTIONS: { value: string; label: string }[] = [
  { value: "", label: "All Application Types" },
  { value: "New", label: "New Application" },
  { value: "Renewal", label: "Renewal" },
  { value: "Modification", label: "Modification" },
  { value: "FirstTaker", label: "First Taker" },
  { value: "Retaker", label: "Retaker" },
  { value: "Upgrade", label: "Upgrade" },
  { value: "VSAT", label: "VSAT" },
  { value: "Private", label: "Private" },
  { value: "CivicActionGroup", label: "Civic Action Group" },
  { value: "Government", label: "Government" },
  { value: "NA", label: "N/A" },
];

interface ConfirmConfig {
  title: string;
  description: string;
  actionType: "create" | "edit" | "delete" | "toggle-status" | "delete-uacs" | "toggle-uacs-status";
  payload: {
    tab?: TabType;
    item?: Fee | ServiceFee | ServiceVariantFee | ServiceVariantElementFee;
    uacsAccount?: UacsAccountDto;
    newStatus?: boolean;
  };
}

function FeesNotesContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const tabQuery = searchParams.get("tab");
  const initialTab: TabType = isValidFeeTab(tabQuery) ? tabQuery : "fees";

  const { isSystemAdmin } = useAdminScope();
  const canManage = isSystemAdmin;
  const { mutate: globalMutate } = useSWRConfig();

  const {
    useFees, createFee, updateFee, deleteFee, toggleFeeStatus,
    useUacsAccounts, createUacsAccount, updateUacsAccount, remapUacsAccount, toggleUacsAccountStatus, deleteUacsAccount,
    useServiceFees, createServiceFee, updateServiceFee, deleteServiceFee,
    useServiceVariantFees, createServiceVariantFee, updateServiceVariantFee, deleteServiceVariantFee,
    useServiceVariantElementFees, createServiceVariantElementFee, updateServiceVariantElementFee, deleteServiceVariantElementFee,
    useComputationRuleVariantGroups,
    useElements, useServices,
  } = useFeesService();

  const [activeTab, setActiveTabState] = useState<TabType>(initialTab);

  useEffect(() => {
    const currentTabParam = searchParams.get("tab");
    if (isValidFeeTab(currentTabParam) && currentTabParam !== activeTab) {
      setActiveTabState(currentTabParam);
    }
  }, [searchParams]);

  const setActiveTab = (newTab: TabType) => {
    setActiveTabState(newTab);
    setCurrentPage(1);
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", newTab);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [serviceFilter, setServiceFilter] = useState("");
  const [selectedServiceLabel, setSelectedServiceLabel] = useState("");
  const [serviceSearchInput, setServiceSearchInput] = useState("");
  const [debouncedServiceSearch, setDebouncedServiceSearch] = useState("");
  const [applicationTypeFilter, setApplicationTypeFilter] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setCurrentPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedServiceSearch(serviceSearchInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [serviceSearchInput]);

  const handleServiceFilterChange = (val: string) => {
    setServiceFilter(val);
    if (val === "") {
      setSelectedServiceLabel("");
    } else {
      const matched = filterServices.find((s) => s.id === val);
      if (matched !== undefined) {
        setSelectedServiceLabel(matched.name);
      }
    }
    setCurrentPage(1);
  };

  const handleAppTypeFilterChange = (val: string) => {
    setApplicationTypeFilter(val);
    setCurrentPage(1);
  };

  const handlePageSizeChange = (newSize: number) => {
    setPageSize(newSize);
    setCurrentPage(1);
  };

  const handleClearFilters = () => {
    setSearchInput("");
    setDebouncedSearch("");
    setServiceFilter("");
    setSelectedServiceLabel("");
    setServiceSearchInput("");
    setDebouncedServiceSearch("");
    setApplicationTypeFilter("");
    setCurrentPage(1);
  };

  const hasActiveFilters =
    searchInput.trim().length > 0 ||
    serviceFilter !== "" ||
    applicationTypeFilter !== "";
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isUacsFormOpen, setIsUacsFormOpen] = useState(false);
  const [editingUacsAccount, setEditingUacsAccount] = useState<UacsAccountDto | null>(null);
  const [remapUacsTarget, setRemapUacsTarget] = useState<UacsAccountDto | null>(null);

  const [selectedFee, setSelectedFee] = useState<Fee | null>(null);
  const [selectedServiceFee, setSelectedServiceFee] = useState<ServiceFee | null>(null);
  const [selectedServiceVariantFee, setSelectedServiceVariantFee] = useState<ServiceVariantFee | null>(null);
  const [selectedServiceVariantElementFee, setSelectedServiceVariantElementFee] = useState<ServiceVariantElementFee | null>(null);

  // Manage Linked Fees Dialog State
  const [manageDialog, setManageDialog] = useState<{
    open: boolean;
    entityType: ManageLinkedFeesEntityType;
    entityId: string | null;
    secondaryId?: string | null;
    serviceId?: string | null;
    entityTitle: string;
    entitySubtitle?: string;
    initialTab?: "fees" | "rules" | "simulator";
  }>({
    open: false,
    entityType: "service",
    entityId: null,
    entityTitle: "",
  });

  const [createContext, setCreateContext] = useState<{
    serviceId?: string | null;
    serviceVariantId?: string | null;
    elementId?: string | null;
  }>({});

  // Confirmation States
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmConfig, setConfirmConfig] = useState<ConfirmConfig | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);

  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const { data: fees = [], totalCount: feesTotalCount, mutate: mutateFees, isLoading: loadingFees, error: errorFees } = useFees(
    activeTab === "fees" ? currentPage : 1,
    activeTab === "fees" ? pageSize : 9999,
    activeTab === "fees" ? debouncedSearch : undefined,
    activeTab === "fees" || isCreateOpen || isEditOpen
  );
  const { groups: serviceFeeGroups = [], data: serviceFees = [], totalCount: serviceFeesTotalCount, mutate: mutateServiceFees, isLoading: loadingSFees, error: errorSFees } = useServiceFees(
    activeTab === "service-fees" && serviceFilter ? serviceFilter : undefined,
    activeTab === "service-fees" ? currentPage : 1,
    activeTab === "service-fees" ? pageSize : 9999,
    activeTab === "service-fees" ? debouncedSearch : undefined,
    activeTab === "service-fees" || isCreateOpen || isEditOpen
  );
  const { groups: serviceVariantFeeGroups = [], totalCount: serviceVariantFeesTotalCount, mutate: mutateServiceVariantFees, isLoading: loadingSVFees, error: errorSVFees } = useServiceVariantFees(
    undefined,
    activeTab === "service-variant-fees" ? currentPage : 1,
    activeTab === "service-variant-fees" ? pageSize : 9999,
    activeTab === "service-variant-fees" ? debouncedSearch : undefined,
    activeTab === "service-variant-fees",
    {
      serviceId: activeTab === "service-variant-fees" && serviceFilter ? serviceFilter : undefined,
      applicationType: activeTab === "service-variant-fees" && applicationTypeFilter ? applicationTypeFilter : undefined,
    }
  );
  const { groups: serviceVariantElementFeeGroups = [], totalCount: serviceVariantElementFeesTotalCount, mutate: mutateServiceVariantElementFees, isLoading: loadingSVEFees, error: errorSVEFees } = useServiceVariantElementFees(
    undefined,
    undefined,
    activeTab === "service-variant-element-fees" ? currentPage : 1,
    activeTab === "service-variant-element-fees" ? pageSize : 9999,
    activeTab === "service-variant-element-fees" ? debouncedSearch : undefined,
    activeTab === "service-variant-element-fees",
    {
      serviceId: activeTab === "service-variant-element-fees" && serviceFilter ? serviceFilter : undefined,
      applicationType: activeTab === "service-variant-element-fees" && applicationTypeFilter ? applicationTypeFilter : undefined,
    }
  );
  const { data: elements = [] } = useElements(
    1,
    9999,
    undefined,
    activeTab === "service-variant-element-fees" || isCreateOpen || isEditOpen
  );

  const {
    data: uacsAccounts = [],
    totalCount: uacsTotalCount,
    isLoading: loadingUacs,
    error: errorUacs,
  } = useUacsAccounts(
    activeTab === "uacs-accounts" ? currentPage : 1,
    activeTab === "uacs-accounts" ? pageSize : 200,
    activeTab === "uacs-accounts" ? debouncedSearch : undefined,
    undefined,
    activeTab === "uacs-accounts" || activeTab === "fees" || isCreateOpen || isEditOpen || isUacsFormOpen || remapUacsTarget !== null
  );

  const { data: allUacsAccounts = [] } = useUacsAccounts(
    1,
    200,
    undefined,
    undefined,
    isUacsFormOpen || remapUacsTarget !== null || (activeTab === "fees" && (isCreateOpen || isEditOpen))
  );

  const {
    data: conditionalRuleGroups = [],
    totalCount: conditionalRulesTotalCount,
    isLoading: loadingConditionalRules,
    error: errorConditionalRules,
  } = useComputationRuleVariantGroups(
    activeTab === "conditional-rules" ? currentPage : 1,
    activeTab === "conditional-rules" ? pageSize : 10,
    activeTab === "conditional-rules" ? debouncedSearch : undefined,
    activeTab === "conditional-rules",
    {
      serviceId: activeTab === "conditional-rules" && serviceFilter ? serviceFilter : undefined,
      applicationType: activeTab === "conditional-rules" && applicationTypeFilter ? applicationTypeFilter : undefined,
    }
  );

  const error = errorFees || errorUacs || errorSFees || errorSVFees || errorSVEFees || errorConditionalRules;

  // Paginated backend-driven search for the toolbar Service Filter dropdown
  const {
    data: filterServices = [],
    isLoading: loadingFilterServices,
  } = useServices(activeTab !== "fees" && activeTab !== "uacs-accounts", {
    pageNumber: 1,
    pageSize: 25,
    searchTerm: debouncedServiceSearch.length > 0 ? debouncedServiceSearch : undefined,
  });

  // Full service list fetched only when Create / Edit / Manage dialogs open
  const { data: dialogServices = [] } = useServices(
    isCreateOpen || isEditOpen || manageDialog.open
  );

  const serviceFilterOptions = useMemo(() => {
    const options: { value: string; label: string }[] = [{ value: "", label: "All Services" }];
    if (
      serviceFilter !== "" &&
      selectedServiceLabel !== "" &&
      !filterServices.some((s) => s.id === serviceFilter)
    ) {
      options.push({ value: serviceFilter, label: selectedServiceLabel });
    }
    for (const s of filterServices) {
      options.push({ value: s.id, label: s.name });
    }
    return options;
  }, [filterServices, serviceFilter, selectedServiceLabel]);

  const isActiveTabLoading =
    (activeTab === "fees" && loadingFees) ||
    (activeTab === "uacs-accounts" && loadingUacs) ||
    (activeTab === "service-fees" && loadingSFees) ||
    (activeTab === "service-variant-fees" && loadingSVFees) ||
    (activeTab === "conditional-rules" && loadingConditionalRules) ||
    (activeTab === "service-variant-element-fees" && loadingSVEFees);

  const invalidatePrefix = (prefix: string): Promise<unknown> =>
    globalMutate((key: unknown) => typeof key === "string" && key.startsWith(prefix));

  const handleManageServiceFees = (group: ServiceFeeGroup) => {
    setManageDialog({
      open: true,
      entityType: "service",
      entityId: group.serviceId,
      serviceId: group.serviceId,
      entityTitle: group.serviceName ?? "Unknown Service",
      entitySubtitle: group.serviceCode ?? undefined,
    });
  };

  const handleManageVariantFees = (group: ServiceVariantFeeGroup) => {
    const variantDisplayName = group.variantName || group.serviceName || "Variant";
    const appTypeLabel = formatApplicationType(group.applicationType ?? group.variantType);
    setManageDialog({
      open: true,
      entityType: "service-variant",
      entityId: group.serviceVariantId,
      serviceId: group.serviceId ?? null,
      entityTitle: variantDisplayName,
      entitySubtitle: `${group.serviceName ? group.serviceName + " • " : ""}${appTypeLabel}`,
    });
  };

  const handleManageElementFees = (group: ServiceVariantElementFeeGroup) => {
    const variantDisplayName = group.variantName || group.serviceName || "Variant Element";
    const appTypeLabel = formatApplicationType(group.applicationType ?? group.variantType);
    setManageDialog({
      open: true,
      entityType: "service-variant-element",
      entityId: group.serviceVariantId,
      serviceId: group.serviceId ?? null,
      entityTitle: variantDisplayName,
      entitySubtitle: `${group.serviceName ? group.serviceName + " • " : ""}${appTypeLabel}`,
    });
  };

  const handleAddFeeFromManageDialog = () => {
    if (manageDialog.entityType === "service") {
      setCreateContext({ serviceId: manageDialog.entityId });
      setActiveTab("service-fees");
    } else if (manageDialog.entityType === "service-variant") {
      setCreateContext({ serviceVariantId: manageDialog.entityId });
      setActiveTab("service-variant-fees");
    } else {
      setCreateContext({
        serviceVariantId: manageDialog.entityId,
        elementId: manageDialog.secondaryId,
      });
      setActiveTab("service-variant-element-fees");
    }
    setIsCreateOpen(true);
  };

  const handleCreateSubmit = async (tab: FeeRecordTabType, data: {
    code: string; name: string; description: string;
    uacsAccountId?: string | null;
    serviceId: string; serviceVariantId: string; elementId: string;
    feeId: string; amount: number;
    calculationMode?: FeeCalculationMode;
    calculationFormula?: string | null;
    multiplyByValidityYears?: boolean;
    multiplyByUnits?: boolean;
    multiplyByChannels?: boolean;
    multiplyByPages?: boolean;
    applyLateRenewalSurcharge?: boolean;
    includeDst?: boolean;
    dstAmount?: number;
    serviceFees?: { feeId: string; amount: number }[];
    notes: string; serviceCategoryId: string;
  }): Promise<void> => {
    try {
      if (tab === "fees") {
        await createFee({
          code: data.code.toUpperCase(),
          name: data.name,
          description: data.description || null,
          uacsAccountId: data.uacsAccountId ?? null,
        });
        invalidatePrefix("/api/v2/fees");
        invalidatePrefix("/api/v2/uacs-accounts");
        invalidatePrefix("/api/v2/service-fees");
        invalidatePrefix("/api/v2/service-variant-fees");
        invalidatePrefix("/api/v2/service-variant-element-fees");
      } else if (tab === "service-fees") {
        if (data.serviceFees && data.serviceFees.length > 0) {
          await createServiceFee({ serviceId: data.serviceId, fees: data.serviceFees });
        } else {
          await createServiceFee({ serviceId: data.serviceId, fees: [{ feeId: data.feeId, amount: data.amount }] });
        }
        invalidatePrefix("/api/v2/service-fees");
      } else if (tab === "service-variant-fees") {
        await createServiceVariantFee({
          serviceVariantId: data.serviceVariantId,
          feeId: data.feeId,
          amount: data.amount,
          calculationMode: data.calculationMode,
          calculationFormula: data.calculationFormula,
          multiplyByValidityYears: data.multiplyByValidityYears,
          multiplyByUnits: data.multiplyByUnits,
          multiplyByChannels: data.multiplyByChannels,
          multiplyByPages: data.multiplyByPages,
          applyLateRenewalSurcharge: data.applyLateRenewalSurcharge,
          includeDst: data.includeDst,
          dstAmount: data.dstAmount,
        });
        invalidatePrefix("/api/v2/service-variant-fees");
      } else if (tab === "service-variant-element-fees") {
        await createServiceVariantElementFee({
          serviceVariantId: data.serviceVariantId,
          elementId: data.elementId,
          feeId: data.feeId,
          amount: data.amount,
          calculationMode: data.calculationMode,
          calculationFormula: data.calculationFormula,
          multiplyByValidityYears: data.multiplyByValidityYears,
          multiplyByUnits: data.multiplyByUnits,
          multiplyByChannels: data.multiplyByChannels,
          multiplyByPages: data.multiplyByPages,
          applyLateRenewalSurcharge: data.applyLateRenewalSurcharge,
          includeDst: data.includeDst,
          dstAmount: data.dstAmount,
        });
        invalidatePrefix("/api/v2/service-variant-element-fees");
      }
      setIsCreateOpen(false);
      setCreateContext({});
      showToast.success("Record registered successfully.");
    } catch (err: unknown) {
      showToast.error("An error occurred while registering the record.");
      throw err;
    }
  };

  const handleEditSubmit = async (tab: FeeRecordTabType, data: {
    code: string; name: string; description: string;
    uacsAccountId?: string | null;
    serviceId: string; serviceVariantId: string; elementId: string;
    feeId: string; amount: number;
    calculationMode?: FeeCalculationMode;
    calculationFormula?: string | null;
    multiplyByValidityYears?: boolean;
    multiplyByUnits?: boolean;
    multiplyByChannels?: boolean;
    multiplyByPages?: boolean;
    applyLateRenewalSurcharge?: boolean;
    includeDst?: boolean;
    dstAmount?: number;
    serviceFees?: { feeId: string; amount: number }[];
    notes: string; serviceCategoryId: string;
  }): Promise<void> => {
    try {
      if (tab === "fees" && selectedFee !== null) {
        await updateFee(selectedFee.id, {
          code: data.code.toUpperCase(),
          name: data.name,
          description: data.description || null,
          uacsAccountId: data.uacsAccountId ?? null,
          updateUacsAccount: true,
        });
        invalidatePrefix("/api/v2/fees");
        invalidatePrefix("/api/v2/uacs-accounts");
        invalidatePrefix("/api/v2/service-fees");
        invalidatePrefix("/api/v2/service-variant-fees");
        invalidatePrefix("/api/v2/service-variant-element-fees");
      } else if (tab === "service-fees" && selectedServiceFee !== null) {
        await updateServiceFee(selectedServiceFee.id, { serviceId: data.serviceId, feeId: data.feeId, amount: data.amount });
        invalidatePrefix("/api/v2/service-fees");
      } else if (tab === "service-variant-fees" && selectedServiceVariantFee !== null) {
        await updateServiceVariantFee(selectedServiceVariantFee.id, {
          serviceVariantId: data.serviceVariantId,
          feeId: data.feeId,
          amount: data.amount,
          calculationMode: data.calculationMode,
          calculationFormula: data.calculationFormula,
          multiplyByValidityYears: data.multiplyByValidityYears,
          multiplyByUnits: data.multiplyByUnits,
          multiplyByChannels: data.multiplyByChannels,
          multiplyByPages: data.multiplyByPages,
          applyLateRenewalSurcharge: data.applyLateRenewalSurcharge,
          includeDst: data.includeDst,
          dstAmount: data.dstAmount,
        });
        invalidatePrefix("/api/v2/service-variant-fees");
      } else if (tab === "service-variant-element-fees" && selectedServiceVariantElementFee !== null) {
        await updateServiceVariantElementFee(selectedServiceVariantElementFee.id, {
          serviceVariantId: data.serviceVariantId,
          elementId: data.elementId,
          feeId: data.feeId,
          amount: data.amount,
          calculationMode: data.calculationMode,
          calculationFormula: data.calculationFormula,
          multiplyByValidityYears: data.multiplyByValidityYears,
          multiplyByUnits: data.multiplyByUnits,
          multiplyByChannels: data.multiplyByChannels,
          multiplyByPages: data.multiplyByPages,
          applyLateRenewalSurcharge: data.applyLateRenewalSurcharge,
          includeDst: data.includeDst,
          dstAmount: data.dstAmount,
        });
        invalidatePrefix("/api/v2/service-variant-element-fees");
      }
      setIsEditOpen(false);
      showToast.success("Record updated successfully.");
    } catch (err: unknown) {
      showToast.error("An error occurred while updating the record.");
      throw err;
    }
  };

  const handleDeleteRequest = (tab: TabType, item: Fee | ServiceFee | ServiceVariantFee | ServiceVariantElementFee) => {
    let desc = "";
    if (tab === "fees") {
      const feeCode = "code" in item && typeof item.code === "string" ? item.code : "selected";
      desc = `fee code '${feeCode}'`;
    } else if (tab === "service-fees") {
      desc = "service fee rate";
    } else if (tab === "service-variant-fees") {
      desc = "service variant fee mapping";
    } else {
      desc = "service variant element fee mapping";
    }

    setConfirmConfig({
      title: "Confirm Deletion",
      description: `Are you sure you want to permanently delete this ${desc}? This action cannot be undone.`,
      actionType: "delete",
      payload: { tab, item }
    });
    setConfirmOpen(true);
  };

  const handleToggleStatusRequest = (item: Fee) => {
    const newStatus = item.isActive !== false ? false : true;
    setConfirmConfig({
      title: "Confirm Status Change",
      description: `Are you sure you want to change the status of fee '${item.code}' to ${newStatus ? "ACTIVE" : "INACTIVE"}?`,
      actionType: "toggle-status",
      payload: { item, newStatus }
    });
    setConfirmOpen(true);
  };

  const handleUacsFormSubmit = async (
    payload: CreateUacsAccountPayload,
    editId: string | null
  ): Promise<void> => {
    if (editId !== null) {
      await updateUacsAccount(editId, payload);
      showToast.success(`UACS account '${payload.code}' updated.`);
    } else {
      await createUacsAccount(payload);
      showToast.success(`UACS account '${payload.code}' created.`);
    }
    invalidatePrefix("/api/v2/uacs-accounts");
    invalidatePrefix("/api/v2/fees");
  };

  const handleUacsRemapSubmit = async (
    sourceId: string,
    payload: RemapUacsAccountPayload
  ): Promise<void> => {
    const result = await remapUacsAccount(sourceId, payload);
    invalidatePrefix("/api/v2/uacs-accounts");
    invalidatePrefix("/api/v2/fees");
    if (payload.targetAccountId === null) {
      showToast.success("UACS account remapping cleared.");
    } else {
      const migratedSuffix =
        result.migratedFeeCount > 0
          ? ` (${result.migratedFeeCount} fee${result.migratedFeeCount === 1 ? "" : "s"} migrated)`
          : "";
      showToast.success(`UACS account remapped${migratedSuffix}.`);
    }
  };

  const handleUacsDeleteRequest = (account: UacsAccountDto) => {
    setConfirmConfig({
      title: "Delete UACS Account",
      description: `Permanently delete UACS account '${account.code} — ${account.title}'? Accounts with linked fees or remappings cannot be deleted.`,
      actionType: "delete-uacs",
      payload: { uacsAccount: account },
    });
    setConfirmOpen(true);
  };

  const handleUacsToggleStatusRequest = (account: UacsAccountDto) => {
    const newStatus = !account.isActive;
    setConfirmConfig({
      title: "Confirm Status Change",
      description: `Change status of UACS account '${account.code}' to ${newStatus ? "ACTIVE" : "INACTIVE"}?`,
      actionType: "toggle-uacs-status",
      payload: { uacsAccount: account, newStatus },
    });
    setConfirmOpen(true);
  };

  const handleConfirmAction = async () => {
    if (confirmConfig === null) return;
    setIsProcessing(true);
    const { actionType, payload } = confirmConfig;

    try {
      if (actionType === "delete" && payload.item !== undefined) {
        const { tab, item } = payload;
        if (tab === "fees") {
          await deleteFee(item.id);
          invalidatePrefix("/api/v2/fees");
          invalidatePrefix("/api/v2/uacs-accounts");
          invalidatePrefix("/api/v2/service-fees");
          invalidatePrefix("/api/v2/service-variant-fees");
          invalidatePrefix("/api/v2/service-variant-element-fees");
        } else if (tab === "service-fees") {
          await deleteServiceFee(item.id);
          invalidatePrefix("/api/v2/service-fees");
        } else if (tab === "service-variant-fees") {
          await deleteServiceVariantFee(item.id);
          invalidatePrefix("/api/v2/service-variant-fees");
        } else if (tab === "service-variant-element-fees") {
          await deleteServiceVariantElementFee(item.id);
          invalidatePrefix("/api/v2/service-variant-element-fees");
        }
        showToast.success("Record deleted successfully.");
      } else if (actionType === "toggle-status" && payload.item !== undefined) {
        const { item, newStatus } = payload;
        await toggleFeeStatus(item.id, newStatus ?? true);
        invalidatePrefix("/api/v2/fees");
        const code = "code" in item && typeof item.code === "string" ? item.code : "";
        showToast.success(`Fee '${code}' status is now ${newStatus ? "Active" : "Inactive"}.`);
      } else if (actionType === "delete-uacs" && payload.uacsAccount !== undefined) {
        await deleteUacsAccount(payload.uacsAccount.id);
        invalidatePrefix("/api/v2/uacs-accounts");
        invalidatePrefix("/api/v2/fees");
        showToast.success(`UACS account '${payload.uacsAccount.code}' deleted.`);
      } else if (actionType === "toggle-uacs-status" && payload.uacsAccount !== undefined) {
        const newStatus = payload.newStatus ?? true;
        await toggleUacsAccountStatus(payload.uacsAccount.id, newStatus);
        invalidatePrefix("/api/v2/uacs-accounts");
        showToast.success(
          `UACS account '${payload.uacsAccount.code}' is now ${newStatus ? "Active" : "Inactive"}.`
        );
      }
    } catch (err: unknown) {
      console.error("[FeesPage] Transaction failed:", err);
      showToast.error(
        getErrorMessage(err, "An error occurred while executing the transaction.")
      );
    } finally {
      setIsProcessing(false);
      setConfirmOpen(false);
      setConfirmConfig(null);
    }
  };

  return (
    <div className="space-y-6">

      <div className="p-5 md:p-6 rounded-2xl bg-white dark:bg-gradient-to-r dark:from-slate-900 dark:via-slate-900/90 dark:to-indigo-950/60 border border-slate-200 dark:border-slate-800 shadow-md dark:shadow-xl relative overflow-hidden transition-colors duration-200">
        <div className="absolute top-0 right-0 p-8 opacity-10 pointer-events-none"><CircleDollarSign className="w-64 h-64 text-indigo-600 dark:text-indigo-400" /></div>
        <div className="relative z-10 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <span className="px-2.5 py-0.5 rounded-full bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 text-xs font-semibold border border-indigo-500/30 flex items-center gap-1.5"><CircleDollarSign className="w-3.5 h-3.5" /> Fees & Rate Management</span>
            </div>
            <h1 className="text-2xl md:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">Fees & Rate Configuration</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-2xl">
              Manage administrative fee codes, and configure dynamic formulas (e.g. <code className="font-mono text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50 px-1 py-0.5 rounded font-bold">{"{RATE} * {YEARS}"}</code>) and late renewal penalties mapped to service variants.
            </p>
          </div>
          {canManage && activeTab !== "conditional-rules" && (
            <Button
              onClick={() => {
                if (activeTab === "uacs-accounts") {
                  setEditingUacsAccount(null);
                  setIsUacsFormOpen(true);
                  return;
                }
                setCreateContext({});
                setIsCreateOpen(true);
              }}
              className="bg-indigo-600 hover:bg-indigo-500 text-white font-semibold px-5 py-2.5 rounded-xl shadow-lg flex items-center gap-2 shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>
                {activeTab === "fees" && "Add Fee Code"}
                {activeTab === "uacs-accounts" && "Add UACS Account"}
                {activeTab === "service-fees" && "Configure Service Charge"}
                {activeTab === "service-variant-fees" && "Configure Variant Formula"}
                {activeTab === "service-variant-element-fees" && "Configure Element Formula"}
              </span>
            </Button>
          )}
        </div>
      </div>

      {/* Tab Navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 rounded-2xl shadow-sm dark:shadow-xl transition-colors duration-200">
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setActiveTab("fees")}
            className={`px-3 py-2 text-xs font-semibold rounded-xl flex items-center gap-2 transition-all ${
              activeTab === "fees"
                ? "bg-indigo-600 text-white shadow-sm"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
            }`}
          >
            <Coins className="w-3.5 h-3.5" />
            <span>Fee Catalog</span>
          </button>

          <button
            onClick={() => setActiveTab("uacs-accounts")}
            className={`px-3 py-2 text-xs font-semibold rounded-xl flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === "uacs-accounts"
                ? "bg-indigo-600 text-white shadow-sm"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
            }`}
          >
            <Landmark className="w-3.5 h-3.5" />
            <span>UACS Accounts</span>
          </button>

          <button
            onClick={() => setActiveTab("service-fees")}
            className={`px-3 py-2 text-xs font-semibold rounded-xl flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === "service-fees"
                ? "bg-indigo-600 text-white shadow-sm"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
            }`}
          >
            <Tag className="w-3.5 h-3.5" />
            <span>Fixed Service Rates</span>
          </button>

          <button
            onClick={() => setActiveTab("service-variant-fees")}
            className={`px-3 py-2 text-xs font-semibold rounded-xl flex items-center gap-2 transition-all ${
              activeTab === "service-variant-fees"
                ? "bg-indigo-600 text-white shadow-sm ring-2 ring-indigo-400/40"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
            }`}
          >
            <Scale className="w-3.5 h-3.5 text-indigo-400" />
            <span>Variant Rates & Formulas</span>
          </button>

          <button
            onClick={() => setActiveTab("conditional-rules")}
            className={`px-3 py-2 text-xs font-semibold rounded-xl flex items-center gap-2 transition-all ${
              activeTab === "conditional-rules"
                ? "bg-indigo-600 text-white shadow-sm ring-2 ring-indigo-400/40"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
            }`}
          >
            <GitBranch className="w-3.5 h-3.5 text-purple-400" />
            <span>Conditional Rules</span>
          </button>

          <button
            onClick={() => setActiveTab("service-variant-element-fees")}
            className={`px-3 py-2 text-xs font-semibold rounded-xl flex items-center gap-2 transition-all ${
              activeTab === "service-variant-element-fees"
                ? "bg-indigo-600 text-white shadow-sm ring-2 ring-indigo-400/40"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
            }`}
          >
            <Blocks className="w-3.5 h-3.5 text-indigo-400" />
            <span>Variant Element Formulas</span>
          </button>
        </div>
      </div>

      {/* Upper Filters & Backend Search Toolbar */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 bg-white dark:bg-slate-900 p-3 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
        {/* Backend Search Input */}
        <div className="relative flex-1 min-w-[240px]">
          {isActiveTabLoading && debouncedSearch.length > 0 ? (
            <Loader2 className="w-4 h-4 absolute left-3.5 top-3.5 text-indigo-500 animate-spin pointer-events-none" />
          ) : (
            <Search className="w-4 h-4 absolute left-3.5 top-3.5 text-slate-400 dark:text-slate-500 pointer-events-none" />
          )}
          <input
            type="text"
            placeholder={
              activeTab === "fees"
                ? "Search fee codes, names, UACS codes, and descriptions..."
                : activeTab === "uacs-accounts"
                ? "Search UACS codes, titles, legal basis, and aliases..."
                : activeTab === "service-fees"
                ? "Search services, fee codes, and rates..."
                : "Search services, variants, formulas, elements, and fee codes..."
            }
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="w-full pl-10 pr-9 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          {searchInput.length > 0 && (
            <button
              type="button"
              onClick={() => setSearchInput("")}
              className="absolute right-3 top-3 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 p-0.5 rounded-full"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Upper Dropdown Filters */}
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5">
          {/* Service Filter (server-side paginated search via GET /api/v2/services) */}
          {activeTab !== "fees" && activeTab !== "uacs-accounts" && (
            <div className="w-full sm:w-60">
              <SearchableSelect
                value={serviceFilter}
                onChange={handleServiceFilterChange}
                onSearchChange={setServiceSearchInput}
                searchLoading={loadingFilterServices}
                placeholder="All Services"
                searchPlaceholder="Search services..."
                maxHeight="max-h-56"
                clearable
                options={serviceFilterOptions}
              />
            </div>
          )}

          {/* Application Type Filter (applicable to service-variant-fees, conditional-rules, and service-variant-element-fees) */}
          {(activeTab === "service-variant-fees" ||
            activeTab === "conditional-rules" ||
            activeTab === "service-variant-element-fees") && (
            <div className="w-full sm:w-52">
              <SearchableSelect
                value={applicationTypeFilter}
                onChange={handleAppTypeFilterChange}
                placeholder="All Application Types"
                searchable={false}
                maxHeight="max-h-56"
                clearable
                options={APPLICATION_TYPE_OPTIONS}
              />
            </div>
          )}

          {/* Reset / Clear Filters Button */}
          {hasActiveFilters && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleClearFilters}
              className="h-9 px-3 rounded-xl border-dashed border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center gap-1.5 text-xs shrink-0"
            >
              <X className="w-3.5 h-3.5" />
              <span>Clear</span>
            </Button>
          )}
        </div>
      </div>


      <div className="animate-fade-in">
        {!!error && isForbiddenError(error) && <PageForbiddenState />}
        {!!error && !isForbiddenError(error) && (
          <div className="p-12 text-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm dark:shadow-xl">
            <p className="text-red-500 font-medium text-base">Failed to load data</p>
            <button onClick={() => window.location.reload()} className="mt-4 px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-sm hover:bg-slate-200 dark:hover:bg-slate-700 font-medium">Retry</button>
          </div>
        )}
        {!error && (
          <>
            {activeTab === "fees" && (
              <FeesTable 
                fees={fees} 
                totalCount={feesTotalCount}
                currentPage={currentPage}
                pageSize={pageSize}
                onPageChange={setCurrentPage}
                onPageSizeChange={handlePageSizeChange}
                serviceFees={serviceFees}
                loading={loadingFees} 
                canManage={canManage} 
                onEdit={(f) => { setSelectedFee(f); setIsEditOpen(true); }} 
                onDelete={(f) => handleDeleteRequest("fees", f)} 
                onToggleStatus={handleToggleStatusRequest}
              />
            )}
            {activeTab === "uacs-accounts" && (
              <UacsAccountsTable
                accounts={uacsAccounts}
                totalCount={uacsTotalCount}
                currentPage={currentPage}
                pageSize={pageSize}
                onPageChange={setCurrentPage}
                onPageSizeChange={handlePageSizeChange}
                loading={loadingUacs}
                canManage={canManage}
                onEdit={(acc) => {
                  setEditingUacsAccount(acc);
                  setIsUacsFormOpen(true);
                }}
                onRemap={(acc) => setRemapUacsTarget(acc)}
                onToggleStatus={handleUacsToggleStatusRequest}
                onDelete={handleUacsDeleteRequest}
              />
            )}
            {activeTab === "service-fees" && (
              <ServiceFeesTable 
                groups={serviceFeeGroups} 
                totalCount={serviceFeesTotalCount}
                currentPage={currentPage}
                pageSize={pageSize}
                onPageChange={setCurrentPage}
                onPageSizeChange={handlePageSizeChange}
                loading={loadingSFees} 
                canManage={canManage} 
                onManageFees={handleManageServiceFees}
              />
            )}
            {activeTab === "service-variant-fees" && (
              <ServiceVariantFeesTable 
                groups={serviceVariantFeeGroups} 
                totalCount={serviceVariantFeesTotalCount}
                currentPage={currentPage}
                pageSize={pageSize}
                onPageChange={setCurrentPage}
                onPageSizeChange={handlePageSizeChange}
                loading={loadingSVFees} 
                canManage={canManage} 
                onManageFees={handleManageVariantFees}
              />
            )}
            {activeTab === "conditional-rules" && (
              <ComputationRuleVariantsTable
                groups={conditionalRuleGroups}
                totalCount={conditionalRulesTotalCount}
                currentPage={currentPage}
                pageSize={pageSize}
                onPageChange={setCurrentPage}
                onPageSizeChange={handlePageSizeChange}
                loading={loadingConditionalRules}
                canManage={canManage}
                onManageVariant={(group: ComputationRuleVariantGroupDto) => {
                  setManageDialog({
                    open: true,
                    entityType: "service-variant",
                    entityId: group.serviceVariantId,
                    serviceId: group.serviceId ?? null,
                    entityTitle: group.variantName,
                    entitySubtitle: formatApplicationType(group.applicationType),
                    initialTab: "rules",
                  });
                }}
              />
            )}
            {activeTab === "service-variant-element-fees" && (
              <ServiceVariantElementFeesTable 
                groups={serviceVariantElementFeeGroups} 
                totalCount={serviceVariantElementFeesTotalCount}
                currentPage={currentPage}
                pageSize={pageSize}
                onPageChange={setCurrentPage}
                onPageSizeChange={handlePageSizeChange}
                loading={loadingSVEFees} 
                canManage={canManage} 
                onManageFees={handleManageElementFees}
              />
            )}
          </>
        )}
      </div>

      <ManageLinkedFeesDialog
        open={manageDialog.open}
        onOpenChange={(open) => setManageDialog((prev) => ({ ...prev, open }))}
        entityType={manageDialog.entityType}
        entityId={manageDialog.entityId}
        secondaryId={manageDialog.secondaryId}
        entityTitle={manageDialog.entityTitle}
        entitySubtitle={manageDialog.entitySubtitle}
        initialTab={manageDialog.initialTab}
        canManage={canManage}
        onAddFee={handleAddFeeFromManageDialog}
        onEditFee={(item) => {
          if (manageDialog.entityType === "service" && "serviceId" in item) {
            setSelectedServiceFee(item);
            setActiveTab("service-fees");
          } else if (manageDialog.entityType === "service-variant" && "serviceVariantId" in item && !("elementId" in item)) {
            setSelectedServiceVariantFee(item);
            setActiveTab("service-variant-fees");
          } else if ("elementId" in item) {
            setSelectedServiceVariantElementFee(item);
            setActiveTab("service-variant-element-fees");
          }
          setIsEditOpen(true);
        }}
        onDeleteFee={(item) => {
          const tab: TabType =
            manageDialog.entityType === "service"
              ? "service-fees"
              : manageDialog.entityType === "service-variant"
              ? "service-variant-fees"
              : "service-variant-element-fees";
          handleDeleteRequest(tab, item);
        }}
      />

      <CreateRecordDialog 
        open={isCreateOpen} 
        onOpenChange={(open) => {
          setIsCreateOpen(open);
          if (!open) setCreateContext({});
        }} 
        activeTab={activeTab === "uacs-accounts" || activeTab === "conditional-rules" ? "fees" : activeTab} 
        fees={fees}
        uacsAccounts={allUacsAccounts.length > 0 ? allUacsAccounts : uacsAccounts}
        elements={elements}
        services={dialogServices}
        initialServiceId={createContext.serviceId}
        initialServiceVariantId={createContext.serviceVariantId}
        initialElementId={createContext.elementId}
        onSubmit={handleCreateSubmit} 
      />
      <EditRecordDialog 
        open={isEditOpen} 
        onOpenChange={setIsEditOpen} 
        activeTab={activeTab === "uacs-accounts" || activeTab === "conditional-rules" ? "fees" : activeTab} 
        fees={fees}
        uacsAccounts={allUacsAccounts.length > 0 ? allUacsAccounts : uacsAccounts}
        elements={elements}
        services={dialogServices}
        selectedFee={selectedFee} 
        selectedServiceFee={selectedServiceFee} 
        selectedServiceVariantFee={selectedServiceVariantFee}
        selectedServiceVariantElementFee={selectedServiceVariantElementFee}
        initialServiceId={manageDialog.serviceId ?? (manageDialog.entityType === "service" ? manageDialog.entityId : null)}
        initialServiceVariantId={manageDialog.entityType !== "service" ? manageDialog.entityId : null}
        initialElementId={manageDialog.secondaryId ?? null}
        onSubmit={handleEditSubmit} 
      />
      <UacsAccountFormDialog
        open={isUacsFormOpen}
        onOpenChange={(open) => {
          setIsUacsFormOpen(open);
          if (!open) setEditingUacsAccount(null);
        }}
        account={editingUacsAccount}
        allAccounts={allUacsAccounts.length > 0 ? allUacsAccounts : uacsAccounts}
        onSubmit={handleUacsFormSubmit}
      />
      <RemapUacsAccountDialog
        open={remapUacsTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRemapUacsTarget(null);
        }}
        sourceAccount={remapUacsTarget}
        allAccounts={allUacsAccounts.length > 0 ? allUacsAccounts : uacsAccounts}
        onSubmit={handleUacsRemapSubmit}
      />
      
      <ConfirmActionDialog
        isOpen={confirmOpen}
        onClose={() => { setConfirmOpen(false); setConfirmConfig(null); }}
        onConfirm={handleConfirmAction}
        title={confirmConfig?.title}
        description={confirmConfig?.description}
        loading={isProcessing}
      />
    </div>
  );
}

export default function FeesNotesPage() {
  return (
    <Suspense
      fallback={
        <div className="p-12 text-center text-slate-400 flex items-center justify-center gap-2">
          <Loader2 className="w-6 h-6 animate-spin text-indigo-500" />
          <span>Loading Fee Management...</span>
        </div>
      }
    >
      <FeesNotesContent />
    </Suspense>
  );
}
