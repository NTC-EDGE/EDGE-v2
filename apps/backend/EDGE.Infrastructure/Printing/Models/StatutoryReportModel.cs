using System;
using System.Collections.Generic;
using EDGE.Application.Applications.Dtos;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Reports.DTOs;
using EDGE.Application.Reports.Helpers;
using EDGE.Application.Tenants.DTOs;
using EDGE.Domain.Entities;

namespace EDGE.Infrastructure.Printing.Models;

public class StatutoryReportModel
{
    public string Code { get; set; } = "NTC-MIS-OPS";
    public string Format { get; set; } = "standard";
    public string Title { get; set; } = "Monthly Regional Operational & MIS Accomplishment Report";
    public string Agency { get; set; } = "NTC Central Office (MIS / Planning)";
    public string Frequency { get; set; } = "Monthly";
    public string LegalBasis { get; set; } = "EO 546 / NTC Citizens Charter & ARTA RA 11032";
    public string TenantName { get; set; } = string.Empty;
    public string Period { get; set; } = string.Empty;
    public string StartDate { get; set; } = string.Empty;
    public string EndDate { get; set; } = string.Empty;
    public string GeneratedBy { get; set; } = string.Empty;
    public string GeneratedByTitle { get; set; } = string.Empty;
    public DateTime GeneratedAt { get; set; } = DateTime.UtcNow;
    public string FundCluster { get; set; } = string.Empty;
    public string ResponsibilityCenterCode { get; set; } = string.Empty;
    public string MfoPapCode { get; set; } = string.Empty;
    public string RegionalOfficeAddress { get; set; } = string.Empty;
    public ReportSignatoriesDto Signatories { get; set; } = new();
    public string? SecondaryFilter { get; set; }
    public string? ServiceTypeFilter { get; set; }
    public string? RoleFilter { get; set; }
    public string? FieldOfficeFilter { get; set; }
    public IReadOnlyList<ApplicationSummaryDto> Applications { get; set; } = Array.Empty<ApplicationSummaryDto>();
    public IReadOnlyList<TenantTransactionDto> Transactions { get; set; } = Array.Empty<TenantTransactionDto>();
    public IReadOnlyList<TenantTransactionDto> PaidTransactions { get; set; } = Array.Empty<TenantTransactionDto>();
    public IReadOnlyList<OfficialReceipt> OfficialReceipts { get; set; } = Array.Empty<OfficialReceipt>();
    public IReadOnlyList<OfficialReceipt> CancelledOfficialReceipts { get; set; } = Array.Empty<OfficialReceipt>();
    public IReadOnlyList<OrBooklet> OrBooklets { get; set; } = Array.Empty<OrBooklet>();
    public IReadOnlyList<TenantTransactionDto> YtdPaidTransactions { get; set; } = Array.Empty<TenantTransactionDto>();
    public IReadOnlyList<OfficialReceipt> YtdOfficialReceipts { get; set; } = Array.Empty<OfficialReceipt>();
    public IReadOnlyList<BankDeposit> BankDeposits { get; set; } = Array.Empty<BankDeposit>();
    public int FeedbackCount { get; set; }
    public double AverageCsat { get; set; } = 5.0;
    public ArtaCsmReportData? ArtaCsmData { get; set; }
    public UacsCatalogSnapshot? UacsCatalog { get; set; }
    public StaffProcessingReportDto? StaffProcessingReport { get; set; }
    public ExpiringAuthorizationsReportDto? ExpiringAuthorizationsReport { get; set; }
    public string? ExpiryStatusFilter { get; set; }
    public string? DocumentTypeFilter { get; set; }
    public string? RenewalStatusFilter { get; set; }
    public SoaReportDto? SoaReport { get; set; }
    public OpReportDto? OpReport { get; set; }
    public string? BillingStatusFilter { get; set; }
    public string? FilingIntentFilter { get; set; }
    public string? PaymentMethodFilter { get; set; }
}
