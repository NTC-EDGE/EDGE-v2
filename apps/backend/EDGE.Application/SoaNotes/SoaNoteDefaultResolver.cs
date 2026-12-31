using System;
using System.Collections.Generic;
using System.Linq;
using EDGE.Domain.Entities;

namespace EDGE.Application.SoaNotes;

/// <summary>
/// Resolves the canonical default SOA Note template for a Tenant and optional Service.
/// Priority:
/// 1. Tenant + Service default (Code == DEFAULT or Title contains Default)
/// 2. Tenant + Service any note
/// 3. Tenant-wide default (ServiceId == null, Code == DEFAULT or Title contains Default)
/// 4. Tenant-wide any note
/// </summary>
public static class SoaNoteDefaultResolver
{
    public static SoaNote? ResolveDefault(
        IEnumerable<SoaNote>? tenantNotes,
        Guid? serviceId = null)
    {
        if (tenantNotes == null)
        {
            return null;
        }

        var active = tenantNotes
            .Where(n => !n.IsDeleted && !string.IsNullOrWhiteSpace(n.Notes))
            .ToList();

        if (active.Count == 0)
        {
            return null;
        }

        static bool IsExplicitDefault(SoaNote n) =>
            string.Equals(n.Code, "DEFAULT", StringComparison.OrdinalIgnoreCase) ||
            (n.Title != null && n.Title.Contains("Default", StringComparison.OrdinalIgnoreCase));

        if (serviceId.HasValue && serviceId.Value != Guid.Empty)
        {
            var serviceSpecific = active.Where(n => n.ServiceId == serviceId.Value).ToList();
            if (serviceSpecific.Count > 0)
            {
                return serviceSpecific
                    .OrderByDescending(IsExplicitDefault)
                    .ThenByDescending(n => n.LastModifiedAt ?? n.CreatedAt)
                    .First();
            }
        }

        var tenantWide = active.Where(n => n.ServiceId == null).ToList();
        var pool = tenantWide.Count > 0 ? tenantWide : active;

        return pool
            .OrderByDescending(IsExplicitDefault)
            .ThenByDescending(n => n.LastModifiedAt ?? n.CreatedAt)
            .FirstOrDefault();
    }
}
