import { useApi } from './api';
import {
  ApiResponse,
  GlobalSupportUser,
  UserDiagnosticDetails,
  UpdateUserStatusRequest,
  AddSupportNoteRequest,
  SupportTicketDto,
  UpdateSupportTicketStatusRequest,
} from '@edge/api';

export function useSupportService() {
  const { useQuery, post, put, patch, del } = useApi();

  const useGlobalUsers = (searchTerm?: string, tenantFilter?: string, statusFilter?: string) => {
    const params = new URLSearchParams();
    if (searchTerm !== undefined && searchTerm !== null && searchTerm.trim().length > 0) {
      params.append('search', searchTerm.trim());
    }
    if (tenantFilter !== undefined && tenantFilter !== null && tenantFilter !== 'ALL' && tenantFilter.trim().length > 0) {
      params.append('tenantId', tenantFilter.trim());
    }
    if (statusFilter !== undefined && statusFilter !== null && statusFilter !== 'ALL' && statusFilter.trim().length > 0) {
      params.append('status', statusFilter.trim());
    }

    const queryString = params.toString();
    const endpoint = `/api/v2/support/users${queryString.length > 0 ? `?${queryString}` : ''}`;
    return useQuery<GlobalSupportUser[]>(endpoint);
  };

  const useUserDiagnostics = (userId: string | null) => {
    const isVal = userId !== null && userId !== undefined && userId.length > 0;
    return useQuery<UserDiagnosticDetails>(isVal ? `/api/v2/support/users/${userId}/diagnostics` : null);
  };

  const unlockAccount = async (userId: string): Promise<{ success: boolean; message: string }> => {
    return post<{ success: boolean; message: string }>(`/api/v2/support/users/${userId}/unlock`, {});
  };

  const resetPassword = async (userId: string): Promise<{ success: boolean; message: string }> => {
    return post<{ success: boolean; message: string }>(`/api/v2/support/users/${userId}/reset-password`, {});
  };

  const revokeAllSessions = async (userId: string): Promise<{ success: boolean; message: string }> => {
    return post<{ success: boolean; message: string }>(`/api/v2/support/users/${userId}/revoke-sessions`, {});
  };

  const toggleMfaRequirement = async (userId: string, enabled: boolean): Promise<{ success: boolean; message: string }> => {
    return put<{ success: boolean; message: string }>(`/api/v2/support/users/${userId}/mfa`, { enabled });
  };

  const updateUserStatus = async (request: UpdateUserStatusRequest): Promise<{ success: boolean; message: string }> => {
    return put<{ success: boolean; message: string }>(`/api/v2/support/users/${request.userId}/status`, request);
  };

  const addSupportNote = async (request: AddSupportNoteRequest): Promise<{ success: boolean; message: string }> => {
    return post<{ success: boolean; message: string }>(`/api/v2/support/users/${request.userId}/notes`, request);
  };

  const revokeSession = async (userId: string, sessionId: string): Promise<{ success: boolean; message: string }> => {
    return del<{ success: boolean; message: string }>(`/api/v2/support/users/${userId}/sessions/${sessionId}`);
  };

  const useSupportTickets = (params?: { status?: string; priority?: string; search?: string }) => {
    const searchParams = new URLSearchParams();
    if (params?.status && params.status !== 'ALL') {
      searchParams.append('status', params.status);
    }
    if (params?.priority && params.priority !== 'ALL') {
      searchParams.append('priority', params.priority);
    }
    if (params?.search && params.search.trim().length > 0) {
      searchParams.append('search', params.search.trim());
    }
    const qs = searchParams.toString();
    return useQuery<ApiResponse<SupportTicketDto[]>>(
      `/api/v2/support-tickets${qs.length > 0 ? `?${qs}` : ''}`
    );
  };

  const updateSupportTicketStatus = async (
    ticketId: string,
    payload: UpdateSupportTicketStatusRequest
  ): Promise<ApiResponse<SupportTicketDto>> => {
    return patch<ApiResponse<SupportTicketDto>, UpdateSupportTicketStatusRequest>(
      `/api/v2/support-tickets/${ticketId}/status`,
      payload
    );
  };

  return {
    useGlobalUsers,
    useUserDiagnostics,
    useSupportTickets,
    updateSupportTicketStatus,
    unlockAccount,
    resetPassword,
    revokeAllSessions,
    toggleMfaRequirement,
    updateUserStatus,
    addSupportNote,
    revokeSession,
  };
}
