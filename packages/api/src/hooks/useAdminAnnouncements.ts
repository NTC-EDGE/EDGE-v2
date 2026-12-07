import useSWR from "swr";
import { apiClient } from "../apiClient";
import { ApiResponse, SystemAnnouncementDto } from "../types";

export interface UseAdminAnnouncementsOptions {
  refreshInterval?: number;
  revalidateOnFocus?: boolean;
  revalidateIfStale?: boolean;
  isActive?: boolean;
  targetAudience?: string;
  type?: string;
  scope?: string;
  tenantId?: string | null;
  includeSystemWide?: boolean;
  searchTerm?: string;
  pageSize?: number;
  pageNumber?: number;
  enabled?: boolean;
}

export interface UseAnnouncementFeedOptions {
  portal?: "public" | "client" | "staff";
  refreshInterval?: number;
  revalidateOnFocus?: boolean;
  revalidateIfStale?: boolean;
  type?: string;
  tenantId?: string | null;
  pageSize?: number;
  pageNumber?: number;
  enabled?: boolean;
}

export interface UseAdminAnnouncementsReturn {
  announcements: SystemAnnouncementDto[];
  isLoading: boolean;
  isError: boolean;
  refetch: () => Promise<ApiResponse<SystemAnnouncementDto[]> | undefined>;
}

export function useAdminAnnouncements(options?: UseAdminAnnouncementsOptions): UseAdminAnnouncementsReturn {
  const queryParams = new URLSearchParams();
  if (options?.pageSize !== undefined) queryParams.set("pageSize", String(options.pageSize));
  if (options?.pageNumber !== undefined) queryParams.set("pageNumber", String(options.pageNumber));
  if (options?.isActive !== undefined) queryParams.set("isActive", String(options.isActive));
  if (options?.targetAudience !== undefined && options.targetAudience.length > 0) {
    queryParams.set("targetAudience", options.targetAudience);
  }
  if (options?.type !== undefined && options.type !== "ALL") {
    queryParams.set("type", options.type);
  }

  const queryString = queryParams.toString();
  const rawEndpoint = queryString.length > 0 ? `/api/v2/announcements?${queryString}` : "/api/v2/announcements";
  const endpoint = options?.enabled === false ? null : rawEndpoint;

  const { data, error, isLoading, mutate } = useSWR<ApiResponse<SystemAnnouncementDto[]>>(
    endpoint,
    async (url: string) => {
      const res = await apiClient.get<ApiResponse<SystemAnnouncementDto[]>>(url);
      return res.data;
    },
    {
      revalidateOnFocus: options?.revalidateOnFocus ?? false,
      revalidateIfStale: options?.revalidateIfStale,
      refreshInterval: options?.refreshInterval,
    }
  );

  return {
    announcements: data?.data ?? [],
    isLoading,
    isError: Boolean(error),
    refetch: mutate,
  };
}

export function useManagedAnnouncements(options?: UseAdminAnnouncementsOptions): UseAdminAnnouncementsReturn {
  const queryParams = new URLSearchParams();
  if (options?.pageSize !== undefined) queryParams.set("pageSize", String(options.pageSize));
  if (options?.pageNumber !== undefined) queryParams.set("pageNumber", String(options.pageNumber));
  if (options?.isActive !== undefined) queryParams.set("isActive", String(options.isActive));
  if (options?.targetAudience !== undefined && options.targetAudience.length > 0 && options.targetAudience !== "ALL") {
    queryParams.set("targetAudience", options.targetAudience);
  }
  if (options?.type !== undefined && options.type !== "ALL") {
    queryParams.set("type", options.type);
  }
  if (options?.scope !== undefined && options.scope !== "ALL") {
    queryParams.set("scope", options.scope);
  }
  if (options?.tenantId !== undefined && options.tenantId !== null && options.tenantId.length > 0) {
    queryParams.set("tenantId", options.tenantId);
  }
  if (options?.includeSystemWide !== undefined) {
    queryParams.set("includeSystemWide", String(options.includeSystemWide));
  }
  if (options?.searchTerm !== undefined && options.searchTerm.trim().length > 0) {
    queryParams.set("searchTerm", options.searchTerm.trim());
  }

  const queryString = queryParams.toString();
  const rawEndpoint = queryString.length > 0 ? `/api/v2/announcements/manage?${queryString}` : "/api/v2/announcements/manage";
  const endpoint = options?.enabled === false ? null : rawEndpoint;

  const { data, error, isLoading, mutate } = useSWR<ApiResponse<SystemAnnouncementDto[]>>(
    endpoint,
    async (url: string) => {
      const res = await apiClient.get<ApiResponse<SystemAnnouncementDto[]>>(url);
      return res.data;
    },
    {
      revalidateOnFocus: options?.revalidateOnFocus ?? false,
      revalidateIfStale: options?.revalidateIfStale,
      refreshInterval: options?.refreshInterval,
    }
  );

  return {
    announcements: data?.data ?? [],
    isLoading,
    isError: Boolean(error),
    refetch: mutate,
  };
}

export function useAnnouncementFeed(options?: UseAnnouncementFeedOptions): UseAdminAnnouncementsReturn {
  const portal = options?.portal ?? "public";
  const queryParams = new URLSearchParams();
  queryParams.set("portal", portal);
  queryParams.set("pageSize", String(options?.pageSize ?? 50));
  if (options?.pageNumber !== undefined) queryParams.set("pageNumber", String(options.pageNumber));
  if (options?.type !== undefined && options.type !== "ALL") {
    queryParams.set("type", options.type);
  }

  const tenantHeader = options?.tenantId;
  if (tenantHeader !== undefined && tenantHeader !== null && tenantHeader.length > 0) {
    queryParams.set("tenantId", tenantHeader);
  }
  const endpoint = options?.enabled === false
    ? null
    : `/api/v2/announcements/feed?${queryParams.toString()}`;

  const { data, error, isLoading, mutate } = useSWR<ApiResponse<SystemAnnouncementDto[]>>(
    endpoint,
    async (url: string) => {
      const headers =
        tenantHeader !== undefined && tenantHeader !== null && tenantHeader.length > 0
          ? { "X-Tenant-Id": tenantHeader }
          : undefined;
      const res = await apiClient.get<ApiResponse<SystemAnnouncementDto[]>>(url, { headers });
      return res.data;
    },
    {
      revalidateOnFocus: options?.revalidateOnFocus ?? true,
      revalidateIfStale: options?.revalidateIfStale,
      refreshInterval: options?.refreshInterval ?? 60000,
    }
  );

  return {
    announcements: data?.data ?? [],
    isLoading,
    isError: Boolean(error),
    refetch: mutate,
  };
}

export function useStaffAnnouncements(options?: Omit<UseAnnouncementFeedOptions, "portal">): UseAdminAnnouncementsReturn {
  return useAnnouncementFeed({
    portal: "staff",
    ...options,
  });
}

export function useClientAnnouncements(options?: UseAnnouncementFeedOptions): UseAdminAnnouncementsReturn {
  return useAnnouncementFeed({
    portal: options?.portal ?? "client",
    ...options,
  });
}
