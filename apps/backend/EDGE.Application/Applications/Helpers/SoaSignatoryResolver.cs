using System;
using System.Collections.Generic;
using System.Linq;
using EDGE.Application.Applications.Dtos;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.Applications.Helpers;

/// <summary>
/// Snapshot of the actual staff officer who approved an SOA (resolved from
/// <see cref="StatementOfAccount.ApprovedByUserId"/> and their active tenant membership).
/// </summary>
public sealed record ResolvedSoaApprovingOfficer(
    Guid? UserId,
    string FullName,
    string? Title,
    string? RoleName,
    string? ESignature
);

/// <summary>
/// Resolved "Approved By" signatory rendered on SOA documents and previews.
/// Note: This affects report/document presentation only; application logs, SOA history,
/// and staff processing metrics always record the actual approving officer.
/// </summary>
public sealed record ResolvedSoaApproverSignatory(
    string Name,
    string Title,
    Guid? SignatureUserId,
    string? InlineSignature
);

public static class SoaSignatoryResolver
{
    public static ResolvedSoaApproverSignatory Resolve(
        StatementOfAccount? soa,
        EDGE.Domain.Entities.Application? app,
        RegionalConfigurationDto? regionalConfig,
        RegionalSignatoriesDto? regionalSignatories,
        ResolvedSoaApprovingOfficer? actualApprovingOfficer = null)
    {
        var mode = SoaApprovalSignatoryModes.Normalize(regionalConfig?.SoaApprovalSignatoryMode);
        var configuredSignatories = regionalConfig?.ReportSignatories;
        var regionLabel = ResolveRegionLabel(app, regionalSignatories);
        var isApproved = IsSoaApproved(soa);

        if (string.Equals(mode, SoaApprovalSignatoryModes.RegionalDirector, StringComparison.OrdinalIgnoreCase))
        {
            return ResolveRegionalDirector(configuredSignatories, regionalSignatories, regionLabel, isApproved);
        }

        if (string.Equals(mode, SoaApprovalSignatoryModes.ChiefEod, StringComparison.OrdinalIgnoreCase))
        {
            return ResolveChiefEod(configuredSignatories, regionalSignatories, regionLabel, isApproved);
        }

        return ResolveApprovingOfficer(
            soa,
            app,
            configuredSignatories,
            regionalSignatories,
            actualApprovingOfficer,
            regionLabel,
            isApproved);
    }

    private static bool IsSoaApproved(StatementOfAccount? soa)
    {
        if (soa == null) return false;
        return soa.Status == SoaStatus.Approved
            || soa.ApprovedAt.HasValue
            || (soa.ApprovedByUserId.HasValue && soa.ApprovedByUserId.Value != Guid.Empty);
    }

    private static string ResolveRegionLabel(
        EDGE.Domain.Entities.Application? app,
        RegionalSignatoriesDto? regionalSignatories)
    {
        if (!string.IsNullOrWhiteSpace(app?.Region?.Code)) return $"NTC {app.Region.Code.Trim()}";
        if (!string.IsNullOrWhiteSpace(app?.Region?.Name)) return $"NTC {app.Region.Name.Trim()}";
        if (!string.IsNullOrWhiteSpace(app?.Office)) return app.Office.Trim();
        if (regionalSignatories != null)
        {
            if (!string.IsNullOrWhiteSpace(regionalSignatories.RegionCode)) return $"NTC {regionalSignatories.RegionCode.Trim()}";
            if (!string.IsNullOrWhiteSpace(regionalSignatories.RegionName)) return $"NTC {regionalSignatories.RegionName.Trim()}";
            if (!string.IsNullOrWhiteSpace(regionalSignatories.OfficeName)) return regionalSignatories.OfficeName.Trim();
        }
        return "NTC";
    }

    private static ResolvedSoaApproverSignatory ResolveRegionalDirector(
        ReportSignatoriesDto? configured,
        RegionalSignatoriesDto? live,
        string regionLabel,
        bool isApproved)
    {
        var configuredName = configured?.RegionalDirectorName?.Trim();
        var liveName = live?.RegionalDirectorName?.Trim();
        var name = !string.IsNullOrWhiteSpace(configuredName)
            ? configuredName
            : (!string.IsNullOrWhiteSpace(liveName) ? liveName : "REGIONAL DIRECTOR");

        var configuredTitle = configured?.RegionalDirectorTitle?.Trim();
        var liveTitle = live?.RegionalDirectorTitle?.Trim();
        var title = !string.IsNullOrWhiteSpace(configuredTitle)
            ? QualifyWithRegionIfGeneric(configuredTitle, "Regional Director", regionLabel)
            : (!string.IsNullOrWhiteSpace(liveTitle)
                ? liveTitle
                : (regionLabel != "NTC" ? $"Regional Director, {regionLabel}" : "Regional Director"));

        var signature = isApproved ? live?.RegionalDirectorSignature : null;
        return new ResolvedSoaApproverSignatory(name, title, SignatureUserId: null, InlineSignature: signature);
    }

    private static ResolvedSoaApproverSignatory ResolveChiefEod(
        ReportSignatoriesDto? configured,
        RegionalSignatoriesDto? live,
        string regionLabel,
        bool isApproved)
    {
        var configuredChiefName = configured?.ChiefEodName?.Trim();
        var liveChiefName = live?.ChiefEodName?.Trim();
        var hasChief = !string.IsNullOrWhiteSpace(configuredChiefName) || !string.IsNullOrWhiteSpace(liveChiefName);

        if (hasChief)
        {
            var name = !string.IsNullOrWhiteSpace(configuredChiefName) ? configuredChiefName : liveChiefName!;
            var configuredTitle = configured?.ChiefEodTitle?.Trim();
            var liveTitle = live?.ChiefEodTitle?.Trim();
            var title = !string.IsNullOrWhiteSpace(configuredTitle)
                ? QualifyWithRegionIfGeneric(configuredTitle, "Chief, Enforcement & Operations Division", regionLabel)
                : (!string.IsNullOrWhiteSpace(liveTitle)
                    ? liveTitle
                    : (regionLabel != "NTC"
                        ? $"Chief, Enforcement & Operations Division, {regionLabel}"
                        : "Chief, Enforcement & Operations Division"));

            var signature = isApproved ? live?.ChiefEodSignature : null;
            return new ResolvedSoaApproverSignatory(name, title, SignatureUserId: null, InlineSignature: signature);
        }

        // Fall back to Regional Director when no Chief of EOD is configured or assigned
        var hasRd = !string.IsNullOrWhiteSpace(configured?.RegionalDirectorName)
            || !string.IsNullOrWhiteSpace(live?.RegionalDirectorName);
        if (hasRd)
        {
            return ResolveRegionalDirector(configured, live, regionLabel, isApproved);
        }

        return new ResolvedSoaApproverSignatory(
            Name: "CHIEF, EOD",
            Title: regionLabel != "NTC"
                ? $"Chief, Enforcement & Operations Division, {regionLabel}"
                : "Chief, Enforcement & Operations Division",
            SignatureUserId: null,
            InlineSignature: null);
    }

    private static bool IsFinanceOrCashierRole(string? roleOrTitle) =>
        !string.IsNullOrWhiteSpace(roleOrTitle) &&
        (roleOrTitle.Contains("Accountant", StringComparison.OrdinalIgnoreCase) ||
         roleOrTitle.Contains("Cashier", StringComparison.OrdinalIgnoreCase) ||
         roleOrTitle.Contains("Collecting Officer", StringComparison.OrdinalIgnoreCase));

    private static ResolvedSoaApproverSignatory ResolveApprovingOfficer(
        StatementOfAccount? soa,
        EDGE.Domain.Entities.Application? app,
        ReportSignatoriesDto? configured,
        RegionalSignatoriesDto? live,
        ResolvedSoaApprovingOfficer? actualApprovingOfficer,
        string regionLabel,
        bool isApproved)
    {
        // 1. Prefer the Evaluator / evaluation-approving officer from history when the stored SOA approver
        //    is an Accountant/Cashier (Accountants approve/sign the Order of Payment, NOT the SOA - Row 60).
        var isStoredApproverFinance = actualApprovingOfficer != null &&
            (IsFinanceOrCashierRole(actualApprovingOfficer.RoleName) ||
             IsFinanceOrCashierRole(actualApprovingOfficer.Title));

        if (actualApprovingOfficer != null &&
            !isStoredApproverFinance &&
            !string.IsNullOrWhiteSpace(actualApprovingOfficer.FullName))
        {
            var configuredMatchTitle = SignatoryTitleResolver.TryResolveConfiguredTitleForName(
                actualApprovingOfficer.FullName,
                configured);

            string title;
            if (!string.IsNullOrWhiteSpace(configuredMatchTitle))
            {
                title = QualifyIfBareGenericRole(configuredMatchTitle, regionLabel);
            }
            else
            {
                var rawTitle = !string.IsNullOrWhiteSpace(actualApprovingOfficer.Title)
                    ? actualApprovingOfficer.Title.Trim()
                    : (!string.IsNullOrWhiteSpace(actualApprovingOfficer.RoleName)
                        ? actualApprovingOfficer.RoleName.Trim()
                        : "Approving Officer");
                title = QualifyIfBareGenericRole(rawTitle, regionLabel);
            }

            return new ResolvedSoaApproverSignatory(
                Name: actualApprovingOfficer.FullName.Trim(),
                Title: title,
                SignatureUserId: isApproved ? actualApprovingOfficer.UserId : null,
                InlineSignature: isApproved ? actualApprovingOfficer.ESignature : null);
        }

        // 2. Resolve the Evaluator / endorsing officer who approved or endorsed the application/SOA
        var historyApproval = FindApprovalHistoryEntry(soa, app, isApproved);
        if (historyApproval != null && !string.IsNullOrWhiteSpace(historyApproval.StaffName))
        {
            var configuredHistoryTitle = SignatoryTitleResolver.TryResolveConfiguredTitleForName(
                historyApproval.StaffName,
                configured);
            var title = !string.IsNullOrWhiteSpace(configuredHistoryTitle)
                ? QualifyIfBareGenericRole(configuredHistoryTitle, regionLabel)
                : FormatRoleTitle(
                    !string.IsNullOrWhiteSpace(historyApproval.StaffRole)
                        ? historyApproval.StaffRole.Trim()
                        : "Evaluator",
                    regionLabel);

            return new ResolvedSoaApproverSignatory(
                Name: historyApproval.StaffName.Trim(),
                Title: title,
                SignatureUserId: isApproved ? historyApproval.PerformedByUserId : null,
                InlineSignature: null);
        }

        // 3. Unapproved / pending preview fallback: preserve clean Chief EOD -> RD -> placeholder label without stamping e-signature
        return ResolveChiefEod(configured, live, regionLabel, isApproved: false);
    }

    private sealed record ApprovalHistorySnapshot(
        string? StaffName,
        string? StaffRole,
        Guid? PerformedByUserId,
        DateTime Timestamp
    );

    private static ApprovalHistorySnapshot? FindApprovalHistoryEntry(
        StatementOfAccount? soa,
        EDGE.Domain.Entities.Application? app,
        bool isApproved)
    {
        if (isApproved)
        {
            // Priority 1: Evaluator who approved/endorsed the assessment/SOA for Order of Payment (excluding Accountant/Cashier - Row 60)
            var soaEvaluatorApproval = (soa?.Histories ?? Enumerable.Empty<SoaHistory>())
                .Where(h => !string.IsNullOrWhiteSpace(h.StaffName) &&
                            !IsFinanceOrCashierRole(h.StaffRole) &&
                            (h.ToStatus == SoaStatus.ForOrderOfPayment ||
                             h.ToStatus == SoaStatus.Approved ||
                             (h.Action != null && (h.Action.Contains("approved", StringComparison.OrdinalIgnoreCase) ||
                                                   h.Action.Contains("endorsed", StringComparison.OrdinalIgnoreCase)))))
                .OrderByDescending(h => h.Timestamp)
                .Select(h => new ApprovalHistorySnapshot(h.StaffName, h.StaffRole, h.PerformedByUserId, h.Timestamp))
                .FirstOrDefault();

            if (soaEvaluatorApproval != null)
            {
                return soaEvaluatorApproval;
            }

            // Priority 2: Application history where Evaluator approved/endorsed to Accountant (ForAccountant) or completed evaluation
            var appEvaluatorApproval = (app?.Histories ?? Enumerable.Empty<ApplicationHistory>())
                .Where(h => !string.IsNullOrWhiteSpace(h.StaffName) &&
                            !IsFinanceOrCashierRole(h.StaffRole) &&
                            (h.ToStatus == ApplicationStatus.ForAccountant ||
                             (h.Action != null && (h.Action.Contains("Evaluation Completed", StringComparison.OrdinalIgnoreCase) ||
                                                   h.Action.Contains("Assessment approved", StringComparison.OrdinalIgnoreCase) ||
                                                   h.Action.Contains("Endorsed", StringComparison.OrdinalIgnoreCase)))))
                .OrderByDescending(h => h.Timestamp)
                .Select(h => new ApprovalHistorySnapshot(h.StaffName, h.StaffRole, h.PerformedByUserId, h.Timestamp))
                .FirstOrDefault();

            if (appEvaluatorApproval != null)
            {
                return appEvaluatorApproval;
            }
        }

        // Priority 3: Legacy Chief / Director endorsement history fallback when no explicit evaluator approval history exists
        return (app?.Histories ?? Enumerable.Empty<ApplicationHistory>())
            .Where(h => !string.IsNullOrWhiteSpace(h.StaffName) &&
                        !IsFinanceOrCashierRole(h.StaffRole) &&
                        ((h.StaffRole != null && (h.StaffRole.Contains("Chief", StringComparison.OrdinalIgnoreCase) ||
                                                  h.StaffRole.Contains("CEOD", StringComparison.OrdinalIgnoreCase) ||
                                                  h.StaffRole.Contains("Director", StringComparison.OrdinalIgnoreCase))) ||
                         (h.Action != null && (h.Action.Contains("Chief", StringComparison.OrdinalIgnoreCase) ||
                                               h.Action.Contains("Director", StringComparison.OrdinalIgnoreCase)))))
            .OrderByDescending(h => h.Timestamp)
            .Select(h => new ApprovalHistorySnapshot(h.StaffName, h.StaffRole, h.PerformedByUserId, h.Timestamp))
            .FirstOrDefault();
    }

    private static string FormatRoleTitle(string rawRole, string regionLabel)
    {
        if (rawRole.Contains("Director", StringComparison.OrdinalIgnoreCase))
        {
            return regionLabel != "NTC" ? $"Regional Director, {regionLabel}" : "Regional Director";
        }
        if (rawRole.Contains("Chief", StringComparison.OrdinalIgnoreCase) || rawRole.Contains("CEOD", StringComparison.OrdinalIgnoreCase))
        {
            return regionLabel != "NTC"
                ? $"Chief, Enforcement & Operations Division, {regionLabel}"
                : "Chief, Enforcement & Operations Division";
        }
        return QualifyIfBareGenericRole(rawRole, regionLabel);
    }

    private static readonly string[] BareGenericRoles =
    {
        "Regional Director",
        "Chief, Enforcement & Operations Division",
        "Chief of EOD",
        "Accountant",
        "Evaluator",
        "Approving Officer",
        "Collecting Officer",
        "Special Collecting Officer"
    };

    private static string QualifyIfBareGenericRole(string title, string regionLabel)
    {
        if (string.IsNullOrWhiteSpace(regionLabel) || regionLabel == "NTC")
        {
            return title;
        }
        if (title.Contains(regionLabel, StringComparison.OrdinalIgnoreCase) || title.Contains("NTC", StringComparison.OrdinalIgnoreCase))
        {
            return title;
        }
        foreach (var generic in BareGenericRoles)
        {
            if (string.Equals(title, generic, StringComparison.OrdinalIgnoreCase))
            {
                return $"{title}, {regionLabel}";
            }
        }
        return title;
    }

    private static string QualifyWithRegionIfGeneric(string title, string genericTitle, string regionLabel)
    {
        if (string.IsNullOrWhiteSpace(regionLabel) || regionLabel == "NTC")
        {
            return title;
        }
        if (title.Contains(regionLabel, StringComparison.OrdinalIgnoreCase) || title.Contains("NTC", StringComparison.OrdinalIgnoreCase))
        {
            return title;
        }
        if (string.Equals(title, genericTitle, StringComparison.OrdinalIgnoreCase))
        {
            return $"{title}, {regionLabel}";
        }
        return title;
    }
}
