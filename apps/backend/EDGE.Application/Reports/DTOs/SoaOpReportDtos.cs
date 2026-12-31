using System;
using System.Collections.Generic;

namespace EDGE.Application.Reports.DTOs;

public sealed class BillingStatusBreakdownDto
{
    public string Status { get; init; } = string.Empty;
    public int Count { get; init; }
    public decimal TotalAmount { get; init; }
    public decimal CollectedAmount { get; init; }
}

public sealed class BillingGroupBreakdownDto
{
    public string GroupName { get; init; } = string.Empty;
    public int Count { get; init; }
    public decimal TotalAmount { get; init; }
    public decimal CollectedAmount { get; init; }
    public decimal BalanceAmount { get; init; }
}

public sealed class SoaReportItemDto
{
    public Guid SoaId { get; init; }
    public Guid ApplicationId { get; init; }
    public string SoaNumber { get; init; } = string.Empty;
    public string ReferenceNumber { get; init; } = string.Empty;
    public string PayorName { get; init; } = string.Empty;
    public string IssuedToType { get; init; } = string.Empty;
    public string ServiceName { get; init; } = string.Empty;
    public string FieldOfficeName { get; init; } = string.Empty;
    public string FilingIntent { get; init; } = "Regular";
    public string Status { get; init; } = string.Empty;
    public DateTime CreatedAt { get; init; }
    public DateTime DueDate { get; init; }
    public DateTime? ApprovedAt { get; init; }
    public string PreparedByName { get; init; } = string.Empty;
    public string ApprovedByName { get; init; } = string.Empty;
    public string? LinkedOpNumber { get; init; }
    public string? LinkedOpStatus { get; init; }
    public int LineItemCount { get; init; }
    public decimal TotalAmount { get; init; }
    public string? Remarks { get; init; }
}

public sealed class SoaReportDto
{
    public string TenantDisplayName { get; init; } = string.Empty;
    public DateTime? StartDate { get; init; }
    public DateTime? EndDate { get; init; }
    public string StatusFilter { get; init; } = "all";
    public string FilingIntentFilter { get; init; } = "all";
    public string? ServiceFilter { get; init; }
    public int TotalSoaCount { get; init; }
    public decimal TotalAssessedAmount { get; init; }
    public int ApprovedCount { get; init; }
    public decimal ApprovedAmount { get; init; }
    public int ForOpCount { get; init; }
    public decimal ForOpAmount { get; init; }
    public int PendingCount { get; init; }
    public decimal PendingAmount { get; init; }
    public int ReturnedCount { get; init; }
    public decimal ReturnedAmount { get; init; }
    public int RegularCount { get; init; }
    public int AssessmentOnlyCount { get; init; }
    public IReadOnlyList<BillingStatusBreakdownDto> StatusBreakdown { get; init; } = Array.Empty<BillingStatusBreakdownDto>();
    public IReadOnlyList<BillingGroupBreakdownDto> ServiceBreakdown { get; init; } = Array.Empty<BillingGroupBreakdownDto>();
    public IReadOnlyList<SoaReportItemDto> Items { get; init; } = Array.Empty<SoaReportItemDto>();
    public IReadOnlyList<string> AvailableServices { get; init; } = Array.Empty<string>();
}

public sealed class OpReportItemDto
{
    public Guid OpId { get; init; }
    public Guid ApplicationId { get; init; }
    public Guid StatementOfAccountId { get; init; }
    public string OpNumber { get; init; } = string.Empty;
    public string SoaNumber { get; init; } = string.Empty;
    public string ReferenceNumber { get; init; } = string.Empty;
    public string PayorName { get; init; } = string.Empty;
    public string ServiceName { get; init; } = string.Empty;
    public string FieldOfficeName { get; init; } = string.Empty;
    public string Status { get; init; } = string.Empty;
    public string PaymentMethod { get; init; } = "Unpaid";
    public string? OfficialReceiptNumber { get; init; }
    public string? CheckNumber { get; init; }
    public string? CheckBank { get; init; }
    public DateTime CreatedAt { get; init; }
    public DateTime? PaidAt { get; init; }
    public string VerifiedByCashierName { get; init; } = string.Empty;
    public decimal AmountDue { get; init; }
    public decimal AmountReceived { get; init; }
    public decimal Balance { get; init; }
    public string? Remarks { get; init; }
}

public sealed class OpReportDto
{
    public string TenantDisplayName { get; init; } = string.Empty;
    public DateTime? StartDate { get; init; }
    public DateTime? EndDate { get; init; }
    public string StatusFilter { get; init; } = "all";
    public string PaymentMethodFilter { get; init; } = "all";
    public string? ServiceFilter { get; init; }
    public int TotalOpCount { get; init; }
    public decimal TotalAmountDue { get; init; }
    public decimal TotalAmountReceived { get; init; }
    public decimal TotalOutstandingBalance { get; init; }
    public double CollectionRatePercent { get; init; }
    public int BilledCount { get; init; }
    public decimal BilledAmount { get; init; }
    public int ProcessingCount { get; init; }
    public decimal ProcessingAmount { get; init; }
    public int PaidCount { get; init; }
    public decimal PaidAmount { get; init; }
    public int ReturnedCount { get; init; }
    public decimal ReturnedAmount { get; init; }
    public IReadOnlyList<BillingStatusBreakdownDto> StatusBreakdown { get; init; } = Array.Empty<BillingStatusBreakdownDto>();
    public IReadOnlyList<BillingGroupBreakdownDto> PaymentMethodBreakdown { get; init; } = Array.Empty<BillingGroupBreakdownDto>();
    public IReadOnlyList<BillingGroupBreakdownDto> ServiceBreakdown { get; init; } = Array.Empty<BillingGroupBreakdownDto>();
    public IReadOnlyList<OpReportItemDto> Items { get; init; } = Array.Empty<OpReportItemDto>();
    public IReadOnlyList<string> AvailableServices { get; init; } = Array.Empty<string>();
    public IReadOnlyList<string> AvailablePaymentMethods { get; init; } = Array.Empty<string>();
}
