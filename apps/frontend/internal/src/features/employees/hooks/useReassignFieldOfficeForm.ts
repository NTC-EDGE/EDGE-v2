import { useEffect, useState } from 'react';
import { useForm, SubmitHandler } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { tenantMemberService, ReassignFieldOfficeResultDto } from '@edge/api';
import { Employee } from '../types/employeeTypes';
import {
  reassignFieldOfficeSchema,
  ReassignFieldOfficeFormData,
} from '../schemas/reassignFieldOfficeSchema';

interface UseReassignFieldOfficeFormParams {
  visible: boolean;
  tenantId?: string;
  employee: Employee | null;
  onSuccess: (result: ReassignFieldOfficeResultDto, employee: Employee) => Promise<void> | void;
}

export function useReassignFieldOfficeForm({
  visible,
  tenantId,
  employee,
  onSuccess,
}: UseReassignFieldOfficeFormParams) {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const form = useForm<ReassignFieldOfficeFormData>({
    resolver: zodResolver(reassignFieldOfficeSchema),
    defaultValues: {
      targetFieldOfficeId: '',
      reason: 'Operational Reassignment',
      remarks: '',
    },
    mode: 'onChange',
  });

  useEffect(() => {
    if (visible) {
      form.reset({
        targetFieldOfficeId: '',
        reason: 'Operational Reassignment',
        remarks: '',
      });
      setErrorMessage(null);
      setIsSubmitting(false);
    }
  }, [visible, employee, form]);

  const handleSubmitForm: SubmitHandler<ReassignFieldOfficeFormData> = async (data) => {
    if (employee === null) {
      setErrorMessage('No employee selected for reassignment.');
      return;
    }

    if (tenantId === undefined || tenantId.trim().length === 0) {
      setErrorMessage('Active regional tenant context is required to reassign employees.');
      return;
    }

    const memberId = employee.memberId ?? '';
    if (memberId.trim().length === 0) {
      setErrorMessage('Employee membership record ID is missing. Please refresh and try again.');
      return;
    }

    if (
      employee.fieldOfficeId !== undefined &&
      employee.fieldOfficeId.length > 0 &&
      data.targetFieldOfficeId === employee.fieldOfficeId
    ) {
      setErrorMessage('Please select a different field office from the employee’s current assignment.');
      return;
    }

    setErrorMessage(null);
    setIsSubmitting(true);
    try {
      const [result, err] = await tenantMemberService.reassignFieldOffice(tenantId, memberId, {
        targetFieldOfficeId: data.targetFieldOfficeId,
        reason: data.reason.trim().length > 0 ? data.reason.trim() : null,
        remarks: data.remarks.trim().length > 0 ? data.remarks.trim() : null,
      });

      if (err !== null || result === null || result === undefined) {
        setErrorMessage(typeof err === 'string' && err.length > 0 ? err : 'Failed to reassign employee field office.');
        return;
      }

      await onSuccess(result, employee);
    } finally {
      setIsSubmitting(false);
    }
  };

  return {
    form,
    errorMessage,
    isSubmitting,
    onSubmit: form.handleSubmit(handleSubmitForm),
  };
}
