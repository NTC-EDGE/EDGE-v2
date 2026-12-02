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
  configuredRoles?: readonly string[] | null;
  isAdmin?: boolean;
}): boolean {
  const { currentRole, userRoles, configuredRoles, isAdmin = false } = params;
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

  for (const entry of effectiveConfigured) {
    if (typeof entry !== 'string') continue;
    const trimmed = entry.trim().toLowerCase();
    if (trimmed.length === 0) continue;
    exactSet.add(trimmed);
    const norm = normalizeRoleToken(trimmed);
    if (norm.length > 0) {
      normalizedSet.add(norm);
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

  return candidates.some((candidate) => {
    const trimmed = candidate.trim().toLowerCase();
    if (exactSet.has(trimmed)) {
      return true;
    }
    const norm = normalizeRoleToken(trimmed);
    return norm.length > 0 && normalizedSet.has(norm);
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
 * Determines whether an evaluation-stage application should be displayed in the Activities feed
 * (Pending / Activity tabs) for an officer whose role is configured as endorsement-only.
 */
export function shouldShowEvaluationAppInActivitiesFeed(params: {
  application: ApplicationData;
  evaluationState: OfficerEvaluationState;
  isEndorsementOnlyRole: boolean;
  currentRole?: string | null;
  userRoles?: readonly string[] | null;
  requestAndComplaintRouting?: 'DirectToLegal' | 'DirectToEvaluator';
}): boolean {
  const {
    application,
    evaluationState,
    isEndorsementOnlyRole,
    currentRole,
    userRoles,
    requestAndComplaintRouting = 'DirectToLegal',
  } = params;

  if (!isEndorsementOnlyRole) {
    return true;
  }

  const statusLower = (application.status ?? '').toLowerCase();
  const isEvaluationStage =
    statusLower === 'submitted' ||
    statusLower === 'evaluating' ||
    statusLower === 'returned';

  if (!isEvaluationStage) {
    return true;
  }

  if (evaluationState.isEndorsedToMe || evaluationState.isEvaluatedByMe) {
    return true;
  }

  const isComplaintOrRequest = isComplaintOrRequestApp(application);
  return canSelfTakeEvaluation({
    isEndorsementOnlyRole,
    isEndorsedToMe: evaluationState.isEndorsedToMe,
    isComplaintOrRequest,
    currentRole,
    userRoles,
    requestAndComplaintRouting,
  });
}
