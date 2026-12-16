import { Application } from '../../../data/applications/applicationModelTypes';
import { isApplicationPaymentSubmitted } from '../../../data/applications/applicationStatusHelpers';

const PRE_ACCOUNTANT_STATUSES = new Set([
  'DRAFT',
  'PENDING',
  'SUBMITTED',
  'EVALUATING',
  'FOR_EVALUATION',
  'RETURNED',
  'RETURNEDFOREVALUATION',
  'RETURNED_FOR_EVALUATION',
  'RETURNEDFOROP',
  'RETURNED_FOR_OP',
  'DECLINED',
  'FORACCOUNTANT',
  'FOR_ACCOUNTANT',
]);

const POST_ACCOUNTANT_STATUSES = new Set([
  'PENDINGPAYMENT',
  'PENDING_PAYMENT',
  'READY_FOR_PAYMENT',
  'PAYMENTSUBMITTED',
  'PAYMENT_SUBMITTED',
  'FORISSUANCE',
  'FOR_ISSUANCE',
  'FOR_APPROVAL',
  'COMPLETED',
  'APPROVED',
]);

export function isApplicationUnderAccountantReview(app: Application): boolean {
  const isAssessmentOnly = Boolean(app.isAssessmentOnly || app.intent === 'AssessmentOnly');
  if (isAssessmentOnly) return false;

  const orNum = app.officialReceiptNumber || app.op?.officialReceiptNumber || null;
  const isPaid = Boolean(orNum && orNum.trim().length > 0);
  if (isPaid || isApplicationPaymentSubmitted(app)) return false;

  const rawStatusUpper = (typeof app.rawStatus === 'string' ? app.rawStatus : '').toUpperCase();
  const statusUpper = (typeof app.status === 'string' ? app.status : '').toUpperCase();
  const soaStatusUpper = (app.soa && typeof app.soa.status === 'string' ? app.soa.status : '').toUpperCase();

  if (
    rawStatusUpper === 'FORACCOUNTANT' ||
    rawStatusUpper === 'FOR_ACCOUNTANT' ||
    rawStatusUpper === 'RETURNEDFOROP' ||
    rawStatusUpper === 'RETURNED_FOR_OP' ||
    statusUpper === 'FORACCOUNTANT' ||
    statusUpper === 'FOR_ACCOUNTANT' ||
    statusUpper === 'RETURNEDFOROP' ||
    statusUpper === 'RETURNED_FOR_OP'
  ) {
    return true;
  }

  return (
    soaStatusUpper === 'FORORDEROFPAYMENT' &&
    !POST_ACCOUNTANT_STATUSES.has(rawStatusUpper) &&
    !POST_ACCOUNTANT_STATUSES.has(statusUpper)
  );
}

export function isAccountantApprovedForBilling(app: Application): boolean {
  const isAssessmentOnly = Boolean(app.isAssessmentOnly || app.intent === 'AssessmentOnly');
  const rawStatusUpper = (typeof app.rawStatus === 'string' ? app.rawStatus : '').toUpperCase();
  const statusUpper = (typeof app.status === 'string' ? app.status : '').toUpperCase();
  const soaStatusUpper = (app.soa && typeof app.soa.status === 'string' ? app.soa.status : '').toUpperCase();

  if (isAssessmentOnly) {
    return (
      rawStatusUpper === 'COMPLETED' ||
      rawStatusUpper === 'APPROVED' ||
      statusUpper === 'APPROVED' ||
      statusUpper === 'COMPLETED' ||
      soaStatusUpper === 'APPROVED' ||
      Boolean(app.assessedAt)
    );
  }

  const orNum = app.officialReceiptNumber || app.op?.officialReceiptNumber || null;
  const isPaid = Boolean(orNum && orNum.trim().length > 0);
  if (isPaid || isApplicationPaymentSubmitted(app)) {
    return true;
  }

  // Strictly block SOA/OP visibility whenever the application has not passed Accountant approval,
  // even if a draft SOA or pre-created manual OP record already exists in the backend.
  if (
    (rawStatusUpper.length > 0 && PRE_ACCOUNTANT_STATUSES.has(rawStatusUpper)) ||
    (statusUpper.length > 0 && PRE_ACCOUNTANT_STATUSES.has(statusUpper)) ||
    soaStatusUpper === 'FORORDEROFPAYMENT' ||
    soaStatusUpper === 'PENDING' ||
    soaStatusUpper === 'RETURNED'
  ) {
    return false;
  }

  return (
    POST_ACCOUNTANT_STATUSES.has(rawStatusUpper) ||
    POST_ACCOUNTANT_STATUSES.has(statusUpper) ||
    soaStatusUpper === 'APPROVED'
  );
}
