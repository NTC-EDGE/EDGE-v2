import { useState, useCallback } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { supportTicketService, SupportTicketDto } from '@edge/api';
import {
  supportTicketSchema,
  SupportTicketFormValues,
} from '../schemas/supportTicketSchema';

export interface UseSupportTicketFormOptions {
  reporterRole?: string;
  tenantId?: string;
  onSubmitted?: (ticket: SupportTicketDto) => void;
}

const DEFAULT_VALUES: SupportTicketFormValues = {
  category: 'Queue & Workflow',
  priority: 'Medium',
  affectedModule: 'Application Queue',
  subject: '',
  description: '',
};

export function useSupportTicketForm({
  reporterRole,
  tenantId,
  onSubmitted,
}: UseSupportTicketFormOptions) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedTicket, setSubmittedTicket] = useState<SupportTicketDto | null>(null);

  const form = useForm<SupportTicketFormValues>({
    resolver: zodResolver(supportTicketSchema),
    defaultValues: DEFAULT_VALUES,
    mode: 'onBlur',
  });

  const handleSubmitTicket = form.handleSubmit(async (values) => {
    setIsSubmitting(true);
    setSubmitError(null);

    const [createdTicket, err] = await supportTicketService.submitTicket({
      category: values.category,
      priority: values.priority,
      affectedModule: values.affectedModule,
      subject: values.subject.trim(),
      description: values.description.trim(),
      reporterRole:
        typeof reporterRole === 'string' && reporterRole.trim().length > 0
          ? reporterRole.trim()
          : undefined,
      tenantId:
        typeof tenantId === 'string' && tenantId.trim().length > 0
          ? tenantId.trim()
          : undefined,
    });

    setIsSubmitting(false);

    if (err !== null || createdTicket === null) {
      setSubmitError(err ?? 'Failed to submit support ticket. Please try again.');
      return;
    }

    setSubmittedTicket(createdTicket);
    form.reset(DEFAULT_VALUES);
    if (onSubmitted !== undefined) {
      onSubmitted(createdTicket);
    }
  });

  const resetTicketState = useCallback(() => {
    setSubmitError(null);
    setSubmittedTicket(null);
    form.reset(DEFAULT_VALUES);
  }, [form]);

  return {
    form,
    isSubmitting,
    submitError,
    submittedTicket,
    handleSubmitTicket,
    resetTicketState,
  };
}
