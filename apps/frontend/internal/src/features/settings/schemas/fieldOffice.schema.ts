import { z } from 'zod';

export const fieldOfficeSchema = z.object({
  name: z.string().trim().min(2, 'Branch Name must be at least 2 characters').max(150, 'Branch Name must not exceed 150 characters'),
  code: z.string().trim().min(2, 'Branch Code must be at least 2 characters').max(50, 'Branch Code must not exceed 50 characters'),
  category: z.enum(['Main', 'Extension'], {
    message: 'Please select a Branch Category (Main or Extension)',
  }),
  address: z.string().trim().min(2, 'Office Address is required').max(250, 'Office Address must not exceed 250 characters'),
  provinceId: z.string().nullable().optional(),
  contactPhone: z.string().trim().min(2, 'Contact Phone is required').max(50, 'Contact Phone must not exceed 50 characters'),
  contactEmail: z
    .string()
    .trim()
    .email('Please enter a valid email address')
    .max(100, 'Contact Email must not exceed 100 characters')
    .or(z.literal(''))
    .optional(),
  officerInChargeId: z.string().optional(),
  description: z.string().max(500, 'Description must not exceed 500 characters').optional(),
  isActive: z.boolean().optional(),
  allowSpectrumInspection: z.boolean().optional(),
  allowPermitIssuance: z.boolean().optional(),
  allowComplaintReception: z.boolean().optional(),
});

export type FieldOfficeFormValues = z.infer<typeof fieldOfficeSchema>;
