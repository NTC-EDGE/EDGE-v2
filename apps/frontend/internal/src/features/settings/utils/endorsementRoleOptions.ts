import { DEFAULT_ENDORSEMENT_ONLY_EVALUATION_ROLES } from '@edge/api';
import type { Role } from '@edge/api';
import { compactRoleToken, normalizeRoleToken } from '../../queue/utils/evaluationTakePolicy';

export type EndorsementRoleScope = 'standard' | 'tenant';

export interface EndorsementRoleOption {
  id: string;
  token: string;
  matchTokens: readonly string[];
  label: string;
  scope: EndorsementRoleScope;
}

const EXCLUDED_ENDORSEMENT_ROLE_TOKENS = new Set<string>([
  'admin',
  'administrator',
  'tenant_admin',
  'regional_admin',
  'system_admin',
  'superadmin',
  'super_admin',
  'super_administrator',
  'client',
  'applicant',
]);

function isExcludedRole(role: Role): boolean {
  if (role.isSystemRole) {
    return true;
  }

  const lowerName = typeof role.name === 'string' ? role.name.trim().toLowerCase() : '';
  if (lowerName.includes('super admin') || lowerName.includes('system admin')) {
    return true;
  }

  const keyToken = normalizeRoleToken(role.key);
  const nameToken = normalizeRoleToken(role.name);

  if (keyToken.length === 0 && nameToken.length === 0) {
    return true;
  }

  if (
    (keyToken.length > 0 && EXCLUDED_ENDORSEMENT_ROLE_TOKENS.has(keyToken)) ||
    (nameToken.length > 0 && EXCLUDED_ENDORSEMENT_ROLE_TOKENS.has(nameToken))
  ) {
    return true;
  }

  return false;
}

/**
 * Builds Endorsement-Only Evaluation Role options strictly from the real roles available
 * to the active tenant: Standard roles provisioned by System Admin (tenantId == null)
 * plus custom roles created exclusively for this tenant (tenantId == currentTenantId).
 * Never injects hardcoded phantom roles (e.g. Chief of EOD) that do not exist in the tenant.
 */
export function buildTenantEndorsementRoleOptions(
  roles: readonly Role[],
  currentTenantId?: string
): EndorsementRoleOption[] {
  const normalizedTenantId =
    typeof currentTenantId === 'string' && currentTenantId.trim().length > 0
      ? currentTenantId.trim().toLowerCase()
      : null;

  const optionByToken = new Map<string, EndorsementRoleOption>();

  for (const role of roles) {
    if (isExcludedRole(role)) {
      continue;
    }

    const roleTenantId =
      typeof role.tenantId === 'string' && role.tenantId.trim().length > 0
        ? role.tenantId.trim().toLowerCase()
        : null;

    // Never include custom roles belonging to another tenant
    if (roleTenantId !== null && normalizedTenantId !== null && roleTenantId !== normalizedTenantId) {
      continue;
    }

    const rawToken =
      typeof role.key === 'string' && role.key.trim().length > 0 ? role.key : role.name;
    const token = normalizeRoleToken(rawToken);
    if (token.length === 0) {
      continue;
    }

    const label =
      typeof role.name === 'string' && role.name.trim().length > 0 ? role.name.trim() : token;
    const scope: EndorsementRoleScope = roleTenantId !== null ? 'tenant' : 'standard';

    const matchTokenSet = new Set<string>();
    const addCandidate = (value?: string | null) => {
      const norm = normalizeRoleToken(value);
      if (norm.length > 0) {
        matchTokenSet.add(norm);
      }
      const compact = compactRoleToken(value);
      if (compact.length > 0) {
        matchTokenSet.add(compact);
      }
    };

    addCandidate(role.key);
    addCandidate(role.name);

    const existing = optionByToken.get(token);
    // Prefer a tenant-specific override if both a standard and tenant role normalize to the same token
    if (existing === undefined || (existing.scope === 'standard' && scope === 'tenant')) {
      optionByToken.set(token, {
        id: role.id,
        token,
        matchTokens: Array.from(matchTokenSet),
        label,
        scope,
      });
    }
  }

  return Array.from(optionByToken.values()).sort((a, b) => {
    if (a.scope !== b.scope) {
      return a.scope === 'standard' ? -1 : 1;
    }
    return a.label.localeCompare(b.label);
  });
}

function matchesOption(rawToken: string, option: EndorsementRoleOption): boolean {
  const norm = normalizeRoleToken(rawToken);
  const compact = compactRoleToken(rawToken);
  if (norm.length === 0 && compact.length === 0) {
    return false;
  }
  return option.matchTokens.some((candidate) => candidate === norm || candidate === compact);
}

/**
 * Resolves a raw list of configured/selected role tokens against the tenant's real role options,
 * returning only canonical tokens that exist in this tenant (dropping stale/phantom roles).
 */
export function resolveRealSelectedEndorsementTokens(
  rawTokens: readonly string[],
  options: readonly EndorsementRoleOption[]
): string[] {
  const resolved: string[] = [];
  const seen = new Set<string>();

  for (const raw of rawTokens) {
    if (typeof raw !== 'string' || raw.trim().length === 0) continue;
    const matched = options.find((opt) => matchesOption(raw, opt));
    if (matched !== undefined && !seen.has(matched.token)) {
      seen.add(matched.token);
      resolved.push(matched.token);
    }
  }

  return resolved;
}

/**
 * Computes the effective default endorsement-only role tokens for a tenant by intersecting
 * the platform recommended defaults strictly with the real roles available to this tenant.
 */
export function resolveTenantDefaultEndorsementTokens(
  options: readonly EndorsementRoleOption[]
): string[] {
  return resolveRealSelectedEndorsementTokens(DEFAULT_ENDORSEMENT_ONLY_EVALUATION_ROLES, options);
}
