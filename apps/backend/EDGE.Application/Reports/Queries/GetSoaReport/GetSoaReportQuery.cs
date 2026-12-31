using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using FluentValidation;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Application.Reports.DTOs;
using EDGE.Domain.Authorization;

namespace EDGE.Application.Reports.Queries.GetSoaReport;

public sealed record GetSoaReportQuery(
    Guid? TenantId = null,
    DateTime? StartDate = null,
    DateTime? EndDate = null,
    string? FieldOffices = null,
    string? SoaStatus = null,
    string? FilingIntent = null,
    string? ServiceName = null) : IRequest<ApiResponse<SoaReportDto>>;

public sealed class GetSoaReportQueryValidator : AbstractValidator<GetSoaReportQuery>
{
    private static readonly string[] AllowedStatuses =
        { "all", "pending", "fororderofpayment", "for-op", "forop", "approved", "returned" };

    private static readonly string[] AllowedIntents =
        { "all", "regular", "assessmentonly", "assessment", "assessment-only" };

    public GetSoaReportQueryValidator()
    {
        When(x => x.StartDate.HasValue && x.EndDate.HasValue, () =>
        {
            RuleFor(x => x.EndDate!.Value)
                .GreaterThanOrEqualTo(x => x.StartDate!.Value)
                .WithMessage("EndDate must be on or after StartDate.");
        });

        RuleFor(x => x.SoaStatus)
            .Must(s => string.IsNullOrWhiteSpace(s) || AllowedStatuses.Contains(s.Trim().ToLowerInvariant()))
            .WithMessage("SoaStatus must be one of: all, pending, fororderofpayment, approved, returned.");

        RuleFor(x => x.FilingIntent)
            .Must(s => string.IsNullOrWhiteSpace(s) || AllowedIntents.Contains(s.Trim().ToLowerInvariant()))
            .WithMessage("FilingIntent must be one of: all, regular, assessmentonly.");

        RuleFor(x => x.ServiceName)
            .MaximumLength(200)
            .When(x => !string.IsNullOrWhiteSpace(x.ServiceName));
    }
}

public sealed class GetSoaReportQueryHandler
    : IRequestHandler<GetSoaReportQuery, ApiResponse<SoaReportDto>>
{
    private readonly ISoaOpReportRepository _repository;
    private readonly ITenantContextService _tenantContextService;
    private readonly ITenantDataVisibilityService? _tenantDataVisibilityService;

    public GetSoaReportQueryHandler(
        ISoaOpReportRepository repository,
        ITenantContextService tenantContextService,
        ITenantDataVisibilityService? tenantDataVisibilityService = null)
    {
        _repository = repository;
        _tenantContextService = tenantContextService;
        _tenantDataVisibilityService = tenantDataVisibilityService;
    }

    public async Task<ApiResponse<SoaReportDto>> Handle(
        GetSoaReportQuery request,
        CancellationToken cancellationToken)
    {
        var resolvedTenantId = request.TenantId ?? _tenantContextService.TenantId;
        if (!resolvedTenantId.HasValue || resolvedTenantId.Value == Guid.Empty)
        {
            return ApiResponse<SoaReportDto>.Fail("A valid regional office (TenantId) is required.");
        }

        var isSuperAdmin = await _tenantContextService.IsCurrentUserSuperAdminAsync(cancellationToken);
        if (!isSuperAdmin)
        {
            var isMember = await _tenantContextService.IsUserActiveMemberAsync(resolvedTenantId.Value, cancellationToken);
            if (!isMember)
            {
                return ApiResponse<SoaReportDto>.Fail("403 Forbidden: You do not have access to reports for this regional office.");
            }
        }
        else if (_tenantDataVisibilityService != null &&
                 !await _tenantDataVisibilityService.CanCurrentUserViewTenantOperationalDataAsync(resolvedTenantId.Value, cancellationToken))
        {
            return ApiResponse<SoaReportDto>.Fail("403 Forbidden: This regional office has restricted System Admin access to its operational report data.");
        }

        DateTime? startUtc = request.StartDate.HasValue
            ? DateTime.SpecifyKind(request.StartDate.Value.Date, DateTimeKind.Utc)
            : null;
        DateTime? endUtc = request.EndDate.HasValue
            ? DateTime.SpecifyKind(request.EndDate.Value.Date.AddDays(1).AddTicks(-1), DateTimeKind.Utc)
            : null;

        List<string>? parsedOffices = null;
        if (!string.IsNullOrWhiteSpace(request.FieldOffices))
        {
            parsedOffices = request.FieldOffices
                .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                .Where(o => !o.Equals("ALL", StringComparison.OrdinalIgnoreCase))
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToList();
            if (parsedOffices.Count == 0) parsedOffices = null;
        }

        var report = await _repository.GetSoaReportAsync(
            tenantId: resolvedTenantId.Value,
            startDateUtc: startUtc,
            endDateUtc: endUtc,
            fieldOffices: parsedOffices,
            soaStatus: request.SoaStatus,
            filingIntent: request.FilingIntent,
            serviceName: request.ServiceName,
            cancellationToken: cancellationToken);

        return ApiResponse<SoaReportDto>.Success(report, "Statement of Account report generated successfully.");
    }
}
