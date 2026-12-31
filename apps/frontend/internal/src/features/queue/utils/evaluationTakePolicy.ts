import { DEFAULT_ENDORSEMENT_ONLY_EVALUATION_ROLES } from '@edge/api';
import { ApplicationData } from '../../../types/application';
import { OfficerEvaluationState } from './officerEvaluationHelper';

export function normalizeRoleToken(raw?: string | null): string {
  if (typeof raw !== 'string') return '';
  let trimmed = raw.trim().toLowerCase();
  if (trimmed.length === 0) return '';

  // Strip optional tenant prefix (e.g. "ntcr7.chief_eod" -> "chief_eod")
  const dotIdx = trimmed.lastIndexOf('.');
  if (dotIdx >= 0 && dotIdx + 1 < trimmed.length) {
    trimmed = trimmed.slice(dotIdx + 1);
  }

  const slug = trimmed.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  if (slug === 'chief_of_eod' || slug === 'eod_chief' || slug === 'chief_eod' || slug === 'eod') {
    return 'chief_eod';
  }
  if (slug === 'regional_director' || slug === 'rd') {
    return 'regional_director';
  }
  if (slug === 'legal' || slug === 'legal_officer') {
    return 'legal';
  }
  return slug;
}

export function compactRoleToken(raw?: string | null): string {
  const normalized = normalizeRoleToken(raw);
  return normalized.length === 0 ? '' : normalized.replace(/_/g, '');
}

export function isLegalRoleToken(
  currentRole?: string | null,
  userRoles?: readonly string[] | null
): boolean {
  if (normalizeRoleToken(currentRole) === 'legal') {
    return true;
  }
  if (Array.isArray(userRoles)) {
    return userRoles.some((r) => normalizeRoleToken(r) === 'legal');
  }
  return false;
}

export function isComplaintOrRequestApp(app: {
  category?: string | null;
  permitTitle?: string | null;
  serviceName?: string | null;
}): boolean {
  if (app.category === 'Complaints and Request') {
    return true;
  }
  const title = typeof app.permitTitle === 'string' ? app.permitTitle : '';
  const service = typeof app.serviceName === 'string' ? app.serviceName : '';
  const combined = `${title} ${service}`.toLowerCase();
  return (
    combined.includes('1-24') ||
    combined.includes('1-25') ||
    combined.includes('1_24') ||
    combined.includes('1_25') ||
    combined.includes('complaint') ||
    combined.includes('blocking')
  );
}

/**
 * Checks whether the current user's role is configured as endorsement-only for evaluation
 * in the active tenant's Regional Configuration.
 */
export function isRoleEndorsementOnlyForEvaluation(params: {
  currentRole?: string | null;
  userRoles?: readonly string[] | null;
  userRoleKeys?: readonly string[] | null;
  configuredRoles?: readonly string[] | null;
  isAdmin?: boolean;
}): boolean {
  const { currentRole, userRoles, userRoleKeys, configuredRoles, isAdmin = false } = params;
  if (isAdmin) {
    return false;
  }

  const effectiveConfigured =
    configuredRoles !== undefined && configuredRoles !== null
      ? configuredRoles
      : DEFAULT_ENDORSEMENT_ONLY_EVALUATION_ROLES;

  if (effectiveConfigured.length === 0) {
    return false;
  }

  const exactSet = new Set<string>();
  const normalizedSet = new Set<string>();
  const compactSet = new Set<string>();

  for (const entry of effectiveConfigured) {
    if (typeof entry !== 'string') continue;
    const trimmed = entry.trim().toLowerCase();
    if (trimmed.length === 0) continue;
    exactSet.add(trimmed);
    const norm = normalizeRoleToken(trimmed);
    if (norm.length > 0) {
      normalizedSet.add(norm);
      const compact = norm.replace(/_/g, '');
      if (compact.length > 0) {
        compactSet.add(compact);
      }
    }
  }

  if (normalizedSet.size === 0 && exactSet.size === 0) {
    return false;
  }

  const candidates: string[] = [];
  if (typeof currentRole === 'string' && currentRole.trim().length > 0) {
    candidates.push(currentRole);
  }
  if (Array.isArray(userRoles)) {
    for (const r of userRoles) {
      if (typeof r === 'string' && r.trim().length > 0) {
        candidates.push(r);
      }
    }
  }
  if (Array.isArray(userRoleKeys)) {
    for (const rk of userRoleKeys) {
      if (typeof rk === 'string' && rk.trim().length > 0) {
        candidates.push(rk);
      }
    }
  }

  return candidates.some((candidate) => {
    const trimmed = candidate.trim().toLowerCase();
    if (exactSet.has(trimmed)) {
      return true;
    }
    const norm = normalizeRoleToken(trimmed);
    if (norm.length > 0) {
      if (normalizedSet.has(norm)) {
        return true;
      }
      const compact = norm.replace(/_/g, '');
      if (compact.length > 0 && compactSet.has(compact)) {
        return true;
      }
    }
    return false;
  });
}

/**
 * Determines whether the current officer is allowed to start/take/resume evaluation on an application.
 */
export function canSelfTakeEvaluation(params: {
  isEndorsementOnlyRole: boolean;
  isEndorsedToMe: boolean;
  isComplaintOrRequest: boolean;
  currentRole?: string | null;
  userRoles?: readonly string[] | null;
  requestAndComplaintRouting?: 'DirectToLegal' | 'DirectToEvaluator';
}): boolean {
  const {
    isEndorsementOnlyRole,
    isEndorsedToMe,
    isComplaintOrRequest,
    currentRole,
    userRoles,
    requestAndComplaintRouting = 'DirectToLegal',
  } = params;

  // Under DirectToLegal, Evaluators cannot start/take Complaints & Requests unless explicitly endorsed (Row 98)
  const isLegal = isLegalRoleToken(currentRole, userRoles);
  if (
    isComplaintOrRequest &&
    requestAndComplaintRouting === 'DirectToLegal' &&
    !isLegal &&
    !isEndorsedToMe &&
    normalizeRoleToken(currentRole) === 'evaluator'
  ) {
    return false;
  }

  if (!isEndorsementOnlyRole) {
    return true;
  }

  if (isEndorsedToMe) {
    return true;
  }

  // Regional Complaints & Requests routed directly to Legal remain self-takeable by Legal
  if (
    isComplaintOrRequest &&
    requestAndComplaintRouting !== 'DirectToEvaluator' &&
    isLegalRoleToken(currentRole, userRoles)
  ) {
    return true;
  }

  return false;
}

/**
 * Determines whether an evaluation-stage application should be displayed in the Activities feed.
 * Restricted endorsement-only roles (Regional Director, Chief of EOD, Legal) retain full read-only
 * visibility across All, Pending, For Release, and Processed tabs; action buttons are hidden
 * via `canSelfTakeEvaluation` when the officer is not permitted to take action.
 */
export function shouldShowEvaluationAppInActivitiesFeed(_params: {
  application: ApplicationData;
  evaluationState: OfficerEvaluationState;
  isEndorsementOnlyRole: boolean;
  currentRole?: string | null;
  userRoles?: readonly string[] | null;
  requestAndComplaintRouting?: 'DirectToLegal' | 'DirectToEvaluator';
}): boolean {
  return true;
}
