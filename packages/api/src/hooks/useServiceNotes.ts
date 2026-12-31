import useSWR from 'swr';
import { fetcher } from '../apiClient';
import { ServiceNote } from '../types';
import { ServiceNotesDefaultsResponse } from '../services/serviceNoteService';

interface UseServiceNotesOptions {
  serviceId?: string | null;
  serviceVariantId?: string | null;
  tenantId?: string | null;
  enabled?: boolean;
}

export function useServiceNotes(options: UseServiceNotesOptions = {}) {
  const { serviceId, serviceVariantId, tenantId, enabled = true } = options;

  const hasServiceId = typeof serviceId === 'string' && serviceId.trim().length > 0;
  let key: string | null = null;
  if (enabled && hasServiceId) {
    const query = new URLSearchParams();
    query.append('serviceId', serviceId.trim());
    if (typeof serviceVariantId === 'string' && serviceVariantId.trim().length > 0) {
      query.append('serviceVariantId', serviceVariantId.trim());
    }
    if (typeof tenantId === 'string' && tenantId.trim().length > 0) {
      query.append('tenantId', tenantId.trim());
    }
    key = `/api/v2/service-notes/defaults?${query.toString()}`;
  }

  const { data, error, isLoading, mutate } = useSWR<ServiceNotesDefaultsResponse>(key, fetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 10000,
  });

  const notes: ServiceNote[] = Array.isArray(data?.items) ? data.items : [];

  return {
    notes,
    defaultNoteId: data?.defaultNoteId ?? null,
    defaultNotes: data?.defaultNotes ?? null,
    isLoading,
    isError: Boolean(error),
    mutate,
  };
}
