import { useApi } from './api';
import { AnnouncementAudience, AnnouncementScope, AnnouncementType } from '@edge/api';

export interface SystemAnnouncement {
  id: string;
  title: string;
  message: string;
  type: AnnouncementType | string;
  isActive: boolean;
  startDate?: string | null;
  endDate?: string | null;
  targetAudience: AnnouncementAudience | string;
  scope: AnnouncementScope | string;
  tenantId?: string | null;
  tenantName?: string | null;
  tenantCode?: string | null;
  createdBy?: string | null;
  createdBySystemAdmin?: boolean;
  canManage?: boolean;
  createdAt: string;
}

export interface PaginatedApiResponse<T> {
  succeeded: boolean;
  message?: string;
  data: T[];
  pageNumber: number;
  pageSize: number;
  totalPages: number;
  totalCount: number;
}

export interface CreateAnnouncementRequest {
  title: string;
  message: string;
  type: AnnouncementType;
  isActive: boolean;
  startDate?: string | null;
  endDate?: string | null;
  targetAudience: AnnouncementAudience;
  scope: AnnouncementScope;
  tenantId?: string | null;
}

export interface UpdateAnnouncementRequest {
  title: string;
  message: string;
  type: AnnouncementType;
  isActive: boolean;
  startDate?: string | null;
  endDate?: string | null;
  targetAudience: AnnouncementAudience;
  scope: AnnouncementScope;
  tenantId?: string | null;
}

export interface ManagedAnnouncementsFilter {
  pageNumber?: number;
  pageSize?: number;
  searchTerm?: string;
  type?: string;
  scope?: string;
  tenantId?: string;
  targetAudience?: string;
  isActive?: boolean;
}

export function useAnnouncementService() {
  const { useQuery, post, put, patch, del } = useApi();

  const useAnnouncements = (filter: ManagedAnnouncementsFilter = {}) => {
    const params = new URLSearchParams();
    params.append('pageNumber', String(filter.pageNumber ?? 1));
    params.append('pageSize', String(filter.pageSize ?? 100));
    if (filter.searchTerm !== undefined && filter.searchTerm.trim().length > 0) {
      params.append('searchTerm', filter.searchTerm.trim());
    }
    if (filter.type !== undefined && filter.type !== 'ALL') {
      params.append('type', filter.type);
    }
    if (filter.scope !== undefined && filter.scope !== 'ALL') {
      params.append('scope', filter.scope);
    }
    if (filter.tenantId !== undefined && filter.tenantId !== 'ALL' && filter.tenantId.length > 0) {
      params.append('tenantId', filter.tenantId);
    }
    if (filter.targetAudience !== undefined && filter.targetAudience !== 'ALL') {
      params.append('targetAudience', filter.targetAudience);
    }
    if (filter.isActive !== undefined) {
      params.append('isActive', String(filter.isActive));
    }
    return useQuery<PaginatedApiResponse<SystemAnnouncement>>(`/api/v2/announcements/manage?${params.toString()}`);
  };

  const createAnnouncement = async (request: CreateAnnouncementRequest): Promise<SystemAnnouncement> => {
    return post<SystemAnnouncement, CreateAnnouncementRequest>('/api/v2/announcements', request);
  };

  const updateAnnouncement = async (id: string, request: UpdateAnnouncementRequest): Promise<SystemAnnouncement> => {
    return put<SystemAnnouncement, UpdateAnnouncementRequest>(`/api/v2/announcements/${id}`, request);
  };

  const togglePublishStatus = async (id: string, isActive: boolean): Promise<SystemAnnouncement> => {
    return patch<SystemAnnouncement, { isActive: boolean }>(`/api/v2/announcements/${id}/publish`, { isActive });
  };

  const deleteAnnouncement = async (id: string): Promise<void> => {
    return del<void>(`/api/v2/announcements/${id}`);
  };

  return {
    useAnnouncements,
    createAnnouncement,
    updateAnnouncement,
    togglePublishStatus,
    deleteAnnouncement,
  };
}
