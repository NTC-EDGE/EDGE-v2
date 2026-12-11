import { apiClient } from '../apiClient';
import {
  ApiResponse,
  SupportTicketDto,
  SubmitSupportTicketRequest,
  UpdateSupportTicketStatusRequest,
} from '../types';
import { safeAsync } from '../utils/safeAsync';

export interface GetSupportTicketsParams {
  tenantId?: string;
  status?: string;
  priority?: string;
  search?: string;
}

export const supportTicketService = {
  async submitTicket(payload: SubmitSupportTicketRequest) {
    return safeAsync(async () => {
      const response = await apiClient.post<ApiResponse<SupportTicketDto>>(
        '/api/v2/support-tickets',
        payload
      );
      if (response.data.succeeded === false) {
        throw new Error(response.data.message || 'Failed to submit support ticket.');
      }
      if (response.data.data === undefined || response.data.data === null) {
        throw new Error('Server did not return created support ticket.');
      }
      return response.data.data;
    }, 'Failed to submit support ticket');
  },

  async getMyTickets() {
    return safeAsync(async () => {
      const response = await apiClient.get<ApiResponse<SupportTicketDto[]>>(
        '/api/v2/support-tickets/me'
      );
      return response.data.data ?? [];
    }, 'Failed to load your support tickets');
  },

  async getTickets(params?: GetSupportTicketsParams) {
    return safeAsync(async () => {
      const searchParams = new URLSearchParams();
      if (params?.tenantId !== undefined && params.tenantId.trim().length > 0 && params.tenantId !== 'ALL') {
        searchParams.append('tenantId', params.tenantId.trim());
      }
      if (params?.status !== undefined && params.status.trim().length > 0 && params.status !== 'ALL') {
        searchParams.append('status', params.status.trim());
      }
      if (params?.priority !== undefined && params.priority.trim().length > 0 && params.priority !== 'ALL') {
        searchParams.append('priority', params.priority.trim());
      }
      if (params?.search !== undefined && params.search.trim().length > 0) {
        searchParams.append('search', params.search.trim());
      }

      const qs = searchParams.toString();
      const response = await apiClient.get<ApiResponse<SupportTicketDto[]>>(
        `/api/v2/support-tickets${qs.length > 0 ? `?${qs}` : ''}`
      );
      return response.data.data ?? [];
    }, 'Failed to load support tickets');
  },

  async updateTicketStatus(id: string, payload: UpdateSupportTicketStatusRequest) {
    return safeAsync(async () => {
      const response = await apiClient.patch<ApiResponse<SupportTicketDto>>(
        `/api/v2/support-tickets/${id}/status`,
        payload
      );
      if (response.data.succeeded === false || response.data.data === undefined || response.data.data === null) {
        throw new Error(response.data.message || 'Failed to update support ticket status.');
      }
      return response.data.data;
    }, 'Failed to update support ticket status');
  },
};
