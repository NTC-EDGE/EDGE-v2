using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.Applications.Helpers;

/// <summary>
/// Authoritative policy helper determining whether an officer's role is restricted to
/// endorsement-only evaluation (configured per tenant in RegionalConfigurationDto.EndorsementOnlyEvaluationRoles)
/// and whether an application has been actively endorsed to that officer.
/// </summary>
public static class EvaluationTakePolicyHelper
{
    private static readonly Regex EndorsedToRegex = new(@"endorsed to\s+([^,.(]+)", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    public static string NormalizeRoleToken(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            return string.Empty;
        }

        var trimmed = raw.Trim().ToLowerInvariant();
        // Strip optional tenant prefix (e.g. "ntcr7.chief_eod" -> "chief_eod")
        var dotIdx = trimmed.LastIndexOf('.');
        if (dotIdx >= 0 && dotIdx + 1 < trimmed.Length)
        {
            trimmed = trimmed[(dotIdx + 1)..];
        }

        var slug = Regex.Replace(trimmed, @"[^a-z0-9]+", "_").Trim('_');
        return slug switch
        {
            "chief_of_eod" or "eod_chief" or "chief_eod" or "eod" => "chief_eod",
            "regional_director" or "rd" => "regional_director",
            "legal" or "legal_officer" => "legal",
            _ => slug
        };
    }

    public static string CompactRoleToken(string? raw)
    {
        var normalized = NormalizeRoleToken(raw);
        return string.IsNullOrEmpty(normalized)
            ? string.Empty
            : normalized.Replace("_", string.Empty, StringComparison.Ordinal);
    }

    public static bool MatchesConfiguredRole(
        string? roleKey,
        string? roleName,
        IEnumerable<string>? configuredRoles)
    {
        if (configuredRoles == null)
        {
            return false;
        }

        var normalizedConfigured = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var compactConfigured = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var exactConfigured = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var entry in configuredRoles)
        {
            if (string.IsNullOrWhiteSpace(entry)) continue;
            exactConfigured.Add(entry.Trim());
            var norm = NormalizeRoleToken(entry);
            if (!string.IsNullOrEmpty(norm))
            {
                normalizedConfigured.Add(norm);
                var compact = norm.Replace("_", string.Empty, StringComparison.Ordinal);
                if (!string.IsNullOrEmpty(compact))
                {
                    compactConfigured.Add(compact);
                }
            }
        }

        if (normalizedConfigured.Count == 0 && exactConfigured.Count == 0)
        {
            return false;
        }

        var candidates = new[] { roleKey, roleName };
        foreach (var candidate in candidates)
        {
            if (string.IsNullOrWhiteSpace(candidate)) continue;
            if (exactConfigured.Contains(candidate.Trim()))
            {
                return true;
            }

            var norm = NormalizeRoleToken(candidate);
            if (!string.IsNullOrEmpty(norm))
            {
                if (normalizedConfigured.Contains(norm))
                {
                    return true;
                }

                var compact = norm.Replace("_", string.Empty, StringComparison.Ordinal);
                if (!string.IsNullOrEmpty(compact) && compactConfigured.Contains(compact))
                {
                    return true;
                }
            }
        }

        return false;
    }

    public static bool IsLegalRole(string? roleKey, string? roleName) =>
        NormalizeRoleToken(roleKey) == "legal" || NormalizeRoleToken(roleName) == "legal";

    public static bool IsComplaintOrRequestApplication(Domain.Entities.Application app)
    {
        var primaryService = app.ApplicationApplicants?
            .Select(aa => aa.Applicant?.Service)
            .FirstOrDefault(s => s != null);
        var categoryName = primaryService?.ServiceCategory?.Name ?? string.Empty;
        var serviceName = primaryService?.Name ?? string.Empty;
        var serviceCode = primaryService?.Code ?? string.Empty;

        return categoryName.Contains("Complaint", StringComparison.OrdinalIgnoreCase) ||
               categoryName.Contains("Request", StringComparison.OrdinalIgnoreCase) ||
               serviceCode.Contains("1_24", StringComparison.OrdinalIgnoreCase) ||
               serviceCode.Contains("1_25", StringComparison.OrdinalIgnoreCase) ||
               serviceCode.Contains("1-24", StringComparison.OrdinalIgnoreCase) ||
               serviceCode.Contains("1-25", StringComparison.OrdinalIgnoreCase) ||
               serviceName.Contains("Complaint", StringComparison.OrdinalIgnoreCase) ||
               serviceName.Contains("Blocking", StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>
    /// Determines whether an UpdateApplicationStatus call represents an evaluation-stage
    /// self-take / start / resume attempt (as opposed to an Endorse, Release, or downstream transition).
    /// </summary>
    public static bool IsEvaluationTakeAttempt(
        ApplicationStatus previousStatus,
        ApplicationStatus targetStatus,
        string? action)
    {
        var act = (action ?? string.Empty).Trim().ToLowerInvariant();

        // Endorsing, releasing, returning, pinning, or archiving are never self-take evaluation attempts
        if (act.Contains("endorsed to") ||
            act.Contains("endorse") ||
            act.Contains("released") ||
            act.Contains("returned") ||
            act.Contains("pinned") ||
            act.Contains("archived"))
        {
            return false;
        }

        if (targetStatus != ApplicationStatus.Evaluating)
        {
            return false;
        }

        // Entering Evaluating from Submitted/Returned/ReturnedForEvaluation, or claiming an unclaimed Evaluating record
        return previousStatus == ApplicationStatus.Submitted ||
               previousStatus == ApplicationStatus.Returned ||
               previousStatus == ApplicationStatus.ReturnedForEvaluation ||
               previousStatus == ApplicationStatus.Evaluating;
    }

    /// <summary>
    /// Resolves the active endorsed officer name from application histories or remarks,
    /// mirroring the frontend parseEndorsementState logic.
    /// </summary>
    public static string? ResolveActiveEndorsedTarget(Domain.Entities.Application app)
    {
        var histories = app.Histories?
            .OrderByDescending(h => h.Timestamp)
            .ToList();

        if (histories != null && histories.Count > 0)
        {
            var latestEndorseIdx = histories.FindIndex(h =>
                (!string.IsNullOrWhiteSpace(h.Action) && h.Action.Contains("endorsed to", StringComparison.OrdinalIgnoreCase)) ||
                (!string.IsNullOrWhiteSpace(h.Remarks) && h.Remarks.Contains("endorsed to", StringComparison.OrdinalIgnoreCase)));

            if (latestEndorseIdx >= 0)
            {
                var subsequent = histories.Take(latestEndorseIdx);
                var wasReturnedOrAdvanced = subsequent.Any(h =>
                    (!string.IsNullOrWhiteSpace(h.Action) &&
                        (h.Action.Contains("returned", StringComparison.OrdinalIgnoreCase) ||
                         h.Action.Contains("approved", StringComparison.OrdinalIgnoreCase) ||
                         h.Action.Contains("forwarded", StringComparison.OrdinalIgnoreCase))) ||
                    (!string.IsNullOrWhiteSpace(h.Remarks) && h.Remarks.Contains("returned", StringComparison.OrdinalIgnoreCase)) ||
                    h.ToStatus is ApplicationStatus.Returned or ApplicationStatus.ReturnedForEvaluation or ApplicationStatus.ReturnedForOp or ApplicationStatus.ForAccountant or ApplicationStatus.PendingPayment or ApplicationStatus.Completed or ApplicationStatus.Approved);

                if (!wasReturnedOrAdvanced)
                {
                    var entry = histories[latestEndorseIdx];
                    var fromAction = ExtractEndorsedTarget(entry.Action);
                    if (!string.IsNullOrWhiteSpace(fromAction)) return fromAction;

                    var fromRemarks = ExtractEndorsedTarget(entry.Remarks);
                    if (!string.IsNullOrWhiteSpace(fromRemarks)) return fromRemarks;
                }
            }
        }

        if (!string.IsNullOrWhiteSpace(app.Remarks) &&
            app.Remarks.Contains("endorsed to", StringComparison.OrdinalIgnoreCase) &&
            !app.Remarks.Contains("returned", StringComparison.OrdinalIgnoreCase))
        {
            return ExtractEndorsedTarget(app.Remarks);
        }

        return null;
    }

    public static bool IsApplicationActivelyEndorsedToUser(
        Domain.Entities.Application app,
        User? user,
        string? fallbackFullName,
        string? fallbackEmail)
    {
        var target = ResolveActiveEndorsedTarget(app);
        if (string.IsNullOrWhiteSpace(target))
        {
            return false;
        }

        var normalizedTarget = target.Trim().ToLowerInvariant();
        var identifiers = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        void Add(string? val)
        {
            if (!string.IsNullOrWhiteSpace(val))
            {
                identifiers.Add(val.Trim().ToLowerInvariant());
            }
        }

        if (user != null)
        {
            Add(user.Email);
            Add(user.FirstName);
            Add(user.LastName);
            Add($"{user.FirstName} {user.LastName}".Trim());
            Add(user.GetFullName());
        }

        Add(fallbackFullName);
        Add(fallbackEmail);

        foreach (var ident in identifiers)
        {
            if (normalizedTarget == ident)
            {
                return true;
            }

            bool identMulti = ident.Contains(' ') || ident.Contains('@');
            bool targetMulti = normalizedTarget.Contains(' ') || normalizedTarget.Contains('@');
            if (identMulti && targetMulti && (normalizedTarget.Contains(ident) || ident.Contains(normalizedTarget)))
            {
                return true;
            }
        }

        return false;
    }

    private static string? ExtractEndorsedTarget(string? text)
    {
        if (string.IsNullOrWhiteSpace(text)) return null;
        var match = EndorsedToRegex.Match(text);
        return match.Success && match.Groups.Count > 1
            ? match.Groups[1].Value.Trim()
            : null;
    }
}
