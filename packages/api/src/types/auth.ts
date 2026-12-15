import { ApiResponse } from "./region";

export interface VerifyStaffSessionRequest {
  selectedRegion: string;
}

export interface VerifyStaffSessionDto {
  userId: string;
  email: string;
  tenantId: string;
  tenantName: string;
  regionCode: string;
  regionName: string;
  isAuthorized: boolean;
  assignedRoles: string[];
  assignedRoleKeys?: string[];
  effectivePermissions: string[];
  isSuperAdmin?: boolean;
  fullName?: string | null;
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
  suffix?: string | null;
}

export interface TenantRegionMembershipDto {
  tenantId: string;
  tenantName: string;
  regionId: string;
  regionCode: string;
  regionName: string;
  isActive?: boolean;
}

export type VerifyStaffSessionResponse = ApiResponse<VerifyStaffSessionDto>;
export type TenantRegionMembershipsResponse = ApiResponse<TenantRegionMembershipDto[]>;
