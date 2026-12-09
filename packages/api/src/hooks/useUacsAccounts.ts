import useSWR from 'swr';
import { apiClient } from '../apiClient';
import { UacsAccountDto } from '../types';
import {
  GetUacsAccountsParams,
  PaginatedUacsAccountsResponse,
  uacsAccountService,
} from '../services/uacsAccountService';

export interface UseUacsAccountsOptions extends GetUacsAccountsParams {
  enabled?: boolean;
}

export interface UseUacsAccountsReturn {
  uacsAccounts: UacsAccountDto[];
  totalCount: number;
  totalPages: number;
  isLoading: boolean;
  isError: boolean;
  refetch: () => Promise<PaginatedUacsAccountsResponse | undefined>;
}

export function useUacsAccounts(options?: UseUacsAccountsOptions): UseUacsAccountsReturn {
  const enabled = options?.enabled ?? true;
  const url = enabled
    ? uacsAccountService.buildQueryUrl({
        activeOnly: options?.activeOnly,
        includeTax: options?.includeTax,
        searchTerm: options?.searchTerm,
        pageNumber: options?.pageNumber ?? 1,
        pageSize: options?.pageSize ?? 200,
      })
    : null;

  const { data, error, isLoading, mutate } = useSWR<PaginatedUacsAccountsResponse>(
    url,
    async (fetchUrl: string) => {
      const res = await apiClient.get<PaginatedUacsAccountsResponse>(fetchUrl);
      return res.data;
    },
    { revalidateOnFocus: false }
  );

  return {
    uacsAccounts: data?.data ?? [],
    totalCount: data?.totalCount ?? 0,
    totalPages: data?.totalPages ?? 0,
    isLoading,
    isError: Boolean(error),
    refetch: () => mutate(),
  };
}
