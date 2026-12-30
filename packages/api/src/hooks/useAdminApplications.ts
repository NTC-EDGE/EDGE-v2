import useSWR, { mutate as globalMutate } from 'swr';
import { apiClient } from '../apiClient';
import { matchesSwrKeyPrefix, emitRealtimeDomainEvent } from '../services/apiActivityTracker';
import {
  ApiResponse,
  ApplicationDto,
  ApplicationSummaryDto,
  PagedApplicationListDto,
  ApplicationActivityDto,
  PagedApplicationActivitiesDto,
} from '../types';
import { resolveEffectiveTenantId } from '../utils/tenantUtils';

/**
 * Revalidates all SWR caches matching the applications API (/api/v2/applications)
 * and pending payments (/api/v2/receipts/pending-payments), ensuring the queue list,
 * activity feed, dashboard metrics, cashier queue, and detail views immediately update
 * when application status, SOA data, or review evaluation data changes.
 */
export async function mutateApplications(applicationId?: string): Promise<void> {
  const trimmedId = typeof applicationId === 'string' ? applicationId.trim() : '';
  const detailKey = trimmedId.length > 0 ? `/api/v2/applications/${trimmedId}` : null;
  let detailUpdatedDirectly = false;

  if (detailKey !== null) {
    try {
      const freshResponse = await apiClient.get<ApiResponse<ApplicationDto>>(detailKey, {
        headers: {
          'Cache-Control': 'no-cache',
          Pragma: 'no-cache',
        },
      });
      if (freshResponse.data !== undefined && freshResponse.data !== null) {
        await globalMutate(detailKey, freshResponse.data, { revalidate: false });
        detailUpdatedDirectly = true;
      }
    } catch {
      // Fall back to standard SWR revalidation below if direct refresh fails
    }
  }

  await globalMutate(
    (key: unknown) => {
      if (detailUpdatedDirectly && typeof key === 'string' && key === detailKey) {
        return false;
      }
      return matchesSwrKeyPrefix(key, [
        '/api/v2/applications',
        '/api/v2/receipts',
        '/api/v2/orders-of-payment',
      ]);
    },
    undefined,
    { revalidate: true }
  );

  emitRealtimeDomainEvent('applications');
  emitRealtimeDomainEvent('receipts');

  if (detailKey !== null && !detailUpdatedDirectly) {
    await globalMutate(detailKey);
  }
}

export interface UseAdminApplicationsOptions {
  enabled?: boolean;
  refreshInterval?: number;
  revalidateOnFocus?: boolean;
  revalidateIfStale?: boolean;
  dedupingInterval?: number;
}

export function useAdminApplications(
  params?: {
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
  },
  options?: UseAdminApplicationsOptions
) {
  const searchParams = new URLSearchParams();
  if (params?.queueTab) searchParams.set('queueTab', params.queueTab);
  if (params?.scope) searchParams.set('scope', params.scope);
  if (params?.status) searchParams.set('status', params.status);
  if (params?.pageNumber) searchParams.set('pageNumber', params.pageNumber.toString());
  if (params?.pageSize) searchParams.set('pageSize', params.pageSize.toString());
  if (params?.searchTerm) searchParams.set('searchTerm', params.searchTerm);
  if (params?.mode) searchParams.set('mode', params.mode);
  const effectiveTenantId = resolveEffectiveTenantId(params?.tenantId);
  if (effectiveTenantId) searchParams.set('tenantId', effectiveTenantId);
  if (params?.role) searchParams.set('role', params.role);
  if (params?.assignedTo) searchParams.set('assignedTo', params.assignedTo);
  if (params?.fieldOffice) searchParams.set('fieldOffice', params.fieldOffice);

  const queryString = searchParams.toString();
  const key = options?.enabled === false
    ? null
    : `/api/v2/applications${queryString ? `?${queryString}` : ''}`;

  const { data, error, isLoading, mutate } = useSWR<
    ApiResponse<PagedApplicationListDto | ApplicationSummaryDto[]>
  >(
    key,
    async (url: string) => {
      const res = await apiClient.get<ApiResponse<PagedApplicationListDto | ApplicationSummaryDto[]>>(url);
      return res.data;
    },
    {
      revalidateOnFocus: options?.revalidateOnFocus ?? true,
      revalidateIfStale: options?.revalidateIfStale ?? true,
      refreshInterval: options?.refreshInterval,
      dedupingInterval: options?.dedupingInterval ?? 1500,
    }
  );

  const payloadData = data?.data;
  const applications: ApplicationSummaryDto[] = Array.isArray(payloadData)
    ? payloadData
    : Array.isArray(payloadData?.items)
    ? payloadData.items
    : [];

  const pagination = payloadData && !Array.isArray(payloadData)
    ? {
        pageNumber: payloadData.pageNumber ?? 1,
        pageSize: payloadData.pageSize ?? 10,
        totalCount: payloadData.totalCount ?? applications.length,
        totalPages: payloadData.totalPages ?? 1,
        hasPreviousPage: Boolean(payloadData.hasPreviousPage),
        hasNextPage: Boolean(payloadData.hasNextPage),
        statistics: payloadData.statistics,
      }
    : null;

  return {
    applications,
    pagination,
    statistics: pagination?.statistics,
    isLoading,
    isError: Boolean(error),
    refetch: mutate,
  };
}

export function useApplicationActivities(
  params?: {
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
  },
  options?: UseAdminApplicationsOptions
) {
  const searchParams = new URLSearchParams();
  if (params?.queueTab) searchParams.set('queueTab', params.queueTab);
  if (params?.scope) searchParams.set('scope', params.scope);
  if (params?.status) searchParams.set('status', params.status);
  if (params?.pageNumber) searchParams.set('pageNumber', params.pageNumber.toString());
  if (params?.pageSize) searchParams.set('pageSize', params.pageSize.toString());
  if (params?.searchTerm) searchParams.set('searchTerm', params.searchTerm);
  if (params?.mode) searchParams.set('mode', params.mode);
  const effectiveTenantId = resolveEffectiveTenantId(params?.tenantId);
  if (effectiveTenantId) searchParams.set('tenantId', effectiveTenantId);
  if (params?.role) searchParams.set('role', params.role);
  if (params?.assignedTo) searchParams.set('assignedTo', params.assignedTo);
  if (params?.fieldOffice) searchParams.set('fieldOffice', params.fieldOffice);

  const queryString = searchParams.toString();
  const key = options?.enabled === false
    ? null
    : `/api/v2/applications/activities${queryString ? `?${queryString}` : ''}`;

  const { data, error, isLoading, mutate } = useSWR<
    ApiResponse<PagedApplicationActivitiesDto>
  >(
    key,
    async (url: string) => {
      const res = await apiClient.get<ApiResponse<PagedApplicationActivitiesDto>>(url);
      return res.data;
    },
    {
      revalidateOnFocus: options?.revalidateOnFocus ?? true,
      revalidateIfStale: options?.revalidateIfStale ?? true,
      refreshInterval: options?.refreshInterval,
      dedupingInterval: options?.dedupingInterval ?? 1500,
    }
  );

  const payloadData = data?.data;
  const applications: ApplicationActivityDto[] = Array.isArray(payloadData?.items)
    ? payloadData.items
    : [];

  const pagination = payloadData
    ? {
        pageNumber: payloadData.pageNumber ?? 1,
        pageSize: payloadData.pageSize ?? 15,
        totalCount: payloadData.totalCount ?? applications.length,
        totalPages: payloadData.totalPages ?? 1,
        hasPreviousPage: Boolean(payloadData.hasPreviousPage),
        hasNextPage: Boolean(payloadData.hasNextPage),
      }
    : null;

  return {
    applications,
    pagination,
    isLoading,
    isError: Boolean(error),
    refetch: mutate,
  };
}
