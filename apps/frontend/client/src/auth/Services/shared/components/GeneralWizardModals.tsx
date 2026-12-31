import React, { useRef, useState } from "react";
import { beginManualActivity, parseApiError } from "@edge/api";
import { DeclarationModal } from "./DeclarationModal";
import { FeedbackModal } from "./FeedbackModal";
import { PostSubmissionSuccessModal } from "./PostSubmissionSuccessModal";
import { SubmissionFailureModal } from "./SubmissionFailureModal";
import { useToast } from "../../../../shared/components/Toast";

interface GeneralWizardModalsProps {
  serviceTitle?: string;
  isConfirmModalOpen: boolean;
  setIsConfirmModalOpen: (open: boolean) => void;
  isAgreedToTerms: boolean;
  setIsAgreedToTerms: (agreed: boolean | ((p: boolean) => boolean)) => void;
  submitApplicationPayload: (isDraft?: boolean) => Promise<void>;
  submitFeedback?: (rating: number, comment: string) => Promise<void>;
  isFeedbackModalOpen: boolean;
  setIsFeedbackModalOpen: (open: boolean) => void;
  feedbackRating: number;
  setFeedbackRating: (rating: number) => void;
  feedbackComment: string;
  setFeedbackComment: (comment: string) => void;
  isSubmitting: boolean;
  setIsSubmitting: (submitting: boolean) => void;
  onSuccess: () => void;
  onApplyMore?: () => void;
  onSaveDraft?: () => Promise<boolean | void> | void;
}

export function GeneralWizardModals({
  serviceTitle,
  isConfirmModalOpen,
  setIsConfirmModalOpen,
  isAgreedToTerms,
  setIsAgreedToTerms,
  submitApplicationPayload,
  submitFeedback,
  isFeedbackModalOpen,
  setIsFeedbackModalOpen,
  feedbackRating,
  setFeedbackRating,
  feedbackComment,
  setFeedbackComment,
  isSubmitting,
  setIsSubmitting,
  onSuccess,
  onApplyMore,
  onSaveDraft,
}: GeneralWizardModalsProps) {
  const toast = useToast();
  const [isPostSubmissionModalOpen, setIsPostSubmissionModalOpen] = useState(false);
  const [isFailureModalOpen, setIsFailureModalOpen] = useState(false);
  const [failureErrorMessage, setFailureErrorMessage] = useState("");
  const [isRetrying, setIsRetrying] = useState(false);
  const [isSavingDraftState, setIsSavingDraftState] = useState(false);
  const submittingRef = useRef(false);

  const executeSubmission = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmitting(true);
    setIsRetrying(true);
    const endActivity = beginManualActivity("Submitting application...");
    try {
      await submitApplicationPayload(false);
      setIsConfirmModalOpen(false);
      setIsFailureModalOpen(false);
      toast.success(
        "Application Submitted",
        "Your application has been received and is now under review by NTC officers."
      );
      setIsFeedbackModalOpen(false);
      setIsPostSubmissionModalOpen(true);
    } catch (err: unknown) {
      setIsConfirmModalOpen(false);
      console.error("[GeneralWizardModals] Submission failed:", err);
      const message = parseApiError(err, "Submission failed. Please try again.");
      setFailureErrorMessage(message);
      setIsFailureModalOpen(true);
      toast.error("Submission Incomplete", message);
    } finally {
      endActivity();
      submittingRef.current = false;
      setIsSubmitting(false);
      setIsRetrying(false);
    }
  };

  const handleSaveDraftAction = async () => {
    setIsSavingDraftState(true);
    const endActivity = beginManualActivity("Saving draft...");
    try {
      if (onSaveDraft) {
        await onSaveDraft();
      } else {
        await submitApplicationPayload(true);
      }
      setIsFailureModalOpen(false);
      toast.success(
        "Draft Saved",
        "Your application progress and documents have been saved as a draft."
      );
    } catch (draftErr: unknown) {
      console.error("[GeneralWizardModals] Draft save failed:", draftErr);
      toast.error(
        "Draft Save Failed",
        parseApiError(draftErr, "Failed to save draft. Please check your connection.")
      );
    } finally {
      endActivity();
      setIsSavingDraftState(false);
    }
  };

  return (
    <>
      <DeclarationModal
        visible={isConfirmModalOpen}
        onClose={() => { if (!isSubmitting) setIsConfirmModalOpen(false); }}
        isAgreed={isAgreedToTerms}
        isSubmitting={isSubmitting}
        onToggleAgree={() => setIsAgreedToTerms((prev) => !prev)}
        onConfirm={executeSubmission}
      />

      <FeedbackModal
        visible={isFeedbackModalOpen}
        rating={feedbackRating}
        setRating={setFeedbackRating}
        comment={feedbackComment}
        setComment={setFeedbackComment}
        onSubmit={async () => {
          if (feedbackRating > 0 && submitFeedback) {
            await submitFeedback(feedbackRating, feedbackComment);
          }
          setIsFeedbackModalOpen(false);
          setIsPostSubmissionModalOpen(true);
        }}
        onSkip={() => {
          setIsFeedbackModalOpen(false);
          setIsPostSubmissionModalOpen(true);
        }}
      />

      <PostSubmissionSuccessModal
        visible={isPostSubmissionModalOpen}
        serviceTitle={serviceTitle}
        onViewApplications={() => {
          setIsPostSubmissionModalOpen(false);
          onSuccess();
        }}
        onApplyMore={() => {
          setIsPostSubmissionModalOpen(false);
          if (onApplyMore) {
            onApplyMore();
          } else {
            onSuccess();
          }
        }}
      />

      <SubmissionFailureModal
        visible={isFailureModalOpen}
        errorMessage={failureErrorMessage}
        onRetry={executeSubmission}
        onSaveDraft={handleSaveDraftAction}
        onClose={() => setIsFailureModalOpen(false)}
        isRetrying={isRetrying}
        isSavingDraft={isSavingDraftState}
      />
    </>
  );
}
