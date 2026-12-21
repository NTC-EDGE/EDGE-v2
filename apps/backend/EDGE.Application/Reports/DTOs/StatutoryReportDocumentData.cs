using System;
using System.Collections.Generic;
using EDGE.Application.Applications.Dtos;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Reports.Helpers;
using EDGE.Application.Tenants.DTOs;
using EDGE.Domain.Entities;

namespace EDGE.Application.Reports.DTOs;

/// <summary>
/// Application-layer data contract passed to <see cref="IStatutoryReportPdfGenerator"/>
/// so the Application layer stays decoupled from QuestPDF / Infrastructure printing models.
/// </summary>
public sealed class StatutoryReportDocumentData
{
    public string Code { get; init; } = string.Empty;
    public string Format { get; init; } = "standard";
    public string Title { get; init; } = string.Empty;
    public string Agency { get; init; } = string.Empty;
    public string Frequency { get; init; } = string.Empty;
    public string LegalBasis { get; init; } = string.Empty;
    public string TenantName { get; init; } = string.Empty;
    public string Period { get; init; } = string.Empty;
    public string StartDate { get; init; } = string.Empty;
    public string EndDate { get; init; } = string.Empty;
    public string GeneratedBy { get; init; } = string.Empty;
    public string GeneratedByTitle { get; init; } = string.Empty;
    public DateTime GeneratedAt { get; init; } = DateTime.UtcNow;
    public string FundCluster { get; init; } = string.Empty;
    public string ResponsibilityCenterCode { get; init; } = string.Empty;
    public string MfoPapCode { get; init; } = string.Empty;
    public string RegionalOfficeAddress { get; init; } = string.Empty;
    public ReportSignatoriesDto Signatories { get; init; } = new();
    public string? SecondaryFilter { get; init; }
    public string? ServiceTypeFilter { get; init; }
    public string? RoleFilter { get; init; }
    public string? FieldOfficeFilter { get; init; }
    public IReadOnlyList<ApplicationSummaryDto> Applications { get; init; } = Array.Empty<ApplicationSummaryDto>();
    public IReadOnlyList<TenantTransactionDto> Transactions { get; init; } = Array.Empty<TenantTransactionDto>();
    public IReadOnlyList<TenantTransactionDto> PaidTransactions { get; init; } = Array.Empty<TenantTransactionDto>();
    public IReadOnlyList<OfficialReceipt> OfficialReceipts { get; init; } = Array.Empty<OfficialReceipt>();
    public IReadOnlyList<OfficialReceipt> CancelledOfficialReceipts { get; init; } = Array.Empty<OfficialReceipt>();
    public IReadOnlyList<OrBooklet> OrBooklets { get; init; } = Array.Empty<OrBooklet>();
    public IReadOnlyList<TenantTransactionDto> YtdPaidTransactions { get; init; } = Array.Empty<TenantTransactionDto>();
    public IReadOnlyList<OfficialReceipt> YtdOfficialReceipts { get; init; } = Array.Empty<OfficialReceipt>();
    public IReadOnlyList<BankDeposit> BankDeposits { get; init; } = Array.Empty<BankDeposit>();
    public int FeedbackCount { get; init; }
    public double AverageCsat { get; init; } = 5.0;
    public ArtaCsmReportData? ArtaCsmData { get; init; }
    public UacsCatalogSnapshot? UacsCatalog { get; init; }
    public StaffProcessingReportDto? StaffProcessingReport { get; init; }
    public ExpiringAuthorizationsReportDto? ExpiringAuthorizationsReport { get; init; }
    public string? ExpiryStatusFilter { get; init; }
    public string? DocumentTypeFilter { get; init; }
    public string? RenewalStatusFilter { get; init; }
    public SoaReportDto? SoaReport { get; init; }
    public OpReportDto? OpReport { get; init; }
    public string? BillingStatusFilter { get; init; }
    public string? FilingIntentFilter { get; init; }
    public string? PaymentMethodFilter { get; init; }
}

public sealed record StatutoryReportPdfResult(
    byte[] PdfBytes,
    string FileName);

public sealed record StatutoryReportExcelResult(
    byte[] ExcelBytes,
    string FileName);
