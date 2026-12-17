import { useState, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { userService } from '@edge/api';
import {
  changePasswordSchema,
  ChangePasswordFormData,
} from '../schemas/changePasswordSchema';
import { Employee } from '../types/employeeTypes';

interface UseChangePasswordFormParams {
  visible: boolean;
  employee: Employee | null;
  onSuccess: (employee: Employee, message: string) => void;
  onClose: () => void;
}

function generateStrongPassword(length = 14): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*?';
  const all = upper + lower + digits + symbols;

  const pick = (charset: string): string => {
    if (
      typeof globalThis !== 'undefined' &&
      globalThis.crypto !== undefined &&
      typeof globalThis.crypto.getRandomValues === 'function'
    ) {
      const buf = new Uint32Array(1);
      globalThis.crypto.getRandomValues(buf);
      return charset[buf[0] % charset.length] ?? charset[0] ?? 'A';
    }
    return charset[Math.floor(Math.random() * charset.length)] ?? charset[0] ?? 'A';
  };

  const chars: string[] = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < length) {
    chars.push(pick(all));
  }

  for (let i = chars.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = chars[i];
    chars[i] = chars[j] ?? tmp;
    chars[j] = tmp;
  }

  return chars.join('');
}

export function useChangePasswordForm({
  visible,
  employee,
  onSuccess,
  onClose,
}: UseChangePasswordFormParams) {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const form = useForm<ChangePasswordFormData>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: {
      newPassword: '',
      confirmPassword: '',
      signOutOtherSessions: true,
    },
    mode: 'onChange',
  });

  useEffect(() => {
    if (!visible) {
      form.reset({
        newPassword: '',
        confirmPassword: '',
        signOutOtherSessions: true,
      });
      setErrorMessage(null);
    }
  }, [visible, form]);

  const handleGeneratePassword = (): string => {
    const generated = generateStrongPassword(14);
    form.setValue('newPassword', generated, { shouldValidate: true });
    form.setValue('confirmPassword', generated, { shouldValidate: true });
    setErrorMessage(null);
    return generated;
  };

  const onSubmit = form.handleSubmit(async (data: ChangePasswordFormData) => {
    if (employee === null || employee === undefined) {
      return;
    }

    setErrorMessage(null);

    const [result, error] = await userService.adminChangeUserPassword(employee.id, {
      newPassword: data.newPassword,
      confirmPassword: data.confirmPassword,
      signOutOtherSessions: data.signOutOtherSessions,
    });

    if (error !== null || result === null || result === undefined) {
      const msg =
        typeof error === 'string' && error.trim().length > 0
          ? error
          : 'Failed to update password. Please try again.';
      setErrorMessage(msg);
      return;
    }

    form.reset({
      newPassword: '',
      confirmPassword: '',
      signOutOtherSessions: true,
    });
    onSuccess(
      employee,
      result.message || `Password updated for ${employee.firstName} ${employee.lastName}.`
    );
    onClose();
  });

  return {
    form,
    errorMessage,
    setErrorMessage,
    handleGeneratePassword,
    onSubmit,
    isSubmitting: form.formState.isSubmitting,
  };
}
