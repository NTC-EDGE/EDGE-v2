import { useSWRConfig } from 'swr';
import { useApi } from './api';
import { ServiceCategory, ServiceItem, ServiceVariantItem } from './catalogService';

export interface FormFieldApiDto {
  fieldId: string;
  fieldKey?: string;
  label: string;
  type: string;
  isRequired: boolean;
  orderIndex: number;
  validationRules?: string;
  visibilityCondition?: string;
}

export interface FormFieldKeyEntryApiDto {
  fieldId: string;
  fieldKey: string;
}

export type FormExportScope = 'all' | 'service' | 'form' | 'variant';

export interface ExportedServiceRefApiDto {
  serviceIdHint?: string | null;
  code?: string | null;
  name: string;
}

export interface ExportedVariantRefApiDto {
  serviceVariantIdHint?: string | null;
  type: string;
  description?: string | null;
  isIndividual: boolean;
}

export interface ExportedFieldApiDto {
  fieldKey: string;
  canonicalFieldIdHint?: string | null;
  label: string;
  type: string;
  isRequired: boolean;
  orderIndex: number;
  validationRules?: string | null;
  visibilityCondition?: string | null;
}

export interface ExportedSectionApiDto {
  key: string;
  title: string;
  required: boolean;
  orderIndex: number;
  visibilityCondition?: string | null;
  metadataJson?: string | null;
  fields: ExportedFieldApiDto[];
}

export interface ExportedFormItemApiDto {
  formKey: string;
  name: string;
  version: string;
  categorySelectionRequired: boolean;
  isVariantForm: boolean;
  service: ExportedServiceRefApiDto;
  variant?: ExportedVariantRefApiDto | null;
  sections: ExportedSectionApiDto[];
}

export interface FormExportPackageApiDto {
  schemaVersion: string;
  exportedAtUtc: string;
  scope: string;
  includeCustomizedVariants: boolean;
  forms: ExportedFormItemApiDto[];
}

export type FormImportPublishMode = 'create_draft' | 'update_active';

export interface FormImportOptionsApiDto {
  publishMode: FormImportPublishMode;
  targetServiceIdOverride?: string | null;
  targetVariantIdOverride?: string | null;
  skipUnmatched: boolean;
}

export interface FormImportRequestPayload {
  package: FormExportPackageApiDto;
  options: FormImportOptionsApiDto;
}

export interface FormImportPreviewItemApiDto {
  index: number;
  formKey: string;
  formName: string;
  sourceVersion: string;
  isVariantForm: boolean;
  sourceServiceLabel: string;
  sourceVariantLabel?: string | null;
  isMatched: boolean;
  matchedServiceId?: string | null;
  matchedServiceName?: string | null;
  matchedServiceCode?: string | null;
  matchedVariantId?: string | null;
  matchedVariantLabel?: string | null;
  plannedAction: string;
  plannedVersion: string;
  sectionsCount: number;
  fieldsCount: number;
  fieldsReusedCount: number;
  fieldsCreatedCount: number;
  warnings: string[];
  errors: string[];
}

export interface FormImportPreviewResultApiDto {
  canImport: boolean;
  publishMode: string;
  totalFormsInPackage: number;
  importableFormsCount: number;
  unmatchedFormsCount: number;
  globalErrors: string[];
  items: FormImportPreviewItemApiDto[];
}

export interface FormImportItemResultApiDto {
  formKey: string;
  formName: string;
  isVariantForm: boolean;
  imported: boolean;
  formId?: string | null;
  version: string;
  isActive: boolean;
  targetServiceName?: string | null;
  targetVariantLabel?: string | null;
  fieldsReusedCount: number;
  fieldsCreatedCount: number;
  skipReason?: string | null;
}

export interface FormImportCommitResultApiDto {
  importedCount: number;
  skippedCount: number;
  totalFieldsReused: number;
  totalFieldsCreated: number;
  items: FormImportItemResultApiDto[];
}

export interface FormSectionApiDto {
  key: string;
  title: string;
  required: boolean;
  orderIndex: number;
  visibilityCondition?: string;
  metadataJson?: string;
  fields: FormFieldApiDto[];
}

export interface FormVersionSummaryApiDto {
  formId: string;
  key?: string;
  serviceVariantId?: string;
  version: string;
  name?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt?: string;
  sectionsCount: number;
  fieldsCount: number;
}

export interface FormSummaryApiDto {
  formId: string;
  key?: string;
  serviceId: string;
  serviceCategoryId?: string;
  serviceName?: string;
  serviceCode?: string;
  name?: string;
  description?: string;
  version: string;
  isActive?: boolean;
  categorySelectionRequired?: boolean;
  linkedVariantsCount?: number;
  customizedVariantIds?: string[];
  createdAt?: string;
  updatedAt?: string;
  availableVersions?: FormVersionSummaryApiDto[];
}

export interface FormFilterOptionsApiDto {
  categories: ServiceCategory[];
  services: ServiceItem[];
}

export interface FormWorkspaceApiDto {
  form: FormApiDto;
  linkedServices: ServiceItem[];
  serviceVariants: ServiceVariantItem[];
}

export interface FormApiDto {
  formId: string;
  key?: string;
  serviceId: string;
  serviceName?: string;
  serviceCode?: string;
  serviceVariantId?: string;
  serviceVariantName?: string;
  baseFormId?: string;
  baseFormKey?: string;
  name?: string;
  version: string;
  isActive?: boolean;
  categorySelectionRequired?: boolean;
  createdAt?: string;
  updatedAt?: string;
  isCustomized?: boolean;
  linkedVariantsCount?: number;
  customizedVariantIds?: string[];
  sections: FormSectionApiDto[];
  availableVersions?: FormVersionSummaryApiDto[];
}

export interface CreateFormRequest {
  serviceId: string;
  key?: string;
  serviceVariantId?: string;
  baseFormId?: string;
  name?: string;
  version: string;
  isActive?: boolean;
  categorySelectionRequired: boolean;
  sections?: FormSectionApiDto[];
}

export interface UpdateFormRequest {
  id: string;
  formId?: string;
  createNewVersion?: boolean;
  serviceId: string;
  key?: string;
  serviceVariantId?: string;
  baseFormId?: string;
  name?: string;
  version: string;
  isActive?: boolean;
  categorySelectionRequired: boolean;
  propagateToCustomizedVariants?: boolean;
  propagateToAllVariants?: boolean;
  sections?: FormSectionApiDto[];
}

export interface DuplicateFormRequest {
  id: string;
  version?: string;
}

export interface FormApiResponse<T> {
  succeeded: boolean;
  message?: string;
  data: T;
}

export interface PaginatedFormApiResponse<T> {
  succeeded: boolean;
  message?: string;
  data: T[];
  pageNumber: number;
  pageSize: number;
  totalPages: number;
  totalCount: number;
}

export function useFormBuilderService() {
  const { useQuery, get, post, put, del } = useApi();
  const { mutate: mutateGlobal } = useSWRConfig();

  const invalidateFeeRuleCaches = () => {
    void mutateGlobal(
      (key: unknown) =>
        typeof key === 'string' &&
        (key.includes('/api/v2/fees/variants/') ||
          key.includes('/api/v2/fees/computation-rules/') ||
          key.includes('/api/v2/forms/field-keys')),
      undefined,
      { revalidate: true }
    );
  };

  const useGlobalFieldKeys = (enabled = true) => {
    return useQuery<FormApiResponse<FormFieldKeyEntryApiDto[]>>(
      enabled ? '/api/v2/forms/field-keys' : null,
      { revalidateOnFocus: false, dedupingInterval: 15000 }
    );
  };

  const useForms = (
    pageNumber = 1,
    pageSize = 50,
    searchTerm?: string,
    serviceId?: string,
    serviceVariantId?: string,
    formKey?: string,
    serviceCategoryId?: string,
    isActive?: boolean,
    enabled = true
  ) => {
    if (!enabled) {
      return useQuery<PaginatedFormApiResponse<FormApiDto>>(null);
    }
    const params = new URLSearchParams();
    params.append('pageNumber', pageNumber.toString());
    params.append('pageSize', pageSize.toString());
    if (searchTerm !== undefined && searchTerm !== null && searchTerm.trim().length > 0) {
      params.append('searchTerm', searchTerm.trim());
    }
    if (serviceId !== undefined && serviceId !== null && serviceId.trim().length > 0) {
      params.append('serviceId', serviceId.trim());
    }
    if (serviceVariantId !== undefined && serviceVariantId !== null && serviceVariantId.trim().length > 0) {
      params.append('serviceVariantId', serviceVariantId.trim());
    }
    if (formKey !== undefined && formKey !== null && formKey.trim().length > 0) {
      params.append('formKey', formKey.trim());
    }
    if (serviceCategoryId !== undefined && serviceCategoryId !== null && serviceCategoryId.trim().length > 0) {
      params.append('serviceCategoryId', serviceCategoryId.trim());
    }
    if (isActive !== undefined && isActive !== null) {
      params.append('isActive', String(isActive));
    }
    return useQuery<PaginatedFormApiResponse<FormApiDto>>(
      `/api/v2/forms?${params.toString()}`,
      { revalidateOnFocus: false, keepPreviousData: true, dedupingInterval: 10000 }
    );
  };

  const useFormSummaries = (
    pageNumber = 1,
    pageSize = 50,
    searchTerm?: string,
    serviceId?: string,
    formKey?: string,
    serviceCategoryId?: string,
    isActive?: boolean,
    enabled = true
  ) => {
    if (!enabled) {
      return useQuery<PaginatedFormApiResponse<FormSummaryApiDto>>(null);
    }
    const params = new URLSearchParams();
    params.append('pageNumber', pageNumber.toString());
    params.append('pageSize', pageSize.toString());
    if (searchTerm !== undefined && searchTerm !== null && searchTerm.trim().length > 0) {
      params.append('searchTerm', searchTerm.trim());
    }
    if (serviceId !== undefined && serviceId !== null && serviceId.trim().length > 0) {
      params.append('serviceId', serviceId.trim());
    }
    if (formKey !== undefined && formKey !== null && formKey.trim().length > 0) {
      params.append('formKey', formKey.trim());
    }
    if (serviceCategoryId !== undefined && serviceCategoryId !== null && serviceCategoryId.trim().length > 0) {
      params.append('serviceCategoryId', serviceCategoryId.trim());
    }
    if (isActive !== undefined && isActive !== null) {
      params.append('isActive', String(isActive));
    }
    return useQuery<PaginatedFormApiResponse<FormSummaryApiDto>>(
      `/api/v2/forms/summaries?${params.toString()}`,
      { revalidateOnFocus: false, keepPreviousData: true, dedupingInterval: 10000 }
    );
  };

  const useFormFilterOptions = (enabled = false) => {
    return useQuery<FormApiResponse<FormFilterOptionsApiDto>>(
      enabled ? '/api/v2/forms/filter-options' : null,
      { revalidateOnFocus: false, dedupingInterval: 60000 }
    );
  };

  const getFormWorkspace = async (id: string): Promise<FormApiResponse<FormWorkspaceApiDto>> => {
    return get<FormApiResponse<FormWorkspaceApiDto>>(`/api/v2/forms/${id}/workspace`);
  };

  const useFormById = (id?: string) => {
    return useQuery<FormApiResponse<FormApiDto>>(id ? `/api/v2/forms/${id}` : null);
  };

  const useFormByServiceId = (serviceId?: string, variantId?: string, formKey?: string) => {
    const params = new URLSearchParams();
    if (variantId) params.append('variantId', variantId);
    if (formKey) params.append('formKey', formKey);
    const qs = params.toString();
    return useQuery<FormApiResponse<FormApiDto>>(
      serviceId ? `/api/v2/services/${serviceId}/form${qs ? `?${qs}` : ''}` : null
    );
  };

  const getFormById = async (id: string): Promise<FormApiResponse<FormApiDto>> => {
    return get<FormApiResponse<FormApiDto>>(`/api/v2/forms/${id}`);
  };

  const getFormByServiceId = async (
    serviceId: string,
    variantId?: string,
    formKey?: string
  ): Promise<FormApiResponse<FormApiDto>> => {
    const params = new URLSearchParams();
    if (variantId) params.append('variantId', variantId);
    if (formKey) params.append('formKey', formKey);
    const qs = params.toString();
    return get<FormApiResponse<FormApiDto>>(`/api/v2/services/${serviceId}/form${qs ? `?${qs}` : ''}`);
  };

  const createForm = async (request: CreateFormRequest): Promise<FormApiDto> => {
    const res = await post<FormApiDto, CreateFormRequest>('/api/v2/forms', request);
    invalidateFeeRuleCaches();
    return res;
  };

  const updateForm = async (id: string, request: UpdateFormRequest): Promise<FormApiResponse<FormApiDto>> => {
    const res = await put<FormApiResponse<FormApiDto>, UpdateFormRequest>(`/api/v2/forms/${id}`, request);
    if (res.succeeded) invalidateFeeRuleCaches();
    return res;
  };

  const deleteForm = async (id: string): Promise<FormApiResponse<boolean>> => {
    const res = await del<FormApiResponse<boolean>>(`/api/v2/forms/${id}`);
    if (res.succeeded) invalidateFeeRuleCaches();
    return res;
  };

  const duplicateForm = async (id: string, version?: string): Promise<FormApiResponse<FormApiDto>> => {
    const res = await post<FormApiResponse<FormApiDto>, DuplicateFormRequest>(`/api/v2/forms/${id}/duplicate`, { id, version });
    if (res.succeeded) invalidateFeeRuleCaches();
    return res;
  };

  const activateForm = async (
    id: string,
    propagateToAllVariants = false
  ): Promise<FormApiResponse<FormApiDto>> => {
    const res = await post<FormApiResponse<FormApiDto>, { propagateToAllVariants: boolean }>(
      `/api/v2/forms/${id}/activate`,
      { propagateToAllVariants }
    );
    if (res.succeeded) invalidateFeeRuleCaches();
    return res;
  };

  const getVariantForm = async (
    variantId: string,
    formId?: string
  ): Promise<FormApiResponse<FormApiDto>> => {
    const qs = formId ? `?formId=${encodeURIComponent(formId)}` : '';
    return get<FormApiResponse<FormApiDto>>(`/api/v2/service-variants/${variantId}/form${qs}`);
  };

  const saveVariantForm = async (
    variantId: string,
    request: UpdateFormRequest
  ): Promise<FormApiResponse<FormApiDto>> => {
    const res = await put<FormApiResponse<FormApiDto>, UpdateFormRequest>(
      `/api/v2/service-variants/${variantId}/form`,
      request
    );
    if (res.succeeded) invalidateFeeRuleCaches();
    return res;
  };

  const activateVariantForm = async (
    variantId: string,
    isActive = true
  ): Promise<FormApiResponse<boolean>> => {
    const res = await post<FormApiResponse<boolean>, { isActive: boolean }>(
      `/api/v2/service-variants/${variantId}/form/activate`,
      { isActive }
    );
    if (res.succeeded) invalidateFeeRuleCaches();
    return res;
  };

  const revertVariantForm = async (variantId: string): Promise<FormApiResponse<boolean>> => {
    const res = await del<FormApiResponse<boolean>>(`/api/v2/service-variants/${variantId}/form`);
    if (res.succeeded) invalidateFeeRuleCaches();
    return res;
  };

  const exportForms = async (params: {
    scope: FormExportScope;
    formId?: string;
    serviceId?: string;
    serviceVariantId?: string;
    includeCustomizedVariants?: boolean;
  }): Promise<FormApiResponse<FormExportPackageApiDto>> => {
    const qs = new URLSearchParams();
    qs.append('scope', params.scope);
    if (params.formId) qs.append('formId', params.formId);
    if (params.serviceId) qs.append('serviceId', params.serviceId);
    if (params.serviceVariantId) qs.append('serviceVariantId', params.serviceVariantId);
    qs.append('includeCustomizedVariants', String(params.includeCustomizedVariants ?? true));
    return get<FormApiResponse<FormExportPackageApiDto>>(`/api/v2/forms/export?${qs.toString()}`);
  };

  const previewImportForms = async (
    payload: FormImportRequestPayload
  ): Promise<FormApiResponse<FormImportPreviewResultApiDto>> => {
    return post<FormApiResponse<FormImportPreviewResultApiDto>, FormImportRequestPayload>(
      '/api/v2/forms/import/preview',
      payload
    );
  };

  const importForms = async (
    payload: FormImportRequestPayload
  ): Promise<FormApiResponse<FormImportCommitResultApiDto>> => {
    const res = await post<FormApiResponse<FormImportCommitResultApiDto>, FormImportRequestPayload>(
      '/api/v2/forms/import',
      payload
    );
    if (res.succeeded) invalidateFeeRuleCaches();
    return res;
  };

  return {
    useForms,
    useFormSummaries,
    useFormFilterOptions,
    useGlobalFieldKeys,
    useFormById,
    useFormByServiceId,
    getFormById,
    getFormWorkspace,
    getFormByServiceId,
    createForm,
    updateForm,
    deleteForm,
    duplicateForm,
    activateForm,
    getVariantForm,
    saveVariantForm,
    activateVariantForm,
    revertVariantForm,
    exportForms,
    previewImportForms,
    importForms,
  };
}
