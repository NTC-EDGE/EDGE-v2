using System;

namespace EDGE.Application.Announcements.DTOs;

public class SystemAnnouncementDto
{
    public Guid Id { get; set; }
    public string Title { get; set; } = string.Empty;
    public string Message { get; set; } = string.Empty;
    public string Type { get; set; } = "Info";
    public bool IsActive { get; set; }
    public DateTime? StartDate { get; set; }
    public DateTime? EndDate { get; set; }
    public string TargetAudience { get; set; } = "All";
    public string Scope { get; set; } = "SystemWide";
    public Guid? TenantId { get; set; }
    public string? TenantName { get; set; }
    public string? TenantCode { get; set; }
    public string? CreatedBy { get; set; }
    public bool CreatedBySystemAdmin { get; set; }
    public bool CanManage { get; set; }
    public DateTime CreatedAt { get; set; }
}
