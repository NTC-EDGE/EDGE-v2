import { useCallback, useEffect, useState } from 'react';
import { ApplicationFeedbackStatusDto, feedbackService } from '@edge/api';

export interface UseApplicationFeedbackGateParams {
  applicationId: string | undefined;
  isEligibleStage: boolean;
}

export function useApplicationFeedbackGate({
  applicationId,
  isEligibleStage,
}: UseApplicationFeedbackGateParams) {
  const [status, setStatus] = useState<ApplicationFeedbackStatusDto | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const refreshStatus = useCallback(async () => {
    if (!isEligibleStage || typeof applicationId !== 'string' || applicationId.trim().length === 0) {
      setStatus(null);
      return;
    }

    setIsLoading(true);
    const [data, err] = await feedbackService.getApplicationFeedbackStatus(applicationId);
    setIsLoading(false);

    if (err === null && data !== null) {
      setStatus(data);
    }
  }, [applicationId, isEligibleStage]);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  const markCompletedOptimistically = useCallback(
    (feedbackId: string, rating: number) => {
      if (typeof applicationId !== 'string' || applicationId.trim().length === 0) return;
      setStatus((prev) => ({
        applicationId,
        tenantId: prev?.tenantId ?? null,
        referenceNumber: prev?.referenceNumber ?? null,
        serviceName: prev?.serviceName ?? null,
        requireFeedbackBeforeRelease: prev?.requireFeedbackBeforeRelease ?? true,
        hasSubmittedFeedback: true,
        feedbackId,
        rating,
        submittedAt: new Date().toISOString(),
      }));
    },
    [applicationId]
  );

  const requireFeedbackBeforeRelease = status?.requireFeedbackBeforeRelease ?? true;
  const hasSubmittedFeedback = status?.hasSubmittedFeedback ?? false;
  const isFeedbackPending = isEligibleStage && requireFeedbackBeforeRelease && !hasSubmittedFeedback;

  return {
    feedbackStatus: status,
    isLoadingFeedback: isLoading,
    requireFeedbackBeforeRelease,
    hasSubmittedFeedback,
    isFeedbackPending,
    refreshFeedbackStatus: refreshStatus,
    markCompletedOptimistically,
  };
}
