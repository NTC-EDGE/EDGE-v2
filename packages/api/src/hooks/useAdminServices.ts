import useSWR from "swr";
import { apiClient } from "../apiClient";
import { ApiResponse } from "../types";

export interface ServiceItem {
  id: string;
  serviceCategoryId: string;
  serviceCategoryName?: string;
  serviceCategoryCode: string;
  serviceCategoryType: string;
  name: string;
  group?: string;
  code?: string;
  description?: string;
  tenantId?: string;
}

export interface ServiceCategoryItem {
  id: string;
  name: string;
  code?: string | null;
  type: string;
  totalServices?: number;
  draftCount?: number;
}

export interface UseAdminServicesParams {
  serviceCategoryId?: string | null;
  searchTerm?: string;
  pageNumber?: number;
  pageSize?: number;
}

interface PaginatedServicesPayload {
  data?: ServiceItem[];
  items?: ServiceItem[];
  totalCount?: number;
  pageNumber?: number;
  pageSize?: number;
  totalPages?: number;
}

export interface UseAdminServicesReturn {
  services: ServiceItem[];
  totalCount: number;
  isLoading: boolean;
  isValidating: boolean;
  isError: boolean;
  refetch: () => Promise<unknown>;
}

export interface UseServiceCategoriesReturn {
  categories: ServiceCategoryItem[];
  isLoading: boolean;
  isError: boolean;
  refetch: () => Promise<unknown>;
}

const DEFAULT_ADMIN_SERVICES_PAGE_SIZE = 200;

export function buildAdminServicesUrl(params?: UseAdminServicesParams): string {
  const searchParams = new URLSearchParams();
  const pageNumber =
    typeof params?.pageNumber === "number" && params.pageNumber > 0
      ? Math.floor(params.pageNumber)
      : 1;
  const pageSize =
    typeof params?.pageSize === "number" && params.pageSize > 0
      ? Math.min(Math.floor(params.pageSize), 500)
      : DEFAULT_ADMIN_SERVICES_PAGE_SIZE;

  const trimmedCategoryId =
    typeof params?.serviceCategoryId === "string" ? params.serviceCategoryId.trim() : "";
  if (trimmedCategoryId.length > 0) {
    searchParams.set("serviceCategoryId", trimmedCategoryId);
  }

  const trimmedSearch =
    typeof params?.searchTerm === "string" ? params.searchTerm.trim() : "";
  if (trimmedSearch.length > 0) {
    searchParams.set("searchTerm", trimmedSearch);
  }

  searchParams.set("pageNumber", String(pageNumber));
  searchParams.set("pageSize", String(pageSize));

  return `/api/v2/services?${searchParams.toString()}`;
}

export function useAdminServices(params?: UseAdminServicesParams): UseAdminServicesReturn {
  const key = buildAdminServicesUrl(params);
  const { data, error, isLoading, isValidating, mutate } = useSWR<PaginatedServicesPayload>(
    key,
    async (url: string) => {
      const res = await apiClient.get<PaginatedServicesPayload>(url);
      return res.data;
    },
    { revalidateOnFocus: false, keepPreviousData: true }
  );

  const services = Array.isArray(data?.data)
    ? data.data
    : Array.isArray(data?.items)
      ? data.items
      : [];
  const totalCount =
    typeof data?.totalCount === "number" ? data.totalCount : services.length;

  return {
    services,
    totalCount,
    isLoading,
    isValidating,
    isError: Boolean(error),
    refetch: mutate,
  };
}

export function useServiceCategories(): UseServiceCategoriesReturn {
  const { data, error, isLoading, mutate } = useSWR<ApiResponse<ServiceCategoryItem[]>>(
    "/api/v2/service-categories",
    async (url: string) => {
      const res = await apiClient.get<ApiResponse<ServiceCategoryItem[]>>(url);
      return res.data;
    },
    { revalidateOnFocus: false }
  );

  const categories = Array.isArray(data?.data) ? data.data : [];

  return {
    categories,
    isLoading,
    isError: Boolean(error),
    refetch: mutate,
  };
}
