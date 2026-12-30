using System;
using EDGE.Domain.Common;

namespace EDGE.Domain.Entities;

public class ServiceNote : AuditableEntity
{
    public string? Title { get; set; }
    public string Notes { get; set; } = string.Empty;
    public bool IsDefault { get; set; }

    public Guid? TenantId { get; set; }
    public virtual Tenant? Tenant { get; set; }

    public Guid ServiceId { get; set; }
    public virtual Service? Service { get; set; }

    public Guid? ServiceVariantId { get; set; }
    public virtual ServiceVariant? ServiceVariant { get; set; }
}
