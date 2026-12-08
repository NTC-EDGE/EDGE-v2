using System;
using System.Collections.Generic;
using System.Linq;
using EDGE.Application.Applications.Dtos;

namespace EDGE.Application.Reports.Helpers;

public enum MisActionKind
{
    New,
    Renewal,
    Modification,
    Duplicate
}

public sealed record ExpandedMisTransaction(
    ApplicationSummaryDto SourceApplication,
    MisActionKind ActionKind,
    string ServiceCorpus,
    bool IsCombinedModifier);

/// <summary>
/// Expands single and combination applications (e.g., Renewal + Modification,
/// Renewal + Duplicate, Modification + Duplicate, Renewal + Modification + Duplicate)
/// into individual regulatory transactions for MIS, Volume, and Operational reports.
/// Financial collections and Official Receipts remain 1:1 per receipt and are never expanded here.
/// </summary>
public static class MisTransactionExpander
{
    public static IReadOnlyList<ExpandedMisTransaction> ExpandTransactions(ApplicationSummaryDto app)
    {
        if (app == null)
        {
            return Array.Empty<ExpandedMisTransaction>();
        }

        var results = new List<ExpandedMisTransaction>(2);

        if (app.Applicants != null && app.Applicants.Count > 0)
        {
            bool singleApplicant = app.Applicants.Count == 1;
            foreach (var applicant in app.Applicants)
            {
                string serviceCorpus = BuildServiceCorpus(app, applicant);
                string primaryHint = BuildPrimaryVariantHint(
                    applicant.ApplicationType,
                    applicant.ServiceVariantName,
                    singleApplicant ? app.ServiceVariantType : null,
                    singleApplicant ? app.ServiceVariantName : null,
                    app.RenewedFromApplicationId.HasValue);

                var primaryKind = ResolvePrimaryActionKind(primaryHint, serviceCorpus);
                results.Add(new ExpandedMisTransaction(app, primaryKind, serviceCorpus, IsCombinedModifier: false));

                string combinationText = $"{applicant.CombinationLabel ?? string.Empty} {(singleApplicant ? app.CombinationLabel ?? string.Empty : string.Empty)}";

                bool hasModificationModifier =
                    applicant.IncludeModification
                    || applicant.SecondaryServiceVariantId.HasValue
                    || ContainsToken(applicant.SecondaryServiceVariantName, "mod")
                    || (singleApplicant && (app.IncludeModification
                        || app.SecondaryServiceVariantId.HasValue
                        || ContainsToken(app.SecondaryServiceVariantName, "mod")))
                    || ContainsCombinedToken(combinationText, "mod");

                if (hasModificationModifier && primaryKind != MisActionKind.Modification)
                {
                    results.Add(new ExpandedMisTransaction(app, MisActionKind.Modification, serviceCorpus, IsCombinedModifier: true));
                }

                bool hasDuplicateModifier =
                    applicant.IncludeDuplicate
                    || (singleApplicant && app.IncludeDuplicate)
                    || ContainsCombinedToken(combinationText, "dup");

                if (hasDuplicateModifier && primaryKind != MisActionKind.Duplicate)
                {
                    results.Add(new ExpandedMisTransaction(app, MisActionKind.Duplicate, serviceCorpus, IsCombinedModifier: true));
                }
            }

            return results;
        }

        // Fallback when Applicants list was not populated
        string appCorpus = BuildServiceCorpus(app, applicant: null);
        string appPrimaryHint = BuildPrimaryVariantHint(
            app.ServiceVariantType,
            app.ServiceVariantName,
            app.Services?.FirstOrDefault()?.ApplicationType,
            null,
            app.RenewedFromApplicationId.HasValue);

        var appPrimaryKind = ResolvePrimaryActionKind(appPrimaryHint, appCorpus);
        results.Add(new ExpandedMisTransaction(app, appPrimaryKind, appCorpus, IsCombinedModifier: false));

        bool appHasMod =
            app.IncludeModification
            || app.SecondaryServiceVariantId.HasValue
            || ContainsToken(app.SecondaryServiceVariantName, "mod")
            || ContainsCombinedToken(app.CombinationLabel, "mod");

        if (appHasMod && appPrimaryKind != MisActionKind.Modification)
        {
            results.Add(new ExpandedMisTransaction(app, MisActionKind.Modification, appCorpus, IsCombinedModifier: true));
        }

        bool appHasDup =
            app.IncludeDuplicate
            || ContainsCombinedToken(app.CombinationLabel, "dup");

        if (appHasDup && appPrimaryKind != MisActionKind.Duplicate)
        {
            results.Add(new ExpandedMisTransaction(app, MisActionKind.Duplicate, appCorpus, IsCombinedModifier: true));
        }

        return results;
    }

    public static List<ExpandedMisTransaction> ExpandAll(IEnumerable<ApplicationSummaryDto>? apps)
    {
        var list = new List<ExpandedMisTransaction>();
        if (apps == null)
        {
            return list;
        }

        foreach (var app in apps)
        {
            list.AddRange(ExpandTransactions(app));
        }

        return list;
    }

    public static int CountExpandedTransactions(ApplicationSummaryDto app)
    {
        return ExpandTransactions(app).Count;
    }

    public static int CountExpandedTransactions(IEnumerable<ApplicationSummaryDto>? apps)
    {
        if (apps == null)
        {
            return 0;
        }

        int total = 0;
        foreach (var app in apps)
        {
            total += ExpandTransactions(app).Count;
        }

        return total;
    }

    /// <summary>
    /// Formats a concise filing-type display label including combination modifiers, e.g.:
    /// "New", "Renewal", "Renewal + Modification", "Renewal + Duplicate", "Renewal + Modification + Duplicate".
    /// </summary>
    public static string FormatFilingTypeDisplayLabel(ApplicationSummaryDto app)
    {
        if (!string.IsNullOrWhiteSpace(app.CombinationLabel))
        {
            return app.CombinationLabel.Trim();
        }

        var expanded = ExpandTransactions(app);
        if (expanded.Count == 0)
        {
            return !string.IsNullOrWhiteSpace(app.ServiceVariantType)
                ? app.ServiceVariantType.Trim()
                : (!string.IsNullOrWhiteSpace(app.ServiceVariantName) ? app.ServiceVariantName.Trim() : app.Intent);
        }

        var distinctKinds = expanded.Select(t => t.ActionKind).Distinct().ToList();
        if (distinctKinds.Count == 1)
        {
            if (distinctKinds[0] == MisActionKind.New && !string.IsNullOrWhiteSpace(app.ServiceVariantType))
            {
                return app.ServiceVariantType.Trim();
            }
            return distinctKinds[0].ToString();
        }

        return string.Join(" + ", distinctKinds.Select(k => k.ToString()));
    }

    /// <summary>
    /// Formats compact NTC Sheet status codes (e.g., "NEW", "REN", "MOD", "DUP", "REN + MOD", "REN + MOD + DUP").
    /// </summary>
    public static string FormatFilingTypeShortCode(ApplicationSummaryDto app)
    {
        var expanded = ExpandTransactions(app);
        if (expanded.Count > 0)
        {
            var codes = expanded
                .Select(t => t.ActionKind switch
                {
                    MisActionKind.Renewal => "REN",
                    MisActionKind.Modification => "MOD",
                    MisActionKind.Duplicate => "DUP",
                    _ => "NEW"
                })
                .Distinct()
                .ToList();

            if (codes.Count > 0)
            {
                return string.Join(" + ", codes);
            }
        }

        string raw = app.ServiceVariantType
            ?? app.Services?.FirstOrDefault()?.ApplicationType
            ?? app.Applicants?.FirstOrDefault()?.ApplicationType
            ?? app.ServiceVariantName
            ?? (app.RenewedFromApplicationId.HasValue ? "RENEWAL" : "NEW");

        string upper = raw.Trim().ToUpperInvariant();
        if (upper.Contains("RENEW")) return "REN";
        if (upper.Contains("DUP")) return "DUP";
        if (upper.Contains("MOD")) return "MOD";
        if (upper.Contains("NEW")) return "NEW";
        return upper.Length > 10 ? upper[..10] : upper;
    }

    /// <summary>
    /// Returns true if an application matches a service-type filter (e.g. "NEW", "REN", "RENEWAL", "MOD", "MODIFICATION", "DUP", "DUPLICATE"),
    /// including combination modifiers on combined filings.
    /// </summary>
    public static bool MatchesServiceTypeFilter(ApplicationSummaryDto app, string? serviceTypeFilter)
    {
        if (string.IsNullOrWhiteSpace(serviceTypeFilter) ||
            string.Equals(serviceTypeFilter.Trim(), "all", StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        string target = serviceTypeFilter.Trim();
        string targetLower = target.ToLowerInvariant();

        string displayLabel = FormatFilingTypeDisplayLabel(app);
        string shortCode = FormatFilingTypeShortCode(app);
        if (displayLabel.Contains(target, StringComparison.OrdinalIgnoreCase) ||
            shortCode.Contains(target, StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        var expanded = ExpandTransactions(app);
        foreach (var tx in expanded)
        {
            if (targetLower.Contains("renew") || targetLower == "ren")
            {
                if (tx.ActionKind == MisActionKind.Renewal) return true;
            }
            if (targetLower.Contains("mod"))
            {
                if (tx.ActionKind == MisActionKind.Modification) return true;
            }
            if (targetLower.Contains("dup"))
            {
                if (tx.ActionKind == MisActionKind.Duplicate) return true;
            }
            if (targetLower == "new")
            {
                if (tx.ActionKind == MisActionKind.New) return true;
            }
        }

        string rawVariant = $"{app.ServiceVariantType ?? ""} {app.ServiceVariantName ?? ""} {app.CombinationLabel ?? ""}";
        return rawVariant.Contains(target, StringComparison.OrdinalIgnoreCase);
    }

    private static string BuildServiceCorpus(ApplicationSummaryDto app, ApplicantSummaryDto? applicant)
    {
        string serviceName = !string.IsNullOrWhiteSpace(applicant?.ServiceName)
            ? applicant!.ServiceName!
            : (app.ServiceName ?? string.Empty);

        string element = !string.IsNullOrWhiteSpace(applicant?.Element)
            ? applicant!.Element!
            : (app.Element ?? string.Empty);

        string issuedTypes = string.Empty;
        if (app.IssuedDocumentDetails != null && app.IssuedDocumentDetails.Count > 0)
        {
            var relevantDocs = applicant != null
                ? app.IssuedDocumentDetails.Where(d => !d.ApplicantId.HasValue || d.ApplicantId.Value == applicant.Id)
                : app.IssuedDocumentDetails;
            issuedTypes = string.Join(" ", relevantDocs.Select(d => $"{d.DocumentType} {d.StationClass ?? ""}"));
        }

        // Note: intentionally excludes variant action words ("Modification", "Duplicate") when they come only from variant/modifier flags
        // so that standalone or combined Modifications do not accidentally match unrelated Section II rows by substring.
        string sanitizedVariantHint = SanitizeVariantForServiceMatching(applicant?.ServiceVariantName ?? app.ServiceVariantName);

        return $"{app.ServiceCategory ?? ""} {serviceName} {sanitizedVariantHint} {element} {issuedTypes}".ToLowerInvariant();
    }

    private static string SanitizeVariantForServiceMatching(string? variantName)
    {
        if (string.IsNullOrWhiteSpace(variantName))
        {
            return string.Empty;
        }

        // Preserve meaningful class/exam names (e.g., "Class C Amateur", "1st RTG") while stripping generic action words
        string cleaned = variantName
            .Replace("Modification", string.Empty, StringComparison.OrdinalIgnoreCase)
            .Replace("Renewal", string.Empty, StringComparison.OrdinalIgnoreCase)
            .Replace("Duplicate", string.Empty, StringComparison.OrdinalIgnoreCase)
            .Replace("New", string.Empty, StringComparison.OrdinalIgnoreCase)
            .Trim();

        return cleaned;
    }

    private static string BuildPrimaryVariantHint(
        string? first,
        string? second,
        string? third,
        string? fourth,
        bool hasRenewedFrom)
    {
        foreach (var candidate in new[] { first, second, third, fourth })
        {
            if (!string.IsNullOrWhiteSpace(candidate))
            {
                // If a combined label like "Renewal + Modification" was stored in ApplicationType, take the primary segment before '+'
                int plusIdx = candidate.IndexOf('+');
                return (plusIdx > 0 ? candidate[..plusIdx] : candidate).Trim();
            }
        }

        return hasRenewedFrom ? "Renewal" : "New";
    }

    private static MisActionKind ResolvePrimaryActionKind(string primaryHint, string serviceCorpus)
    {
        string lower = primaryHint.ToLowerInvariant();
        if (lower.Contains("dup"))
        {
            return MisActionKind.Duplicate;
        }

        if (lower.Contains("mod"))
        {
            return MisActionKind.Modification;
        }

        if (lower.Contains("renew"))
        {
            return MisActionKind.Renewal;
        }

        // Standalone copy/duplicate service (e.g. NTC 1-21 Duplicate / Certified True Copy)
        if (serviceCorpus.Contains("1-21") || serviceCorpus.Contains("duplicate") || serviceCorpus.Contains("certified true copy"))
        {
            return MisActionKind.Duplicate;
        }

        return MisActionKind.New;
    }

    private static bool ContainsToken(string? text, string token)
    {
        return !string.IsNullOrWhiteSpace(text) && text.Contains(token, StringComparison.OrdinalIgnoreCase);
    }

    private static bool ContainsCombinedToken(string? combinationText, string token)
    {
        if (string.IsNullOrWhiteSpace(combinationText) || !combinationText.Contains('+'))
        {
            return false;
        }

        return combinationText.Contains(token, StringComparison.OrdinalIgnoreCase);
    }
}
