import { ApplicationDto, ApplicationSummaryDto, SYSTEM_ROLES } from '@edge/api';
import {
  ApplicationStatus,
  ApplicationCategory,
  QueueTab,
} from '../../../types/application';

export function parseApplicationCategory(cat?: string, serviceName?: string): ApplicationCategory {
  const valid: ApplicationCategory[] = ['Exams', 'Permits', 'Licenses', 'Accreditations', 'Certificates', 'Complaints and Request'];
  if (cat && typeof cat === 'string') {
    const trimmed = cat.trim();
    const exact = valid.find((c) => c.toLowerCase() === trimmed.toLowerCase());
    if (exact) return exact;

    const lower = trimmed.toLowerCase();
    if (lower.includes('cert') || lower.includes('roc') || lower.includes('goc')) return 'Certificates';
    if (lower.includes('licen') || lower.includes('rsl') || lower.includes('amateur')) return 'Licenses';
    if (lower.includes('exam') || lower.includes('admission') || lower.includes('operator examination')) return 'Exams';
    if (lower.includes('accredit') || lower.includes('dealer') || lower.includes('manufacturer') || lower.includes('service center')) return 'Accreditations';
    if (lower.includes('permit') || lower.includes('purchase') || lower.includes('possess') || lower.includes('import')) return 'Permits';
    if (lower.includes('complaint') || lower.includes('request')) return 'Complaints and Request';
  }

  if (serviceName && typeof serviceName === 'string') {
    const s = serviceName.trim().toLowerCase();
    if (s.includes('cert') || s.includes('roc') || s.includes('goc') || s.includes('radio operator')) return 'Certificates';
    if (s.includes('license') || s.includes('rsl') || s.includes('amateur radio')) return 'Licenses';
    if (s.includes('exam') || s.includes('admission') || s.includes('operator examination')) return 'Exams';
    if (s.includes('accredit') || s.includes('dealer') || s.includes('manufacturer') || s.includes('service center')) return 'Accreditations';
    if (s.includes('permit') || s.includes('purchase') || s.includes('possess') || s.includes('import')) return 'Permits';
    if (s.includes('complaint') || s.includes('request')) return 'Complaints and Request';
  }

  return 'Permits';
}

export function mapBEStatusToFE(status: string): ApplicationStatus {
  const map: Record<string, ApplicationStatus> = {
    Draft: 'Draft',
    Submitted: 'Submitted',
    Evaluating: 'Evaluating',
    Returned: 'Returned',
    ReturnedForEvaluation: 'ReturnedForEvaluation',
    ReturnedForOp: 'ReturnedForOp',
    Approved: 'Approved',
    Completed: 'Completed',
    ForAccountant: 'ForAccountant',
    PendingPayment: 'PendingPayment',
    ForIssuance: 'ForIssuance',
  };
  return map[status] ?? 'Submitted';
}

export function isGenericOfficer(name?: string | null, office?: string | null): boolean {
  if (!name) return true;
  const n = name.trim().toLowerCase();
  return (
    n.length === 0 ||
    n === 'user' ||
    n === 'unassigned' ||
    n === 'authorized officer' ||
    n === 'officer' ||
    n === 'evaluating officer' ||
    n === 'ntc officer' ||
    n === 'admin' ||
    n === 'system admin' ||
    n === 'chief, eod' ||
    n === 'chief of eod' ||
    n === 'eod chief' ||
    n === 'regional director' ||
    n === 'special collecting officer' ||
    n === 'evaluator' ||
    n === 'legal' ||
    n === 'legal officer' ||
    n === 'accountant' ||
    n === 'cashier' ||
    n === 'issuing officer' ||
    n === 'releasing officer' ||
    n === 'approving officer' ||
    n === 'return officer' ||
    n === 'processing officer' ||
    n === (office ?? '').toLowerCase()
  );
}

export function formatDateLabel(isoDate: string): string {
  const date = new Date(isoDate);
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

export function parseBackendQueueTab(tab?: string): QueueTab | null {
  if (!tab || typeof tab !== 'string') return null;
  const trimmed = tab.trim().toLowerCase();
  if (trimmed === 'pending') return 'pending';
  if (trimmed === 'issuance' || trimmed === 'forissuance') return 'issuance';
  if (trimmed === 'history') return 'history';
  if (trimmed === 'archived') return 'archived';
  if (trimmed === 'activity' || trimmed === 'all') return 'activity';
  return null;
}

export function isAccountantRole(role?: string): boolean {
  if (!role) return false;
  const lower = role.trim().toLowerCase();
  return lower === SYSTEM_ROLES.Accountant.toLowerCase();
}

export function isCashierRole(role?: string): boolean {
  if (!role) return false;
  const lower = role.trim().toLowerCase();
  return lower === SYSTEM_ROLES.Cashier.toLowerCase();
}

export function isEvaluatorOrSupervisorRole(role?: string): boolean {
  if (!role) return false;
  const lower = role.trim().toLowerCase();
  return (
    lower === SYSTEM_ROLES.Evaluator.toLowerCase() ||
    lower === SYSTEM_ROLES.ChiefOfEod.toLowerCase() ||
    lower === SYSTEM_ROLES.RegionalDirector.toLowerCase()
  );
}

export interface WorkflowCapabilities {
  canEvaluate?: boolean;
  canAccountant?: boolean;
  canCashier?: boolean;
  canIssue?: boolean;
}

export function deriveQueueTab(
  status: ApplicationStatus,
  role?: string,
  context?: {
    hasSoa?: boolean;
    hasOp?: boolean;
    hasAccountantHistory?: boolean;
    hasCashierHistory?: boolean;
    remarks?: string;
    category?: string;
    capabilities?: WorkflowCapabilities;
    isArchived?: boolean;
  }
): QueueTab {
  if (context?.isArchived === true || status === 'Returned') {
    return 'archived';
  }

  const caps = context?.capabilities;
  if (caps !== undefined) {
    const stageCount =
      (caps.canEvaluate === true ? 1 : 0) +
      (caps.canAccountant === true ? 1 : 0) +
      (caps.canCashier === true ? 1 : 0);

    if (status === 'ForIssuance' && caps.canIssue === true) {
      return 'issuance';
    }

    if (stageCount >= 2 || (stageCount === 1 && (
      (caps.canEvaluate === true && (status === 'Submitted' || status === 'Evaluating' || status === 'ReturnedForEvaluation')) ||
      (caps.canAccountant === true && (status === 'ForAccountant' || status === 'ReturnedForOp')) ||
      (caps.canCashier === true && status === 'PendingPayment')
    ))) {
      if (caps.canEvaluate === true && (status === 'Submitted' || status === 'Evaluating' || status === 'ReturnedForEvaluation')) {
        return 'pending';
      }
      if (caps.canAccountant === true && (status === 'ForAccountant' || status === 'ReturnedForOp')) {
        return 'pending';
      }
      if (caps.canCashier === true && status === 'PendingPayment') {
        return 'pending';
      }
      if (
        status === 'Approved' ||
        status === 'Completed' ||
        status === 'ForIssuance' ||
        (caps.canEvaluate === true && (status === 'ForAccountant' || status === 'ReturnedForOp' || status === 'PendingPayment')) ||
        (caps.canAccountant === true && (context?.hasSoa === true || context?.hasAccountantHistory === true || status === 'PendingPayment' || status === 'ReturnedForEvaluation')) ||
        (caps.canCashier === true && (context?.hasOp === true || context?.hasCashierHistory === true))
      ) {
        return 'history';
      }
      return 'activity';
    }
  }

  if (role?.toLowerCase().includes('legal')) {
    if (context?.category === 'Complaints and Request') {
      if (status === 'Submitted' || status === 'Evaluating' || status === 'ReturnedForEvaluation') return 'pending';
      if (status === 'Completed' || status === 'Approved') return 'history';
      return 'activity';
    }
    if (status === 'Completed' || status === 'Approved') return 'history';
    return 'activity';
  }

  if (isAccountantRole(role)) {
    if (status === 'ForAccountant' || status === 'ReturnedForOp') return 'pending';
    const hasAccountantTouch =
      context?.hasSoa === true ||
      context?.hasAccountantHistory === true ||
      (typeof context?.remarks === 'string' && context.remarks.toLowerCase().includes('accountant')) ||
      status === 'PendingPayment' ||
      status === 'ForIssuance' ||
      status === 'Approved' ||
      status === 'Completed' ||
      status === 'ReturnedForEvaluation';
    if (hasAccountantTouch) return 'history';
    return 'activity';
  }

  if (isCashierRole(role)) {
    if (status === 'PendingPayment') return 'pending';
    const hasCashierTouch =
      context?.hasOp === true ||
      context?.hasCashierHistory === true ||
      (typeof context?.remarks === 'string' && context.remarks.toLowerCase().includes('cashier')) ||
      status === 'ForIssuance' ||
      status === 'Completed' ||
      status === 'Approved';
    if (hasCashierTouch) return 'history';
    return 'activity';
  }

  if (status === 'ForIssuance') {
    return 'issuance';
  }

  if (isEvaluatorOrSupervisorRole(role)) {
    if (status === 'Submitted' || status === 'Evaluating' || status === 'ReturnedForEvaluation') return 'pending';
    if (status === 'ForAccountant' || status === 'ReturnedForOp' || status === 'PendingPayment' || status === 'Approved' || status === 'Completed') return 'history';
    return 'activity';
  }

  if (
    status === 'Submitted' ||
    status === 'Evaluating' ||
    status === 'ReturnedForEvaluation' ||
    status === 'ForAccountant' ||
    status === 'ReturnedForOp' ||
    status === 'PendingPayment'
  ) {
    return 'pending';
  }
  if (status === 'Approved' || status === 'Completed') {
    return 'history';
  }
  return 'activity';
}

export interface EndorsementState {
  endorsedTo?: string;
  endorsedBy?: string;
  isActivelyEndorsed: boolean;
}

export function parseEndorsementState(dto: ApplicationDto | ApplicationSummaryDto): EndorsementState {
  const histories = 'histories' in dto && Array.isArray(dto.histories) ? dto.histories : [];
  if (histories.length > 0) {
    const sorted = [...histories].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
    const reversed = [...sorted].reverse();
    const latestEndorseIdx = reversed.findIndex(
      (h) => (h.action && h.action.toLowerCase().includes('endorsed to')) || (h.remarks && h.remarks.toLowerCase().includes('endorsed to'))
    );

    if (latestEndorseIdx !== -1) {
      const subsequentEntries = reversed.slice(0, latestEndorseIdx);
      const wasReturnedOrAdvanced = subsequentEntries.some(
        (h) =>
          (h.action && (h.action.toLowerCase().includes('returned') || h.action.toLowerCase().includes('approved') || h.action.toLowerCase().includes('forwarded'))) ||
          (h.remarks && h.remarks.toLowerCase().includes('returned')) ||
          h.toStatus === 'Returned' ||
          h.toStatus === 'ReturnedForEvaluation' ||
          h.toStatus === 'ReturnedForOp' ||
          h.toStatus === 'ForAccountant' ||
          h.toStatus === 'PendingPayment' ||
          h.toStatus === 'Completed' ||
          h.toStatus === 'Approved'
      );

      if (!wasReturnedOrAdvanced) {
        const endorseEntry = reversed[latestEndorseIdx];
        const endorsedBy = endorseEntry.staffName || undefined;

        let endorsedTo: string | undefined = undefined;
        if (endorseEntry.action && endorseEntry.action.toLowerCase().includes('endorsed to')) {
          const match = endorseEntry.action.match(/endorsed to\s+([^,.(]+)/i);
          if (match && match[1]) {
            endorsedTo = match[1].trim();
          }
        }
        if (!endorsedTo && endorseEntry.remarks && endorseEntry.remarks.toLowerCase().includes('endorsed to')) {
          const match = endorseEntry.remarks.match(/endorsed to\s+([^,(.]+)/i);
          if (match && match[1]) {
            endorsedTo = match[1].trim();
          }
        }

        if (endorsedTo) {
          return { endorsedTo, endorsedBy, isActivelyEndorsed: true };
        }
      }
    }
  }

  // Fallback: Check dto.remarks if histories not populated or in summary DTO
  if (dto.remarks && dto.remarks.toLowerCase().includes('endorsed to') && !dto.remarks.toLowerCase().includes('returned')) {
    const match = dto.remarks.match(/endorsed to\s+([^,(.]+)/i);
    if (match && match[1]) {
      return {
        endorsedTo: match[1].trim(),
        endorsedBy: undefined,
        isActivelyEndorsed: true,
      };
    }
  }

  return { endorsedTo: undefined, endorsedBy: undefined, isActivelyEndorsed: false };
}

export type ApplicationHistoryLike = {
  action?: string | null;
  remarks?: string | null;
  performedByUserId?: string | null;
  staffName?: string | null;
  staffRole?: string | null;
  role?: string | null;
  toStatus?: string | null;
  status?: string | null;
  timestamp?: string;
};

export function isNonWorkflowUtilityAction(h?: ApplicationHistoryLike | null): boolean {
  if (!h) return false;
  const act = (h.action || '').trim().toLowerCase();
  return (
    act === 'application record edited' ||
    act.includes('pinned') ||
    act.includes('unpinned') ||
    act.includes('archived') ||
    act.includes('unarchived')
  );
}

export type GenericHistoryEntry = ApplicationHistoryLike;

/**
 * Checks whether a history entry represents a release or un-take action.
 */
export function isReleaseOrUntakeAction(h?: ApplicationHistoryLike | null): boolean {
  if (!h) return false;
  const act = (h.action || '').toLowerCase();
  const rem = (h.remarks || '').toLowerCase();
  return (
    act.includes('released') ||
    act.includes('un-take') ||
    act.includes('untake') ||
    act.includes('un-claim') ||
    act.includes('unclaim') ||
    act.includes('returned to queue') ||
    act.includes('relinquished') ||
    rem.includes('released by') ||
    rem.includes('returned to queue') ||
    rem.includes('un-taken') ||
    rem.includes('untaken')
  );
}

/**
 * Checks whether a history entry represents an accountant releasing an application back to the queue.
 */
export function isAccountantReleaseAction(h?: ApplicationHistoryLike | null): boolean {
  if (!h || !isReleaseOrUntakeAction(h)) return false;
  const rol = (h.staffRole || h.role || '').toLowerCase();
  const act = (h.action || '').toLowerCase();
  const rem = (h.remarks || '').toLowerCase();
  const st = (h.toStatus || h.status || '').toLowerCase();
  return (
    rol.includes('accountant') ||
    act.includes('financial') ||
    act.includes('accountant') ||
    rem.includes('financial review released') ||
    rem.includes('accountant queue') ||
    st === 'foraccountant'
  );
}

/**
 * Checks whether a history entry represents an active claim or processing action by an accountant.
 */
export function isAccountantClaimAction(h?: ApplicationHistoryLike | null): boolean {
  if (!h || isReleaseOrUntakeAction(h)) return false;
  const act = (h.action || '').toLowerCase();
  const rem = (h.remarks || '').toLowerCase();
  const rol = (h.staffRole || h.role || '').toLowerCase();
  const st = (h.toStatus || h.status || '').toLowerCase();

  // Exclude actions that are forwarding/re-submitting TO accountant or performed by evaluators/engineers
  if (
    act.includes('forwarded to accountant') ||
    act.includes('forward to accountant') ||
    act.includes('re-submitted to accountant') ||
    act.includes('resubmitted to accountant') ||
    act.includes('approved & forwarded') ||
    act.includes('status updated to foraccountant') ||
    act.includes('order of payment initialized') ||
    act.includes('assessment approved by evaluator') ||
    rem.includes('forwarded to accountant') ||
    rem.includes('endorsed for order of payment review') ||
    rol.includes('evaluat') ||
    rol.includes('engineer')
  ) {
    return false;
  }

  return (
    rol.includes('accountant') ||
    act.includes('financial review') ||
    act.includes('soa approved by accountant') ||
    act.includes('approved by accountant') ||
    act.includes('returned by accountant') ||
    (act.includes('take application') && (st === 'foraccountant' || rol.includes('accountant'))) ||
    rem.includes('financial review started') ||
    rem.includes('approved by accountant') ||
    rem.includes('returned by accountant')
  );
}

/**
 * Checks whether a history entry represents a cashier releasing an application back to the queue.
 */
export function isCashierReleaseAction(h?: ApplicationHistoryLike | null): boolean {
  if (!h || !isReleaseOrUntakeAction(h)) return false;
  const rol = (h.staffRole || h.role || '').toLowerCase();
  const act = (h.action || '').toLowerCase();
  const rem = (h.remarks || '').toLowerCase();
  const st = (h.toStatus || h.status || '').toLowerCase();
  return (
    rol.includes('cashier') ||
    act.includes('payment') ||
    act.includes('cashier') ||
    rem.includes('payment verification released') ||
    rem.includes('cashier queue') ||
    st === 'pendingpayment'
  );
}

/**
 * Checks whether a history entry represents an active claim or processing action by a cashier.
 */
export function isCashierClaimAction(h?: ApplicationHistoryLike | null): boolean {
  if (!h || isReleaseOrUntakeAction(h)) return false;
  const act = (h.action || '').toLowerCase();
  const rem = (h.remarks || '').toLowerCase();
  const rol = (h.staffRole || h.role || '').toLowerCase();
  const st = (h.toStatus || h.status || '').toLowerCase();

  // Exclude actions that are forwarding TO cashier or performed by accountants/evaluators
  if (
    act.includes('forwarded to cashier') ||
    act.includes('forward to cashier') ||
    act.includes('order of payment generated') ||
    act.includes('approved & forward') ||
    rem.includes('forwarded to cashier') ||
    rol.includes('evaluat') ||
    rol.includes('engineer') ||
    (rol.includes('accountant') && !act.includes('official receipt'))
  ) {
    return false;
  }

  return (
    rol.includes('cashier') ||
    act.includes('payment verification') ||
    act.includes('payment verified') ||
    act.includes('official receipt') ||
    act.includes('or issued') ||
    act.includes('returned by cashier') ||
    (act.includes('take application') && (st === 'pendingpayment' || rol.includes('cashier'))) ||
    rem.includes('payment verification started') ||
    rem.includes('payment verified') ||
    rem.includes('official receipt') ||
    rem.includes('returned by cashier')
  );
}

/**
 * Checks whether a history entry represents an evaluator releasing an application back to the queue.
 */
export function isEvaluatorReleaseAction(h?: ApplicationHistoryLike | null): boolean {
  if (!h || !isReleaseOrUntakeAction(h)) return false;
  if (isAccountantReleaseAction(h) || isCashierReleaseAction(h)) return false;
  const rol = (h.staffRole || h.role || '').toLowerCase();
  const act = (h.action || '').toLowerCase();
  const rem = (h.remarks || '').toLowerCase();
  const st = (h.toStatus || h.status || '').toLowerCase();
  return (
    rol.includes('evaluat') ||
    rol.includes('engineer') ||
    rol.includes('legal') ||
    act.includes('evaluat') ||
    act.includes('authority released') ||
    rem.includes('evaluation released') ||
    st === 'submitted' ||
    st === 'evaluating'
  );
}

/**
 * Checks whether the most recent evaluator-related history entry is a release action.
 */
export function hasEvaluatorReleased(reversedHistories?: readonly ApplicationHistoryLike[] | null): boolean {
  if (!reversedHistories || reversedHistories.length === 0) return false;
  for (const h of reversedHistories) {
    if (isEvaluatorReleaseAction(h)) {
      return true;
    }
    const roleLower = (h.staffRole || h.role || '').toLowerCase();
    const actionLower = (h.action || '').toLowerCase();
    const isEvaluatorTouch =
      roleLower.includes('evaluat') ||
      roleLower.includes('engineer') ||
      roleLower.includes('legal') ||
      actionLower.includes('evaluat') ||
      actionLower.includes('review started') ||
      actionLower.includes('review resumed') ||
      (actionLower.includes('take application') && !roleLower.includes('accountant') && !roleLower.includes('cashier'));
    if (isEvaluatorTouch) {
      return false;
    }
  }
  return false;
}

/**
 * Checks whether an explicit claim or official review action has been performed by an Accountant.
 * Consolidates duplicated string checks across queue cards, mapper, and evaluation utilities.
 * Iterates in reverse chronological order (newest first) to ensure releases properly un-claim authority.
 */
export function hasExplicitAccountantClaim(histories?: readonly GenericHistoryEntry[] | null): boolean {
  if (!histories || histories.length === 0) return false;
  for (let i = histories.length - 1; i >= 0; i--) {
    const h = histories[i];
    if (isAccountantReleaseAction(h)) {
      return false;
    }
    if (isAccountantClaimAction(h)) {
      return true;
    }
  }
  return false;
}

/**
 * Checks whether an explicit claim or official verification action has been performed by a Cashier.
 * Consolidates duplicated string checks across queue cards, mapper, and evaluation utilities.
 * Iterates in reverse chronological order (newest first) to ensure releases properly un-claim authority.
 */
export function hasExplicitCashierClaim(histories?: readonly GenericHistoryEntry[] | null): boolean {
  if (!histories || histories.length === 0) return false;
  for (let i = histories.length - 1; i >= 0; i--) {
    const h = histories[i];
    if (isCashierReleaseAction(h)) {
      return false;
    }
    if (isCashierClaimAction(h)) {
      return true;
    }
  }
  return false;
}

export function resolveAccountingOfficer(reversedHistories: ApplicationHistoryLike[]): string | undefined {
  for (const h of reversedHistories) {
    if (isAccountantReleaseAction(h)) {
      return undefined;
    }
    if (!h.staffName || h.staffName.trim().length === 0) continue;
    if (isAccountantClaimAction(h)) {
      return h.staffName.trim();
    }
  }
  return undefined;
}

export function resolveAccountingOfficerId(reversedHistories: ApplicationHistoryLike[]): string | undefined {
  for (const h of reversedHistories) {
    if (isAccountantReleaseAction(h)) {
      return undefined;
    }
    if (isAccountantClaimAction(h) && typeof h.performedByUserId === 'string' && h.performedByUserId.trim().length > 0) {
      return h.performedByUserId.trim();
    }
  }
  return undefined;
}

export function resolveCashierOfficer(reversedHistories: ApplicationHistoryLike[]): string | undefined {
  for (const h of reversedHistories) {
    if (isCashierReleaseAction(h)) {
      return undefined;
    }
    if (!h.staffName || h.staffName.trim().length === 0) continue;
    if (isCashierClaimAction(h)) {
      return h.staffName.trim();
    }
  }
  return undefined;
}

export function resolveCashierOfficerId(reversedHistories: ApplicationHistoryLike[]): string | undefined {
  for (const h of reversedHistories) {
    if (isCashierReleaseAction(h)) {
      return undefined;
    }
    if (isCashierClaimAction(h) && typeof h.performedByUserId === 'string' && h.performedByUserId.trim().length > 0) {
      return h.performedByUserId.trim();
    }
  }
  return undefined;
}

export function resolveIssuingOfficer(reversedHistories: ApplicationHistoryLike[]): string | undefined {
  const match = reversedHistories.find((h) => {
    if (!h.staffName || h.staffName.trim().length === 0) return false;
    const actionLower = (h.action || '').toLowerCase();
    const remarksLower = (h.remarks || '').toLowerCase();

    return (
      actionLower.includes('document issuance') ||
      actionLower.includes('issuance started') ||
      actionLower.includes('document release') ||
      actionLower.includes('document & license issued') ||
      actionLower.includes('license issued') ||
      actionLower.includes('statutory document') ||
      actionLower.includes('issued by') ||
      (actionLower.includes('take application') && h.toStatus === 'ForIssuance') ||
      remarksLower.includes('document release process started') ||
      remarksLower.includes('statutory document and license issued')
    );
  });
  if (match?.staffName && match.staffName.trim().length > 0) return match.staffName.trim();
  return undefined;
}

export function resolveIssuingOfficerId(reversedHistories: ApplicationHistoryLike[]): string | undefined {
  const match = reversedHistories.find((h) => {
    if (typeof h.performedByUserId !== 'string' || h.performedByUserId.trim().length === 0) return false;
    const actionLower = (h.action || '').toLowerCase();
    const remarksLower = (h.remarks || '').toLowerCase();

    return (
      actionLower.includes('document issuance') ||
      actionLower.includes('issuance started') ||
      actionLower.includes('document release') ||
      actionLower.includes('document & license issued') ||
      actionLower.includes('license issued') ||
      actionLower.includes('statutory document') ||
      actionLower.includes('issued by') ||
      (actionLower.includes('take application') && h.toStatus === 'ForIssuance') ||
      remarksLower.includes('document release process started') ||
      remarksLower.includes('statutory document and license issued')
    );
  });
  if (match?.performedByUserId && match.performedByUserId.trim().length > 0) {
    return match.performedByUserId.trim();
  }
  return undefined;
}

function findLatestEvaluatorHistoryEntry(
  dto: ApplicationDto | ApplicationSummaryDto,
  reversedHistories: ApplicationHistoryLike[]
): ApplicationHistoryLike | undefined {
  // If the latest evaluator-related entry was a release action, evaluation authority has been relinquished
  for (const h of reversedHistories) {
    if (isNonWorkflowUtilityAction(h)) {
      continue;
    }
    if (isEvaluatorReleaseAction(h)) {
      return undefined;
    }
    const roleLower = (h.staffRole || '').toLowerCase();
    const actionLower = (h.action || '').toLowerCase();
    const isEvaluatorTouch =
      roleLower.includes('evaluat') ||
      roleLower.includes('engineer') ||
      roleLower.includes('return officer') ||
      actionLower.includes('evaluat') ||
      actionLower.includes('returned with notice');
    if (isEvaluatorTouch) {
      break;
    }
  }

  // Find the latest evaluation entry by an Evaluator (excluding downstream return entries by accountant/cashier and applicant resubmissions)
  const latestEval = reversedHistories.find((h) => {
    if (isNonWorkflowUtilityAction(h)) return false;
    const roleLower = (h.staffRole || '').toLowerCase();
    const actionLower = (h.action || '').toLowerCase();
    const remLower = (h.remarks || '').toLowerCase();

    // Skip applicant submission/resubmission entries
    if (
      roleLower === 'applicant' ||
      roleLower.includes('submitter') ||
      actionLower.includes('resubmitted by applicant') ||
      actionLower.includes('submitted by applicant')
    ) {
      return false;
    }

    // Exclude return actions performed by accountant/cashier/releasing
    const isReturnByDownstream =
      roleLower.includes('accountant') ||
      roleLower.includes('cashier') ||
      actionLower.includes('soa return') ||
      actionLower.includes('returned by accountant') ||
      actionLower.includes('returned by cashier') ||
      remLower.includes('returned by accountant') ||
      remLower.includes('returned by cashier');

    if (isReturnByDownstream) return false;

    const isEvaluatorRole =
      roleLower.includes('evaluat') ||
      roleLower.includes('engineer') ||
      roleLower.includes('chief') ||
      roleLower.includes('director') ||
      roleLower.includes('return officer');

    const isEvaluationAction =
      actionLower.includes('evaluation started') ||
      actionLower.includes('approved & forwarded') ||
      actionLower.includes('forwarded to accountant') ||
      actionLower.includes('returned with notice') ||
      actionLower.includes('evaluated');

    const isForAccountantHandoff = h.toStatus === 'ForAccountant';
    const isEvaluatingState = h.toStatus === 'Evaluating' && !actionLower.includes('return');
    const isReturnedToApplicantState = h.toStatus === 'Returned' && !isReturnByDownstream;

    return (
      (isForAccountantHandoff || isEvaluatingState || isReturnedToApplicantState || isEvaluationAction || isEvaluatorRole) &&
      Boolean(h.staffName && h.staffName.trim().length > 0 && !isGenericOfficer(h.staffName, dto.office))
    );
  });

  if (latestEval) {
    return latestEval;
  }

  // Secondary fallback in history: any evaluator entry with a staff name that isn't generic
  return reversedHistories.find((h) => {
    if (isNonWorkflowUtilityAction(h)) return false;
    const roleLower = (h.staffRole || '').toLowerCase();
    const actionLower = (h.action || '').toLowerCase();
    return (
      (roleLower.includes('evaluat') || actionLower.includes('evaluat')) &&
      !roleLower.includes('accountant') &&
      !roleLower.includes('cashier') &&
      !(actionLower.includes('return') && roleLower.includes('accountant')) &&
      Boolean(h.staffName && h.staffName.trim().length > 0 && !isGenericOfficer(h.staffName, dto.office))
    );
  });
}

export function resolveEvaluatingOfficer(
  dto: ApplicationDto | ApplicationSummaryDto,
  reversedHistories: ApplicationHistoryLike[],
  endorsementState: EndorsementState
): string | undefined {
  if (endorsementState.isActivelyEndorsed && endorsementState.endorsedTo) {
    return endorsementState.endorsedTo;
  }

  const latestEval = findLatestEvaluatorHistoryEntry(dto, reversedHistories);
  if (latestEval?.staffName && latestEval.staffName.trim().length > 0) {
    return latestEval.staffName.trim();
  }

  if (dto.remarks && dto.remarks.toLowerCase().includes('evaluation started by')) {
    const match = dto.remarks.match(/evaluation started by\s+([^,.(]+)/i);
    if (match && match[1]) {
      return match[1].trim();
    }
  }

  return undefined;
}

export function resolveEvaluatingOfficerId(
  dto: ApplicationDto | ApplicationSummaryDto,
  reversedHistories: ApplicationHistoryLike[],
  endorsementState: EndorsementState
): string | undefined {
  if (endorsementState.isActivelyEndorsed && endorsementState.endorsedTo) {
    return undefined;
  }

  const latestEval = findLatestEvaluatorHistoryEntry(dto, reversedHistories);
  if (latestEval?.performedByUserId && latestEval.performedByUserId.trim().length > 0) {
    return latestEval.performedByUserId.trim();
  }
  return undefined;
}

export function resolveAssignedTo(
  feStatus: ApplicationStatus,
  evaluatingOfficer: string | undefined,
  accountingOfficer: string | undefined,
  cashierOfficer: string | undefined,
  issuingOfficer: string | undefined,
  endorsementState: EndorsementState,
  office?: string,
  hasExplicitAccountantClaim = false,
  hasExplicitCashierClaim = false
): string {
  if (endorsementState.isActivelyEndorsed && endorsementState.endorsedTo) {
    return endorsementState.endorsedTo;
  }
  if (feStatus === 'Evaluating' || feStatus === 'ReturnedForEvaluation' || feStatus === 'Returned') {
    if (evaluatingOfficer && !isGenericOfficer(evaluatingOfficer, office)) {
      return evaluatingOfficer;
    }
    return office ?? '';
  }
  if (feStatus === 'ForAccountant' || feStatus === 'ReturnedForOp') {
    if (
      accountingOfficer &&
      !isGenericOfficer(accountingOfficer, office) &&
      (hasExplicitAccountantClaim || !evaluatingOfficer || accountingOfficer.trim().toLowerCase() !== evaluatingOfficer.trim().toLowerCase())
    ) {
      return accountingOfficer;
    }
    return office ?? '';
  }
  if (feStatus === 'PendingPayment') {
    if (
      cashierOfficer &&
      !isGenericOfficer(cashierOfficer, office) &&
      (hasExplicitCashierClaim || !accountingOfficer || cashierOfficer.trim().toLowerCase() !== accountingOfficer.trim().toLowerCase())
    ) {
      return cashierOfficer;
    }
    return office ?? '';
  }
  if (feStatus === 'ForIssuance') {
    if (issuingOfficer && !isGenericOfficer(issuingOfficer, office)) {
      return issuingOfficer;
    }
    return office ?? '';
  }
  if (feStatus === 'Completed' || feStatus === 'Approved') {
    if (issuingOfficer && !isGenericOfficer(issuingOfficer, office)) {
      return issuingOfficer;
    }
    if (evaluatingOfficer && !isGenericOfficer(evaluatingOfficer, office)) {
      return evaluatingOfficer;
    }
    return office ?? '';
  }
  return office ?? '';
}
