import { z } from 'zod';
import {
  NtcCsmClientType,
  NtcCsmLikertValue,
  NtcCsmSex,
  NtcCsmSurveyRatings,
  SubmitFeedbackPayload,
} from '@edge/api';

export interface WalkInCsmOption<TValue extends string | number> {
  value: TValue;
  label: string;
  shortLabel?: string;
}

export interface WalkInSqdQuestion {
  key: 'sqd0' | 'sqd1' | 'sqd2' | 'sqd3' | 'sqd4' | 'sqd5' | 'sqd6' | 'sqd7' | 'sqd8';
  code: string;
  dimension: string;
  statement: string;
  allowNa: boolean;
}

export const WALKIN_CLIENT_TYPE_OPTIONS: readonly WalkInCsmOption<NtcCsmClientType>[] = [
  { value: 'Citizen', label: 'Citizen' },
  { value: 'Business', label: 'Business' },
  { value: 'Government', label: 'Government' },
];

export const WALKIN_SEX_OPTIONS: readonly WalkInCsmOption<NtcCsmSex>[] = [
  { value: 'Male', label: 'Male' },
  { value: 'Female', label: 'Female' },
  { value: 'PreferNotToSay', label: 'Prefer not to say' },
];

export const WALKIN_CC1_OPTIONS: readonly WalkInCsmOption<1 | 2 | 3 | 4>[] = [
  { value: 1, label: "1. Knows CC and saw this office's CC" },
  { value: 2, label: "2. Knows CC but did NOT see this office's CC" },
  { value: 3, label: "3. Learned of CC only upon seeing this office's CC" },
  { value: 4, label: '4. Does not know CC and did not see one' },
];

export const WALKIN_CC2_OPTIONS: readonly WalkInCsmOption<1 | 2 | 3 | 4 | 5>[] = [
  { value: 1, label: '1. Easy to see' },
  { value: 2, label: '2. Somewhat easy' },
  { value: 3, label: '3. Difficult' },
  { value: 4, label: '4. Not visible' },
  { value: 5, label: '5. N/A' },
];

export const WALKIN_CC3_OPTIONS: readonly WalkInCsmOption<1 | 2 | 3 | 4>[] = [
  { value: 1, label: '1. Helped very much' },
  { value: 2, label: '2. Somewhat helped' },
  { value: 3, label: '3. Did not help' },
  { value: 4, label: '4. N/A' },
];

export const WALKIN_LIKERT_OPTIONS: readonly WalkInCsmOption<NtcCsmLikertValue>[] = [
  { value: 5, label: 'Strongly Agree', shortLabel: '5' },
  { value: 4, label: 'Agree', shortLabel: '4' },
  { value: 3, label: 'Neutral', shortLabel: '3' },
  { value: 2, label: 'Disagree', shortLabel: '2' },
  { value: 1, label: 'Strongly Disagree', shortLabel: '1' },
  { value: 'NA', label: 'N/A', shortLabel: 'N/A' },
];

export const WALKIN_SQD_QUESTIONS: readonly WalkInSqdQuestion[] = [
  { key: 'sqd0', code: 'SQD0', dimension: 'Overall Satisfaction', statement: 'I am satisfied with the service that I availed.', allowNa: false },
  { key: 'sqd1', code: 'SQD1', dimension: 'Responsiveness', statement: 'I spent a reasonable amount of time for my transaction.', allowNa: true },
  { key: 'sqd2', code: 'SQD2', dimension: 'Reliability', statement: "The office followed the transaction's requirements and steps.", allowNa: true },
  { key: 'sqd3', code: 'SQD3', dimension: 'Access & Facilities', statement: 'The steps (including payment) were easy and simple.', allowNa: true },
  { key: 'sqd4', code: 'SQD4', dimension: 'Communication', statement: 'I easily found information about my transaction.', allowNa: true },
  { key: 'sqd5', code: 'SQD5', dimension: 'Costs', statement: 'I paid a reasonable amount of fees. (N/A if free)', allowNa: true },
  { key: 'sqd6', code: 'SQD6', dimension: 'Integrity', statement: 'I feel the office was fair to everyone ("walang palakasan").', allowNa: true },
  { key: 'sqd7', code: 'SQD7', dimension: 'Assurance', statement: 'I was treated courteously by the staff and assisted well.', allowNa: true },
  { key: 'sqd8', code: 'SQD8', dimension: 'Outcome', statement: 'I got what I needed from the office.', allowNa: true },
];

const likertSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
  z.literal('NA'),
]);

export const walkInCsmSchema = z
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
    cc1: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
    cc2: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
    cc3: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
    sqd0: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
    sqd1: likertSchema,
    sqd2: likertSchema,
    sqd3: likertSchema,
    sqd4: likertSchema,
    sqd5: likertSchema,
    sqd6: likertSchema,
    sqd7: likertSchema,
    sqd8: likertSchema,
    suggestions: z.string().trim().max(2000, 'Comments must not exceed 2,000 characters.'),
    isAnonymous: z.boolean(),
  })
  .superRefine((data, ctx) => {
    if (data.cc1 === 4) {
      if (data.cc2 !== 5) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['cc2'],
          message: 'CC2 must be N/A when CC1 option 4 is selected.',
        });
      }
      if (data.cc3 !== 4) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['cc3'],
          message: 'CC3 must be N/A when CC1 option 4 is selected.',
        });
      }
    }
  });

export type WalkInCsmFormValues = z.infer<typeof walkInCsmSchema>;

export function createDefaultWalkInCsmValues(
  defaultClientType: NtcCsmClientType = 'Citizen'
): WalkInCsmFormValues {
  return {
    clientType: defaultClientType,
    sex: '',
    age: '',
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

export function buildWalkInCsmPayload(
  values: WalkInCsmFormValues,
  ctx: {
    applicationId: string;
    tenantId?: string | null;
    referenceNumber?: string | null;
    serviceName?: string | null;
    applicantName?: string | null;
    applicantEmail?: string | null;
  }
): SubmitFeedbackPayload {
  const ratings: NtcCsmSurveyRatings = {
    clientType: values.clientType,
    sex: values.sex,
    age: values.age.length > 0 ? values.age : undefined,
    cc1: values.cc1,
    cc2: values.cc1 === 4 ? 5 : values.cc2,
    cc3: values.cc1 === 4 ? 4 : values.cc3,
    sqd0: values.sqd0,
    sqd1: values.sqd1,
    sqd2: values.sqd2,
    sqd3: values.sqd3,
    sqd4: values.sqd4,
    sqd5: values.sqd5,
    sqd6: values.sqd6,
    sqd7: values.sqd7,
    sqd8: values.sqd8,
    channel: 'WalkIn',
  };

  const trimmedService = (ctx.serviceName ?? '').trim();
  const trimmedRef = (ctx.referenceNumber ?? '').trim();
  const subject = [
    'NTC CSM Walk-In Pre-Release Feedback',
    trimmedService.length > 0 ? trimmedService : null,
    trimmedRef.length > 0 ? `(${trimmedRef})` : null,
  ]
    .filter((p): p is string => p !== null)
    .join(' - ')
    .slice(0, 200);

  const trimmedMsg = values.suggestions.trim();

  return {
    tenantId: ctx.tenantId ?? undefined,
    applicationId: ctx.applicationId,
    feedbackContext: 'PreRelease',
    referenceNumber: trimmedRef.length > 0 ? trimmedRef : undefined,
    serviceName: trimmedService.length > 0 ? trimmedService : undefined,
    senderName: values.isAnonymous ? '' : (ctx.applicantName ?? '').trim(),
    senderEmail: values.isAnonymous ? '' : (ctx.applicantEmail ?? '').trim(),
    subject,
    message:
      trimmedMsg.length > 0
        ? trimmedMsg
        : `Walk-in client completed NTC / ARTA CSM Pre-Release Survey (SQD0: ${values.sqd0}/5).`,
    rating: values.sqd0,
    surveyRatingsJson: JSON.stringify(ratings),
    isAnonymous: values.isAnonymous,
  };
}
