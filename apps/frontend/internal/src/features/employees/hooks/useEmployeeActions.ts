import { userService, tenantMemberService, Role, FieldOffice, ReassignFieldOfficeResultDto } from '@edge/api';
import { Employee } from '../types/employeeTypes';
import { EmployeeOnboardingResult } from '../components/EmployeeOnboardingResultModal';

interface UseEmployeeActionsParams {
  currentTenantId?: string;
  liveRoles: Role[];
  liveFieldOffices: FieldOffice[];
  refetch: () => Promise<unknown>;
  showToast: (msg: string, variant?: 'success' | 'error' | 'info') => void;
  setOnboardingResult?: (result: EmployeeOnboardingResult | null) => void;
  subView: 'list' | 'details';
  viewingEmployee: Employee | null;
  setViewingEmployee: (emp: Employee | null) => void;
  setSubView: (view: 'list' | 'details') => void;
  setIsFormModalOpen: (open: boolean) => void;
  setEditingEmployee: (emp: Employee | null) => void;
  setIsDeleteModalOpen: (open: boolean) => void;
  setDeletingEmployee: (emp: Employee | null) => void;
  setIsChangeEmailModalOpen: (open: boolean) => void;
  setChangingEmailEmployee: (emp: Employee | null) => void;
  setIsReassignModalOpen: (open: boolean) => void;
  setReassigningEmployee: (emp: Employee | null) => void;
}

export function useEmployeeActions({
  currentTenantId,
  liveRoles,
  liveFieldOffices,
  refetch,
  showToast,
  setOnboardingResult,
  subView,
  viewingEmployee,
  setViewingEmployee,
  setSubView,
  setIsFormModalOpen,
  setEditingEmployee,
  setIsDeleteModalOpen,
  setDeletingEmployee,
  setIsChangeEmailModalOpen,
  setChangingEmailEmployee,
  setIsReassignModalOpen,
  setReassigningEmployee,
}: UseEmployeeActionsParams) {
  const handleChangeEmailSuccess = async (updatedEmp: Employee) => {
    await refetch();
    showToast(`Successfully updated login email for ${updatedEmp.firstName} ${updatedEmp.lastName}`, 'success');
    if (viewingEmployee !== null && viewingEmployee.id === updatedEmp.id) {
      setViewingEmployee({ ...viewingEmployee, email: updatedEmp.email });
    }
    setIsChangeEmailModalOpen(false);
    setChangingEmailEmployee(null);
  };

  const handleReassignFieldOfficeSuccess = async (
    result: ReassignFieldOfficeResultDto,
    reassignedEmp: Employee
  ) => {
    await refetch();
    const empName = `${reassignedEmp.firstName} ${reassignedEmp.lastName}`.trim();
    const oicNote = result.wasOfficerInChargeOfPreviousOffice
      ? ` Note: ${empName} was Officer-in-Charge of ${result.previousOicFieldOfficeName ?? 'the previous office'}—please update OIC in Regional Settings.`
      : '';
    showToast(
      `Reassigned ${empName} to ${result.newFieldOfficeName}.${oicNote}`,
      'success'
    );
    if (viewingEmployee !== null && viewingEmployee.id === reassignedEmp.id) {
      setViewingEmployee({
        ...viewingEmployee,
        fieldOfficeId: result.newFieldOfficeId,
        fieldOffice: result.newFieldOfficeName,
        location: result.newFieldOfficeName,
      });
    }
    setIsReassignModalOpen(false);
    setReassigningEmployee(null);
  };

  const handleSaveEmployee = async (
    data: Partial<Employee>,
    editingEmployee: Employee | null
  ) => {
    if (editingEmployee !== null && editingEmployee !== undefined) {
      const selectedRoleName = (data.role ?? '').trim();
      const matchedRole = liveRoles.find(
        (r) =>
          r.name.toLowerCase() === selectedRoleName.toLowerCase() ||
          r.key.toLowerCase() === selectedRoleName.toLowerCase()
      );
      const roleKey = matchedRole?.key || (selectedRoleName.length > 0 ? selectedRoleName.toLowerCase().replace(/\s+/g, '_') : undefined);

      const selectedOfficeName = (data.fieldOffice ?? editingEmployee.fieldOffice ?? '').trim().toLowerCase();
      const matchedFieldOffice =
        liveFieldOffices.find(
          (f) =>
            f.name.toLowerCase() === selectedOfficeName ||
            f.id.toLowerCase() === selectedOfficeName
        ) ??
        liveFieldOffices.find((f) => f.category === 'Main') ??
        liveFieldOffices[0];

      const [res, err] = await userService.updateUser(editingEmployee.id, {
        id: editingEmployee.id,
        email: data.email ?? editingEmployee.email,
        firstName: data.firstName ?? editingEmployee.firstName,
        lastName: data.lastName ?? editingEmployee.lastName,
        middleName: data.middleName ?? editingEmployee.middleName,
        suffix: data.suffix ?? editingEmployee.suffix,
        contactNumber: data.phone ?? editingEmployee.phone,
        roleKey,
        roleId: matchedRole?.id,
        tenantId: currentTenantId,
        fieldOfficeId: matchedFieldOffice?.id,
        jobTitle: data.title ?? editingEmployee.title,
        level: data.level ?? editingEmployee.level,
        division: data.division ?? editingEmployee.division,
        position: data.position ?? editingEmployee.position,
        designation: data.designation ?? editingEmployee.designation,
        eSignature: data.signatureUri ?? editingEmployee.signatureUri,
      });

      if (err !== null || res === null || res === undefined) {
        const errorMsg = typeof err === 'string' ? err : 'Failed to update employee account.';
        throw new Error(errorMsg);
      }

      await refetch();
      const updatedName = `${res.firstName || data.firstName || editingEmployee.firstName} ${res.lastName || data.lastName || editingEmployee.lastName}`.trim();
      showToast(`Successfully updated employee ${updatedName}`, 'success');
      if (viewingEmployee !== null && viewingEmployee.id === editingEmployee.id) {
        setViewingEmployee({
          ...viewingEmployee,
          ...data,
          firstName: data.firstName ?? viewingEmployee.firstName,
          lastName: data.lastName ?? viewingEmployee.lastName,
          role: data.role ?? viewingEmployee.role,
          fieldOffice: data.fieldOffice ?? viewingEmployee.fieldOffice,
        });
      }
      setIsFormModalOpen(false);
      setEditingEmployee(null);
    } else {
      const selectedRoleName = (data.role ?? '').trim();
      const matchedRole = liveRoles.find(
        (r) =>
          r.name.toLowerCase() === selectedRoleName.toLowerCase() ||
          r.key.toLowerCase() === selectedRoleName.toLowerCase()
      );
      const roleKey = matchedRole?.key || selectedRoleName.toLowerCase().replace(/\s+/g, '_');
      const redirectUrl =
        typeof window !== 'undefined' &&
        typeof window.location?.origin === 'string' &&
        window.location.origin.length > 0
          ? `${window.location.origin.replace(/\/+$/, '')}/internal/login`
          : undefined;

      const isEmailInvitation = data.provisioningMethod !== 'manual';
      const manualPassword = data.password && data.password.trim().length > 0 ? data.password.trim() : undefined;

      const selectedOfficeName = (data.fieldOffice ?? '').trim().toLowerCase();
      const matchedFieldOffice =
        liveFieldOffices.find(
          (f) =>
            f.name.toLowerCase() === selectedOfficeName ||
            f.id.toLowerCase() === selectedOfficeName
        ) ??
        liveFieldOffices.find((f) => f.category === 'Main') ??
        liveFieldOffices[0];

      const [res, err] = await userService.createUser({
        email: data.email ?? '',
        firstName: data.firstName ?? '',
        lastName: data.lastName ?? '',
        middleName: data.middleName,
        suffix: data.suffix,
        contactNumber: data.phone,
        password: !isEmailInvitation ? manualPassword : undefined,
        sendInvitation: isEmailInvitation,
        roleKey,
        roleId: matchedRole?.id,
        tenantId: currentTenantId,
        fieldOfficeId: matchedFieldOffice?.id,
        jobTitle: data.title,
        level: data.level,
        division: data.division,
        position: data.position,
        designation: data.designation,
        eSignature: data.signatureUri,
        redirectUrl,
      });

      if (err !== null || res === null || res === undefined) {
        const errorMsg = typeof err === 'string' ? err : 'Failed to create employee account.';
        throw new Error(errorMsg);
      }

      await refetch();
      const employeeName = `${res?.firstName ?? data.firstName ?? ''} ${res?.lastName ?? data.lastName ?? ''}`.trim();
      const emailSent = res?.welcomeEmailSent === true || res?.invitationSent === true;
      const tempPwd =
        typeof res?.temporaryPassword === 'string' && res.temporaryPassword.length > 0
          ? res.temporaryPassword
          : null;
      const emailDeliveryMsg =
        typeof res?.emailDeliveryMessage === 'string' && res.emailDeliveryMessage.trim().length > 0
          ? res.emailDeliveryMessage
          : emailSent
            ? `Onboarding email sent to ${res.email}.`
            : 'Onboarding email could not be delivered. Check System Configuration > Email.';

      setOnboardingResult?.({
        fullName: employeeName || res.email,
        email: res.email,
        emailSent,
        emailMessage: emailDeliveryMsg,
        temporaryPassword: tempPwd,
        portalUrl: res.resolvedRedirectUrl ?? redirectUrl ?? null,
      });

      if (emailSent) {
        showToast(`Account created for ${employeeName}. Onboarding email sent.`, 'success');
      } else if (isEmailInvitation) {
        showToast(
          `Account created for ${employeeName}, but email delivery failed. Copy the credentials shown.`,
          'error'
        );
      } else {
        showToast(`Account created for ${employeeName}.`, 'success');
      }
      setIsFormModalOpen(false);
      setEditingEmployee(null);
    }
  };

  const handleConfirmDelete = async (emp: Employee) => {
    let err: unknown = null;
    const memberId = emp.memberId || emp.id;
    if (currentTenantId !== undefined && currentTenantId !== null && currentTenantId.trim().length > 0 && memberId !== undefined && memberId.trim().length > 0) {
      const [_, removeErr] = await tenantMemberService.removeUserFromTenant(currentTenantId, memberId);
      err = removeErr;
    } else {
      const [_, deleteErr] = await userService.deleteUser(emp.id);
      err = deleteErr;
    }

    if (err !== null) {
      const errorMsg = typeof err === 'string' ? err : 'Failed to remove employee';
      showToast(errorMsg, 'error');
    } else {
      showToast(`Successfully removed employee ${emp.firstName} ${emp.lastName} from tenant`, 'success');
    }
    await refetch();
    setIsDeleteModalOpen(false);
    setDeletingEmployee(null);
    if (subView === 'details' && viewingEmployee !== null && viewingEmployee.id === emp.id) {
      setViewingEmployee(null);
      setSubView('list');
    }
  };

  const handleAssignExistingSuccess = async () => {
    await refetch();
    showToast('Existing user assigned to this regional office.', 'success');
    setIsFormModalOpen(false);
    setEditingEmployee(null);
  };

  return {
    handleSaveEmployee,
    handleAssignExistingSuccess,
    handleConfirmDelete,
    handleChangeEmailSuccess,
    handleReassignFieldOfficeSuccess,
  };
}
