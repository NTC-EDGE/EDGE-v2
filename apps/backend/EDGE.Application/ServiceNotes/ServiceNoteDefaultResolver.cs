using System;
using System.Collections.Generic;
using System.Linq;
using EDGE.Domain.Entities;

namespace EDGE.Application.ServiceNotes;

/// <summary>
/// Resolves the canonical default Service Note template for a given Service / Variant / Tenant.
/// Priority:
/// 1. Tenant + Variant default -> Global + Variant default
/// 2. Tenant + Service-wide default -> Global + Service-wide default
/// 3. Most recent Tenant/Variant/Service note fallback (only when no explicit IsDefault exists)
/// </summary>
public static class ServiceNoteDefaultResolver
{
    public static ServiceNote? ResolveDefault(
        IEnumerable<ServiceNote>? candidates,
        Guid serviceId,
        Guid? serviceVariantId = null,
        Guid? tenantId = null,
        IReadOnlyCollection<Guid>? hiddenNoteIds = null)
    {
        if (candidates == null)
        {
            return null;
        }

        var matching = candidates
            .Where(n => !n.IsDeleted
                && !string.IsNullOrWhiteSpace(n.Notes)
                && n.ServiceId == serviceId
                && (n.ServiceVariantId == null || (serviceVariantId.HasValue && n.ServiceVariantId == serviceVariantId.Value))
                && (n.TenantId == null || (tenantId.HasValue && n.TenantId == tenantId.Value))
                && (hiddenNoteIds == null || !hiddenNoteIds.Contains(n.Id)))
            .ToList();

        if (matching.Count == 0)
        {
            return null;
        }

        var explicitDefault = matching
            .Where(n => n.IsDefault)
            .OrderByDescending(n => tenantId.HasValue && n.TenantId == tenantId.Value)
            .ThenByDescending(n => serviceVariantId.HasValue && n.ServiceVariantId == serviceVariantId.Value)
            .ThenByDescending(n => n.LastModifiedAt ?? n.CreatedAt)
            .FirstOrDefault();

        if (explicitDefault != null)
        {
            return explicitDefault;
        }

        return matching
            .OrderByDescending(n => tenantId.HasValue && n.TenantId == tenantId.Value)
            .ThenByDescending(n => serviceVariantId.HasValue && n.ServiceVariantId == serviceVariantId.Value)
            .ThenByDescending(n => n.LastModifiedAt ?? n.CreatedAt)
            .FirstOrDefault();
    }
}
