using System;
using EDGE.Application.Applications.Dtos;
using EDGE.Application.Common.Interfaces;

namespace EDGE.Application.Applications.Helpers;

/// <summary>
/// Central helper that reconciles admin-configured <see cref="ReportSignatoriesDto"/>
/// (Printed Name + Official Title / Designation from Regional Settings) with live
/// <see cref="RegionalSignatoriesDto"/> staff profiles so every document and report
/// template displays the actual official designation of the signatory name.
/// </summary>
public static class SignatoryTitleResolver
{
    public const string DefaultCommissionerTitle = "Commissioner";
    public const string DefaultRegionalDirectorTitle = "Regional Director";
    public const string DefaultChiefEodTitle = "Chief, Enforcement & Operations Division";
    public const string DefaultRegionalAccountantTitle = "Regional Accountant III";
    public const string DefaultCollectingOfficerTitle = "Collecting Officer / Regional Cashier III";
    public const string DefaultMisOfficerTitle = "MIS / Planning Officer";
    public const string DefaultExamProctorTitle = "Authorized Examination Proctor";

    /// <summary>
    /// Merges admin-configured <see cref="ReportSignatoriesDto"/> over live
    /// <see cref="RegionalSignatoriesDto"/> while preserving live e-signatures and
    /// regional office metadata.
    /// </summary>
    public static RegionalSignatoriesDto MergeWithConfigured(
        RegionalSignatoriesDto? live,
        ReportSignatoriesDto? configured)
    {
        if (configured == null && live != null)
        {
            return live;
        }

        var merged = new RegionalSignatoriesDto
        {
            RegionName = live?.RegionName,
            RegionCode = live?.RegionCode,
            OfficeName = live?.OfficeName,
            CommissionerSignature = live?.CommissionerSignature,
            ChiefEodSignature = live?.ChiefEodSignature,
            RegionalDirectorSignature = live?.RegionalDirectorSignature,
            AccountantSignature = live?.AccountantSignature,
            CollectingOfficerSignature = live?.CollectingOfficerSignature,
            ExamProctorSignature = live?.ExamProctorSignature
        };

        (merged.CommissionerName, merged.CommissionerTitle) = ResolveSlot(
            configured?.CommissionerName,
            configured?.CommissionerTitle,
            DefaultCommissionerTitle,
            live?.CommissionerName,
            live?.CommissionerTitle);

        (merged.RegionalDirectorName, merged.RegionalDirectorTitle) = ResolveSlot(
            configured?.RegionalDirectorName,
            configured?.RegionalDirectorTitle,
            DefaultRegionalDirectorTitle,
            live?.RegionalDirectorName,
            live?.RegionalDirectorTitle);

        (merged.ChiefEodName, merged.ChiefEodTitle) = ResolveSlot(
            configured?.ChiefEodName,
            configured?.ChiefEodTitle,
            DefaultChiefEodTitle,
            live?.ChiefEodName,
            live?.ChiefEodTitle);

        (merged.AccountantName, merged.AccountantTitle) = ResolveSlot(
            configured?.RegionalAccountantName,
            configured?.RegionalAccountantTitle,
            DefaultRegionalAccountantTitle,
            live?.AccountantName,
            live?.AccountantTitle);

        (merged.CollectingOfficerName, merged.CollectingOfficerTitle) = ResolveSlot(
            configured?.CollectingOfficerName,
            configured?.CollectingOfficerTitle,
            DefaultCollectingOfficerTitle,
            live?.CollectingOfficerName,
            live?.CollectingOfficerTitle);

        (merged.ExamProctorName, merged.ExamProctorTitle) = ResolveSlot(
            configured?.ExamProctorName,
            configured?.ExamProctorTitle,
            DefaultExamProctorTitle,
            live?.ExamProctorName,
            live?.ExamProctorTitle);

        return merged;
    }

    /// <summary>
    /// If <paramref name="signatoryName"/> matches any configured signatory in
    /// <paramref name="configured"/> (case-insensitive trimmed equality), returns
    /// that signatory's configured Official Title / Designation.
    /// </summary>
    public static string? TryResolveConfiguredTitleForName(
        string? signatoryName,
        ReportSignatoriesDto? configured)
    {
        if (string.IsNullOrWhiteSpace(signatoryName) || configured == null)
        {
            return null;
        }

        var target = NormalizeName(signatoryName);
        if (target.Length == 0)
        {
            return null;
        }

        if (NamesMatch(target, configured.CommissionerName) && !string.IsNullOrWhiteSpace(configured.CommissionerTitle))
        {
            return configured.CommissionerTitle.Trim();
        }
        if (NamesMatch(target, configured.RegionalDirectorName) && !string.IsNullOrWhiteSpace(configured.RegionalDirectorTitle))
        {
            return configured.RegionalDirectorTitle.Trim();
        }
        if (NamesMatch(target, configured.ChiefEodName) && !string.IsNullOrWhiteSpace(configured.ChiefEodTitle))
        {
            return configured.ChiefEodTitle.Trim();
        }
        if (NamesMatch(target, configured.RegionalAccountantName) && !string.IsNullOrWhiteSpace(configured.RegionalAccountantTitle))
        {
            return configured.RegionalAccountantTitle.Trim();
        }
        if (NamesMatch(target, configured.CollectingOfficerName) && !string.IsNullOrWhiteSpace(configured.CollectingOfficerTitle))
        {
            return configured.CollectingOfficerTitle.Trim();
        }
        if (NamesMatch(target, configured.MisOfficerName) && !string.IsNullOrWhiteSpace(configured.MisOfficerTitle))
        {
            return configured.MisOfficerTitle.Trim();
        }
        if (NamesMatch(target, configured.ExamProctorName) && !string.IsNullOrWhiteSpace(configured.ExamProctorTitle))
        {
            return configured.ExamProctorTitle.Trim();
        }

        return null;
    }

    /// <summary>
    /// Returns true if the configured title was explicitly customized from the stock default.
    /// </summary>
    public static bool IsCustomConfiguredTitle(string? configuredTitle, string stockDefault)
    {
        if (string.IsNullOrWhiteSpace(configuredTitle))
        {
            return false;
        }

        return !string.Equals(configuredTitle.Trim(), stockDefault.Trim(), StringComparison.OrdinalIgnoreCase);
    }

    private static (string? Name, string? Title) ResolveSlot(
        string? configuredName,
        string? configuredTitle,
        string stockDefaultTitle,
        string? liveName,
        string? liveTitle)
    {
        var hasConfiguredName = !string.IsNullOrWhiteSpace(configuredName);
        var hasConfiguredTitle = !string.IsNullOrWhiteSpace(configuredTitle);
        var hasLiveName = !string.IsNullOrWhiteSpace(liveName);
        var hasLiveTitle = !string.IsNullOrWhiteSpace(liveTitle);

        var resolvedName = hasConfiguredName
            ? configuredName!.Trim()
            : (hasLiveName ? liveName!.Trim() : null);

        string? resolvedTitle;
        if (hasConfiguredName && hasConfiguredTitle)
        {
            // Admin explicitly configured this signatory slot -> always honor their configured Official Title / Designation.
            resolvedTitle = configuredTitle!.Trim();
        }
        else if (hasConfiguredTitle && IsCustomConfiguredTitle(configuredTitle, stockDefaultTitle))
        {
            // Admin customized the Official Title / Designation even while letting the name auto-resolve.
            resolvedTitle = configuredTitle!.Trim();
        }
        else if (hasLiveTitle)
        {
            // Fall back to the live staff member's actual Designation / Position / JobTitle.
            resolvedTitle = liveTitle!.Trim();
        }
        else if (hasConfiguredTitle)
        {
            resolvedTitle = configuredTitle!.Trim();
        }
        else
        {
            resolvedTitle = null;
        }

        return (resolvedName, resolvedTitle);
    }

    private static bool NamesMatch(string normalizedTarget, string? candidate)
    {
        if (string.IsNullOrWhiteSpace(candidate))
        {
            return false;
        }

        return string.Equals(normalizedTarget, NormalizeName(candidate), StringComparison.OrdinalIgnoreCase);
    }

    private static string NormalizeName(string raw)
    {
        return string.Join(" ", raw.Trim().Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
    }
}
