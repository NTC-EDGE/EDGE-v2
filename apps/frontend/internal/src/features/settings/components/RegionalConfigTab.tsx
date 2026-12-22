import React, { useState, useMemo, useEffect } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TextInput,
  Pressable,
  Switch,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { COLORS, SPACING, RADIUS, SHADOWS, TYPOGRAPHY, Icon as Lucide, useTheme } from '@edge/ui';
import {
  ReportSignatoriesDto,
  SoaApprovalSignatoryMode,
  useAdminRoles,
} from '@edge/api';
import { RegionalConfigCard, BranchOffice, BranchOfficeStats } from '../types/adminSettingsTypes';
import { ConfirmConfigSaveModal } from './ConfirmConfigSaveModal';
import { ReportSignatoriesCard } from './ReportSignatoriesCard';
import { CollapsibleConfigSection } from './CollapsibleConfigSection';
import { normalizeRoleToken } from '../../queue/utils/evaluationTakePolicy';
import {
  EndorsementRoleOption,
  buildTenantEndorsementRoleOptions,
  resolveRealSelectedEndorsementTokens,
  resolveTenantDefaultEndorsementTokens,
} from '../utils/endorsementRoleOptions';

type RegionalConfigGroupKey =
  | 'profile'
  | 'workflow'
  | 'access'
  | 'notifications'
  | 'signatories';

interface PendingConfigConfirmation {
  title: string;
  description: string;
  changeSummary: string;
  confirmLabel: string;
  variant: 'primary' | 'warning';
  onConfirm: () => Promise<void>;
}

interface RegionalConfigTabProps {
  configs: RegionalConfigCard[];
  branchOffices: BranchOffice[];
  stats: BranchOfficeStats;
  mode?: 'details' | 'branches' | 'all';
  tenantId?: string;
  enableInternalEmailNotifications?: boolean;
  onToggleInternalEmailNotifications?: (enabled: boolean) => Promise<void> | void;
  allowCrossFieldOfficeCashier?: boolean;
  allowCrossFieldOfficeAccountant?: boolean;
  onToggleCrossFieldOfficeAccess?: (role: 'cashier' | 'accountant', enabled: boolean) => Promise<void> | void;
  requireFeedbackBeforeRelease?: boolean;
  onToggleRequireFeedbackBeforeRelease?: (enabled: boolean) => Promise<void> | void;
  allowSystemAdminDataVisibility?: boolean;
  onToggleAllowSystemAdminDataVisibility?: (enabled: boolean) => Promise<boolean | void> | boolean | void;
  endorsementOnlyEvaluationRoles?: string[];
  onUpdateEndorsementOnlyEvaluationRoles?: (roles: string[]) => Promise<boolean | void> | boolean | void;
  allowCombinationApplications?: boolean;
  onToggleAllowCombinationApplications?: (enabled: boolean) => Promise<boolean | void> | boolean | void;
  allowAssessmentApplications?: boolean;
  onToggleAllowAssessmentApplications?: (enabled: boolean) => Promise<boolean | void> | boolean | void;
  chargeDuplicateFeeOnCombinedRenewal?: boolean;
  onToggleChargeDuplicateFeeOnCombinedRenewal?: (enabled: boolean) => Promise<boolean | void> | boolean | void;
  requireIssuanceApprovalChain?: boolean;
  onToggleRequireIssuanceApprovalChain?: (enabled: boolean) => Promise<boolean | void> | boolean | void;
  returnToEvaluatorAfterRdApproval?: boolean;
  onToggleReturnToEvaluatorAfterRdApproval?: (enabled: boolean) => Promise<boolean | void> | boolean | void;
  soaApprovalSignatoryMode?: SoaApprovalSignatoryMode;
  reportSignatories?: ReportSignatoriesDto;
  onSaveReportSignatories?: (
    signatories: ReportSignatoriesDto,
    soaApprovalSignatoryMode: SoaApprovalSignatoryMode
  ) => Promise<void> | void;
  onEditConfig: (config: RegionalConfigCard) => void;
  onDeleteConfig: (id: string, name: string) => void;
  onAddBranchOffice: () => void;
  onEditBranchOffice: (branch: BranchOffice) => void;
  onDeleteBranchOffice: (id: string, name: string) => void;
}

type IconName = keyof typeof Lucide.glyphMap;

function isIconName(icon: string): icon is IconName {
  return icon in Lucide.glyphMap;
}

const BRANCH_FILTERS: readonly ('All' | 'Main Office' | 'Field Office')[] = ['All', 'Main Office', 'Field Office'];

export function RegionalConfigTab({
  configs,
  branchOffices,
  stats,
  mode = 'all',
  tenantId,
  enableInternalEmailNotifications = true,
  onToggleInternalEmailNotifications,
  allowCrossFieldOfficeCashier = false,
  allowCrossFieldOfficeAccountant = false,
  onToggleCrossFieldOfficeAccess,
  requireFeedbackBeforeRelease = true,
  onToggleRequireFeedbackBeforeRelease,
  allowSystemAdminDataVisibility = true,
  onToggleAllowSystemAdminDataVisibility,
  endorsementOnlyEvaluationRoles,
  onUpdateEndorsementOnlyEvaluationRoles,
  allowCombinationApplications = false,
  onToggleAllowCombinationApplications,
  allowAssessmentApplications = true,
  onToggleAllowAssessmentApplications,
  chargeDuplicateFeeOnCombinedRenewal = true,
  onToggleChargeDuplicateFeeOnCombinedRenewal,
  requireIssuanceApprovalChain = false,
  onToggleRequireIssuanceApprovalChain,
  returnToEvaluatorAfterRdApproval = true,
  onToggleReturnToEvaluatorAfterRdApproval,
  soaApprovalSignatoryMode = 'ApprovingOfficer',
  reportSignatories,
  onSaveReportSignatories,
  onEditConfig,
  onDeleteConfig,
  onAddBranchOffice,
  onEditBranchOffice,
  onDeleteBranchOffice,
}: RegionalConfigTabProps) {
  const { colors, isDark } = useTheme();
  const { width } = useWindowDimensions();
  const isMobile = width < 768;
  const {
    roles: tenantRoles,
    isLoading: isLoadingTenantRoles,
    isError: isTenantRolesError,
    refetch: refetchTenantRoles,
  } = useAdminRoles(tenantId);

  const [isEmailNotificationActive, setIsEmailNotificationActive] = useState(
    enableInternalEmailNotifications !== false
  );
  const [isCrossCashierEnabled, setIsCrossCashierEnabled] = useState(
    allowCrossFieldOfficeCashier === true
  );
  const [isCrossAccountantEnabled, setIsCrossAccountantEnabled] = useState(
    allowCrossFieldOfficeAccountant === true
  );
  const [savingCrossAccessRole, setSavingCrossAccessRole] = useState<'cashier' | 'accountant' | null>(null);
  const [isFeedbackGateEnabled, setIsFeedbackGateEnabled] = useState(
    requireFeedbackBeforeRelease !== false
  );
  const [isSavingFeedbackGate, setIsSavingFeedbackGate] = useState(false);
  const [isSystemAdminDataVisible, setIsSystemAdminDataVisible] = useState(
    allowSystemAdminDataVisibility !== false
  );
  const [isSavingSystemAdminVisibility, setIsSavingSystemAdminVisibility] = useState(false);
  const endorsementRoleOptions = useMemo<EndorsementRoleOption[]>(
    () => buildTenantEndorsementRoleOptions(tenantRoles, tenantId),
    [tenantRoles, tenantId]
  );

  const defaultEndorsementRoleTokens = useMemo<string[]>(
    () => resolveTenantDefaultEndorsementTokens(endorsementRoleOptions),
    [endorsementRoleOptions]
  );

  const [selectedEndorsementOnlyRoles, setSelectedEndorsementOnlyRoles] = useState<string[]>(
    endorsementOnlyEvaluationRoles !== undefined ? endorsementOnlyEvaluationRoles : []
  );
  const [hasInitializedEndorsementDefaults, setHasInitializedEndorsementDefaults] = useState(
    endorsementOnlyEvaluationRoles !== undefined
  );
  const [isSavingEndorsementRoles, setIsSavingEndorsementRoles] = useState(false);
  const [isAllowCombinationApplicationsEnabled, setIsAllowCombinationApplicationsEnabled] = useState(
    allowCombinationApplications === true
  );
  const [isSavingCombinationPolicy, setIsSavingCombinationPolicy] = useState(false);
  const [isAllowAssessmentApplicationsEnabled, setIsAllowAssessmentApplicationsEnabled] = useState(
    allowAssessmentApplications !== false
  );
  const [isSavingAssessmentPolicy, setIsSavingAssessmentPolicy] = useState(false);
  const [isChargeDuplicateOnRenewalEnabled, setIsChargeDuplicateOnRenewalEnabled] = useState(
    chargeDuplicateFeeOnCombinedRenewal !== false
  );
  const [isSavingDuplicateFeePolicy, setIsSavingDuplicateFeePolicy] = useState(false);
  const [isIssuanceApprovalChainEnabled, setIsIssuanceApprovalChainEnabled] = useState(
    requireIssuanceApprovalChain === true
  );
  const [isSavingIssuanceApprovalChain, setIsSavingIssuanceApprovalChain] = useState(false);
  const [isReturnToEvaluatorAfterRdEnabled, setIsReturnToEvaluatorAfterRdEnabled] = useState(
    returnToEvaluatorAfterRdApproval !== false
  );
  const [isSavingReturnToEvaluatorAfterRd, setIsSavingReturnToEvaluatorAfterRd] = useState(false);

  useEffect(() => {
    setIsEmailNotificationActive(enableInternalEmailNotifications !== false);
  }, [enableInternalEmailNotifications]);

  useEffect(() => {
    setIsCrossCashierEnabled(allowCrossFieldOfficeCashier === true);
  }, [allowCrossFieldOfficeCashier]);

  useEffect(() => {
    setIsCrossAccountantEnabled(allowCrossFieldOfficeAccountant === true);
  }, [allowCrossFieldOfficeAccountant]);

  useEffect(() => {
    setIsFeedbackGateEnabled(requireFeedbackBeforeRelease !== false);
  }, [requireFeedbackBeforeRelease]);

  useEffect(() => {
    setIsSystemAdminDataVisible(allowSystemAdminDataVisibility !== false);
  }, [allowSystemAdminDataVisibility]);

  useEffect(() => {
    if (endorsementOnlyEvaluationRoles !== undefined) {
      setSelectedEndorsementOnlyRoles(endorsementOnlyEvaluationRoles);
      setHasInitializedEndorsementDefaults(true);
    } else if (!hasInitializedEndorsementDefaults && endorsementRoleOptions.length > 0) {
      setSelectedEndorsementOnlyRoles(defaultEndorsementRoleTokens);
      setHasInitializedEndorsementDefaults(true);
    }
  }, [
    endorsementOnlyEvaluationRoles,
    hasInitializedEndorsementDefaults,
    endorsementRoleOptions.length,
    defaultEndorsementRoleTokens,
  ]);

  useEffect(() => {
    setIsAllowCombinationApplicationsEnabled(allowCombinationApplications === true);
  }, [allowCombinationApplications]);

  useEffect(() => {
    setIsAllowAssessmentApplicationsEnabled(allowAssessmentApplications !== false);
  }, [allowAssessmentApplications]);

  useEffect(() => {
    setIsChargeDuplicateOnRenewalEnabled(chargeDuplicateFeeOnCombinedRenewal !== false);
  }, [chargeDuplicateFeeOnCombinedRenewal]);

  useEffect(() => {
    setIsIssuanceApprovalChainEnabled(requireIssuanceApprovalChain === true);
  }, [requireIssuanceApprovalChain]);

  useEffect(() => {
    setIsReturnToEvaluatorAfterRdEnabled(returnToEvaluatorAfterRdApproval !== false);
  }, [returnToEvaluatorAfterRdApproval]);

  const resolvedSelectedEndorsementTokens = useMemo<string[]>(
    () => resolveRealSelectedEndorsementTokens(selectedEndorsementOnlyRoles, endorsementRoleOptions),
    [selectedEndorsementOnlyRoles, endorsementRoleOptions]
  );

  const normalizedSelectedEndorsementRoles = useMemo(
    () => new Set<string>(resolvedSelectedEndorsementTokens),
    [resolvedSelectedEndorsementTokens]
  );

  const baselineEndorsementOnlyRoles = useMemo<string[]>(() => {
    const rawBaseline =
      endorsementOnlyEvaluationRoles !== undefined
        ? endorsementOnlyEvaluationRoles
        : defaultEndorsementRoleTokens;
    return resolveRealSelectedEndorsementTokens(rawBaseline, endorsementRoleOptions);
  }, [endorsementOnlyEvaluationRoles, defaultEndorsementRoleTokens, endorsementRoleOptions]);

  const normalizedBaselineEndorsementRoles = useMemo(
    () => new Set<string>(baselineEndorsementOnlyRoles),
    [baselineEndorsementOnlyRoles]
  );

  const isEndorsementRolesDirty = useMemo(() => {
    if (normalizedSelectedEndorsementRoles.size !== normalizedBaselineEndorsementRoles.size) {
      return true;
    }
    for (const token of normalizedSelectedEndorsementRoles) {
      if (!normalizedBaselineEndorsementRoles.has(token)) {
        return true;
      }
    }
    return false;
  }, [normalizedSelectedEndorsementRoles, normalizedBaselineEndorsementRoles]);

  const isDefaultEndorsementSelection = useMemo(() => {
    if (normalizedSelectedEndorsementRoles.size !== defaultEndorsementRoleTokens.length) {
      return false;
    }
    return defaultEndorsementRoleTokens.every((token) =>
      normalizedSelectedEndorsementRoles.has(token)
    );
  }, [normalizedSelectedEndorsementRoles, defaultEndorsementRoleTokens]);

  const [pendingConfigConfirm, setPendingConfigConfirm] = useState<PendingConfigConfirmation | null>(null);
  const [isConfirmingConfig, setIsConfirmingConfig] = useState(false);

  const formatRoleLabels = (tokens: readonly string[]): string => {
    const labelMap = new Map<string, string>();
    for (const option of endorsementRoleOptions) {
      labelMap.set(option.token, option.label);
    }
    const labels: string[] = [];
    const seen = new Set<string>();
    for (const raw of tokens) {
      const normalized = normalizeRoleToken(raw);
      if (normalized.length === 0 || seen.has(normalized)) continue;
      seen.add(normalized);
      labels.push(labelMap.get(normalized) ?? raw);
    }
    return labels.length > 0 ? labels.join(', ') : 'None (all roles may self-take applications)';
  };

  const persistEndorsementOnlyRoles = async (nextRoles: string[]) => {
    if (isSavingEndorsementRoles) return;
    const previousRoles = baselineEndorsementOnlyRoles;
    setIsSavingEndorsementRoles(true);
    setSelectedEndorsementOnlyRoles(nextRoles);
    try {
      if (onUpdateEndorsementOnlyEvaluationRoles !== undefined) {
        const result = await onUpdateEndorsementOnlyEvaluationRoles(nextRoles);
        if (result === false) {
          setSelectedEndorsementOnlyRoles(previousRoles);
        }
      }
    } catch {
      setSelectedEndorsementOnlyRoles(previousRoles);
    } finally {
      setIsSavingEndorsementRoles(false);
    }
  };

  const handleToggleEndorsementOnlyRoleDraft = (token: string) => {
    const normalized = normalizeRoleToken(token);
    if (normalized.length === 0) return;

    const exists = normalizedSelectedEndorsementRoles.has(normalized);
    const nextRoles = exists
      ? resolvedSelectedEndorsementTokens.filter((role) => role !== normalized)
      : [...resolvedSelectedEndorsementTokens, normalized];

    setSelectedEndorsementOnlyRoles(nextRoles);
  };

  const requestSaveEndorsementOnlyRoles = () => {
    if (isSavingEndorsementRoles || !isEndorsementRolesDirty) return;
    const rolesToSave = [...resolvedSelectedEndorsementTokens];
    setPendingConfigConfirm({
      title: 'Confirm Endorsement-Only Roles',
      description:
        'Are you sure you want to update which roles require endorsement before evaluating applications? This change takes effect immediately for officers in this regional office.',
      changeSummary: `Endorsement-Only Roles: ${formatRoleLabels(rolesToSave)}`,
      confirmLabel: 'Confirm & Save',
      variant: 'primary',
      onConfirm: async () => {
        await persistEndorsementOnlyRoles(rolesToSave);
      },
    });
  };

  const requestResetEndorsementOnlyRoles = () => {
    if (isSavingEndorsementRoles) return;
    const defaultRoles = [...defaultEndorsementRoleTokens];
    setPendingConfigConfirm({
      title: 'Reset Endorsement-Only Roles to Default',
      description:
        'Are you sure you want to restore the default endorsement-only evaluation roles for this regional office?',
      changeSummary: `Default Roles: ${formatRoleLabels(defaultRoles)}`,
      confirmLabel: 'Confirm & Reset',
      variant: 'primary',
      onConfirm: async () => {
        await persistEndorsementOnlyRoles(defaultRoles);
      },
    });
  };

  const handleToggleSystemAdminDataVisibility = async (nextValue: boolean) => {
    if (isSavingSystemAdminVisibility) return;
    const previousValue = isSystemAdminDataVisible;
    setIsSavingSystemAdminVisibility(true);
    setIsSystemAdminDataVisible(nextValue);
    try {
      if (onToggleAllowSystemAdminDataVisibility !== undefined) {
        const result = await onToggleAllowSystemAdminDataVisibility(nextValue);
        if (result === false) {
          setIsSystemAdminDataVisible(previousValue);
        }
      }
    } catch {
      setIsSystemAdminDataVisible(previousValue);
    } finally {
      setIsSavingSystemAdminVisibility(false);
    }
  };

  const requestToggleSystemAdminDataVisibility = (nextValue: boolean) => {
    if (isSavingSystemAdminVisibility) return;
    setPendingConfigConfirm({
      title: nextValue
        ? 'Allow System Admin Data Visibility'
        : 'Restrict System Admin Data Visibility',
      description: nextValue
        ? 'Allow central System Admins (non-members of this regional office) to view this region\'s transactions, applications, official receipts, reports, and audit logs?'
        : 'Restrict central System Admins (non-members of this regional office) from viewing this region\'s transactions, applications, official receipts, reports, and audit logs?',
      changeSummary: `System Admin Data Visibility: ${isSystemAdminDataVisible ? 'ALLOWED' : 'RESTRICTED'} → ${nextValue ? 'ALLOWED' : 'RESTRICTED'}`,
      confirmLabel: nextValue ? 'Allow Visibility' : 'Restrict Visibility',
      variant: nextValue ? 'primary' : 'warning',
      onConfirm: async () => {
        await handleToggleSystemAdminDataVisibility(nextValue);
      },
    });
  };

  const handleToggleFeedbackGate = async (nextValue: boolean) => {
    if (isSavingFeedbackGate) return;
    setIsSavingFeedbackGate(true);
    setIsFeedbackGateEnabled(nextValue);
    try {
      if (onToggleRequireFeedbackBeforeRelease !== undefined) {
        await onToggleRequireFeedbackBeforeRelease(nextValue);
      }
    } finally {
      setIsSavingFeedbackGate(false);
    }
  };

  const requestToggleFeedbackGate = (nextValue: boolean) => {
    if (isSavingFeedbackGate) return;
    setPendingConfigConfirm({
      title: 'Confirm Pre-Release CSM Feedback Setting',
      description: nextValue
        ? 'Require applicants to complete the ARTA Harmonized Client Satisfaction Measurement (CSM) form before unlocking or releasing accountable forms?'
        : 'Make the Pre-Release ARTA CSM feedback form optional so accountable forms can be released without requiring feedback first?',
      changeSummary: `Pre-Release CSM Feedback: ${isFeedbackGateEnabled ? 'REQUIRED' : 'OPTIONAL'} → ${nextValue ? 'REQUIRED' : 'OPTIONAL'}`,
      confirmLabel: 'Confirm & Save',
      variant: nextValue ? 'primary' : 'warning',
      onConfirm: async () => {
        await handleToggleFeedbackGate(nextValue);
      },
    });
  };

  const handleToggleAllowCombinationApplications = async (nextValue: boolean) => {
    if (isSavingCombinationPolicy) return;
    const previousValue = isAllowCombinationApplicationsEnabled;
    setIsSavingCombinationPolicy(true);
    setIsAllowCombinationApplicationsEnabled(nextValue);
    try {
      if (onToggleAllowCombinationApplications !== undefined) {
        const result = await onToggleAllowCombinationApplications(nextValue);
        if (result === false) {
          setIsAllowCombinationApplicationsEnabled(previousValue);
        }
      }
    } catch {
      setIsAllowCombinationApplicationsEnabled(previousValue);
    } finally {
      setIsSavingCombinationPolicy(false);
    }
  };

  const requestToggleAllowCombinationApplications = (nextValue: boolean) => {
    if (isSavingCombinationPolicy) return;
    setPendingConfigConfirm({
      title: nextValue
        ? 'Enable Combination Applications'
        : 'Disable Combination Applications (Separate Forms)',
      description: nextValue
        ? 'Allow applicants in this regional office to combine related requests (e.g., Renewal + Modification, Renewal + Duplicate) into a single application form, unified SOA, and single ₱30.00 DST?'
        : 'Require applicants in this regional office to file each transaction type (Renewal, Modification, Duplicate) separately on its own application form?',
      changeSummary: `Combination Applications: ${isAllowCombinationApplicationsEnabled ? 'ENABLED (SINGLE FORM)' : 'DISABLED (SEPARATE FORMS)'} → ${nextValue ? 'ENABLED (SINGLE FORM)' : 'DISABLED (SEPARATE FORMS)'}`,
      confirmLabel: 'Confirm & Save',
      variant: nextValue ? 'primary' : 'warning',
      onConfirm: async () => {
        await handleToggleAllowCombinationApplications(nextValue);
      },
    });
  };

  const handleToggleAllowAssessmentApplications = async (nextValue: boolean) => {
    if (isSavingAssessmentPolicy) return;
    const previousValue = isAllowAssessmentApplicationsEnabled;
    setIsSavingAssessmentPolicy(true);
    setIsAllowAssessmentApplicationsEnabled(nextValue);
    try {
      if (onToggleAllowAssessmentApplications !== undefined) {
        const result = await onToggleAllowAssessmentApplications(nextValue);
        if (result === false) {
          setIsAllowAssessmentApplicationsEnabled(previousValue);
        }
      }
    } catch {
      setIsAllowAssessmentApplicationsEnabled(previousValue);
    } finally {
      setIsSavingAssessmentPolicy(false);
    }
  };

  const requestToggleAllowAssessmentApplications = (nextValue: boolean) => {
    if (isSavingAssessmentPolicy) return;
    setPendingConfigConfirm({
      title: nextValue
        ? 'Enable Applications for Assessment'
        : 'Disable Applications for Assessment',
      description: nextValue
        ? 'Offer the "For Assessment Only" option to clients filing under this regional office?'
        : 'Hide the "For Assessment Only" option on the Client Portal for this regional office so new filings proceed directly as Official Applications?',
      changeSummary: `Applications for Assessment: ${isAllowAssessmentApplicationsEnabled ? 'ENABLED' : 'DISABLED'} → ${nextValue ? 'ENABLED' : 'DISABLED'}`,
      confirmLabel: 'Confirm & Save',
      variant: nextValue ? 'primary' : 'warning',
      onConfirm: async () => {
        await handleToggleAllowAssessmentApplications(nextValue);
      },
    });
  };

  const handleToggleChargeDuplicateFee = async (nextValue: boolean) => {
    if (isSavingDuplicateFeePolicy) return;
    const previousValue = isChargeDuplicateOnRenewalEnabled;
    setIsSavingDuplicateFeePolicy(true);
    setIsChargeDuplicateOnRenewalEnabled(nextValue);
    try {
      if (onToggleChargeDuplicateFeeOnCombinedRenewal !== undefined) {
        const result = await onToggleChargeDuplicateFeeOnCombinedRenewal(nextValue);
        if (result === false) {
          setIsChargeDuplicateOnRenewalEnabled(previousValue);
        }
      }
    } catch {
      setIsChargeDuplicateOnRenewalEnabled(previousValue);
    } finally {
      setIsSavingDuplicateFeePolicy(false);
    }
  };

  const handleToggleIssuanceApprovalChain = async (nextValue: boolean) => {
    if (isSavingIssuanceApprovalChain) return;
    const previousValue = isIssuanceApprovalChainEnabled;
    setIsSavingIssuanceApprovalChain(true);
    setIsIssuanceApprovalChainEnabled(nextValue);
    try {
      if (onToggleRequireIssuanceApprovalChain !== undefined) {
        const result = await onToggleRequireIssuanceApprovalChain(nextValue);
        if (result === false) {
          setIsIssuanceApprovalChainEnabled(previousValue);
        }
      }
    } catch {
      setIsIssuanceApprovalChainEnabled(previousValue);
    } finally {
      setIsSavingIssuanceApprovalChain(false);
    }
  };

  const requestToggleIssuanceApprovalChain = (nextValue: boolean) => {
    if (isSavingIssuanceApprovalChain) return;
    setPendingConfigConfirm({
      title: nextValue
        ? 'Enable Post-Payment Issuance Approval Chain'
        : 'Disable Post-Payment Issuance Approval Chain',
      description: nextValue
        ? 'Require Evaluator draft -> Chief of EOD review -> Regional Director approval before final release?'
        : 'Allow Evaluators to issue and print accountable forms directly in one step after payment?',
      changeSummary: `Issuance Approval Chain: ${isIssuanceApprovalChainEnabled ? 'ENABLED (MULTI-STEP)' : 'DISABLED (1-STEP)'} → ${nextValue ? 'ENABLED (MULTI-STEP)' : 'DISABLED (1-STEP)'}`,
      confirmLabel: 'Confirm & Save',
      variant: nextValue ? 'primary' : 'warning',
      onConfirm: async () => {
        await handleToggleIssuanceApprovalChain(nextValue);
      },
    });
  };

  const handleToggleReturnToEvaluatorAfterRd = async (nextValue: boolean) => {
    if (isSavingReturnToEvaluatorAfterRd) return;
    const previousValue = isReturnToEvaluatorAfterRdEnabled;
    setIsSavingReturnToEvaluatorAfterRd(true);
    setIsReturnToEvaluatorAfterRdEnabled(nextValue);
    try {
      if (onToggleReturnToEvaluatorAfterRdApproval !== undefined) {
        const result = await onToggleReturnToEvaluatorAfterRdApproval(nextValue);
        if (result === false) {
          setIsReturnToEvaluatorAfterRdEnabled(previousValue);
        }
      }
    } catch {
      setIsReturnToEvaluatorAfterRdEnabled(previousValue);
    } finally {
      setIsSavingReturnToEvaluatorAfterRd(false);
    }
  };

  const requestToggleReturnToEvaluatorAfterRd = (nextValue: boolean) => {
    if (isSavingReturnToEvaluatorAfterRd) return;
    setPendingConfigConfirm({
      title: 'Confirm Post-RD Release Handoff',
      description: nextValue
        ? 'Route RD-approved issuances back to the Evaluator for printing and final release?'
        : 'Allow the Regional Director to either return to the Evaluator or release directly upon approval?',
      changeSummary: `Post-RD Handoff: ${isReturnToEvaluatorAfterRdEnabled ? 'RETURN TO EVALUATOR' : 'ALLOW RD DIRECT RELEASE'} → ${nextValue ? 'RETURN TO EVALUATOR' : 'ALLOW RD DIRECT RELEASE'}`,
      confirmLabel: 'Confirm & Save',
      variant: 'primary',
      onConfirm: async () => {
        await handleToggleReturnToEvaluatorAfterRd(nextValue);
      },
    });
  };

  const requestToggleChargeDuplicateFee = (nextValue: boolean) => {
    if (isSavingDuplicateFeePolicy) return;
    setPendingConfigConfirm({
      title: 'Confirm Combined Renewal + Duplicate Fee Policy',
      description: nextValue
        ? 'Charge the statutory Duplicate Copy Fee (₱120.00) alongside Renewal fees on combined Renewal + Duplicate applications? (Consolidated 1× ₱30.00 DST always applies.)'
        : 'Waive the separate Duplicate Copy Fee (₱120.00) on combined Renewal + Duplicate applications so clients only submit a Notarized Affidavit of Loss alongside Renewal fees and 1× ₱30.00 DST?',
      changeSummary: `Combined Renewal + Duplicate Fee: ${isChargeDuplicateOnRenewalEnabled ? 'CHARGE ₱120' : 'WAIVED'} → ${nextValue ? 'CHARGE ₱120' : 'WAIVED'}`,
      confirmLabel: 'Confirm & Save',
      variant: nextValue ? 'primary' : 'warning',
      onConfirm: async () => {
        await handleToggleChargeDuplicateFee(nextValue);
      },
    });
  };

  const handleToggleCrossAccess = async (role: 'cashier' | 'accountant', nextValue: boolean) => {
    if (savingCrossAccessRole !== null) return;
    setSavingCrossAccessRole(role);
    if (role === 'cashier') {
      setIsCrossCashierEnabled(nextValue);
    } else {
      setIsCrossAccountantEnabled(nextValue);
    }
    try {
      if (onToggleCrossFieldOfficeAccess !== undefined) {
        await onToggleCrossFieldOfficeAccess(role, nextValue);
      }
    } finally {
      setSavingCrossAccessRole(null);
    }
  };

  const requestToggleCrossAccess = (role: 'cashier' | 'accountant', nextValue: boolean) => {
    if (savingCrossAccessRole !== null) return;
    const roleLabel = role === 'cashier' ? 'Cashiers' : 'Accountants';
    const currentEnabled = role === 'cashier' ? isCrossCashierEnabled : isCrossAccountantEnabled;
    setPendingConfigConfirm({
      title: `Confirm Cross-Field Office Access (${roleLabel})`,
      description: nextValue
        ? `Allow ${roleLabel} stationed in any Field Office to view and process transactions across all Field Offices in this regional tenant?`
        : `Restrict ${roleLabel} to only view and process transactions assigned to their own Field Office?`,
      changeSummary: `${roleLabel} Field Office Scope: ${currentEnabled ? 'ALL OFFICES' : 'OWN OFFICE'} → ${nextValue ? 'ALL OFFICES' : 'OWN OFFICE'}`,
      confirmLabel: 'Confirm & Save',
      variant: 'primary',
      onConfirm: async () => {
        await handleToggleCrossAccess(role, nextValue);
      },
    });
  };

  const requestToggleEmailNotifications = (nextValue: boolean) => {
    setPendingConfigConfirm({
      title: nextValue
        ? 'Enable Internal Officer Email Alerts'
        : 'Disable Internal Officer Email Alerts',
      description: nextValue
        ? 'Enable automated email notifications for regional internal officers (Evaluators, Legal, Accountants, Cashiers)?'
        : 'Disable automated email notifications for regional internal officers? Client email notifications will still be sent.',
      changeSummary: `Internal Officer Email Alerts: ${isEmailNotificationActive ? 'ACTIVE' : 'INACTIVE'} → ${nextValue ? 'ACTIVE' : 'INACTIVE'}`,
      confirmLabel: nextValue ? 'Enable Alerts' : 'Disable Alerts',
      variant: nextValue ? 'primary' : 'warning',
      onConfirm: async () => {
        setIsEmailNotificationActive(nextValue);
        if (onToggleInternalEmailNotifications !== undefined) {
          await onToggleInternalEmailNotifications(nextValue);
        }
      },
    });
  };

  const handleConfirmPendingConfig = async () => {
    if (pendingConfigConfirm === null || isConfirmingConfig) return;
    setIsConfirmingConfig(true);
    try {
      await pendingConfigConfirm.onConfirm();
    } finally {
      setIsConfirmingConfig(false);
      setPendingConfigConfirm(null);
    }
  };
  const [branchSearchQuery, setBranchSearchQuery] = useState('');
  const [selectedBranchFilter, setSelectedBranchFilter] = useState<'All' | 'Main Office' | 'Field Office'>('All');

  // Filter branch offices
  const filteredBranchOffices = useMemo(() => {
    return branchOffices.filter((b) => {
      if (selectedBranchFilter !== 'All' && b.type !== selectedBranchFilter) {
        return false;
      }
      if (branchSearchQuery.trim().length > 0) {
        const q = branchSearchQuery.toLowerCase().trim();
        const matchesName = b.name.toLowerCase().includes(q);
        const matchesCode = b.code.toLowerCase().includes(q);
        const matchesType = b.type.toLowerCase().includes(q);
        return matchesName || matchesCode || matchesType;
      }
      return true;
    });
  }, [branchOffices, branchSearchQuery, selectedBranchFilter]);

  const showDetails = mode === 'all' || mode === 'details';
  const showBranches = mode === 'all' || mode === 'branches';

  const [expandedSections, setExpandedSections] = useState<Record<RegionalConfigGroupKey, boolean>>({
    profile: false,
    workflow: false,
    access: false,
    notifications: false,
    signatories: false,
  });

  const availableSectionKeys = useMemo<RegionalConfigGroupKey[]>(() => {
    const keys: RegionalConfigGroupKey[] = ['profile', 'workflow', 'access', 'notifications'];
    if (onSaveReportSignatories !== undefined) {
      keys.push('signatories');
    }
    return keys;
  }, [onSaveReportSignatories]);

  const allSectionsExpanded = availableSectionKeys.every((key) => expandedSections[key]);
  const anySectionExpanded = availableSectionKeys.some((key) => expandedSections[key]);

  const toggleSection = (key: RegionalConfigGroupKey) => {
    setExpandedSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const setAllSectionsExpanded = (expanded: boolean) => {
    setExpandedSections({
      profile: expanded,
      workflow: expanded,
      access: expanded,
      notifications: expanded,
      signatories: expanded,
    });
  };

  const primaryConfigSummary = useMemo(() => {
    const primary = configs[0];
    if (primary === undefined) return 'Not Configured';
    if (typeof primary.rcCode === 'string' && primary.rcCode.trim().length > 0) {
      return `RC ${primary.rcCode.trim()}`;
    }
    if (typeof primary.tenantCode === 'string' && primary.tenantCode.trim().length > 0) {
      return primary.tenantCode.trim();
    }
    return `${configs.length} Configured`;
  }, [configs]);

  const configuredSignatoriesSummary = useMemo(() => {
    const modeShort =
      soaApprovalSignatoryMode === 'RegionalDirector'
        ? 'SOA: RD'
        : soaApprovalSignatoryMode === 'ChiefEod'
        ? 'SOA: Chief EOD'
        : 'SOA: Approver';

    if (reportSignatories === undefined) return { label: modeShort, configured: 0 };
    const names = [
      reportSignatories.commissionerName,
      reportSignatories.regionalDirectorName,
      reportSignatories.chiefEodName,
      reportSignatories.examProctorName,
      reportSignatories.regionalAccountantName,
      reportSignatories.collectingOfficerName,
      reportSignatories.misOfficerName,
    ];
    const configured = names.filter((n) => typeof n === 'string' && n.trim().length > 0).length;
    return {
      label: configured > 0 ? `${configured}/${names.length} Set • ${modeShort}` : modeShort,
      configured,
    };
  }, [reportSignatories, soaApprovalSignatoryMode]);

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <View style={[mode === 'all' ? styles.twoColumnContainer : styles.fullWidthContainer, isMobile && styles.twoColumnContainerMobile]}>
        {/* LEFT / FULL COLUMN: REGIONAL OFFICE DETAILS & SUPPORT CONTACTS */}
        {showDetails && (
          <View style={[mode === 'all' ? styles.leftDetailColumn : styles.fullWidthColumn, isMobile && styles.leftDetailColumnMobile]}>
          {/* Expand All / Collapse All Controls */}
          <View style={styles.accordionControlsBar}>
            <Pressable
              onPress={() => setAllSectionsExpanded(true)}
              disabled={allSectionsExpanded}
              style={({ pressed }) => [
                styles.accordionControlBtn,
                {
                  backgroundColor: isDark ? colors.neutral[900] : colors.cardBg,
                  borderColor: colors.border,
                  opacity: allSectionsExpanded ? 0.45 : pressed ? 0.8 : 1,
                },
                !allSectionsExpanded && Platform.select({ web: { cursor: 'pointer' } }),
              ]}
            >
              <Lucide name="chevron-down" size={14} color={colors.text} />
              <Text style={[styles.accordionControlText, { color: colors.text }]}>Expand All</Text>
            </Pressable>
            <Pressable
              onPress={() => setAllSectionsExpanded(false)}
              disabled={!anySectionExpanded}
              style={({ pressed }) => [
                styles.accordionControlBtn,
                {
                  backgroundColor: isDark ? colors.neutral[900] : colors.cardBg,
                  borderColor: colors.border,
                  opacity: !anySectionExpanded ? 0.45 : pressed ? 0.8 : 1,
                },
                anySectionExpanded && Platform.select({ web: { cursor: 'pointer' } }),
              ]}
            >
              <Lucide name="chevron-up" size={14} color={colors.text} />
              <Text style={[styles.accordionControlText, { color: colors.text }]}>Collapse All</Text>
            </Pressable>
          </View>

          {/* GROUP 1: REGIONAL OFFICE PROFILE & NUMBERING */}
          <CollapsibleConfigSection
            title="Regional Office Profile & Numbering"
            icon="home"
            summaryText={primaryConfigSummary}
            summaryTone={configs.length > 0 ? 'primary' : 'neutral'}
            isExpanded={expandedSections.profile}
            onToggle={() => toggleSection('profile')}
          >
            <View style={styles.gridContainer}>
              {configs.map((card) => {
                const iconName: IconName = isIconName(card.icon) ? card.icon : 'help-circle';
                return (
                  <View
                    key={card.id}
                    style={[
                      styles.card,
                      { backgroundColor: colors.cardBg, borderColor: colors.border },
                      SHADOWS.card,
                    ]}
                  >
                    <View style={styles.cardHeader}>
                      <View style={styles.cardTitleRow}>
                        <View
                          style={[
                            styles.cardIconBox,
                            { backgroundColor: isDark ? colors.neutral[800] : card.iconBg },
                          ]}
                        >
                          <Lucide
                            name={iconName}
                            size={18}
                            color={isDark ? colors.brand[500] : card.iconColor}
                          />
                        </View>
                        <View style={styles.cardHeaderTitles}>
                          <Text style={[styles.cardCategoryText, { color: colors.text }]}>{card.category}</Text>
                          <Text style={[styles.cardSubtitleText, { color: colors.textMuted }]}>{card.subtitle}</Text>
                        </View>
                      </View>

                      {/* Edit & Delete Action Buttons */}
                      <View style={styles.actionButtonsRow}>
                        <Pressable
                          style={({ pressed }) => [
                            styles.iconActionBtn,
                            { backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100] },
                            pressed && { opacity: 0.7 },
                            Platform.select({ web: { cursor: 'pointer' } }),
                          ]}
                          onPress={() => onEditConfig(card)}
                          accessibilityLabel={`Edit ${card.category}`}
                        >
                          <Lucide name="edit-2" size={14} color={colors.textMuted} />
                        </Pressable>
                        <Pressable
                          style={({ pressed }) => [
                            styles.iconActionBtn,
                            styles.iconDeleteBtn,
                            pressed && { opacity: 0.7 },
                            Platform.select({ web: { cursor: 'pointer' } }),
                          ]}
                          onPress={() => onDeleteConfig(card.id, card.category)}
                          accessibilityLabel={`Delete ${card.category}`}
                        >
                          <Lucide name="trash-2" size={14} color={COLORS.semantic.error} />
                        </Pressable>
                      </View>
                    </View>

                    {/* Card Main Info: Region Details + Description + Support Contact */}
                    <View style={styles.cardBody}>
                      <Text style={[styles.cardNameText, { color: colors.text }]}>{card.name}</Text>

                      {typeof card.description === 'string' && card.description.trim().length > 0 && (
                        <Text style={[styles.cardSubtitleText, { color: colors.textMuted }]}>
                          {card.description.trim()}
                        </Text>
                      )}

                      {/* Region Details Badges: Tenant Code, Region, & RC Code */}
                      <View style={[styles.codesRow, { flexWrap: 'wrap' }]}>
                        <View style={[styles.codeBadgePill, { backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100] }]}>
                          <Lucide name="shield" size={10} color={isDark ? colors.brand[500] : colors.brand.primary} />
                          <Text style={[styles.codeBadgeText, { color: isDark ? colors.brand[500] : colors.brand.primary }]}>
                            TENANT CODE: {card.tenantCode || card.officeCode || '—'}
                          </Text>
                        </View>

                        {typeof card.regionName === 'string' && card.regionName.trim().length > 0 && (
                          <View style={[styles.codeBadgePill, { backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100] }]}>
                            <Lucide name="map-pin" size={10} color={colors.textMuted} />
                            <Text style={[styles.codeBadgeText, { color: colors.textMuted }]}>
                              REGION: {card.regionName}
                            </Text>
                          </View>
                        )}

                        <View style={[styles.codeBadgePill, { backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100] }]}>
                          <Lucide name="layers" size={10} color={colors.textMuted} />
                          <Text style={[styles.codeBadgeText, { color: colors.textMuted }]}>
                            RC CODE: {card.rcCode || '—'}
                          </Text>
                        </View>
                      </View>

                      {/* Series & Regional Numbering Badges: RC SOA, RC OP, Fund Cluster, MFO/PAP */}
                      <View style={styles.codesRow}>
                        <View style={[styles.codeBadgePill, { backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100] }]}>
                          <Lucide name="file-text" size={10} color={isDark ? colors.brand[500] : colors.brand.primary} />
                          <Text style={[styles.codeBadgeText, { color: isDark ? colors.brand[500] : colors.brand.primary }]}>
                            RC SOA: {card.rcCodeSoa || '—'}
                          </Text>
                        </View>

                        <View style={[styles.codeBadgePill, { backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100] }]}>
                          <Lucide name="credit-card" size={10} color={isDark ? colors.brand[500] : colors.brand.primary} />
                          <Text style={[styles.codeBadgeText, { color: isDark ? colors.brand[500] : colors.brand.primary }]}>
                            RC OP: {card.rcCodeOp || '—'}
                          </Text>
                        </View>

                        <View style={[styles.codeBadgePill, { backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100] }]}>
                          <Lucide name="database" size={10} color={colors.textMuted} />
                          <Text style={[styles.codeBadgeText, { color: colors.textMuted }]}>
                            FUND: {card.fundCluster || '—'}
                          </Text>
                        </View>

                        <View style={[styles.codeBadgePill, { backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100] }]}>
                          <Lucide name="hash" size={10} color={colors.textMuted} />
                          <Text style={[styles.codeBadgeText, { color: colors.textMuted }]}>
                            MFO/PAP: {card.mfoPapCode || '—'}
                          </Text>
                        </View>

                        <View style={[styles.codeBadgePill, { backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100] }]}>
                          <Lucide name="edit-3" size={10} color={card.allowManualSoaNumber ? COLORS.semantic.success : colors.textMuted} />
                          <Text style={[styles.codeBadgeText, { color: card.allowManualSoaNumber ? COLORS.semantic.success : colors.textMuted }]}>
                            SOA #: {card.allowManualSoaNumber ? 'MANUAL + EDIT' : 'AUTO'}
                          </Text>
                        </View>

                        <View style={[styles.codeBadgePill, { backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100] }]}>
                          <Lucide name="edit-3" size={10} color={card.allowManualOpNumber ? COLORS.semantic.success : colors.textMuted} />
                          <Text style={[styles.codeBadgeText, { color: card.allowManualOpNumber ? COLORS.semantic.success : colors.textMuted }]}>
                            OP #: {card.allowManualOpNumber ? 'MANUAL + EDIT' : 'AUTO'}
                          </Text>
                        </View>
                      </View>

                      {/* Routing Preference Badge */}
                      <View style={[styles.routingRow, { backgroundColor: isDark ? colors.neutral[800] : colors.brand.light, borderColor: colors.border }]}>
                        <Lucide name="arrow-right-circle" size={12} color={isDark ? colors.brand[400] : colors.brand.primary} />
                        <Text style={[styles.routingText, { color: colors.text }]}>
                          Requests &amp; Complaints Routing:{' '}
                          <Text style={{ fontWeight: '700', color: isDark ? colors.brand[400] : colors.brand.primary }}>
                            {card.requestAndComplaintRouting === 'DirectToEvaluator' ? 'Direct to Evaluators' : 'Direct to Legal'}
                          </Text>
                        </Text>
                      </View>

                      {/* Commissioner Name */}
                      <View style={styles.commissionerRow}>
                        <Lucide name="user-check" size={13} color={colors.textMuted} />
                        <Text style={[styles.commissionerText, { color: colors.text }]}>
                          {(reportSignatories?.commissionerName?.trim() || card.commissionerName?.trim() || 'Not configured')}{' '}
                          <Text style={{ color: colors.textMuted, fontSize: 11 }}>
                            ({reportSignatories?.commissionerTitle?.trim() || 'NTC Commissioner'})
                          </Text>
                        </Text>
                      </View>

                      {/* Support Contact Fields */}
                      <View style={[styles.supportContactBox, { backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50], borderColor: colors.border }]}>
                        <Text style={[styles.supportTitle, { color: colors.textMuted }]}>SUPPORT CONTACT DETAILS</Text>
                        <View style={styles.supportLine}>
                          <Lucide name="mail" size={12} color={isDark ? colors.brand[500] : colors.brand.primary} />
                          <Text style={[styles.supportValue, { color: colors.text }]}>{card.supportEmail || 'Not configured'}</Text>
                        </View>
                        <View style={styles.supportLine}>
                          <Lucide name="phone" size={12} color={isDark ? colors.brand[500] : colors.brand.primary} />
                          <Text style={[styles.supportValue, { color: colors.text }]}>{card.supportPhone || 'Not configured'}</Text>
                        </View>
                      </View>
                    </View>

                    {/* Optional Status Badge at bottom left */}
                    {card.badge !== undefined && card.badge !== null && (
                      <View style={styles.cardFooter}>
                        <View
                          style={[
                            styles.badge,
                            { backgroundColor: isDark ? colors.neutral[800] : colors.brand.light },
                          ]}
                        >
                          <Text
                            style={[
                              styles.badgeText,
                              { color: isDark ? colors.brand[500] : colors.brand.primary },
                            ]}
                          >
                            {card.badge.text}
                          </Text>
                        </View>
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
          </CollapsibleConfigSection>

          {/* GROUP 2: APPLICATION & WORKFLOW POLICIES */}
          <CollapsibleConfigSection
            title="Application & Workflow Policies"
            icon="sliders"
            summaryText={`Feedback: ${isFeedbackGateEnabled ? 'Required' : 'Optional'}`}
            summaryTone={isFeedbackGateEnabled ? 'success' : 'neutral'}
            badgeText={isEndorsementRolesDirty ? 'Unsaved' : undefined}
            isExpanded={expandedSections.workflow}
            onToggle={() => toggleSection('workflow')}
          >
            {/* 1f. Allow Combination Applications (Region-Level Policy — Disabled by Default) */}
            <View
              style={[
                styles.notificationBanner,
                {
                  backgroundColor: isDark ? colors.neutral[900] : colors.cardBg,
                  borderColor: colors.border,
                },
                SHADOWS.card,
              ]}
            >
              <View style={styles.bannerLeft}>
                <View
                  style={[
                    styles.bannerIconWrapper,
                    {
                      backgroundColor: isAllowCombinationApplicationsEnabled
                        ? (isDark ? 'rgba(16, 185, 129, 0.14)' : '#ECFDF5')
                        : (isDark ? 'rgba(100, 116, 139, 0.18)' : '#F1F5F9'),
                    },
                  ]}
                >
                  <Lucide
                    name="layers"
                    size={20}
                    color={isAllowCombinationApplicationsEnabled ? '#059669' : colors.textMuted}
                  />
                </View>
                <View style={styles.bannerTextWrapper}>
                  <Text style={[styles.bannerTitle, { color: colors.text }]}>
                    Allow Combination Applications (Single Unified Form)
                  </Text>
                  <Text style={[styles.bannerDescription, { color: colors.textMuted }]}>
                    Allow clients to combine eligible actions (e.g., Renewal + Modification or Duplicate) in one application form.
                  </Text>
                </View>
              </View>

              <Pressable
                onPress={() => {
                  requestToggleAllowCombinationApplications(!isAllowCombinationApplicationsEnabled);
                }}
                disabled={isSavingCombinationPolicy}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  paddingHorizontal: 12,
                  paddingVertical: 7,
                  borderRadius: 12,
                  backgroundColor: isAllowCombinationApplicationsEnabled
                    ? (isDark ? 'rgba(16, 185, 129, 0.18)' : '#ECFDF5')
                    : (isDark ? 'rgba(100, 116, 139, 0.18)' : '#F1F5F9'),
                  borderWidth: 1,
                  borderColor: isAllowCombinationApplicationsEnabled ? '#10B981' : colors.border,
                  opacity: isSavingCombinationPolicy ? 0.6 : 1,
                }}
              >
                <Text
                  style={[
                    styles.statusText,
                    {
                      color: isAllowCombinationApplicationsEnabled ? '#047857' : colors.textMuted,
                    },
                  ]}
                >
                  {isAllowCombinationApplicationsEnabled ? 'ENABLED' : 'SEPARATE FORMS'}
                </Text>
                <View
                  style={{
                    width: 48,
                    height: 26,
                    borderRadius: 13,
                    padding: 3,
                    backgroundColor: isAllowCombinationApplicationsEnabled ? '#10B981' : colors.neutral[400],
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: isAllowCombinationApplicationsEnabled ? 'flex-end' : 'flex-start',
                  }}
                >
                  <View
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: 10,
                      backgroundColor: COLORS.neutral.white,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Lucide
                      name={isAllowCombinationApplicationsEnabled ? 'check' : 'x'}
                      size={11}
                      color={isAllowCombinationApplicationsEnabled ? '#059669' : colors.neutral[500]}
                    />
                  </View>
                </View>
              </Pressable>
            </View>

            {/* 1f-b. Offer Applications for Assessment on Client Portal (default enabled) */}
            <View
              style={[
                styles.notificationBanner,
                {
                  backgroundColor: isDark ? colors.neutral[900] : colors.cardBg,
                  borderColor: colors.border,
                },
                SHADOWS.card,
              ]}
            >
              <View style={styles.bannerLeft}>
                <View
                  style={[
                    styles.bannerIconWrapper,
                    {
                      backgroundColor: isAllowAssessmentApplicationsEnabled
                        ? (isDark ? 'rgba(124, 58, 237, 0.16)' : '#F5F3FF')
                        : (isDark ? 'rgba(100, 116, 139, 0.18)' : '#F1F5F9'),
                    },
                  ]}
                >
                  <Lucide
                    name="search"
                    size={20}
                    color={isAllowAssessmentApplicationsEnabled ? '#7C3AED' : colors.textMuted}
                  />
                </View>
                <View style={styles.bannerTextWrapper}>
                  <Text style={[styles.bannerTitle, { color: colors.text }]}>
                    Offer Applications for Assessment on Client Portal
                  </Text>
                  <Text style={[styles.bannerDescription, { color: colors.textMuted }]}>
                    Allow clients to file preliminary &quot;For Assessment Only&quot; applications before formal processing.
                  </Text>
                </View>
              </View>

              <Pressable
                onPress={() => {
                  requestToggleAllowAssessmentApplications(!isAllowAssessmentApplicationsEnabled);
                }}
                disabled={isSavingAssessmentPolicy}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  paddingHorizontal: 12,
                  paddingVertical: 7,
                  borderRadius: 12,
                  backgroundColor: isAllowAssessmentApplicationsEnabled
                    ? (isDark ? 'rgba(124, 58, 237, 0.18)' : '#F5F3FF')
                    : (isDark ? 'rgba(100, 116, 139, 0.18)' : '#F1F5F9'),
                  borderWidth: 1,
                  borderColor: isAllowAssessmentApplicationsEnabled ? '#8B5CF6' : colors.border,
                  opacity: isSavingAssessmentPolicy ? 0.6 : 1,
                }}
              >
                <Text
                  style={[
                    styles.statusText,
                    {
                      color: isAllowAssessmentApplicationsEnabled ? '#6D28D9' : colors.textMuted,
                    },
                  ]}
                >
                  {isAllowAssessmentApplicationsEnabled ? 'ENABLED' : 'DISABLED'}
                </Text>
                <View
                  style={{
                    width: 48,
                    height: 26,
                    borderRadius: 13,
                    padding: 3,
                    backgroundColor: isAllowAssessmentApplicationsEnabled ? '#7C3AED' : colors.neutral[400],
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: isAllowAssessmentApplicationsEnabled ? 'flex-end' : 'flex-start',
                  }}
                >
                  <View
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: 10,
                      backgroundColor: COLORS.neutral.white,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Lucide
                      name={isAllowAssessmentApplicationsEnabled ? 'check' : 'x'}
                      size={11}
                      color={isAllowAssessmentApplicationsEnabled ? '#7C3AED' : colors.neutral[500]}
                    />
                  </View>
                </View>
              </Pressable>
            </View>

            {/* 1g. Combined Renewal + Duplicate Fee Assessment Policy (only shown when Combination Applications are enabled) */}
            {isAllowCombinationApplicationsEnabled && (
              <View
                style={[
                  styles.notificationBanner,
                  {
                    backgroundColor: isDark ? colors.neutral[900] : colors.cardBg,
                    borderColor: colors.border,
                  },
                  SHADOWS.card,
                ]}
              >
                <View style={styles.bannerLeft}>
                  <View
                    style={[
                      styles.bannerIconWrapper,
                      {
                        backgroundColor: isChargeDuplicateOnRenewalEnabled
                          ? (isDark ? 'rgba(79, 70, 229, 0.14)' : '#EEF2FF')
                          : (isDark ? 'rgba(16, 185, 129, 0.14)' : '#ECFDF5'),
                      },
                    ]}
                  >
                    <Lucide
                      name="layers"
                      size={20}
                      color={isChargeDuplicateOnRenewalEnabled ? (isDark ? colors.brand[400] : colors.brand.primary) : '#059669'}
                    />
                  </View>
                  <View style={styles.bannerTextWrapper}>
                    <Text style={[styles.bannerTitle, { color: colors.text }]}>
                      Charge Duplicate Fee on Combined Renewal + Duplicate
                    </Text>
                    <Text style={[styles.bannerDescription, { color: colors.textMuted }]}>
                      Include the ₱120.00 Duplicate Copy Fee on combined Renewal + Duplicate filings.
                    </Text>
                  </View>
                </View>

                <Pressable
                  onPress={() => {
                    requestToggleChargeDuplicateFee(!isChargeDuplicateOnRenewalEnabled);
                  }}
                  disabled={isSavingDuplicateFeePolicy}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10,
                    paddingHorizontal: 12,
                    paddingVertical: 7,
                    borderRadius: 12,
                    backgroundColor: isChargeDuplicateOnRenewalEnabled
                      ? (isDark ? 'rgba(79, 70, 229, 0.18)' : '#EEF2FF')
                      : (isDark ? 'rgba(16, 185, 129, 0.18)' : '#ECFDF5'),
                    borderWidth: 1,
                    borderColor: isChargeDuplicateOnRenewalEnabled
                      ? (isDark ? colors.brand[500] : colors.brand.primary)
                      : '#10B981',
                    opacity: isSavingDuplicateFeePolicy ? 0.6 : 1,
                  }}
                >
                  <Text
                    style={[
                      styles.statusText,
                      {
                        color: isChargeDuplicateOnRenewalEnabled
                          ? (isDark ? colors.brand[400] : colors.brand.primary)
                          : '#047857',
                      },
                    ]}
                  >
                    {isChargeDuplicateOnRenewalEnabled ? 'CHARGE ₱120' : 'WAIVED'}
                  </Text>
                  <View
                    style={{
                      width: 48,
                      height: 26,
                      borderRadius: 13,
                      padding: 3,
                      backgroundColor: isChargeDuplicateOnRenewalEnabled ? COLORS.brand.indigo : '#10B981',
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: isChargeDuplicateOnRenewalEnabled ? 'flex-end' : 'flex-start',
                    }}
                  >
                    <View
                      style={{
                        width: 20,
                        height: 20,
                        borderRadius: 10,
                        backgroundColor: COLORS.neutral.white,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Lucide
                        name={isChargeDuplicateOnRenewalEnabled ? 'check' : 'minus'}
                        size={11}
                        color={isChargeDuplicateOnRenewalEnabled ? COLORS.brand.indigo : '#059669'}
                      />
                    </View>
                  </View>
                </Pressable>
              </View>
            )}

            {/* 1h. Post-Payment Issuance Approval Chain (Evaluator -> Chief -> RD -> Release) */}
            <View
              style={[
                styles.notificationBanner,
                {
                  backgroundColor: isDark ? colors.neutral[900] : colors.cardBg,
                  borderColor: colors.border,
                  flexDirection: isMobile ? 'column' : 'row',
                  alignItems: isMobile ? 'flex-start' : 'center',
                  justifyContent: 'space-between',
                  gap: SPACING[12],
                },
                SHADOWS.card,
              ]}
            >
              <View style={styles.bannerLeft}>
                <View
                  style={[
                    styles.bannerIconWrapper,
                    {
                      backgroundColor: isIssuanceApprovalChainEnabled
                        ? (isDark ? 'rgba(37, 99, 235, 0.16)' : '#EFF6FF')
                        : (isDark ? 'rgba(100, 116, 139, 0.14)' : '#F1F5F9'),
                    },
                  ]}
                >
                  <Lucide
                    name="git-branch"
                    size={20}
                    color={isIssuanceApprovalChainEnabled ? '#2563EB' : colors.textMuted}
                  />
                </View>
                <View style={styles.bannerTextWrapper}>
                  <Text style={[styles.bannerTitle, { color: colors.text }]}>
                    Post-Payment Issuance Approval Chain
                  </Text>
                  <Text style={[styles.bannerDescription, { color: colors.textMuted }]}>
                    Route paid applications through Evaluator draft, Chief of EOD, and Regional Director before release.
                  </Text>
                </View>
              </View>

              <Pressable
                onPress={() => {
                  requestToggleIssuanceApprovalChain(!isIssuanceApprovalChainEnabled);
                }}
                disabled={isSavingIssuanceApprovalChain}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  paddingHorizontal: 12,
                  paddingVertical: 7,
                  borderRadius: 12,
                  backgroundColor: isIssuanceApprovalChainEnabled
                    ? (isDark ? 'rgba(37, 99, 235, 0.18)' : '#EFF6FF')
                    : (isDark ? 'rgba(100, 116, 139, 0.18)' : '#F1F5F9'),
                  borderWidth: 1,
                  borderColor: isIssuanceApprovalChainEnabled ? '#3B82F6' : colors.border,
                  opacity: isSavingIssuanceApprovalChain ? 0.6 : 1,
                }}
              >
                <Text
                  style={[
                    styles.statusText,
                    {
                      color: isIssuanceApprovalChainEnabled ? '#1D4ED8' : colors.textMuted,
                    },
                  ]}
                >
                  {isIssuanceApprovalChainEnabled ? 'ENABLED' : 'DISABLED'}
                </Text>
                <View
                  style={{
                    width: 48,
                    height: 26,
                    borderRadius: 13,
                    padding: 3,
                    backgroundColor: isIssuanceApprovalChainEnabled ? '#2563EB' : colors.neutral[400],
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: isIssuanceApprovalChainEnabled ? 'flex-end' : 'flex-start',
                  }}
                >
                  <View
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: 10,
                      backgroundColor: COLORS.neutral.white,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Lucide
                      name={isIssuanceApprovalChainEnabled ? 'check' : 'x'}
                      size={11}
                      color={isIssuanceApprovalChainEnabled ? '#2563EB' : colors.neutral[500]}
                    />
                  </View>
                </View>
              </Pressable>
            </View>

            {/* 1i. Nested Post-RD Handoff Mode (shown only when Issuance Approval Chain is enabled) */}
            {isIssuanceApprovalChainEnabled && (
              <View
                style={[
                  styles.notificationBanner,
                  {
                    backgroundColor: isDark ? colors.neutral[900] : colors.cardBg,
                    borderColor: colors.border,
                    flexDirection: isMobile ? 'column' : 'row',
                    alignItems: isMobile ? 'flex-start' : 'center',
                    justifyContent: 'space-between',
                    gap: SPACING[12],
                  },
                  SHADOWS.card,
                ]}
              >
                <View style={styles.bannerLeft}>
                  <View
                    style={[
                      styles.bannerIconWrapper,
                      {
                        backgroundColor: isReturnToEvaluatorAfterRdEnabled
                          ? (isDark ? 'rgba(16, 185, 129, 0.14)' : '#ECFDF5')
                          : (isDark ? 'rgba(79, 70, 229, 0.14)' : '#EEF2FF'),
                      },
                    ]}
                  >
                    <Lucide
                      name="printer"
                      size={20}
                      color={isReturnToEvaluatorAfterRdEnabled ? '#059669' : colors.brand.primary}
                    />
                  </View>
                  <View style={styles.bannerTextWrapper}>
                    <Text style={[styles.bannerTitle, { color: colors.text }]}>
                      Return to Evaluator After RD Approval
                    </Text>
                    <Text style={[styles.bannerDescription, { color: colors.textMuted }]}>
                      Send RD-approved documents back to the Evaluator for printing and final release.
                    </Text>
                  </View>
                </View>

                <Pressable
                  onPress={() => {
                    requestToggleReturnToEvaluatorAfterRd(!isReturnToEvaluatorAfterRdEnabled);
                  }}
                  disabled={isSavingReturnToEvaluatorAfterRd}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10,
                    paddingHorizontal: 12,
                    paddingVertical: 7,
                    borderRadius: 12,
                    backgroundColor: isReturnToEvaluatorAfterRdEnabled
                      ? (isDark ? 'rgba(16, 185, 129, 0.18)' : '#ECFDF5')
                      : (isDark ? 'rgba(79, 70, 229, 0.18)' : '#EEF2FF'),
                    borderWidth: 1,
                    borderColor: isReturnToEvaluatorAfterRdEnabled ? '#10B981' : colors.brand.primary,
                    opacity: isSavingReturnToEvaluatorAfterRd ? 0.6 : 1,
                  }}
                >
                  <Text
                    style={[
                      styles.statusText,
                      {
                        color: isReturnToEvaluatorAfterRdEnabled ? '#047857' : colors.brand.primary,
                      },
                    ]}
                  >
                    {isReturnToEvaluatorAfterRdEnabled ? 'EVALUATOR PRINTS' : 'RD MAY RELEASE'}
                  </Text>
                  <View
                    style={{
                      width: 48,
                      height: 26,
                      borderRadius: 13,
                      padding: 3,
                      backgroundColor: isReturnToEvaluatorAfterRdEnabled ? '#10B981' : COLORS.brand.indigo,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: isReturnToEvaluatorAfterRdEnabled ? 'flex-end' : 'flex-start',
                    }}
                  >
                    <View
                      style={{
                        width: 20,
                        height: 20,
                        borderRadius: 10,
                        backgroundColor: COLORS.neutral.white,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Lucide
                        name={isReturnToEvaluatorAfterRdEnabled ? 'check' : 'minus'}
                        size={11}
                        color={isReturnToEvaluatorAfterRdEnabled ? '#059669' : COLORS.brand.indigo}
                      />
                    </View>
                  </View>
                </Pressable>
              </View>
            )}

            {/* 1c. Pre-Release NTC Client Satisfaction Measurement (CSM) Feedback Gate */}
            <View
              style={[
                styles.notificationBanner,
                {
                  backgroundColor: isDark ? colors.neutral[900] : colors.cardBg,
                  borderColor: colors.border,
                  flexDirection: isMobile ? 'column' : 'row',
                  alignItems: isMobile ? 'flex-start' : 'center',
                  justifyContent: 'space-between',
                  gap: SPACING[12],
                },
                SHADOWS.card,
              ]}
            >
              <View style={[styles.bannerLeft, { flex: 1 }]}>
                <View
                  style={[
                    styles.bannerIconWrapper,
                    {
                      backgroundColor: isDark ? 'rgba(16, 185, 129, 0.14)' : '#ECFDF5',
                    },
                  ]}
                >
                  <Lucide name="clipboard" size={20} color="#059669" />
                </View>
                <View style={styles.bannerTextWrapper}>
                  <Text style={[styles.bannerTitle, { color: colors.text }]}>
                    Pre-Release NTC Client Satisfaction Feedback (RA 11032 CSM)
                  </Text>
                  <Text style={[styles.bannerDescription, { color: colors.textMuted }]}>
                    Require applicants to submit the ARTA CSM feedback form before releasing accountable forms.
                  </Text>
                </View>
              </View>

              <Pressable
                onPress={() => {
                  requestToggleFeedbackGate(!isFeedbackGateEnabled);
                }}
                disabled={isSavingFeedbackGate}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  paddingHorizontal: 12,
                  paddingVertical: 7,
                  borderRadius: 12,
                  backgroundColor: isFeedbackGateEnabled
                    ? (isDark ? 'rgba(16, 185, 129, 0.18)' : '#ECFDF5')
                    : (isDark ? colors.neutral[900] : COLORS.neutral[100]),
                  borderWidth: 1,
                  borderColor: isFeedbackGateEnabled ? '#10B981' : colors.border,
                  opacity: isSavingFeedbackGate ? 0.6 : 1,
                }}
              >
                <Text
                  style={[
                    styles.statusText,
                    {
                      color: isFeedbackGateEnabled ? '#059669' : colors.textMuted,
                    },
                  ]}
                >
                  {isFeedbackGateEnabled ? 'REQUIRED' : 'OPTIONAL'}
                </Text>
                <View
                  style={{
                    width: 48,
                    height: 26,
                    borderRadius: 13,
                    padding: 3,
                    backgroundColor: isFeedbackGateEnabled ? '#10B981' : '#CBD5E1',
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: isFeedbackGateEnabled ? 'flex-end' : 'flex-start',
                  }}
                >
                  <View
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: 10,
                      backgroundColor: COLORS.neutral.white,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Lucide
                      name={isFeedbackGateEnabled ? 'check' : 'x'}
                      size={11}
                      color={isFeedbackGateEnabled ? '#10B981' : COLORS.neutral[400]}
                    />
                  </View>
                </View>
              </Pressable>
            </View>

            {/* 1e. Endorsement-Only Evaluation Roles */}
            <View
              style={[
                styles.notificationBanner,
                {
                  flexDirection: 'column',
                  alignItems: 'stretch',
                  gap: SPACING[12],
                  backgroundColor: isDark ? colors.neutral[900] : colors.cardBg,
                  borderColor: colors.border,
                },
                SHADOWS.card,
              ]}
            >
              <View
                style={{
                  flexDirection: isMobile ? 'column' : 'row',
                  alignItems: isMobile ? 'flex-start' : 'center',
                  justifyContent: 'space-between',
                  gap: SPACING[12],
                }}
              >
                <View style={[styles.bannerLeft, { flex: 1 }]}>
                  <View
                    style={[
                      styles.bannerIconWrapper,
                      { backgroundColor: isDark ? 'rgba(79, 70, 229, 0.14)' : '#EEF2FF' },
                    ]}
                  >
                    <Lucide name="user-check" size={20} color={isDark ? colors.brand[400] : colors.brand.primary} />
                  </View>
                  <View style={styles.bannerTextWrapper}>
                    <Text style={[styles.bannerTitle, { color: colors.text }]}>
                      Endorsement-Only Evaluation Roles
                    </Text>
                    <Text style={[styles.bannerDescription, { color: colors.textMuted }]}>
                      Selected roles can only evaluate applications endorsed to them instead of self-taking.
                    </Text>
                  </View>
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING[8], flexWrap: 'wrap' }}>
                  {!isDefaultEndorsementSelection && (
                    <Pressable
                      onPress={requestResetEndorsementOnlyRoles}
                      disabled={isSavingEndorsementRoles}
                      style={({ pressed }) => [
                        {
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 6,
                          paddingHorizontal: 10,
                          paddingVertical: 7,
                          borderRadius: RADIUS.sm,
                          borderWidth: 1,
                          borderColor: colors.border,
                          backgroundColor: isDark ? colors.neutral[800] : colors.neutral[50],
                          opacity: isSavingEndorsementRoles ? 0.6 : pressed ? 0.8 : 1,
                        },
                        Platform.select({ web: { cursor: 'pointer' } }),
                      ]}
                    >
                      <Lucide name="rotate-ccw" size={12} color={colors.textMuted} />
                      <Text
                        style={{
                          fontFamily: TYPOGRAPHY.fonts.primary,
                          fontSize: 11,
                          fontWeight: TYPOGRAPHY.weights.semibold,
                          color: colors.textMuted,
                        }}
                      >
                        Reset Default
                      </Text>
                    </Pressable>
                  )}

                  {isEndorsementRolesDirty && (
                    <>
                      <Pressable
                        onPress={() => setSelectedEndorsementOnlyRoles([...baselineEndorsementOnlyRoles])}
                        disabled={isSavingEndorsementRoles}
                        style={({ pressed }) => [
                          {
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 6,
                            paddingHorizontal: 10,
                            paddingVertical: 7,
                            borderRadius: RADIUS.sm,
                            borderWidth: 1,
                            borderColor: colors.border,
                            backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100],
                            opacity: isSavingEndorsementRoles ? 0.6 : pressed ? 0.8 : 1,
                          },
                          Platform.select({ web: { cursor: 'pointer' } }),
                        ]}
                      >
                        <Text
                          style={{
                            fontFamily: TYPOGRAPHY.fonts.primary,
                            fontSize: 11,
                            fontWeight: TYPOGRAPHY.weights.semibold,
                            color: colors.text,
                          }}
                        >
                          Cancel
                        </Text>
                      </Pressable>

                      <Pressable
                        onPress={requestSaveEndorsementOnlyRoles}
                        disabled={isSavingEndorsementRoles}
                        style={({ pressed }) => [
                          {
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 6,
                            paddingHorizontal: 12,
                            paddingVertical: 7,
                            borderRadius: RADIUS.sm,
                            backgroundColor: isDark ? colors.brand[600] : colors.brand.primary,
                            opacity: isSavingEndorsementRoles ? 0.6 : pressed ? 0.85 : 1,
                          },
                          Platform.select({ web: { cursor: 'pointer' } }),
                        ]}
                      >
                        <Lucide name="save" size={12} color={COLORS.neutral.white} />
                        <Text
                          style={{
                            fontFamily: TYPOGRAPHY.fonts.primary,
                            fontSize: 11,
                            fontWeight: TYPOGRAPHY.weights.bold,
                            color: COLORS.neutral.white,
                          }}
                        >
                          {isSavingEndorsementRoles ? 'Saving...' : 'Save Changes'}
                        </Text>
                      </Pressable>
                    </>
                  )}
                </View>
              </View>

              {isLoadingTenantRoles ? (
                <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, color: colors.textMuted }}>
                  Loading available roles...
                </Text>
              ) : isTenantRolesError ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING[8] }}>
                  <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, color: colors.semantic.error }}>
                    Unable to load roles for this office.
                  </Text>
                  <Pressable
                    onPress={refetchTenantRoles}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 5,
                      borderRadius: RADIUS.sm,
                      borderWidth: 1,
                      borderColor: colors.border,
                    }}
                  >
                    <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11, fontWeight: TYPOGRAPHY.weights.semibold, color: colors.text }}>
                      Retry
                    </Text>
                  </Pressable>
                </View>
              ) : endorsementRoleOptions.length === 0 ? (
                <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, color: colors.textMuted }}>
                  No eligible roles found for this regional office.
                </Text>
              ) : (
                (() => {
                  const standardOptions = endorsementRoleOptions.filter((opt) => opt.scope === 'standard');
                  const tenantOptions = endorsementRoleOptions.filter((opt) => opt.scope === 'tenant');
                  const renderRoleChip = (option: EndorsementRoleOption) => {
                    const isSelected = normalizedSelectedEndorsementRoles.has(option.token);
                    return (
                      <Pressable
                        key={option.id || option.token}
                        onPress={() => {
                          handleToggleEndorsementOnlyRoleDraft(option.token);
                        }}
                        disabled={isSavingEndorsementRoles}
                        style={({ pressed }) => [
                          {
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 8,
                            paddingHorizontal: 12,
                            paddingVertical: 8,
                            borderRadius: RADIUS.button,
                            borderWidth: 1,
                            borderColor: isSelected
                              ? (isDark ? colors.brand[500] : colors.brand.primary)
                              : colors.border,
                            backgroundColor: isSelected
                              ? (isDark ? 'rgba(79, 70, 229, 0.18)' : '#EEF2FF')
                              : (isDark ? colors.neutral[800] : colors.neutral[50]),
                            opacity: isSavingEndorsementRoles ? 0.6 : pressed ? 0.85 : 1,
                          },
                          Platform.select({ web: { cursor: 'pointer' } }),
                        ]}
                      >
                        <View
                          style={{
                            width: 16,
                            height: 16,
                            borderRadius: 4,
                            borderWidth: 1.5,
                            borderColor: isSelected
                              ? (isDark ? colors.brand[400] : colors.brand.primary)
                              : colors.border,
                            backgroundColor: isSelected
                              ? (isDark ? colors.brand[500] : colors.brand.primary)
                              : 'transparent',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {isSelected && <Lucide name="check" size={10} color={COLORS.neutral.white} />}
                        </View>
                        <Text
                          style={{
                            fontFamily: TYPOGRAPHY.fonts.primary,
                            fontSize: 12,
                            fontWeight: isSelected ? TYPOGRAPHY.weights.semibold : TYPOGRAPHY.weights.medium,
                            color: isSelected
                              ? (isDark ? colors.brand[300] : colors.brand.primary)
                              : colors.text,
                          }}
                        >
                          {option.label}
                        </Text>
                      </Pressable>
                    );
                  };

                  return (
                    <View style={{ gap: SPACING[10] }}>
                      {standardOptions.length > 0 && (
                        <View style={{ gap: 6 }}>
                          {tenantOptions.length > 0 && (
                            <Text
                              style={{
                                fontFamily: TYPOGRAPHY.fonts.primary,
                                fontSize: 11,
                                fontWeight: TYPOGRAPHY.weights.semibold,
                                color: colors.textMuted,
                              }}
                            >
                              Standard Roles
                            </Text>
                          )}
                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACING[8] }}>
                            {standardOptions.map(renderRoleChip)}
                          </View>
                        </View>
                      )}
                      {tenantOptions.length > 0 && (
                        <View style={{ gap: 6 }}>
                          <Text
                            style={{
                              fontFamily: TYPOGRAPHY.fonts.primary,
                              fontSize: 11,
                              fontWeight: TYPOGRAPHY.weights.semibold,
                              color: colors.textMuted,
                            }}
                          >
                            Tenant Roles
                          </Text>
                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACING[8] }}>
                            {tenantOptions.map(renderRoleChip)}
                          </View>
                        </View>
                      )}
                    </View>
                  );
                })()
              )}
            </View>
          </CollapsibleConfigSection>

          {/* GROUP 3: ACCESS & PRIVACY CONTROLS */}
          <CollapsibleConfigSection
            title="Access & Privacy Controls"
            icon="shield"
            summaryText={`Admin Access: ${isSystemAdminDataVisible ? 'Allowed' : 'Restricted'}`}
            summaryTone={isSystemAdminDataVisible ? 'primary' : 'warning'}
            isExpanded={expandedSections.access}
            onToggle={() => toggleSection('access')}
          >
            {/* 1b. Cross-Field Office Cashier & Accountant Access Card */}
            <View
              style={[
                styles.notificationBanner,
                {
                  flexDirection: 'column',
                  alignItems: 'stretch',
                  gap: SPACING[12],
                  backgroundColor: isDark ? colors.neutral[900] : colors.cardBg,
                  borderColor: colors.border,
                },
              ]}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING[12] }}>
                <View
                  style={[
                    styles.bannerIconWrapper,
                    { backgroundColor: isDark ? colors.neutral[800] : '#EEF2FF' },
                  ]}
                >
                  <Lucide name="briefcase" size={20} color={isDark ? colors.brand[400] : colors.brand.primary} />
                </View>
                <View style={styles.bannerTextWrapper}>
                  <Text style={[styles.bannerTitle, { color: colors.text }]}>
                    Cross-Field Office Billing &amp; Collection Access
                  </Text>
                  <Text style={[styles.bannerDescription, { color: colors.textMuted }]}>
                    Control whether Cashiers and Accountants can process transactions across all Field Offices in this region.
                  </Text>
                </View>
              </View>

              {/* Cashier Toggle Row */}
              <View
                style={{
                  flexDirection: isMobile ? 'column' : 'row',
                  alignItems: isMobile ? 'flex-start' : 'center',
                  justifyContent: 'space-between',
                  gap: SPACING[10],
                  padding: SPACING[12],
                  borderRadius: RADIUS.button,
                  backgroundColor: isDark ? colors.neutral[800] : colors.neutral[50],
                  borderWidth: 1,
                  borderColor: colors.border,
                }}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13, fontWeight: TYPOGRAPHY.weights.bold, color: colors.text }}>
                    Allow Cashiers Across All Field Offices
                  </Text>
                  <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, color: colors.textMuted, marginTop: 2 }}>
                    Cashiers can view and collect payments across all Field Offices in this region.
                  </Text>
                </View>
                <Pressable
                  onPress={() => {
                    requestToggleCrossAccess('cashier', !isCrossCashierEnabled);
                  }}
                  disabled={savingCrossAccessRole !== null}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10,
                    paddingHorizontal: 10,
                    paddingVertical: 6,
                    borderRadius: 12,
                    backgroundColor: isCrossCashierEnabled
                      ? (isDark ? 'rgba(79, 70, 229, 0.18)' : '#EEF2FF')
                      : (isDark ? colors.neutral[900] : COLORS.neutral[100]),
                    borderWidth: 1,
                    borderColor: isCrossCashierEnabled
                      ? (isDark ? colors.brand[500] : colors.brand.primary)
                      : colors.border,
                    opacity: savingCrossAccessRole === 'cashier' ? 0.6 : 1,
                  }}
                >
                  <Text
                    style={[
                      styles.statusText,
                      {
                        color: isCrossCashierEnabled
                          ? (isDark ? colors.brand[400] : colors.brand.primary)
                          : colors.textMuted,
                      },
                    ]}
                  >
                    {isCrossCashierEnabled ? 'ALL OFFICES' : 'OWN OFFICE'}
                  </Text>
                  <View
                    style={{
                      width: 48,
                      height: 26,
                      borderRadius: 13,
                      padding: 3,
                      backgroundColor: isCrossCashierEnabled ? COLORS.brand.indigo : '#CBD5E1',
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: isCrossCashierEnabled ? 'flex-end' : 'flex-start',
                    }}
                  >
                    <View
                      style={{
                        width: 20,
                        height: 20,
                        borderRadius: 10,
                        backgroundColor: COLORS.neutral.white,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Lucide
                        name={isCrossCashierEnabled ? 'check' : 'x'}
                        size={11}
                        color={isCrossCashierEnabled ? COLORS.brand.indigo : COLORS.neutral[400]}
                      />
                    </View>
                  </View>
                </Pressable>
              </View>

              {/* Accountant Toggle Row */}
              <View
                style={{
                  flexDirection: isMobile ? 'column' : 'row',
                  alignItems: isMobile ? 'flex-start' : 'center',
                  justifyContent: 'space-between',
                  gap: SPACING[10],
                  padding: SPACING[12],
                  borderRadius: RADIUS.button,
                  backgroundColor: isDark ? colors.neutral[800] : colors.neutral[50],
                  borderWidth: 1,
                  borderColor: colors.border,
                }}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13, fontWeight: TYPOGRAPHY.weights.bold, color: colors.text }}>
                    Allow Accountants Across All Field Offices
                  </Text>
                  <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, color: colors.textMuted, marginTop: 2 }}>
                    Accountants can review SOA/OP billing across all Field Offices in this region.
                  </Text>
                </View>
                <Pressable
                  onPress={() => {
                    requestToggleCrossAccess('accountant', !isCrossAccountantEnabled);
                  }}
                  disabled={savingCrossAccessRole !== null}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10,
                    paddingHorizontal: 10,
                    paddingVertical: 6,
                    borderRadius: 12,
                    backgroundColor: isCrossAccountantEnabled
                      ? (isDark ? 'rgba(79, 70, 229, 0.18)' : '#EEF2FF')
                      : (isDark ? colors.neutral[900] : COLORS.neutral[100]),
                    borderWidth: 1,
                    borderColor: isCrossAccountantEnabled
                      ? (isDark ? colors.brand[500] : colors.brand.primary)
                      : colors.border,
                    opacity: savingCrossAccessRole === 'accountant' ? 0.6 : 1,
                  }}
                >
                  <Text
                    style={[
                      styles.statusText,
                      {
                        color: isCrossAccountantEnabled
                          ? (isDark ? colors.brand[400] : colors.brand.primary)
                          : colors.textMuted,
                      },
                    ]}
                  >
                    {isCrossAccountantEnabled ? 'ALL OFFICES' : 'OWN OFFICE'}
                  </Text>
                  <View
                    style={{
                      width: 48,
                      height: 26,
                      borderRadius: 13,
                      padding: 3,
                      backgroundColor: isCrossAccountantEnabled ? COLORS.brand.indigo : '#CBD5E1',
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: isCrossAccountantEnabled ? 'flex-end' : 'flex-start',
                    }}
                  >
                    <View
                      style={{
                        width: 20,
                        height: 20,
                        borderRadius: 10,
                        backgroundColor: COLORS.neutral.white,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Lucide
                        name={isCrossAccountantEnabled ? 'check' : 'x'}
                        size={11}
                        color={isCrossAccountantEnabled ? COLORS.brand.indigo : COLORS.neutral[400]}
                      />
                    </View>
                  </View>
                </Pressable>
              </View>
            </View>

            {/* 1d. System Admin Data Visibility (Regional Data Privacy) */}
            <View
              style={[
                styles.notificationBanner,
                {
                  backgroundColor: isDark ? colors.neutral[900] : colors.cardBg,
                  borderColor: isSystemAdminDataVisible
                    ? colors.border
                    : (isDark ? 'rgba(245, 158, 11, 0.5)' : '#FCD34D'),
                  flexDirection: isMobile ? 'column' : 'row',
                  alignItems: isMobile ? 'flex-start' : 'center',
                  justifyContent: 'space-between',
                  gap: SPACING[12],
                },
                SHADOWS.card,
              ]}
            >
              <View style={[styles.bannerLeft, { flex: 1 }]}>
                <View
                  style={[
                    styles.bannerIconWrapper,
                    {
                      backgroundColor: isSystemAdminDataVisible
                        ? (isDark ? 'rgba(79, 70, 229, 0.14)' : '#EEF2FF')
                        : (isDark ? 'rgba(245, 158, 11, 0.16)' : '#FEF3C7'),
                    },
                  ]}
                >
                  <Lucide
                    name={isSystemAdminDataVisible ? 'shield' : 'lock'}
                    size={20}
                    color={isSystemAdminDataVisible ? (isDark ? colors.brand[400] : colors.brand.primary) : '#D97706'}
                  />
                </View>
                <View style={styles.bannerTextWrapper}>
                  <Text style={[styles.bannerTitle, { color: colors.text }]}>
                    System Admin Data Visibility (Regional Data Privacy)
                  </Text>
                  <Text style={[styles.bannerDescription, { color: colors.textMuted }]}>
                    Control whether central System Admins can view this region&apos;s records, transactions, and reports.
                  </Text>
                </View>
              </View>

              <Pressable
                onPress={() => {
                  requestToggleSystemAdminDataVisibility(!isSystemAdminDataVisible);
                }}
                disabled={isSavingSystemAdminVisibility}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  paddingHorizontal: 12,
                  paddingVertical: 7,
                  borderRadius: 12,
                  backgroundColor: isSystemAdminDataVisible
                    ? (isDark ? 'rgba(79, 70, 229, 0.18)' : '#EEF2FF')
                    : (isDark ? 'rgba(245, 158, 11, 0.18)' : '#FEF3C7'),
                  borderWidth: 1,
                  borderColor: isSystemAdminDataVisible
                    ? (isDark ? colors.brand[500] : colors.brand.primary)
                    : '#F59E0B',
                  opacity: isSavingSystemAdminVisibility ? 0.6 : 1,
                }}
              >
                <Text
                  style={[
                    styles.statusText,
                    {
                      color: isSystemAdminDataVisible
                        ? (isDark ? colors.brand[400] : colors.brand.primary)
                        : '#B45309',
                    },
                  ]}
                >
                  {isSystemAdminDataVisible ? 'ALLOWED' : 'RESTRICTED'}
                </Text>
                <View
                  style={{
                    width: 48,
                    height: 26,
                    borderRadius: 13,
                    padding: 3,
                    backgroundColor: isSystemAdminDataVisible ? COLORS.brand.indigo : '#F59E0B',
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: isSystemAdminDataVisible ? 'flex-end' : 'flex-start',
                  }}
                >
                  <View
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: 10,
                      backgroundColor: COLORS.neutral.white,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Lucide
                      name={isSystemAdminDataVisible ? 'check' : 'lock'}
                      size={11}
                      color={isSystemAdminDataVisible ? COLORS.brand.indigo : '#D97706'}
                    />
                  </View>
                </View>
              </Pressable>
            </View>
          </CollapsibleConfigSection>

          {/* GROUP 4: EMAIL & NOTIFICATIONS */}
          <CollapsibleConfigSection
            title="Email & Notifications"
            icon="mail"
            summaryText={isEmailNotificationActive ? 'Active' : 'Inactive'}
            summaryTone={isEmailNotificationActive ? 'success' : 'warning'}
            isExpanded={expandedSections.notifications}
            onToggle={() => toggleSection('notifications')}
          >
            {/* 1. Regional Email Notification System Banner */}
            <View
              style={[
                styles.notificationBanner,
                {
                  backgroundColor: isDark ? colors.neutral[900] : colors.brand.light,
                  borderColor: isDark ? colors.neutral[800] : colors.border,
                },
              ]}
            >
              <View style={styles.bannerLeft}>
                <View
                  style={[
                    styles.bannerIconWrapper,
                    { backgroundColor: isDark ? colors.neutral[800] : colors.cardBg },
                  ]}
                >
                  <Lucide name="mail" size={20} color={isDark ? colors.brand[500] : colors.brand.primary} />
                </View>
                <View style={styles.bannerTextWrapper}>
                  <Text style={[styles.bannerTitle, { color: colors.text }]}>
                    Internal Officers Email Alerts System
                  </Text>
                  <Text style={[styles.bannerDescription, { color: colors.textMuted }]}>
                    Automated email alerts for regional internal officers. Client notifications are always sent.
                  </Text>
                </View>
              </View>

              <Pressable
                onPress={() => requestToggleEmailNotifications(!isEmailNotificationActive)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  borderRadius: 12,
                  backgroundColor: isEmailNotificationActive
                    ? (isDark ? 'rgba(79, 70, 229, 0.18)' : '#EEF2FF')
                    : (isDark ? colors.neutral[800] : COLORS.neutral[100]),
                  borderWidth: 1,
                  borderColor: isEmailNotificationActive
                    ? (isDark ? colors.brand[500] : colors.brand.primary)
                    : colors.border,
                }}
              >
                <Text
                  style={[
                    styles.statusText,
                    {
                      color: isEmailNotificationActive
                        ? (isDark ? colors.brand[400] : colors.brand.primary)
                        : COLORS.semantic.error,
                    },
                  ]}
                >
                  {isEmailNotificationActive ? 'ACTIVE' : 'INACTIVE'}
                </Text>
                <View
                  style={{
                    width: 52,
                    height: 28,
                    borderRadius: 14,
                    padding: 3,
                    backgroundColor: isEmailNotificationActive ? COLORS.brand.indigo : '#CBD5E1',
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: isEmailNotificationActive ? 'flex-end' : 'flex-start',
                  }}
                >
                  <View
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: 11,
                      backgroundColor: COLORS.neutral.white,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Lucide
                      name={isEmailNotificationActive ? 'check' : 'x'}
                      size={11}
                      color={isEmailNotificationActive ? COLORS.brand.indigo : COLORS.neutral[400]}
                    />
                  </View>
                </View>
              </Pressable>
            </View>
          </CollapsibleConfigSection>

          {/* GROUP 5: REPORT SIGNATORIES */}
          {onSaveReportSignatories !== undefined && (
            <CollapsibleConfigSection
              title="Report Signatories"
              icon="pen-tool"
              summaryText={configuredSignatoriesSummary.label}
              summaryTone={configuredSignatoriesSummary.configured > 0 ? 'primary' : 'neutral'}
              isExpanded={expandedSections.signatories}
              onToggle={() => toggleSection('signatories')}
            >
              <ReportSignatoriesCard
                tenantId={tenantId}
                signatories={reportSignatories}
                soaApprovalSignatoryMode={soaApprovalSignatoryMode}
                onSave={onSaveReportSignatories}
              />
            </CollapsibleConfigSection>
          )}
        </View>
      )}

        {/* RIGHT / FULL COLUMN: BRANCH OFFICE DIRECTORY & STATS */}
        {showBranches && (
          <View style={[mode === 'all' ? styles.rightDirectoryColumn : styles.fullWidthColumn]}>

      {/* 3. Regional Field Offices Header */}
      <View style={[styles.sectionHeaderRow, isMobile && styles.sectionHeaderMobile]}>
        <View style={styles.sectionTitleWrapper}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Regional Field Offices</Text>
          <Text style={[styles.sectionSubtitle, { color: colors.textMuted }]}>
            Configure, update, and manage regional field office locations and contacts.
          </Text>
        </View>
        <Pressable
          style={({ pressed }) => [
            styles.addBranchBtn,
            { backgroundColor: isDark ? colors.brand[600] : colors.brand.primary },
            pressed && { opacity: 0.8 },
            Platform.select({ web: { cursor: 'pointer' } }),
          ]}
          onPress={onAddBranchOffice}
          accessibilityLabel="Add Field Office"
        >
          <Lucide name="plus" size={15} color={COLORS.neutral.white} />
          <Text style={styles.addBranchBtnText}>Add Field Office</Text>
        </Pressable>
      </View>

      {/* 4. Statistics Cards */}
      <View style={[styles.statsContainer, isMobile && styles.statsContainerMobile]}>
        {/* Total Stat */}
        <View
          style={[
            styles.statCard,
            { backgroundColor: colors.cardBg, borderColor: colors.border },
            SHADOWS.card,
            isMobile && styles.statCardMobile,
          ]}
        >
          <Text style={[styles.statNumber, { color: colors.text }]}>{stats.total}</Text>
          <Text style={[styles.statLabel, { color: colors.textMuted }]}>Total Branches</Text>
        </View>

        {/* Main Office Stat */}
        <View
          style={[
            styles.statCard,
            { backgroundColor: colors.cardBg, borderColor: colors.border },
            SHADOWS.card,
            isMobile && styles.statCardMobile,
          ]}
        >
          <Text style={[styles.statNumber, { color: colors.text }]}>{stats.mainOffice}</Text>
          <Text style={[styles.statLabel, { color: colors.textMuted }]}>Main Regional Offices</Text>
        </View>

        {/* Field Office Stat */}
        <View
          style={[
            styles.statCard,
            { backgroundColor: colors.cardBg, borderColor: colors.border },
            SHADOWS.card,
            isMobile && styles.statCardMobile,
          ]}
        >
          <Text style={[styles.statNumber, { color: colors.text }]}>{stats.fieldOffice}</Text>
          <Text style={[styles.statLabel, { color: colors.textMuted }]}>Field Offices</Text>
        </View>
      </View>

      {/* 5. Branch Offices Search & Filter Bar */}
      <View style={[styles.branchFilterBar, isMobile && styles.branchFilterBarMobile]}>
        <View
          style={[
            styles.branchSearchBox,
            { backgroundColor: colors.cardBg, borderColor: colors.border },
          ]}
        >
          <Lucide name="search" size={16} color={colors.textMuted} />
          <TextInput
            style={[styles.branchSearchInput, { color: colors.text }]}
            placeholder="Search branch name, code, or type..."
            placeholderTextColor={colors.textMuted}
            value={branchSearchQuery}
            onChangeText={setBranchSearchQuery}
          />
          {branchSearchQuery.length > 0 && (
            <Pressable
              onPress={() => setBranchSearchQuery('')}
              style={Platform.select({ web: { cursor: 'pointer' } })}
            >
              <Lucide name="x" size={16} color={colors.textMuted} />
            </Pressable>
          )}
        </View>

        {/* Category Filter Pills */}
        <View style={styles.branchFilterGroup}>
          {BRANCH_FILTERS.map((filter) => {
            const isActive = selectedBranchFilter === filter;
            return (
              <Pressable
                key={filter}
                style={[
                  styles.filterPillBtn,
                  { borderColor: colors.border },
                  isActive && {
                    backgroundColor: isDark ? colors.neutral[800] : colors.brand.light,
                    borderColor: isDark ? colors.brand[500] : colors.brand.primary,
                  },
                  Platform.select({ web: { cursor: 'pointer' } }),
                ]}
                onPress={() => setSelectedBranchFilter(filter)}
              >
                <Text
                  style={[
                    styles.filterPillText,
                    { color: isActive ? (isDark ? colors.brand[500] : colors.brand.primary) : colors.textMuted },
                    isActive && { fontWeight: TYPOGRAPHY.weights.semibold },
                  ]}
                >
                  {filter}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* 6. Branch Offices List Rows */}
      <View style={styles.branchListContainer}>
        {filteredBranchOffices.length === 0 ? (
          <View
            style={[
              styles.emptyBranchCard,
              { backgroundColor: colors.cardBg, borderColor: colors.border },
              SHADOWS.card,
            ]}
          >
            <Lucide name="map-pin" size={32} color={colors.textMuted} />
            <Text style={[styles.emptyBranchTitle, { color: colors.text }]}>No matching field offices</Text>
            <Text style={[styles.emptyBranchSubtitle, { color: colors.textMuted }]}>
              Try searching with a different office code or name.
            </Text>
          </View>
        ) : (
          filteredBranchOffices.map((branch) => (
            <View
              key={branch.id}
              style={[
                styles.branchCardRow,
                { backgroundColor: colors.cardBg, borderColor: colors.border },
                SHADOWS.card,
              ]}
            >
              <View style={styles.branchRowLeft}>
                <View
                  style={[
                    styles.branchPinBox,
                    { backgroundColor: isDark ? colors.neutral[800] : colors.brand.light },
                  ]}
                >
                  <Lucide name="map-pin" size={18} color={isDark ? colors.brand[500] : colors.brand.primary} />
                </View>
                <View style={styles.branchInfo}>
                  <View style={styles.branchTitleLine}>
                    <Text style={[styles.branchName, { color: colors.text }]}>{branch.name}</Text>
                    <View
                      style={[
                        styles.badge,
                        { backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100] },
                      ]}
                    >
                      <Text
                        style={[
                          styles.badgeText,
                          { color: isDark ? colors.brand[500] : colors.brand.primary },
                        ]}
                      >
                        {branch.type}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.badge,
                        {
                          backgroundColor: branch.isActive
                            ? isDark
                              ? 'rgba(16, 185, 129, 0.16)'
                              : '#ECFDF5'
                            : isDark
                            ? 'rgba(148, 163, 184, 0.16)'
                            : colors.neutral[100],
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.badgeText,
                          { color: branch.isActive ? '#059669' : colors.textMuted },
                        ]}
                      >
                        {branch.isActive ? 'Active' : 'Inactive'}
                      </Text>
                    </View>
                  </View>
                  <View style={[styles.branchDetailsRow, { flexWrap: 'wrap' }]}>
                    <Text style={[styles.branchCodeText, { color: colors.textMuted }]}>CODE: {branch.code}</Text>
                    {branch.provinceName && (
                      <Text style={[styles.branchAddressText, { color: colors.textMuted }]}>
                        · {branch.provinceName}
                      </Text>
                    )}
                    {branch.address && (
                      <Text style={[styles.branchAddressText, { color: colors.textMuted }]}>
                        · {branch.address}
                      </Text>
                    )}
                  </View>
                  {(branch.officerInChargeName || branch.contactNumber || branch.contactEmail) && (
                    <View style={[styles.branchDetailsRow, { flexWrap: 'wrap', marginTop: 2 }]}>
                      {branch.officerInChargeName && (
                        <Text style={[styles.branchAddressText, { color: colors.textMuted }]}>
                          OIC: {branch.officerInChargeName}
                        </Text>
                      )}
                      {branch.contactNumber && (
                        <Text style={[styles.branchAddressText, { color: colors.textMuted }]}>
                          {branch.officerInChargeName ? '· ' : ''}
                          {branch.contactNumber}
                        </Text>
                      )}
                      {branch.contactEmail && (
                        <Text style={[styles.branchAddressText, { color: colors.textMuted }]}>
                          · {branch.contactEmail}
                        </Text>
                      )}
                    </View>
                  )}
                </View>
              </View>

              {/* Action Buttons */}
              <View style={styles.actionButtonsRow}>
                <Pressable
                  style={({ pressed }) => [
                    styles.iconActionBtn,
                    { backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100] },
                    pressed && { opacity: 0.7 },
                    Platform.select({ web: { cursor: 'pointer' } }),
                  ]}
                  onPress={() => onEditBranchOffice(branch)}
                  accessibilityLabel={`Edit ${branch.name}`}
                >
                  <Lucide name="edit-2" size={14} color={colors.textMuted} />
                </Pressable>
                <Pressable
                  style={({ pressed }) => [
                    styles.iconActionBtn,
                    styles.iconDeleteBtn,
                    pressed && { opacity: 0.7 },
                    Platform.select({ web: { cursor: 'pointer' } }),
                  ]}
                  onPress={() => onDeleteBranchOffice(branch.id, branch.name)}
                  accessibilityLabel={`Delete ${branch.name}`}
                >
                  <Lucide name="trash-2" size={14} color={COLORS.semantic.error} />
                </Pressable>
              </View>
            </View>
          ))
        )}
      </View>
        </View>
      )}
    </View>

      {/* Unified Confirmation Modal for All Regional System Configuration Saves */}
      <ConfirmConfigSaveModal
        visible={pendingConfigConfirm !== null}
        title={pendingConfigConfirm?.title ?? 'Confirm Configuration Change'}
        description={
          pendingConfigConfirm?.description ??
          'Are you sure you want to save this system configuration change?'
        }
        changeSummary={pendingConfigConfirm?.changeSummary}
        confirmLabel={pendingConfigConfirm?.confirmLabel ?? 'Confirm & Save'}
        variant={pendingConfigConfirm?.variant ?? 'primary'}
        isLoading={isConfirmingConfig}
        onClose={() => {
          if (!isConfirmingConfig) {
            setPendingConfigConfirm(null);
          }
        }}
        onConfirm={handleConfirmPendingConfig}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING[16],
    padding: SPACING[16],
  },
  twoColumnContainer: {
    flexDirection: 'row',
    gap: SPACING[16],
    alignItems: 'flex-start',
  },
  twoColumnContainerMobile: {
    flexDirection: 'column',
  },
  fullWidthContainer: {
    width: '100%',
    gap: SPACING[16],
  },
  fullWidthColumn: {
    width: '100%',
    gap: SPACING[16],
  },
  leftDetailColumn: {
    width: 380,
    gap: SPACING[16],
  },
  leftDetailColumnMobile: {
    width: '100%',
  },
  rightDirectoryColumn: {
    flex: 1,
    gap: SPACING[16],
    minWidth: 0,
  },

  // Notification Banner
  notificationBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: RADIUS.card,
    padding: SPACING[16],
    flexWrap: 'wrap',
    gap: SPACING[12],
  },
  bannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[12],
    flex: 1,
    minWidth: 180,
  },
  bannerIconWrapper: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.input,
    justifyContent: 'center',
    alignItems: 'center',
  },
  bannerTextWrapper: {
    flex: 1,
    minWidth: 0,
  },
  bannerTitle: {
    fontSize: TYPOGRAPHY.sizes.body,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  bannerDescription: {
    fontSize: TYPOGRAPHY.sizes.caption,
    fontFamily: TYPOGRAPHY.fonts.primary,
    marginTop: 2,
  },
  bannerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[8],
  },
  statusText: {
    fontSize: TYPOGRAPHY.sizes.caption,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontWeight: TYPOGRAPHY.weights.bold,
    letterSpacing: 0.5,
  },

  // Cards Grid
  gridContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[16],
  },
  gridContainerMobile: {
    flexDirection: 'column',
  },
  card: {
    flex: 1,
    minWidth: 220,
    borderRadius: RADIUS.card,
    padding: SPACING[16],
    borderWidth: 1,
    gap: SPACING[12],
  },
  cardMobile: {
    flex: 0,
    width: '100%',
    minWidth: 0,
  },
  cardHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[8],
  },
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[10],
    flex: 1,
    minWidth: 160,
  },
  cardIconBox: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.input,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cardHeaderTitles: {
    flex: 1,
    minWidth: 0,
  },
  cardCategoryText: {
    fontSize: TYPOGRAPHY.sizes.body,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  cardSubtitleText: {
    fontSize: TYPOGRAPHY.sizes.caption,
    fontFamily: TYPOGRAPHY.fonts.primary,
  },
  cardBody: {
    gap: SPACING[10],
  },
  cardNameText: {
    fontSize: TYPOGRAPHY.sizes.body,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  codesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[8],
  },
  codeBadgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: SPACING[8],
    paddingVertical: 3,
    borderRadius: RADIUS.button,
  },
  codeBadgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  commissionerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  commissionerText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: TYPOGRAPHY.sizes.caption,
    fontWeight: TYPOGRAPHY.weights.medium,
  },
  supportContactBox: {
    padding: SPACING[10],
    borderRadius: RADIUS.card,
    borderWidth: 1,
    gap: 4,
  },
  routingRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[6],
    paddingHorizontal: SPACING[10],
    paddingVertical: SPACING[6],
    borderRadius: RADIUS.input,
    borderWidth: 1,
    marginTop: SPACING[4],
  },
  routingText: {
    fontSize: TYPOGRAPHY.sizes.caption,
    fontFamily: TYPOGRAPHY.fonts.primary,
    flexShrink: 1,
  },
  supportTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 9,
    fontWeight: TYPOGRAPHY.weights.semibold,
    letterSpacing: 0.5,
  },
  supportLine: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  supportValue: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: TYPOGRAPHY.sizes.caption,
    flexShrink: 1,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
  },

  // Buttons & Badges
  actionButtonsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[6],
  },
  iconActionBtn: {
    width: 30,
    height: 30,
    borderRadius: RADIUS.sm,
    justifyContent: 'center',
    alignItems: 'center',
  },
  iconDeleteBtn: {
    backgroundColor: 'rgba(239, 68, 68, 0.1)',
  },
  badge: {
    paddingHorizontal: SPACING[8],
    paddingVertical: SPACING[4],
    borderRadius: RADIUS.button,
  },
  badgeText: {
    fontSize: TYPOGRAPHY.sizes.caption,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },

  // Section Header
  sectionHeaderRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[10],
    marginTop: SPACING[12],
  },
  sectionHeaderMobile: {
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: SPACING[10],
  },
  sectionTitleWrapper: {
    gap: 2,
  },
  sectionTitle: {
    fontSize: TYPOGRAPHY.sizes.heading,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  sectionSubtitle: {
    fontSize: TYPOGRAPHY.sizes.caption,
    fontFamily: TYPOGRAPHY.fonts.primary,
  },
  addBranchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[6],
    paddingHorizontal: SPACING[12],
    paddingVertical: SPACING[8],
    borderRadius: RADIUS.button,
  },
  addBranchBtnText: {
    fontSize: TYPOGRAPHY.sizes.body,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontWeight: TYPOGRAPHY.weights.medium,
    color: COLORS.neutral.white,
  },

  // Stats Grid
  statsContainer: {
    flexDirection: 'row',
    gap: SPACING[12],
  },
  statsContainerMobile: {
    flexDirection: 'column',
  },
  statCard: {
    flex: 1,
    padding: SPACING[12],
    borderRadius: RADIUS.card,
    borderWidth: 1,
    gap: 2,
  },
  statCardMobile: {
    flex: 0,
    width: '100%',
  },
  statNumber: {
    fontSize: TYPOGRAPHY.sizes.heading,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  statLabel: {
    fontSize: TYPOGRAPHY.sizes.caption,
    fontFamily: TYPOGRAPHY.fonts.primary,
  },

  // Search & Filter
  branchFilterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[12],
  },
  branchFilterBarMobile: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  branchSearchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[8],
    paddingHorizontal: SPACING[12],
    paddingVertical: SPACING[8],
    borderRadius: RADIUS.input,
    borderWidth: 1,
  },
  branchSearchInput: {
    flex: 1,
    fontSize: TYPOGRAPHY.sizes.body,
    fontFamily: TYPOGRAPHY.fonts.primary,
    padding: 0,
  },
  branchFilterGroup: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[6],
  },
  filterPillBtn: {
    paddingHorizontal: SPACING[12],
    paddingVertical: SPACING[6],
    borderRadius: RADIUS.button,
    borderWidth: 1,
  },
  filterPillText: {
    fontSize: TYPOGRAPHY.sizes.caption,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontWeight: TYPOGRAPHY.weights.medium,
  },

  // Branch Rows
  branchListContainer: {
    gap: SPACING[10],
  },
  emptyBranchCard: {
    padding: SPACING[32],
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADIUS.card,
    borderWidth: 1,
    gap: SPACING[8],
  },
  emptyBranchTitle: {
    fontSize: TYPOGRAPHY.sizes.body,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  emptyBranchSubtitle: {
    fontSize: TYPOGRAPHY.sizes.caption,
    fontFamily: TYPOGRAPHY.fonts.primary,
  },
  branchCardRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[8],
    padding: SPACING[12],
    borderRadius: RADIUS.card,
    borderWidth: 1,
  },
  branchRowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[12],
    flex: 1,
    minWidth: 180,
  },
  branchPinBox: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.input,
    justifyContent: 'center',
    alignItems: 'center',
  },
  branchInfo: {
    gap: 2,
    flex: 1,
    minWidth: 0,
  },
  branchTitleLine: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[6],
  },
  branchName: {
    fontSize: TYPOGRAPHY.sizes.body,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontWeight: TYPOGRAPHY.weights.bold,
    flexShrink: 1,
  },
  branchDetailsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[6],
  },
  branchCodeText: {
    fontSize: TYPOGRAPHY.sizes.caption,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  branchAddressText: {
    fontSize: TYPOGRAPHY.sizes.caption,
    fontFamily: TYPOGRAPHY.fonts.primary,
  },
  accordionControlsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: SPACING[8],
    flexWrap: 'wrap',
  },
  accordionControlBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[6],
    paddingHorizontal: SPACING[12],
    paddingVertical: SPACING[6],
    borderRadius: RADIUS.button,
    borderWidth: 1,
  },
  accordionControlText: {
    fontSize: TYPOGRAPHY.sizes.caption,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
});
