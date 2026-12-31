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

namespace EDGE.Application.Reports.Queries.GetExpiringAuthorizationsReport;

public sealed record GetExpiringAuthorizationsReportQuery(
    Guid? TenantId = null,
    string? ExpiryStatus = null,
    DateTime? StartDate = null,
    DateTime? EndDate = null,
    string? FieldOffices = null,
    string? DocumentType = null,
    string? ServiceName = null,
    string? RenewalStatus = null) : IRequest<ApiResponse<ExpiringAuthorizationsReportDto>>;

public sealed class GetExpiringAuthorizationsReportQueryValidator : AbstractValidator<GetExpiringAuthorizationsReportQuery>
{
    private static readonly string[] AllowedExpiryStatuses =
        { "all", "expired", "expiring-30", "expiring-60", "expiring-90", "custom" };

    private static readonly string[] AllowedRenewalStatuses =
        { "unrenewed", "in-progress", "renewed", "all" };

    public GetExpiringAuthorizationsReportQueryValidator()
    {
        When(x => x.StartDate.HasValue && x.EndDate.HasValue, () =>
        {
            RuleFor(x => x.EndDate!.Value)
                .GreaterThanOrEqualTo(x => x.StartDate!.Value)
                .WithMessage("EndDate must be on or after StartDate.");
        });

        RuleFor(x => x.ExpiryStatus)
            .Must(s => string.IsNullOrWhiteSpace(s) || AllowedExpiryStatuses.Contains(s.Trim().ToLowerInvariant()))
            .WithMessage("ExpiryStatus must be one of: all, expired, expiring-30, expiring-60, expiring-90, custom.");

        RuleFor(x => x.RenewalStatus)
            .Must(s => string.IsNullOrWhiteSpace(s) || AllowedRenewalStatuses.Contains(s.Trim().ToLowerInvariant()))
            .WithMessage("RenewalStatus must be one of: unrenewed, in-progress, renewed, all.");

        RuleFor(x => x.DocumentType)
            .MaximumLength(100)
            .When(x => !string.IsNullOrWhiteSpace(x.DocumentType));

        RuleFor(x => x.ServiceName)
            .MaximumLength(200)
            .When(x => !string.IsNullOrWhiteSpace(x.ServiceName));
    }
}

public sealed class GetExpiringAuthorizationsReportQueryHandler
    : IRequestHandler<GetExpiringAuthorizationsReportQuery, ApiResponse<ExpiringAuthorizationsReportDto>>
{
    private readonly IExpiringAuthorizationsReportRepository _repository;
    private readonly ITenantContextService _tenantContextService;
    private readonly ITenantDataVisibilityService? _tenantDataVisibilityService;

    public GetExpiringAuthorizationsReportQueryHandler(
        IExpiringAuthorizationsReportRepository repository,
        ITenantContextService tenantContextService,
        ITenantDataVisibilityService? tenantDataVisibilityService = null)
    {
        _repository = repository;
        _tenantContextService = tenantContextService;
        _tenantDataVisibilityService = tenantDataVisibilityService;
    }

    public async Task<ApiResponse<ExpiringAuthorizationsReportDto>> Handle(
        GetExpiringAuthorizationsReportQuery request,
        CancellationToken cancellationToken)
    {
        var resolvedTenantId = request.TenantId ?? _tenantContextService.TenantId;
        if (!resolvedTenantId.HasValue || resolvedTenantId.Value == Guid.Empty)
        {
            return ApiResponse<ExpiringAuthorizationsReportDto>.Fail("A valid regional office (TenantId) is required.");
        }

        var isSuperAdmin = await _tenantContextService.IsCurrentUserSuperAdminAsync(cancellationToken);
        if (!isSuperAdmin)
        {
            var isMember = await _tenantContextService.IsUserActiveMemberAsync(resolvedTenantId.Value, cancellationToken);
            if (!isMember)
            {
                return ApiResponse<ExpiringAuthorizationsReportDto>.Fail("403 Forbidden: You do not have access to reports for this regional office.");
            }
        }
        else if (_tenantDataVisibilityService != null &&
                 !await _tenantDataVisibilityService.CanCurrentUserViewTenantOperationalDataAsync(resolvedTenantId.Value, cancellationToken))
        {
            return ApiResponse<ExpiringAuthorizationsReportDto>.Fail("403 Forbidden: This regional office has restricted System Admin access to its operational report data.");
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

        var report = await _repository.GetExpiringAuthorizationsReportAsync(
            tenantId: resolvedTenantId.Value,
            expiryStatus: request.ExpiryStatus ?? "all",
            startDateUtc: startUtc,
            endDateUtc: endUtc,
            fieldOffices: parsedOffices,
            documentType: request.DocumentType,
            serviceName: request.ServiceName,
            renewalStatus: request.RenewalStatus ?? "unrenewed",
            cancellationToken: cancellationToken);

        return ApiResponse<ExpiringAuthorizationsReportDto>.Success(
            report,
            "Expired and expiring authorizations report generated successfully.");
    }
}
