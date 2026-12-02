// @ts-expect-error - bun test runtime module
import { describe, it, expect } from "bun:test";
import {
  ARTA_COMPLEX,
  ARTA_HIGHLY_TECHNICAL,
  ARTA_SIMPLE,
  formatCombinationLabel,
  isServiceEligibleForCombinations,
  isSubstitutedByAffidavitOfLoss,
  mergeCombinationRequirements,
  resolveArtaProcessingTier,
  resolveCombinationCapabilities,
} from "./combinationApplicationHelper";

describe("combinationApplicationHelper", () => {
  const rocService = {
    id: "50000000-0000-0000-0000-000000000002",
    code: "NTC_1_02",
    title: "Radio Operator Certificate (Commercial)",
    category: "Certificates",
  };

  const rocVariants = [
    { id: "v-new", type: "New", name: "ROC (New)", isIndividual: true },
    { id: "v-ren", type: "Renewal", name: "ROC (Renewal)", isIndividual: true },
    { id: "v-mod", type: "Modification", name: "ROC (Modification)", isIndividual: true },
  ];

  it("allows combinations on Certificates, Licenses, Permits, and Accreditations but excludes Exams, Copy-only, and Complaints", () => {
    expect(isServiceEligibleForCombinations(rocService)).toBe(true);
    expect(
      isServiceEligibleForCombinations({
        code: "NTC_1_11",
        title: "Fixed and Land Mobile Radio Station License",
        category: "Licenses",
      })
    ).toBe(true);
    expect(
      isServiceEligibleForCombinations({
        code: "NTC_1_01",
        title: "Radio Operator Examination Admission Slip",
        category: "Exams",
      })
    ).toBe(false);
    expect(
      isServiceEligibleForCombinations({
        code: "NTC_1_21",
        title: "Duplicate / Certified True Copy of License",
        category: "Licenses",
      })
    ).toBe(false);
    expect(
      isServiceEligibleForCombinations({
        code: "NTC_1_24",
        title: "Request for Blocking of Stolen Cellphone",
        category: "Requests and Complaints",
      })
    ).toBe(false);
  });

  it("prevents New variants from combining and enables Renewal + Modification + Duplicate", () => {
    const newCaps = resolveCombinationCapabilities(rocService, rocVariants, "v-new");
    expect(newCaps.canCombine).toBe(false);
    expect(newCaps.canIncludeModification).toBe(false);
    expect(newCaps.canIncludeDuplicate).toBe(false);

    const renewalCaps = resolveCombinationCapabilities(rocService, rocVariants, "v-ren");
    expect(renewalCaps.canCombine).toBe(true);
    expect(renewalCaps.canIncludeModification).toBe(true);
    expect(renewalCaps.modificationVariantId).toBe("v-mod");
    expect(renewalCaps.canIncludeDuplicate).toBe(true);

    const modCaps = resolveCombinationCapabilities(rocService, rocVariants, "v-mod");
    expect(modCaps.canCombine).toBe(true);
    expect(modCaps.canIncludeModification).toBe(false);
    expect(modCaps.canIncludeDuplicate).toBe(true);
  });

  it("matches Individual vs Club scope when selecting sibling Modification variant", () => {
    const amateurVariants = [
      { id: "ind-ren", type: "Renewal", description: "Amateur RSL Renewal", isIndividual: true },
      { id: "ind-mod", type: "Modification", description: "Amateur RSL Modification", isIndividual: true },
      { id: "club-ren", type: "Renewal", description: "Amateur Club RSL Renewal", isIndividual: false },
      { id: "club-mod", type: "Modification", description: "Amateur Club RSL Modification", isIndividual: false },
    ];
    const amateurService = {
      code: "NTC_1_03",
      title: "Amateur Radio Station License",
      category: "Licenses",
    };

    const clubCaps = resolveCombinationCapabilities(amateurService, amateurVariants, "club-ren");
    expect(clubCaps.modificationVariantId).toBe("club-mod");

    const indCaps = resolveCombinationCapabilities(amateurService, amateurVariants, "ind-ren");
    expect(indCaps.modificationVariantId).toBe("ind-mod");
  });

  it("escalates ARTA processing tier to highest complexity across combined actions", () => {
    expect(
      resolveArtaProcessingTier("Certificates", "NTC_1_02", "Commercial ROC", "Renewal", false, false)
    ).toBe(ARTA_SIMPLE);
    expect(
      resolveArtaProcessingTier("Certificates", "NTC_1_02", "Commercial ROC", "Renewal", true, false)
    ).toBe(ARTA_COMPLEX);
    expect(
      resolveArtaProcessingTier("Licenses", "NTC_1_11", "Fixed & Land Mobile RSL", "Renewal", true, true)
    ).toBe(ARTA_HIGHLY_TECHNICAL);
  });

  it("deduplicates requirements and substitutes previous credential with Notarized Affidavit of Loss when Duplicate is enabled", () => {
    expect(isSubstitutedByAffidavitOfLoss("Copy of Previous Radio Operator Certificate")).toBe(true);
    expect(isSubstitutedByAffidavitOfLoss("Original Expired License")).toBe(true);
    expect(isSubstitutedByAffidavitOfLoss("Notarized Affidavit of Loss")).toBe(false);

    const merged = mergeCombinationRequirements(
      [
        { id: "r1", name: "Valid Government ID", isRequired: true },
        { id: "r2", name: "Copy of Previous Radio Operator Certificate", isRequired: true },
      ],
      [
        { id: "r1", name: "Valid Government ID", isRequired: true },
        { id: "r3", name: "Proof of Name / Address Change", isRequired: true },
      ],
      true
    );

    expect(merged.length).toBe(4);
    const prevCert = merged.find((r) => r.id === "r2");
    expect(prevCert?.isRequired).toBe(false);
    expect(prevCert?.substitutedByAffidavitOfLoss).toBe(true);

    const affidavit = merged.find((r) => (r.name || "").toLowerCase().includes("affidavit of loss"));
    expect(affidavit).toBeDefined();
    expect(affidavit?.isRequired).toBe(true);
  });

  it("formats canonical combination display labels", () => {
    expect(formatCombinationLabel("Renewal", true, false)).toBe("Renewal + Modification");
    expect(formatCombinationLabel("Renewal", false, true)).toBe("Renewal + Duplicate");
    expect(formatCombinationLabel("Renewal", true, true)).toBe("Renewal + Modification + Duplicate");
    expect(formatCombinationLabel("Modification", true, true)).toBe("Modification + Duplicate");
  });
});
