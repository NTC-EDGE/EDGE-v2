import { IssuanceApprovalStage } from '@edge/api';
import { ApplicationData } from '../../../types/application';

export type IssuanceModalActionMode =
  | 'direct'
  | 'prepare'
  | 'chief_review'
  | 'rd_review'
  | 'final_release'
  | 'view_only';

function tokenizeRole(role?: string | null): string[] {
  if (typeof role !== 'string' || role.trim().length === 0) return [];
  return role
    .trim()
    .toLowerCase()
    .split(/[.\-_\s(),]+/)
    .filter((token) => token.length > 0);
}

export function isChiefEodRole(role?: string | null, userRoles?: readonly string[] | null): boolean {
  const candidates: string[] = [];
  if (typeof role === 'string' && role.trim().length > 0) candidates.push(role);
  if (Array.isArray(userRoles)) {
    for (const r of userRoles) {
      if (typeof r === 'string' && r.trim().length > 0) candidates.push(r);
    }
  }
  return candidates.some((candidate) => {
    const normalized = candidate.toLowerCase().replace(/[-_\s]/g, '');
    if (normalized.includes('chiefeod') || normalized.includes('chiefofeod')) {
      return true;
    }
    const tokens = tokenizeRole(candidate);
    return tokens.some((t) => t === 'chief' || t === 'chiefeod' || t === 'supervisor');
  });
}

export function isRegionalDirectorRole(role?: string | null, userRoles?: readonly string[] | null): boolean {
  const candidates: string[] = [];
  if (typeof role === 'string' && role.trim().length > 0) candidates.push(role);
  if (Array.isArray(userRoles)) {
    for (const r of userRoles) {
      if (typeof r === 'string' && r.trim().length > 0) candidates.push(r);
    }
  }
  return candidates.some((candidate) => {
    const normalized = candidate.toLowerCase().replace(/[-_\s]/g, '');
    if (normalized.includes('regionaldirector')) {
      return true;
    }
    const tokens = tokenizeRole(candidate);
    return tokens.some((t) => t === 'director' || t === 'regionaldirector' || t === 'rd');
  });
}

export function isIssuanceApprovalStageValue(val: unknown): val is IssuanceApprovalStage {
  return (
    val === 'Draft' ||
    val === 'PendingChiefApproval' ||
    val === 'PendingRdApproval' ||
    val === 'ApprovedForRelease' ||
    val === 'Released'
  );
}

export function resolveIssuanceApprovalStage(
  app: Pick<ApplicationData, 'issuanceApprovalStage' | 'issuedDocumentDetails'>
): IssuanceApprovalStage | null {
  if (isIssuanceApprovalStageValue(app.issuanceApprovalStage)) {
    return app.issuanceApprovalStage;
  }
  const firstDocStage = app.issuedDocumentDetails?.[0]?.approvalStage;
  if (isIssuanceApprovalStageValue(firstDocStage)) {
    return firstDocStage;
  }
  return null;
}

export interface IssuanceStageBadgeInfo {
  label: string;
  shortLabel: string;
  bg: string;
  text: string;
  stepIndex: number;
}

export function getIssuanceStageBadge(stage: IssuanceApprovalStage | null): IssuanceStageBadgeInfo {
  switch (stage) {
    case 'PendingChiefApproval':
      return {
        label: 'For Chief Approval',
        shortLabel: 'FOR CHIEF',
        bg: '#7C3AED',
        text: '#FFFFFF',
        stepIndex: 1,
      };
    case 'PendingRdApproval':
      return {
        label: 'For RD Approval',
        shortLabel: 'FOR RD',
        bg: '#D97706',
        text: '#FFFFFF',
        stepIndex: 2,
      };
    case 'ApprovedForRelease':
      return {
        label: 'RD Approved — Ready to Print',
        shortLabel: 'READY TO PRINT',
        bg: '#059669',
        text: '#FFFFFF',
        stepIndex: 3,
      };
    case 'Released':
      return {
        label: 'Released',
        shortLabel: 'RELEASED',
        bg: '#15803D',
        text: '#FFFFFF',
        stepIndex: 4,
      };
    case 'Draft':
    default:
      return {
        label: 'Issuance Draft',
        shortLabel: 'ISSUANCE DRAFT',
        bg: '#0284C7',
        text: '#FFFFFF',
        stepIndex: 0,
      };
  }
}

export interface IssuanceActionResolution {
  label: string;
  canAct: boolean;
  mode: IssuanceModalActionMode;
}

export function resolveIssuanceAction(params: {
  requireChain: boolean;
  stage: IssuanceApprovalStage | null;
  role: string;
  userRoles?: readonly string[] | null;
  isAdmin: boolean;
  canIssueOrEvaluate: boolean;
  canApproveApplication?: boolean;
}): IssuanceActionResolution {
  const {
    requireChain,
    stage,
    role,
    userRoles,
    isAdmin,
    canIssueOrEvaluate,
    canApproveApplication = false,
  } = params;

  if (!requireChain) {
    return {
      label: 'Release Document',
      canAct: canIssueOrEvaluate || isAdmin,
      mode: 'direct',
    };
  }

  const isChief = isChiefEodRole(role, userRoles);
  const isRd = isRegionalDirectorRole(role, userRoles);

  if (stage === null || stage === 'Draft') {
    if (canIssueOrEvaluate || isAdmin) {
      return {
        label: stage === 'Draft' ? 'Edit Issuance Draft' : 'Prepare Issuance',
        canAct: true,
        mode: 'prepare',
      };
    }
    return {
      label: 'View Issuance Draft',
      canAct: false,
      mode: 'view_only',
    };
  }

  if (stage === 'PendingChiefApproval') {
    if (isChief || isAdmin || canApproveApplication) {
      return {
        label: 'Review Issuance (Chief)',
        canAct: true,
        mode: 'chief_review',
      };
    }
    return {
      label: 'Awaiting Chief Review',
      canAct: false,
      mode: 'view_only',
    };
  }

  if (stage === 'PendingRdApproval') {
    if (isRd || isAdmin) {
      return {
        label: 'Review & Approve (RD)',
        canAct: true,
        mode: 'rd_review',
      };
    }
    return {
      label: 'Awaiting RD Approval',
      canAct: false,
      mode: 'view_only',
    };
  }

  if (stage === 'ApprovedForRelease') {
    if (canIssueOrEvaluate || isAdmin) {
      return {
        label: 'Print & Release Document',
        canAct: true,
        mode: 'final_release',
      };
    }
    return {
      label: 'Ready for Evaluator Printing',
      canAct: false,
      mode: 'view_only',
    };
  }

  return {
    label: 'View Issued Document',
    canAct: false,
    mode: 'view_only',
  };
}
