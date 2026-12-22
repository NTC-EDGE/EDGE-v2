import React, { useState } from "react";
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  SafeAreaView,
} from "react-native";
import { COLORS, TYPOGRAPHY, SPACING, RADIUS, Icon as Lucide, useTheme, AnimatedCard, AlertToast } from "@edge/ui";
import {
  useRegions,
  useTenants,
  useTenantById,
  updateTenant,
  useTenantConfig,
  updateTenantConfig,
  useAdminFieldOffices,
  useAdminRequirements,
  useAdminFees,
  useAdminNotes,
  safeAsync,
  createFieldOffice,
  updateFieldOffice,
  deleteFieldOffice,
} from "@edge/api";

import {
  RegionalConfigCard,
  ApplicationRequirementItem,
  FeePaymentItem,
  NoteItem,
  BranchOffice,
} from "../types/adminSettingsTypes";
import { RegionalConfigTab } from "../components/RegionalConfigTab";
import { ServiceTreeConfigTab } from "../components/ServiceTreeConfigTab";
import {
  AdminSettingsModal,
  ModalType,
  ModalInitialData,
} from "../components/AdminSettingsModal";
import { DeleteAdminItemModal } from "../components/DeleteAdminItemModal";
import { SoaNotesTab } from "../components/SoaNotesTab";
import { useAuthContext } from "../../auth/context/AuthContext";

export type AdminTabType = "regional" | "services" | "soa-notes";

interface TabItem {
  id: AdminTabType;
  label: string;
  icon: keyof typeof Lucide.glyphMap;
}

const TABS: TabItem[] = [
  { id: "regional", label: "Regional Configurations", icon: "sliders" },
  { id: "services", label: "Services & Prerequisites", icon: "layers" },
  { id: "soa-notes", label: "SOA Notes & Billing Terms", icon: "file-text" },
];

export function AdminSettingsScreen(): React.ReactElement {
  const { colors, isDark } = useTheme();
  const [activeTab, setActiveTab] = useState<AdminTabType>("regional");

  // Live API Hooks
  const { user } = useAuthContext();
  const { regions } = useRegions();
  const { tenants, refetch: refetchTenants } = useTenants();
  const effectiveTenantId = user?.tenantId;
  const { tenant: fetchedTenant, refetch: refetchTenant } = useTenantById(effectiveTenantId);
  const activeTenant =
    fetchedTenant ?? (effectiveTenantId ? (tenants.find((t) => t.id === effectiveTenantId) ?? null) : null);
  const { config: tenantConfig, refetch: refetchTenantConfig } = useTenantConfig(effectiveTenantId);
  const { fieldOffices, refetch } = useAdminFieldOffices(effectiveTenantId);
  const { requirements: apiRequirements, serviceVariantRequirements: apiSvrRequirements } = useAdminRequirements();
  const { fees: apiFees, serviceFees: apiServiceFees } = useAdminFees();
  const { notes: apiNotes } = useAdminNotes();

  // Edit Modal State
  const [modalType, setModalType] = useState<ModalType>("none");
  const [selectedItem, setSelectedItem] = useState<ModalInitialData | undefined>(undefined);

  // Toast State
  const [toast, setToast] = useState<{ message: string; variant: "success" | "error" } | null>(null);

  const showToast = (message: string, variant: "success" | "error" = "success") => {
    setToast({ message, variant });
  };

  // Delete Permission Dialog State
  const [deleteModal, setDeleteModal] = useState<{
    visible: boolean;
    itemTitle: string;
    itemType: string;
    onConfirm: () => void;
  }>({
    visible: false,
    itemTitle: "",
    itemType: "Item",
    onConfirm: () => {},
  });

  // Map API Field Offices -> BranchOffice display interface
  const branchOffices: BranchOffice[] = fieldOffices.map((fo) => {
    const category: "Main" | "Extension" =
      fo.category === "Extension" ? "Extension" : "Main";
    return {
      id: fo.id,
      tenantId: fo.tenantId,
      name: fo.name,
      code: fo.code,
      category,
      type: category === "Extension" ? "Field Office" : "Main Office",
      description: fo.description ?? "",
      regionId: fo.regionId,
      regionName: fo.regionName ?? "",
      provinceId: fo.provinceId ?? null,
      provinceName: fo.provinceName ?? null,
      address: fo.address ?? "",
      contactNumber: fo.contactPhone ?? "",
      contactEmail: fo.contactEmail ?? "",
      officerInChargeId: fo.officerInChargeId ?? "",
      officerInChargeName: fo.officerInChargeName ?? fo.officerName ?? "",
      officerInChargeEmail: fo.officerInChargeEmail ?? fo.officerEmail ?? "",
      isActive: fo.isActive,
      allowSpectrumInspection: fo.allowSpectrumInspection,
      allowPermitIssuance: fo.allowPermitIssuance,
      allowComplaintReception: fo.allowComplaintReception,
    };
  });

  const stats = {
    total: branchOffices.length,
    mainOffice: branchOffices.filter((b) => b.type === "Main Office").length,
    fieldOffice: branchOffices.filter((b) => b.type === "Field Office").length,
  };

  const targetRegionId = activeTenant?.regionId ?? tenantConfig.regionId ?? user?.region;
  const activeRegion = (targetRegionId ? regions.find((r) => r.id === targetRegionId || r.name === targetRegionId || r.code === targetRegionId) : undefined) ?? (regions.length > 0 ? regions[0] : null);
  const tenantIsActive = activeTenant ? activeTenant.isActive : (activeRegion?.isActive !== false);
  const regionalConfigs: RegionalConfigCard[] = [
    {
      id: activeTenant?.id ?? (activeRegion ? activeRegion.id : "regional-config"),
      tenantId: activeTenant?.id ?? effectiveTenantId,
      tenantCode: activeTenant?.code || tenantConfig.tenantCode || "",
      description: activeTenant?.description ?? "",
      isActive: tenantIsActive,
      regionId: activeRegion?.id ?? activeTenant?.regionId ?? tenantConfig.regionId,
      regionName: activeRegion?.name ?? "",
      category: activeTenant?.name || activeRegion?.name || "Regional Office Configuration",
      subtitle: activeTenant?.name || (activeRegion ? `${activeRegion.name} Regional Office` : "Regional Office Configuration"),
      name: activeTenant?.name || tenantConfig.tenantName || activeRegion?.name || "Regional Office",
      rcCode: tenantConfig.rcCodeSoa || (activeRegion?.code ? `RC-${activeRegion.code}` : ''),
      officeCode: activeTenant?.code ? `${activeTenant.code}-MAIN` : '',
      rcCodeSoa: tenantConfig.rcCodeSoa,
      rcCodeOp: tenantConfig.rcCodeOp,
      fundCluster: tenantConfig.fundCluster,
      mfoPapCode: tenantConfig.mfoPapCode,
      requestAndComplaintRouting: tenantConfig.requestAndComplaintRouting,
      allowManualSoaNumber: tenantConfig.allowManualSoaNumber,
      allowManualOpNumber: tenantConfig.allowManualOpNumber,
      commissionerName: tenantConfig.reportSignatories?.commissionerName ?? '',
      supportEmail: tenantConfig.supportEmail ?? '',
      supportPhone: tenantConfig.supportPhone ?? '',
      badge: {
        text: tenantIsActive ? "Active Region" : "Inactive",
        type: "active",
      },
      icon: "sliders",
      iconBg: isDark ? colors.neutral[800] : colors.brand.light,
      iconColor: isDark ? colors.brand.primary : colors.brand.secondary,
    },
  ];

  const appRequirements: ApplicationRequirementItem[] = apiSvrRequirements.length > 0
    ? apiSvrRequirements.map((svr) => ({
        id: svr.id,
        title: svr.requirement?.name || "Application Requirement",
        statusText: svr.isRequired ? "Mandatory Requirement" : "Optional Requirement",
        mappedCount: 1,
        requiredCount: svr.isRequired ? 1 : 0,
        optionalCount: svr.isRequired ? 0 : 1,
        mappedDocuments: [
          {
            id: svr.requirementId,
            name: svr.requirement?.name || "Required Document",
            isRequired: svr.isRequired,
          },
        ],
      }))
    : apiRequirements.map((r) => ({
        id: r.id,
        title: r.name,
        statusText: "Active Requirement",
        mappedCount: 1,
        requiredCount: 1,
        optionalCount: 0,
        mappedDocuments: [{ id: r.id, name: r.name, isRequired: true }],
      }));

  const feesPayments: FeePaymentItem[] = apiFees.map((fee) => {
    const matchingServiceFees = apiServiceFees.filter((sf) => sf.feeId === fee.id);
    const total = matchingServiceFees.reduce((acc, sf) => acc + sf.amount, 0);

    return {
      id: fee.id,
      title: fee.name,
      statusText: fee.isActive !== false ? "Active Fees" : "Inactive",
      configuredCount: matchingServiceFees.length || 1,
      totalAmount: total > 0 ? total : 160.0,
      feeBreakdown: matchingServiceFees.length > 0
        ? matchingServiceFees.map((sf) => ({ id: sf.id, name: fee.name, amount: sf.amount }))
        : [{ id: `fb-${fee.id}`, name: fee.name, amount: 160.0 }],
    };
  });

  const notes: NoteItem[] = apiNotes.map((n) => ({
    id: n.id,
    title: n.notes.length > 30 ? `${n.notes.substring(0, 30)}...` : n.notes,
    statusText: "Active Guidance Note",
    typeText: "Instruction Block",
    targetView: "Client & Internal View",
    instructions: n.notes,
  }));

  const handleEditConfig = (config: RegionalConfigCard) => {
    setSelectedItem({
      id: config.id,
      name: config.name,
      code: config.tenantCode ?? "",
      description: config.description ?? "",
      isActive: config.isActive !== false,
      regionId: config.regionId,
      regionName: config.regionName,
      subLabel: config.commissionerName || config.subLabel,
      category: config.category,
      rcCodeSoa: config.rcCodeSoa,
      rcCodeOp: config.rcCodeOp,
      fundCluster: config.fundCluster,
      mfoPapCode: config.mfoPapCode,
      requestAndComplaintRouting: config.requestAndComplaintRouting,
      allowManualSoaNumber: config.allowManualSoaNumber,
      allowManualOpNumber: config.allowManualOpNumber,
      contactEmail: config.supportEmail,
      contactPhone: config.supportPhone,
    });
    setModalType("edit-config");
  };

  const handleDeleteConfig = (id: string, name: string) => {
    setDeleteModal({
      visible: true,
      itemTitle: name,
      itemType: "Regional Configuration",
      onConfirm: () => {},
    });
  };

  const handleAddBranchOffice = () => {
    setSelectedItem(undefined);
    setModalType("add-branch");
  };

  const handleEditBranchOffice = (office: BranchOffice) => {
    setSelectedItem({
      id: office.id,
      name: office.name,
      code: office.code,
      branchType: office.type,
      branchCategory: office.category,
      regionId: office.regionId,
      regionName: office.regionName,
      provinceId: office.provinceId ?? null,
      provinceName: office.provinceName ?? null,
      address: office.address,
      contactPhone: office.contactNumber,
      contactEmail: office.contactEmail ?? "",
      officerInChargeId: office.officerInChargeId ?? "",
      officerInChargeName: office.officerInChargeName ?? "",
      officerInChargeEmail: office.officerInChargeEmail ?? "",
      description: office.description ?? "",
      isActive: office.isActive,
      allowSpectrumInspection: office.allowSpectrumInspection,
      allowPermitIssuance: office.allowPermitIssuance,
      allowComplaintReception: office.allowComplaintReception,
    });
    setModalType("add-branch");
  };

  const handleDeleteBranchOffice = (id: string, name: string) => {
    setDeleteModal({
      visible: true,
      itemTitle: name,
      itemType: "Field Office",
      onConfirm: async () => {
        const [res, err] = await safeAsync(deleteFieldOffice(id));
        if (err !== null) {
          showToast(err, "error");
          setDeleteModal((prev) => ({ ...prev, visible: false }));
          return;
        }
        showToast("Field Office deleted successfully!", "success");
        refetch();
        setDeleteModal((prev) => ({ ...prev, visible: false }));
      },
    });
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.bg }]}>
      <ScrollView
        contentContainerStyle={styles.scrollContainer}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.container}>
          <View style={styles.header}>
            <Text style={[styles.badgeText, { color: isDark ? colors.brand.primary : colors.brand.secondary }]}>
              SYSTEM ADMINISTRATION
            </Text>
            <Text style={[styles.title, { color: colors.text }]}>Regional & Service Configs</Text>
            <Text style={[styles.subtitle, { color: colors.textMuted }]}>
              Configure regional office parameters, field office branches, and service catalog prerequisites.
            </Text>
          </View>

          {/* Navigation Bar */}
          <View
            style={[
              styles.tabsContainer,
              { backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100] },
            ]}
          >
            {TABS.map((t) => {
              const isActive = activeTab === t.id;
              return (
                <TouchableOpacity
                  key={t.id}
                  onPress={() => setActiveTab(t.id)}
                  style={[
                    styles.tabBtn,
                    isActive && [
                      styles.tabBtnActive,
                      { backgroundColor: isDark ? colors.neutral[700] : colors.cardBg },
                    ],
                  ]}
                  activeOpacity={0.7}
                >
                  <Lucide
                    name={t.icon}
                    size={16}
                    color={isActive ? (isDark ? colors.brand.primary : colors.brand.secondary) : colors.textMuted}
                  />
                  <Text
                    style={[
                      styles.tabBtnText,
                      { color: isActive ? (isDark ? colors.brand.primary : colors.brand.secondary) : colors.textMuted },
                      isActive && styles.tabBtnTextActive,
                    ]}
                  >
                    {t.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Active Tab View */}
          {activeTab === "regional" && (
            <AnimatedCard delay={0} padding={0} style={styles.tabContentCard}>
              <RegionalConfigTab
                tenantId={effectiveTenantId}
                configs={regionalConfigs}
                branchOffices={branchOffices}
                stats={stats}
                enableInternalEmailNotifications={tenantConfig.enableInternalEmailNotifications !== false}
                allowCrossFieldOfficeCashier={tenantConfig.allowCrossFieldOfficeCashier === true}
                allowCrossFieldOfficeAccountant={tenantConfig.allowCrossFieldOfficeAccountant === true}
                requireFeedbackBeforeRelease={tenantConfig.requireFeedbackBeforeRelease !== false}
                onToggleRequireFeedbackBeforeRelease={async (enabled) => {
                  if (effectiveTenantId === undefined || effectiveTenantId.length === 0) {
                    showToast('Active regional office context is required to update settings.', 'error');
                    return;
                  }
                  const targetTenantId = effectiveTenantId;
                  const [res, err] = await safeAsync(
                    updateTenantConfig({
                      ...tenantConfig,
                      tenantId: targetTenantId,
                      requireFeedbackBeforeRelease: enabled,
                    })
                  );
                  if (err || !res) {
                    showToast(err || 'Failed to update pre-release CSM feedback setting.', 'error');
                    return;
                  }
                  showToast(
                    `Pre-release NTC CSM feedback ${enabled ? 'required before releasing accountable forms' : 'set to optional'}.`,
                    'success'
                  );
                  void refetchTenantConfig();
                }}
                allowSystemAdminDataVisibility={tenantConfig.allowSystemAdminDataVisibility !== false}
                onToggleAllowSystemAdminDataVisibility={async (enabled) => {
                  if (effectiveTenantId === undefined || effectiveTenantId.length === 0) {
                    showToast('Active regional office context is required to update settings.', 'error');
                    return false;
                  }
                  const targetTenantId = effectiveTenantId;
                  const [res, err] = await safeAsync(
                    updateTenantConfig({
                      ...tenantConfig,
                      tenantId: targetTenantId,
                      allowSystemAdminDataVisibility: enabled,
                    })
                  );
                  if (err || !res) {
                    showToast(err || 'Failed to update System Admin data visibility setting.', 'error');
                    return false;
                  }
                  showToast(
                    `System Admin data visibility ${enabled ? 'allowed' : 'restricted'} for this regional office.`,
                    'success'
                  );
                  void refetchTenantConfig();
                  return true;
                }}
                endorsementOnlyEvaluationRoles={tenantConfig.endorsementOnlyEvaluationRoles}
                onUpdateEndorsementOnlyEvaluationRoles={async (roles) => {
                  if (effectiveTenantId === undefined || effectiveTenantId.length === 0) {
                    showToast('Active regional office context is required to update settings.', 'error');
                    return false;
                  }
                  const targetTenantId = effectiveTenantId;
                  const [res, err] = await safeAsync(
                    updateTenantConfig({
                      ...tenantConfig,
                      tenantId: targetTenantId,
                      endorsementOnlyEvaluationRoles: roles,
                    })
                  );
                  if (err || !res) {
                    showToast(err || 'Failed to update endorsement-only evaluation roles.', 'error');
                    return false;
                  }
                  showToast('Endorsement-only evaluation roles updated.', 'success');
                  void refetchTenantConfig();
                  return true;
                }}
                allowCombinationApplications={tenantConfig.allowCombinationApplications ?? false}
                onToggleAllowCombinationApplications={async (enabled) => {
                  if (effectiveTenantId === undefined || effectiveTenantId.length === 0) {
                    showToast('Active regional office context is required to update settings.', 'error');
                    return false;
                  }
                  const targetTenantId = effectiveTenantId;
                  const [res, err] = await safeAsync(
                    updateTenantConfig({
                      ...tenantConfig,
                      tenantId: targetTenantId,
                      allowCombinationApplications: enabled,
                    })
                  );
                  if (err || !res) {
                    showToast(err || 'Failed to update combination applications setting.', 'error');
                    return false;
                  }
                  showToast(
                    enabled
                      ? 'Combination applications enabled for this regional office.'
                      : 'Combination applications disabled — separate application per form is now enforced.',
                    'success'
                  );
                  void refetchTenantConfig();
                  return true;
                }}
                allowAssessmentApplications={tenantConfig.allowAssessmentApplications ?? true}
                onToggleAllowAssessmentApplications={async (enabled) => {
                  if (effectiveTenantId === undefined || effectiveTenantId.length === 0) {
                    showToast('Active regional office context is required to update settings.', 'error');
                    return false;
                  }
                  const targetTenantId = effectiveTenantId;
                  const [res, err] = await safeAsync(
                    updateTenantConfig({
                      ...tenantConfig,
                      tenantId: targetTenantId,
                      allowAssessmentApplications: enabled,
                    })
                  );
                  if (err || !res) {
                    showToast(err || 'Failed to update assessment applications setting.', 'error');
                    return false;
                  }
                  showToast(
                    enabled
                      ? 'Applications for Assessment enabled on the Client Portal for this regional office.'
                      : 'Applications for Assessment disabled on the Client Portal for this regional office.',
                    'success'
                  );
                  void refetchTenantConfig();
                  return true;
                }}
                chargeDuplicateFeeOnCombinedRenewal={tenantConfig.chargeDuplicateFeeOnCombinedRenewal ?? true}
                onToggleChargeDuplicateFeeOnCombinedRenewal={async (enabled) => {
                  if (effectiveTenantId === undefined || effectiveTenantId.length === 0) {
                    showToast('Active regional office context is required to update settings.', 'error');
                    return false;
                  }
                  const targetTenantId = effectiveTenantId;
                  const [res, err] = await safeAsync(
                    updateTenantConfig({
                      ...tenantConfig,
                      tenantId: targetTenantId,
                      chargeDuplicateFeeOnCombinedRenewal: enabled,
                    })
                  );
                  if (err || !res) {
                    showToast(err || 'Failed to update combined Renewal + Duplicate fee policy.', 'error');
                    return false;
                  }
                  showToast(
                    `Combined Renewal + Duplicate fee ${enabled ? 'enabled (₱120 charged)' : 'waived (Affidavit of Loss only)'}.`,
                    'success'
                  );
                  void refetchTenantConfig();
                  return true;
                }}
                requireIssuanceApprovalChain={tenantConfig.requireIssuanceApprovalChain === true}
                onToggleRequireIssuanceApprovalChain={async (enabled) => {
                  if (effectiveTenantId === undefined || effectiveTenantId.length === 0) {
                    showToast('Active regional office context is required to update settings.', 'error');
                    return false;
                  }
                  const targetTenantId = effectiveTenantId;
                  const [res, err] = await safeAsync(
                    updateTenantConfig({
                      ...tenantConfig,
                      tenantId: targetTenantId,
                      requireIssuanceApprovalChain: enabled,
                    })
                  );
                  if (err || !res) {
                    showToast(err || 'Failed to update issuance approval workflow setting.', 'error');
                    return false;
                  }
                  showToast(
                    enabled
                      ? 'Post-payment issuance approval chain enabled.'
                      : 'Post-payment issuance approval chain disabled.',
                    'success'
                  );
                  void refetchTenantConfig();
                  return true;
                }}
                returnToEvaluatorAfterRdApproval={tenantConfig.returnToEvaluatorAfterRdApproval ?? true}
                onToggleReturnToEvaluatorAfterRdApproval={async (enabled) => {
                  if (effectiveTenantId === undefined || effectiveTenantId.length === 0) {
                    showToast('Active regional office context is required to update settings.', 'error');
                    return false;
                  }
                  const targetTenantId = effectiveTenantId;
                  const [res, err] = await safeAsync(
                    updateTenantConfig({
                      ...tenantConfig,
                      tenantId: targetTenantId,
                      returnToEvaluatorAfterRdApproval: enabled,
                    })
                  );
                  if (err || !res) {
                    showToast(err || 'Failed to update post-RD handoff setting.', 'error');
                    return false;
                  }
                  showToast(
                    enabled
                      ? 'RD approvals will return to the Evaluator for printing and release.'
                      : 'RD may now either return to Evaluator or release directly.',
                    'success'
                  );
                  void refetchTenantConfig();
                  return true;
                }}
                onToggleCrossFieldOfficeAccess={async (role, enabled) => {
                  if (effectiveTenantId === undefined || effectiveTenantId.length === 0) {
                    showToast('Active regional office context is required to update settings.', 'error');
                    return;
                  }
                  const targetTenantId = effectiveTenantId;
                  const patch =
                    role === 'cashier'
                      ? { allowCrossFieldOfficeCashier: enabled }
                      : { allowCrossFieldOfficeAccountant: enabled };
                  const [res, err] = await safeAsync(
                    updateTenantConfig({
                      ...tenantConfig,
                      tenantId: targetTenantId,
                      ...patch,
                    })
                  );
                  if (err || !res) {
                    showToast(err || 'Failed to update cross-field office access setting.', 'error');
                    return;
                  }
                  const roleLabel = role === 'cashier' ? 'Cashiers' : 'Accountants';
                  showToast(
                    `${roleLabel} cross-field office access ${enabled ? 'enabled for all regional field offices' : 'restricted to assigned field office'}.`,
                    'success'
                  );
                  void refetchTenantConfig();
                }}
                onToggleInternalEmailNotifications={async (enabled) => {
                  if (effectiveTenantId === undefined || effectiveTenantId.length === 0) {
                    showToast('Active regional office context is required to update settings.', 'error');
                    return;
                  }
                  const targetTenantId = effectiveTenantId;
                  const [res, err] = await safeAsync(
                    updateTenantConfig({
                      ...tenantConfig,
                      tenantId: targetTenantId,
                      enableInternalEmailNotifications: enabled,
                    })
                  );
                  if (err || !res) {
                    showToast(err || 'Failed to update internal email alerts status.', 'error');
                    return;
                  }
                  showToast(`Internal officer email alerts ${enabled ? 'enabled' : 'disabled'}.`, 'success');
                  void refetchTenantConfig();
                }}
                soaApprovalSignatoryMode={tenantConfig.soaApprovalSignatoryMode}
                reportSignatories={tenantConfig.reportSignatories}
                onSaveReportSignatories={async (signatories, soaApprovalSignatoryMode) => {
                  if (effectiveTenantId === undefined || effectiveTenantId.length === 0) {
                    showToast('Active regional office context is required to save report signatories.', 'error');
                    return;
                  }
                  const targetTenantId = effectiveTenantId;
                  const [res, err] = await safeAsync(
                    updateTenantConfig({
                      ...tenantConfig,
                      tenantId: targetTenantId,
                      soaApprovalSignatoryMode,
                      reportSignatories: signatories,
                    })
                  );
                  if (err || !res) {
                    showToast(err || 'Failed to save report signatories.', 'error');
                    return;
                  }
                  showToast('Report signatories and SOA signatory setting saved.', 'success');
                  void refetchTenantConfig();
                }}
                onEditConfig={handleEditConfig}
                onDeleteConfig={handleDeleteConfig}
                onAddBranchOffice={handleAddBranchOffice}
                onEditBranchOffice={handleEditBranchOffice}
                onDeleteBranchOffice={handleDeleteBranchOffice}
              />
            </AnimatedCard>
          )}
          {activeTab === "services" && (
            <AnimatedCard delay={0} padding={0} style={styles.tabContentCard}>
              <ServiceTreeConfigTab
                tenantId={effectiveTenantId}
                tenantName={user?.tenantName ?? activeTenant?.name}
              />
            </AnimatedCard>
          )}
          {activeTab === "soa-notes" && (
            <AnimatedCard delay={0} padding={0} style={styles.tabContentCard}>
              <SoaNotesTab tenantId={effectiveTenantId} tenantName={user?.tenantName ?? activeTenant?.name} />
            </AnimatedCard>
          )}
        </View>

        <AdminSettingsModal
          visible={modalType !== "none"}
          type={modalType}
          initialData={selectedItem}
          tenantId={effectiveTenantId}
          regionId={activeRegion?.id ?? activeTenant?.regionId ?? tenantConfig.regionId}
          onClose={() => setModalType("none")}
          onSave={async (savedData) => {
            if (modalType === 'edit-config') {
              if (effectiveTenantId === undefined || effectiveTenantId.length === 0) {
                const errorMsg = 'Active regional office context is required to update regional configuration.';
                showToast(errorMsg, 'error');
                throw new Error(errorMsg);
              }
              const targetTenantId = effectiveTenantId;
              const resolvedTenantName = savedData.name.trim() || activeTenant?.name || tenantConfig.tenantName || '';
              const resolvedTenantCode = savedData.code.trim() || activeTenant?.code || tenantConfig.tenantCode || '';
              const resolvedRegionId = activeTenant?.regionId || activeRegion?.id || tenantConfig.regionId || '';

              if (resolvedRegionId.length > 0 && resolvedTenantCode.length > 0 && resolvedTenantName.length > 0) {
                const [tenantRes, tenantErr] = await safeAsync(
                  updateTenant({
                    id: targetTenantId,
                    name: resolvedTenantName,
                    code: resolvedTenantCode,
                    description: savedData.description ?? null,
                    isActive: savedData.isActive !== false,
                    regionId: resolvedRegionId,
                  })
                );
                if (tenantErr || !tenantRes) {
                  const errorMsg = tenantErr || 'Failed to update tenant details.';
                  showToast(errorMsg, 'error');
                  throw new Error(errorMsg);
                }
              }

              const [res, err] = await safeAsync(
                updateTenantConfig({
                  ...tenantConfig,
                  tenantId: targetTenantId,
                  tenantCode: resolvedTenantCode,
                  tenantName: resolvedTenantName,
                  rcCodeSoa: savedData.rcCodeSoa,
                  rcCodeOp: savedData.rcCodeOp,
                  fundCluster: savedData.fundCluster,
                  mfoPapCode: savedData.mfoPapCode,
                  requestAndComplaintRouting: savedData.requestAndComplaintRouting,
                  allowManualSoaNumber: savedData.allowManualSoaNumber,
                  allowManualOpNumber: savedData.allowManualOpNumber,
                  enableInternalEmailNotifications: tenantConfig.enableInternalEmailNotifications !== false,
                  supportEmail: savedData.contactEmail ?? '',
                  supportPhone: savedData.contactPhone ?? '',
                  reportSignatories: tenantConfig.reportSignatories,
                })
              );
              if (err || !res) {
                const errorMsg = err || 'Failed to update regional configuration.';
                showToast(errorMsg, 'error');
                throw new Error(errorMsg);
              }
              showToast('Regional Configuration saved successfully!', 'success');
              void refetchTenant();
              void refetchTenants();
              void refetchTenantConfig();
            }

            if (modalType === "add-branch") {
              const selectedRegionId = activeRegion?.id || activeTenant?.regionId || (regions.length > 0 ? regions[0].id : "00000000-0000-0000-0000-000000000000");
              if (selectedItem?.id) {
                const [res, err] = await safeAsync(
                  updateFieldOffice(selectedItem.id, {
                    id: selectedItem.id,
                    tenantId: effectiveTenantId,
                    name: savedData.name || savedData.title,
                    code: savedData.code,
                    category: savedData.branchCategory || (savedData.branchType === "Field Office" ? "Extension" : "Main"),
                    address: savedData.address,
                    provinceId: savedData.provinceId ?? "",
                    contactPhone: savedData.contactPhone,
                    contactEmail: savedData.contactEmail,
                    officerInChargeId: savedData.officerInChargeId,
                    description: savedData.description,
                    regionId: selectedRegionId,
                    isActive: savedData.isActive,
                    allowSpectrumInspection: savedData.allowSpectrumInspection,
                    allowPermitIssuance: savedData.allowPermitIssuance,
                    allowComplaintReception: savedData.allowComplaintReception,
                  })
                );
                if (err || !res) {
                  const errorMsg = err || "Failed to update regional field office.";
                  showToast(errorMsg, "error");
                  throw new Error(errorMsg);
                }
                showToast("Regional Field Office updated successfully!", "success");
              } else {
                const [res, err] = await safeAsync(
                  createFieldOffice({
                    tenantId: effectiveTenantId,
                    name: savedData.name || savedData.title,
                    code: savedData.code,
                    category: savedData.branchCategory || (savedData.branchType === "Field Office" ? "Extension" : "Main"),
                    address: savedData.address,
                    provinceId: savedData.provinceId && savedData.provinceId.length > 0 ? savedData.provinceId : null,
                    contactPhone: savedData.contactPhone,
                    contactEmail: savedData.contactEmail,
                    officerInChargeId: savedData.officerInChargeId,
                    description: savedData.description,
                    regionId: selectedRegionId,
                    allowSpectrumInspection: savedData.allowSpectrumInspection,
                    allowPermitIssuance: savedData.allowPermitIssuance,
                    allowComplaintReception: savedData.allowComplaintReception,
                  })
                );
                if (err || !res) {
                  const errorMsg = err || "Failed to create regional field office.";
                  showToast(errorMsg, "error");
                  throw new Error(errorMsg);
                }
                showToast("Regional Field Office created successfully!", "success");
              }
              refetch();
            }
            setModalType("none");
          }}
        />

        {toast !== null && (
          <View style={styles.toastContainer}>
            <AlertToast
              message={toast.message}
              variant={toast.variant}
              onDismiss={() => setToast(null)}
            />
          </View>
        )}

        <DeleteAdminItemModal
          visible={deleteModal.visible}
          itemTitle={deleteModal.itemTitle}
          itemType={deleteModal.itemType}
          onClose={() => setDeleteModal((prev) => ({ ...prev, visible: false }))}
          onConfirm={deleteModal.onConfirm}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  scrollContainer: {
    flexGrow: 1,
    padding: 16,
    paddingBottom: 40,
  },
  container: {
    width: "100%",
  },
  header: {
    marginBottom: 20,
  },
  badgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weights.bold,
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  title: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 22,
    fontWeight: TYPOGRAPHY.weights.bold,
    marginBottom: 4,
  },
  subtitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
  },
  tabsContainer: {
    flexDirection: "row",
    borderRadius: 10,
    padding: 4,
    marginBottom: 20,
    gap: 4,
  },
  tabBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    borderRadius: 8,
  },
  tabBtnActive: {
    shadowColor: COLORS.neutral.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
  },
  tabBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.medium,
  },
  tabBtnTextActive: {
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  tabContentCard: {
    width: "100%",
    borderRadius: 16,
    overflow: "hidden",
  },
  toastContainer: {
    position: "absolute",
    top: 20,
    right: 24,
    zIndex: 99999,
  },
});
