using System;
using System.Collections.Generic;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.Applications.Helpers;

/// <summary>
/// Authoritative policy helper for NTC Citizen's Charter (3rd Edition) &amp; ARTA (RA 11032)
/// Combination Applications (e.g., Renewal + Modification, Renewal + Duplicate,
/// Modification + Duplicate, and Renewal + Modification + Duplicate).
/// </summary>
public static class CombinationApplicationPolicyHelper
{
    public const string ArtaSimple = "Simple (up to 3 working days)";
    public const string ArtaComplex = "Complex (up to 7 working days)";
    public const string ArtaHighlyTechnical = "Highly Technical (up to 20 working days)";

    public sealed record NormalizedCombination(
        Guid? PrimaryServiceVariantId,
        ServiceVariantType? PrimaryVariantType,
        Guid? SecondaryServiceVariantId,
        ServiceVariantType? SecondaryVariantType,
        bool IncludeModification,
        bool IncludeDuplicate,
        bool SwappedPrimaryAndSecondary);

    public sealed record CombinationValidationResult(
        bool IsValid,
        string? ErrorMessage = null);

    /// <summary>
    /// Categories eligible for combination filings under NTC Citizen's Charter &amp; ARTA.
    /// Exams (NTC 1-01) and Requests &amp; Complaints (NTC 1-24 / 1-25) cannot be combined.
    /// </summary>
    public static bool IsCategoryEligibleForCombinations(ServiceCategoryType? categoryType)
    {
        return categoryType is ServiceCategoryType.Certificate
            or ServiceCategoryType.License
            or ServiceCategoryType.Permit
            or ServiceCategoryType.Accreditation;
    }

    /// <summary>
    /// Standalone copy-only services (e.g., NTC 1-21 Duplicate / Certified True Copy)
    /// are not eligible to combine with Renewal/Modification.
    /// </summary>
    public static bool IsServiceEligibleForCombinations(Service? service)
    {
        if (service == null)
        {
            return false;
        }

        var categoryType = service.ServiceCategory?.Type;
        if (categoryType.HasValue && !IsCategoryEligibleForCombinations(categoryType.Value))
        {
            return false;
        }

        var code = (service.Code ?? string.Empty).Trim();
        var name = (service.Name ?? string.Empty).Trim();

        // Exclude NTC 1-21 / copy-only services
        if (code.Contains("1-21", StringComparison.OrdinalIgnoreCase)
            || code.Contains("DUP", StringComparison.OrdinalIgnoreCase)
            || code.Contains("CTC", StringComparison.OrdinalIgnoreCase)
            || name.Contains("Duplicate / Certified True Copy", StringComparison.OrdinalIgnoreCase)
            || name.Contains("Certified True Copy", StringComparison.OrdinalIgnoreCase)
            || name.StartsWith("Duplicate ", StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }

        // Exclude Exams and Requests/Complaints even when ServiceCategory navigation wasn't loaded
        if (code.Contains("1-01", StringComparison.OrdinalIgnoreCase)
            || code.Contains("1-24", StringComparison.OrdinalIgnoreCase)
            || code.Contains("1-25", StringComparison.OrdinalIgnoreCase)
            || code.StartsWith("EXAM", StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }

        return true;
    }

    /// <summary>
    /// Only Renewal and Modification variants may participate in combination filings.
    /// New, Retaker, FirstTaker, Upgrade, etc. cannot combine with Modification or Duplicate.
    /// </summary>
    public static bool IsVariantEligibleForCombinations(ServiceVariantType? variantType)
    {
        return variantType is ServiceVariantType.Renewal or ServiceVariantType.Modification;
    }

    /// <summary>
    /// Canonicalizes combination parameters so Renewal is always Primary and Modification is Secondary
    /// when both are selected, ensuring deterministic fee stacking, PDF checkbox mapping, and display labels.
    /// </summary>
    public static NormalizedCombination NormalizeCombination(
        ServiceVariant? primaryVariant,
        ServiceVariant? secondaryVariant,
        bool includeModification,
        bool includeDuplicate)
    {
        var primaryType = primaryVariant?.Type;
        var secondaryType = secondaryVariant?.Type;

        // If caller selected Modification as primary and Renewal as secondary, canonicalize to Renewal + Modification
        if (primaryType == ServiceVariantType.Modification && secondaryType == ServiceVariantType.Renewal)
        {
            return new NormalizedCombination(
                PrimaryServiceVariantId: secondaryVariant!.Id,
                PrimaryVariantType: ServiceVariantType.Renewal,
                SecondaryServiceVariantId: primaryVariant!.Id,
                SecondaryVariantType: ServiceVariantType.Modification,
                IncludeModification: true,
                IncludeDuplicate: includeDuplicate,
                SwappedPrimaryAndSecondary: true);
        }

        var effectiveIncludeMod = includeModification
            || secondaryType == ServiceVariantType.Modification
            || primaryType == ServiceVariantType.Modification;

        var effectiveSecondaryId = secondaryVariant?.Id;
        var effectiveSecondaryType = secondaryType;

        // Avoid setting SecondaryServiceVariantId equal to PrimaryServiceVariantId
        if (primaryVariant != null && effectiveSecondaryId == primaryVariant.Id)
        {
            effectiveSecondaryId = null;
            effectiveSecondaryType = null;
        }

        return new NormalizedCombination(
            PrimaryServiceVariantId: primaryVariant?.Id,
            PrimaryVariantType: primaryType,
            SecondaryServiceVariantId: effectiveSecondaryId,
            SecondaryVariantType: effectiveSecondaryType,
            IncludeModification: effectiveIncludeMod,
            IncludeDuplicate: includeDuplicate,
            SwappedPrimaryAndSecondary: false);
    }

    /// <summary>
    /// Validates whether the requested combination complies with NTC Citizen's Charter &amp; ARTA rules.
    /// </summary>
    public static CombinationValidationResult ValidateCombination(
        Service? service,
        ServiceVariant? primaryVariant,
        ServiceVariant? secondaryVariant,
        bool includeModification,
        bool includeDuplicate)
    {
        var hasSecondaryVariant = secondaryVariant != null;
        var isAddingModificationModifier = primaryVariant?.Type != ServiceVariantType.Modification
            && (includeModification || secondaryVariant?.Type == ServiceVariantType.Modification);
        var hasAnyCombinationModifier = hasSecondaryVariant || isAddingModificationModifier || includeDuplicate;

        if (!hasAnyCombinationModifier)
        {
            return new CombinationValidationResult(true);
        }

        if (service == null)
        {
            return new CombinationValidationResult(false, "A valid service must be selected for combination applications.");
        }

        if (!IsServiceEligibleForCombinations(service))
        {
            return new CombinationValidationResult(
                false,
                $"Service '{service.Name}' is not eligible for combination applications under NTC Citizen's Charter rules.");
        }

        if (primaryVariant == null)
        {
            return new CombinationValidationResult(
                false,
                "A primary service variant (Renewal or Modification) is required for combination applications.");
        }

        if (primaryVariant.ServiceId != service.Id)
        {
            return new CombinationValidationResult(
                false,
                "The selected primary service variant does not belong to the chosen service.");
        }

        if (!IsVariantEligibleForCombinations(primaryVariant.Type))
        {
            return new CombinationValidationResult(
                false,
                $"'{primaryVariant.Type}' applications cannot be combined with Modification or Duplicate requests. Only Renewal or Modification applications may be combined.");
        }

        if (secondaryVariant != null)
        {
            if (secondaryVariant.ServiceId != service.Id)
            {
                return new CombinationValidationResult(
                    false,
                    "The secondary combination variant must belong to the same service as the primary variant.");
            }

            if (secondaryVariant.Id == primaryVariant.Id || secondaryVariant.Type == primaryVariant.Type)
            {
                return new CombinationValidationResult(
                    false,
                    "The secondary combination variant must differ from the primary variant.");
            }

            if (!IsVariantEligibleForCombinations(secondaryVariant.Type))
            {
                return new CombinationValidationResult(
                    false,
                    $"Secondary variant '{secondaryVariant.Type}' cannot be combined. Only Renewal and Modification variants may be combined.");
            }
        }

        return new CombinationValidationResult(true);
    }

    /// <summary>
    /// Formats a standardized display label for an applicant's selected action(s), e.g.:
    /// "Renewal", "Renewal + Modification", "Renewal + Duplicate",
    /// "Modification + Duplicate", or "Renewal + Modification + Duplicate".
    /// </summary>
    public static string? FormatCombinationLabel(
        ServiceVariantType? primaryVariantType,
        bool includeModification,
        bool includeDuplicate,
        string? primaryVariantFallbackName = null)
    {
        var parts = new List<string>(3);

        if (primaryVariantType.HasValue)
        {
            parts.Add(primaryVariantType.Value.ToString());
        }
        else if (!string.IsNullOrWhiteSpace(primaryVariantFallbackName))
        {
            parts.Add(primaryVariantFallbackName.Trim());
        }

        if (includeModification && primaryVariantType != ServiceVariantType.Modification)
        {
            parts.Add(nameof(ServiceVariantType.Modification));
        }

        if (includeDuplicate)
        {
            parts.Add("Duplicate");
        }

        if (parts.Count == 0)
        {
            return null;
        }

        return string.Join(" + ", parts);
    }

    /// <summary>
    /// Returns true when the applicant actually represents a multi-action combination
    /// (e.g., Renewal + Modification, Renewal + Duplicate, Modification + Duplicate, or all three).
    /// </summary>
    public static bool IsCombinedApplication(
        ServiceVariantType? primaryVariantType,
        Guid? secondaryServiceVariantId,
        bool includeModification,
        bool includeDuplicate)
    {
        if (includeDuplicate)
        {
            return true;
        }

        if (secondaryServiceVariantId.HasValue)
        {
            return true;
        }

        return includeModification && primaryVariantType != ServiceVariantType.Modification;
    }

    /// <summary>
    /// Resolves the effective ARTA (RA 11032) processing complexity tier for a filing.
    /// Combined filings inherit the highest complexity tier among the selected actions:
    /// - Simple (up to 3 working days): Standard ROC/Amateur/VAS/Permit simple renewals or duplicates
    /// - Complex (up to 7 working days): Technical station licenses, Modifications, or combined Renewal + Modification
    /// - Highly Technical (up to 20 working days): Technical station modifications requiring engineering/frequency evaluation (e.g., Fixed &amp; Land Mobile, Maritime, Aeronautical, Broadcast/Relay)
    /// </summary>
    public static string ResolveArtaProcessingTier(
        ServiceCategoryType? categoryType,
        string? serviceCode,
        string? serviceName,
        ServiceVariantType? primaryVariantType,
        bool includeModification,
        bool includeDuplicate)
    {
        var hasModification = includeModification || primaryVariantType == ServiceVariantType.Modification;
        var name = (serviceName ?? string.Empty).Trim();
        var code = (serviceCode ?? string.Empty).Trim();

        var isTechnicalStationService = categoryType == ServiceCategoryType.License
            && !name.Contains("Amateur", StringComparison.OrdinalIgnoreCase)
            && !code.Contains("AMATEUR", StringComparison.OrdinalIgnoreCase);

        if (isTechnicalStationService && hasModification)
        {
            return ArtaHighlyTechnical;
        }

        if (hasModification || isTechnicalStationService || categoryType == ServiceCategoryType.Accreditation)
        {
            return ArtaComplex;
        }

        if (primaryVariantType == ServiceVariantType.Renewal || includeDuplicate)
        {
            return ArtaSimple;
        }

        return ArtaSimple;
    }

    /// <summary>
    /// Determines whether a documentary requirement refers to the previous/existing original
    /// license, certificate, or permit that is substituted by a Notarized Affidavit of Loss
    /// when the applicant includes a Duplicate replacement request.
    /// </summary>
    public static bool IsSubstitutedByAffidavitOfLoss(string? requirementName)
    {
        if (string.IsNullOrWhiteSpace(requirementName))
        {
            return false;
        }

        var text = requirementName.Trim();

        // Never waive an Affidavit of Loss itself
        if (text.Contains("Affidavit", StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }

        var referencesPreviousCredential =
            text.Contains("Previous", StringComparison.OrdinalIgnoreCase)
            || text.Contains("Existing", StringComparison.OrdinalIgnoreCase)
            || text.Contains("Expired", StringComparison.OrdinalIgnoreCase)
            || text.Contains("Old ", StringComparison.OrdinalIgnoreCase)
            || text.Contains("Original", StringComparison.OrdinalIgnoreCase)
            || text.Contains("Copy of ", StringComparison.OrdinalIgnoreCase)
            || text.Contains("Surrender", StringComparison.OrdinalIgnoreCase);

        var referencesAccountableForm =
            text.Contains("License", StringComparison.OrdinalIgnoreCase)
            || text.Contains("Certificate", StringComparison.OrdinalIgnoreCase)
            || text.Contains("Permit", StringComparison.OrdinalIgnoreCase)
            || text.Contains("RSL", StringComparison.OrdinalIgnoreCase)
            || text.Contains("ROC", StringComparison.OrdinalIgnoreCase)
            || text.Contains("Accreditation", StringComparison.OrdinalIgnoreCase);

        return referencesPreviousCredential && referencesAccountableForm;
    }
}
