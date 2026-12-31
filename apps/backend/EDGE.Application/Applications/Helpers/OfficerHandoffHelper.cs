using System;
using System.Collections.Generic;
using System.Linq;
using EDGE.Application.Applications.Dtos;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.Applications.Helpers;

/// <summary>
/// Central helper for officer-to-officer handoff remark extraction and client visibility filtering.
/// Ensures internal workflow remarks are surfaced cleanly to the next officer and never leaked to clients.
/// </summary>
public static class OfficerHandoffHelper
{
    private static readonly HashSet<string> GenericAutoRemarks = new(StringComparer.OrdinalIgnoreCase)
    {
        "Started evaluation process.",
        "Application submitted.",
        "Draft saved.",
        "Evaluation resumed. Statement of Account updated."
    };

    public static bool IsInternalHistoryEntry(ApplicationHistory history)
    {
        if (history.IsInternalOnly)
        {
            return true;
        }

        if (history.ToStatus == ApplicationStatus.ReturnedForEvaluation ||
            history.ToStatus == ApplicationStatus.ReturnedForOp)
        {
            return true;
        }

        var action = history.Action ?? string.Empty;
        if (action.Contains("Endorse", StringComparison.OrdinalIgnoreCase) ||
            action.Contains("ReturnForRevision", StringComparison.OrdinalIgnoreCase) ||
            action.Contains("Returned for Revision", StringComparison.OrdinalIgnoreCase) ||
            action.Contains("Returned for Evaluation", StringComparison.OrdinalIgnoreCase) ||
            action.Contains("Returned for OP", StringComparison.OrdinalIgnoreCase) ||
            action.Contains("Internal", StringComparison.OrdinalIgnoreCase) ||
            action.Contains("Service Note", StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        return false;
    }

    public static List<ApplicationHistory> FilterForClient(IEnumerable<ApplicationHistory>? histories)
    {
        if (histories == null)
        {
            return new List<ApplicationHistory>();
        }

        return histories
            .Where(h => !IsInternalHistoryEntry(h))
            .OrderByDescending(h => h.Timestamp)
            .ToList();
    }

    public static OfficerHandoffRemarkDto? ExtractLatestOfficerHandoff(IEnumerable<ApplicationHistory>? histories)
    {
        if (histories == null)
        {
            return null;
        }

        var ordered = histories.OrderByDescending(h => h.Timestamp).ToList();
        foreach (var entry in ordered)
        {
            if (string.IsNullOrWhiteSpace(entry.Remarks))
            {
                continue;
            }

            var trimmed = entry.Remarks.Trim();
            if (trimmed.StartsWith("[PAYMENT_BREAKDOWN:", StringComparison.OrdinalIgnoreCase) ||
                GenericAutoRemarks.Contains(trimmed))
            {
                continue;
            }

            // Skip pure applicant/client actions
            if (string.Equals(entry.StaffRole, "Client", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(entry.StaffRole, "Applicant", StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            var action = entry.Action ?? string.Empty;
            bool isReturn =
                entry.ToStatus == ApplicationStatus.Returned ||
                entry.ToStatus == ApplicationStatus.ReturnedForEvaluation ||
                entry.ToStatus == ApplicationStatus.ReturnedForOp ||
                action.Contains("Return", StringComparison.OrdinalIgnoreCase) ||
                action.Contains("Decline", StringComparison.OrdinalIgnoreCase) ||
                action.Contains("Revision", StringComparison.OrdinalIgnoreCase);

            return new OfficerHandoffRemarkDto
            {
                HistoryId = entry.Id,
                Action = entry.Action,
                FromStatus = entry.FromStatus?.ToString(),
                ToStatus = entry.ToStatus.ToString(),
                StaffName = string.IsNullOrWhiteSpace(entry.StaffName) ? "Officer" : entry.StaffName,
                StaffRole = string.IsNullOrWhiteSpace(entry.StaffRole) ? "Staff" : entry.StaffRole,
                Remarks = trimmed,
                TargetStage = entry.TargetStage,
                Timestamp = entry.Timestamp,
                IsReturn = isReturn
            };
        }

        return null;
    }

    public static string? ResolveTargetStage(ApplicationStatus toStatus, string? action = null)
    {
        if (!string.IsNullOrWhiteSpace(action))
        {
            if (action.Contains("Chief", StringComparison.OrdinalIgnoreCase)) return "Chief";
            if (action.Contains("RD", StringComparison.OrdinalIgnoreCase) || action.Contains("Regional Director", StringComparison.OrdinalIgnoreCase)) return "Regional Director";
            if (action.Contains("Revision", StringComparison.OrdinalIgnoreCase)) return "Issuing Officer";
        }

        return toStatus switch
        {
            ApplicationStatus.Evaluating or ApplicationStatus.ReturnedForEvaluation => "Evaluator",
            ApplicationStatus.ForAccountant or ApplicationStatus.ReturnedForOp => "Accountant",
            ApplicationStatus.PendingPayment => "Cashier",
            ApplicationStatus.ForIssuance => "Issuing Officer",
            ApplicationStatus.Returned => "Applicant",
            _ => null
        };
    }
}
