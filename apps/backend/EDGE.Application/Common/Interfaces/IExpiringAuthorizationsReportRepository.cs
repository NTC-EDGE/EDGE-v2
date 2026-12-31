using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Reports.DTOs;

namespace EDGE.Application.Common.Interfaces;

public interface IExpiringAuthorizationsReportRepository
{
    Task<ExpiringAuthorizationsReportDto> GetExpiringAuthorizationsReportAsync(
        Guid tenantId,
        string expiryStatus = "all",
        DateTime? startDateUtc = null,
        DateTime? endDateUtc = null,
        IReadOnlyCollection<string>? fieldOffices = null,
        string? documentType = null,
        string? serviceName = null,
        string renewalStatus = "unrenewed",
        CancellationToken cancellationToken = default);
}
