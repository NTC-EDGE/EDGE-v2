import { useMemo } from 'react';
import useSWR from 'swr';
import { apiClient } from '../apiClient';
import { getTenantId } from '../services/tokenManager';
import { isGuid, resolveEffectiveTenantId } from '../utils/tenantUtils';
import { filterEligibleTenantEmployees } from '../utils/tenantMemberFilters';

export interface TenantMemberDto {
  id: string;
  tenantId: string;
  tenantName: string;
  userId: string;
  userEmail: string;
  userFirstName: string;
  userLastName: string;
  userMiddleName?: string | null;
  userSuffix?: string | null;
  userContactNumber?: string | null;
  userESignature?: string | null;
  roleId: string;
  roleKey: string;
  roleName: string;
  fieldOfficeId?: string | null;
  fieldOfficeName?: string | null;
  jobTitle?: string | null;
  level?: string | null;
  division: string;
  position: string;
  designation?: string | null;
  isVacant?: boolean;
  vacatedAt?: string | null;
  vacatedReason?: string | null;
  vacatedRemarks?: string | null;
  previousOccupantName?: string | null;
  permissions?: string[];
  hasTransactions?: boolean;
  isDeleted: boolean;
  createdAt: string;
}

export interface UseTenantMembersOptions {
  /** When true, excludes clients/applicants, vacant seats, and cross-tenant rows. */
  staffOnly?: boolean;
  /** When true, refuses to fall back to an environment-default tenant ID when tenantId is unset. */
  strictTenantScope?: boolean;
}

export interface UseTenantMembersReturn {
  members: TenantMemberDto[];
  isLoading: boolean;
  isError: boolean;
  refetch: () => Promise<TenantMemberDto[] | undefined>;
}

const fetcher = (url: string) => apiClient.get<TenantMemberDto[]>(url).then((res) => res.data);

export function useTenantMembers(
  tenantId?: string,
  options?: UseTenantMembersOptions
): UseTenantMembersReturn {
  const staffOnly = options?.staffOnly === true;
  const strictTenantScope = options?.strictTenantScope === true;

  const effectiveTenantId = strictTenantScope
    ? isGuid(tenantId)
      ? tenantId.trim()
      : (() => {
          const activeSessionTenantId = getTenantId();
          return isGuid(activeSessionTenantId) ? activeSessionTenantId.trim() : null;
        })()
    : resolveEffectiveTenantId(tenantId);

  const endpoint = effectiveTenantId
    ? `/api/v2/tenants/${effectiveTenantId}/members${staffOnly ? '?staffOnly=true' : ''}`
    : null;

  const { data, error, isLoading, mutate } = useSWR<TenantMemberDto[]>(
    endpoint,
    fetcher,
    {
      revalidateOnFocus: false,
      dedupingInterval: 5000,
      keepPreviousData: !strictTenantScope,
    }
  );

  const members = useMemo(() => {
    const rawMembers = Array.isArray(data) ? data : [];
    if (!staffOnly) {
      return rawMembers;
    }
    return filterEligibleTenantEmployees(rawMembers, effectiveTenantId);
  }, [data, staffOnly, effectiveTenantId]);

  return {
    members,
    isLoading,
    isError: Boolean(error),
    refetch: mutate,
  };
}
