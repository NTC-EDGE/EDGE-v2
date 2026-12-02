export interface CombinationServiceInfo {
  id?: string;
  code?: string;
  title?: string;
  category?: string;
  categoryCode?: string;
  serviceCategoryCode?: string;
  serviceCategory?: {
    type?: string | number;
    name?: string;
    code?: string;
  };
}

export interface CombinationVariantOption {
  id: string;
  type?: string;
  name?: string;
  description?: string;
  isIndividual?: boolean;
}

export interface CombinationRequirementInput {
  id?: string;
  requirementId?: string;
  serviceVariantRequirementId?: string;
  name?: string;
  label?: string;
  title?: string;
  description?: string;
  hint?: string;
  isRequired?: boolean;
  required?: boolean;
  sourceAction?: string;
  substitutedByAffidavitOfLoss?: boolean;
  substitutionNote?: string;
  [key: string]: unknown;
}

export interface CombinationCapabilities {
  canCombine: boolean;
  canIncludeModification: boolean;
  modificationVariantId?: string;
  modificationVariantName?: string;
  canIncludeDuplicate: boolean;
  primaryVariantType?: string;
}

export const ARTA_SIMPLE = "Simple (up to 3 working days)";
export const ARTA_COMPLEX = "Complex (up to 7 working days)";
export const ARTA_HIGHLY_TECHNICAL = "Highly Technical (up to 20 working days)";

function normalizeText(value: string | undefined | null): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function resolveVariantCanonicalType(variant: CombinationVariantOption | undefined): string | undefined {
  if (!variant) return undefined;
  const rawType = normalizeText(variant.type);
  if (rawType === "new") return "New";
  if (rawType === "renewal") return "Renewal";
  if (rawType === "modification") return "Modification";
  if (rawType === "retaker" || rawType === "retake") return "Retaker";
  if (rawType === "firsttaker" || rawType === "first taker") return "FirstTaker";
  if (rawType === "upgrade") return "Upgrade";
  if (rawType === "lifetime") return "Lifetime";

  const combined = `${normalizeText(variant.name)} ${normalizeText(variant.description)}`;
  if (combined.includes("lifetime")) return "Lifetime";
  if (combined.includes("modification")) return "Modification";
  if (combined.includes("renewal")) return "Renewal";
  if (combined.includes("(new)") || combined.startsWith("new ")) return "New";
  return variant.type;
}

export function isServiceEligibleForCombinations(service: CombinationServiceInfo | undefined | null): boolean {
  if (!service) return false;

  const cat = normalizeText(service.category || service.serviceCategory?.name);
  const catType = typeof service.serviceCategory?.type === "string"
    ? normalizeText(service.serviceCategory.type)
    : "";
  const code = normalizeText(service.code);
  const title = normalizeText(service.title);

  // Exclude Exams (NTC 1-01)
  if (
    cat.includes("exam") ||
    catType === "exam" ||
    code.includes("1-01") ||
    code.includes("1_01") ||
    code.startsWith("exam") ||
    title.includes("examination") ||
    title.includes("admission slip")
  ) {
    return false;
  }

  // Exclude Requests & Complaints (NTC 1-24, 1-25)
  if (
    cat.includes("complaint") ||
    cat.includes("request") ||
    catType.includes("complaint") ||
    catType.includes("request") ||
    code.includes("1-24") ||
    code.includes("1_24") ||
    code.includes("1-25") ||
    code.includes("1_25") ||
    title.includes("blocking") ||
    title.includes("complaint")
  ) {
    return false;
  }

  // Exclude standalone Copy-only services (NTC 1-21)
  if (
    code.includes("1-21") ||
    code.includes("1_21") ||
    code.includes("copy_") ||
    code.includes("copy-") ||
    code.includes("dup") ||
    code.includes("ctc") ||
    title.includes("certified true copy") ||
    title.includes("duplicate copy") ||
    title.startsWith("copy of ") ||
    title.startsWith("duplicate ")
  ) {
    return false;
  }

  return true;
}

export function isVariantTypeEligibleForCombinations(variantType: string | undefined): boolean {
  const norm = normalizeText(variantType);
  return norm === "renewal" || norm === "modification";
}

export function findSiblingModificationVariant(
  variants: CombinationVariantOption[],
  primaryVariant: CombinationVariantOption | undefined
): CombinationVariantOption | undefined {
  if (!primaryVariant) return undefined;
  const primaryDesc = normalizeText(primaryVariant.description || primaryVariant.name);
  const primaryIsClub = primaryDesc.includes("club");
  const primaryIsLifetime = primaryDesc.includes("lifetime");

  const candidates = variants.filter((v) => {
    if (v.id === primaryVariant.id) return false;
    return resolveVariantCanonicalType(v) === "Modification";
  });

  if (candidates.length === 0) return undefined;

  // Prefer same individual/club scope when service has multiple Modification variants (e.g. Amateur Individual vs Club)
  const scopedMatch = candidates.find((c) => {
    const cDesc = normalizeText(c.description || c.name);
    const sameClub = cDesc.includes("club") === primaryIsClub;
    const sameLifetime = cDesc.includes("lifetime") === primaryIsLifetime;
    const sameIndividual =
      typeof primaryVariant.isIndividual === "boolean" && typeof c.isIndividual === "boolean"
        ? c.isIndividual === primaryVariant.isIndividual
        : true;
    return sameClub && sameLifetime && sameIndividual;
  });

  return scopedMatch ?? candidates[0];
}

export function resolveCombinationCapabilities(
  service: CombinationServiceInfo | undefined | null,
  variants: CombinationVariantOption[],
  selectedVariantId: string | undefined
): CombinationCapabilities {
  if (!isServiceEligibleForCombinations(service) || !selectedVariantId) {
    return {
      canCombine: false,
      canIncludeModification: false,
      canIncludeDuplicate: false,
    };
  }

  const primaryVariant = variants.find((v) => String(v.id) === String(selectedVariantId));
  const primaryVariantType = resolveVariantCanonicalType(primaryVariant);

  if (!isVariantTypeEligibleForCombinations(primaryVariantType)) {
    return {
      canCombine: false,
      canIncludeModification: false,
      canIncludeDuplicate: false,
      primaryVariantType,
    };
  }

  const siblingMod =
    primaryVariantType === "Renewal"
      ? findSiblingModificationVariant(variants, primaryVariant)
      : undefined;

  return {
    canCombine: true,
    canIncludeModification: primaryVariantType === "Renewal" && siblingMod !== undefined,
    modificationVariantId: siblingMod?.id,
    modificationVariantName: siblingMod?.name || siblingMod?.description || (siblingMod ? "Modification" : undefined),
    canIncludeDuplicate: true,
    primaryVariantType,
  };
}

export function formatCombinationLabel(
  primaryVariantType: string | undefined,
  includeModification: boolean,
  includeDuplicate: boolean,
  fallbackName?: string
): string {
  const parts: string[] = [];
  const primary = primaryVariantType?.trim() || fallbackName?.trim() || "";
  if (primary.length > 0) {
    parts.push(primary);
  }
  if (includeModification && normalizeText(primaryVariantType) !== "modification") {
    parts.push("Modification");
  }
  if (includeDuplicate) {
    parts.push("Duplicate");
  }
  return parts.join(" + ");
}

export function resolveArtaProcessingTier(
  serviceCategory: string | undefined,
  serviceCode: string | undefined,
  serviceTitle: string | undefined,
  primaryVariantType: string | undefined,
  includeModification: boolean,
  includeDuplicate: boolean
): string {
  const cat = normalizeText(serviceCategory);
  const code = normalizeText(serviceCode);
  const title = normalizeText(serviceTitle);
  const hasModification = includeModification || normalizeText(primaryVariantType) === "modification";

  const isTechnicalStationService =
    cat.includes("license") &&
    !title.includes("amateur") &&
    !code.includes("amateur");

  if (isTechnicalStationService && hasModification) {
    return ARTA_HIGHLY_TECHNICAL;
  }

  if (hasModification || isTechnicalStationService || cat.includes("accreditation")) {
    return ARTA_COMPLEX;
  }

  if (normalizeText(primaryVariantType) === "renewal" || includeDuplicate) {
    return ARTA_SIMPLE;
  }

  return ARTA_SIMPLE;
}

export function isSubstitutedByAffidavitOfLoss(requirementName: string | undefined): boolean {
  if (!requirementName) return false;
  const text = normalizeText(requirementName);
  if (text.length === 0 || text.includes("affidavit")) {
    return false;
  }

  const referencesPreviousCredential =
    text.includes("previous") ||
    text.includes("existing") ||
    text.includes("expired") ||
    text.includes("old ") ||
    text.includes("original") ||
    text.includes("copy of ") ||
    text.includes("surrender");

  const referencesAccountableForm =
    text.includes("license") ||
    text.includes("certificate") ||
    text.includes("permit") ||
    text.includes("rsl") ||
    text.includes("roc") ||
    text.includes("accreditation");

  return referencesPreviousCredential && referencesAccountableForm;
}

export function mergeCombinationRequirements(
  primaryReqs: CombinationRequirementInput[],
  secondaryReqs: CombinationRequirementInput[],
  includeDuplicate: boolean
): CombinationRequirementInput[] {
  const merged: CombinationRequirementInput[] = [];
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();

  const addRange = (items: CombinationRequirementInput[], sourceAction: string) => {
    for (const item of items) {
      const rawName = (item.name || item.label || item.title || "").trim();
      const normName = normalizeText(rawName);
      const reqId = (item.requirementId || item.id || "").trim();

      if ((reqId.length > 0 && seenIds.has(reqId)) || (normName.length > 0 && seenNames.has(normName))) {
        const existing = merged.find(
          (m) =>
            (reqId.length > 0 && (m.requirementId === reqId || m.id === reqId)) ||
            (normName.length > 0 && normalizeText(m.name || m.label || m.title) === normName)
        );
        if (existing && (item.isRequired === true || item.required === true) && !existing.substitutedByAffidavitOfLoss) {
          existing.isRequired = true;
          existing.required = true;
        }
        continue;
      }

      const isSubstituted = includeDuplicate && isSubstitutedByAffidavitOfLoss(rawName);
      if (reqId.length > 0) seenIds.add(reqId);
      if (normName.length > 0) seenNames.add(normName);

      const baseRequired = item.isRequired !== undefined ? item.isRequired : item.required !== undefined ? item.required : true;
      const substitutionNote = isSubstituted
        ? "Substituted by Notarized Affidavit of Loss (optional for Duplicate replacement)."
        : item.substitutionNote;

      merged.push({
        ...item,
        sourceAction: item.sourceAction || sourceAction,
        isRequired: isSubstituted ? false : baseRequired,
        required: isSubstituted ? false : baseRequired,
        substitutedByAffidavitOfLoss: isSubstituted,
        substitutionNote,
        description: isSubstituted
          ? [item.description, substitutionNote].filter(Boolean).join(" — ")
          : item.description,
      });
    }
  };

  addRange(primaryReqs, "Primary");
  addRange(secondaryReqs, "Modification");

  if (includeDuplicate) {
    const hasAffidavit = merged.some((m) => normalizeText(m.name || m.label || m.title).includes("affidavit"));
    if (!hasAffidavit) {
      merged.push({
        id: "affidavit-of-loss",
        name: "Notarized Affidavit of Loss",
        description:
          "Duly notarized Affidavit of Loss stating the circumstances of loss or mutilation of the previous license/certificate.",
        isRequired: true,
        required: true,
        sourceAction: "Duplicate",
        substitutedByAffidavitOfLoss: false,
      });
    }
  }

  return merged;
}
