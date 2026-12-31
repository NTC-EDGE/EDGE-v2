import { apiClient } from '../apiClient';
import { ApiResponse } from '../types';
import {
  ClientServiceVisibilitySummaryDto,
  RegionalConfigDto,
  ReportSignatoriesDto,
  ServicePrerequisiteVisibilityDto,
} from '../types/region';
import { resolveEffectiveTenantId } from '../utils/tenantUtils';

export const DEFAULT_REPORT_SIGNATORIES: ReportSignatoriesDto = {
  commissionerName: '',
  commissionerTitle: 'Commissioner',
  regionalDirectorName: '',
  regionalDirectorTitle: 'Regional Director',
  chiefEodName: '',
  chiefEodTitle: 'Chief, Enforcement & Operations Division',
  regionalAccountantName: '',
  regionalAccountantTitle: 'Regional Accountant III',
  collectingOfficerName: '',
  collectingOfficerTitle: 'Collecting Officer / Regional Cashier III',
  misOfficerName: '',
  misOfficerTitle: 'MIS / Planning Officer',
  examProctorName: '',
  examProctorTitle: 'Authorized Examination Proctor',
};

export const DEFAULT_ENDORSEMENT_ONLY_EVALUATION_ROLES: readonly string[] = [
  'regional_director',
  'chief_eod',
  'legal',
];

export const DEFAULT_TENANT_CONFIG: RegionalConfigDto = {
  tenantCode: '',
  tenantName: '',
  rcCodeSoa: '',
  rcCodeOp: '',
  fundCluster: '01',
  mfoPapCode: '',
  requestAndComplaintRouting: 'DirectToLegal',
  allowManualSoaNumber: false,
  allowManualOpNumber: false,
  enableInternalEmailNotifications: true,
  allowCrossFieldOfficeCashier: false,
  allowCrossFieldOfficeAccountant: false,
  requireFeedbackBeforeRelease: true,
  allowSystemAdminDataVisibility: true,
  allowCombinationApplications: false,
  allowAssessmentApplications: true,
  chargeDuplicateFeeOnCombinedRenewal: true,
  requireIssuanceApprovalChain: false,
  returnToEvaluatorAfterRdApproval: true,
  endorsementOnlyEvaluationRoles: [...DEFAULT_ENDORSEMENT_ONLY_EVALUATION_ROLES],
  soaApprovalSignatoryMode: 'ApprovingOfficer',
  reportSignatories: DEFAULT_REPORT_SIGNATORIES,
};

function isRegionalConfigDto(data: unknown): data is RegionalConfigDto {
  if (typeof data !== 'object' || data === null) return false;
  return (
    'tenantCode' in data &&
    typeof data.tenantCode === 'string' &&
    'rcCodeSoa' in data &&
    typeof data.rcCodeSoa === 'string' &&
    'rcCodeOp' in data &&
    typeof data.rcCodeOp === 'string'
  );
}

export const fetchTenantConfig = async (tenantId?: string): Promise<RegionalConfigDto> => {
  try {
    const effectiveTenantId = resolveEffectiveTenantId(tenantId);
    const url = effectiveTenantId !== null && effectiveTenantId.length > 0
      ? `/api/v2/tenants/${effectiveTenantId}/config`
      : '/api/v2/tenants/config';

    const response = await apiClient.get<ApiResponse<RegionalConfigDto> | RegionalConfigDto>(url);
    const payload = response.data;

    if (payload !== null && typeof payload === 'object') {
      if ('data' in payload && isRegionalConfigDto(payload.data)) {
        return payload.data;
      }
      if (isRegionalConfigDto(payload)) {
        return payload;
      }
    }
    return DEFAULT_TENANT_CONFIG;
  } catch (error: unknown) {
    console.warn('Failed to fetch tenant configuration, using defaults:', error);
    return DEFAULT_TENANT_CONFIG;
  }
};

export const updateTenantConfig = async (
  config: Partial<RegionalConfigDto> & { tenantId: string }
): Promise<RegionalConfigDto> => {
  const url = `/api/v2/tenants/${config.tenantId}/config`;
  const response = await apiClient.put<ApiResponse<RegionalConfigDto> | RegionalConfigDto>(url, config);
  const payload = response.data;

  if (payload !== null && typeof payload === 'object') {
    if ('data' in payload && isRegionalConfigDto(payload.data)) {
      return payload.data;
    }
    if (isRegionalConfigDto(payload)) {
      return payload;
    }
  }

  return {
    tenantId: config.tenantId,
    tenantCode: config.tenantCode ?? DEFAULT_TENANT_CONFIG.tenantCode,
    tenantName: config.tenantName ?? DEFAULT_TENANT_CONFIG.tenantName,
    rcCodeSoa: config.rcCodeSoa ?? DEFAULT_TENANT_CONFIG.rcCodeSoa,
    rcCodeOp: config.rcCodeOp ?? DEFAULT_TENANT_CONFIG.rcCodeOp,
    fundCluster: config.fundCluster ?? DEFAULT_TENANT_CONFIG.fundCluster,
    requestAndComplaintRouting: config.requestAndComplaintRouting ?? DEFAULT_TENANT_CONFIG.requestAndComplaintRouting,
    allowManualSoaNumber: config.allowManualSoaNumber ?? DEFAULT_TENANT_CONFIG.allowManualSoaNumber,
    allowManualOpNumber: config.allowManualOpNumber ?? DEFAULT_TENANT_CONFIG.allowManualOpNumber,
    enableInternalEmailNotifications:
      config.enableInternalEmailNotifications ?? DEFAULT_TENANT_CONFIG.enableInternalEmailNotifications,
    allowCrossFieldOfficeCashier:
      config.allowCrossFieldOfficeCashier ?? DEFAULT_TENANT_CONFIG.allowCrossFieldOfficeCashier,
    allowCrossFieldOfficeAccountant:
      config.allowCrossFieldOfficeAccountant ?? DEFAULT_TENANT_CONFIG.allowCrossFieldOfficeAccountant,
    requireFeedbackBeforeRelease:
      config.requireFeedbackBeforeRelease ?? DEFAULT_TENANT_CONFIG.requireFeedbackBeforeRelease,
    allowSystemAdminDataVisibility:
      config.allowSystemAdminDataVisibility ?? DEFAULT_TENANT_CONFIG.allowSystemAdminDataVisibility,
    allowCombinationApplications:
      config.allowCombinationApplications ?? DEFAULT_TENANT_CONFIG.allowCombinationApplications,
    allowAssessmentApplications:
      config.allowAssessmentApplications ?? DEFAULT_TENANT_CONFIG.allowAssessmentApplications,
    chargeDuplicateFeeOnCombinedRenewal:
      config.chargeDuplicateFeeOnCombinedRenewal ?? DEFAULT_TENANT_CONFIG.chargeDuplicateFeeOnCombinedRenewal,
    requireIssuanceApprovalChain:
      config.requireIssuanceApprovalChain ?? DEFAULT_TENANT_CONFIG.requireIssuanceApprovalChain,
    returnToEvaluatorAfterRdApproval:
      config.returnToEvaluatorAfterRdApproval ?? DEFAULT_TENANT_CONFIG.returnToEvaluatorAfterRdApproval,
    endorsementOnlyEvaluationRoles:
      config.endorsementOnlyEvaluationRoles ?? [...DEFAULT_ENDORSEMENT_ONLY_EVALUATION_ROLES],
    soaApprovalSignatoryMode:
      config.soaApprovalSignatoryMode ?? DEFAULT_TENANT_CONFIG.soaApprovalSignatoryMode,
    reportSignatories: config.reportSignatories !== undefined
      ? { ...DEFAULT_REPORT_SIGNATORIES, ...config.reportSignatories }
      : DEFAULT_REPORT_SIGNATORIES,
  };
};

export const updateTenantNumberingMode = async (params: {
  tenantId?: string;
  allowManualSoaNumber: boolean;
  allowManualOpNumber: boolean;
  rcCodeSoa?: string;
  rcCodeOp?: string;
}): Promise<RegionalConfigDto> => {
  const url = params.tenantId && params.tenantId.length > 0
    ? `/api/v2/tenants/${params.tenantId}/config/numbering-mode`
    : '/api/v2/tenants/config/numbering-mode';

  const response = await apiClient.patch<ApiResponse<RegionalConfigDto> | RegionalConfigDto>(url, params);
  const payload = response.data;

  if (payload !== null && typeof payload === 'object') {
    if ('data' in payload && isRegionalConfigDto(payload.data)) {
      return payload.data;
    }
    if (isRegionalConfigDto(payload)) {
      return payload;
    }
  }

  return {
    ...DEFAULT_TENANT_CONFIG,
    tenantId: params.tenantId,
    allowManualSoaNumber: params.allowManualSoaNumber,
    allowManualOpNumber: params.allowManualOpNumber,
    rcCodeSoa: params.rcCodeSoa ?? DEFAULT_TENANT_CONFIG.rcCodeSoa,
    rcCodeOp: params.rcCodeOp ?? DEFAULT_TENANT_CONFIG.rcCodeOp,
  };
};

export const DEFAULT_SERVICE_VISIBILITY: ServicePrerequisiteVisibilityDto = {
  hiddenServiceIds: [],
  hiddenVariantIds: [],
  hiddenRequirementIds: [],
  hiddenNoteIds: [],
};

export const DEFAULT_CLIENT_SERVICE_VISIBILITY_SUMMARY: ClientServiceVisibilitySummaryDto = {
  globallyHiddenServiceIds: [],
  tenantVisibilityMap: {},
  tenantCombinationApplicationsMap: {},
  tenantAssessmentApplicationsMap: {},
};

function isRecordObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeGuidStringList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const unique = new Set<string>();
  for (const item of value) {
    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (trimmed.length > 0) {
        unique.add(trimmed);
      }
    }
  }
  return Array.from(unique);
}

function parseServiceVisibilityPayload(value: unknown): ServicePrerequisiteVisibilityDto {
  if (!isRecordObject(value)) {
    return DEFAULT_SERVICE_VISIBILITY;
  }
  const source = 'data' in value && isRecordObject(value.data) ? value.data : value;
  return {
    hiddenServiceIds: normalizeGuidStringList(source.hiddenServiceIds),
    hiddenVariantIds: normalizeGuidStringList(source.hiddenVariantIds),
    hiddenRequirementIds: normalizeGuidStringList(source.hiddenRequirementIds),
    hiddenNoteIds: normalizeGuidStringList(source.hiddenNoteIds),
  };
}

function parseClientServiceVisibilitySummary(value: unknown): ClientServiceVisibilitySummaryDto {
  if (!isRecordObject(value)) {
    return DEFAULT_CLIENT_SERVICE_VISIBILITY_SUMMARY;
  }
  const source = 'data' in value && isRecordObject(value.data) ? value.data : value;
  const globallyHiddenServiceIds = normalizeGuidStringList(source.globallyHiddenServiceIds);
  const tenantVisibilityMap: Record<string, ServicePrerequisiteVisibilityDto> = {};

  if (isRecordObject(source.tenantVisibilityMap)) {
    for (const [tenantKey, tenantRaw] of Object.entries(source.tenantVisibilityMap)) {
      const normalizedKey = tenantKey.trim();
      if (normalizedKey.length > 0) {
        tenantVisibilityMap[normalizedKey] = parseServiceVisibilityPayload(tenantRaw);
      }
    }
  }

  const tenantCombinationApplicationsMap: Record<string, boolean> = {};
  if (isRecordObject(source.tenantCombinationApplicationsMap)) {
    for (const [tenantKey, allowedRaw] of Object.entries(source.tenantCombinationApplicationsMap)) {
      const normalizedKey = tenantKey.trim();
      if (normalizedKey.length > 0 && typeof allowedRaw === 'boolean') {
        tenantCombinationApplicationsMap[normalizedKey] = allowedRaw;
      }
    }
  }

  const tenantAssessmentApplicationsMap: Record<string, boolean> = {};
  if (isRecordObject(source.tenantAssessmentApplicationsMap)) {
    for (const [tenantKey, allowedRaw] of Object.entries(source.tenantAssessmentApplicationsMap)) {
      const normalizedKey = tenantKey.trim();
      if (normalizedKey.length > 0 && typeof allowedRaw === 'boolean') {
        tenantAssessmentApplicationsMap[normalizedKey] = allowedRaw;
      }
    }
  }

  return {
    globallyHiddenServiceIds,
    tenantVisibilityMap,
    tenantCombinationApplicationsMap,
    tenantAssessmentApplicationsMap,
  };
}

export const fetchTenantServiceVisibility = async (
  tenantId: string
): Promise<ServicePrerequisiteVisibilityDto> => {
  const effectiveTenantId = resolveEffectiveTenantId(tenantId);
  if (effectiveTenantId === null || effectiveTenantId.length === 0) {
    return DEFAULT_SERVICE_VISIBILITY;
  }
  try {
    const response = await apiClient.get<unknown>(
      `/api/v2/tenants/${effectiveTenantId}/service-visibility`
    );
    return parseServiceVisibilityPayload(response.data);
  } catch (error: unknown) {
    console.warn('Failed to fetch tenant service visibility, using defaults:', error);
    return DEFAULT_SERVICE_VISIBILITY;
  }
};

export const updateTenantServiceVisibility = async (
  tenantId: string,
  visibility: ServicePrerequisiteVisibilityDto
): Promise<ServicePrerequisiteVisibilityDto> => {
  const response = await apiClient.put<unknown>(
    `/api/v2/tenants/${tenantId}/service-visibility`,
    {
      hiddenServiceIds: normalizeGuidStringList(visibility.hiddenServiceIds),
      hiddenVariantIds: normalizeGuidStringList(visibility.hiddenVariantIds),
      hiddenRequirementIds: normalizeGuidStringList(visibility.hiddenRequirementIds),
      hiddenNoteIds: normalizeGuidStringList(visibility.hiddenNoteIds),
    }
  );
  return parseServiceVisibilityPayload(response.data);
};

export const fetchClientServiceVisibility = async (): Promise<ClientServiceVisibilitySummaryDto> => {
  try {
    const response = await apiClient.get<unknown>('/api/v2/services/client-visibility');
    return parseClientServiceVisibilitySummary(response.data);
  } catch (error: unknown) {
    console.warn('Failed to fetch client service visibility summary, using defaults:', error);
    return DEFAULT_CLIENT_SERVICE_VISIBILITY_SUMMARY;
  }
};
