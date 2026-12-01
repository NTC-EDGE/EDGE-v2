import useSWR from 'swr';
import {
  DEFAULT_CLIENT_SERVICE_VISIBILITY_SUMMARY,
  DEFAULT_SERVICE_VISIBILITY,
  DEFAULT_TENANT_CONFIG,
  fetchClientServiceVisibility,
  fetchTenantConfig,
  fetchTenantServiceVisibility,
} from '../services/tenantConfigService';
import {
  ClientServiceVisibilitySummaryDto,
  RegionalConfigDto,
  ServicePrerequisiteVisibilityDto,
} from '../types/region';
import { resolveEffectiveTenantId } from '../utils/tenantUtils';

export interface UseTenantConfigReturn {
  config: RegionalConfigDto;
  isLoading: boolean;
  isError: boolean;
  refetch: () => Promise<RegionalConfigDto | undefined>;
}

export function useTenantConfig(tenantId?: string): UseTenantConfigReturn {
  const effectiveTenantId = resolveEffectiveTenantId(tenantId) ?? undefined;
  const key = effectiveTenantId !== undefined && effectiveTenantId.length > 0
    ? `/api/v2/tenants/${effectiveTenantId}/config`
    : '/api/v2/tenants/config';

  const { data, error, isLoading, mutate } = useSWR<RegionalConfigDto>(
    key,
    () => fetchTenantConfig(effectiveTenantId),
    {
      revalidateOnFocus: false,
      dedupingInterval: 10000,
    }
  );

  return {
    config: data !== undefined && data !== null ? data : DEFAULT_TENANT_CONFIG,
    isLoading,
    isError: Boolean(error),
    refetch: mutate,
  };
}

export interface UseTenantServiceVisibilityReturn {
  visibility: ServicePrerequisiteVisibilityDto;
  isLoading: boolean;
  isError: boolean;
  refetch: () => Promise<ServicePrerequisiteVisibilityDto | undefined>;
}

export function useTenantServiceVisibility(tenantId?: string): UseTenantServiceVisibilityReturn {
  const effectiveTenantId = resolveEffectiveTenantId(tenantId) ?? undefined;
  const key =
    effectiveTenantId !== undefined && effectiveTenantId.length > 0
      ? `/api/v2/tenants/${effectiveTenantId}/service-visibility`
      : null;

  const { data, error, isLoading, mutate } = useSWR<ServicePrerequisiteVisibilityDto>(
    key,
    () =>
      effectiveTenantId !== undefined && effectiveTenantId.length > 0
        ? fetchTenantServiceVisibility(effectiveTenantId)
        : Promise.resolve(DEFAULT_SERVICE_VISIBILITY),
    {
      revalidateOnFocus: false,
      dedupingInterval: 10000,
    }
  );

  return {
    visibility: data !== undefined && data !== null ? data : DEFAULT_SERVICE_VISIBILITY,
    isLoading,
    isError: Boolean(error),
    refetch: mutate,
  };
}

export interface UseClientServiceVisibilityReturn {
  summary: ClientServiceVisibilitySummaryDto;
  isLoading: boolean;
  isError: boolean;
  refetch: () => Promise<ClientServiceVisibilitySummaryDto | undefined>;
}

export function useClientServiceVisibility(): UseClientServiceVisibilityReturn {
  const { data, error, isLoading, mutate } = useSWR<ClientServiceVisibilitySummaryDto>(
    '/api/v2/services/client-visibility',
    fetchClientServiceVisibility,
    {
      revalidateOnFocus: false,
      dedupingInterval: 10000,
    }
  );

  return {
    summary:
      data !== undefined && data !== null
        ? data
        : DEFAULT_CLIENT_SERVICE_VISIBILITY_SUMMARY,
    isLoading,
    isError: Boolean(error),
    refetch: mutate,
  };
}
