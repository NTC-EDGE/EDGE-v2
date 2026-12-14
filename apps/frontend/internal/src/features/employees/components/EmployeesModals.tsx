import React from 'react';
import { FieldOffice, ReassignFieldOfficeResultDto } from '@edge/api';
import { Employee } from '../types/employeeTypes';
import { EmployeeFormModal } from './EmployeeFormModal';
import { ChangeEmployeeEmailModal } from './ChangeEmployeeEmailModal';
import { DeleteConfirmModal } from './DeleteConfirmModal';
import { ReassignFieldOfficeModal } from './ReassignFieldOfficeModal';
import {
  EmployeeOnboardingResultModal,
  EmployeeOnboardingResult,
} from './EmployeeOnboardingResultModal';

interface EmployeesModalsProps {
  isFormModalOpen: boolean;
  editingEmployee: Employee | null;
  currentTenantId?: string;
  fieldOffices: FieldOffice[];
  onCloseFormModal: () => void;
  onSaveEmployee: (data: Partial<Employee>) => Promise<void>;
  onAssignExistingSuccess?: () => Promise<void>;
  onboardingResult?: EmployeeOnboardingResult | null;
  onCloseOnboardingResult?: () => void;
  isChangeEmailModalOpen: boolean;
  changingEmailEmployee: Employee | null;
  onCloseChangeEmailModal: () => void;
  onChangeEmailSuccess: (updatedEmp: Employee) => void;
  isReassignModalOpen: boolean;
  reassigningEmployee: Employee | null;
  onCloseReassignModal: () => void;
  onReassignFieldOfficeSuccess: (result: ReassignFieldOfficeResultDto, emp: Employee) => Promise<void>;
  isDeleteModalOpen: boolean;
  deletingEmployee: Employee | null;
  onCloseDeleteModal: () => void;
  onConfirmDelete: (emp: Employee) => Promise<void>;
}

export function EmployeesModals({
  isFormModalOpen,
  editingEmployee,
  currentTenantId,
  fieldOffices,
  onCloseFormModal,
  onSaveEmployee,
  onAssignExistingSuccess,
  onboardingResult = null,
  onCloseOnboardingResult,
  isChangeEmailModalOpen,
  changingEmailEmployee,
  onCloseChangeEmailModal,
  onChangeEmailSuccess,
  isReassignModalOpen,
  reassigningEmployee,
  onCloseReassignModal,
  onReassignFieldOfficeSuccess,
  isDeleteModalOpen,
  deletingEmployee,
  onCloseDeleteModal,
  onConfirmDelete,
}: EmployeesModalsProps) {
  return (
    <>
      <EmployeeFormModal
        visible={isFormModalOpen}
        onClose={onCloseFormModal}
        onSave={onSaveEmployee}
        onAssignSuccess={onAssignExistingSuccess}
        initialEmployee={editingEmployee}
        tenantId={currentTenantId}
      />

      <EmployeeOnboardingResultModal
        result={onboardingResult}
        onClose={() => onCloseOnboardingResult?.()}
      />

      <ChangeEmployeeEmailModal
        visible={isChangeEmailModalOpen}
        employee={changingEmailEmployee}
        onClose={onCloseChangeEmailModal}
        onSuccess={onChangeEmailSuccess}
      />

      <ReassignFieldOfficeModal
        visible={isReassignModalOpen}
        tenantId={currentTenantId}
        employee={reassigningEmployee}
        fieldOffices={fieldOffices}
        onClose={onCloseReassignModal}
        onSuccess={onReassignFieldOfficeSuccess}
      />

      <DeleteConfirmModal
        visible={isDeleteModalOpen}
        employee={deletingEmployee}
        onClose={onCloseDeleteModal}
        onConfirm={onConfirmDelete}
      />
    </>
  );
}
