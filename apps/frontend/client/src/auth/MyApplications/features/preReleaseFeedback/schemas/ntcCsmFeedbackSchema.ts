import { z } from 'zod';
import {
  NtcCsmClientType,
  NtcCsmLikertValue,
  NtcCsmSex,
  NtcCsmSurveyRatings,
  SubmitFeedbackPayload,
} from '@edge/api';

export interface CsmOption<TValue extends string | number> {
  value: TValue;
  label: string;
  shortLabel?: string;
}

export interface SqdQuestionDefinition {
  key: 'sqd0' | 'sqd1' | 'sqd2' | 'sqd3' | 'sqd4' | 'sqd5' | 'sqd6' | 'sqd7' | 'sqd8';
  code: string;
  dimension: string;
  statement: string;
  allowNa: boolean;
}

export const CLIENT_TYPE_OPTIONS: readonly CsmOption<NtcCsmClientType>[] = [
  { value: 'Citizen', label: 'Citizen' },
  { value: 'Business', label: 'Business' },
  { value: 'Government', label: 'Government (Employee / Agency)' },
];

export const SEX_OPTIONS: readonly CsmOption<NtcCsmSex>[] = [
  { value: 'Male', label: 'Male' },
  { value: 'Female', label: 'Female' },
  { value: 'PreferNotToSay', label: 'Prefer not to say' },
];

export const CC1_OPTIONS: readonly CsmOption<1 | 2 | 3 | 4>[] = [
  { value: 1, label: "1. I know what a CC is and I saw this office's CC." },
  { value: 2, label: "2. I know what a CC is but I did NOT see this office's CC." },
  { value: 3, label: "3. I learned of the CC only when I saw this office's CC." },
  { value: 4, label: '4. I do not know what a CC is and I did not see one in this office.' },
];

export const CC2_OPTIONS: readonly CsmOption<1 | 2 | 3 | 4 | 5>[] = [
  { value: 1, label: '1. Easy to see' },
  { value: 2, label: '2. Somewhat easy to see' },
  { value: 3, label: '3. Difficult to see' },
  { value: 4, label: '4. Not visible at all' },
  { value: 5, label: '5. Not Applicable (N/A)' },
];

export const CC3_OPTIONS: readonly CsmOption<1 | 2 | 3 | 4>[] = [
  { value: 1, label: '1. Helped very much' },
  { value: 2, label: '2. Somewhat helped' },
  { value: 3, label: '3. Did not help' },
  { value: 4, label: '4. Not Applicable (N/A)' },
];

export const LIKERT_OPTIONS: readonly CsmOption<NtcCsmLikertValue>[] = [
  { value: 5, label: 'Strongly Agree', shortLabel: '5' },
  { value: 4, label: 'Agree', shortLabel: '4' },
  { value: 3, label: 'Neither Agree nor Disagree', shortLabel: '3' },
  { value: 2, label: 'Disagree', shortLabel: '2' },
  { value: 1, label: 'Strongly Disagree', shortLabel: '1' },
  { value: 'NA', label: 'Not Applicable', shortLabel: 'N/A' },
];

export const SQD_QUESTIONS: readonly SqdQuestionDefinition[] = [
  {
    key: 'sqd0',
    code: 'SQD0',
    dimension: 'Overall Satisfaction',
    statement: 'I am satisfied with the service that I availed.',
    allowNa: false,
  },
  {
    key: 'sqd1',
    code: 'SQD1',
    dimension: 'Responsiveness',
    statement: 'I spent a reasonable amount of time for my transaction.',
    allowNa: true,
  },
  {
    key: 'sqd2',
    code: 'SQD2',
    dimension: 'Reliability',
    statement: "The office followed the transaction's requirements and steps based on the information provided.",
    allowNa: true,
  },
  {
    key: 'sqd3',
    code: 'SQD3',
    dimension: 'Access & Facilities',
    statement: 'The steps (including payment) I needed to do for my transaction were easy and simple.',
    allowNa: true,
  },
  {
    key: 'sqd4',
    code: 'SQD4',
    dimension: 'Communication',
    statement: 'I easily found information about my transaction from the office or its website.',
    allowNa: true,
  },
  {
    key: 'sqd5',
    code: 'SQD5',
    dimension: 'Costs',
    statement: 'I paid a reasonable amount of fees for my transaction. (Select N/A if service was free)',
    allowNa: true,
  },
  {
    key: 'sqd6',
    code: 'SQD6',
    dimension: 'Integrity',
    statement: 'I feel the office was fair to everyone, or "walang palakasan", during my transaction.',
    allowNa: true,
  },
  {
    key: 'sqd7',
    code: 'SQD7',
    dimension: 'Assurance',
    statement: 'I was treated courteously by the staff, and (if asked for help) the staff was helpful.',
    allowNa: true,
  },
  {
    key: 'sqd8',
    code: 'SQD8',
    dimension: 'Outcome',
    statement: 'I got what I needed from the government office, or (if denied) denial of request was sufficiently explained to me.',
    allowNa: true,
  },
];

const likertScoreSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
  z.literal('NA'),
]);

const requiredRatingSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
]);

export const ntcCsmFeedbackSchema = z
  .object({
    clientType: z.enum(['Citizen', 'Business', 'Government']),
    sex: z.enum(['Male', 'Female', 'PreferNotToSay', '']),
    age: z
      .string()
      .trim()
      .max(3, 'Age must be 3 digits or fewer.')
      .refine((v) => v.length === 0 || (/^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 120), {
        message: 'Enter a valid age between 1 and 120.',
      }),
    regionOfResidence: z.string().trim().max(100, 'Region must not exceed 100 characters.'),
    cc1: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
    cc2: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
    cc3: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
    sqd0: requiredRatingSchema,
    sqd1: likertScoreSchema,
    sqd2: likertScoreSchema,
    sqd3: likertScoreSchema,
    sqd4: likertScoreSchema,
    sqd5: likertScoreSchema,
    sqd6: likertScoreSchema,
    sqd7: likertScoreSchema,
    sqd8: likertScoreSchema,
    suggestions: z.string().trim().max(2000, 'Suggestions must not exceed 2,000 characters.'),
    isAnonymous: z.boolean(),
  })
  .superRefine((data, ctx) => {
    if (data.cc1 === 4) {
      if (data.cc2 !== 5) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['cc2'],
          message: 'CC2 must be Not Applicable (N/A) when CC1 option 4 is selected.',
        });
      }
      if (data.cc3 !== 4) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['cc3'],
          message: 'CC3 must be Not Applicable (N/A) when CC1 option 4 is selected.',
        });
      }
    }
  });

export type NtcCsmFeedbackFormValues = z.infer<typeof ntcCsmFeedbackSchema>;

export function createDefaultNtcCsmFormValues(
  defaults?: Partial<Pick<NtcCsmFeedbackFormValues, 'clientType' | 'regionOfResidence'>>
): NtcCsmFeedbackFormValues {
  return {
    clientType: defaults?.clientType ?? 'Citizen',
    sex: '',
    age: '',
    regionOfResidence: defaults?.regionOfResidence ?? '',
    cc1: 1,
    cc2: 1,
    cc3: 1,
    sqd0: 5,
    sqd1: 5,
    sqd2: 5,
    sqd3: 5,
    sqd4: 5,
    sqd5: 5,
    sqd6: 5,
    sqd7: 5,
    sqd8: 5,
    suggestions: '',
    isAnonymous: false,
  };
}

export interface BuildCsmPayloadContext {
  applicationId: string;
  tenantId?: string | null;
  referenceNumber?: string | null;
  serviceName?: string | null;
  senderName?: string | null;
  senderEmail?: string | null;
  channel: 'Online' | 'WalkIn';
}

export function buildNtcCsmFeedbackPayload(
  values: NtcCsmFeedbackFormValues,
  ctx: BuildCsmPayloadContext
): SubmitFeedbackPayload {
  const normalizedCc2: 1 | 2 | 3 | 4 | 5 = values.cc1 === 4 ? 5 : values.cc2;
  const normalizedCc3: 1 | 2 | 3 | 4 = values.cc1 === 4 ? 4 : values.cc3;

  const surveyRatings: NtcCsmSurveyRatings = {
    clientType: values.clientType,
    sex: values.sex,
    age: values.age.length > 0 ? values.age : undefined,
    regionOfResidence: values.regionOfResidence.length > 0 ? values.regionOfResidence : undefined,
    cc1: values.cc1,
    cc2: normalizedCc2,
    cc3: normalizedCc3,
    sqd0: values.sqd0,
    sqd1: values.sqd1,
    sqd2: values.sqd2,
    sqd3: values.sqd3,
    sqd4: values.sqd4,
    sqd5: values.sqd5,
    sqd6: values.sqd6,
    sqd7: values.sqd7,
    sqd8: values.sqd8,
    channel: ctx.channel,
  };

  const trimmedService = (ctx.serviceName ?? '').trim();
  const trimmedRef = (ctx.referenceNumber ?? '').trim();
  const subjectParts = ['NTC CSM Pre-Release Feedback'];
  if (trimmedService.length > 0) subjectParts.push(trimmedService);
  if (trimmedRef.length > 0) subjectParts.push(`(${trimmedRef})`);
  const subject = subjectParts.join(' - ').slice(0, 200);

  const trimmedSuggestions = values.suggestions.trim();
  const message =
    trimmedSuggestions.length > 0
      ? trimmedSuggestions
      : `Client completed NTC / ARTA CSM Pre-Release Survey (Overall Satisfaction SQD0: ${values.sqd0}/5).`;

  return {
    tenantId: ctx.tenantId ?? undefined,
    applicationId: ctx.applicationId,
    feedbackContext: 'PreRelease',
    referenceNumber: trimmedRef.length > 0 ? trimmedRef : undefined,
    serviceName: trimmedService.length > 0 ? trimmedService : undefined,
    senderName: values.isAnonymous ? '' : (ctx.senderName ?? '').trim(),
    senderEmail: values.isAnonymous ? '' : (ctx.senderEmail ?? '').trim(),
    subject,
    message,
    rating: values.sqd0,
    surveyRatingsJson: JSON.stringify(surveyRatings),
    isAnonymous: values.isAnonymous,
  };
}
