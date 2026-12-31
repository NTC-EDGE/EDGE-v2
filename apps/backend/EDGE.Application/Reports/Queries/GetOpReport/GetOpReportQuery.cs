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

namespace EDGE.Application.Reports.Queries.GetOpReport;

public sealed record GetOpReportQuery(
    Guid? TenantId = null,
    DateTime? StartDate = null,
    DateTime? EndDate = null,
    string? FieldOffices = null,
    string? OpStatus = null,
    string? PaymentMethod = null,
    string? ServiceName = null) : IRequest<ApiResponse<OpReportDto>>;

public sealed class GetOpReportQueryValidator : AbstractValidator<GetOpReportQuery>
{
    private static readonly string[] AllowedStatuses =
        { "all", "billed", "unpaid", "processing", "paid", "returned" };

    private static readonly string[] AllowedMethods =
        { "all", "cash", "check", "online", "unpaid", "none" };

    public GetOpReportQueryValidator()
    {
        When(x => x.StartDate.HasValue && x.EndDate.HasValue, () =>
        {
            RuleFor(x => x.EndDate!.Value)
                .GreaterThanOrEqualTo(x => x.StartDate!.Value)
                .WithMessage("EndDate must be on or after StartDate.");
        });

        RuleFor(x => x.OpStatus)
            .Must(s => string.IsNullOrWhiteSpace(s) || AllowedStatuses.Contains(s.Trim().ToLowerInvariant()))
            .WithMessage("OpStatus must be one of: all, billed, processing, paid, returned.");

        RuleFor(x => x.PaymentMethod)
            .Must(s => string.IsNullOrWhiteSpace(s) || AllowedMethods.Contains(s.Trim().ToLowerInvariant()))
            .WithMessage("PaymentMethod must be one of: all, cash, check, online, unpaid.");

        RuleFor(x => x.ServiceName)
            .MaximumLength(200)
            .When(x => !string.IsNullOrWhiteSpace(x.ServiceName));
    }
}

public sealed class GetOpReportQueryHandler
    : IRequestHandler<GetOpReportQuery, ApiResponse<OpReportDto>>
{
    private readonly ISoaOpReportRepository _repository;
    private readonly ITenantContextService _tenantContextService;
    private readonly ITenantDataVisibilityService? _tenantDataVisibilityService;

    public GetOpReportQueryHandler(
        ISoaOpReportRepository repository,
        ITenantContextService tenantContextService,
        ITenantDataVisibilityService? tenantDataVisibilityService = null)
    {
        _repository = repository;
        _tenantContextService = tenantContextService;
        _tenantDataVisibilityService = tenantDataVisibilityService;
    }

    public async Task<ApiResponse<OpReportDto>> Handle(
        GetOpReportQuery request,
        CancellationToken cancellationToken)
    {
        var resolvedTenantId = request.TenantId ?? _tenantContextService.TenantId;
        if (!resolvedTenantId.HasValue || resolvedTenantId.Value == Guid.Empty)
        {
            return ApiResponse<OpReportDto>.Fail("A valid regional office (TenantId) is required.");
        }

        var isSuperAdmin = await _tenantContextService.IsCurrentUserSuperAdminAsync(cancellationToken);
        if (!isSuperAdmin)
        {
            var isMember = await _tenantContextService.IsUserActiveMemberAsync(resolvedTenantId.Value, cancellationToken);
            if (!isMember)
            {
                return ApiResponse<OpReportDto>.Fail("403 Forbidden: You do not have access to reports for this regional office.");
            }
        }
        else if (_tenantDataVisibilityService != null &&
                 !await _tenantDataVisibilityService.CanCurrentUserViewTenantOperationalDataAsync(resolvedTenantId.Value, cancellationToken))
        {
            return ApiResponse<OpReportDto>.Fail("403 Forbidden: This regional office has restricted System Admin access to its operational report data.");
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

        var report = await _repository.GetOpReportAsync(
            tenantId: resolvedTenantId.Value,
            startDateUtc: startUtc,
            endDateUtc: endUtc,
            fieldOffices: parsedOffices,
            opStatus: request.OpStatus,
            paymentMethod: request.PaymentMethod,
            serviceName: request.ServiceName,
            cancellationToken: cancellationToken);

        return ApiResponse<OpReportDto>.Success(report, "Order of Payment report generated successfully.");
    }
}
