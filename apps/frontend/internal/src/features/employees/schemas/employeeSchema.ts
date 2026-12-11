import { z } from 'zod';

const baseEmployeeFormSchema = z.object({
  role: z.string().min(1, 'Role is required'),
  lastName: z.string().min(1, 'Last Name is required'),
  firstName: z.string().min(1, 'First Name is required'),
  middleName: z.string(),
  suffix: z.string(),
  email: z
    .string()
    .min(1, 'Email address is required')
    .email('Enter a valid email address'),
  fieldOffice: z.string().min(1, 'Field Office is required'),
  region: z.string(),
  level: z.string(),
  title: z.string(),
  division: z.string(),
  position: z.string(),
  designation: z.string(),
  signatureDisplay: z.enum(['beside', 'above']),
  signatureFileName: z.string().nullable(),
  provisioningMethod: z.enum(['email', 'manual']),
  password: z.string().optional(),
  confirmPassword: z.string().optional(),
});

export function createEmployeeFormSchema(isEditing: boolean) {
  return baseEmployeeFormSchema.superRefine((data, ctx) => {
    if (isEditing || data.provisioningMethod !== 'manual') {
      return;
    }

    const password = (data.password ?? '').trim();
    const confirmPassword = (data.confirmPassword ?? '').trim();

    if (password.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['password'],
        message: 'Password is required when Manual Account Setup is selected.',
      });
    } else if (password.length < 8) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['password'],
        message: 'Password must be at least 8 characters long.',
      });
    }

    if (confirmPassword.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['confirmPassword'],
        message: 'Please confirm the password to verify your entry.',
      });
    } else if (password.length > 0 && confirmPassword !== password) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['confirmPassword'],
        message: 'Passwords do not match.',
      });
    }
  });
}

export const employeeFormSchema = createEmployeeFormSchema(false);

export type EmployeeFormData = z.infer<typeof baseEmployeeFormSchema>;
