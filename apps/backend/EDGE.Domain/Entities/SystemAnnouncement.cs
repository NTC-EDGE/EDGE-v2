using System;
using System.Collections.Generic;
using EDGE.Domain.Common;

namespace EDGE.Domain.Entities;

public static class AnnouncementScopes
{
    public const string SystemWide = "SystemWide";
    public const string Regional = "Regional";

    public static readonly IReadOnlyList<string> All = new[] { SystemWide, Regional };

    public static string Normalize(string? rawScope, Guid? tenantId)
    {
        if (!string.IsNullOrWhiteSpace(rawScope))
        {
            var trimmed = rawScope.Trim();
            if (string.Equals(trimmed, Regional, StringComparison.OrdinalIgnoreCase) ||
                string.Equals(trimmed, "Tenant", StringComparison.OrdinalIgnoreCase))
            {
                return Regional;
            }
            if (string.Equals(trimmed, SystemWide, StringComparison.OrdinalIgnoreCase) ||
                string.Equals(trimmed, "System", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(trimmed, "Global", StringComparison.OrdinalIgnoreCase))
            {
                return SystemWide;
            }
        }

        return tenantId.HasValue && tenantId.Value != Guid.Empty ? Regional : SystemWide;
    }
}

public static class AnnouncementAudiences
{
    public const string All = "All";
    public const string Staff = "Staff";
    public const string Clients = "Clients";

    public static readonly IReadOnlyList<string> AllValues = new[] { All, Staff, Clients };

    public static string Normalize(string? rawAudience)
    {
        if (string.IsNullOrWhiteSpace(rawAudience))
        {
            return All;
        }

        var lower = rawAudience.Trim().ToLowerInvariant();
        if (lower == "all" || lower.Contains("all"))
        {
            return All;
        }
        if (lower == "staff" || lower.Contains("staff") || lower.Contains("officer") || lower.Contains("employee") || lower.Contains("internal"))
        {
            return Staff;
        }
        if (lower == "clients" || lower.Contains("client") || lower.Contains("applicant") || lower.Contains("public"))
        {
            return Clients;
        }

        return rawAudience.Trim();
    }
}

public static class AnnouncementTypes
{
    public const string Info = "Info";
    public const string Reminder = "Reminder";
    public const string Warning = "Warning";
    public const string Maintenance = "Maintenance";
    public const string Emergency = "Emergency";

    public static readonly IReadOnlyList<string> All = new[] { Info, Reminder, Warning, Maintenance, Emergency };

    public static string Normalize(string? rawType)
    {
        if (string.IsNullOrWhiteSpace(rawType))
        {
            return Info;
        }

        var trimmed = rawType.Trim();
        foreach (var candidate in All)
        {
            if (string.Equals(trimmed, candidate, StringComparison.OrdinalIgnoreCase))
            {
                return candidate;
            }
        }

        return trimmed;
    }
}

public class SystemAnnouncement : AuditableEntity
{
    public string Title { get; set; } = string.Empty;
    public string Message { get; set; } = string.Empty;
    public string Type { get; set; } = AnnouncementTypes.Info; // "Info", "Reminder", "Warning", "Maintenance", "Emergency"
    public bool IsActive { get; set; } = true;
    public DateTime? StartDate { get; set; }
    public DateTime? EndDate { get; set; }
    public string TargetAudience { get; set; } = AnnouncementAudiences.All; // "All", "Staff", "Clients"
    public string Scope { get; set; } = AnnouncementScopes.SystemWide; // "SystemWide", "Regional"
    public Guid? TenantId { get; set; }
    public Tenant? Tenant { get; set; }
    public bool CreatedBySystemAdmin { get; set; } = false;
}
