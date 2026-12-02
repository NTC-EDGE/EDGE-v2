import { ApplicationData, AuditTrailEntry } from '../../../types/application';

function containsPaymentSubmissionMarker(text: string | undefined | null): boolean {
  if (typeof text !== 'string' || text.trim().length === 0) return false;
  const lower = text.toLowerCase();
  return (
    lower.includes('client submitted payment') ||
    lower.includes('payment submitted') ||
    lower.includes('submit payment') ||
    lower.includes('[payment_breakdown:') ||
    lower.includes('ref:')
  );
}

function isHistoryPaymentSubmissionAction(entry: AuditTrailEntry): boolean {
  const actionLower = (entry.action || '').toLowerCase();
  return (
    actionLower.includes('client submitted payment') ||
    actionLower.includes('payment submitted') ||
    actionLower.includes('submit payment')
  );
}

function isHistoryPaymentResetAction(entry: AuditTrailEntry): boolean {
  const actionLower = (entry.action || '').toLowerCase();
  return (
    actionLower.includes('returned') ||
    actionLower.includes('soa approved by accountant')
  );
}

/**
 * Determines whether the applicant has submitted payment details (online or declared)
 * for the current billing cycle of an application.
 *
 * Uses authoritative OP status (`Processing` / `Paid`), recorded payment details,
 * and chronologically-ordered audit history (oldest -> newest).
 */
export function hasClientSubmittedPayment(app: ApplicationData): boolean {
  // 1. Authoritative Order of Payment status from backend
  if (
    Array.isArray(app.opsList) &&
    app.opsList.some((op) => {
      const st = (op.status || '').toLowerCase();
      return st === 'processing' || st === 'paid';
    })
  ) {
    return true;
  }

  // 2. Recorded payment details or breakdown remarks on active payment object
  if (app.payment !== undefined && app.payment !== null) {
    if (
      app.payment.amountReceived > 0 ||
      app.payment.orNumber.trim().length > 0 ||
      (typeof app.payment.checkNumber === 'string' && app.payment.checkNumber.trim().length > 0) ||
      containsPaymentSubmissionMarker(app.payment.remarks)
    ) {
      return true;
    }
  }

  // 3. Chronological audit trail check (buildAuditTrailList sorts oldest -> newest)
  if (Array.isArray(app.history) && app.history.length > 0) {
    let lastPaymentIdx = -1;
    let lastResetIdx = -1;

    for (let idx = 0; idx < app.history.length; idx++) {
      const entry = app.history[idx];
      if (entry === undefined) continue;
      if (isHistoryPaymentSubmissionAction(entry)) {
        lastPaymentIdx = idx;
      } else if (isHistoryPaymentResetAction(entry)) {
        lastResetIdx = idx;
      }
    }

    if (lastPaymentIdx !== -1 && lastPaymentIdx > lastResetIdx) {
      return true;
    }

    // If a reset happened after all recorded payment history (and OP is no longer Processing/Paid),
    // do not fall back to a stale app.note.
    if (lastResetIdx !== -1 && lastPaymentIdx !== -1 && lastResetIdx > lastPaymentIdx) {
      return false;
    }
  }

  // 4. Fallback to application remarks/note
  return containsPaymentSubmissionMarker(app.note);
}
