using System;
using EDGE.Domain.Common;

namespace EDGE.Domain.Entities;

public class SupportTicket : AuditableEntity
{
    public string TicketNumber { get; set; } = string.Empty;
    public Guid UserId { get; set; }
    public Guid? TenantId { get; set; }
    public string ReporterName { get; set; } = string.Empty;
    public string ReporterEmail { get; set; } = string.Empty;
    public string? ReporterRole { get; set; }
    public string Category { get; set; } = "General Troubleshooting";
    public string Priority { get; set; } = "Medium";
    public string? AffectedModule { get; set; }
    public string Subject { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public string Status { get; set; } = "Open"; // "Open", "In Progress", "Resolved", "Closed"
    public string? ResolutionNotes { get; set; }
    public Guid? ResolvedByUserId { get; set; }
    public DateTime? ResolvedAt { get; set; }

    public User? User { get; set; }
    public Tenant? Tenant { get; set; }
}
