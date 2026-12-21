using System;
using System.Collections.Generic;

namespace EDGE.Application.Reports.DTOs;

public sealed record ExpiringAuthorizationGroupSummaryDto(
    string DocumentType,
    string ServiceName,
    string ServiceCategory,
    int ExpiredCount,
    int Expiring30Count,
    int Expiring60Count,
    int Expiring90Count,
    int RenewalInProgressCount,
    int TotalCount
);

public sealed record ExpiringAuthorizationItemDto(
    Guid IssuedDocumentId,
    Guid ApplicationId,
    string ApplicationNumber,
    string ReferenceNumber,
    string DocumentType,
    string LicenseNumber,
    string FormNumber,
    string CallSign,
    string ServiceName,
    string ServiceCategory,
    string GranteeName,
    string ContactEmail,
    string ContactNumber,
    string FieldOfficeName,
    DateTime IssueDate,
    DateTime ExpiryDate,
    int DaysUntilExpiry,
    string ExpiryBucket,
    string RenewalStatus,
    string? ActiveRenewalReferenceNumber
);

public sealed record ExpiringAuthorizationsReportDto(
    string TenantDisplayName,
    DateTime AsOfDate,
    DateTime? StartDate,
    DateTime? EndDate,
    string ExpiryStatusFilter,
    string RenewalStatusFilter,
    int TotalMonitoredCount,
    int ExpiredUnrenewedCount,
    int ExpiringWithin30DaysCount,
    int ExpiringWithin60DaysCount,
    int ExpiringWithin90DaysCount,
    int RenewalInProgressCount,
    int RenewedCount,
    List<ExpiringAuthorizationGroupSummaryDto> SummaryByApplication,
    List<ExpiringAuthorizationItemDto> Items,
    List<string> AvailableDocumentTypes,
    List<string> AvailableServices
);
