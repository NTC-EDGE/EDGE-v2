import { apiClient } from '../apiClient';
import {
  AnnouncementAudience,
  AnnouncementScope,
  AnnouncementType,
  ApiResponse,
  SystemAnnouncementDto,
} from '../types';
import { safeAsync } from '../utils/safeAsync';

export interface CreateAnnouncementRequest {
  title: string;
  message: string;
  type: AnnouncementType | string;
  isActive: boolean;
  startDate?: string | null;
  endDate?: string | null;
  targetAudience: AnnouncementAudience | string;
  scope?: AnnouncementScope;
  tenantId?: string | null;
}

export interface UpdateAnnouncementRequest {
  id: string;
  title: string;
  message: string;
  type: AnnouncementType | string;
  isActive: boolean;
  startDate?: string | null;
  endDate?: string | null;
  targetAudience: AnnouncementAudience | string;
  scope?: AnnouncementScope;
  tenantId?: string | null;
}

export const announcementService = {
  /**
   * Fetch all announcements (legacy endpoint)
   */
  async getAnnouncements(params?: {
    isActive?: boolean;
    targetAudience?: string;
    type?: string;
    pageNumber?: number;
    pageSize?: number;
    searchTerm?: string;
  }) {
    return safeAsync(async () => {
      const response = await apiClient.get<ApiResponse<SystemAnnouncementDto[]>>('/api/v2/announcements', {
        params,
      });
      return response.data.data ?? [];
    }, 'Failed to fetch announcements');
  },

  /**
   * Fetch manageable announcements for System Admin or Regional Admin
   */
  async getManagedAnnouncements(params?: {
    isActive?: boolean;
    targetAudience?: string;
    type?: string;
    scope?: string;
    tenantId?: string;
    includeSystemWide?: boolean;
    pageNumber?: number;
    pageSize?: number;
    searchTerm?: string;
  }) {
    return safeAsync(async () => {
      const response = await apiClient.get<ApiResponse<SystemAnnouncementDto[]>>('/api/v2/announcements/manage', {
        params,
      });
      return response.data.data ?? [];
    }, 'Failed to fetch managed announcements');
  },

  /**
   * Fetch active, in-schedule announcements for a specific portal feed
   */
  async getAnnouncementFeed(params?: {
    portal?: 'public' | 'client' | 'staff';
    type?: string;
    pageNumber?: number;
    pageSize?: number;
  }) {
    return safeAsync(async () => {
      const response = await apiClient.get<ApiResponse<SystemAnnouncementDto[]>>('/api/v2/announcements/feed', {
        params,
      });
      return response.data.data ?? [];
    }, 'Failed to fetch announcement feed');
  },

  /**
   * Create a new system or regional announcement
   */
  async createAnnouncement(data: CreateAnnouncementRequest) {
    return safeAsync(async () => {
      const response = await apiClient.post<SystemAnnouncementDto>('/api/v2/announcements', data);
      return response.data;
    }, 'Failed to create announcement');
  },

  /**
   * Update an existing system or regional announcement
   */
  async updateAnnouncement(id: string, data: UpdateAnnouncementRequest) {
    return safeAsync(async () => {
      const response = await apiClient.put<SystemAnnouncementDto>(`/api/v2/announcements/${id}`, data);
      return response.data;
    }, 'Failed to update announcement');
  },

  /**
   * Toggle publish active status of an announcement
   */
  async togglePublish(id: string, isActive: boolean) {
    return safeAsync(async () => {
      const response = await apiClient.patch<SystemAnnouncementDto>(`/api/v2/announcements/${id}/publish`, {
        id,
        isActive,
      });
      return response.data;
    }, `Failed to ${isActive ? 'publish' : 'unpublish'} announcement`);
  },

  /**
   * Delete an existing announcement
   */
  async deleteAnnouncement(id: string) {
    return safeAsync(async () => {
      await apiClient.delete(`/api/v2/announcements/${id}`);
      return true;
    }, 'Failed to delete announcement');
  },
};
