import React from 'react';
import { View } from 'react-native';
import { FieldOffice, ReassignFieldOfficeResultDto } from '@edge/api';
import { Employee } from '../types/employeeTypes';
import { EmployeeDetailsScreen } from './EmployeeDetailsScreen';
import { EmployeeFormModal } from './EmployeeFormModal';
import { ChangeEmployeeEmailModal } from './ChangeEmployeeEmailModal';
import { DeleteConfirmModal } from './DeleteConfirmModal';
import { ReassignFieldOfficeModal } from './ReassignFieldOfficeModal';
import { employeesScreenStyles as styles } from '../styles/employeesScreenStyles';

interface EmployeesDetailsSubViewProps {
  employee: Employee;
  currentTenantId?: string;
  fieldOffices: FieldOffice[];
  isFormModalOpen: boolean;
  editingEmployee: Employee | null;
  isChangeEmailModalOpen: boolean;
  changingEmailEmployee: Employee | null;
  isReassignModalOpen: boolean;
  reassigningEmployee: Employee | null;
  isDeleteModalOpen: boolean;
  deletingEmployee: Employee | null;
  onBack: () => void;
  onEdit: (emp: Employee) => void;
  onReassignFieldOffice: (emp: Employee) => void;
  onDelete: (emp: Employee) => void;
  onSaveEmployee: (data: Partial<Employee>) => Promise<void>;
  onCloseFormModal: () => void;
  onChangeEmailSuccess: (updatedEmp: Employee) => void;
  onCloseChangeEmailModal: () => void;
  onReassignFieldOfficeSuccess: (result: ReassignFieldOfficeResultDto, emp: Employee) => Promise<void>;
  onCloseReassignModal: () => void;
  onConfirmDelete: (emp: Employee) => Promise<void>;
  onCloseDeleteModal: () => void;
}

export function EmployeesDetailsSubView({
  employee,
  currentTenantId,
  fieldOffices,
  isFormModalOpen,
  editingEmployee,
  isChangeEmailModalOpen,
  changingEmailEmployee,
  isReassignModalOpen,
  reassigningEmployee,
  isDeleteModalOpen,
  deletingEmployee,
  onBack,
  onEdit,
  onReassignFieldOffice,
  onDelete,
  onSaveEmployee,
  onCloseFormModal,
  onChangeEmailSuccess,
  onCloseChangeEmailModal,
  onReassignFieldOfficeSuccess,
  onCloseReassignModal,
  onConfirmDelete,
  onCloseDeleteModal,
}: EmployeesDetailsSubViewProps) {
  return (
    <View style={styles.container}>
      <EmployeeDetailsScreen
        employee={employee}
        onBack={onBack}
        onEdit={onEdit}
        onReassignFieldOffice={onReassignFieldOffice}
        onDelete={onDelete}
      />

      <EmployeeFormModal
        visible={isFormModalOpen}
        onClose={onCloseFormModal}
        onSave={onSaveEmployee}
        initialEmployee={editingEmployee}
        tenantId={currentTenantId}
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
    </View>
  );
}
