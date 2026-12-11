import { COLORS } from '@edge/ui';
import { TenantMemberDto } from '@edge/api';
import { Employee, EmployeeRole, EmployeeStatus } from '../types/employeeTypes';

export function mapTenantMemberToEmployee(member: TenantMemberDto): Employee {
  const role: EmployeeRole =
    typeof member.roleName === 'string' && member.roleName.trim().length > 0
      ? member.roleName.trim()
      : 'Evaluator';
  const status: EmployeeStatus = 'Active';

  return {
    id: member.userId || member.id,
    memberId: member.id,
    userId: member.userId,
    roleId: member.roleId,
    roleKey: member.roleKey,
    firstName: member.userFirstName,
    lastName: member.userLastName,
    middleName: member.userMiddleName ?? '',
    suffix: member.userSuffix ?? '',
    email: member.userEmail,
    phone: member.userContactNumber ?? '+63 900 000 0000',
    role,
    fieldOfficeId: member.fieldOfficeId ?? undefined,
    fieldOffice: member.fieldOfficeName ?? 'Regional Main Office',
    region: member.tenantName || 'Central Office (Headquarters)',
    department: member.division || member.position || 'Operations',
    division: member.division || 'Operations',
    level: member.level || 'Rank & File',
    title: member.jobTitle || member.position || 'Staff',
    position: member.position || 'Staff',
    designation: member.designation || '',
    signatureDisplay: 'beside',
    signatureUri: member.userESignature || '',
    status,
    avatarColor: COLORS.brand[700],
    dateJoined: member.createdAt ? new Date(member.createdAt).toLocaleDateString() : 'Recent',
    location: member.fieldOfficeName || member.tenantName || 'Regional Office',
  };
}
