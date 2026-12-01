import { useApi } from './api';
import { ApiResponse, PaginatedApiResponse } from './catalogService';
import { buildServiceInformationsQueryUrl } from './serviceInformationQueryUtils';

export { buildServiceInformationsQueryUrl } from './serviceInformationQueryUtils';

export interface ServiceInformationItem {
  id: string;
  serviceId: string;
  categoryName: string;
  serviceTitle: string;
  information: string;
  whoMayAvail: string;
}

export interface CreateServiceInformationRequest {
  serviceId: string;
  information: string;
  whoMayAvail: string;
}

export interface UpdateServiceInformationRequest {
  id: string;
  serviceId: string;
  information: string;
  whoMayAvail: string;
}

export function useServiceInformationService() {
  const { useQuery, get, post, put, del } = useApi();

  const useServiceInformations = (
    pageNumber: number = 1,
    pageSize: number = 10,
    search?: string,
    serviceId?: string,
    serviceCategoryId?: string,
    enabled: boolean = true
  ) => {
    const url = enabled
      ? buildServiceInformationsQueryUrl({
          pageNumber,
          pageSize,
          search,
          serviceId,
          serviceCategoryId,
        })
      : null;

    const queryResult = useQuery<PaginatedApiResponse<ServiceInformationItem>>(url);

    return {
      data: queryResult.data?.data ?? [],
      totalCount: queryResult.data?.totalCount ?? 0,
      totalPages: queryResult.data?.totalPages ?? 1,
      isLoading: queryResult.isLoading,
      error: queryResult.error,
      mutate: queryResult.mutate,
    };
  };

  const getServiceInformationById = async (
    id: string
  ): Promise<ApiResponse<ServiceInformationItem>> => {
    return get<ApiResponse<ServiceInformationItem>>(`/api/v2/service-informations/${id}`);
  };

  const createServiceInformation = async (
    request: CreateServiceInformationRequest
  ): Promise<ApiResponse<string>> => {
    return post<ApiResponse<string>, CreateServiceInformationRequest>(
      '/api/v2/service-informations',
      request
    );
  };

  const updateServiceInformation = async (
    id: string,
    request: UpdateServiceInformationRequest
  ): Promise<ApiResponse<string>> => {
    return put<ApiResponse<string>, UpdateServiceInformationRequest>(
      `/api/v2/service-informations/${id}`,
      request
    );
  };

  const deleteServiceInformation = async (id: string): Promise<ApiResponse<string>> => {
    return del<ApiResponse<string>>(`/api/v2/service-informations/${id}`);
  };

  return {
    useServiceInformations,
    getServiceInformationById,
    createServiceInformation,
    updateServiceInformation,
    deleteServiceInformation,
  };
}
