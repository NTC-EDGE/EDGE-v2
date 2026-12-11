using System;
using EDGE.Domain.Entities;

namespace EDGE.Application.SupportTickets.DTOs;

public class SupportTicketDto
{
    public Guid Id { get; set; }
    public string TicketNumber { get; set; } = string.Empty;
    public Guid UserId { get; set; }
    public Guid? TenantId { get; set; }
    public string? TenantName { get; set; }
    public string? TenantCode { get; set; }
    public string ReporterName { get; set; } = string.Empty;
    public string ReporterEmail { get; set; } = string.Empty;
    public string? ReporterRole { get; set; }
    public string Category { get; set; } = string.Empty;
    public string Priority { get; set; } = string.Empty;
    public string? AffectedModule { get; set; }
    public string Subject { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public string Status { get; set; } = string.Empty;
    public string? ResolutionNotes { get; set; }
    public Guid? ResolvedByUserId { get; set; }
    public DateTime? ResolvedAt { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime LastUpdatedAt { get; set; }

    public static SupportTicketDto FromEntity(SupportTicket ticket, Tenant? tenantOverride = null)
    {
        var tenant = tenantOverride ?? ticket.Tenant;
        return new SupportTicketDto
        {
            Id = ticket.Id,
            TicketNumber = ticket.TicketNumber,
            UserId = ticket.UserId,
            TenantId = ticket.TenantId,
            TenantName = tenant?.Name,
            TenantCode = tenant?.Code,
            ReporterName = ticket.ReporterName,
            ReporterEmail = ticket.ReporterEmail,
            ReporterRole = ticket.ReporterRole,
            Category = ticket.Category,
            Priority = ticket.Priority,
            AffectedModule = ticket.AffectedModule,
            Subject = ticket.Subject,
            Description = ticket.Description,
            Status = ticket.Status,
            ResolutionNotes = ticket.ResolutionNotes,
            ResolvedByUserId = ticket.ResolvedByUserId,
            ResolvedAt = ticket.ResolvedAt,
            CreatedAt = ticket.CreatedAt,
            LastUpdatedAt = ticket.LastModifiedAt ?? ticket.CreatedAt,
        };
    }
}
