import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { FeedbackDto, feedbackService, NtcCsmClientType } from '@edge/api';
import {
  buildWalkInCsmPayload,
  createDefaultWalkInCsmValues,
  walkInCsmSchema,
  WalkInCsmFormValues,
} from '../schemas/walkInCsmSchema';

export interface UseWalkInCsmFormOptions {
  applicationId: string;
  tenantId?: string | null;
  referenceNumber?: string | null;
  serviceName?: string | null;
  applicantName?: string | null;
  applicantEmail?: string | null;
  defaultClientType?: NtcCsmClientType;
  onSuccess?: (feedback: FeedbackDto) => void;
}

export function useWalkInCsmForm({
  applicationId,
  tenantId,
  referenceNumber,
  serviceName,
  applicantName,
  applicantEmail,
  defaultClientType = 'Citizen',
  onSuccess,
}: UseWalkInCsmFormOptions) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const form = useForm<WalkInCsmFormValues>({
    resolver: zodResolver(walkInCsmSchema),
    defaultValues: createDefaultWalkInCsmValues(defaultClientType),
  });

  const cc1 = form.watch('cc1');
  useEffect(() => {
    if (cc1 === 4) {
      form.setValue('cc2', 5, { shouldValidate: true });
      form.setValue('cc3', 4, { shouldValidate: true });
    }
  }, [cc1, form]);

  const submit = form.handleSubmit(async (values) => {
    setSubmitError(null);
    setIsSubmitting(true);

    const payload = buildWalkInCsmPayload(values, {
      applicationId,
      tenantId,
      referenceNumber,
      serviceName,
      applicantName,
      applicantEmail,
    });

    const [res, err] = await feedbackService.submitApplicationReleaseFeedback(payload);
    setIsSubmitting(false);

    if (err !== null || res === null) {
      setSubmitError(err ?? 'Failed to record walk-in CSM feedback.');
      return;
    }

    if (onSuccess !== undefined) {
      onSuccess(res);
    }
  });

  return {
    form,
    isSubmitting,
    submitError,
    handleSubmit: submit,
  };
}
