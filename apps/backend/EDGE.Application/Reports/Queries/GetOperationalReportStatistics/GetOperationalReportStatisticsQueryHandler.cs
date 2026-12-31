using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Applications.Dtos;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Application.Reports.Constants;
using EDGE.Application.Reports.DTOs;
using EDGE.Application.Reports.Helpers;
using EDGE.Application.Tenants.DTOs;
using EDGE.Domain.Authorization;
using FeedbackEntity = EDGE.Domain.Entities.Feedback;

namespace EDGE.Application.Reports.Queries.GetOperationalReportStatistics;

public class GetOperationalReportStatisticsQueryHandler : IRequestHandler<GetOperationalReportStatisticsQuery, ApiResponse<OperationalReportStatisticsDto>>
{
    private readonly IApplicationFullRepository _applicationRepository;
    private readonly ITenantRepository _tenantRepository;
    private readonly IFeedbackRepository _feedbackRepository;
    private readonly ITenantContextService _tenantContextService;
    private readonly ICurrentUserService _currentUserService;
    private readonly IFieldOfficeRepository? _fieldOfficeRepository;
    private readonly ITenantDataVisibilityService? _tenantDataVisibilityService;
    private readonly ISoaOpReportRepository? _soaOpReportRepository;

    public GetOperationalReportStatisticsQueryHandler(
        IApplicationFullRepository applicationRepository,
        ITenantRepository tenantRepository,
        IFeedbackRepository feedbackRepository,
        ITenantContextService tenantContextService,
        ICurrentUserService currentUserService,
        IFieldOfficeRepository? fieldOfficeRepository = null,
        ITenantDataVisibilityService? tenantDataVisibilityService = null,
        ISoaOpReportRepository? soaOpReportRepository = null)
    {
        _applicationRepository = applicationRepository;
        _tenantRepository = tenantRepository;
        _feedbackRepository = feedbackRepository;
        _tenantContextService = tenantContextService;
        _currentUserService = currentUserService;
        _fieldOfficeRepository = fieldOfficeRepository;
        _tenantDataVisibilityService = tenantDataVisibilityService;
        _soaOpReportRepository = soaOpReportRepository;
    }

    public async Task<ApiResponse<OperationalReportStatisticsDto>> Handle(GetOperationalReportStatisticsQuery request, CancellationToken cancellationToken)
    {
        var userIdStr = _currentUserService.UserId;
        if (string.IsNullOrEmpty(userIdStr))
        {
            return ApiResponse<OperationalReportStatisticsDto>.Fail("401 Unauthorized: User authentication context missing.");
        }

        Guid? targetTenantId = null;
        var isSuperAdmin = await _tenantContextService.IsCurrentUserSuperAdminAsync(cancellationToken);

        if (!isSuperAdmin)
        {
            if (request.TenantId.HasValue && request.TenantId.Value != Guid.Empty)
            {
                var isMember = await _tenantContextService.IsUserActiveMemberAsync(request.TenantId.Value, cancellationToken);
                if (!isMember)
                {
                    return ApiResponse<OperationalReportStatisticsDto>.Fail("403 Forbidden: User is not an active member of the requested tenant.");
                }
                targetTenantId = request.TenantId.Value;
            }
            else if (_tenantContextService.TenantId.HasValue && _tenantContextService.TenantId.Value != Guid.Empty)
            {
                var isMember = await _tenantContextService.IsUserActiveMemberOfCurrentTenantAsync(cancellationToken);
                if (!isMember)
                {
                    return ApiResponse<OperationalReportStatisticsDto>.Fail("403 Forbidden: User is not authorized for current tenant context.");
                }
                targetTenantId = _tenantContextService.TenantId.Value;
            }
            else
            {
                var userTenants = await _tenantContextService.GetUserActiveTenantIdsAsync(cancellationToken);
                targetTenantId = userTenants.FirstOrDefault();
            }
        }
        else
        {
            targetTenantId = request.TenantId ?? _tenantContextService.TenantId;
        }

        List<Guid>? allowedGlobalTenantIds = null;
        HashSet<Guid> restrictedTenantIds = new();
        bool skipAllGlobalOperationalData = false;

        if (isSuperAdmin && _tenantDataVisibilityService != null)
        {
            if (targetTenantId.HasValue && targetTenantId.Value != Guid.Empty)
            {
                if (!await _tenantDataVisibilityService.CanCurrentUserViewTenantOperationalDataAsync(targetTenantId.Value, cancellationToken))
                {
                    return ApiResponse<OperationalReportStatisticsDto>.Fail(
                        "403 Forbidden: This regional office has restricted System Admin access to its operational and transaction data.");
                }
            }
            else
            {
                restrictedTenantIds = await _tenantDataVisibilityService.GetRestrictedTenantIdsForCurrentUserAsync(cancellationToken);
                if (restrictedTenantIds.Count > 0)
                {
                    var activeTenantIds = await _tenantContextService.GetUserActiveTenantIdsAsync(cancellationToken);
                    allowedGlobalTenantIds = activeTenantIds.Where(id => !restrictedTenantIds.Contains(id)).ToList();
                    if (allowedGlobalTenantIds.Count == 0)
                    {
                        skipAllGlobalOperationalData = true;
                    }
                }
            }
        }

        // Fetch live applications dataset filtered by tenant with batched pagination
        var tenantApps = new List<ApplicationSummaryDto>();
        if (!skipAllGlobalOperationalData)
        {
            var currentAppPage = 1;
            while (tenantApps.Count < ReportConstants.MaxSafetyRecordThreshold)
            {
                var pagedApps = await _applicationRepository.GetPagedApplicationSummaryDtosAsync(
                    pageNumber: currentAppPage,
                    pageSize: ReportConstants.DefaultBatchPageSize,
                    tenantId: targetTenantId,
                    tenantIds: allowedGlobalTenantIds,
                    cancellationToken: cancellationToken);

                var batch = pagedApps?.Items;
                if (batch == null || batch.Count == 0)
                {
                    break;
                }

                tenantApps.AddRange(batch);

                if (pagedApps == null || !pagedApps.HasNextPage || tenantApps.Count >= pagedApps.TotalCount)
                {
                    break;
                }

                currentAppPage++;
            }
        }

        // Fetch live transactions dataset with batched pagination (Guid.Empty queries all tenants when SuperAdmin views global scope)
        var transactions = new List<TenantTransactionDto>();
        if (!skipAllGlobalOperationalData)
        {
            var txTenantIdsToQuery = allowedGlobalTenantIds != null
                ? allowedGlobalTenantIds
                : new List<Guid> { targetTenantId ?? Guid.Empty };

            foreach (var txQueryTenantId in txTenantIdsToQuery)
            {
                var currentTxPage = 1;
                while (transactions.Count < ReportConstants.MaxSafetyRecordThreshold)
                {
                    var (txItems, totalTxCount) = await _tenantRepository.GetTenantTransactionsAsync(
                        txQueryTenantId,
                        pageNumber: currentTxPage,
                        pageSize: ReportConstants.DefaultBatchPageSize,
                        cancellationToken: cancellationToken);

                    if (txItems == null || txItems.Count == 0)
                    {
                        break;
                    }

                    transactions.AddRange(txItems);

                    if (txItems.Count < ReportConstants.DefaultBatchPageSize ||
                        (txTenantIdsToQuery.Count == 1 && transactions.Count >= totalTxCount))
                    {
                        break;
                    }

                    currentTxPage++;
                }
            }
        }

        // Fetch live feedback dataset scoped to tenant
        var allFeedback = await _feedbackRepository.GetByTenantAsync(targetTenantId, cancellationToken) ?? new List<FeedbackEntity>();
        if (restrictedTenantIds.Count > 0)
        {
            allFeedback = allFeedback
                .Where(f => !f.TenantId.HasValue || !restrictedTenantIds.Contains(f.TenantId.Value))
                .ToList();
        }

        string tenantDisplayName = "National Telecommunications Commission - Central Office";
        if (targetTenantId.HasValue && targetTenantId.Value != Guid.Empty)
        {
            var tenantEntity = await _tenantRepository.GetByIdAsync(targetTenantId.Value, cancellationToken);
            tenantDisplayName = tenantEntity != null && !string.IsNullOrWhiteSpace(tenantEntity.Name)
                ? tenantEntity.Name
                : $"National Telecommunications Commission - Regional Office ({targetTenantId.Value.ToString()[..8].ToUpperInvariant()})";
        }

        // Load tenant field offices for monitoring filter
        var fieldOfficeDtos = new List<ReportFieldOfficeDto>();
        if (_fieldOfficeRepository != null && targetTenantId.HasValue && targetTenantId.Value != Guid.Empty)
        {
            var offices = await _fieldOfficeRepository.GetByTenantIdAsync(targetTenantId.Value, cancellationToken);
            if (offices != null)
            {
                fieldOfficeDtos = offices
                    .OrderByDescending(o => o.Category.ToString().Contains("Main", StringComparison.OrdinalIgnoreCase) || o.Name.Contains("Main Office", StringComparison.OrdinalIgnoreCase))
                    .ThenBy(o => o.Name)
                    .Select(o => new ReportFieldOfficeDto(
                        o.Id,
                        o.Name,
                        o.Code,
                        o.Category.ToString(),
                        o.IsActive))
                    .ToList();
            }
        }

        // Apply optional Field Offices filter (for monitoring purposes when tenant has multiple field offices)
        if (!string.IsNullOrWhiteSpace(request.FieldOffices) && !string.Equals(request.FieldOffices.Trim(), "all", StringComparison.OrdinalIgnoreCase))
        {
            var selectedTokens = request.FieldOffices
                .Split(new[] { ',', ';', '|' }, StringSplitOptions.RemoveEmptyEntries)
                .Select(s => s.Trim())
                .Where(s => s.Length > 0)
                .ToList();

            if (selectedTokens.Count > 0)
            {
                var selectedSet = new HashSet<string>(selectedTokens, StringComparer.OrdinalIgnoreCase);
                bool includesMainOffice = selectedTokens.Any(t =>
                    t.Contains("Main Office", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(t, "MainOffice", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(t, tenantDisplayName, StringComparison.OrdinalIgnoreCase)) ||
                    fieldOfficeDtos.Any(fo =>
                        (fo.Category.Contains("Main", StringComparison.OrdinalIgnoreCase) || fo.Name.Contains("Main Office", StringComparison.OrdinalIgnoreCase)) &&
                        (selectedSet.Contains(fo.Name) || selectedSet.Contains(fo.Code) || selectedSet.Contains(fo.Id.ToString())));

                bool MatchesSelectedFieldOffice(ApplicationSummaryDto app)
                {
                    var appOffice = (app.Office ?? string.Empty).Trim();
                    if (string.IsNullOrEmpty(appOffice) ||
                        string.Equals(appOffice, tenantDisplayName, StringComparison.OrdinalIgnoreCase) ||
                        appOffice.Contains("Main Office", StringComparison.OrdinalIgnoreCase))
                    {
                        return includesMainOffice;
                    }
                    if (selectedSet.Contains(appOffice))
                    {
                        return true;
                    }
                    foreach (var fo in fieldOfficeDtos)
                    {
                        bool isMainFo = fo.Category.Contains("Main", StringComparison.OrdinalIgnoreCase) ||
                                        fo.Name.Contains("Main Office", StringComparison.OrdinalIgnoreCase);
                        if (isMainFo) continue;

                        if (selectedSet.Contains(fo.Name) || selectedSet.Contains(fo.Code) || selectedSet.Contains(fo.Id.ToString()))
                        {
                            if (string.Equals(appOffice, fo.Name, StringComparison.OrdinalIgnoreCase) ||
                                (!string.IsNullOrWhiteSpace(fo.Code) && string.Equals(appOffice, fo.Code, StringComparison.OrdinalIgnoreCase)) ||
                                appOffice.Contains(fo.Name, StringComparison.OrdinalIgnoreCase) ||
                                fo.Name.Contains(appOffice, StringComparison.OrdinalIgnoreCase))
                            {
                                return true;
                            }
                        }
                    }
                    return false;
                }

                var allAppIds = new HashSet<Guid>(tenantApps.Select(a => a.Id));
                tenantApps = tenantApps.Where(MatchesSelectedFieldOffice).ToList();

                var matchedAppIds = new HashSet<Guid>(tenantApps.Select(a => a.Id));
                var matchedRefs = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                foreach (var a in tenantApps)
                {
                    if (!string.IsNullOrWhiteSpace(a.OfficialReceiptNumber)) matchedRefs.Add(a.OfficialReceiptNumber.Trim());
                    if (!string.IsNullOrWhiteSpace(a.OpNumber)) matchedRefs.Add(a.OpNumber.Trim());
                    if (!string.IsNullOrWhiteSpace(a.SoaNumber)) matchedRefs.Add(a.SoaNumber.Trim());
                    if (!string.IsNullOrWhiteSpace(a.ApplicationNumber)) matchedRefs.Add(a.ApplicationNumber.Trim());
                    if (!string.IsNullOrWhiteSpace(a.ReferenceNumber)) matchedRefs.Add(a.ReferenceNumber.Trim());
                }

                transactions = transactions.Where(tx =>
                {
                    if (matchedAppIds.Contains(tx.Id)) return true;
                    if (!string.IsNullOrWhiteSpace(tx.RefNo) && matchedRefs.Contains(tx.RefNo.Trim())) return true;
                    // If tx.Id belongs to an application that was filtered out, exclude it
                    if (allAppIds.Contains(tx.Id)) return false;
                    // Walk-in or standalone receipt not tied to a filtered-out sub-office application belongs to Main Office
                    return includesMainOffice;
                }).ToList();
            }
        }

        // Selected filter intervals
        var activeYear = request.Year ?? DateTime.UtcNow.Year;
        var activeMonth = request.Month.HasValue ? request.Month.Value - 1 : DateTime.UtcNow.Month - 1; // 0-indexed for calculations
        var activeQuarter = request.Quarter ?? ((DateTime.UtcNow.Month - 1) / 3 + 1);
        var periodMode = (request.PeriodMode ?? "monthly").ToLowerInvariant();

        bool IsMatchingPeriod(DateTime dt)
        {
            if (periodMode == "custom" || (string.IsNullOrWhiteSpace(request.PeriodMode) && request.StartDate.HasValue && request.EndDate.HasValue))
            {
                var s = request.StartDate ?? DateTime.MinValue;
                var e = request.EndDate?.Date.AddDays(1).AddTicks(-1) ?? DateTime.MaxValue;
                return dt >= s && dt <= e;
            }
            if (periodMode == "monthly")
            {
                return dt.Year == activeYear && dt.Month - 1 == activeMonth;
            }
            if (periodMode == "quarterly")
            {
                var q = (dt.Month - 1) / 3 + 1;
                return dt.Year == activeYear && q == activeQuarter;
            }
            if (periodMode == "yearly")
            {
                return dt.Year == activeYear;
            }
            return dt >= DateTime.UtcNow.AddDays(-30);
        }

        // Filter applications by period criteria
        var filteredApps = tenantApps.Where(a => IsMatchingPeriod(a.CreatedAt)).ToList();

        // Filter transactions by period criteria
        var filteredTx = transactions.Where(t => IsMatchingPeriod(t.Date)).ToList();

        // Filter feedback by period criteria
        var filteredFeedback = allFeedback.Where(f => IsMatchingPeriod(f.CreatedAt)).ToList();

        // 1. KPI Summary Calculation (expanded per regulatory transaction so combined filings e.g. Renewal + Modification count as 2)
        static bool IsApprovedOrCompleted(ApplicationSummaryDto a) =>
            string.Equals(a.Status, "Approved", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(a.Status, "Completed", StringComparison.OrdinalIgnoreCase);

        static bool IsReturnedOrRejected(ApplicationSummaryDto a) =>
            string.Equals(a.Status, "Returned", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(a.Status, "Rejected", StringComparison.OrdinalIgnoreCase);

        static bool IsInProcess(ApplicationSummaryDto a) =>
            !IsApprovedOrCompleted(a) && !IsReturnedOrRejected(a);

        var expandedFilteredTx = MisTransactionExpander.ExpandAll(filteredApps);
        var expandedTenantTx = MisTransactionExpander.ExpandAll(tenantApps);

        var totalApps = expandedFilteredTx.Count;
        var approvedCount = expandedFilteredTx.Count(tx => IsApprovedOrCompleted(tx.SourceApplication));
        var evaluatingCount = expandedFilteredTx.Count(tx => IsInProcess(tx.SourceApplication));
        var returnedCount = expandedFilteredTx.Count(tx => IsReturnedOrRejected(tx.SourceApplication));
        var approvalRate = totalApps > 0 ? (int)Math.Round((double)approvedCount / totalApps * 100) : 100;

        var totalCollected = filteredTx.Where(t => string.Equals(t.PaymentStatus, "Paid", StringComparison.OrdinalIgnoreCase)).Sum(t => t.Amount);
        var totalInvoiced = filteredTx.Sum(t => t.Amount);

        var csatTotal = filteredFeedback.Count;
        var avgCsat = csatTotal > 0
            ? (filteredFeedback.Average(f => f.Rating)).ToString("0.0", CultureInfo.InvariantCulture)
            : "5.0";

        var kpiSummary = new KpiSummaryDto(
            TotalApps: totalApps,
            ApprovedCount: approvedCount,
            EvaluatingCount: evaluatingCount,
            ReturnedCount: returnedCount,
            ApprovalRate: approvalRate,
            TotalCollected: totalCollected,
            TotalInvoiced: totalInvoiced,
            AvgCsat: avgCsat,
            CsatTotal: csatTotal
        );

        // 2. Category Breakdown
        var categoryBreakdown = ReportConstants.StandardCategories.Select(cat =>
        {
            var count = expandedFilteredTx.Count(tx =>
                (!string.IsNullOrEmpty(tx.SourceApplication.ServiceCategory) && tx.SourceApplication.ServiceCategory.Contains(cat, StringComparison.OrdinalIgnoreCase)) ||
                (!string.IsNullOrEmpty(tx.SourceApplication.ServiceName) && tx.SourceApplication.ServiceName.Contains(cat, StringComparison.OrdinalIgnoreCase)));
            var pct = totalApps > 0 ? Math.Round((double)count / totalApps * 100, 1) : 0;
            return new CategoryBreakdownDto(cat, count, pct);
        }).ToList();

        // 3. Periodic Statistics Buckets
        var periodicStats = new List<PeriodicStatBucketDto>();
        if (periodMode == "monthly")
        {
            for (int m = 0; m < 12; m++)
            {
                var mApps = expandedTenantTx.Where(tx => tx.SourceApplication.CreatedAt.Year == activeYear && tx.SourceApplication.CreatedAt.Month - 1 == m).ToList();
                var mTx = transactions.Where(t => t.Date.Year == activeYear && t.Date.Month - 1 == m).ToList();
                var mFb = allFeedback.Where(f => f.CreatedAt.Year == activeYear && f.CreatedAt.Month - 1 == m).ToList();

                var mTotal = mApps.Count;
                var mAppr = mApps.Count(tx => IsApprovedOrCompleted(tx.SourceApplication));
                var mEval = mApps.Count(tx => IsInProcess(tx.SourceApplication));
                var mRet = mApps.Count(tx => IsReturnedOrRejected(tx.SourceApplication));
                var mRate = mTotal > 0 ? (int)Math.Round((double)mAppr / mTotal * 100) : 100;
                var mRev = mTx.Where(t => string.Equals(t.PaymentStatus, "Paid", StringComparison.OrdinalIgnoreCase)).Sum(t => t.Amount);
                var mCsat = mFb.Count > 0 ? mFb.Average(f => f.Rating).ToString("0.0", CultureInfo.InvariantCulture) : "5.0";

                periodicStats.Add(new PeriodicStatBucketDto(
                    Id: $"m-{m}",
                    Label: $"{ReportConstants.MonthNames[m]} {activeYear}",
                    ShortLabel: ReportConstants.MonthShortNames[m],
                    TotalApplications: mTotal,
                    ApprovedCount: mAppr,
                    EvaluatingCount: mEval,
                    ReturnedCount: mRet,
                    ApprovalRate: mRate,
                    TotalRevenue: mRev,
                    FeedbackCount: mFb.Count,
                    AvgCsat: mCsat
                ));
            }
        }
        else if (periodMode == "quarterly")
        {
            foreach (var (qCode, qLabel, startM, endM) in ReportConstants.QuarterDefinitions)
            {
                var qApps = expandedTenantTx.Where(tx => tx.SourceApplication.CreatedAt.Year == activeYear && tx.SourceApplication.CreatedAt.Month - 1 >= startM && tx.SourceApplication.CreatedAt.Month - 1 <= endM).ToList();
                var qTx = transactions.Where(t => t.Date.Year == activeYear && t.Date.Month - 1 >= startM && t.Date.Month - 1 <= endM).ToList();
                var qFb = allFeedback.Where(f => f.CreatedAt.Year == activeYear && f.CreatedAt.Month - 1 >= startM && f.CreatedAt.Month - 1 <= endM).ToList();

                var qTotal = qApps.Count;
                var qAppr = qApps.Count(tx => IsApprovedOrCompleted(tx.SourceApplication));
                var qEval = qApps.Count(tx => IsInProcess(tx.SourceApplication));
                var qRet = qApps.Count(tx => IsReturnedOrRejected(tx.SourceApplication));
                var qRate = qTotal > 0 ? (int)Math.Round((double)qAppr / qTotal * 100) : 100;
                var qRev = qTx.Where(t => string.Equals(t.PaymentStatus, "Paid", StringComparison.OrdinalIgnoreCase)).Sum(t => t.Amount);
                var qCsat = qFb.Count > 0 ? qFb.Average(f => f.Rating).ToString("0.0", CultureInfo.InvariantCulture) : "5.0";

                periodicStats.Add(new PeriodicStatBucketDto(
                    Id: $"q-{qCode}",
                    Label: $"{qCode} {activeYear} ({qLabel})",
                    ShortLabel: qCode,
                    TotalApplications: qTotal,
                    ApprovedCount: qAppr,
                    EvaluatingCount: qEval,
                    ReturnedCount: qRet,
                    ApprovalRate: qRate,
                    TotalRevenue: qRev,
                    FeedbackCount: qFb.Count,
                    AvgCsat: qCsat
                ));
            }
        }
        else if (periodMode == "yearly")
        {
            var years = new[] { activeYear - 2, activeYear - 1, activeYear };
            foreach (var yr in years)
            {
                var yrApps = expandedTenantTx.Where(tx => tx.SourceApplication.CreatedAt.Year == yr).ToList();
                var yrTx = transactions.Where(t => t.Date.Year == yr).ToList();
                var yrFb = allFeedback.Where(f => f.CreatedAt.Year == yr).ToList();

                var yrTotal = yrApps.Count;
                var yrAppr = yrApps.Count(tx => IsApprovedOrCompleted(tx.SourceApplication));
                var yrEval = yrApps.Count(tx => IsInProcess(tx.SourceApplication));
                var yrRet = yrApps.Count(tx => IsReturnedOrRejected(tx.SourceApplication));
                var yrRate = yrTotal > 0 ? (int)Math.Round((double)yrAppr / yrTotal * 100) : 100;
                var yrRev = yrTx.Where(t => string.Equals(t.PaymentStatus, "Paid", StringComparison.OrdinalIgnoreCase)).Sum(t => t.Amount);
                var yrCsat = yrFb.Count > 0 ? yrFb.Average(f => f.Rating).ToString("0.0", CultureInfo.InvariantCulture) : "5.0";

                periodicStats.Add(new PeriodicStatBucketDto(
                    Id: $"yr-{yr}",
                    Label: $"Year {yr}",
                    ShortLabel: yr.ToString(CultureInfo.InvariantCulture),
                    TotalApplications: yrTotal,
                    ApprovedCount: yrAppr,
                    EvaluatingCount: yrEval,
                    ReturnedCount: yrRet,
                    ApprovalRate: yrRate,
                    TotalRevenue: yrRev,
                    FeedbackCount: yrFb.Count,
                    AvgCsat: yrCsat
                ));
            }
        }
        else
        {
            foreach (var (bId, bLabel, bShort) in ReportConstants.RollingBuckets)
            {
                periodicStats.Add(new PeriodicStatBucketDto(
                    Id: bId,
                    Label: bLabel,
                    ShortLabel: bShort,
                    TotalApplications: totalApps,
                    ApprovedCount: approvedCount,
                    EvaluatingCount: evaluatingCount,
                    ReturnedCount: returnedCount,
                    ApprovalRate: approvalRate,
                    TotalRevenue: totalCollected,
                    FeedbackCount: csatTotal,
                    AvgCsat: avgCsat
                ));
            }
        }

        // 4. Statutory Government Submissions Summaries
        var paidTx = filteredTx.Where(t => string.Equals(t.PaymentStatus, "Paid", StringComparison.OrdinalIgnoreCase)).ToList();
        var examAppsCount = filteredApps.Count(a =>
            (!string.IsNullOrEmpty(a.ServiceCategory) && (a.ServiceCategory.Contains("Exam", StringComparison.OrdinalIgnoreCase) || a.ServiceCategory.Contains("Operator", StringComparison.OrdinalIgnoreCase))) ||
            (!string.IsNullOrEmpty(a.ServiceName) && (a.ServiceName.Contains("Exam", StringComparison.OrdinalIgnoreCase) || a.ServiceName.Contains("Operator", StringComparison.OrdinalIgnoreCase) || a.ServiceName.Contains("ROCE", StringComparison.OrdinalIgnoreCase))));

        int soaRecordCount = filteredTx.Count;
        decimal soaTotalAmount = totalInvoiced;
        int opRecordCount = filteredTx.Count;
        decimal opTotalAmountDue = totalInvoiced;
        decimal opTotalAmountPaid = totalCollected;
        if (_soaOpReportRepository != null && targetTenantId.HasValue && targetTenantId.Value != Guid.Empty && !skipAllGlobalOperationalData)
        {
            DateTime? periodStartUtc = null;
            DateTime? periodEndUtc = null;
            if (periodMode == "custom" || (string.IsNullOrWhiteSpace(request.PeriodMode) && request.StartDate.HasValue && request.EndDate.HasValue))
            {
                periodStartUtc = request.StartDate.HasValue ? DateTime.SpecifyKind(request.StartDate.Value.Date, DateTimeKind.Utc) : null;
                periodEndUtc = request.EndDate.HasValue ? DateTime.SpecifyKind(request.EndDate.Value.Date.AddDays(1).AddTicks(-1), DateTimeKind.Utc) : null;
            }
            else if (periodMode == "monthly")
            {
                var start = new DateTime(activeYear, activeMonth + 1, 1, 0, 0, 0, DateTimeKind.Utc);
                periodStartUtc = start;
                periodEndUtc = start.AddMonths(1).AddTicks(-1);
            }
            else if (periodMode == "quarterly")
            {
                var startMonth = (activeQuarter - 1) * 3 + 1;
                var start = new DateTime(activeYear, startMonth, 1, 0, 0, 0, DateTimeKind.Utc);
                periodStartUtc = start;
                periodEndUtc = start.AddMonths(3).AddTicks(-1);
            }
            else if (periodMode == "yearly")
            {
                var start = new DateTime(activeYear, 1, 1, 0, 0, 0, DateTimeKind.Utc);
                periodStartUtc = start;
                periodEndUtc = start.AddYears(1).AddTicks(-1);
            }
            else
            {
                periodStartUtc = DateTime.UtcNow.AddDays(-30);
                periodEndUtc = DateTime.UtcNow;
            }

            List<string>? billingOfficeTokens = null;
            if (!string.IsNullOrWhiteSpace(request.FieldOffices) && !string.Equals(request.FieldOffices.Trim(), "all", StringComparison.OrdinalIgnoreCase))
            {
                billingOfficeTokens = request.FieldOffices
                    .Split(new[] { ',', ';', '|' }, StringSplitOptions.RemoveEmptyEntries)
                    .Select(s => s.Trim())
                    .Where(s => s.Length > 0 && !s.Equals("ALL", StringComparison.OrdinalIgnoreCase))
                    .ToList();
                if (billingOfficeTokens.Count == 0) billingOfficeTokens = null;
            }

            var counts = await _soaOpReportRepository.GetPeriodBillingCountsAsync(
                targetTenantId.Value,
                periodStartUtc,
                periodEndUtc,
                billingOfficeTokens,
                cancellationToken);
            soaRecordCount = counts.SoaCount;
            soaTotalAmount = counts.SoaTotal;
            opRecordCount = counts.OpCount;
            opTotalAmountDue = counts.OpTotalDue;
            opTotalAmountPaid = counts.OpTotalPaid;
        }
        var opCollectionCompliance = opTotalAmountDue > 0m
            ? (int)Math.Round((double)(opTotalAmountPaid / opTotalAmountDue) * 100.0)
            : 100;

        var statutorySummaries = new List<StatutoryReportSummaryDto>
        {
            new(
                Code: ReportConstants.MisOps.Code,
                Title: ReportConstants.MisOps.Title,
                Agency: ReportConstants.MisOps.Agency,
                Frequency: ReportConstants.MisOps.Frequency,
                LegalBasis: ReportConstants.MisOps.LegalBasis,
                BadgeColor: ReportConstants.MisOps.BadgeColor,
                RecordCount: totalApps,
                ComplianceRate: approvalRate,
                TotalAmount: totalCollected
            ),
            new(
                Code: ReportConstants.CoaApp26Monthly.Code,
                Title: ReportConstants.CoaApp26Monthly.Title,
                Agency: ReportConstants.CoaApp26Monthly.Agency,
                Frequency: ReportConstants.CoaApp26Monthly.Frequency,
                LegalBasis: ReportConstants.CoaApp26Monthly.LegalBasis,
                BadgeColor: ReportConstants.CoaApp26Monthly.BadgeColor,
                RecordCount: paidTx.Count,
                ComplianceRate: 100,
                TotalAmount: totalCollected
            ),
            new(
                Code: ReportConstants.CoaApp26Daily.Code,
                Title: ReportConstants.CoaApp26Daily.Title,
                Agency: ReportConstants.CoaApp26Daily.Agency,
                Frequency: ReportConstants.CoaApp26Daily.Frequency,
                LegalBasis: ReportConstants.CoaApp26Daily.LegalBasis,
                BadgeColor: ReportConstants.CoaApp26Daily.BadgeColor,
                RecordCount: paidTx.Count,
                ComplianceRate: 100,
                TotalAmount: totalCollected
            ),
            new(
                Code: ReportConstants.BirDst01.Code,
                Title: ReportConstants.BirDst01.Title,
                Agency: ReportConstants.BirDst01.Agency,
                Frequency: ReportConstants.BirDst01.Frequency,
                LegalBasis: ReportConstants.BirDst01.LegalBasis,
                BadgeColor: ReportConstants.BirDst01.BadgeColor,
                RecordCount: paidTx.Count,
                ComplianceRate: 100,
                TotalAmount: paidTx.Count * 30m
            ),
            new(
                Code: ReportConstants.BtrInc01.Code,
                Title: ReportConstants.BtrInc01.Title,
                Agency: ReportConstants.BtrInc01.Agency,
                Frequency: ReportConstants.BtrInc01.Frequency,
                LegalBasis: ReportConstants.BtrInc01.LegalBasis,
                BadgeColor: ReportConstants.BtrInc01.BadgeColor,
                RecordCount: paidTx.Count,
                ComplianceRate: 100,
                TotalAmount: totalCollected
            ),
            new(
                Code: ReportConstants.AppSumEval.Code,
                Title: ReportConstants.AppSumEval.Title,
                Agency: ReportConstants.AppSumEval.Agency,
                Frequency: ReportConstants.AppSumEval.Frequency,
                LegalBasis: ReportConstants.AppSumEval.LegalBasis,
                BadgeColor: ReportConstants.AppSumEval.BadgeColor,
                RecordCount: totalApps,
                ComplianceRate: approvalRate,
                TotalAmount: totalCollected
            ),
            new(
                Code: ReportConstants.StaffProcessing.Code,
                Title: ReportConstants.StaffProcessing.Title,
                Agency: ReportConstants.StaffProcessing.Agency,
                Frequency: ReportConstants.StaffProcessing.Frequency,
                LegalBasis: ReportConstants.StaffProcessing.LegalBasis,
                BadgeColor: ReportConstants.StaffProcessing.BadgeColor,
                RecordCount: totalApps,
                ComplianceRate: approvalRate,
                TotalAmount: totalCollected
            ),
            new(
                Code: ReportConstants.AppSumSvc.Code,
                Title: ReportConstants.AppSumSvc.Title,
                Agency: ReportConstants.AppSumSvc.Agency,
                Frequency: ReportConstants.AppSumSvc.Frequency,
                LegalBasis: ReportConstants.AppSumSvc.LegalBasis,
                BadgeColor: ReportConstants.AppSumSvc.BadgeColor,
                RecordCount: totalApps,
                ComplianceRate: approvalRate,
                TotalAmount: totalCollected
            ),
            new(
                Code: ReportConstants.AppSumEnt.Code,
                Title: ReportConstants.AppSumEnt.Title,
                Agency: ReportConstants.AppSumEnt.Agency,
                Frequency: ReportConstants.AppSumEnt.Frequency,
                LegalBasis: ReportConstants.AppSumEnt.LegalBasis,
                BadgeColor: ReportConstants.AppSumEnt.BadgeColor,
                RecordCount: totalApps,
                ComplianceRate: approvalRate,
                TotalAmount: totalCollected
            ),
            new(
                Code: ReportConstants.AppVol01.Code,
                Title: ReportConstants.AppVol01.Title,
                Agency: ReportConstants.AppVol01.Agency,
                Frequency: ReportConstants.AppVol01.Frequency,
                LegalBasis: ReportConstants.AppVol01.LegalBasis,
                BadgeColor: ReportConstants.AppVol01.BadgeColor,
                RecordCount: totalApps,
                ComplianceRate: approvalRate,
                TotalAmount: null
            ),
            new(
                Code: ReportConstants.ExamMst01.Code,
                Title: ReportConstants.ExamMst01.Title,
                Agency: ReportConstants.ExamMst01.Agency,
                Frequency: ReportConstants.ExamMst01.Frequency,
                LegalBasis: ReportConstants.ExamMst01.LegalBasis,
                BadgeColor: ReportConstants.ExamMst01.BadgeColor,
                RecordCount: examAppsCount,
                ComplianceRate: 100,
                TotalAmount: null
            ),
            new(
                Code: ReportConstants.ExpiringAuthorizations.Code,
                Title: ReportConstants.ExpiringAuthorizations.Title,
                Agency: ReportConstants.ExpiringAuthorizations.Agency,
                Frequency: ReportConstants.ExpiringAuthorizations.Frequency,
                LegalBasis: ReportConstants.ExpiringAuthorizations.LegalBasis,
                BadgeColor: ReportConstants.ExpiringAuthorizations.BadgeColor,
                RecordCount: approvedCount,
                ComplianceRate: approvalRate,
                TotalAmount: null
            ),
            new(
                Code: ReportConstants.SoaRegister.Code,
                Title: ReportConstants.SoaRegister.Title,
                Agency: ReportConstants.SoaRegister.Agency,
                Frequency: ReportConstants.SoaRegister.Frequency,
                LegalBasis: ReportConstants.SoaRegister.LegalBasis,
                BadgeColor: ReportConstants.SoaRegister.BadgeColor,
                RecordCount: soaRecordCount,
                ComplianceRate: 100,
                TotalAmount: soaTotalAmount
            ),
            new(
                Code: ReportConstants.OpRegister.Code,
                Title: ReportConstants.OpRegister.Title,
                Agency: ReportConstants.OpRegister.Agency,
                Frequency: ReportConstants.OpRegister.Frequency,
                LegalBasis: ReportConstants.OpRegister.LegalBasis,
                BadgeColor: ReportConstants.OpRegister.BadgeColor,
                RecordCount: opRecordCount,
                ComplianceRate: opCollectionCompliance,
                TotalAmount: opTotalAmountDue
            ),
            new(
                Code: ReportConstants.BarNo1.Code,
                Title: ReportConstants.BarNo1.Title,
                Agency: ReportConstants.BarNo1.Agency,
                Frequency: ReportConstants.BarNo1.Frequency,
                LegalBasis: ReportConstants.BarNo1.LegalBasis,
                BadgeColor: ReportConstants.BarNo1.BadgeColor,
                RecordCount: totalApps,
                ComplianceRate: approvalRate,
                TotalAmount: null
            ),
            new(
                Code: ReportConstants.BTrCoa01.Code,
                Title: ReportConstants.BTrCoa01.Title,
                Agency: ReportConstants.BTrCoa01.Agency,
                Frequency: ReportConstants.BTrCoa01.Frequency,
                LegalBasis: ReportConstants.BTrCoa01.LegalBasis,
                BadgeColor: ReportConstants.BTrCoa01.BadgeColor,
                RecordCount: filteredTx.Count,
                ComplianceRate: 100,
                TotalAmount: totalCollected
            ),
            new(
                Code: ReportConstants.ArtaRa11032.Code,
                Title: ReportConstants.ArtaRa11032.Title,
                Agency: ReportConstants.ArtaRa11032.Agency,
                Frequency: ReportConstants.ArtaRa11032.Frequency,
                LegalBasis: ReportConstants.ArtaRa11032.LegalBasis,
                BadgeColor: ReportConstants.ArtaRa11032.BadgeColor,
                RecordCount: totalApps,
                ComplianceRate: approvalRate,
                TotalAmount: null
            ),
            new(
                Code: ReportConstants.SpectrumInventory.Code,
                Title: ReportConstants.SpectrumInventory.Title,
                Agency: ReportConstants.SpectrumInventory.Agency,
                Frequency: ReportConstants.SpectrumInventory.Frequency,
                LegalBasis: ReportConstants.SpectrumInventory.LegalBasis,
                BadgeColor: ReportConstants.SpectrumInventory.BadgeColor,
                RecordCount: expandedFilteredTx.Count(tx => tx.SourceApplication.ServiceCategory != null && (tx.SourceApplication.ServiceCategory.Contains("Radio", StringComparison.OrdinalIgnoreCase) || tx.SourceApplication.ServiceCategory.Contains("Permit", StringComparison.OrdinalIgnoreCase))),
                ComplianceRate: 98,
                TotalAmount: null
            ),
            new(
                Code: ReportConstants.Csmr8888.Code,
                Title: ReportConstants.Csmr8888.Title,
                Agency: ReportConstants.Csmr8888.Agency,
                Frequency: ReportConstants.Csmr8888.Frequency,
                LegalBasis: ReportConstants.Csmr8888.LegalBasis,
                BadgeColor: ReportConstants.Csmr8888.BadgeColor,
                RecordCount: csatTotal,
                ComplianceRate: (int)Math.Round((double)filteredFeedback.Count(f => f.Rating >= 4) / Math.Max(csatTotal, 1) * 100),
                TotalAmount: null
            ),
            new(
                Code: ReportConstants.NovEnforcement.Code,
                Title: ReportConstants.NovEnforcement.Title,
                Agency: ReportConstants.NovEnforcement.Agency,
                Frequency: ReportConstants.NovEnforcement.Frequency,
                LegalBasis: ReportConstants.NovEnforcement.LegalBasis,
                BadgeColor: ReportConstants.NovEnforcement.BadgeColor,
                RecordCount: returnedCount,
                ComplianceRate: 95,
                TotalAmount: null
            )
        };

        var result = new OperationalReportStatisticsDto(
            TenantDisplayName: tenantDisplayName,
            Summary: kpiSummary,
            CategoryBreakdown: categoryBreakdown,
            PeriodicStatistics: periodicStats,
            StatutoryReports: statutorySummaries,
            FieldOffices: fieldOfficeDtos
        );

        return ApiResponse<OperationalReportStatisticsDto>.Success(result, "Operational reports statistics aggregated successfully.");
    }
}
