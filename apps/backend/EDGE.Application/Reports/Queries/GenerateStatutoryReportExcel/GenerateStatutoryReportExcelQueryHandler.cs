using System;
using System.Collections.Generic;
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
using EDGE.Domain.Entities;

namespace EDGE.Application.Reports.Queries.GenerateStatutoryReportExcel;

public sealed class GenerateStatutoryReportExcelQueryHandler
    : IRequestHandler<GenerateStatutoryReportExcelQuery, ApiResponse<StatutoryReportExcelResult>>
{
    private readonly IFeedbackRepository _feedbackRepository;
    private readonly IApplicationFullRepository _applicationRepository;
    private readonly ITenantRepository _tenantRepository;
    private readonly IFieldOfficeRepository _fieldOfficeRepository;
    private readonly ITenantContextService _tenantContextService;
    private readonly ICurrentUserService _currentUserService;
    private readonly IUserRepository _userRepository;
    private readonly ITenantMemberRepository _tenantMemberRepository;
    private readonly IRegionalConfigurationService _regionalConfigurationService;
    private readonly IArtaCsmExcelGenerator _excelGenerator;
    private readonly ITenantDataVisibilityService? _tenantDataVisibilityService;

    public GenerateStatutoryReportExcelQueryHandler(
        IFeedbackRepository feedbackRepository,
        IApplicationFullRepository applicationRepository,
        ITenantRepository tenantRepository,
        IFieldOfficeRepository fieldOfficeRepository,
        ITenantContextService tenantContextService,
        ICurrentUserService currentUserService,
        IUserRepository userRepository,
        ITenantMemberRepository tenantMemberRepository,
        IRegionalConfigurationService regionalConfigurationService,
        IArtaCsmExcelGenerator excelGenerator,
        ITenantDataVisibilityService? tenantDataVisibilityService = null)
    {
        _feedbackRepository = feedbackRepository;
        _applicationRepository = applicationRepository;
        _tenantRepository = tenantRepository;
        _fieldOfficeRepository = fieldOfficeRepository;
        _tenantContextService = tenantContextService;
        _currentUserService = currentUserService;
        _userRepository = userRepository;
        _tenantMemberRepository = tenantMemberRepository;
        _regionalConfigurationService = regionalConfigurationService;
        _excelGenerator = excelGenerator;
        _tenantDataVisibilityService = tenantDataVisibilityService;
    }

    public async Task<ApiResponse<StatutoryReportExcelResult>> Handle(
        GenerateStatutoryReportExcelQuery request,
        CancellationToken cancellationToken)
    {
        var userIdStr = _currentUserService.UserId;
        if (string.IsNullOrWhiteSpace(userIdStr))
        {
            return ApiResponse<StatutoryReportExcelResult>.Fail("401 Unauthorized: User authentication context missing.");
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
                    return ApiResponse<StatutoryReportExcelResult>.Fail("403 Forbidden: User is not an active member of the requested tenant.");
                }
                targetTenantId = request.TenantId.Value;
            }
            else if (_tenantContextService.TenantId.HasValue && _tenantContextService.TenantId.Value != Guid.Empty)
            {
                var isMember = await _tenantContextService.IsUserActiveMemberOfCurrentTenantAsync(cancellationToken);
                if (!isMember)
                {
                    return ApiResponse<StatutoryReportExcelResult>.Fail("403 Forbidden: User is not authorized for current tenant context.");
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

        HashSet<Guid> restrictedTenantIds = new();
        List<Guid>? allowedGlobalTenantIds = null;
        bool skipAllGlobalOperationalData = false;

        if (isSuperAdmin && _tenantDataVisibilityService != null)
        {
            if (targetTenantId.HasValue && targetTenantId.Value != Guid.Empty)
            {
                if (!await _tenantDataVisibilityService.CanCurrentUserViewTenantOperationalDataAsync(targetTenantId.Value, cancellationToken))
                {
                    return ApiResponse<StatutoryReportExcelResult>.Fail(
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

        string tenantDisplayName = string.Empty;
        string regionalOfficeAddress = string.Empty;
        var reportSignatories = new ReportSignatoriesDto();
        List<FieldOffice> loadedTenantFieldOffices = new();

        if (targetTenantId.HasValue && targetTenantId.Value != Guid.Empty)
        {
            var tenantEntity = await _tenantRepository.GetByIdAsync(targetTenantId.Value, cancellationToken);
            if (tenantEntity != null)
            {
                tenantDisplayName = !string.IsNullOrWhiteSpace(tenantEntity.Name)
                    ? tenantEntity.Name.Trim()
                    : (tenantEntity.Region?.Name?.Trim() ?? string.Empty);
            }

            try
            {
                var regionalConfig = await _regionalConfigurationService.GetConfigurationAsync(targetTenantId.Value, cancellationToken);
                if (regionalConfig != null)
                {
                    if (string.IsNullOrWhiteSpace(tenantDisplayName) && !string.IsNullOrWhiteSpace(regionalConfig.TenantName))
                    {
                        tenantDisplayName = regionalConfig.TenantName.Trim();
                    }
                    if (regionalConfig.ReportSignatories != null)
                    {
                        reportSignatories = regionalConfig.ReportSignatories;
                    }
                }
            }
            catch
            {
                // Keep defaults
            }

            try
            {
                var tenantFieldOffices = await _fieldOfficeRepository.GetByTenantIdAsync(targetTenantId.Value, cancellationToken);
                if (tenantFieldOffices != null)
                {
                    loadedTenantFieldOffices = tenantFieldOffices;
                }
                var mainOffice = loadedTenantFieldOffices.FirstOrDefault(fo =>
                    fo.Category.ToString().Contains("Main", StringComparison.OrdinalIgnoreCase) ||
                    fo.Name.Contains("Main Office", StringComparison.OrdinalIgnoreCase)) ?? loadedTenantFieldOffices.FirstOrDefault();
                if (mainOffice != null && !string.IsNullOrWhiteSpace(mainOffice.Address))
                {
                    regionalOfficeAddress = mainOffice.Address.Trim();
                }
            }
            catch
            {
                // Keep defaults
            }
        }
        else
        {
            tenantDisplayName = "All Active Regional Offices";
        }

        var currentUser = await _userRepository.ResolveCurrentUserAsync(_currentUserService, cancellationToken);
        string dbFullName = currentUser?.GetFullName() ?? string.Empty;
        string generatedBy = !User.IsPlaceholderDisplayName(dbFullName) ? dbFullName : string.Empty;
        if (string.IsNullOrWhiteSpace(generatedBy) && !User.IsPlaceholderDisplayName(_currentUserService.FullName))
        {
            generatedBy = _currentUserService.FullName!.Trim();
        }
        if (string.IsNullOrWhiteSpace(generatedBy))
        {
            generatedBy = "Authorized Officer";
        }

        string generatedByTitle = string.Empty;
        if (currentUser != null && targetTenantId.HasValue && targetTenantId.Value != Guid.Empty)
        {
            try
            {
                var member = await _tenantMemberRepository.GetByTenantAndUserAsync(targetTenantId.Value, currentUser.Id, cancellationToken);
                if (member != null)
                {
                    var candidateTitle = !string.IsNullOrWhiteSpace(member.Designation)
                        ? member.Designation.Trim()
                        : (!string.IsNullOrWhiteSpace(member.Position)
                            ? member.Position.Trim()
                            : (member.JobTitle?.Trim() ?? string.Empty));
                    if (!User.IsPlaceholderDisplayName(candidateTitle))
                    {
                        generatedByTitle = candidateTitle;
                    }
                }
            }
            catch
            {
                // Keep blank
            }
        }

        DateTime filterStart = request.StartDate?.Date ?? new DateTime(DateTime.UtcNow.Year, DateTime.UtcNow.Month, 1);
        DateTime filterEnd = request.EndDate?.Date.AddDays(1).AddTicks(-1) ?? DateTime.UtcNow.Date.AddDays(1).AddTicks(-1);
        string normalizedCode = string.IsNullOrWhiteSpace(request.Code)
            ? ReportConstants.ArtaCsmExt.Code
            : request.Code.Trim().ToUpperInvariant();
        string trimmedSecondary = request.SecondaryFilter?.Trim() ?? "all";

        // Row 89: Exam Masterlist (.xlsx) export following official NTC 9_ExamMasterlist.xlsx format/sequence
        if (string.Equals(normalizedCode, ReportConstants.ExamMst01.Code, StringComparison.OrdinalIgnoreCase))
        {
            var examApps = new List<ApplicationSummaryDto>();
            if (!skipAllGlobalOperationalData)
            {
                int page = 1;
                while (examApps.Count < ReportConstants.MaxSafetyRecordThreshold)
                {
                    var pagedApps = await _applicationRepository.GetPagedApplicationSummaryDtosAsync(
                        pageNumber: page,
                        pageSize: ReportConstants.DefaultBatchPageSize,
                        tenantId: targetTenantId,
                        tenantIds: allowedGlobalTenantIds,
                        cancellationToken: cancellationToken);
                    var batch = pagedApps?.Items;
                    if (batch == null || batch.Count == 0) break;
                    examApps.AddRange(batch);
                    if (pagedApps == null || !pagedApps.HasNextPage || examApps.Count >= pagedApps.TotalCount) break;
                    page++;
                }
            }

            var filteredExamApps = examApps
                .Where(a => a.CreatedAt >= filterStart && a.CreatedAt <= filterEnd)
                .Where(a =>
                {
                    var cat = (a.ServiceCategory ?? string.Empty).ToUpperInvariant();
                    var svc = (a.ServiceName ?? string.Empty).ToUpperInvariant();
                    return cat.Contains("EXAM") || svc.Contains("EXAMINATION") || svc.Contains("ADMISSION SLIP");
                })
                .ToList();

            if (!string.IsNullOrWhiteSpace(trimmedSecondary) &&
                !string.Equals(trimmedSecondary, "all", StringComparison.OrdinalIgnoreCase))
            {
                filteredExamApps = filteredExamApps.Where(a =>
                    (a.ServiceVariantName != null && a.ServiceVariantName.Contains(trimmedSecondary, StringComparison.OrdinalIgnoreCase)) ||
                    (a.Element != null && a.Element.Contains(trimmedSecondary, StringComparison.OrdinalIgnoreCase)) ||
                    (a.ServiceName != null && a.ServiceName.Contains(trimmedSecondary, StringComparison.OrdinalIgnoreCase)))
                    .ToList();
            }

            string examPeriod = !string.IsNullOrWhiteSpace(request.Period)
                ? request.Period.Trim()
                : $"{filterStart:MMMM d} - {filterEnd:MMMM d, yyyy}";

            var examDocData = new StatutoryReportDocumentData
            {
                Code = ReportConstants.ExamMst01.Code,
                Format = ReportConstants.FormatNtcSheet,
                Title = ReportConstants.ExamMst01.Title,
                Agency = ReportConstants.ExamMst01.Agency,
                Frequency = ReportConstants.ExamMst01.Frequency,
                LegalBasis = ReportConstants.ExamMst01.LegalBasis,
                TenantName = tenantDisplayName,
                Period = examPeriod,
                StartDate = filterStart.ToString("yyyy-MM-dd"),
                EndDate = filterEnd.ToString("yyyy-MM-dd"),
                GeneratedBy = generatedBy,
                GeneratedByTitle = generatedByTitle,
                GeneratedAt = DateTime.UtcNow,
                RegionalOfficeAddress = regionalOfficeAddress,
                Signatories = reportSignatories,
                SecondaryFilter = trimmedSecondary,
                Applications = filteredExamApps
            };

            byte[] examExcelBytes = ExamMasterlistExcelGenerator.GenerateExcel(examDocData);
            string examFileName = $"NTC_Exam_Masterlist_{examDocData.StartDate}_to_{examDocData.EndDate}.xlsx".Replace(" ", "_");
            return ApiResponse<StatutoryReportExcelResult>.Success(new StatutoryReportExcelResult(examExcelBytes, examFileName));
        }

        var allFeedback = skipAllGlobalOperationalData
            ? new List<EDGE.Domain.Entities.Feedback>()
            : await _feedbackRepository.GetByTenantAsync(targetTenantId, cancellationToken);

        if (restrictedTenantIds.Count > 0)
        {
            allFeedback = allFeedback
                .Where(f => !f.TenantId.HasValue || !restrictedTenantIds.Contains(f.TenantId.Value))
                .ToList();
        }

        var filteredFeedback = allFeedback
            .Where(f => f.CreatedAt >= filterStart && f.CreatedAt <= filterEnd)
            .ToList();

        // Load applications only when feedback links to applications or field office filter is applied
        var appsById = new Dictionary<Guid, ApplicationSummaryDto>();
        string? fieldOfficeFilterLabel = null;
        bool hasLinkedApps = filteredFeedback.Any(f => f.ApplicationId.HasValue);
        bool hasFieldOfficeFilter = !string.IsNullOrWhiteSpace(request.FieldOffices) &&
                                    !string.Equals(request.FieldOffices.Trim(), "all", StringComparison.OrdinalIgnoreCase);

        if (!skipAllGlobalOperationalData && (hasLinkedApps || hasFieldOfficeFilter))
        {
            var tenantApps = new List<ApplicationSummaryDto>();
            int page = 1;
            while (tenantApps.Count < ReportConstants.MaxSafetyRecordThreshold)
            {
                var pagedApps = await _applicationRepository.GetPagedApplicationSummaryDtosAsync(
                    pageNumber: page,
                    pageSize: ReportConstants.DefaultBatchPageSize,
                    tenantId: targetTenantId,
                    tenantIds: allowedGlobalTenantIds,
                    cancellationToken: cancellationToken);
                var batch = pagedApps?.Items;
                if (batch == null || batch.Count == 0) break;
                tenantApps.AddRange(batch);
                if (pagedApps == null || !pagedApps.HasNextPage || tenantApps.Count >= pagedApps.TotalCount) break;
                page++;
            }

            foreach (var app in tenantApps)
            {
                appsById[app.Id] = app;
            }

            if (hasFieldOfficeFilter)
            {
                var selectedTokens = request.FieldOffices!
                    .Split(new[] { ',', ';', '|' }, StringSplitOptions.RemoveEmptyEntries)
                    .Select(s => s.Trim())
                    .Where(s => s.Length > 0)
                    .ToList();

                if (selectedTokens.Count > 0)
                {
                    fieldOfficeFilterLabel = string.Join(", ", selectedTokens);
                    var selectedSet = new HashSet<string>(selectedTokens, StringComparer.OrdinalIgnoreCase);

                    bool includesMainOffice = selectedTokens.Any(t =>
                        t.Contains("Main Office", StringComparison.OrdinalIgnoreCase) ||
                        string.Equals(t, "MainOffice", StringComparison.OrdinalIgnoreCase) ||
                        (!string.IsNullOrWhiteSpace(tenantDisplayName) && string.Equals(t, tenantDisplayName, StringComparison.OrdinalIgnoreCase))) ||
                        loadedTenantFieldOffices.Any(fo =>
                            (fo.Category.ToString().Contains("Main", StringComparison.OrdinalIgnoreCase) || fo.Name.Contains("Main Office", StringComparison.OrdinalIgnoreCase)) &&
                            (selectedSet.Contains(fo.Name) || selectedSet.Contains(fo.Code) || selectedSet.Contains(fo.Id.ToString())));

                    bool MatchesOffice(ApplicationSummaryDto app)
                    {
                        var appOffice = (app.Office ?? string.Empty).Trim();
                        if (string.IsNullOrEmpty(appOffice) ||
                            (!string.IsNullOrWhiteSpace(tenantDisplayName) && string.Equals(appOffice, tenantDisplayName, StringComparison.OrdinalIgnoreCase)) ||
                            appOffice.Contains("Main Office", StringComparison.OrdinalIgnoreCase))
                        {
                            return includesMainOffice;
                        }
                        if (selectedSet.Contains(appOffice)) return true;
                        foreach (var fo in loadedTenantFieldOffices)
                        {
                            bool isMainFo = fo.Category.ToString().Contains("Main", StringComparison.OrdinalIgnoreCase) ||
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

                    filteredFeedback = filteredFeedback.Where(f =>
                    {
                        if (!f.ApplicationId.HasValue) return includesMainOffice;
                        if (appsById.TryGetValue(f.ApplicationId.Value, out var app))
                        {
                            return MatchesOffice(app);
                        }
                        return includesMainOffice;
                    }).ToList();
                }
            }
        }

        var artaCsmData = ArtaCsmReportAggregator.Aggregate(filteredFeedback, appsById, trimmedSecondary);

        var matchedTemplate = string.Equals(normalizedCode, ReportConstants.Csmr8888.Code, StringComparison.OrdinalIgnoreCase)
            ? ReportConstants.Csmr8888
            : ReportConstants.ArtaCsmExt;

        string effectivePeriod = !string.IsNullOrWhiteSpace(request.Period)
            ? request.Period.Trim()
            : $"{filterStart:MMMM d} - {filterEnd:MMMM d, yyyy}";

        var documentData = new StatutoryReportDocumentData
        {
            Code = matchedTemplate.Code,
            Format = ReportConstants.FormatStandard,
            Title = matchedTemplate.Title,
            Agency = matchedTemplate.Agency,
            Frequency = matchedTemplate.Frequency,
            LegalBasis = matchedTemplate.LegalBasis,
            TenantName = tenantDisplayName,
            Period = effectivePeriod,
            StartDate = filterStart.ToString("yyyy-MM-dd"),
            EndDate = filterEnd.ToString("yyyy-MM-dd"),
            GeneratedBy = generatedBy,
            GeneratedByTitle = generatedByTitle,
            GeneratedAt = DateTime.UtcNow,
            RegionalOfficeAddress = regionalOfficeAddress,
            Signatories = reportSignatories,
            SecondaryFilter = trimmedSecondary,
            FieldOfficeFilter = fieldOfficeFilterLabel,
            FeedbackCount = artaCsmData.TotalRespondents,
            AverageCsat = filteredFeedback.Count > 0 ? filteredFeedback.Average(f => f.Rating) : 5.0,
            ArtaCsmData = artaCsmData
        };

        byte[] excelBytes = _excelGenerator.GenerateExcel(documentData);
        string safeFileName = $"{documentData.Code}_{documentData.StartDate}_to_{documentData.EndDate}.xlsx".Replace(" ", "_");

        return ApiResponse<StatutoryReportExcelResult>.Success(new StatutoryReportExcelResult(excelBytes, safeFileName));
    }
}
