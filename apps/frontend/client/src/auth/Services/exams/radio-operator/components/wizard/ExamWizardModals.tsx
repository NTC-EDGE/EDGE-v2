import React, { useRef, useState } from "react";
import { ActivityIndicator, Modal, View, Text, TouchableOpacity } from "react-native";
import { Icon, COLORS, TYPOGRAPHY } from "@edge/ui";
import { beginManualActivity, parseApiError } from "@edge/api";
import { ValidatedInput } from "../../../../../../shared/components/ValidatedInput";
import { SubmissionFailureModal } from "../../../../shared/components/SubmissionFailureModal";
import { useToast } from "../../../../../../shared/components/Toast";
import { styles } from "../ExamFilingWizard.styles";

interface ExamWizardModalsProps {
  isPreviewModalOpen: boolean;
  setIsPreviewModalOpen: (open: boolean) => void;
  handleConfirmCSVImport: () => void;
  isBulkSubmitOpen: boolean;
  setIsBulkSubmitOpen: (open: boolean) => void;
  bulkCompanyName: string;
  bulkEmail: string;
  bulkPhone: string;
  handleBulkSubmitChange: (field: "companyName" | "email" | "phone", value: string) => void;
  bulkErrors: Record<string, string>;
  bulkTouched: Record<string, boolean>;
  isSubmitting: boolean;
  setIsSubmitting: (submitting: boolean) => void;
  validateBulkSubmit: () => boolean;
  submitApplicationPayload: (isDraft?: boolean) => Promise<void>;
  onSuccess: () => void;
  isConfirmModalOpen: boolean;
  setIsConfirmModalOpen: (open: boolean) => void;
  appMode: "SINGLE" | "BULK" | "";
  applicantsCount: number;
  handleConfirmApplicantInBulk: () => void;
  onSaveDraft?: () => Promise<boolean | void> | void;
}

export function ExamWizardModals({
  isPreviewModalOpen,
  setIsPreviewModalOpen,
  handleConfirmCSVImport,
  isBulkSubmitOpen,
  setIsBulkSubmitOpen,
  bulkCompanyName,
  bulkEmail,
  bulkPhone,
  handleBulkSubmitChange,
  bulkErrors,
  bulkTouched,
  isSubmitting,
  setIsSubmitting,
  validateBulkSubmit,
  submitApplicationPayload,
  onSuccess,
  isConfirmModalOpen,
  setIsConfirmModalOpen,
  appMode,
  applicantsCount,
  handleConfirmApplicantInBulk,
  onSaveDraft,
}: ExamWizardModalsProps) {
  const toast = useToast();
  const [isFailureModalOpen, setIsFailureModalOpen] = useState(false);
  const [failureErrorMessage, setFailureErrorMessage] = useState("");
  const [isRetrying, setIsRetrying] = useState(false);
  const [isSavingDraftState, setIsSavingDraftState] = useState(false);
  const [lastSubmissionType, setLastSubmissionType] = useState<"single" | "bulk">("single");
  const submittingRef = useRef(false);

  const executeSubmission = async (isBulk = false) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmitting(true);
    setIsRetrying(true);
    setLastSubmissionType(isBulk ? "bulk" : "single");
    const endActivity = beginManualActivity("Submitting exam application...");
    try {
      await submitApplicationPayload(false);
      setIsConfirmModalOpen(false);
      setIsFailureModalOpen(false);
      if (isBulk) {
        setIsBulkSubmitOpen(false);
        toast.success(
          "Applications Submitted",
          "Your bulk radio operator exam applications have been submitted successfully."
        );
      } else {
        toast.success(
          "Application Submitted",
          "Your radio operator exam application has been received and is now under review."
        );
      }
      onSuccess();
    } catch (err: unknown) {
      setIsConfirmModalOpen(false);
      console.error("Exam application submission failed:", err);
      const msg = parseApiError(
        err,
        "Failed to submit exam application. Please try again."
      );
      setFailureErrorMessage(msg);
      setIsFailureModalOpen(true);
      toast.error("Submission Incomplete", msg);
    } finally {
      endActivity();
      submittingRef.current = false;
      setIsSubmitting(false);
      setIsRetrying(false);
    }
  };

  const handleBulkFinalSubmit = async () => {
    if (!validateBulkSubmit()) return;
    await executeSubmission(true);
  };

  const handleSingleFinalSubmit = async () => {
    await executeSubmission(false);
  };

  const handleRetry = async () => {
    await executeSubmission(lastSubmissionType === "bulk");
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
        "Your exam application progress has been saved as a draft."
      );
    } catch (draftErr: unknown) {
      console.error("Failed to save exam draft:", draftErr);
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
      {/* CSV Import Preview Modal */}
      <Modal visible={isPreviewModalOpen} transparent animationType="slide">
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "center", alignItems: "center", padding: 20 }}>
          <View style={{ backgroundColor: "#ffffff", borderRadius: 12, padding: 20, width: "100%", maxWidth: 600 }}>
            <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 16, fontWeight: "700", marginBottom: 12 }}>
              CSV IMPORT DATA INGESTION PREVIEW
            </Text>
            <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13, color: COLORS.neutral[500], marginBottom: 16 }}>
              Review parsed entries from uploaded spreadsheet:
            </Text>

            <View style={{ borderWidth: 1, borderColor: COLORS.neutral[200], borderRadius: 6, overflow: "hidden", marginBottom: 20 }}>
              <View style={{ flexDirection: "row", backgroundColor: COLORS.neutral[100], padding: 8 }}>
                <Text style={{ flex: 1, fontSize: 11, fontWeight: "700" }}>Name</Text>
                <Text style={{ flex: 1, fontSize: 11, fontWeight: "700" }}>Exam Type</Text>
                <Text style={{ flex: 1, fontSize: 11, fontWeight: "700" }}>Status</Text>
              </View>
              {["John Smith Doe Jr.", "Maria Santos Reyes", "Juan Dela Cruz"].map((name, i) => (
                <View key={name} style={{ flexDirection: "row", padding: 8, borderTopWidth: 1, borderTopColor: COLORS.neutral[200] }}>
                  <Text style={{ flex: 1, fontSize: 11, fontWeight: "600" }}>{name}</Text>
                  <Text style={{ flex: 1, fontSize: 11 }}>Amateur (Class {i === 0 ? "A" : i === 1 ? "B" : "C"})</Text>
                  <Text style={{ flex: 1, fontSize: 11, color: "green", fontWeight: "600" }}>Valid</Text>
                </View>
              ))}
            </View>

            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 12 }}>
              <TouchableOpacity onPress={() => setIsPreviewModalOpen(false)} style={styles.btnSecondary}>
                <Text style={styles.btnSecondaryText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleConfirmCSVImport} style={[styles.btnPrimary, styles.btnPrimaryActive]}>
                <Text style={[styles.btnPrimaryText, styles.btnPrimaryTextActive]}>Confirm Ingestion</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Submit Applications Bulk Modal */}
      <Modal visible={isBulkSubmitOpen} transparent animationType="fade">
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "center", alignItems: "center", padding: 20 }}>
          <View style={{ backgroundColor: "#ffffff", borderRadius: 12, padding: 24, width: "100%", maxWidth: 440 }}>
            <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 18, fontWeight: "700", color: COLORS.neutral[900], marginBottom: 8 }}>
              Submit Applications
            </Text>
            <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13.5, color: COLORS.neutral[500], marginBottom: 20 }}>
              Please provide contact details to submit this batch of {applicantsCount} applications:
            </Text>

            <ValidatedInput
              label="Company Name"
              placeholder="Enter Company Name"
              value={bulkCompanyName}
              onChangeText={(val: string) => handleBulkSubmitChange("companyName", val)}
              error={bulkErrors.companyName}
              touched={bulkTouched.companyName}
              required
            />
            <ValidatedInput
              label="Email Address"
              placeholder="company@domain.com"
              value={bulkEmail}
              onChangeText={(val: string) => handleBulkSubmitChange("email", val)}
              error={bulkErrors.email}
              touched={bulkTouched.email}
              required
            />
            <ValidatedInput
              label="Phone Number"
              placeholder="09XXXXXXXXX"
              value={bulkPhone}
              onChangeText={(val: string) => handleBulkSubmitChange("phone", val)}
              error={bulkErrors.phone}
              touched={bulkTouched.phone}
              required
            />

            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 12, marginTop: 16 }}>
              <TouchableOpacity disabled={isSubmitting} onPress={() => setIsBulkSubmitOpen(false)} style={styles.btnSecondary}>
                <Text style={styles.btnSecondaryText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity disabled={isSubmitting} onPress={handleBulkFinalSubmit} style={[styles.btnPrimary, styles.btnPrimaryActive, { flexDirection: "row", gap: 8, alignItems: "center" }]}>
                {isSubmitting ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
                <Text style={[styles.btnPrimaryText, styles.btnPrimaryTextActive]}>
                  {isSubmitting ? "Submitting..." : "Submit"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Confirmation Modal */}
      <Modal visible={isConfirmModalOpen} transparent animationType="fade">
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "center", alignItems: "center" }}>
          <View style={{ backgroundColor: "#ffffff", borderRadius: 12, padding: 24, width: "100%", maxWidth: 440 }}>
            <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 18, fontWeight: "700", color: COLORS.neutral[900], marginBottom: 12 }}>
              {appMode === "BULK" ? "Confirm Applicant Details?" : "Confirm Application Submission?"}
            </Text>
            <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 14, color: COLORS.neutral[600], lineHeight: 20, marginBottom: 24 }}>
              {appMode === "BULK"
                ? "Are you sure you want to confirm this applicant's details?"
                : "Are you sure you want to submit this examination application to the NTC? Once submitted, you cannot modify the details."}
            </Text>

            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 12 }}>
              <TouchableOpacity disabled={isSubmitting} onPress={() => setIsConfirmModalOpen(false)} style={styles.btnSecondary}>
                <Text style={styles.btnSecondaryText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={isSubmitting}
                onPress={() => {
                  if (isSubmitting) return;
                  if (appMode === "BULK") {
                    setIsConfirmModalOpen(false);
                    handleConfirmApplicantInBulk();
                  } else {
                    void handleSingleFinalSubmit();
                  }
                }}
                style={[styles.btnPrimary, styles.btnPrimaryActive, { flexDirection: "row", gap: 8, alignItems: "center" }]}
              >
                {isSubmitting ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
                <Text style={[styles.btnPrimaryText, styles.btnPrimaryTextActive]}>
                  {appMode === "BULK" ? "Confirm" : isSubmitting ? "Submitting..." : "Yes, Submit"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Submission Failure Modal */}
      <SubmissionFailureModal
        visible={isFailureModalOpen}
        errorMessage={failureErrorMessage}
        onRetry={handleRetry}
        onSaveDraft={handleSaveDraftAction}
        onClose={() => setIsFailureModalOpen(false)}
        isRetrying={isRetrying}
        isSavingDraft={isSavingDraftState}
      />
    </>
  );
}

