using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Reports.DTOs;

namespace EDGE.Application.Common.Interfaces;

public interface IOfficerProcessingReportRepository
{
    Task<StaffProcessingReportDto> GetStaffProcessingReportAsync(
        Guid tenantId,
        DateTime startUtc,
        DateTime endUtc,
        IReadOnlyList<string>? fieldOffices = null,
        string? roleFilter = null,
        Guid? officerUserId = null,
        string? officerNameFilter = null,
        bool includeDetails = false,
        CancellationToken cancellationToken = default);
}
