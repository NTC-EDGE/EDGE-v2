import { apiClient } from '../apiClient';
import {
  ApiResponse,
  CreateUacsAccountPayload,
  RemapUacsAccountPayload,
  RemapUacsAccountResult,
  UacsAccountDto,
  UpdateUacsAccountPayload,
} from '../types';
import { safeAsync } from '../utils/safeAsync';

export interface GetUacsAccountsParams {
  activeOnly?: boolean;
  includeTax?: boolean;
  searchTerm?: string;
  pageNumber?: number;
  pageSize?: number;
}

export interface PaginatedUacsAccountsResponse {
  succeeded: boolean;
  message: string | null;
  data: UacsAccountDto[];
  pageNumber: number;
  pageSize: number;
  totalPages: number;
  totalCount: number;
}

export const uacsAccountService = {
  buildQueryUrl(params?: GetUacsAccountsParams): string {
    const query = new URLSearchParams();
    if (params?.activeOnly !== undefined) {
      query.append('activeOnly', String(params.activeOnly));
    }
    if (params?.includeTax !== undefined) {
      query.append('includeTax', String(params.includeTax));
    }
    if (params?.searchTerm !== undefined && params.searchTerm.trim().length > 0) {
      query.append('searchTerm', params.searchTerm.trim());
    }
    if (params?.pageNumber !== undefined) {
      query.append('pageNumber', String(params.pageNumber));
    }
    if (params?.pageSize !== undefined) {
      query.append('pageSize', String(params.pageSize));
    }
    const qs = query.toString();
    return qs.length > 0 ? `/api/v2/uacs-accounts?${qs}` : '/api/v2/uacs-accounts';
  },

  async getUacsAccounts(params?: GetUacsAccountsParams) {
    return safeAsync(async () => {
      const response = await apiClient.get<PaginatedUacsAccountsResponse>(
        this.buildQueryUrl(params)
      );
      return response.data?.data ?? [];
    }, 'Failed to fetch UACS accounts');
  },

  async createUacsAccount(payload: CreateUacsAccountPayload) {
    return safeAsync(async () => {
      const response = await apiClient.post<UacsAccountDto>(
        '/api/v2/uacs-accounts',
        payload
      );
      return response.data;
    }, 'Failed to create UACS account');
  },

  async updateUacsAccount(id: string, payload: UpdateUacsAccountPayload) {
    return safeAsync(async () => {
      const response = await apiClient.put<UacsAccountDto>(
        `/api/v2/uacs-accounts/${id}`,
        payload
      );
      return response.data;
    }, 'Failed to update UACS account');
  },

  async remapUacsAccount(id: string, payload: RemapUacsAccountPayload) {
    return safeAsync(async () => {
      const response = await apiClient.post<RemapUacsAccountResult>(
        `/api/v2/uacs-accounts/${id}/remap`,
        payload
      );
      return response.data;
    }, 'Failed to remap UACS account');
  },

  async setUacsAccountStatus(id: string, isActive: boolean) {
    return safeAsync(async () => {
      const response = await apiClient.patch<UacsAccountDto>(
        `/api/v2/uacs-accounts/${id}/status`,
        { isActive }
      );
      return response.data;
    }, 'Failed to update UACS account status');
  },

  async deleteUacsAccount(id: string) {
    return safeAsync(async () => {
      await apiClient.delete<ApiResponse<boolean>>(`/api/v2/uacs-accounts/${id}`);
      return true;
    }, 'Failed to delete UACS account');
  },
};
