using System;
using System.Collections.Generic;
using System.Text.Json;
using EDGE.Domain.Entities;

namespace EDGE.Application.AuditLogs;

public sealed record WorkflowAuditMetadata(
    string NormalizedAction,
    string EventSummary,
    string ActorDisplay,
    string Resource,
    string Status,
    string Type,
    string KeyValuesJson,
    string? OldValuesJson,
    string NewValuesJson
);

/// <summary>
/// Classifies any <see cref="ApplicationHistory"/> workflow move into a structured, human-readable
/// <see cref="AuditLog"/> payload covering Take/Claim, Release, Approve, Return, Endorse,
/// SOA/OP/OR operations, Document Issuance, Record Corrections, Archive, and Pin across all roles.
/// </summary>
public static class WorkflowAuditClassifier
{
    public static WorkflowAuditMetadata Classify(
        ApplicationHistory history,
        string? applicationNumber,
        string? referenceNumber,
        string? fallbackActorUserId = null)
    {
        var rawAction = (history.Action ?? string.Empty).Trim();
        var rawRemarks = (history.Remarks ?? string.Empty).Trim();
        var staffName = !string.IsNullOrWhiteSpace(history.StaffName)
            ? history.StaffName.Trim()
            : (!string.IsNullOrWhiteSpace(fallbackActorUserId) ? fallbackActorUserId.Trim() : "System");
        var staffRole = !string.IsNullOrWhiteSpace(history.StaffRole)
            ? history.StaffRole.Trim()
            : "Staff";

        var normalizedAction = ClassifyActionVerb(rawAction, rawRemarks);
        var auditStatus = IsWarningAction(normalizedAction) ? "Warning" : "Success";

        var appIdentifier = !string.IsNullOrWhiteSpace(applicationNumber)
            ? applicationNumber.Trim()
            : (!string.IsNullOrWhiteSpace(referenceNumber)
                ? referenceNumber.Trim()
                : history.ApplicationId.ToString("N")[..8].ToUpperInvariant());

        var eventDescription = !string.IsNullOrWhiteSpace(rawAction)
            ? rawAction
            : $"{normalizedAction} ({history.ToStatus})";

        var eventSummary = $"[{appIdentifier}] {eventDescription} — {staffRole}";
        var actorDisplay = string.Equals(staffName, staffRole, StringComparison.OrdinalIgnoreCase)
            ? staffName
            : $"{staffName} ({staffRole})";
        var resource = $"/applications/{appIdentifier}";

        var keyValues = new Dictionary<string, object?>
        {
            ["ApplicationId"] = history.ApplicationId,
            ["ApplicationNumber"] = applicationNumber,
            ["ReferenceNumber"] = referenceNumber,
            ["HistoryId"] = history.Id
        };

        Dictionary<string, object?>? oldValues = null;
        if (history.FromStatus.HasValue)
        {
            oldValues = new Dictionary<string, object?>
            {
                ["Status"] = history.FromStatus.Value.ToString()
            };
        }

        var newValues = new Dictionary<string, object?>
        {
            ["Status"] = history.ToStatus.ToString(),
            ["WorkflowAction"] = normalizedAction,
            ["ActionDetail"] = rawAction,
            ["StaffName"] = staffName,
            ["StaffRole"] = staffRole,
            ["PerformedByUserId"] = history.PerformedByUserId?.ToString() ?? fallbackActorUserId,
            ["ApplicationNumber"] = applicationNumber,
            ["ReferenceNumber"] = referenceNumber,
            ["Remarks"] = string.IsNullOrWhiteSpace(rawRemarks) ? null : rawRemarks
        };

        return new WorkflowAuditMetadata(
            NormalizedAction: normalizedAction,
            EventSummary: eventSummary,
            ActorDisplay: actorDisplay,
            Resource: resource,
            Status: auditStatus,
            Type: "Workflow",
            KeyValuesJson: JsonSerializer.Serialize(keyValues),
            OldValuesJson: oldValues != null ? JsonSerializer.Serialize(oldValues) : null,
            NewValuesJson: JsonSerializer.Serialize(newValues)
        );
    }

    public static string ClassifyActionVerb(string rawAction, string? rawRemarks = null)
    {
        var act = (rawAction ?? string.Empty).Trim().ToLowerInvariant();
        var rem = (rawRemarks ?? string.Empty).Trim().ToLowerInvariant();
        var combined = $"{act} {rem}";

        // 1. Official Receipt actions (check before generic "issued" / "release")
        if (act.Contains("official receipt") || act.Contains("or #") || act.Contains("or issued"))
        {
            if (act.Contains("cancel") || act.Contains("void")) return "Cancel OR";
            if (act.Contains("edit") || act.Contains("update")) return "Edit OR";
            return "Issue OR";
        }

        // 2. Payment verification / submission
        if (act.Contains("payment verified") || act.Contains("bulk payment verified") || act.Contains("partial payment"))
        {
            return "Verify Payment";
        }

        // 3. Release back to queue (check before "return" because release text mentions "Returned to Queue")
        if ((act.Contains("released") && !act.Contains("soa released to client")) ||
            act.Contains("returned to queue") ||
            rem.Contains("released back to queue") ||
            rem.Contains("released by") && rem.Contains("queue"))
        {
            return "Release";
        }

        // 4. Take / Claim / Start Review
        if (act.Contains("evaluation started") ||
            act.Contains("evaluation resumed") ||
            act.Contains("legal review started") ||
            act.Contains("legal review resumed") ||
            act.Contains("financial review started") ||
            act.Contains("payment verification started") ||
            act.Contains("document issuance started") ||
            act.Contains("review started") ||
            act.Contains("take application") ||
            act.Contains("claimed") ||
            act == "evaluating" ||
            rem.Contains("authority claimed"))
        {
            return "Take";
        }

        // 5. Return / Decline / Discrepancy
        if (act.Contains("return") || act.Contains("decline") || act.Contains("reject") || act.Contains("discrepancy"))
        {
            if (act.Contains("soa")) return "Return SOA";
            if (act.Contains("op ")) return "Return OP";
            return "Return";
        }

        // 6. Endorse
        if (act.Contains("endorse"))
        {
            return "Endorse";
        }

        // 7. SOA / OP numbering & generation
        if (act.Contains("soa number")) return "Update SOA No.";
        if (act.Contains("op number")) return "Update OP No.";
        if (act.Contains("soa approved") || act.Contains("approved by accountant"))
        {
            return "Approve SOA";
        }
        if (act.Contains("statement of account") || (act.Contains("soa") && (act.Contains("generated") || act.Contains("updated") || act.Contains("created"))))
        {
            return "Generate SOA";
        }

        // 8. Document & License Issuance
        if (act.Contains("document & license issued") || act.Contains("license issued") || act.Contains("document issued"))
        {
            return "Issue Document";
        }

        // 9. Examination Admission
        if (act.Contains("admitted to examination") || act.Contains("examinee admitted"))
        {
            return "Admit Examinee";
        }

        // 10. Approvals & Forwarding
        if (act.Contains("approve") || act.Contains("forwarded to accountant") || act.Contains("re-submitted to accountant") || act.Contains("resolved & completed"))
        {
            return "Approve";
        }

        // 11. Archive / Pin
        if (act.Contains("unarchived")) return "Unarchive";
        if (act.Contains("archived")) return "Archive";
        if (act.Contains("unpinned")) return "Unpin";
        if (act.Contains("pinned")) return "Pin";

        // 12. Record / Profile / Form edits
        if (act.Contains("edited") || act.Contains("corrected") || act.Contains("profile updated") || act.Contains("form values"))
        {
            return "Edit Record";
        }

        // 13. Submissions & Re-assessment
        if (act.Contains("re-assessment")) return "Re-assessment";
        if (act.Contains("submitted") || act.Contains("filed")) return "Submit";

        return "Status Update";
    }

    private static bool IsWarningAction(string normalizedAction)
    {
        return normalizedAction is "Release" or "Return" or "Return SOA" or "Return OP" or "Cancel OR" or "Archive";
    }
}
