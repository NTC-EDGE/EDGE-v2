using System;
using MediatR;
using EDGE.Application.Common.Models;
using EDGE.Application.Reports.DTOs;

namespace EDGE.Application.Reports.Queries.GenerateStatutoryReportExcel;

public sealed record GenerateStatutoryReportExcelQuery(
    string? Code,
    Guid? TenantId,
    string? Period,
    DateTime? StartDate,
    DateTime? EndDate,
    string? SecondaryFilter = null,
    string? FieldOffices = null
) : IRequest<ApiResponse<StatutoryReportExcelResult>>;
