export interface ServiceInformationsQueryParams {
  pageNumber?: number;
  pageSize?: number;
  search?: string;
  serviceId?: string;
  serviceCategoryId?: string;
}

export function buildServiceInformationsQueryUrl(params: ServiceInformationsQueryParams): string {
  const searchParams = new URLSearchParams();
  const pageNumber =
    params.pageNumber !== undefined && params.pageNumber > 0 ? params.pageNumber : 1;
  const pageSize = params.pageSize !== undefined && params.pageSize > 0 ? params.pageSize : 10;

  searchParams.set('pageNumber', pageNumber.toString());
  searchParams.set('pageSize', pageSize.toString());

  if (typeof params.search === 'string' && params.search.trim().length > 0) {
    searchParams.set('search', params.search.trim());
  }
  if (typeof params.serviceId === 'string' && params.serviceId.trim().length > 0) {
    searchParams.set('serviceId', params.serviceId.trim());
  }
  if (typeof params.serviceCategoryId === 'string' && params.serviceCategoryId.trim().length > 0) {
    searchParams.set('serviceCategoryId', params.serviceCategoryId.trim());
  }

  return `/api/v2/service-informations?${searchParams.toString()}`;
}
