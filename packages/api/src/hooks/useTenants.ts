import useSWR from 'swr';
import { apiClient } from '../apiClient';
import { Tenant, UpdateTenantCommand, PaginatedApiResponse } from '../types';
import { resolveEffectiveTenantId } from '../utils/tenantUtils';

export interface UseTenantsReturn {
  tenants: Tenant[];
  isLoading: boolean;
  isError: boolean;
  refetch: () => Promise<PaginatedApiResponse<Tenant> | undefined>;
}

export interface UseTenantByIdReturn {
  tenant: Tenant | null;
  isLoading: boolean;
  isError: boolean;
  refetch: () => Promise<Tenant | null | undefined>;
}

function isTenant(value: unknown): value is Tenant {
  if (typeof value !== 'object' || value === null) return false;
  return (
    typeof Reflect.get(value, 'id') === 'string' &&
    typeof Reflect.get(value, 'name') === 'string' &&
    typeof Reflect.get(value, 'code') === 'string'
  );
}

const fetcher = (url: string) => apiClient.get<PaginatedApiResponse<Tenant>>(url).then((res) => res.data);

const singleTenantFetcher = async (url: string): Promise<Tenant | null> => {
  const res = await apiClient.get<unknown>(url);
  const payload = res.data;
  if (isTenant(payload)) {
    return payload;
  }
  if (typeof payload === 'object' && payload !== null) {
    const nested = Reflect.get(payload, 'data');
    if (isTenant(nested)) {
      return nested;
    }
  }
  return null;
};

export function useTenants(pageSize = 100): UseTenantsReturn {
  const { data, error, isLoading, mutate } = useSWR<PaginatedApiResponse<Tenant>>(
    `/api/v2/tenants?pageNumber=1&pageSize=${pageSize}&isActive=true`,
    fetcher,
    {
      revalidateOnFocus: false,
      dedupingInterval: 10000,
    }
  );

  const tenants = Array.isArray(data?.data) ? data.data : [];

  return {
    tenants,
    isLoading,
    isError: Boolean(error),
    refetch: mutate,
  };
}

export function useTenantById(tenantId?: string): UseTenantByIdReturn {
  const effectiveTenantId = resolveEffectiveTenantId(tenantId);
  const key =
    effectiveTenantId !== null && effectiveTenantId.length > 0
      ? `/api/v2/tenants/${encodeURIComponent(effectiveTenantId)}`
      : null;

  const { data, error, isLoading, mutate } = useSWR<Tenant | null>(
    key,
    singleTenantFetcher,
    {
      revalidateOnFocus: false,
      dedupingInterval: 10000,
    }
  );

  return {
    tenant: data ?? null,
    isLoading,
    isError: Boolean(error),
    refetch: mutate,
  };
}

export async function updateTenant(payload: UpdateTenantCommand): Promise<Tenant> {
  const response = await apiClient.put<unknown>(
    `/api/v2/tenants/${encodeURIComponent(payload.id)}`,
    payload
  );
  const data = response.data;
  if (isTenant(data)) {
    return data;
  }
  if (typeof data === 'object' && data !== null) {
    const nested = Reflect.get(data, 'data');
    if (isTenant(nested)) {
      return nested;
    }
  }
  return {
    id: payload.id,
    name: payload.name,
    code: payload.code,
    description: payload.description ?? null,
    isActive: payload.isActive,
    regionId: payload.regionId,
  };
}
