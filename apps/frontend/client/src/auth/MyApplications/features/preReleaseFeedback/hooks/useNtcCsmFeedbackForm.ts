import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { FeedbackDto, feedbackService, NtcCsmClientType } from '@edge/api';
import {
  buildNtcCsmFeedbackPayload,
  createDefaultNtcCsmFormValues,
  ntcCsmFeedbackSchema,
  NtcCsmFeedbackFormValues,
} from '../schemas/ntcCsmFeedbackSchema';

export interface UseNtcCsmFeedbackFormOptions {
  applicationId: string;
  tenantId?: string | null;
  referenceNumber?: string | null;
  serviceName?: string | null;
  senderName?: string | null;
  senderEmail?: string | null;
  defaultClientType?: NtcCsmClientType;
  defaultRegionOfResidence?: string;
  channel?: 'Online' | 'WalkIn';
  onSuccess?: (feedback: FeedbackDto) => void;
}

export function useNtcCsmFeedbackForm({
  applicationId,
  tenantId,
  referenceNumber,
  serviceName,
  senderName,
  senderEmail,
  defaultClientType = 'Citizen',
  defaultRegionOfResidence = '',
  channel = 'Online',
  onSuccess,
}: UseNtcCsmFeedbackFormOptions) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const form = useForm<NtcCsmFeedbackFormValues>({
    resolver: zodResolver(ntcCsmFeedbackSchema),
    defaultValues: createDefaultNtcCsmFormValues({
      clientType: defaultClientType,
      regionOfResidence: defaultRegionOfResidence,
    }),
  });

  const cc1Value = form.watch('cc1');

  useEffect(() => {
    if (cc1Value === 4) {
      form.setValue('cc2', 5, { shouldValidate: true });
      form.setValue('cc3', 4, { shouldValidate: true });
    }
  }, [cc1Value, form]);

  const onValidSubmit = async (values: NtcCsmFeedbackFormValues) => {
    setSubmitError(null);
    setIsSubmitting(true);

    const payload = buildNtcCsmFeedbackPayload(values, {
      applicationId,
      tenantId,
      referenceNumber,
      serviceName,
      senderName,
      senderEmail,
      channel,
    });

    const [result, error] = await feedbackService.submitApplicationReleaseFeedback(payload);
    setIsSubmitting(false);

    if (error !== null || result === null) {
      setSubmitError(error ?? 'Unable to submit your NTC CSM feedback right now. Please try again.');
      return;
    }

    if (onSuccess !== undefined) {
      onSuccess(result);
    }
  };

  return {
    form,
    isSubmitting,
    submitError,
    clearSubmitError: () => setSubmitError(null),
    handleSubmit: form.handleSubmit(onValidSubmit),
  };
}
