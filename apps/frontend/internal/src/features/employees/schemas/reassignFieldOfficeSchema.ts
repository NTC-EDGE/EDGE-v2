import { z } from 'zod';

export const REASSIGNMENT_REASON_OPTIONS = [
  'Operational Reassignment',
  'Temporary Detail / Augmentation',
  'Promotion / New Assignment',
  'Office Reorganization',
  'Employee Transfer Request',
  'Other',
] as const;

export const reassignFieldOfficeSchema = z.object({
  targetFieldOfficeId: z
    .string()
    .trim()
    .min(1, 'Please select a destination field office.'),
  reason: z
    .string()
    .trim()
    .max(150, 'Reason must not exceed 150 characters.'),
  remarks: z
    .string()
    .trim()
    .max(500, 'Remarks must not exceed 500 characters.'),
});

export type ReassignFieldOfficeFormData = z.infer<typeof reassignFieldOfficeSchema>;
