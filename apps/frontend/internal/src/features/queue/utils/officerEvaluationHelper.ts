import { ApplicationData, ApplicantItem, AuditTrailEntry } from "../../../types/application";
import {
  hasExplicitAccountantClaim,
  hasExplicitCashierClaim,
  hasEvaluatorReleased,
} from "../data/officerResolutionHelpers";

export interface AuthUserLike {
  id?: string | null;
  email?: string | null;
  name?: string | null;
  dbFullName?: string | null;
  username?: string | null;
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
  suffix?: string | null;
}

export interface ClerkUserLike {
  id?: string | null;
  primaryEmailAddress?: { emailAddress?: string | null } | null;
  fullName?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  username?: string | null;
}

const GUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NAME_TITLE_PREFIXES = new Set(["engr", "engr.", "atty", "atty.", "dr", "dr.", "mr", "mr.", "ms", "ms.", "mrs", "mrs.", "dir", "dir."]);
const NAME_SUFFIX_TOKENS = new Set(["jr", "jr.", "sr", "sr.", "ii", "iii", "iv", "v", "phd", "pece", "ece"]);

function normalizeNameTokens(value: string): string[] {
  const rawTokens = value
    .toLowerCase()
    .replace(/,/g, " ")
    .split(/\s+/)
    .map((tok) => tok.trim())
    .filter((tok) => tok.length > 0);

  let start = 0;
  while (start < rawTokens.length && NAME_TITLE_PREFIXES.has(rawTokens[start] ?? "")) {
    start += 1;
  }

  let end = rawTokens.length;
  while (end > start && NAME_SUFFIX_TOKENS.has(rawTokens[end - 1] ?? "")) {
    end -= 1;
  }

  return rawTokens
    .slice(start, end)
    .map((tok) => tok.replace(/\.+$/g, ""))
    .filter((tok) => tok.length > 0);
}

function matchesMultiWordNameTokens(target: string, ident: string): boolean {
  if (target.includes("@") || ident.includes("@")) return false;
  const targetTokens = normalizeNameTokens(target);
  const identTokens = normalizeNameTokens(ident);
  if (targetTokens.length < 2 || identTokens.length < 2) return false;

  const targetFirst = targetTokens[0];
  const targetLast = targetTokens[targetTokens.length - 1];
  const identFirst = identTokens[0];
  const identLast = identTokens[identTokens.length - 1];

  if (targetFirst !== identFirst || targetLast !== identLast) {
    return false;
  }

  const shorter = targetTokens.length <= identTokens.length ? targetTokens : identTokens;
  const longer = targetTokens.length <= identTokens.length ? identTokens : targetTokens;

  let longIdx = 0;
  for (const token of shorter) {
    let found = false;
    while (longIdx < longer.length) {
      const candidate = longer[longIdx] ?? "";
      longIdx += 1;
      if (candidate === token || (token.length === 1 && candidate.startsWith(token)) || (candidate.length === 1 && token.startsWith(candidate))) {
        found = true;
        break;
      }
    }
    if (!found) return false;
  }

  return true;
}

export function resolveUserIdentifiers(
  user?: AuthUserLike | null,
  clerkUser?: ClerkUserLike | null,
  currentUserName?: string
): string[] {
  const ids = new Set<string>();
  const addId = (val?: string | null) => {
    if (typeof val === "string") {
      const normalized = val.toLowerCase().trim();
      if (normalized.length > 0) {
        ids.add(normalized);
      }
    }
  };

  addId(user?.id);
  addId(clerkUser?.id);
  addId(user?.email);
  addId(clerkUser?.primaryEmailAddress?.emailAddress);
  addId(user?.name);
  addId(user?.dbFullName);
  addId(clerkUser?.fullName);
  addId(user?.username);
  addId(clerkUser?.username);

  const fullNameCombined = [user?.firstName, user?.lastName].filter(Boolean).join(" ").trim();
  const clerkFirstLast = [clerkUser?.firstName, clerkUser?.lastName].filter(Boolean).join(" ").trim();
  const hasCombinedFullName = fullNameCombined.length > 0 || clerkFirstLast.length > 0;

  const addNamePartIfSafe = (part?: string | null) => {
    if (typeof part !== "string") return;
    const trimmed = part.trim();
    if (trimmed.length === 0) return;
    // Avoid adding a multi-word surname/part alone (e.g. "Dela Cruz") when full name is present,
    // which would otherwise collide with other staff sharing the same compound surname.
    if (hasCombinedFullName && trimmed.includes(" ")) return;
    addId(trimmed);
  };

  addNamePartIfSafe(user?.firstName);
  addNamePartIfSafe(user?.lastName);
  addNamePartIfSafe(clerkUser?.firstName);
  addNamePartIfSafe(clerkUser?.lastName);
  addId(currentUserName);

  addId(fullNameCombined);
  addId(clerkFirstLast);

  const fullWithMiddle = [user?.firstName, user?.middleName, user?.lastName, user?.suffix].filter(Boolean).join(" ").trim();
  addId(fullWithMiddle);

  const trimmedMiddle = typeof user?.middleName === "string" ? user.middleName.trim() : "";
  if (trimmedMiddle.length > 0) {
    const middleInitial = `${trimmedMiddle[0]}.`;
    const withMiddleInitial = [user?.firstName, middleInitial, user?.lastName, user?.suffix].filter(Boolean).join(" ").trim();
    addId(withMiddleInitial);
  }

  return Array.from(ids);
}

export function matchesUserIdentifier(target?: string | null, identifiers: string[] = []): boolean {
  if (!target) return false;
  const t = target.trim().toLowerCase();
  if (!t || t === "user") return false;

  for (const ident of identifiers) {
    if (!ident || ident === "user") continue;
    if (t === ident) {
      return true;
    }
    const identIsMultiWordOrEmail = ident.includes(" ") || ident.includes("@");
    const targetIsMultiWordOrEmail = t.includes(" ") || t.includes("@");
    if (identIsMultiWordOrEmail && targetIsMultiWordOrEmail && (t.includes(ident) || ident.includes(t))) {
      return true;
    }
    if (matchesMultiWordNameTokens(t, ident)) {
      return true;
    }
  }
  return false;
}

function matchesOfficerIdentity(
  officerId: string | undefined | null,
  officerName: string | undefined | null,
  identifiers: string[]
): boolean {
  const normalizedOfficerId = typeof officerId === "string" ? officerId.trim().toLowerCase() : "";
  if (normalizedOfficerId.length > 0) {
    if (identifiers.includes(normalizedOfficerId)) {
      return true;
    }
    const currentUserHasGuid = identifiers.some((ident) => GUID_PATTERN.test(ident));
    if (GUID_PATTERN.test(normalizedOfficerId) && currentUserHasGuid) {
      return false;
    }
  }
  return matchesUserIdentifier(officerName, identifiers);
}

export function isGenericOfficer(name?: string | null, office?: string | null): boolean {
  if (!name) return true;
  const n = name.trim().toLowerCase();
  return (
    n.length === 0 ||
    n === "user" ||
    n === "unassigned" ||
    n === "authorized officer" ||
    n === "officer" ||
    n === "evaluating officer" ||
    n === "ntc officer" ||
    n === "admin" ||
    n === "system admin" ||
    n === "chief, eod" ||
    n === "chief of eod" ||
    n === "eod chief" ||
    n === "regional director" ||
    n === "special collecting officer" ||
    n === "evaluator" ||
    n === "legal" ||
    n === "legal officer" ||
    n === "accountant" ||
    n === "cashier" ||
    n === "issuing officer" ||
    n === "releasing officer" ||
    n === "approving officer" ||
    n === "return officer" ||
    n === "processing officer" ||
    n === (office ?? "").toLowerCase()
  );
}

export interface OfficerEvaluationState {
  isEvaluating: boolean;
  evaluatingOfficer?: string;
  isEndorsed: boolean;
  isEndorsedToMe: boolean;
  isEndorsedAwayFromMe: boolean;
  isEvaluatedByMe: boolean;
  isEvaluatedByOther: boolean;
  currentStageOfficer?: string;
  isStageClaimedByMe: boolean;
  isStageClaimedByOther: boolean;
  isStageUnclaimed: boolean;
}

export function computeOfficerEvaluationState(params: {
  application: ApplicationData;
  identifiers: string[];
  isAdmin?: boolean;
}): OfficerEvaluationState {
  const { application, identifiers, isAdmin = false } = params;
  const statusLower = application.status.toLowerCase();
  const isEvaluating = statusLower === "evaluating";
  const isReturnedForEvaluation = statusLower === "returnedforevaluation";
  const isReturned = statusLower === "returned";
  const isEvaluatorStageStatus = isEvaluating || isReturnedForEvaluation || isReturned;
  const evaluatingOfficer = application.evaluatingOfficer || (isEvaluatorStageStatus ? application.assignedTo : undefined);

  const isEndorsed = Boolean(application.endorsedTo && application.endorsedTo.trim().length > 0);
  const isEndorsedToMe = Boolean(isEndorsed && matchesUserIdentifier(application.endorsedTo, identifiers));
  const isEndorsedAwayFromMe = isEndorsed && !isEndorsedToMe && !isAdmin;

  const isEvaluatedByMe = isEvaluatorStageStatus && Boolean(
    isEndorsedToMe ||
    (evaluatingOfficer &&
      !isGenericOfficer(evaluatingOfficer, application.office) &&
      matchesOfficerIdentity(application.evaluatingOfficerId, evaluatingOfficer, identifiers)) ||
    (!evaluatingOfficer &&
      typeof application.evaluatingOfficerId === "string" &&
      application.evaluatingOfficerId.trim().length > 0 &&
      matchesOfficerIdentity(application.evaluatingOfficerId, undefined, identifiers)) ||
    (!isGenericOfficer(application.assignedTo, application.office) &&
      matchesOfficerIdentity(application.evaluatingOfficerId, application.assignedTo, identifiers))
  );

  const isEvaluatedByOther = isEvaluatorStageStatus && !isEndorsedToMe && Boolean(
    evaluatingOfficer &&
    !isGenericOfficer(evaluatingOfficer, application.office) &&
    !isEvaluatedByMe
  );

  let currentStageOfficer: string | undefined;
  let isStageClaimedByMe = false;
  let isStageClaimedByOther = false;
  let isStageUnclaimed = false;

  if (statusLower === "submitted") {
    isStageUnclaimed = true;
  } else if (statusLower === "evaluating" || statusLower === "returnedforevaluation" || statusLower === "returned") {
    currentStageOfficer = evaluatingOfficer || (!isGenericOfficer(application.assignedTo, application.office) ? application.assignedTo : undefined);
    if (isEvaluatedByMe || matchesOfficerIdentity(application.evaluatingOfficerId, currentStageOfficer, identifiers)) {
      isStageClaimedByMe = true;
    } else if (!currentStageOfficer || isGenericOfficer(currentStageOfficer, application.office)) {
      isStageUnclaimed = true;
    } else {
      isStageClaimedByOther = true;
    }
  } else if (statusLower === "foraccountant" || statusLower === "returnedforop") {
    const hasAccountantClaim = hasExplicitAccountantClaim(application.history);

    const isAccountingByEvaluator = Boolean(
      !hasAccountantClaim &&
      application.accountingOfficer &&
      application.evaluatingOfficer &&
      application.accountingOfficer.trim().toLowerCase() === application.evaluatingOfficer.trim().toLowerCase()
    );
    currentStageOfficer = isAccountingByEvaluator ? undefined : application.accountingOfficer;
    const currentStageOfficerId = isAccountingByEvaluator ? undefined : application.accountingOfficerId;
    if (matchesOfficerIdentity(currentStageOfficerId, currentStageOfficer, identifiers)) {
      isStageClaimedByMe = true;
    } else if (!currentStageOfficer || isGenericOfficer(currentStageOfficer, application.office)) {
      isStageUnclaimed = true;
    } else {
      isStageClaimedByOther = true;
    }
  } else if (statusLower === "pendingpayment") {
    const hasCashierClaim = hasExplicitCashierClaim(application.history);

    const isCashierByAccountant = Boolean(
      !hasCashierClaim &&
      application.cashierOfficer &&
      application.accountingOfficer &&
      application.cashierOfficer.trim().toLowerCase() === application.accountingOfficer.trim().toLowerCase()
    );
    currentStageOfficer = isCashierByAccountant ? undefined : application.cashierOfficer;
    const currentStageOfficerId = isCashierByAccountant ? undefined : application.cashierOfficerId;
    if (isEndorsedToMe) {
      isStageClaimedByMe = true;
    } else if (isEndorsedAwayFromMe) {
      isStageClaimedByOther = true;
    } else if (matchesOfficerIdentity(currentStageOfficerId, currentStageOfficer, identifiers)) {
      isStageClaimedByMe = true;
    } else if (!currentStageOfficer || isGenericOfficer(currentStageOfficer, application.office)) {
      isStageUnclaimed = true;
    } else {
      isStageClaimedByOther = true;
    }
  } else if (statusLower === "forissuance") {
    currentStageOfficer = application.issuingOfficer;
    if (matchesOfficerIdentity(application.issuingOfficerId, currentStageOfficer, identifiers)) {
      isStageClaimedByMe = true;
    } else if (!currentStageOfficer || isGenericOfficer(currentStageOfficer, application.office)) {
      isStageUnclaimed = true;
    } else {
      isStageClaimedByOther = true;
    }
  } else {
    isStageClaimedByMe = true;
  }

  return {
    isEvaluating,
    evaluatingOfficer,
    isEndorsed,
    isEndorsedToMe,
    isEndorsedAwayFromMe,
    isEvaluatedByMe,
    isEvaluatedByOther,
    currentStageOfficer,
    isStageClaimedByMe,
    isStageClaimedByOther,
    isStageUnclaimed,
  };
}

/**
 * Determines whether the current internal user is allowed to rotate and crop attachment images.
 * Only the active evaluating officer (who has claimed or been endorsed the application during evaluation)
 * may modify attachment images. Spectators (other evaluators, unclaimed applications, accountants,
 * cashiers, releasing viewers, or history viewers) are not permitted.
 */
export function canEvaluatorEditAttachment(params: {
  application: ApplicationData;
  evaluationState: OfficerEvaluationState;
  currentRole?: string | null;
  canEvaluateApplication: boolean;
}): boolean {
  const { application, evaluationState, canEvaluateApplication } = params;
  if (!canEvaluateApplication) return false;
  if (application.queueTab === "history") return false;

  // Evaluator must have actively taken/started evaluation (Evaluating or ReturnedForEvaluation, never Submitted or Returned to Client)
  const statusLower = (application.status ?? "").trim().toLowerCase();
  if (statusLower !== "evaluating" && statusLower !== "returnedforevaluation") return false;

  if (
    evaluationState.isEndorsedAwayFromMe ||
    evaluationState.isStageClaimedByOther ||
    evaluationState.isEvaluatedByOther ||
    evaluationState.isStageUnclaimed
  ) {
    return false;
  }

  if (application.history && application.history.length > 0) {
    const reversedHistory = [...application.history].reverse();
    if (hasEvaluatorReleased(reversedHistory)) {
      return false;
    }
  }

  const activeOfficer = (
    evaluationState.currentStageOfficer ??
    evaluationState.evaluatingOfficer ??
    application.evaluatingOfficer ??
    (evaluationState.isEndorsedToMe ? application.endorsedTo : undefined) ??
    ""
  ).trim();

  if (!activeOfficer || isGenericOfficer(activeOfficer, application.office)) {
    return false;
  }

  return Boolean(
    evaluationState.isStageClaimedByMe &&
    (evaluationState.isEvaluatedByMe || evaluationState.isEndorsedToMe)
  );
}

export function resolveApplicantAuditHistory(
  app: ApplicationData,
  activeApplicant?: ApplicantItem | null
): AuditTrailEntry[] {
  if (activeApplicant === null || activeApplicant === undefined) return [];

  const isBulk = app.applicationType === "BULK" && (app.applicantsList && app.applicantsList.length > 1);

  // For single/regular applications, display the full application audit history
  if (!isBulk && app.history && app.history.length > 0) {
    return app.history;
  }

  if (activeApplicant.history !== null && activeApplicant.history !== undefined && activeApplicant.history.length > 0) {
    return activeApplicant.history;
  }

  const list: AuditTrailEntry[] = [];

  // 1. Initial Submission for this applicant
  const submitter = app.filingUser?.name || app.applicant || "Applicant";
  list.push({
    id: `applicant-sub-${activeApplicant.id}`,
    action: isBulk
      ? `Applicant Record Submitted (${activeApplicant.name})`
      : "Applicant Record Submitted",
    staff: submitter,
    role: "Filing Submitter",
    status: "Submitted",
    timestamp: app.createdAt
      ? new Date(app.createdAt).toLocaleString("en-US", {
          month: "short",
          day: "2-digit",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
          hour12: true,
        })
      : "",
  });

  // 2. Application-level history events that mention this applicant
  if (app.history !== null && app.history !== undefined && app.history.length > 0) {
    const applicantNameLower = typeof activeApplicant.name === "string" ? activeApplicant.name.toLowerCase() : "";
    for (const h of app.history) {
      if (
        h.id.startsWith("init-") ||
        (h.action.toLowerCase().includes("application submitted") &&
          (applicantNameLower.length === 0 || !h.action.toLowerCase().includes(applicantNameLower)))
      ) {
        continue;
      }

      const actionMatch = applicantNameLower.length > 0 && h.action.toLowerCase().includes(applicantNameLower);
      const remarksMatch = applicantNameLower.length > 0 && typeof h.remarks === "string" && h.remarks.toLowerCase().includes(applicantNameLower);

      if (!isBulk || actionMatch || remarksMatch) {
        list.push(h);
      }
    }
  }

  // 3. Current Applicant Evaluation Verdict / Status (only after evaluation has started or when explicit evaluator remarks exist)
  const appStatusLower = (app.status || "").toLowerCase().trim();
  const hasExplicitRemarks = Boolean(
    activeApplicant.evaluationRemarks && activeApplicant.evaluationRemarks.trim().length > 0
  );
  const hasBeenReviewedByEvaluator =
    appStatusLower !== "submitted" && appStatusLower !== "draft" || hasExplicitRemarks;

  if (hasBeenReviewedByEvaluator && activeApplicant.status !== null && activeApplicant.status !== undefined) {
    if (activeApplicant.status === "Incomplete" && hasExplicitRemarks) {
      list.push({
        id: `applicant-eval-${activeApplicant.id}`,
        action: "Applicant Evaluation: Incomplete / Deficiencies Noted",
        staff: "Evaluating Officer",
        role: "Return Officer",
        status: "Incomplete",
        remarks: activeApplicant.evaluationRemarks,
        timestamp: "Current Evaluation State",
      });
    } else if (activeApplicant.status === "ForEndorsement") {
      list.push({
        id: `applicant-eval-${activeApplicant.id}`,
        action: "Applicant Evaluation: Recommended for Endorsement",
        staff: "Evaluating Officer",
        role: "Evaluating Officer",
        status: "ForEndorsement",
        remarks: hasExplicitRemarks ? activeApplicant.evaluationRemarks : undefined,
        timestamp: "Current Evaluation State",
      });
    } else if (activeApplicant.status === "Complete") {
      list.push({
        id: `applicant-eval-${activeApplicant.id}`,
        action: "Applicant Evaluation: Complete & Verified",
        staff: "Evaluating Officer",
        role: "Evaluating Officer",
        status: "Complete",
        remarks: hasExplicitRemarks ? activeApplicant.evaluationRemarks : undefined,
        timestamp: "Current Evaluation State",
      });
    }
  }

  return list;
}

/**
 * Resolves the approving evaluator (the technical evaluation engineer/officer who evaluated
 * the application before the accountant and cashier stages).
 */
export function getApprovingEvaluator(application: ApplicationData): string | null {
  // 1. Check history for explicit evaluation completion / forward to accountant
  if (application.history && application.history.length > 0) {
    const matchingEntry = [...application.history].reverse().find((h) => {
      const act = (h.action || '').toLowerCase();
      const rem = (h.remarks || '').toLowerCase();
      const stat = (h.status || '').toLowerCase();
      const role = (h.role || '').toLowerCase();

      // Exclude return entries and accountant/cashier entries
      const isDownstreamReturn =
        role.includes('accountant') ||
        role.includes('cashier') ||
        act.includes('soa return') ||
        act.includes('returned by accountant') ||
        act.includes('returned by cashier') ||
        rem.includes('returned by accountant') ||
        rem.includes('returned by cashier');

      if (isDownstreamReturn) return false;

      const isAccountantHandoff =
        (act.includes('forwarded to accountant') || act.includes('approved & forwarded') || stat === 'foraccountant') &&
        !act.includes('returned');

      const isEvaluationAction =
        act.includes('evaluated') ||
        act.includes('evaluation complete') ||
        act.includes('approved evaluation') ||
        act.includes('technical evaluation') ||
        act.includes('evaluation started');

      const isEvaluatorRole = role.includes('evaluator') || role.includes('engineer') || role.includes('chief') || role.includes('director');

      return (
        (isAccountantHandoff || isEvaluationAction || (isEvaluatorRole && (act.includes('forwarded') || act.includes('approved') || act.includes('evaluat')))) &&
        Boolean(h.staff && h.staff.trim().length > 0 && !isGenericOfficer(h.staff, application.office))
      );
    });

    if (matchingEntry && matchingEntry.staff && matchingEntry.staff.trim().length > 0) {
      return matchingEntry.staff.trim();
    }

    // Secondary fallback in history: any entry with an evaluator role that isn't generic and not a return
    const anyEvaluatorEntry = [...application.history].reverse().find(
      (h) =>
        !((h.role || '').toLowerCase().includes('accountant') || (h.role || '').toLowerCase().includes('cashier')) &&
        ((h.role || '').toLowerCase().includes('evaluat') || (h.action || '').toLowerCase().includes('evaluat')) &&
        !(h.action || '').toLowerCase().includes('return') &&
        Boolean(h.staff && h.staff.trim().length > 0 && !isGenericOfficer(h.staff, application.office))
    );
    if (anyEvaluatorEntry && anyEvaluatorEntry.staff && anyEvaluatorEntry.staff.trim().length > 0) {
      return anyEvaluatorEntry.staff.trim();
    }
  }

  // 2. Check evaluatingOfficer on application
  if (
    application.evaluatingOfficer &&
    application.evaluatingOfficer.trim().length > 0 &&
    !isGenericOfficer(application.evaluatingOfficer, application.office)
  ) {
    return application.evaluatingOfficer.trim();
  }

  return null;
}
