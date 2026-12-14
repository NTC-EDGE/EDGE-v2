import { useState, useEffect, useMemo } from 'react';
import { Platform } from 'react-native';
import { useForm, SubmitHandler } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { parseApiError } from '@edge/api';
import { Employee } from '../types/employeeTypes';
import {
  createEmployeeFormSchema,
  EmployeeFormData,
} from '../schemas/employeeSchema';

interface UseEmployeeFormParams {
  visible: boolean;
  initialEmployee?: Employee | null;
  onSave: (employeeData: Partial<Employee>) => Promise<void> | void;
}

export function useEmployeeForm({
  visible,
  initialEmployee = null,
  onSave,
}: UseEmployeeFormParams) {
  const isEditing = initialEmployee !== null && initialEmployee !== undefined;
  const validationSchema = useMemo(
    () => createEmployeeFormSchema(isEditing),
    [isEditing]
  );

  const [isRoleDropdownOpen, setIsRoleDropdownOpen] = useState(false);
  const [isFieldOfficeDropdownOpen, setIsFieldOfficeDropdownOpen] = useState(false);
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [isUploadDialogOpen, setIsUploadDialogOpen] = useState(false);
  const [uploadedSignatureDataUri, setUploadedSignatureDataUri] = useState<string | undefined>(undefined);
  const [pendingSubmitData, setPendingSubmitData] = useState<EmployeeFormData | null>(null);
  const [isConfirmingSave, setIsConfirmingSave] = useState(false);

  const defaultValues: EmployeeFormData = {
    role: '',
    lastName: '',
    firstName: '',
    middleName: '',
    suffix: '',
    email: '',
    fieldOffice: '',
    region: '',
    level: '',
    title: '',
    division: '',
    position: '',
    designation: '',
    signatureDisplay: 'beside',
    signatureFileName: null,
    provisioningMethod: 'email',
    password: '',
    confirmPassword: '',
  };

  const form = useForm<EmployeeFormData>({
    resolver: zodResolver(validationSchema),
    defaultValues,
    mode: 'onChange',
  });

  useEffect(() => {
    if (initialEmployee !== null && initialEmployee !== undefined) {
      form.reset({
        role: initialEmployee.role ?? '',
        lastName: initialEmployee.lastName ?? '',
        firstName: initialEmployee.firstName ?? '',
        middleName: initialEmployee.middleName ?? '',
        suffix: initialEmployee.suffix ?? '',
        email: initialEmployee.email ?? '',
        fieldOffice: initialEmployee.fieldOffice ?? '',
        region: initialEmployee.region ?? '',
        level: initialEmployee.level ?? '',
        title: initialEmployee.title ?? '',
        division: initialEmployee.division ?? initialEmployee.department ?? '',
        position: initialEmployee.position ?? '',
        designation: initialEmployee.designation ?? '',
        signatureDisplay: initialEmployee.signatureDisplay ?? 'beside',
        signatureFileName: initialEmployee.signatureUri
          ? 'Uploaded_Signature.png'
          : null,
        provisioningMethod: initialEmployee.provisioningMethod ?? 'email',
        password: '',
        confirmPassword: '',
      });
      void form.trigger();
    } else {
      form.reset(defaultValues);
    }
    setIsRoleDropdownOpen(false);
    setIsFieldOfficeDropdownOpen(false);
    setUploadedSignatureDataUri(initialEmployee?.signatureUri);
    setPendingSubmitData(null);
    setIsConfirmingSave(false);
  }, [initialEmployee, visible]);

  const handleNativeFileUpload = () => {
    if (Platform.OS === 'web') {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/png, image/jpeg, image/svg+xml';
      input.onchange = () => {
        const file = input.files?.[0];
        if (file) {
          form.setValue('signatureFileName', file.name, { shouldValidate: true });
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === 'string') {
              setUploadedSignatureDataUri(reader.result);
            }
          };
          reader.readAsDataURL(file);
          setIsUploadDialogOpen(false);
        }
      };
      input.click();
    } else {
      form.setValue(
        'signatureFileName',
        'Uploaded_Signature_' + Math.floor(Math.random() * 1000) + '.png',
        { shouldValidate: true }
      );
      setIsUploadDialogOpen(false);
    }
  };

  const handleCaptureSignature = () => {
    form.setValue(
      'signatureFileName',
      'Captured_Signature_' + Math.floor(Math.random() * 1000) + '.png',
      { shouldValidate: true }
    );
    setIsCameraActive(false);
  };

  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) {
      setErrorMessage(null);
      setPendingSubmitData(null);
      setIsConfirmingSave(false);
    }
  }, [visible]);

  const executeSave = async (data: EmployeeFormData) => {
    setErrorMessage(null);
    setIsConfirmingSave(true);
    try {
      await onSave({
        role: data.role,
        lastName: (data.lastName ?? '').trim(),
        firstName: (data.firstName ?? '').trim(),
        middleName: (data.middleName ?? '').trim(),
        suffix: (data.suffix ?? '').trim(),
        email: (data.email ?? '').trim().toLowerCase(),
        fieldOffice: (data.fieldOffice ?? '').trim(),
        region: (data.region ?? '').trim(),
        level: (data.level ?? '').trim(),
        title: (data.title ?? '').trim(),
        division: (data.division ?? '').trim(),
        department: (data.division ?? '').trim(),
        position: (data.position ?? '').trim(),
        designation: (data.designation ?? '').trim(),
        signatureDisplay: data.signatureDisplay,
        signatureUri:
          data.signatureFileName !== null && data.signatureFileName !== undefined
            ? uploadedSignatureDataUri
            : undefined,
        provisioningMethod: data.provisioningMethod,
        password: data.password ? data.password.trim() : undefined,
      });
      setPendingSubmitData(null);
    } catch (err: unknown) {
      setPendingSubmitData(null);
      console.error('[useEmployeeForm] Save error:', err);
      setErrorMessage(parseApiError(err, 'Failed to save employee details. Please try again.'));
    } finally {
      setIsConfirmingSave(false);
    }
  };

  const handleStageConfirm: SubmitHandler<EmployeeFormData> = (data) => {
    setErrorMessage(null);
    setPendingSubmitData(data);
  };

  const handleInvalidSubmit = (errors: Record<string, { message?: string }>) => {
    const firstKey = Object.keys(errors)[0];
    const firstErr = firstKey ? errors[firstKey] : undefined;
    if (firstErr && firstErr.message) {
      setErrorMessage(firstErr.message);
    } else {
      setErrorMessage('Please fill in all required fields marked with *');
    }
  };

  const handleConfirmAndSave = async () => {
    if (pendingSubmitData === null || isConfirmingSave) return;
    await executeSave(pendingSubmitData);
  };

  const handleCancelConfirm = () => {
    if (!isConfirmingSave) {
      setPendingSubmitData(null);
    }
  };

  return {
    form,
    isRoleDropdownOpen,
    setIsRoleDropdownOpen,
    isFieldOfficeDropdownOpen,
    setIsFieldOfficeDropdownOpen,
    isCameraActive,
    setIsCameraActive,
    isUploadDialogOpen,
    setIsUploadDialogOpen,
    errorMessage,
    setErrorMessage,
    pendingSubmitData,
    isConfirmingSave,
    handleConfirmAndSave,
    handleCancelConfirm,
    handleNativeFileUpload,
    handleCaptureSignature,
    onSubmit: form.handleSubmit(handleStageConfirm, handleInvalidSubmit),
  };
}
