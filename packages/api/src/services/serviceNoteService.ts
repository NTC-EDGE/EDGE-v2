import { apiClient } from '../apiClient';
import { safeAsync } from '../utils/safeAsync';
import { ServiceNote } from '../types';

export interface ServiceNotesDefaultsResponse {
  defaultNoteId?: string | null;
  defaultNotes?: string | null;
  items: ServiceNote[];
}

export interface CreateServiceNotePayload {
  notes: string;
  serviceId: string;
  serviceVariantId?: string | null;
  title?: string | null;
  isDefault?: boolean;
  tenantId?: string | null;
}

export interface UpdateServiceNotePayload extends CreateServiceNotePayload {
  id: string;
}

export const serviceNoteService = {
  async getDefaultsForService(params: {
    serviceId: string;
    serviceVariantId?: string | null;
    tenantId?: string | null;
  }) {
    return safeAsync(async () => {
      const query = new URLSearchParams();
      query.append('serviceId', params.serviceId);
      if (params.serviceVariantId !== undefined && params.serviceVariantId !== null && params.serviceVariantId.trim().length > 0) {
        query.append('serviceVariantId', params.serviceVariantId.trim());
      }
      if (params.tenantId !== undefined && params.tenantId !== null && params.tenantId.trim().length > 0) {
        query.append('tenantId', params.tenantId.trim());
      }

      const response = await apiClient.get<ServiceNotesDefaultsResponse>(
        `/api/v2/service-notes/defaults?${query.toString()}`
      );
      return response.data;
    });
  },

  async create(payload: CreateServiceNotePayload) {
    return safeAsync(async () => {
      const response = await apiClient.post<ServiceNote>('/api/v2/service-notes', payload);
      return response.data;
    });
  },

  async update(id: string, payload: UpdateServiceNotePayload) {
    return safeAsync(async () => {
      const response = await apiClient.put<ServiceNote>(`/api/v2/service-notes/${id}`, payload);
      return response.data;
    });
  },

  async remove(id: string) {
    return safeAsync(async () => {
      await apiClient.delete(`/api/v2/service-notes/${id}`);
      return true;
    });
  },
};
