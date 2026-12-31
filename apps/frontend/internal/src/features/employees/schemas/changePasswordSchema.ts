import { z } from 'zod';

export const changePasswordSchema = z
  .object({
    newPassword: z
      .string()
      .min(1, 'New password is required.')
      .min(8, 'Password must be at least 8 characters long.')
      .max(72, 'Password must not exceed 72 characters.')
      .refine((val) => val === val.trim(), {
        message: 'Password must not start or end with spaces.',
      })
      .refine((val) => /[A-Z]/.test(val), {
        message: 'Password must include at least one uppercase letter.',
      })
      .refine((val) => /[a-z]/.test(val), {
        message: 'Password must include at least one lowercase letter.',
      })
      .refine((val) => /[0-9]/.test(val), {
        message: 'Password must include at least one number.',
      })
      .refine((val) => /[^A-Za-z0-9]/.test(val), {
        message: 'Password must include at least one special character.',
      }),
    confirmPassword: z.string().min(1, 'Please confirm the new password.'),
    signOutOtherSessions: z.boolean(),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

export type ChangePasswordFormData = z.infer<typeof changePasswordSchema>;
