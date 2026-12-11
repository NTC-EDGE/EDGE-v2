namespace EDGE.Application.Tenants.DTOs;

public class TenantDto
{
    public Guid Id { get; set; }
    public string Name { get; set; } = string.Empty;
    public string Code { get; set; } = string.Empty;
    public string? Description { get; set; }
    public bool IsActive { get; set; }
    public Guid RegionId { get; set; }
    public DateTime CreatedAt { get; set; }
    public string? CreatedBy { get; set; }
    public DateTime? LastModifiedAt { get; set; }
    public string? LastModifiedBy { get; set; }
    public int TenantMembersTotal { get; set; }
    public int ClientTotal { get; set; }
    public int FieldOfficesCount { get; set; }
    public bool AllowSystemAdminDataVisibility { get; set; } = true;
}
