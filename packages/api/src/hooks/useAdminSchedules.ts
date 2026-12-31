import useSWR from 'swr';
import { apiClient } from '../apiClient';
import { PaginatedApiResponse, ScheduleItemDto } from '../types';
import { resolveEffectiveTenantId } from '../utils/tenantUtils';

export interface UseAdminSchedulesParams {
  tenantId?: string;
  serviceId?: string;
  pageNumber?: number;
  pageSize?: number;
}

export interface UseAdminSchedulesReturn {
  schedules: ScheduleItemDto[];
  totalCount: number;
  totalPages: number;
  pageNumber: number;
  pageSize: number;
  isLoading: boolean;
  isError: boolean;
  refetch: () => Promise<PaginatedApiResponse<ScheduleItemDto> | undefined>;
}

export function useAdminSchedules(params?: UseAdminSchedulesParams | null): UseAdminSchedulesReturn {
  const isDisabled = params === undefined || params === null;
  const searchParams = new URLSearchParams();
  const effectiveTenantId = isDisabled ? null : resolveEffectiveTenantId(params.tenantId);
  if (effectiveTenantId !== null) {
    searchParams.append('tenantId', effectiveTenantId);
  }
  if (!isDisabled && params.serviceId !== undefined && params.serviceId !== null && params.serviceId.trim().length > 0) {
    searchParams.append('serviceId', params.serviceId.trim());
  }
  if (!isDisabled && params.pageNumber !== undefined && params.pageNumber !== null && params.pageNumber > 0) {
    searchParams.append('pageNumber', params.pageNumber.toString());
  }
  if (!isDisabled && params.pageSize !== undefined && params.pageSize !== null && params.pageSize > 0) {
    searchParams.append('pageSize', params.pageSize.toString());
  }

  const queryString = searchParams.toString();
  const endpoint = isDisabled
    ? null
    : `/api/v2/schedules${queryString.length > 0 ? `?${queryString}` : ''}`;

  const { data, error, isLoading, mutate } = useSWR<PaginatedApiResponse<ScheduleItemDto>>(
    endpoint,
    async (url: string) => {
      const res = await apiClient.get<PaginatedApiResponse<ScheduleItemDto>>(url);
      return res.data;
    },
    { revalidateOnFocus: false }
  );

  return {
    schedules: data?.data ?? [],
    totalCount: data?.totalCount ?? 0,
    totalPages: data?.totalPages ?? 1,
    pageNumber: data?.pageNumber ?? (params?.pageNumber ?? 1),
    pageSize: data?.pageSize ?? (params?.pageSize ?? 10),
    isLoading,
    isError: Boolean(error),
    refetch: mutate,
  };
}
