import { useApi } from './api';
import {
  TenantMember,
  AssignUserToTenantCommand,
  UpdateMemberDetailsCommand,
  VacateTenantMemberPositionCommand,
  VacatePositionResultDto,
  FillVacantPositionCommand,
  FillVacantPositionResultDto,
} from '@edge/api';

export function useTenantMemberService() {
  const { useQuery, post, put, del } = useApi();

  const useTenantMembers = (tenantId: string | null, includeVacant: boolean = false) => {
    const querySuffix = includeVacant ? '?includeVacant=true' : '';
    return useQuery<TenantMember[]>(
      tenantId !== null && tenantId.length > 0
        ? `/api/v2/tenants/${tenantId}/members${querySuffix}`
        : null
    );
  };

  const useMemberDetails = (tenantId: string | null, memberId: string | null) => {
    const isValid = tenantId !== null && tenantId.length > 0 && memberId !== null && memberId.length > 0;
    return useQuery<TenantMember>(isValid ? `/api/v2/tenants/${tenantId}/members/${memberId}` : null);
  };

  const assignUserToTenant = async (
    tenantId: string,
    command: AssignUserToTenantCommand
  ): Promise<TenantMember> => {
    return post<TenantMember, AssignUserToTenantCommand>(
      `/api/v2/tenants/${tenantId}/members`,
      command
    );
  };

  const updateMemberDetails = async (
    tenantId: string,
    memberId: string,
    command: UpdateMemberDetailsCommand
  ): Promise<TenantMember> => {
    return put<TenantMember, UpdateMemberDetailsCommand>(
      `/api/v2/tenants/${tenantId}/members/${memberId}`,
      command
    );
  };

  const removeUserFromTenant = async (tenantId: string, memberId: string): Promise<void> => {
    return del<void>(`/api/v2/tenants/${tenantId}/members/${memberId}`);
  };

  const vacateMemberPosition = async (
    tenantId: string,
    memberId: string,
    command: VacateTenantMemberPositionCommand
  ): Promise<VacatePositionResultDto> => {
    return post<VacatePositionResultDto, VacateTenantMemberPositionCommand>(
      `/api/v2/tenants/${tenantId}/members/${memberId}/vacate`,
      command
    );
  };

  const fillVacantPosition = async (
    tenantId: string,
    memberId: string,
    command: FillVacantPositionCommand
  ): Promise<FillVacantPositionResultDto> => {
    return post<FillVacantPositionResultDto, FillVacantPositionCommand>(
      `/api/v2/tenants/${tenantId}/members/${memberId}/fill`,
      command
    );
  };

  return {
    useTenantMembers,
    useMemberDetails,
    assignUserToTenant,
    updateMemberDetails,
    removeUserFromTenant,
    vacateMemberPosition,
    fillVacantPosition,
  };
}
