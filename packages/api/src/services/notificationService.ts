import { apiClient } from '../apiClient';
import { ApiResponse, PaginatedApiResponse, UserNotificationDto } from '../types';

export interface GetMyNotificationsParams {
  tenantId?: string | null;
  isRead?: boolean;
  type?: number;
  pageNumber?: number;
  pageSize?: number;
}

export const notificationService = {
  async getMyNotifications(
    params?: GetMyNotificationsParams
  ): Promise<PaginatedApiResponse<UserNotificationDto>> {
    const query = new URLSearchParams();
    if (params?.tenantId) query.append('tenantId', params.tenantId);
    if (params?.isRead !== undefined) query.append('isRead', String(params.isRead));
    if (params?.type !== undefined) query.append('type', String(params.type));
    if (params?.pageNumber !== undefined) query.append('pageNumber', String(params.pageNumber));
    if (params?.pageSize !== undefined) query.append('pageSize', String(params.pageSize));
    const qs = query.toString();
    const res = await apiClient.get<PaginatedApiResponse<UserNotificationDto>>(
      qs ? `/api/v2/notifications?${qs}` : '/api/v2/notifications'
    );
    return res.data;
  },

  async getUnreadCount(tenantId?: string | null): Promise<number> {
    const qs = tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : '';
    const res = await apiClient.get<ApiResponse<number>>(
      `/api/v2/notifications/unread-count${qs}`
    );
    return res.data?.data ?? 0;
  },

  async markAsRead(notificationId: string): Promise<boolean> {
    const res = await apiClient.patch<ApiResponse<boolean>>(
      `/api/v2/notifications/${notificationId}/read`
    );
    return Boolean(res.data?.succeeded);
  },

  async markAllAsRead(tenantId?: string | null): Promise<number> {
    const qs = tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : '';
    const res = await apiClient.patch<ApiResponse<number>>(
      `/api/v2/notifications/read-all${qs}`
    );
    return res.data?.data ?? 0;
  },
};
