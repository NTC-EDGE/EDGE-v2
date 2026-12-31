import useSWR from 'swr';
import { apiClient } from '../apiClient';
import type {
  DirectoryRegionOption,
  DirectoryRoleOption,
  EligibleColleague,
  EligibleColleagueDirectoryResponse,
  GetEligibleColleaguesParams,
} from '../services/meetService';

export interface UseEligibleColleaguesOptions extends GetEligibleColleaguesParams {
  enabled?: boolean;
}

export interface UseEligibleColleaguesReturn {
  members: EligibleColleague[];
  totalCount: number;
  callerTenantId: string | null;
  availableRoles: DirectoryRoleOption[];
  availableRegions: DirectoryRegionOption[];
  isLoading: boolean;
  isValidating: boolean;
  isError: boolean;
  refetch: () => Promise<EligibleColleagueDirectoryResponse | undefined>;
}

const fetcher = (url: string): Promise<EligibleColleagueDirectoryResponse> =>
  apiClient.get<EligibleColleagueDirectoryResponse>(url).then((res) => res.data);

export function useEligibleColleagues(
  options?: UseEligibleColleaguesOptions
): UseEligibleColleaguesReturn {
  const scope = options?.scope ?? 'IntraRegional';
  const targetTenantId = options?.targetTenantId?.trim() ?? '';
  const regionId = options?.regionId?.trim() ?? '';
  const role = options?.role?.trim() ?? '';
  const search = options?.search?.trim() ?? '';
  const excludeSelf = options?.excludeSelf !== false;
  const pageNumber = options?.pageNumber ?? 1;
  const pageSize = options?.pageSize ?? 150;
  const enabled = options?.enabled !== false;

  const params = new URLSearchParams();
  params.append('scope', scope);
  if (targetTenantId.length > 0 && targetTenantId !== 'all') {
    params.append('targetTenantId', targetTenantId);
  }
  if (scope === 'InterRegional' && regionId.length > 0) {
    params.append('regionId', regionId);
  }
  if (role.length > 0 && role.toLowerCase() !== 'all') {
    params.append('role', role);
  }
  if (search.length > 0) {
    params.append('search', search);
  }
  params.append('excludeSelf', excludeSelf ? 'true' : 'false');
  params.append('pageNumber', String(pageNumber));
  params.append('pageSize', String(pageSize));

  const endpoint = enabled ? `/api/v2/meetings/eligible-members?${params.toString()}` : null;

  const { data, error, isLoading, isValidating, mutate } =
    useSWR<EligibleColleagueDirectoryResponse>(endpoint, fetcher, {
      revalidateOnFocus: false,
      dedupingInterval: 2000,
      keepPreviousData: true,
    });

  return {
    members: Array.isArray(data?.items) ? data.items : [],
    totalCount: data?.totalCount ?? 0,
    callerTenantId: data?.callerTenantId ?? null,
    availableRoles: Array.isArray(data?.availableRoles) ? data.availableRoles : [],
    availableRegions: Array.isArray(data?.availableRegions) ? data.availableRegions : [],
    isLoading,
    isValidating,
    isError: Boolean(error),
    refetch: mutate,
  };
}
