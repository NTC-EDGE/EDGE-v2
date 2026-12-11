import { z } from 'zod';
import {
  SupportTicketCategory,
  SupportTicketPriority,
} from '@edge/api';

export const SUPPORT_TICKET_CATEGORIES: readonly SupportTicketCategory[] = [
  'Queue & Workflow',
  'Billing & Printing',
  'Access Rights',
  'Login Issue',
  'Region Scope',
  'MFA Problem',
  'General Troubleshooting',
];

export const SUPPORT_TICKET_PRIORITIES: readonly SupportTicketPriority[] = [
  'Low',
  'Medium',
  'High',
  'Urgent',
];

export const SUPPORT_TICKET_MODULES = [
  'Application Queue',
  'SOA / OP / Cashiering',
  'Exam Schedules & QR Scanner',
  'Reports & Printing',
  'Account & Permissions',
  'Team Chat / Meetings',
  'Other',
] as const;

export type SupportTicketModuleOption = (typeof SUPPORT_TICKET_MODULES)[number];

export const supportTicketSchema = z.object({
  category: z.enum([
    'Login Issue',
    'Access Rights',
    'MFA Problem',
    'Region Scope',
    'Queue & Workflow',
    'Billing & Printing',
    'General Troubleshooting',
  ]),
  priority: z.enum(['Low', 'Medium', 'High', 'Urgent']),
  affectedModule: z.enum([
    'Application Queue',
    'SOA / OP / Cashiering',
    'Exam Schedules & QR Scanner',
    'Reports & Printing',
    'Account & Permissions',
    'Team Chat / Meetings',
    'Other',
  ]),
  subject: z
    .string()
    .trim()
    .min(5, 'Subject must be at least 5 characters.')
    .max(200, 'Subject must be at most 200 characters.'),
  description: z
    .string()
    .trim()
    .min(15, 'Please provide at least 15 characters describing the issue.')
    .max(4000, 'Description must be at most 4000 characters.'),
});

export type SupportTicketFormValues = z.infer<typeof supportTicketSchema>;
