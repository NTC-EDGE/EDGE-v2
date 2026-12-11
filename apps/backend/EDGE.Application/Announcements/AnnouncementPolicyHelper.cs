using System;
using System.Collections.Generic;
using EDGE.Domain.Entities;
using EDGE.Application.Announcements.DTOs;

namespace EDGE.Application.Announcements;

public static class AnnouncementPolicyHelper
{
    public static DateTime? NormalizeUtc(DateTime? value)
    {
        if (!value.HasValue)
        {
            return null;
        }

        return value.Value.Kind switch
        {
            DateTimeKind.Utc => value.Value,
            DateTimeKind.Local => value.Value.ToUniversalTime(),
            _ => DateTime.SpecifyKind(value.Value, DateTimeKind.Utc)
        };
    }

    public static bool IsWithinActiveSchedule(SystemAnnouncement announcement, DateTime utcNow)
    {
        if (!announcement.IsActive)
        {
            return false;
        }

        var start = NormalizeUtc(announcement.StartDate);
        if (start.HasValue && utcNow < start.Value)
        {
            return false;
        }

        var end = NormalizeUtc(announcement.EndDate);
        if (end.HasValue && utcNow > end.Value)
        {
            return false;
        }

        return true;
    }

    public static bool CanManageAnnouncement(
        SystemAnnouncement announcement,
        bool isSuperAdmin,
        IReadOnlySet<Guid> activeTenantIds)
    {
        if (isSuperAdmin)
        {
            return true;
        }

        var normalizedScope = AnnouncementScopes.Normalize(announcement.Scope, announcement.TenantId);
        if (string.Equals(normalizedScope, AnnouncementScopes.SystemWide, StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }

        // Regional announcements authored by a System Admin remain read-only for regional admins.
        if (announcement.CreatedBySystemAdmin)
        {
            return false;
        }

        return announcement.TenantId.HasValue && activeTenantIds.Contains(announcement.TenantId.Value);
    }

    public static bool MatchesAudience(string? rawAudience, string requiredAudience)
    {
        var normalized = AnnouncementAudiences.Normalize(rawAudience);
        if (string.Equals(normalized, AnnouncementAudiences.All, StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        return string.Equals(normalized, requiredAudience, StringComparison.OrdinalIgnoreCase);
    }

    public static SystemAnnouncementDto MapToDto(
        SystemAnnouncement announcement,
        bool canManage,
        Tenant? tenantOverride = null)
    {
        var normalizedScope = AnnouncementScopes.Normalize(announcement.Scope, announcement.TenantId);
        var tenant = tenantOverride ?? announcement.Tenant;
        return new SystemAnnouncementDto
        {
            Id = announcement.Id,
            Title = announcement.Title,
            Message = announcement.Message,
            Type = AnnouncementTypes.Normalize(announcement.Type),
            IsActive = announcement.IsActive,
            StartDate = NormalizeUtc(announcement.StartDate),
            EndDate = NormalizeUtc(announcement.EndDate),
            TargetAudience = AnnouncementAudiences.Normalize(announcement.TargetAudience),
            Scope = normalizedScope,
            TenantId = announcement.TenantId,
            TenantName = tenant?.Name,
            TenantCode = tenant?.Code,
            CreatedBy = announcement.CreatedBy,
            CreatedBySystemAdmin = announcement.CreatedBySystemAdmin,
            CanManage = canManage,
            CreatedAt = announcement.CreatedAt
        };
    }
}
