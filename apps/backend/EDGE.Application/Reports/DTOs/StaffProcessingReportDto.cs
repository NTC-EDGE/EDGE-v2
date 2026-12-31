using System;
using System.Collections.Generic;

namespace EDGE.Application.Reports.DTOs;

public class StaffProcessingReportDto
{
    public string TenantDisplayName { get; set; } = string.Empty;
    public DateTime StartDate { get; set; }
    public DateTime EndDate { get; set; }
    public int TotalDistinctApplications { get; set; }
    public int TotalOfficersActive { get; set; }
    public int TotalActions { get; set; }
    public decimal TotalAmountCollected { get; set; }
    public List<OfficerProcessingSummaryItemDto> Officers { get; set; } = new();
    public List<OfficerProcessingDetailItemDto> Details { get; set; } = new();
    public List<string> AvailableRoles { get; set; } = new();
    public List<StaffOfficerOptionDto> AvailableOfficers { get; set; } = new();
}

public class OfficerProcessingSummaryItemDto
{
    public Guid? UserId { get; set; }
    public string OfficerName { get; set; } = string.Empty;
    public string RoleName { get; set; } = string.Empty;
    public string Position { get; set; } = string.Empty;
    public string FieldOfficeName { get; set; } = string.Empty;
    public int EvaluatedCount { get; set; }
    public int EndorsedCount { get; set; }
    public int SoaApprovedCount { get; set; }
    public int PaymentsVerifiedCount { get; set; }
    public int IssuanceApprovedCount { get; set; }
    public int IssuedReleasedCount { get; set; }
    public int ReturnedCount { get; set; }
    public int UniqueApplicationsCount { get; set; }
    public int TotalActionsCount { get; set; }
    public decimal TotalAmountCollected { get; set; }
}

public class OfficerProcessingDetailItemDto
{
    public Guid ApplicationId { get; set; }
    public string ApplicationNumber { get; set; } = string.Empty;
    public string ReferenceNumber { get; set; } = string.Empty;
    public string ServiceName { get; set; } = string.Empty;
    public string ApplicantName { get; set; } = string.Empty;
    public string FieldOfficeName { get; set; } = string.Empty;
    public Guid? OfficerUserId { get; set; }
    public string OfficerName { get; set; } = string.Empty;
    public string RoleName { get; set; } = string.Empty;
    public string Stage { get; set; } = string.Empty;
    public string Action { get; set; } = string.Empty;
    public DateTime Timestamp { get; set; }
    public string CurrentStatus { get; set; } = string.Empty;
    public decimal Amount { get; set; }
}

public class StaffOfficerOptionDto
{
    public Guid? UserId { get; set; }
    public string FullName { get; set; } = string.Empty;
    public string RoleName { get; set; } = string.Empty;
    public string FieldOfficeName { get; set; } = string.Empty;
}
