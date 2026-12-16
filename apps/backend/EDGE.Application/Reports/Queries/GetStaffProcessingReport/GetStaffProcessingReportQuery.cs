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

namespace EDGE.Application.Reports.Queries.GetStaffProcessingReport;

public sealed record GetStaffProcessingReportQuery(
    Guid? TenantId = null,
    DateTime? StartDate = null,
    DateTime? EndDate = null,
    string? FieldOffices = null,
    string? RoleFilter = null,
    Guid? OfficerUserId = null,
    string? OfficerName = null,
    bool IncludeDetails = false) : IRequest<ApiResponse<StaffProcessingReportDto>>;

public sealed class GetStaffProcessingReportQueryValidator : AbstractValidator<GetStaffProcessingReportQuery>
{
    public GetStaffProcessingReportQueryValidator()
    {
        When(x => x.StartDate.HasValue && x.EndDate.HasValue, () =>
        {
            RuleFor(x => x.EndDate!.Value)
                .GreaterThanOrEqualTo(x => x.StartDate!.Value)
                .WithMessage("EndDate must be on or after StartDate.");
        });

        RuleFor(x => x.RoleFilter)
            .MaximumLength(100)
            .When(x => !string.IsNullOrWhiteSpace(x.RoleFilter));

        RuleFor(x => x.OfficerName)
            .MaximumLength(200)
            .When(x => !string.IsNullOrWhiteSpace(x.OfficerName));
    }
}

public sealed class GetStaffProcessingReportQueryHandler
    : IRequestHandler<GetStaffProcessingReportQuery, ApiResponse<StaffProcessingReportDto>>
{
    private readonly IOfficerProcessingReportRepository _repository;
    private readonly ITenantContextService _tenantContextService;
    private readonly ITenantDataVisibilityService? _tenantDataVisibilityService;

    public GetStaffProcessingReportQueryHandler(
        IOfficerProcessingReportRepository repository,
        ITenantContextService tenantContextService,
        ITenantDataVisibilityService? tenantDataVisibilityService = null)
    {
        _repository = repository;
        _tenantContextService = tenantContextService;
        _tenantDataVisibilityService = tenantDataVisibilityService;
    }

    public async Task<ApiResponse<StaffProcessingReportDto>> Handle(
        GetStaffProcessingReportQuery request,
        CancellationToken cancellationToken)
    {
        var resolvedTenantId = request.TenantId ?? _tenantContextService.TenantId;
        if (!resolvedTenantId.HasValue || resolvedTenantId.Value == Guid.Empty)
        {
            return ApiResponse<StaffProcessingReportDto>.Fail("A valid regional office (TenantId) is required.");
        }

        var isSuperAdmin = await _tenantContextService.IsCurrentUserSuperAdminAsync(cancellationToken);
        if (!isSuperAdmin)
        {
            var isMember = await _tenantContextService.IsUserActiveMemberAsync(resolvedTenantId.Value, cancellationToken);
            if (!isMember)
            {
                return ApiResponse<StaffProcessingReportDto>.Fail("403 Forbidden: You do not have access to reports for this regional office.");
            }
        }
        else if (_tenantDataVisibilityService != null &&
                 !await _tenantDataVisibilityService.CanCurrentUserViewTenantOperationalDataAsync(resolvedTenantId.Value, cancellationToken))
        {
            return ApiResponse<StaffProcessingReportDto>.Fail("403 Forbidden: This regional office has restricted System Admin access to its operational report data.");
        }

        var nowUtc = DateTime.UtcNow;
        var startUtc = request.StartDate.HasValue
            ? DateTime.SpecifyKind(request.StartDate.Value.Date, DateTimeKind.Utc)
            : new DateTime(nowUtc.Year, nowUtc.Month, 1, 0, 0, 0, DateTimeKind.Utc);
        var endUtc = request.EndDate.HasValue
            ? DateTime.SpecifyKind(request.EndDate.Value.Date.AddDays(1).AddTicks(-1), DateTimeKind.Utc)
            : DateTime.SpecifyKind(nowUtc.Date.AddDays(1).AddTicks(-1), DateTimeKind.Utc);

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

        var report = await _repository.GetStaffProcessingReportAsync(
            resolvedTenantId.Value,
            startUtc,
            endUtc,
            parsedOffices,
            request.RoleFilter,
            request.OfficerUserId,
            request.OfficerName,
            request.IncludeDetails,
            cancellationToken);

        return ApiResponse<StaffProcessingReportDto>.Success(report, "Staff processing report generated successfully.");
    }
}
