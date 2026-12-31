using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Reports.DTOs;

namespace EDGE.Application.Common.Interfaces;

public interface ISoaOpReportRepository
{
    Task<SoaReportDto> GetSoaReportAsync(
        Guid tenantId,
        DateTime? startDateUtc = null,
        DateTime? endDateUtc = null,
        IReadOnlyCollection<string>? fieldOffices = null,
        string? soaStatus = null,
        string? filingIntent = null,
        string? serviceName = null,
        CancellationToken cancellationToken = default);

    Task<OpReportDto> GetOpReportAsync(
        Guid tenantId,
        DateTime? startDateUtc = null,
        DateTime? endDateUtc = null,
        IReadOnlyCollection<string>? fieldOffices = null,
        string? opStatus = null,
        string? paymentMethod = null,
        string? serviceName = null,
        CancellationToken cancellationToken = default);

    Task<(int SoaCount, decimal SoaTotal, int OpCount, decimal OpTotalDue, decimal OpTotalPaid)> GetPeriodBillingCountsAsync(
        Guid tenantId,
        DateTime? startDateUtc = null,
        DateTime? endDateUtc = null,
        IReadOnlyCollection<string>? fieldOffices = null,
        CancellationToken cancellationToken = default);
}
