import { apiClient, HEAVY_API_TIMEOUT_MS } from '../apiClient';
import { safeAsync } from '../utils/safeAsync';
import { ApiResponse } from '../types';
import { resolveEffectiveTenantId } from '../utils/tenantUtils';

export interface KpiSummaryDto {
  totalApps: number;
  approvedCount: number;
  evaluatingCount: number;
  returnedCount: number;
  approvalRate: number;
  totalCollected: number;
  totalInvoiced: number;
  avgCsat: string;
  csatTotal: number;
}

export interface CategoryBreakdownDto {
  category: string;
  count: number;
  percentage: number;
}

export interface PeriodicStatBucketDto {
  id: string;
  label: string;
  shortLabel: string;
  totalApplications: number;
  approvedCount: number;
  evaluatingCount: number;
  returnedCount: number;
  approvalRate: number;
  totalRevenue: number;
  feedbackCount: number;
  avgCsat: string;
}

export interface StatutoryReportSummaryDto {
  code: string;
  title: string;
  agency: string;
  frequency: string;
  legalBasis: string;
  badgeColor: string;
  recordCount: number;
  complianceRate: number;
  totalAmount?: number | null;
}

export interface ReportFieldOfficeDto {
  id: string;
  name: string;
  code: string;
  category: string;
  isActive: boolean;
}

export interface OperationalReportStatisticsDto {
  tenantDisplayName: string;
  summary: KpiSummaryDto;
  categoryBreakdown: CategoryBreakdownDto[];
  periodicStatistics: PeriodicStatBucketDto[];
  statutoryReports: StatutoryReportSummaryDto[];
  fieldOffices?: ReportFieldOfficeDto[] | null;
}

export interface GetOperationalReportStatisticsParams {
  tenantId?: string | null;
  periodMode?: string;
  startDate?: string;
  endDate?: string;
  year?: number;
  quarter?: number;
  month?: number;
  category?: string;
  fieldOffices?: string;
}

export interface OfficerProcessingSummaryItemDto {
  userId?: string | null;
  officerName: string;
  roleName: string;
  position: string;
  fieldOfficeName: string;
  evaluatedCount: number;
  endorsedCount: number;
  soaApprovedCount: number;
  paymentsVerifiedCount: number;
  issuanceApprovedCount: number;
  issuedReleasedCount: number;
  returnedCount: number;
  uniqueApplicationsCount: number;
  totalActionsCount: number;
  totalAmountCollected: number;
}

export interface OfficerProcessingDetailItemDto {
  applicationId: string;
  applicationNumber: string;
  referenceNumber: string;
  serviceName: string;
  applicantName: string;
  fieldOfficeName: string;
  officerUserId?: string | null;
  officerName: string;
  roleName: string;
  stage: string;
  action: string;
  timestamp: string;
  currentStatus: string;
  amount: number;
}

export interface StaffOfficerOptionDto {
  userId?: string | null;
  fullName: string;
  roleName: string;
  fieldOfficeName: string;
}

export interface StaffProcessingReportDto {
  tenantDisplayName: string;
  startDate: string;
  endDate: string;
  totalDistinctApplications: number;
  totalOfficersActive: number;
  totalActions: number;
  totalAmountCollected: number;
  officers: OfficerProcessingSummaryItemDto[];
  details: OfficerProcessingDetailItemDto[];
  availableRoles: string[];
  availableOfficers: StaffOfficerOptionDto[];
}

export interface GetStaffProcessingReportParams {
  tenantId?: string | null;
  startDate?: string;
  endDate?: string;
  fieldOffices?: string;
  roleFilter?: string;
  officerUserId?: string;
  officerName?: string;
  includeDetails?: boolean;
}

export type ExpiryStatusFilterValue =
  | 'all'
  | 'expired'
  | 'expiring-30'
  | 'expiring-60'
  | 'expiring-90'
  | 'custom';

export type RenewalStatusFilterValue =
  | 'unrenewed'
  | 'in-progress'
  | 'renewed'
  | 'all';

export interface ExpiringAuthorizationGroupSummaryDto {
  documentType: string;
  serviceName: string;
  serviceCategory: string;
  expiredCount: number;
  expiring30Count: number;
  expiring60Count: number;
  expiring90Count: number;
  renewalInProgressCount: number;
  totalCount: number;
}

export interface ExpiringAuthorizationItemDto {
  issuedDocumentId: string;
  applicationId: string;
  applicationNumber: string;
  referenceNumber: string;
  documentType: string;
  licenseNumber: string;
  formNumber: string;
  callSign: string;
  serviceName: string;
  serviceCategory: string;
  granteeName: string;
  contactEmail: string;
  contactNumber: string;
  fieldOfficeName: string;
  issueDate: string;
  expiryDate: string;
  daysUntilExpiry: number;
  expiryBucket: string;
  renewalStatus: string;
  activeRenewalReferenceNumber?: string | null;
}

export interface ExpiringAuthorizationsReportDto {
  tenantDisplayName: string;
  asOfDate: string;
  startDate?: string | null;
  endDate?: string | null;
  expiryStatusFilter: string;
  renewalStatusFilter: string;
  totalMonitoredCount: number;
  expiredUnrenewedCount: number;
  expiringWithin30DaysCount: number;
  expiringWithin60DaysCount: number;
  expiringWithin90DaysCount: number;
  renewalInProgressCount: number;
  renewedCount: number;
  summaryByApplication: ExpiringAuthorizationGroupSummaryDto[];
  items: ExpiringAuthorizationItemDto[];
  availableDocumentTypes: string[];
  availableServices: string[];
}

export interface GetExpiringAuthorizationsReportParams {
  tenantId?: string | null;
  expiryStatus?: ExpiryStatusFilterValue;
  startDate?: string;
  endDate?: string;
  fieldOffices?: string;
  documentType?: string;
  serviceName?: string;
  renewalStatus?: RenewalStatusFilterValue;
}

export type SoaStatusFilterValue = 'all' | 'Pending' | 'ForOrderOfPayment' | 'Approved' | 'Returned';
export type FilingIntentFilterValue = 'all' | 'Regular' | 'AssessmentOnly';
export type OpStatusFilterValue = 'all' | 'Billed' | 'Processing' | 'Paid' | 'Returned';
export type PaymentMethodFilterValue = 'all' | 'Cash' | 'Check' | 'Online' | 'Unpaid';

export interface BillingStatusBreakdownDto {
  status: string;
  count: number;
  totalAmount: number;
  collectedAmount: number;
}

export interface BillingGroupBreakdownDto {
  groupName: string;
  count: number;
  totalAmount: number;
  collectedAmount: number;
  balanceAmount: number;
}

export interface SoaReportItemDto {
  soaId: string;
  applicationId: string;
  soaNumber: string;
  referenceNumber: string;
  payorName: string;
  issuedToType: string;
  serviceName: string;
  fieldOfficeName: string;
  filingIntent: string;
  status: string;
  createdAt: string;
  dueDate: string;
  approvedAt?: string | null;
  preparedByName: string;
  approvedByName: string;
  linkedOpNumber?: string | null;
  linkedOpStatus?: string | null;
  lineItemCount: number;
  totalAmount: number;
  remarks?: string | null;
}

export interface SoaReportDto {
  tenantDisplayName: string;
  startDate?: string | null;
  endDate?: string | null;
  statusFilter: string;
  filingIntentFilter: string;
  serviceFilter?: string | null;
  totalSoaCount: number;
  totalAssessedAmount: number;
  approvedCount: number;
  approvedAmount: number;
  forOpCount: number;
  forOpAmount: number;
  pendingCount: number;
  pendingAmount: number;
  returnedCount: number;
  returnedAmount: number;
  regularCount: number;
  assessmentOnlyCount: number;
  statusBreakdown: BillingStatusBreakdownDto[];
  serviceBreakdown: BillingGroupBreakdownDto[];
  items: SoaReportItemDto[];
  availableServices: string[];
}

export interface GetSoaReportParams {
  tenantId?: string | null;
  startDate?: string;
  endDate?: string;
  fieldOffices?: string;
  soaStatus?: SoaStatusFilterValue;
  filingIntent?: FilingIntentFilterValue;
  serviceName?: string;
}

export interface OpReportItemDto {
  opId: string;
  applicationId: string;
  statementOfAccountId: string;
  opNumber: string;
  soaNumber: string;
  referenceNumber: string;
  payorName: string;
  serviceName: string;
  fieldOfficeName: string;
  status: string;
  paymentMethod: string;
  officialReceiptNumber?: string | null;
  checkNumber?: string | null;
  checkBank?: string | null;
  createdAt: string;
  paidAt?: string | null;
  verifiedByCashierName: string;
  amountDue: number;
  amountReceived: number;
  balance: number;
  remarks?: string | null;
}

export interface OpReportDto {
  tenantDisplayName: string;
  startDate?: string | null;
  endDate?: string | null;
  statusFilter: string;
  paymentMethodFilter: string;
  serviceFilter?: string | null;
  totalOpCount: number;
  totalAmountDue: number;
  totalAmountReceived: number;
  totalOutstandingBalance: number;
  collectionRatePercent: number;
  billedCount: number;
  billedAmount: number;
  processingCount: number;
  processingAmount: number;
  paidCount: number;
  paidAmount: number;
  returnedCount: number;
  returnedAmount: number;
  statusBreakdown: BillingStatusBreakdownDto[];
  paymentMethodBreakdown: BillingGroupBreakdownDto[];
  serviceBreakdown: BillingGroupBreakdownDto[];
  items: OpReportItemDto[];
  availableServices: string[];
  availablePaymentMethods: string[];
}

export interface GetOpReportParams {
  tenantId?: string | null;
  startDate?: string;
  endDate?: string;
  fieldOffices?: string;
  opStatus?: OpStatusFilterValue;
  paymentMethod?: PaymentMethodFilterValue;
  serviceName?: string;
}

export interface PrintStatutoryReportParams {
  code: string;
  tenantId?: string | null;
  period?: string;
  startDate?: string;
  endDate?: string;
  secondaryFilter?: string;
  fieldOffices?: string;
  format?: string;
  serviceType?: string;
  roleFilter?: string;
  expiryStatus?: string;
  documentType?: string;
  renewalStatus?: string;
  billingStatus?: string;
  filingIntent?: string;
  paymentMethod?: string;
}

function buildStatutoryPrintQueryParams(
  params: PrintStatutoryReportParams,
  download: boolean
): Record<string, string> {
  const queryParams: Record<string, string> = {
    code: params.code,
    download: download ? 'true' : 'false',
  };
  const effectiveTenantId = resolveEffectiveTenantId(params.tenantId);
  if (effectiveTenantId) queryParams.tenantId = effectiveTenantId;
  if (params.period) queryParams.period = params.period;
  if (params.startDate) queryParams.startDate = params.startDate;
  if (params.endDate) queryParams.endDate = params.endDate;
  if (params.secondaryFilter) queryParams.secondaryFilter = params.secondaryFilter;
  if (params.fieldOffices) queryParams.fieldOffices = params.fieldOffices;
  if (params.format) queryParams.format = params.format;
  if (params.serviceType && params.serviceType !== 'all') queryParams.serviceType = params.serviceType;
  if (params.roleFilter && params.roleFilter !== 'all') queryParams.roleFilter = params.roleFilter;
  if (params.expiryStatus) queryParams.expiryStatus = params.expiryStatus;
  if (params.documentType && params.documentType !== 'all') queryParams.documentType = params.documentType;
  if (params.renewalStatus) queryParams.renewalStatus = params.renewalStatus;
  if (params.billingStatus && params.billingStatus !== 'all') queryParams.billingStatus = params.billingStatus;
  if (params.filingIntent && params.filingIntent !== 'all') queryParams.filingIntent = params.filingIntent;
  if (params.paymentMethod && params.paymentMethod !== 'all') queryParams.paymentMethod = params.paymentMethod;
  return queryParams;
}

export const reportService = {
  getOperationalReportStatistics: async (
    params?: GetOperationalReportStatisticsParams
  ): Promise<ApiResponse<OperationalReportStatisticsDto>> => {
    const queryParams: Record<string, string> = {};
    const effectiveTenantId = resolveEffectiveTenantId(params?.tenantId);
    if (effectiveTenantId) queryParams.tenantId = effectiveTenantId;
    if (params?.periodMode) queryParams.periodMode = params.periodMode;
    if (params?.startDate) queryParams.startDate = params.startDate;
    if (params?.endDate) queryParams.endDate = params.endDate;
    if (params?.year !== undefined) queryParams.year = params.year.toString();
    if (params?.quarter !== undefined) queryParams.quarter = params.quarter.toString();
    if (params?.month !== undefined) queryParams.month = params.month.toString();
    if (params?.category) queryParams.category = params.category;
    if (params?.fieldOffices) queryParams.fieldOffices = params.fieldOffices;

    const res = await apiClient.get<ApiResponse<OperationalReportStatisticsDto>>(
      '/api/v2/reports/statistics',
      { params: queryParams, timeout: HEAVY_API_TIMEOUT_MS }
    );
    return res.data;
  },

  getStaffProcessingReport: async (params?: GetStaffProcessingReportParams) => {
    return safeAsync(async () => {
      const queryParams: Record<string, string> = {};
      const effectiveTenantId = resolveEffectiveTenantId(params?.tenantId);
      if (effectiveTenantId) queryParams.tenantId = effectiveTenantId;
      if (params?.startDate) queryParams.startDate = params.startDate;
      if (params?.endDate) queryParams.endDate = params.endDate;
      if (params?.fieldOffices) queryParams.fieldOffices = params.fieldOffices;
      if (params?.roleFilter && params.roleFilter !== 'all') queryParams.roleFilter = params.roleFilter;
      if (params?.officerUserId && params.officerUserId !== 'all') queryParams.officerUserId = params.officerUserId;
      if (params?.officerName && params.officerName !== 'all') queryParams.officerName = params.officerName;
      if (params?.includeDetails) queryParams.includeDetails = 'true';

      const res = await apiClient.get<ApiResponse<StaffProcessingReportDto>>(
        '/api/v2/reports/staff-processing',
        { params: queryParams, timeout: HEAVY_API_TIMEOUT_MS }
      );
      return res.data;
    });
  },

  getExpiringAuthorizationsReport: async (params?: GetExpiringAuthorizationsReportParams) => {
    return safeAsync(async () => {
      const queryParams: Record<string, string> = {};
      const effectiveTenantId = resolveEffectiveTenantId(params?.tenantId);
      if (effectiveTenantId) queryParams.tenantId = effectiveTenantId;
      if (params?.expiryStatus) queryParams.expiryStatus = params.expiryStatus;
      if (params?.startDate) queryParams.startDate = params.startDate;
      if (params?.endDate) queryParams.endDate = params.endDate;
      if (params?.fieldOffices) queryParams.fieldOffices = params.fieldOffices;
      if (params?.documentType && params.documentType !== 'all') queryParams.documentType = params.documentType;
      if (params?.serviceName && params.serviceName !== 'all') queryParams.serviceName = params.serviceName;
      if (params?.renewalStatus) queryParams.renewalStatus = params.renewalStatus;

      const res = await apiClient.get<ApiResponse<ExpiringAuthorizationsReportDto>>(
        '/api/v2/reports/expiring-authorizations',
        { params: queryParams, timeout: HEAVY_API_TIMEOUT_MS }
      );
      return res.data;
    });
  },

  getSoaReport: async (params?: GetSoaReportParams) => {
    return safeAsync(async () => {
      const queryParams: Record<string, string> = {};
      const effectiveTenantId = resolveEffectiveTenantId(params?.tenantId);
      if (effectiveTenantId) queryParams.tenantId = effectiveTenantId;
      if (params?.startDate) queryParams.startDate = params.startDate;
      if (params?.endDate) queryParams.endDate = params.endDate;
      if (params?.fieldOffices) queryParams.fieldOffices = params.fieldOffices;
      if (params?.soaStatus && params.soaStatus !== 'all') queryParams.soaStatus = params.soaStatus;
      if (params?.filingIntent && params.filingIntent !== 'all') queryParams.filingIntent = params.filingIntent;
      if (params?.serviceName && params.serviceName !== 'all') queryParams.serviceName = params.serviceName;

      const res = await apiClient.get<ApiResponse<SoaReportDto>>(
        '/api/v2/reports/soa-register',
        { params: queryParams, timeout: HEAVY_API_TIMEOUT_MS }
      );
      return res.data;
    });
  },

  getOpReport: async (params?: GetOpReportParams) => {
    return safeAsync(async () => {
      const queryParams: Record<string, string> = {};
      const effectiveTenantId = resolveEffectiveTenantId(params?.tenantId);
      if (effectiveTenantId) queryParams.tenantId = effectiveTenantId;
      if (params?.startDate) queryParams.startDate = params.startDate;
      if (params?.endDate) queryParams.endDate = params.endDate;
      if (params?.fieldOffices) queryParams.fieldOffices = params.fieldOffices;
      if (params?.opStatus && params.opStatus !== 'all') queryParams.opStatus = params.opStatus;
      if (params?.paymentMethod && params.paymentMethod !== 'all') queryParams.paymentMethod = params.paymentMethod;
      if (params?.serviceName && params.serviceName !== 'all') queryParams.serviceName = params.serviceName;

      const res = await apiClient.get<ApiResponse<OpReportDto>>(
        '/api/v2/reports/op-register',
        { params: queryParams, timeout: HEAVY_API_TIMEOUT_MS }
      );
      return res.data;
    });
  },

  getStatutoryReportPrintUrl: (params: PrintStatutoryReportParams): string => {
    const base = typeof apiClient.defaults.baseURL === 'string' ? apiClient.defaults.baseURL.trim().replace(/\/+$/, '') : '';
    const qs = new URLSearchParams(buildStatutoryPrintQueryParams(params, false)).toString();
    return `${base}/api/v2/reports/statutory/print?${qs}`;
  },

  getStatutoryReportDownloadUrl: (params: PrintStatutoryReportParams): string => {
    const base = typeof apiClient.defaults.baseURL === 'string' ? apiClient.defaults.baseURL.trim().replace(/\/+$/, '') : '';
    const qs = new URLSearchParams(buildStatutoryPrintQueryParams(params, true)).toString();
    return `${base}/api/v2/reports/statutory/print?${qs}`;
  },

  previewStatutoryReportPdf: async (params: PrintStatutoryReportParams) => {
    return safeAsync(async () => {
      const queryParams = buildStatutoryPrintQueryParams(params, false);
      const response = await apiClient.get<Blob>('/api/v2/reports/statutory/print', {
        params: queryParams,
        responseType: 'blob',
        timeout: HEAVY_API_TIMEOUT_MS,
      });
      return response.data;
    });
  },

  downloadStatutoryReportPdf: async (params: PrintStatutoryReportParams) => {
    return safeAsync(async () => {
      const queryParams = buildStatutoryPrintQueryParams(params, true);
      const response = await apiClient.get<Blob>('/api/v2/reports/statutory/print', {
        params: queryParams,
        responseType: 'blob',
        timeout: HEAVY_API_TIMEOUT_MS,
      });
      return response.data;
    });
  },

  getStatutoryReportExcelUrl: (params: PrintStatutoryReportParams): string => {
    const base = typeof apiClient.defaults.baseURL === 'string' ? apiClient.defaults.baseURL.trim().replace(/\/+$/, '') : '';
    const qs = new URLSearchParams(buildStatutoryPrintQueryParams(params, true)).toString();
    return `${base}/api/v2/reports/statutory/excel?${qs}`;
  },

  downloadStatutoryReportExcel: async (params: PrintStatutoryReportParams) => {
    return safeAsync(async () => {
      const queryParams = buildStatutoryPrintQueryParams(params, true);
      const response = await apiClient.get<Blob>('/api/v2/reports/statutory/excel', {
        params: queryParams,
        responseType: 'blob',
        timeout: HEAVY_API_TIMEOUT_MS,
      });
      return response.data;
    });
  },
};
