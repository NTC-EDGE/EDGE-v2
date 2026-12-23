import React, { useState, useRef, useEffect } from 'react';
import {
  StyleSheet,
  View,
  Text,
  Pressable,
  ScrollView,
  Platform,
  useWindowDimensions,
} from 'react-native';
import {
  COLORS,
  TYPOGRAPHY,
  SPACING,
  RADIUS,
  Icon as Lucide,
  useTheme,
  PageHeader,
  AnimatedCard,
  AlertToast,
} from '@edge/ui';
import {
  useRegions,
  useTenants,
  useTenantById,
  updateTenant,
  useTenantConfig,
  updateTenantConfig,
  useAdminFieldOffices,
  safeAsync,
  createFieldOffice,
  updateFieldOffice,
  deleteFieldOffice,
} from '@edge/api';

import {
  RegionalConfigCard,
  BranchOffice,
} from '../types/adminSettingsTypes';
import { RegionalConfigTab } from '../components/RegionalConfigTab';
import { ServiceTreeConfigTab } from '../components/ServiceTreeConfigTab';
import { SoaNotesTab } from '../components/SoaNotesTab';
import {
  consumeRequestedAdminSettingsTab,
  subscribeAdminSettingsTab,
} from '../../shell/utils/globalSearchRegistry';
import {
  AdminSettingsModal,
  ModalType,
  ModalInitialData,
} from '../components/AdminSettingsModal';
import { DeleteAdminItemModal } from '../components/DeleteAdminItemModal';
import { useAuthContext } from '../../auth/context/AuthContext';
import { useTabQueryParam } from '../../../hooks/useTabQueryParam';

export type AdminTabType = 'regional-details' | 'branch-directory' | 'services-studio' | 'soa-notes';

const VALID_ADMIN_TABS: readonly AdminTabType[] = ['regional-details', 'branch-directory', 'services-studio', 'soa-notes'];

interface TabItem {
  id: AdminTabType;
  label: string;
  subtitle: string;
  icon: keyof typeof Lucide.glyphMap;
}

const TABS: TabItem[] = [
  {
    id: 'regional-details',
    label: 'Regional Office Details',
    subtitle: 'Parameters & support contacts',
    icon: 'shield',
  },
  {
    id: 'branch-directory',
    label: 'Regional Field Offices',
    subtitle: 'Field offices & locations',
    icon: 'map-pin',
  },
  {
    id: 'services-studio',
    label: 'Services & Prerequisites Studio',
    subtitle: 'Catalog, variants & fees tree',
    icon: 'layers',
  },
  {
    id: 'soa-notes',
    label: 'SOA Notes & Billing Terms',
    subtitle: 'Regional assessment & legal billing notes',
    icon: 'file-text',
  },
];

interface ScrollableDomNode {
  scrollLeft: number;
}

function extractMousePageX(event: unknown): number {
  if (typeof event !== 'object' || event === null) return 0;
  const nativeEvent = Reflect.get(event, 'nativeEvent');
  if (typeof nativeEvent === 'object' && nativeEvent !== null) {
    const nativePageX = Reflect.get(nativeEvent, 'pageX');
    if (typeof nativePageX === 'number') return nativePageX;
  }
  const pageX = Reflect.get(event, 'pageX');
  return typeof pageX === 'number' ? pageX : 0;
}

function isScrollableDomNode(node: unknown): node is ScrollableDomNode {
  return typeof node === 'object' && node !== null && typeof Reflect.get(node, 'scrollLeft') === 'number';
}

function getWebScrollNode(scrollView: ScrollView | null): ScrollableDomNode | null {
  if (scrollView === null) return null;
  const getter = Reflect.get(scrollView, 'getScrollableNode');
  if (typeof getter !== 'function') return null;
  const node: unknown = Reflect.apply(getter, scrollView, []);
  return isScrollableDomNode(node) ? node : null;
}

export function AdminSettingsScreen(): React.ReactElement {
  const { colors, isDark } = useTheme();
  const { width } = useWindowDimensions();
  const isMobile = width < 768;

  const [activeTab, setActiveTab] = useTabQueryParam<AdminTabType>('tab', 'regional-details', VALID_ADMIN_TABS);

  useEffect(() => {
    const requested = consumeRequestedAdminSettingsTab();
    if (requested !== null) {
      setActiveTab(requested);
    }
    return subscribeAdminSettingsTab((nextTab) => {
      setActiveTab(nextTab);
    });
  }, [setActiveTab]);

  // Mouse Drag-to-Scroll Web Ref & Handlers
  const tabScrollRef = useRef<ScrollView>(null);
  const isDraggingTab = useRef(false);
  const dragStartX = useRef(0);
  const dragScrollLeft = useRef(0);

  const handleMouseDown = (e: unknown) => {
    if (Platform.OS !== 'web') return;
    isDraggingTab.current = true;
    dragStartX.current = extractMousePageX(e);
    const scrollNode = getWebScrollNode(tabScrollRef.current);
    if (scrollNode !== null) {
      dragScrollLeft.current = scrollNode.scrollLeft;
    }
  };

  const handleMouseLeaveOrUp = () => {
    isDraggingTab.current = false;
  };

  const handleMouseMove = (e: unknown) => {
    if (!isDraggingTab.current || Platform.OS !== 'web') return;
    const distance = (extractMousePageX(e) - dragStartX.current) * 1.5;
    const scrollNode = getWebScrollNode(tabScrollRef.current);
    if (scrollNode !== null) {
      scrollNode.scrollLeft = dragScrollLeft.current - distance;
    }
  };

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

  // Edit Modal State
  const [modalType, setModalType] = useState<ModalType>('none');
  const [selectedItem, setSelectedItem] = useState<ModalInitialData | undefined>(undefined);

  // Toast State
  const [toast, setToast] = useState<{ message: string; variant: 'success' | 'error' } | null>(null);

  const showToast = (message: string, variant: 'success' | 'error' = 'success') => {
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
    itemTitle: '',
    itemType: 'Item',
    onConfirm: () => {},
  });

  const branchOffices: BranchOffice[] = fieldOffices.map((fo) => {
    const category: 'Main' | 'Extension' =
      fo.category === 'Extension' ? 'Extension' : 'Main';
    return {
      id: fo.id,
      tenantId: fo.tenantId,
      name: fo.name,
      code: fo.code,
      category,
      type: category === 'Extension' ? 'Field Office' : 'Main Office',
      description: fo.description ?? '',
      regionId: fo.regionId,
      regionName: fo.regionName ?? '',
      provinceId: fo.provinceId ?? null,
      provinceName: fo.provinceName ?? null,
      address: fo.address ?? '',
      contactNumber: fo.contactPhone ?? '',
      contactEmail: fo.contactEmail ?? '',
      officerInChargeId: fo.officerInChargeId ?? '',
      officerInChargeName: fo.officerInChargeName ?? fo.officerName ?? '',
      officerInChargeEmail: fo.officerInChargeEmail ?? fo.officerEmail ?? '',
      isActive: fo.isActive,
      allowSpectrumInspection: fo.allowSpectrumInspection,
      allowPermitIssuance: fo.allowPermitIssuance,
      allowComplaintReception: fo.allowComplaintReception,
    };
  });

  const stats = {
    total: branchOffices.length,
    mainOffice: branchOffices.filter((b) => b.type === 'Main Office').length,
    fieldOffice: branchOffices.filter((b) => b.type === 'Field Office').length,
  };

  const targetRegionId = activeTenant?.regionId ?? tenantConfig.regionId ?? user?.region;
  const activeRegion = (targetRegionId ? regions.find((r) => r.id === targetRegionId || r.name === targetRegionId || r.code === targetRegionId) : undefined) ?? (regions.length > 0 ? regions[0] : null);
  const tenantIsActive = activeTenant ? activeTenant.isActive : (activeRegion?.isActive !== false);
  const regionalConfigs: RegionalConfigCard[] = [
    {
      id: activeTenant?.id ?? (activeRegion ? activeRegion.id : 'regional-config'),
      tenantId: activeTenant?.id ?? effectiveTenantId,
      tenantCode: activeTenant?.code || tenantConfig.tenantCode || '',
      description: activeTenant?.description ?? '',
      isActive: tenantIsActive,
      regionId: activeRegion?.id ?? activeTenant?.regionId ?? tenantConfig.regionId,
      regionName: activeRegion?.name ?? '',
      category: activeTenant?.name || activeRegion?.name || 'Regional Office Configuration',
      subtitle: activeTenant?.name || (activeRegion ? `${activeRegion.name} Regional Office` : 'Regional Office Configuration'),
      name: activeTenant?.name || tenantConfig.tenantName || activeRegion?.name || 'Regional Office',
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
        text: tenantIsActive ? 'Active Region' : 'Inactive',
        type: 'active',
      },
      icon: 'shield',
      iconBg: isDark ? colors.neutral[800] : colors.brand.light,
      iconColor: isDark ? colors.brand[500] : colors.brand.primary,
    },
  ];

  const handleEditConfig = (config: RegionalConfigCard) => {
    setSelectedItem({
      id: config.id,
      name: config.name,
      code: config.tenantCode ?? '',
      description: config.description ?? '',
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
    setModalType('edit-config');
  };

  const handleDeleteConfig = (id: string, name: string) => {
    setDeleteModal({
      visible: true,
      itemTitle: name,
      itemType: 'Regional Configuration',
      onConfirm: () => {},
    });
  };

  const handleAddBranchOffice = () => {
    setSelectedItem(undefined);
    setModalType('add-branch');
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
      contactEmail: office.contactEmail ?? '',
      officerInChargeId: office.officerInChargeId ?? '',
      officerInChargeName: office.officerInChargeName ?? '',
      officerInChargeEmail: office.officerInChargeEmail ?? '',
      description: office.description ?? '',
      isActive: office.isActive,
      allowSpectrumInspection: office.allowSpectrumInspection,
      allowPermitIssuance: office.allowPermitIssuance,
      allowComplaintReception: office.allowComplaintReception,
    });
    setModalType('add-branch');
  };

  const handleDeleteBranchOffice = (id: string, name: string) => {
    setDeleteModal({
      visible: true,
      itemTitle: name,
      itemType: 'Field Office',
      onConfirm: async () => {
        const [res, err] = await safeAsync(deleteFieldOffice(id));
        if (err !== null) {
          showToast(err, 'error');
          setDeleteModal((prev) => ({ ...prev, visible: false }));
          return;
        }
        showToast('Field Office deleted successfully!', 'success');
        refetch();
        setDeleteModal((prev) => ({ ...prev, visible: false }));
      },
    });
  };

  return (
    <ScrollView
      style={[styles.webShell, { backgroundColor: colors.bg }]}
      contentContainerStyle={styles.scrollContainer}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.container}>
        {/* Page Header - override marginBottom to eliminate large spacing */}
        <PageHeader
          title="Admin Configurations Studio"
          subtitle="Configure regional office parameters, regional field office directories, and service catalog prerequisite trees."
          style={{ marginBottom: 0, paddingBottom: SPACING[8] }}
        />

        {/* Scrollable Top Horizontal Segmented Tab Bar with Mouse Drag-to-Scroll */}
        <ScrollView
          ref={tabScrollRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          style={[styles.topTabsScrollWrapper, Platform.select({ web: { cursor: 'pointer' } })]}
          contentContainerStyle={styles.topTabsScrollContent}
          {...Platform.select({
            web: {
              onMouseDown: handleMouseDown,
              onMouseLeave: handleMouseLeaveOrUp,
              onMouseUp: handleMouseLeaveOrUp,
              onMouseMove: handleMouseMove,
            },
            default: {},
          })}
        >
          <View
            style={[
              styles.topTabsContainer,
              { backgroundColor: isDark ? colors.neutral[900] : colors.neutral[100], borderColor: colors.border },
            ]}
          >
            {TABS.map((t) => {
              const isActive = activeTab === t.id;
              return (
                <Pressable
                  key={t.id}
                  onPress={() => setActiveTab(t.id)}
                  style={({ pressed }) => [
                    styles.topTabBtn,
                    isActive && [
                      styles.topTabBtnActive,
                      {
                        backgroundColor: isDark ? colors.neutral[800] : colors.cardBg,
                        borderColor: isDark ? colors.brand[500] : colors.brand.primary,
                      },
                    ],
                    pressed && { opacity: 0.8 },
                    Platform.select({ web: { cursor: 'pointer' } }),
                  ]}
                >
                  <Lucide
                    name={t.icon}
                    size={15}
                    color={isActive ? (isDark ? colors.brand[500] : colors.brand.primary) : colors.textMuted}
                  />
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.topTabBtnText,
                      { color: isActive ? (isDark ? colors.brand[500] : colors.brand.primary) : colors.textMuted },
                      isActive && styles.topTabBtnTextActive,
                    ]}
                  >
                    {t.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </ScrollView>

        {/* Workspace Card */}
        {activeTab === 'regional-details' && (
          <AnimatedCard delay={0} padding={0} style={styles.tabContentCard}>
            <RegionalConfigTab
              mode="details"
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

        {activeTab === 'branch-directory' && (
          <AnimatedCard delay={0} padding={0} style={styles.tabContentCard}>
            <RegionalConfigTab
              mode="branches"
              tenantId={effectiveTenantId}
              configs={regionalConfigs}
              branchOffices={branchOffices}
              stats={stats}
              onEditConfig={handleEditConfig}
              onDeleteConfig={handleDeleteConfig}
              onAddBranchOffice={handleAddBranchOffice}
              onEditBranchOffice={handleEditBranchOffice}
              onDeleteBranchOffice={handleDeleteBranchOffice}
            />
          </AnimatedCard>
        )}

        {activeTab === 'services-studio' && (
          <AnimatedCard delay={0} padding={0} style={styles.tabContentCard}>
            <ServiceTreeConfigTab
              tenantId={effectiveTenantId}
              tenantName={user?.tenantName ?? activeTenant?.name}
            />
          </AnimatedCard>
        )}

        {activeTab === 'soa-notes' && (
          <AnimatedCard delay={0} padding={0} style={styles.tabContentCard}>
            <SoaNotesTab tenantId={effectiveTenantId} tenantName={user?.tenantName ?? activeTenant?.name} />
          </AnimatedCard>
        )}
      </View>

      <AdminSettingsModal
        visible={modalType !== 'none'}
        type={modalType}
        initialData={selectedItem}
        tenantId={effectiveTenantId}
        regionId={activeRegion?.id ?? activeTenant?.regionId ?? tenantConfig.regionId}
        onClose={() => setModalType('none')}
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
            await Promise.all([
              Promise.resolve(refetchTenant()),
              Promise.resolve(refetchTenants()),
              Promise.resolve(refetchTenantConfig()),
            ]);
          }

          if (modalType === 'add-branch') {
            const selectedRegionId = activeRegion?.id || activeTenant?.regionId || (regions.length > 0 ? regions[0].id : '00000000-0000-0000-0000-000000000000');
            if (selectedItem?.id) {
              const [res, err] = await safeAsync(
                updateFieldOffice(selectedItem.id, {
                  id: selectedItem.id,
                  tenantId: effectiveTenantId,
                  name: savedData.name || savedData.title,
                  code: savedData.code,
                  category: savedData.branchCategory || (savedData.branchType === 'Field Office' ? 'Extension' : 'Main'),
                  address: savedData.address,
                  provinceId: savedData.provinceId ?? '',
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
                const errorMsg = err || 'Failed to update regional field office.';
                showToast(errorMsg, 'error');
                throw new Error(errorMsg);
              }
              showToast('Regional Field Office updated successfully!', 'success');
            } else {
              const [res, err] = await safeAsync(
                createFieldOffice({
                  tenantId: effectiveTenantId,
                  name: savedData.name || savedData.title,
                  code: savedData.code,
                  category: savedData.branchCategory || (savedData.branchType === 'Field Office' ? 'Extension' : 'Main'),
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
                const errorMsg = err || 'Failed to create regional field office.';
                showToast(errorMsg, 'error');
                throw new Error(errorMsg);
              }
              showToast('Regional Field Office created successfully!', 'success');
            }
            refetch();
          }
          setModalType('none');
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
  );
}

const styles = StyleSheet.create({
  webShell: {
    flex: 1,
  },
  scrollContainer: {
    flexGrow: 1,
    padding: SPACING[16],
    paddingBottom: SPACING[48],
  },
  container: {
    width: '100%',
    gap: SPACING[12],
  },
  topTabsScrollWrapper: {
    width: '100%',
  },
  topTabsScrollContent: {
    flexGrow: 1,
  },
  topTabsContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: RADIUS.button,
    padding: 4,
    borderWidth: 1,
    gap: SPACING[6],
    minWidth: '100%',
  },
  topTabBtn: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING[8],
    paddingVertical: SPACING[8],
    paddingHorizontal: SPACING[16],
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  topTabBtnActive: {
    borderWidth: 1,
  },
  topTabBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: TYPOGRAPHY.sizes.caption,
    fontWeight: TYPOGRAPHY.weights.medium,
    ...Platform.select({
      web: {
        whiteSpace: 'nowrap',
      },
    }),
  },
  topTabBtnTextActive: {
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  tabContentCard: {
    width: '100%',
    borderRadius: RADIUS.card,
    overflow: 'hidden',
  },
  toastContainer: {
    position: 'absolute',
    top: 20,
    right: 24,
    zIndex: 99999,
  },
});
