using System;

namespace EDGE.Application.ServiceNotes.DTOs;

public class ServiceNoteDto
{
    public Guid Id { get; set; }
    public string? Title { get; set; }
    public string Notes { get; set; } = string.Empty;
    public bool IsDefault { get; set; }
    public Guid? TenantId { get; set; }
    public string? TenantName { get; set; }
    public Guid ServiceId { get; set; }
    public Guid? ServiceVariantId { get; set; }
    public string? ServiceName { get; set; }
    public string? ServiceVariantName { get; set; }
    public DateTime CreatedAt { get; set; }
    public string? CreatedBy { get; set; }
    public DateTime? LastModifiedAt { get; set; }
    public string? LastModifiedBy { get; set; }
}
