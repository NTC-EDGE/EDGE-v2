import { apiClient, HEAVY_API_TIMEOUT_MS } from '../apiClient';
import { safeAsync } from '../utils/safeAsync';
import { parseApiError, parseBlobApiError } from './apiErrorService';
import {
  ApiResponse,
  ApplicationDto,
  ApplicationSummaryDto,
  PagedApplicationListDto,
  ApplicationActivityDto,
  PagedApplicationActivitiesDto,
  UpdateApplicationStatusRequest,
  CreateSoaRequest,
  VerifyPaymentRequest,
  ReturnOpRequest,
  ApplicationFormSubmissionDto,
  ApplicantRequirementItemDto,
  FeeCalculationResultDto,
  IssueApplicationRequest,
  SaveIssuanceDraftRequest,
  TransitionIssuanceApprovalRequest,
  IssuedDocumentDetailDto,
  GeneratedDocumentNumbersDto,
  SubmitPaymentRequest,
  CombinationRequirementsResultDto,
  UpdateApplicationServiceNotesRequest,
  UpdateApplicationServiceNotesResult,
} from '../types';

const GUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidGuidString(value: string | undefined): value is string {
  return typeof value === 'string' && GUID_REGEX.test(value.trim());
}

export interface IssuedDocumentPdfPreviewParams {
  formNumber?: string;
  licenseNumber?: string;
  issueDate?: string;
  expiryDate?: string;
  documentType?: string;
  applicantId?: string;
  stationClass?: string;
  frequencyBand?: string;
  callSign?: string;
  remarks?: string;
  serviceNotes?: string;
}

export function sanitizeIssuedDocumentPdfParams(
  params?: IssuedDocumentPdfPreviewParams
): Record<string, string> | undefined {
  if (!params) return undefined;
  const clean: Record<string, string> = {};
  const setTrimmed = (key: string, val?: string) => {
    if (typeof val === 'string' && val.trim().length > 0) {
      clean[key] = val.trim();
    }
  };
  setTrimmed('formNumber', params.formNumber);
  setTrimmed('licenseNumber', params.licenseNumber);
  setTrimmed('issueDate', params.issueDate);
  setTrimmed('expiryDate', params.expiryDate);
  setTrimmed('documentType', params.documentType);
  setTrimmed('stationClass', params.stationClass);
  setTrimmed('frequencyBand', params.frequencyBand);
  setTrimmed('callSign', params.callSign);
  setTrimmed('remarks', params.remarks);
  setTrimmed('serviceNotes', params.serviceNotes);
  if (isValidGuidString(params.applicantId)) {
    clean.applicantId = params.applicantId.trim();
  }
  return Object.keys(clean).length > 0 ? clean : undefined;
}

async function fetchPdfBlob(
  url: string,
  params: Record<string, string | boolean> | undefined,
  fallbackErrorMessage: string
): Promise<[Blob | null, string | null]> {
  try {
    const response = await apiClient.get<Blob>(url, {
      params,
      responseType: 'blob',
      timeout: HEAVY_API_TIMEOUT_MS,
    });
    const blob = response.data;
    if (!(blob instanceof Blob) || blob.size === 0) {
      return [null, fallbackErrorMessage];
    }
    const contentType = (blob.type || '').toLowerCase();
    if (contentType.includes('json') || contentType.includes('text/html')) {
      try {
        const text = await blob.text();
        if (text.trim().startsWith('{')) {
          const parsed: unknown = JSON.parse(text);
          if (typeof parsed === 'object' && parsed !== null) {
            return [null, parseApiError({ response: { status: response.status, data: parsed } }, fallbackErrorMessage)];
          }
        }
      } catch {
        // fall through to generic message
      }
      return [null, fallbackErrorMessage];
    }
    return [blob, null];
  } catch (err: unknown) {
    const message = await parseBlobApiError(err, fallbackErrorMessage);
    return [null, message];
  }
}

export const applicationService = {
  async getApplications(params?: {
    queueTab?: string;
    scope?: 'queue' | 'region';
    status?: string;
  }) {
    return safeAsync(async () => {
      const response = await apiClient.get<ApiResponse<ApplicationSummaryDto[]>>(
        '/api/v2/applications',
        { params }
      );
      return response.data.data ?? [];
    });
  },

  async getActivities(params?: {
    queueTab?: string;
    scope?: 'queue' | 'region';
    status?: string;
    pageNumber?: number;
    pageSize?: number;
    searchTerm?: string;
    mode?: string;
    tenantId?: string;
    role?: string;
    assignedTo?: string;
    fieldOffice?: string;
  }) {
    return safeAsync(async () => {
      const response = await apiClient.get<ApiResponse<PagedApplicationActivitiesDto>>(
        '/api/v2/applications/activities',
        { params }
      );
      return response.data.data;
    });
  },

  async getApplicationById(id: string) {
    return safeAsync(async () => {
      const response = await apiClient.get<ApiResponse<ApplicationDto>>(
        `/api/v2/applications/${id}`
      );
      return response.data.data;
    });
  },

  async updateStatus(id: string, body: UpdateApplicationStatusRequest) {
    return safeAsync(async () => {
      const response = await apiClient.patch(
        `/api/v2/applications/${id}/status`,
        body
      );
      return response.data;
    });
  },

  async updateApplication(id: string, data: Record<string, unknown>) {
    return safeAsync(async () => {
      const response = await apiClient.put<ApiResponse<ApplicationDto>>(
        `/api/v2/applications/${id}`,
        data
      );
      return response.data;
    });
  },

  async adminUpdateApplication(id: string, data: Record<string, unknown>) {
    return safeAsync(async () => {
      const response = await apiClient.patch<ApiResponse<ApplicationDto>>(
        `/api/v2/applications/${id}/admin-update`,
        data
      );
      return response.data;
    });
  },

  async adminUpdateApplicantProfile(applicationId: string, applicantId: string, data: Record<string, unknown>) {
    return safeAsync(async () => {
      const response = await apiClient.patch<ApiResponse<ApplicationDto>>(
        `/api/v2/applications/${applicationId}/applicants/${applicantId}/admin-update`,
        data
      );
      return response.data;
    });
  },

  async adminUpdateFormValues(
    applicationId: string,
    applicantId: string,
    formFields: Array<{ fieldId: string; fieldLabel: string; value?: string }>,
    submissionId?: string
  ) {
    return safeAsync(async () => {
      const response = await apiClient.patch<ApiResponse<ApplicationDto>>(
        `/api/v2/applications/${applicationId}/applicants/${applicantId}/form-values/admin-update`,
        { submissionId, formFields }
      );
      return response.data;
    });
  },

  async getApplicationFormWithSubmission(applicationId: string, applicantId?: string, submissionId?: string, applicationServiceId?: string) {
    return safeAsync(async () => {
      const queryParams = new URLSearchParams();
      if (applicantId) queryParams.set('applicantId', applicantId);
      if (submissionId) queryParams.set('submissionId', submissionId);
      if (applicationServiceId) queryParams.set('applicationServiceId', applicationServiceId);
      const queryString = queryParams.toString();
      const response = await apiClient.get<ApiResponse<ApplicationFormSubmissionDto>>(
        `/api/v2/applications/${applicationId}/form${queryString ? `?${queryString}` : ''}`
      );
      return response.data;
    });
  },

  async getApplicantServiceFormSubmission(
    applicationId: string,
    applicantId: string,
    variantId?: string
  ) {
    return safeAsync(async () => {
      const queryString = variantId ? `?variantId=${variantId}` : '';
      const response = await apiClient.get<ApiResponse<ApplicationFormSubmissionDto>>(
        `/api/v2/applications/${applicationId}/applicants/${applicantId}/form-submission${queryString}`
      );
      return response.data;
    });
  },

  async createFormSubmission(
    applicationId: string,
    formId: string,
    fieldValues: Array<{ fieldId: string; customLabel?: string; value?: string }>,
    applicantId?: string,
    applicationServiceId?: string
  ) {
    return safeAsync(async () => {
      const response = await apiClient.post<ApiResponse<string>>(
        `/api/v2/applications/${applicationId}/form-submissions`,
        { formId, applicantId, applicationServiceId, fieldValues }
      );
      return response.data;
    });
  },

  async updateFormSubmissionValues(
    applicationId: string,
    submissionId: string,
    fieldValues: Array<{ fieldId: string; customLabel?: string; value?: string }>,
    applicantId?: string
  ) {
    return safeAsync(async () => {
      const response = await apiClient.put<ApiResponse<string>>(
        `/api/v2/applications/${applicationId}/form-submissions/${submissionId}`,
        { applicantId, fieldValues }
      );
      return response.data;
    });
  },

  async calculateApplicationFees(
    applicationId: string,
    params?: {
      applicantId?: string;
      validityYears?: number;
      noOfUnits?: number;
      expirationDate?: string;
      additionalServicesCount?: number;
      noOfCopies?: number;
      noOfChannels?: number;
      bandwidthKHz?: number;
      spectrumAreaTier?: string;
      frequencyBand?: string;
      overrideAnnualSufRate?: number;
      includeAmateurRocCoCollection?: boolean;
      paymentStage?: string;
      element?: string;
    }
  ) {
    return safeAsync(async () => {
      const response = await apiClient.get<ApiResponse<FeeCalculationResultDto>>(
        `/api/v2/applications/${applicationId}/calculated-fees`,
        { params }
      );
      return response.data;
    });
  },

  async createSoa(applicationId: string, body?: CreateSoaRequest) {
    return safeAsync(async () => {
      const response = await apiClient.post(
        `/api/v2/applications/${applicationId}/soas`,
        body ?? {},
        { timeout: HEAVY_API_TIMEOUT_MS }
      );
      return response.data;
    });
  },

  async approveSoa(soaOrApplicationId: string, remarks?: string, opNumber?: string) {
    return safeAsync(async () => {
      const response = await apiClient.patch(
        `/api/v2/soas/${soaOrApplicationId}/approve`,
        { remarks, applicationId: soaOrApplicationId, opNumber },
        { timeout: HEAVY_API_TIMEOUT_MS }
      );
      return response.data;
    });
  },

  async updateSoaNumber(soaId: string, soaNumber: string, remarks?: string) {
    return safeAsync(async () => {
      const response = await apiClient.patch<ApiResponse<string>>(
        `/api/v2/soas/${soaId}/number`,
        { soaNumber, remarks }
      );
      return response.data;
    });
  },

  async updateOpNumber(
    opId: string,
    opNumber: string,
    remarks?: string,
    options?: { applicationId?: string; statementOfAccountId?: string }
  ) {
    return safeAsync(async () => {
      const response = await apiClient.patch<ApiResponse<string>>(
        `/api/v2/ops/${opId}/number`,
        {
          opNumber,
          remarks,
          applicationId: options?.applicationId,
          statementOfAccountId: options?.statementOfAccountId,
        }
      );
      return response.data;
    });
  },

  async returnSoa(soaOrApplicationId: string, remarks: string) {
    return safeAsync(async () => {
      const response = await apiClient.patch(
        `/api/v2/soas/${soaOrApplicationId}/return`,
        { remarks, applicationId: soaOrApplicationId }
      );
      return response.data;
    });
  },

  async verifyPayment(opId: string, body: VerifyPaymentRequest) {
    return safeAsync(async () => {
      const response = await apiClient.patch(
        `/api/v2/ops/${opId}/verify-payment`,
        body,
        { timeout: HEAVY_API_TIMEOUT_MS }
      );
      return response.data;
    });
  },

  async returnOp(opId: string, body: ReturnOpRequest) {
    return safeAsync(async () => {
      const response = await apiClient.patch(
        `/api/v2/ops/${opId}/return`,
        body
      );
      return response.data;
    });
  },

  async togglePin(id: string, isPinned?: boolean) {
    return safeAsync(async () => {
      const response = await apiClient.patch(
        `/api/v2/applications/${id}/pin`,
        { isPinned }
      );
      return response.data;
    });
  },

  async toggleArchive(id: string, isArchived?: boolean) {
    return safeAsync(async () => {
      const response = await apiClient.patch(
        `/api/v2/applications/${id}/archive`,
        { isArchived }
      );
      return response.data;
    });
  },

  async evaluate(id: string, remarks?: string) {
    return safeAsync(async () => {
      const response = await apiClient.patch(
        `/api/v2/applications/${id}/evaluate`,
        { remarks }
      );
      return response.data;
    });
  },

  async getApplicantRequirements(applicationId: string, applicantId: string) {
    return safeAsync(async () => {
      const response = await apiClient.get<ApiResponse<ApplicantRequirementItemDto[]>>(
        `/api/v2/applications/${applicationId}/applicants/${applicantId}/requirements`
      );
      return response.data;
    });
  },

  async uploadApplicantRequirement(
    applicationId: string,
    applicantId: string,
    payload: {
      requirementId?: string;
      serviceVariantRequirementId?: string;
      storedFileId: string;
      replaceExisting?: boolean;
      replaceSubmittedRequirementId?: string;
    }
  ) {
    return safeAsync(async () => {
      const response = await apiClient.post<ApiResponse<string>>(
        `/api/v2/applications/${applicationId}/applicants/${applicantId}/requirements`,
        payload
      );
      return response.data;
    });
  },

  async deleteApplicantRequirement(
    applicationId: string,
    applicantId: string,
    submittedRequirementId: string
  ) {
    return safeAsync(async () => {
      const response = await apiClient.delete<ApiResponse<boolean>>(
        `/api/v2/applications/${applicationId}/applicants/${applicantId}/requirements/${submittedRequirementId}`
      );
      return response.data;
    });
  },

  async issueApplication(id: string, body: IssueApplicationRequest) {
    return safeAsync(async () => {
      const response = await apiClient.post<ApiResponse<IssuedDocumentDetailDto>>(
        `/api/v2/applications/${id}/issue`,
        body,
        { timeout: HEAVY_API_TIMEOUT_MS }
      );
      return response.data;
    });
  },

  async saveIssuanceDraft(id: string, body: SaveIssuanceDraftRequest) {
    return safeAsync(async () => {
      const response = await apiClient.put<ApiResponse<IssuedDocumentDetailDto>>(
        `/api/v2/applications/${id}/issuance-draft`,
        body,
        { timeout: HEAVY_API_TIMEOUT_MS }
      );
      return response.data;
    });
  },

  async updateServiceNotes(id: string, body: UpdateApplicationServiceNotesRequest) {
    return safeAsync(async () => {
      const response = await apiClient.put<UpdateApplicationServiceNotesResult>(
        `/api/v2/applications/${id}/service-notes`,
        body
      );
      return response.data;
    });
  },

  async transitionIssuanceApproval(id: string, body: TransitionIssuanceApprovalRequest) {
    return safeAsync(async () => {
      const response = await apiClient.post<ApiResponse<IssuedDocumentDetailDto>>(
        `/api/v2/applications/${id}/issuance/transition`,
        body,
        { timeout: HEAVY_API_TIMEOUT_MS }
      );
      return response.data;
    });
  },

  async getNextDocumentNumbers(id: string) {
    return safeAsync(async () => {
      const response = await apiClient.get<ApiResponse<GeneratedDocumentNumbersDto>>(
        `/api/v2/applications/${id}/next-document-numbers`
      );
      return response.data;
    });
  },

  async submitPayment(id: string, body: SubmitPaymentRequest) {
    return safeAsync(async () => {
      const response = await apiClient.post<ApiResponse<boolean>>(
        `/api/v2/applications/${id}/submit-payment`,
        body,
        { timeout: HEAVY_API_TIMEOUT_MS }
      );
      return response.data;
    });
  },

  getSoaPrintUrl(
    applicationId: string,
    orNumber?: string,
    options?: { soaId?: string; applicantId?: string }
  ): string {
    const base = typeof apiClient.defaults.baseURL === 'string' ? apiClient.defaults.baseURL.trim().replace(/\/+$/, '') : '';
    const params = new URLSearchParams();
    if (typeof orNumber === 'string' && orNumber.trim().length > 0) params.set('orNumber', orNumber.trim());
    if (options?.soaId) params.set('soaId', options.soaId);
    if (options?.applicantId) params.set('applicantId', options.applicantId);
    const qs = params.toString();
    return `${base}/api/v2/applications/${applicationId}/soa/print${qs ? `?${qs}` : ''}`;
  },

  getSoaDownloadUrl(
    applicationId: string,
    orNumber?: string,
    options?: { soaId?: string; applicantId?: string }
  ): string {
    const base = typeof apiClient.defaults.baseURL === 'string' ? apiClient.defaults.baseURL.trim().replace(/\/+$/, '') : '';
    const params = new URLSearchParams();
    params.set('download', 'true');
    if (typeof orNumber === 'string' && orNumber.trim().length > 0) params.set('orNumber', orNumber.trim());
    if (options?.soaId) params.set('soaId', options.soaId);
    if (options?.applicantId) params.set('applicantId', options.applicantId);
    return `${base}/api/v2/applications/${applicationId}/soa/print?${params.toString()}`;
  },

  getOpPrintUrl(
    applicationId: string,
    orNumber?: string,
    options?: { opId?: string; soaId?: string; applicantId?: string }
  ): string {
    const base = typeof apiClient.defaults.baseURL === 'string' ? apiClient.defaults.baseURL.trim().replace(/\/+$/, '') : '';
    const params = new URLSearchParams();
    if (typeof orNumber === 'string' && orNumber.trim().length > 0) params.set('orNumber', orNumber.trim());
    if (options?.opId) params.set('opId', options.opId);
    if (options?.soaId) params.set('soaId', options.soaId);
    if (options?.applicantId) params.set('applicantId', options.applicantId);
    const qs = params.toString();
    return `${base}/api/v2/applications/${applicationId}/op/print${qs ? `?${qs}` : ''}`;
  },

  getOpDownloadUrl(
    applicationId: string,
    orNumber?: string,
    options?: { opId?: string; soaId?: string; applicantId?: string }
  ): string {
    const base = typeof apiClient.defaults.baseURL === 'string' ? apiClient.defaults.baseURL.trim().replace(/\/+$/, '') : '';
    const params = new URLSearchParams();
    params.set('download', 'true');
    if (typeof orNumber === 'string' && orNumber.trim().length > 0) params.set('orNumber', orNumber.trim());
    if (options?.opId) params.set('opId', options.opId);
    if (options?.soaId) params.set('soaId', options.soaId);
    if (options?.applicantId) params.set('applicantId', options.applicantId);
    return `${base}/api/v2/applications/${applicationId}/op/print?${params.toString()}`;
  },

  async previewSoaPdf(
    applicationId: string,
    orNumber?: string,
    options?: { soaId?: string; applicantId?: string }
  ) {
    return safeAsync(async () => {
      const params = new URLSearchParams();
      if (typeof orNumber === 'string' && orNumber.trim().length > 0) params.set('orNumber', orNumber.trim());
      if (options?.soaId) params.set('soaId', options.soaId);
      if (options?.applicantId) params.set('applicantId', options.applicantId);
      const qs = params.toString();
      const response = await apiClient.get<Blob>(
        `/api/v2/applications/${applicationId}/soa/print${qs ? `?${qs}` : ''}`,
        { responseType: 'blob', timeout: HEAVY_API_TIMEOUT_MS }
      );
      return response.data;
    });
  },

  async downloadSoaPdf(
    applicationId: string,
    orNumber?: string,
    options?: { soaId?: string; applicantId?: string }
  ) {
    return safeAsync(async () => {
      const params = new URLSearchParams();
      params.set('download', 'true');
      if (typeof orNumber === 'string' && orNumber.trim().length > 0) params.set('orNumber', orNumber.trim());
      if (options?.soaId) params.set('soaId', options.soaId);
      if (options?.applicantId) params.set('applicantId', options.applicantId);
      const response = await apiClient.get<Blob>(
        `/api/v2/applications/${applicationId}/soa/print?${params.toString()}`,
        { responseType: 'blob', timeout: HEAVY_API_TIMEOUT_MS }
      );
      return response.data;
    });
  },

  async previewOpPdf(
    applicationId: string,
    orNumber?: string,
    options?: { opId?: string; soaId?: string; applicantId?: string }
  ) {
    return safeAsync(async () => {
      const params = new URLSearchParams();
      if (typeof orNumber === 'string' && orNumber.trim().length > 0) params.set('orNumber', orNumber.trim());
      if (options?.opId) params.set('opId', options.opId);
      if (options?.soaId) params.set('soaId', options.soaId);
      if (options?.applicantId) params.set('applicantId', options.applicantId);
      const qs = params.toString();
      const response = await apiClient.get<Blob>(
        `/api/v2/applications/${applicationId}/op/print${qs ? `?${qs}` : ''}`,
        { responseType: 'blob', timeout: HEAVY_API_TIMEOUT_MS }
      );
      return response.data;
    });
  },

  async downloadOpPdf(
    applicationId: string,
    orNumber?: string,
    options?: { opId?: string; soaId?: string; applicantId?: string }
  ) {
    return safeAsync(async () => {
      const params = new URLSearchParams();
      params.set('download', 'true');
      if (typeof orNumber === 'string' && orNumber.trim().length > 0) params.set('orNumber', orNumber.trim());
      if (options?.opId) params.set('opId', options.opId);
      if (options?.soaId) params.set('soaId', options.soaId);
      if (options?.applicantId) params.set('applicantId', options.applicantId);
      const response = await apiClient.get<Blob>(
        `/api/v2/applications/${applicationId}/op/print?${params.toString()}`,
        { responseType: 'blob', timeout: HEAVY_API_TIMEOUT_MS }
      );
      return response.data;
    });
  },

  getOrPrintUrl(
    applicationId: string,
    orNumber?: string,
    template?: 'portrait' | 'landscape',
    payorName?: string,
    issueDate?: string
  ): string {
    const base = typeof apiClient.defaults.baseURL === 'string' ? apiClient.defaults.baseURL.trim().replace(/\/+$/, '') : '';
    const params = new URLSearchParams();
    if (orNumber) params.append('orNumber', orNumber);
    if (template) params.append('template', template);
    if (payorName) params.append('payorName', payorName);
    if (issueDate) params.append('issueDate', issueDate);
    const qs = params.toString();
    return `${base}/api/v2/applications/${applicationId}/or/print${qs ? `?${qs}` : ''}`;
  },

  getOrDownloadUrl(
    applicationId: string,
    orNumber?: string,
    template?: 'portrait' | 'landscape',
    payorName?: string,
    issueDate?: string
  ): string {
    const base = typeof apiClient.defaults.baseURL === 'string' ? apiClient.defaults.baseURL.trim().replace(/\/+$/, '') : '';
    const params = new URLSearchParams();
    params.append('download', 'true');
    if (orNumber) params.append('orNumber', orNumber);
    if (template) params.append('template', template);
    if (payorName) params.append('payorName', payorName);
    if (issueDate) params.append('issueDate', issueDate);
    return `${base}/api/v2/applications/${applicationId}/or/print?${params.toString()}`;
  },

  async previewOrPdf(
    applicationId: string,
    orNumber?: string,
    template?: 'portrait' | 'landscape',
    payorName?: string,
    issueDate?: string
  ) {
    return safeAsync(async () => {
      const response = await apiClient.get<Blob>(
        `/api/v2/applications/${applicationId}/or/print`,
        {
          params: {
            ...(orNumber ? { orNumber } : {}),
            ...(template ? { template } : {}),
            ...(payorName ? { payorName } : {}),
            ...(issueDate ? { issueDate } : {}),
          },
          responseType: 'blob',
          timeout: HEAVY_API_TIMEOUT_MS,
        }
      );
      return response.data;
    });
  },

  async downloadOrPdf(applicationId: string, orNumber?: string, template?: 'portrait' | 'landscape') {
    return safeAsync(async () => {
      const response = await apiClient.get<Blob>(
        `/api/v2/applications/${applicationId}/or/print`,
        {
          params: {
            download: true,
            ...(orNumber ? { orNumber } : {}),
            ...(template ? { template } : {}),
          },
          responseType: 'blob',
          timeout: HEAVY_API_TIMEOUT_MS,
        }
      );
      return response.data;
    });
  },

  getIssuedDocumentPrintUrl(applicationId: string, applicantId?: string): string {
    const base = typeof apiClient.defaults.baseURL === 'string' ? apiClient.defaults.baseURL.trim().replace(/\/+$/, '') : '';
    const query = isValidGuidString(applicantId) ? `?applicantId=${encodeURIComponent(applicantId.trim())}` : '';
    return `${base}/api/v2/applications/${applicationId}/issued-document/print${query}`;
  },

  getIssuedDocumentDownloadUrl(applicationId: string, applicantId?: string): string {
    const base = typeof apiClient.defaults.baseURL === 'string' ? apiClient.defaults.baseURL.trim().replace(/\/+$/, '') : '';
    const query = isValidGuidString(applicantId) ? `&applicantId=${encodeURIComponent(applicantId.trim())}` : '';
    return `${base}/api/v2/applications/${applicationId}/issued-document/print?download=true${query}`;
  },

  async previewIssuedDocumentPdf(
    applicationId: string,
    params?: IssuedDocumentPdfPreviewParams
  ) {
    return fetchPdfBlob(
      `/api/v2/applications/${applicationId}/issued-document/print`,
      sanitizeIssuedDocumentPdfParams(params),
      'Unable to generate the document preview. Please try again.'
    );
  },

  async downloadIssuedDocumentPdf(
    applicationId: string,
    params?: IssuedDocumentPdfPreviewParams
  ) {
    const cleanParams = sanitizeIssuedDocumentPdfParams(params);
    return fetchPdfBlob(
      `/api/v2/applications/${applicationId}/issued-document/print`,
      { ...(cleanParams ?? {}), download: true },
      'Unable to download the issued document. Please try again.'
    );
  },

  getApplicationFormPrintUrl(applicationId: string, applicantId?: string, formCode?: string): string {
    const base = typeof apiClient.defaults.baseURL === 'string' ? apiClient.defaults.baseURL.trim().replace(/\/+$/, '') : '';
    const queryParts: string[] = [];
    if (applicantId) queryParts.push(`applicantId=${encodeURIComponent(applicantId)}`);
    if (formCode) queryParts.push(`formCode=${encodeURIComponent(formCode)}`);
    const query = queryParts.length > 0 ? `?${queryParts.join('&')}` : '';
    return `${base}/api/v2/applications/${applicationId}/form/print${query}`;
  },

  getApplicationFormDownloadUrl(applicationId: string, applicantId?: string, formCode?: string): string {
    const base = typeof apiClient.defaults.baseURL === 'string' ? apiClient.defaults.baseURL.trim().replace(/\/+$/, '') : '';
    const queryParts: string[] = ['download=true'];
    if (applicantId) queryParts.push(`applicantId=${encodeURIComponent(applicantId)}`);
    if (formCode) queryParts.push(`formCode=${encodeURIComponent(formCode)}`);
    return `${base}/api/v2/applications/${applicationId}/form/print?${queryParts.join('&')}`;
  },

  async previewApplicationFormPdf(applicationId: string, applicantId?: string, formCode?: string) {
    const params: Record<string, string> = {};
    if (isValidGuidString(applicantId)) params.applicantId = applicantId.trim();
    if (formCode && formCode.trim().length > 0) params.formCode = formCode.trim();
    return fetchPdfBlob(
      `/api/v2/applications/${applicationId}/form/print`,
      Object.keys(params).length > 0 ? params : undefined,
      'Unable to generate the application form preview. Please try again.'
    );
  },

  async downloadApplicationFormPdf(applicationId: string, applicantId?: string, formCode?: string) {
    const params: Record<string, string | boolean> = { download: true };
    if (isValidGuidString(applicantId)) params.applicantId = applicantId.trim();
    if (formCode && formCode.trim().length > 0) params.formCode = formCode.trim();
    return fetchPdfBlob(
      `/api/v2/applications/${applicationId}/form/print`,
      params,
      'Unable to download the application form PDF. Please try again.'
    );
  },

  async getCombinationRequirements(
    serviceId: string,
    params: {
      primaryVariantId: string;
      secondaryVariantId?: string | null;
      includeModification?: boolean;
      includeDuplicate?: boolean;
      tenantId?: string | null;
    }
  ) {
    return safeAsync(async () => {
      const queryParams: Record<string, string | boolean> = {
        primaryVariantId: params.primaryVariantId,
      };
      if (params.secondaryVariantId) {
        queryParams.secondaryVariantId = params.secondaryVariantId;
      }
      if (params.includeModification === true) {
        queryParams.includeModification = true;
      }
      if (params.includeDuplicate === true) {
        queryParams.includeDuplicate = true;
      }
      if (params.tenantId) {
        queryParams.tenantId = params.tenantId;
      }
      const response = await apiClient.get<ApiResponse<CombinationRequirementsResultDto>>(
        `/api/v2/services/${serviceId}/combination-requirements`,
        { params: queryParams }
      );
      return response.data.data;
    });
  },
};


