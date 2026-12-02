import React from "react";
import { ScrollView, View } from "react-native";
import { SoaPaymentTabProps } from "./reviewTypes";
import { reviewStyles as styles } from "./reviewStyles";
import { ApplicantItem } from "../../../../types/application";
import { hasClientSubmittedPayment } from "../../data/paymentSubmissionHelpers";
import { SoaEmptyState } from "./soaPayment/SoaEmptyState";
import { SoaStatusBanners } from "./soaPayment/SoaStatusBanners";
import { SoaParticularsTable } from "./soaPayment/SoaParticularsTable";
import { SoaPaymentSummary } from "./soaPayment/SoaPaymentSummary";

export function SoaPaymentTab({
  app,
  isEditable,
  updateApplication,
  onOpenGenerateSoa,
  onPreviewReport,
}: SoaPaymentTabProps) {
  const hasSoa = app.soaItems.length > 0 || app.totalAmountDue > 0;
  const hasPayment = app.payment.amountReceived > 0 || app.payment.orNumber.trim().length > 0;

  const eligibleApplicantsCount = app.applicantsList && app.applicantsList.length > 0
    ? app.applicantsList.filter((a: ApplicantItem) => a.status !== 'Incomplete' && a.status !== 'ForEndorsement').length
    : 1;
  const isEvaluationReady =
    (app.status === 'Evaluating' || app.status === 'Approved' || app.status === 'Returned') &&
    eligibleApplicantsCount > 0;

  const canGenerateSoa = isEditable && isEvaluationReady;

  if (!hasSoa) {
    return (
      <SoaEmptyState
        app={app}
        isEditable={isEditable}
        canGenerateSoa={canGenerateSoa}
        isEvaluationReady={isEvaluationReady}
        onOpenGenerateSoa={onOpenGenerateSoa}
      />
    );
  }

  const isEvaluating = app.status === 'Evaluating';
  const isForAccountant = app.status === 'ForAccountant';
  const isPendingPayment = app.status === 'PendingPayment';
  const isPaymentSubmitted = hasClientSubmittedPayment(app);
  const isSoaReturned =
    app.status === 'Returned' ||
    app.soaStatus === 'Returned' ||
    (app.note !== undefined && (app.note.includes('SOA returned') || app.note.includes('Returned by Accountant'))) ||
    (app.status === 'Evaluating' && app.correctionAuditTrail.some(c => c.action.includes('Returned by Accountant') || c.action.includes('SOA Returned')));

  return (
    <ScrollView style={styles.tabContent} showsVerticalScrollIndicator={false}>
      <SoaStatusBanners
        isEvaluating={isEvaluating}
        isForAccountant={isForAccountant}
        isPendingPayment={isPendingPayment}
        isPaymentSubmitted={isPaymentSubmitted}
        isSoaReturned={isSoaReturned}
        isAssessmentOnly={app.isAssessmentOnly || app.intent === 'AssessmentOnly'}
        note={app.note}
      />

      <SoaParticularsTable
        app={app}
        isEditable={isEditable}
        hasPayment={hasPayment}
        isForAccountant={isForAccountant}
        isSoaReturned={isSoaReturned}
        onOpenGenerateSoa={onOpenGenerateSoa}
        onPreviewReport={onPreviewReport}
        updateApplication={updateApplication}
      />

      <SoaPaymentSummary
        app={app}
        isEditable={isEditable}
        hasPayment={hasPayment}
        isPaymentSubmitted={isPaymentSubmitted}
        isForAccountant={isForAccountant}
        onPreviewReport={onPreviewReport}
        updateApplication={updateApplication}
      />

      <View style={{ height: 80 }} />
    </ScrollView>
  );
}
