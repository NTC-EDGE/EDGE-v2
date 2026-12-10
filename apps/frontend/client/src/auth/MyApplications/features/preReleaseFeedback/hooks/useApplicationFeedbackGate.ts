import { useCallback, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { ApplicationFeedbackStatusDto, feedbackService } from '@edge/api';

const OPTIONAL_SKIP_STORAGE_PREFIX = 'ntc_edge_csm_optional_skipped_';

function readOptionalSkipFlag(applicationId?: string): boolean {
  if (typeof applicationId !== 'string' || applicationId.trim().length === 0) return false;
  try {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage.getItem(`${OPTIONAL_SKIP_STORAGE_PREFIX}${applicationId}`) === '1';
    }
  } catch {
    // Ignore storage read errors
  }
  return false;
}

function writeOptionalSkipFlag(applicationId?: string): void {
  if (typeof applicationId !== 'string' || applicationId.trim().length === 0) return;
  try {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(`${OPTIONAL_SKIP_STORAGE_PREFIX}${applicationId}`, '1');
    }
  } catch {
    // Ignore storage write errors
  }
}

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
  const [hasSkippedOptionalFeedback, setHasSkippedOptionalFeedback] = useState<boolean>(() =>
    readOptionalSkipFlag(applicationId)
  );

  useEffect(() => {
    setHasSkippedOptionalFeedback(readOptionalSkipFlag(applicationId));
  }, [applicationId]);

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

  const markOptionalFeedbackSkipped = useCallback(() => {
    writeOptionalSkipFlag(applicationId);
    setHasSkippedOptionalFeedback(true);
  }, [applicationId]);

  const requireFeedbackBeforeRelease = status?.requireFeedbackBeforeRelease ?? true;
  const hasSubmittedFeedback = status?.hasSubmittedFeedback ?? false;
  const isFeedbackPending = isEligibleStage && requireFeedbackBeforeRelease && !hasSubmittedFeedback;
  const isFeedbackOptionalAvailable =
    isEligibleStage && status !== null && !status.requireFeedbackBeforeRelease && !hasSubmittedFeedback;

  return {
    feedbackStatus: status,
    isLoadingFeedback: isLoading,
    requireFeedbackBeforeRelease,
    hasSubmittedFeedback,
    isFeedbackPending,
    isFeedbackOptionalAvailable,
    hasSkippedOptionalFeedback,
    markOptionalFeedbackSkipped,
    refreshFeedbackStatus: refreshStatus,
    markCompletedOptimistically,
  };
}
