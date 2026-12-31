using EDGE.Application.Common.Interfaces;
using EDGE.Application.Reports.DTOs;
using EDGE.Infrastructure.Printing.Models;

namespace EDGE.Infrastructure.Printing.Services;

public sealed class StatutoryReportPdfGenerator : IStatutoryReportPdfGenerator
{
    private readonly IFormPrintingService _printingService;

    public StatutoryReportPdfGenerator(IFormPrintingService printingService)
    {
        _printingService = printingService;
    }

    public byte[] GeneratePdf(StatutoryReportDocumentData data)
    {
        var model = new StatutoryReportModel
        {
            Code = data.Code,
            Format = data.Format,
            Title = data.Title,
            Agency = data.Agency,
            Frequency = data.Frequency,
            LegalBasis = data.LegalBasis,
            TenantName = data.TenantName,
            Period = data.Period,
            StartDate = data.StartDate,
            EndDate = data.EndDate,
            GeneratedBy = data.GeneratedBy,
            GeneratedByTitle = data.GeneratedByTitle,
            GeneratedAt = data.GeneratedAt,
            FundCluster = data.FundCluster,
            ResponsibilityCenterCode = data.ResponsibilityCenterCode,
            MfoPapCode = data.MfoPapCode,
            RegionalOfficeAddress = data.RegionalOfficeAddress,
            Signatories = data.Signatories,
            SecondaryFilter = data.SecondaryFilter,
            ServiceTypeFilter = data.ServiceTypeFilter,
            RoleFilter = data.RoleFilter,
            FieldOfficeFilter = data.FieldOfficeFilter,
            Applications = data.Applications,
            Transactions = data.Transactions,
            PaidTransactions = data.PaidTransactions,
            OfficialReceipts = data.OfficialReceipts,
            CancelledOfficialReceipts = data.CancelledOfficialReceipts,
            OrBooklets = data.OrBooklets,
            YtdPaidTransactions = data.YtdPaidTransactions,
            YtdOfficialReceipts = data.YtdOfficialReceipts,
            BankDeposits = data.BankDeposits,
            FeedbackCount = data.FeedbackCount,
            AverageCsat = data.AverageCsat,
            ArtaCsmData = data.ArtaCsmData,
            UacsCatalog = data.UacsCatalog,
            StaffProcessingReport = data.StaffProcessingReport,
            ExpiringAuthorizationsReport = data.ExpiringAuthorizationsReport,
            ExpiryStatusFilter = data.ExpiryStatusFilter,
            DocumentTypeFilter = data.DocumentTypeFilter,
            RenewalStatusFilter = data.RenewalStatusFilter,
            SoaReport = data.SoaReport,
            OpReport = data.OpReport,
            BillingStatusFilter = data.BillingStatusFilter,
            FilingIntentFilter = data.FilingIntentFilter,
            PaymentMethodFilter = data.PaymentMethodFilter
        };

        return _printingService.PrintStatutoryReport(model);
    }
}
