using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Domain.Authorization;
using EDGE.Domain.Constants;
using EDGE.Domain.Enums;
using EDGE.Application.Applicants.Dtos;
using EDGE.Application.Applications.Common;
using EDGE.Application.Applications.Dtos;
using EDGE.Application.Applications.Helpers;
using EDGE.Application.Common.Helpers;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;

namespace EDGE.Application.Applications.Queries.GetApplicationById;

public class GetApplicationByIdQueryHandler : IRequestHandler<GetApplicationByIdQuery, ApiResponse<ApplicationDto>>
{
    private readonly IApplicationFullRepository _repository;
    private readonly ITenantDataVisibilityService? _tenantDataVisibilityService;
    private readonly ITenantContextService? _tenantContextService;
    private readonly IUserAuthorizationService? _userAuthService;
    private readonly ICurrentUserService? _currentUserService;
    private readonly IServiceVariantRepository? _serviceVariantRepository;
    private readonly IRegionalConfigurationService? _regionalConfigurationService;
    private readonly IUserRepository? _userRepository;
    private readonly ITenantMemberRepository? _tenantMemberRepository;
    private readonly IServiceNoteRepository? _serviceNoteRepository;

    public GetApplicationByIdQueryHandler(
        IApplicationFullRepository repository,
        ITenantDataVisibilityService? tenantDataVisibilityService = null,
        ITenantContextService? tenantContextService = null,
        IUserAuthorizationService? userAuthService = null,
        ICurrentUserService? currentUserService = null,
        IServiceVariantRepository? serviceVariantRepository = null,
        IRegionalConfigurationService? regionalConfigurationService = null,
        IUserRepository? userRepository = null,
        ITenantMemberRepository? tenantMemberRepository = null,
        IServiceNoteRepository? serviceNoteRepository = null)
    {
        _repository = repository;
        _tenantDataVisibilityService = tenantDataVisibilityService;
        _tenantContextService = tenantContextService;
        _userAuthService = userAuthService;
        _currentUserService = currentUserService;
        _serviceVariantRepository = serviceVariantRepository;
        _regionalConfigurationService = regionalConfigurationService;
        _userRepository = userRepository;
        _tenantMemberRepository = tenantMemberRepository;
        _serviceNoteRepository = serviceNoteRepository;
    }

    private static string? FormatServiceVariantType(ServiceVariantType? type)
    {
        if (type == null || type == ServiceVariantType.NA)
        {
            return null;
        }

        return type.Value switch
        {
            ServiceVariantType.FirstTaker => "First Taker",
            ServiceVariantType.CivicActionGroup => "Civic Action Group",
            _ => type.Value.ToString()
        };
    }

    public async Task<ApiResponse<ApplicationDto>> Handle(GetApplicationByIdQuery request, CancellationToken cancellationToken)
    {
        var app = await _repository.GetByIdWithDetailsAsync(request.Id, asNoTracking: true, cancellationToken);
        if (app == null)
        {
            return ApiResponse<ApplicationDto>.Fail($"Application with ID {request.Id} was not found.");
        }

        if (app.TenantId != Guid.Empty &&
            _tenantDataVisibilityService != null &&
            !await _tenantDataVisibilityService.CanCurrentUserViewTenantOperationalDataAsync(app.TenantId, cancellationToken))
        {
            return ApiResponse<ApplicationDto>.Fail("403 Forbidden: This regional office has restricted System Admin access to its operational and transaction data.");
        }

        // Cross-region privacy isolation: regional staff can only read full application records belonging to their assigned region(s);
        // non-staff authenticated users can only read their own applications.
        bool isStaffCaller = false;
        if (app.TenantId != Guid.Empty && _tenantContextService != null)
        {
            var isSuperAdmin = await _tenantContextService.IsCurrentUserSuperAdminAsync(cancellationToken);
            if (isSuperAdmin)
            {
                isStaffCaller = true;
            }
            else
            {
                var isTenantMember = await _tenantContextService.IsUserActiveMemberAsync(app.TenantId, cancellationToken);
                if (isTenantMember)
                {
                    isStaffCaller = true;
                }
                else
                {
                    var activeTenantIds = await _tenantContextService.GetUserActiveTenantIdsAsync(cancellationToken);
                    var authUserId = _currentUserService?.UserId;
                    var userEmail = _currentUserService?.Email;
                    bool isOwner = false;

                    if (!string.IsNullOrWhiteSpace(authUserId))
                    {
                        isOwner =
                            string.Equals(app.User?.AuthUserId, authUserId, StringComparison.OrdinalIgnoreCase) ||
                            (app.ApplicationApplicants ?? Enumerable.Empty<Domain.Entities.ApplicationApplicant>())
                                .Any(aa => string.Equals(aa.Applicant?.User?.AuthUserId, authUserId, StringComparison.OrdinalIgnoreCase));
                    }

                    if (!isOwner && !string.IsNullOrWhiteSpace(userEmail))
                    {
                        isOwner =
                            string.Equals(app.User?.Email, userEmail, StringComparison.OrdinalIgnoreCase) ||
                            (app.ApplicationApplicants ?? Enumerable.Empty<Domain.Entities.ApplicationApplicant>())
                                .Any(aa =>
                                    string.Equals(aa.Applicant?.User?.Email, userEmail, StringComparison.OrdinalIgnoreCase) ||
                                    string.Equals(aa.Applicant?.ApplicantDetail?.EmailAddress, userEmail, StringComparison.OrdinalIgnoreCase));
                    }

                    var isAuthenticatedCaller = _currentUserService != null &&
                        (!string.IsNullOrWhiteSpace(authUserId) || !string.IsNullOrWhiteSpace(userEmail));
                    if (activeTenantIds.Count > 0 || (isAuthenticatedCaller && !isOwner))
                    {
                        return ApiResponse<ApplicationDto>.Fail("403 Forbidden: You do not have permission to view applications belonging to another regional office.");
                    }
                }
            }
        }

        var primaryApplicant = (app.ApplicationApplicants ?? Enumerable.Empty<Domain.Entities.ApplicationApplicant>())
            .OrderBy(aa => aa.SequenceOrder)
            .Select(aa => aa.Applicant)
            .FirstOrDefault(a => a != null);
        var primaryService = primaryApplicant?.Service
            ?? (app.ApplicationApplicants ?? Enumerable.Empty<Domain.Entities.ApplicationApplicant>())
                .Select(aa => aa.Applicant?.Service)
                .FirstOrDefault(s => s != null);
        var primaryVariant = primaryApplicant?.ServiceVariant
            ?? (app.ApplicationApplicants ?? Enumerable.Empty<Domain.Entities.ApplicationApplicant>())
                .Select(aa => aa.Applicant?.ServiceVariant)
                .FirstOrDefault(v => v != null);
        var primarySecondaryVariant = primaryApplicant?.SecondaryServiceVariant;
        var primaryIncludeMod = primaryApplicant?.IncludeModification ?? false;
        var primaryIncludeDup = primaryApplicant?.IncludeDuplicate ?? false;
        var primaryCombinationLabel = CombinationApplicationPolicyHelper.FormatCombinationLabel(
            primaryVariant?.Type,
            primaryIncludeMod,
            primaryIncludeDup,
            primaryVariant?.Description);
        var primaryArtaTier = CombinationApplicationPolicyHelper.ResolveArtaProcessingTier(
            primaryService?.ServiceCategory?.Type,
            primaryService?.Code,
            primaryService?.Name,
            primaryVariant?.Type,
            primaryIncludeMod,
            primaryIncludeDup);
        var activeOrdersOfPayment = (app.OrdersOfPayment ?? Enumerable.Empty<Domain.Entities.OrderOfPayment>())
            .Where(o => o.Status != Domain.Enums.OpStatus.Returned)
            .ToList();
        var hasUnpaidOp = activeOrdersOfPayment.Any(o => o.Status == Domain.Enums.OpStatus.Billed || o.Status == Domain.Enums.OpStatus.Processing);
        var effectiveStatus = (app.Status == Domain.Enums.ApplicationStatus.ForIssuance && hasUnpaidOp)
            ? Domain.Enums.ApplicationStatus.PendingPayment
            : app.Status;

        var paidOp = activeOrdersOfPayment
            .OrderByDescending(o => o.PaidAt ?? o.CreatedAt)
            .FirstOrDefault(o => o.Status == Domain.Enums.OpStatus.Paid || !string.IsNullOrWhiteSpace(o.OfficialReceiptNumber));

        var regionalSignatories = await _repository.GetRegionalSignatoriesAsync(app.TenantId, app.RegionId, cancellationToken);
        RegionalConfigurationDto? regionalConfigForSignatories = null;
        if (_regionalConfigurationService != null && app.TenantId != Guid.Empty)
        {
            try
            {
                regionalConfigForSignatories = await _regionalConfigurationService.GetConfigurationAsync(app.TenantId, cancellationToken);
            }
            catch
            {
                // Keep application detail loading resilient if regional config fails
            }
        }

        var soaApprovingOfficersById = new System.Collections.Generic.Dictionary<Guid, ResolvedSoaApprovingOfficer>();
        if (_userRepository != null && app.StatementsOfAccount != null)
        {
            var distinctApproverIds = app.StatementsOfAccount
                .Where(s => !s.IsDeleted && s.ApprovedByUserId.HasValue && s.ApprovedByUserId.Value != Guid.Empty)
                .Select(s => s.ApprovedByUserId!.Value)
                .Distinct()
                .ToList();

            foreach (var approverId in distinctApproverIds)
            {
                try
                {
                    var approverUser = await _userRepository.GetByIdAsync(approverId, cancellationToken);
                    if (approverUser == null) continue;

                    string? title = null;
                    string? roleName = null;
                    if (_tenantMemberRepository != null)
                    {
                        var memberships = await _tenantMemberRepository.GetMembersByUserAsync(approverId, cancellationToken);
                        var activeMember = memberships
                            .Where(m => !m.IsDeleted && !m.IsVacant)
                            .OrderByDescending(m => app.TenantId != Guid.Empty && m.TenantId == app.TenantId)
                            .FirstOrDefault();
                        if (activeMember != null)
                        {
                            title = !string.IsNullOrWhiteSpace(activeMember.Designation)
                                ? activeMember.Designation
                                : (!string.IsNullOrWhiteSpace(activeMember.Position)
                                    ? activeMember.Position
                                    : (!string.IsNullOrWhiteSpace(activeMember.JobTitle)
                                        ? activeMember.JobTitle
                                        : activeMember.Role?.Name));
                            roleName = activeMember.Role?.Name;
                        }
                    }

                    var fullName = approverUser.GetFullName();
                    if (!string.IsNullOrWhiteSpace(fullName))
                    {
                        soaApprovingOfficersById[approverId] = new ResolvedSoaApprovingOfficer(
                            UserId: approverUser.Id,
                            FullName: fullName,
                            Title: title,
                            RoleName: roleName,
                            ESignature: approverUser.ESignature);
                    }
                }
                catch
                {
                    // Never fail application detail lookup on optional approver profile enrichment
                }
            }
        }

        var rawOrSources = (app.OrdersOfPayment ?? Enumerable.Empty<Domain.Entities.OrderOfPayment>())
            .Where(o => o.Status != Domain.Enums.OpStatus.Returned)
            .Select(o => o.OfficialReceiptNumber)
            .Concat((app.IssuedDocumentDetails ?? Enumerable.Empty<Domain.Entities.IssuedDocumentDetail>()).Select(d => d.OfficialReceiptNumber))
            .Concat((app.OrdersOfPayment ?? Enumerable.Empty<Domain.Entities.OrderOfPayment>())
                .Where(o => o.Status != Domain.Enums.OpStatus.Returned)
                .SelectMany(o => o.Histories ?? Enumerable.Empty<Domain.Entities.OpHistory>())
                .Where(h => h.Action == null || (!h.Action.Contains("Returned", StringComparison.OrdinalIgnoreCase) && !h.Action.Contains("Cancel", StringComparison.OrdinalIgnoreCase)))
                .Select(h => h.OfficialReceiptNumber));

        var allOrNumbers = DelimitedStringHelper.ParseDistinctTokens(rawOrSources, comparer: StringComparer.OrdinalIgnoreCase);

        var resolvedOrNumber = allOrNumbers.Count > 0
            ? string.Join(", ", allOrNumbers)
            : paidOp?.OfficialReceiptNumber;

        var resolvedAmountPaid = (paidOp?.AmountReceived > 0)
            ? paidOp.AmountReceived
            : (app.OrdersOfPayment?.Where(o => o.Status == Domain.Enums.OpStatus.Paid || !string.IsNullOrWhiteSpace(o.OfficialReceiptNumber)).Sum(o => o.AmountReceived > 0 ? o.AmountReceived : o.AmountDue));

        var allHistories = (app.Histories ?? Enumerable.Empty<Domain.Entities.ApplicationHistory>())
            .Select(h => new { h.PerformedByUserId, h.StaffName, h.StaffRole, h.Action, Remarks = (string?)h.Remarks, ToStatus = (Domain.Enums.ApplicationStatus?)h.ToStatus, h.Timestamp })
            .Concat((app.StatementsOfAccount ?? Enumerable.Empty<Domain.Entities.StatementOfAccount>())
                .SelectMany(s => s.Histories ?? Enumerable.Empty<Domain.Entities.SoaHistory>())
                .Select(sh => new { sh.PerformedByUserId, sh.StaffName, sh.StaffRole, sh.Action, Remarks = (string?)sh.Remarks, ToStatus = (Domain.Enums.ApplicationStatus?)null, sh.Timestamp }))
            .OrderByDescending(h => h.Timestamp)
            .ToList();

        string? resolvedEvaluatorName = null;
        Guid? resolvedEvaluatorId = null;
        foreach (var h in allHistories)
        {
            var act = h.Action ?? string.Empty;
            var rem = h.Remarks ?? string.Empty;
            var role = h.StaffRole ?? string.Empty;

            bool isNonWorkflowUtility =
                act.Contains("Pinned", StringComparison.OrdinalIgnoreCase) ||
                act.Contains("Unpinned", StringComparison.OrdinalIgnoreCase) ||
                act.Contains("Archived", StringComparison.OrdinalIgnoreCase) ||
                act.Contains("Unarchived", StringComparison.OrdinalIgnoreCase) ||
                act.Equals("Application Record Edited", StringComparison.OrdinalIgnoreCase);
            if (isNonWorkflowUtility)
            {
                continue;
            }

            bool isRelease = act.Contains("Released", StringComparison.OrdinalIgnoreCase) ||
                             act.Contains("Returned to Queue", StringComparison.OrdinalIgnoreCase) ||
                             rem.Contains("Released by", StringComparison.OrdinalIgnoreCase) ||
                             rem.Contains("Returned to queue", StringComparison.OrdinalIgnoreCase);
            if (isRelease && !role.Contains("Accountant", StringComparison.OrdinalIgnoreCase) && !role.Contains("Cashier", StringComparison.OrdinalIgnoreCase))
            {
                break;
            }

            bool isEvaluatorHistory =
                !string.IsNullOrWhiteSpace(h.StaffName) &&
                !role.Contains("Accountant", StringComparison.OrdinalIgnoreCase) &&
                !role.Contains("Cashier", StringComparison.OrdinalIgnoreCase) &&
                !role.Contains("Applicant", StringComparison.OrdinalIgnoreCase) &&
                !act.Contains("Financial Review", StringComparison.OrdinalIgnoreCase) &&
                !act.Contains("Payment Verification", StringComparison.OrdinalIgnoreCase) &&
                (h.ToStatus == Domain.Enums.ApplicationStatus.ForAccountant ||
                 h.ToStatus == Domain.Enums.ApplicationStatus.Evaluating ||
                 role.Contains("Evaluator", StringComparison.OrdinalIgnoreCase) ||
                 role.Contains("Engineer", StringComparison.OrdinalIgnoreCase) ||
                 role.Contains("Return Officer", StringComparison.OrdinalIgnoreCase) ||
                 act.Contains("Evaluation", StringComparison.OrdinalIgnoreCase) ||
                 act.Contains("Returned with Notice", StringComparison.OrdinalIgnoreCase) ||
                 act.Contains("SOA", StringComparison.OrdinalIgnoreCase));

            if (isEvaluatorHistory)
            {
                resolvedEvaluatorName = h.StaffName;
                resolvedEvaluatorId = h.PerformedByUserId;
                break;
            }
        }

        var evaluatorHistory = allHistories.FirstOrDefault(h =>
            !string.IsNullOrWhiteSpace(h.StaffName) &&
            string.Equals(h.StaffName, resolvedEvaluatorName, StringComparison.OrdinalIgnoreCase));

        string? actualEvaluatorDesignation = SignatoryTitleResolver.TryResolveConfiguredTitleForName(
            resolvedEvaluatorName,
            regionalConfigForSignatories?.ReportSignatories);
        if (string.IsNullOrWhiteSpace(actualEvaluatorDesignation) &&
            resolvedEvaluatorId.HasValue &&
            resolvedEvaluatorId.Value != Guid.Empty &&
            _tenantMemberRepository != null)
        {
            try
            {
                var evalMemberships = await _tenantMemberRepository.GetMembersByUserAsync(resolvedEvaluatorId.Value, cancellationToken);
                var activeEvalMember = evalMemberships
                    .Where(m => !m.IsDeleted && !m.IsVacant)
                    .OrderByDescending(m => app.TenantId != Guid.Empty && m.TenantId == app.TenantId)
                    .FirstOrDefault();
                if (activeEvalMember != null)
                {
                    actualEvaluatorDesignation = !string.IsNullOrWhiteSpace(activeEvalMember.Designation)
                        ? activeEvalMember.Designation.Trim()
                        : (!string.IsNullOrWhiteSpace(activeEvalMember.Position)
                            ? activeEvalMember.Position.Trim()
                            : (!string.IsNullOrWhiteSpace(activeEvalMember.JobTitle)
                                ? activeEvalMember.JobTitle.Trim()
                                : null));
                }
            }
            catch
            {
                // Keep resilient if optional evaluator member lookup fails
            }
        }

        var resolvedEvaluatorTitle = !string.IsNullOrWhiteSpace(actualEvaluatorDesignation)
            ? actualEvaluatorDesignation
            : regionalSignatories.GetResolvedEvaluatorTitle(evaluatorHistory?.StaffRole);
        var mergedSignatoriesForSummary = SignatoryTitleResolver.MergeWithConfigured(
            regionalSignatories,
            regionalConfigForSignatories?.ReportSignatories);
        var resolvedApproverName = mergedSignatoriesForSummary.GetResolvedApproverName();
        var resolvedApproverTitle = mergedSignatoriesForSummary.GetResolvedApproverTitle();

        var accountantHistory = allHistories.FirstOrDefault(h =>
            !string.IsNullOrWhiteSpace(h.StaffName) &&
            (h.StaffRole == null || (!h.StaffRole.Contains("Evaluator", StringComparison.OrdinalIgnoreCase) && !h.StaffRole.Contains("Engineer", StringComparison.OrdinalIgnoreCase))) &&
            (h.Action == null || (!h.Action.Contains("Forwarded to Accountant", StringComparison.OrdinalIgnoreCase) && !h.Action.Contains("Forward to Accountant", StringComparison.OrdinalIgnoreCase) && !h.Action.Contains("Approved & Forwarded", StringComparison.OrdinalIgnoreCase) && !h.Action.Contains("Re-submitted to Accountant", StringComparison.OrdinalIgnoreCase) && !h.Action.Contains("Status updated to ForAccountant", StringComparison.OrdinalIgnoreCase) && !h.Action.Contains("Order of Payment initialized", StringComparison.OrdinalIgnoreCase) && !h.Action.Contains("Assessment approved by Evaluator", StringComparison.OrdinalIgnoreCase))) &&
            (h.Remarks == null || (!h.Remarks.Contains("Forwarded to Accountant", StringComparison.OrdinalIgnoreCase) && !h.Remarks.Contains("Endorsed for Order of Payment review", StringComparison.OrdinalIgnoreCase))) &&
            ((h.StaffRole != null && h.StaffRole.Contains("Accountant", StringComparison.OrdinalIgnoreCase)) ||
             (h.Action != null && (h.Action.Contains("Financial Review", StringComparison.OrdinalIgnoreCase) || h.Action.Contains("SOA Approved by Accountant", StringComparison.OrdinalIgnoreCase) || h.Action.Contains("Approved by Accountant", StringComparison.OrdinalIgnoreCase) || h.Action.Contains("Returned by Accountant", StringComparison.OrdinalIgnoreCase) || (h.Action.Contains("Take Application", StringComparison.OrdinalIgnoreCase) && h.ToStatus == Domain.Enums.ApplicationStatus.ForAccountant))) ||
             (h.Remarks != null && (h.Remarks.Contains("Financial review", StringComparison.OrdinalIgnoreCase) || h.Remarks.Contains("Approved by Accountant", StringComparison.OrdinalIgnoreCase) || h.Remarks.Contains("Returned by Accountant", StringComparison.OrdinalIgnoreCase)))));

        var resolvedAccountingOfficer = accountantHistory?.StaffName;
        var resolvedAccountingOfficerId = accountantHistory?.PerformedByUserId;

        var cashierHistory = allHistories.FirstOrDefault(h =>
            !string.IsNullOrWhiteSpace(h.StaffName) &&
            (h.StaffRole == null || (!h.StaffRole.Contains("Accountant", StringComparison.OrdinalIgnoreCase) && !h.StaffRole.Contains("Evaluator", StringComparison.OrdinalIgnoreCase))) &&
            (h.Action == null || (!h.Action.Contains("Forwarded to Cashier", StringComparison.OrdinalIgnoreCase) && !h.Action.Contains("Forward to Cashier", StringComparison.OrdinalIgnoreCase))) &&
            ((h.StaffRole != null && h.StaffRole.Contains("Cashier", StringComparison.OrdinalIgnoreCase)) ||
             (h.Action != null && (h.Action.Contains("Payment Verification", StringComparison.OrdinalIgnoreCase) || h.Action.Contains("Official Receipt", StringComparison.OrdinalIgnoreCase) || h.Action.Contains("OR Issued", StringComparison.OrdinalIgnoreCase) || (h.Action.Contains("Take Application", StringComparison.OrdinalIgnoreCase) && h.ToStatus == Domain.Enums.ApplicationStatus.PendingPayment))) ||
             (h.Remarks != null && (h.Remarks.Contains("Payment verification", StringComparison.OrdinalIgnoreCase) || h.Remarks.Contains("Official receipt", StringComparison.OrdinalIgnoreCase)))));

        var resolvedCashierOfficer = cashierHistory?.StaffName;
        var resolvedCashierOfficerId = cashierHistory?.PerformedByUserId;

        var issuingHistory = allHistories.FirstOrDefault(h =>
            h.ToStatus == Domain.Enums.ApplicationStatus.Completed ||
            (h.Action != null && (
                h.Action.Contains("Document & License issued", StringComparison.OrdinalIgnoreCase) ||
                h.Action.Contains("Document Issuance", StringComparison.OrdinalIgnoreCase) ||
                h.Action.Contains("License issued", StringComparison.OrdinalIgnoreCase) ||
                h.Action.Contains("issued by", StringComparison.OrdinalIgnoreCase))));

        var latestIssuedDoc = (app.IssuedDocumentDetails ?? Enumerable.Empty<Domain.Entities.IssuedDocumentDetail>())
            .Where(d => !d.IsDeleted)
            .OrderByDescending(d => d.LastModifiedAt ?? d.IssueDate)
            .FirstOrDefault();

        bool canViewDraftIssuedDocs = true;
        if (effectiveStatus != Domain.Enums.ApplicationStatus.Completed &&
            effectiveStatus != Domain.Enums.ApplicationStatus.Approved &&
            latestIssuedDoc != null &&
            latestIssuedDoc.ApprovalStage != Domain.Enums.IssuanceApprovalStage.Released)
        {
            if (_tenantContextService != null)
            {
                var isStaff = await _tenantContextService.IsCurrentUserSuperAdminAsync(cancellationToken)
                    || (app.TenantId != Guid.Empty && await _tenantContextService.IsUserActiveMemberAsync(app.TenantId, cancellationToken));
                if (!isStaff && _userAuthService != null)
                {
                    isStaff = await _userAuthService.HasAnyPermissionAsync(new[]
                    {
                        Domain.Authorization.Permissions.IssueApplication,
                        Domain.Authorization.Permissions.EvaluateApplication,
                        Domain.Authorization.Permissions.ApproveApplication,
                        Domain.Authorization.Permissions.ViewAllApplications
                    }, cancellationToken);
                }
                canViewDraftIssuedDocs = isStaff;
            }
        }

        var visibleIssuedDocs = (app.IssuedDocumentDetails ?? Enumerable.Empty<Domain.Entities.IssuedDocumentDetail>())
            .Where(d => !d.IsDeleted && (canViewDraftIssuedDocs || d.ApprovalStage == Domain.Enums.IssuanceApprovalStage.Released))
            .ToList();
        var primaryVisibleDoc = visibleIssuedDocs.OrderByDescending(d => d.LastModifiedAt ?? d.IssueDate).FirstOrDefault();

        var resolvedIssuingOfficer = primaryVisibleDoc?.IssuedByStaffName ?? issuingHistory?.StaffName;
        var resolvedIssuingOfficerId = primaryVisibleDoc?.IssuedByUserId ?? issuingHistory?.PerformedByUserId;

        // Scoped cross-region renewal lineage: expose ONLY minimal prior license reference metadata
        // for the specific license being renewed (never remarks, SOAs, OPs, ORs, attachments, or unrelated apps).
        PriorLicenseSummaryDto? priorLicenseSummary = null;
        if (app.RenewedFromApplicationId.HasValue && app.RenewedFromApplicationId.Value != Guid.Empty)
        {
            var priorApp = await _repository.GetByIdWithDetailsAsync(
                app.RenewedFromApplicationId.Value,
                asNoTracking: true,
                cancellationToken);
            if (priorApp != null)
            {
                var priorIssued = (priorApp.IssuedDocumentDetails ?? Enumerable.Empty<Domain.Entities.IssuedDocumentDetail>())
                    .Where(d => !d.IsDeleted)
                    .OrderByDescending(d => d.LastModifiedAt ?? d.IssueDate)
                    .FirstOrDefault();
                var priorService = (priorApp.ApplicationApplicants ?? Enumerable.Empty<Domain.Entities.ApplicationApplicant>())
                    .OrderBy(aa => aa.SequenceOrder)
                    .Select(aa => aa.Applicant?.Service?.Name)
                    .FirstOrDefault(n => !string.IsNullOrWhiteSpace(n));

                priorLicenseSummary = new PriorLicenseSummaryDto
                {
                    ApplicationId = priorApp.Id,
                    ReferenceNumber = priorApp.ReferenceNumber ?? priorApp.ApplicationNumber,
                    IssuingRegionName = priorApp.Tenant?.Name ?? priorApp.Office,
                    LicenseNumber = priorIssued?.LicenseNumber ?? priorIssued?.FormNumber,
                    DocumentType = priorIssued?.DocumentType,
                    ServiceName = priorService,
                    CallSign = priorIssued?.CallSign,
                    IssueDate = priorIssued?.IssueDate,
                    ExpiryDate = priorIssued?.ExpiryDate,
                    Status = priorApp.Status.ToString()
                };
            }
        }

        var isInternalReturnStatus = effectiveStatus == Domain.Enums.ApplicationStatus.ReturnedForEvaluation
            || effectiveStatus == Domain.Enums.ApplicationStatus.ReturnedForOp;
        var visibleRemarks = (!isStaffCaller && _tenantContextService != null && isInternalReturnStatus)
            ? null
            : app.Remarks;

        Domain.Entities.ServiceNote? defaultServiceNote = null;
        if (_serviceNoteRepository != null && primaryService != null)
        {
            var serviceNotesCandidates = await _serviceNoteRepository.GetByServiceAsync(
                primaryService.Id,
                primaryVariant?.Id,
                app.TenantId,
                cancellationToken);
            defaultServiceNote = EDGE.Application.ServiceNotes.ServiceNoteDefaultResolver.ResolveDefault(
                serviceNotesCandidates,
                primaryService.Id,
                primaryVariant?.Id,
                app.TenantId);
        }

        var visibleHistories = (!isStaffCaller && _tenantContextService != null)
            ? OfficerHandoffHelper.FilterForClient(app.Histories)
            : (app.Histories ?? Enumerable.Empty<Domain.Entities.ApplicationHistory>())
                .OrderByDescending(h => h.Timestamp)
                .ToList();

        var latestOfficerHandoff = (isStaffCaller || _tenantContextService == null)
            ? OfficerHandoffHelper.ExtractLatestOfficerHandoff(app.Histories)
            : null;

        var isServiceNotesLocked = Commands.UpdateApplicationServiceNotes.UpdateApplicationServiceNotesCommandHandler
            .IsServiceNotesLocked(app, visibleIssuedDocs, primaryVisibleDoc);

        var dto = new ApplicationDto
        {
            Id = app.Id,
            TenantId = app.TenantId,
            ScheduleId = app.ScheduleId,
            ScheduleVenue = app.Schedule?.Venue,
            ScheduleStartDate = app.Schedule?.StartDate,
            ScheduleEndDate = app.Schedule?.EndDate,
            ScheduleStartTime = app.Schedule?.StartTime,
            ScheduleEndTime = app.Schedule?.EndTime,
            RegionId = app.RegionId,
            Office = app.Office ?? (app.Tenant != null ? app.Tenant.Name : null),
            ApplicationNumber = app.ApplicationNumber,
            ReferenceNumber = app.ReferenceNumber,
            Status = effectiveStatus.ToString(),
            Intent = app.Intent.ToString(),
            QueueTab = ApplicationStatusHelper.DetermineQueueTab(effectiveStatus),
            SubmissionMode = app.SubmissionMode.ToString(),
            DataEntryMethod = app.DataEntryMethod?.ToString(),
            EvaluatingOfficer = resolvedEvaluatorName,
            EvaluatingOfficerId = resolvedEvaluatorId,
            AccountingOfficer = resolvedAccountingOfficer,
            AccountingOfficerId = resolvedAccountingOfficerId,
            CashierOfficer = resolvedCashierOfficer,
            CashierOfficerId = resolvedCashierOfficerId,
            IssuingOfficer = resolvedIssuingOfficer,
            IssuingOfficerId = resolvedIssuingOfficerId,
            Remarks = visibleRemarks,
            ServiceNoteId = app.ServiceNoteId ?? defaultServiceNote?.Id,
            ServiceNotes = app.ServiceNotes,
            DefaultServiceNotes = defaultServiceNote?.Notes,
            IsServiceNotesLocked = isServiceNotesLocked,
            LatestOfficerHandoff = latestOfficerHandoff,
            UserId = app.UserId,
            IsGuest = app.IsGuest,
            AssessedAt = app.AssessedAt,
            ConvertedToRegularAt = app.ConvertedToRegularAt,
            AssessmentVersion = app.AssessmentVersion,
            AssessmentRemarks = app.AssessmentRemarks,
            CreatedAt = app.CreatedAt,
            ServiceId = primaryService?.Id,
            ServiceName = primaryService?.Name,
            ServiceCategoryId = primaryService?.ServiceCategoryId,
            ServiceCategory = primaryService?.ServiceCategory?.Name,
            ServiceCategoryName = primaryService?.ServiceCategory?.Name,
            ServiceCategoryCode = primaryService?.ServiceCategory?.Code,
            ServiceVariantId = primaryVariant?.Id,
            ServiceVariantName = primaryVariant?.Description ?? FormatServiceVariantType(primaryVariant?.Type),
            ServiceVariantType = FormatServiceVariantType(primaryVariant?.Type),
            SecondaryServiceVariantId = primaryApplicant?.SecondaryServiceVariantId,
            SecondaryServiceVariantName = primarySecondaryVariant?.Description ?? FormatServiceVariantType(primarySecondaryVariant?.Type),
            IncludeModification = primaryIncludeMod,
            IncludeDuplicate = primaryIncludeDup,
            CombinationLabel = primaryCombinationLabel,
            ArtaProcessingTier = primaryArtaTier,
            OfficialReceiptNumber = hasUnpaidOp ? null : resolvedOrNumber,
            OrNumbers = allOrNumbers,
            AmountPaid = resolvedAmountPaid,
            PaidAt = paidOp?.PaidAt,
            Services = (app.ApplicationApplicants ?? Enumerable.Empty<Domain.Entities.ApplicationApplicant>())
                .OrderBy(aa => aa.SequenceOrder)
                .Where(aa => aa.Applicant?.Service != null)
                .Select(aa => new ApplicationServiceDto
                {
                    Id = aa.ApplicantId,
                    ApplicantId = aa.ApplicantId,
                    ServiceId = aa.Applicant?.ServiceId,
                    ServiceName = aa.Applicant?.Service?.Name,
                    ServiceCategory = aa.Applicant?.Service?.ServiceCategory?.Name,
                    ServiceVariantId = aa.Applicant?.ServiceVariantId,
                    ServiceVariantName = aa.Applicant?.ServiceVariant?.Description ?? FormatServiceVariantType(aa.Applicant?.ServiceVariant?.Type),
                    SecondaryServiceVariantId = aa.Applicant?.SecondaryServiceVariantId,
                    SecondaryServiceVariantName = aa.Applicant?.SecondaryServiceVariant?.Description ?? FormatServiceVariantType(aa.Applicant?.SecondaryServiceVariant?.Type),
                    IncludeModification = aa.Applicant?.IncludeModification ?? false,
                    IncludeDuplicate = aa.Applicant?.IncludeDuplicate ?? false,
                    CombinationLabel = CombinationApplicationPolicyHelper.FormatCombinationLabel(
                        aa.Applicant?.ServiceVariant?.Type,
                        aa.Applicant?.IncludeModification ?? false,
                        aa.Applicant?.IncludeDuplicate ?? false,
                        aa.Applicant?.ServiceVariant?.Description),
                    ArtaProcessingTier = CombinationApplicationPolicyHelper.ResolveArtaProcessingTier(
                        aa.Applicant?.Service?.ServiceCategory?.Type,
                        aa.Applicant?.Service?.Code,
                        aa.Applicant?.Service?.Name,
                        aa.Applicant?.ServiceVariant?.Type,
                        aa.Applicant?.IncludeModification ?? false,
                        aa.Applicant?.IncludeDuplicate ?? false),
                    ApplicationType = FormatServiceVariantType(aa.Applicant?.ServiceVariant?.Type) ?? FormatServiceVariantType(primaryVariant?.Type),
                    SubmissionId = aa.Applicant?.FormSubmission?.Id ?? (app.FormSubmissions ?? Enumerable.Empty<Domain.Entities.FormSubmission>()).FirstOrDefault(fs => fs.ApplicantId == aa.ApplicantId)?.Id
                }).ToList(),
            FilingUser = app.User != null ? new FilingUserDto
            {
                Id = app.User.Id,
                Name = (app.User.FirstName + " " + app.User.LastName).Trim(),
                Email = app.User.Email,
                AccountType = app.User.AccountType.ToString(),
                Company = app.User.CompanyDetail != null ? new CompanyDetailDto
                {
                    Id = app.User.CompanyDetail.Id,
                    BarangayId = app.User.CompanyDetail.BarangayId,
                    BarangayName = app.User.CompanyDetail.Barangay?.Name ?? string.Empty,
                    CityMunicipalityName = app.User.CompanyDetail.Barangay?.Municipality?.Name,
                    ProvinceName = app.User.CompanyDetail.Barangay?.Municipality?.Province?.Name,
                    RegionName = app.User.CompanyDetail.Barangay?.Municipality?.Province?.Region?.Name,
                    Address = app.User.CompanyDetail.Address,
                    Name = app.User.CompanyDetail.Name,
                    RegistrationNumber = app.User.CompanyDetail.RegistrationNumber,
                    ContactNumber = app.User.CompanyDetail.ContactNumber,
                    Email = app.User.CompanyDetail.Email,
                    EntityType = app.User.CompanyDetail.EntityType?.ToString()
                } : null
            } : null,
            FormSubmissions = (app.FormSubmissions ?? Enumerable.Empty<Domain.Entities.FormSubmission>()).Select(fs => new FormSubmissionSummaryDto
            {
                Id = fs.Id,
                FormId = fs.FormId,
                ApplicantId = fs.ApplicantId,
                CreatedAt = fs.CreatedAt
            }).ToList(),
            Requirements = (app.ApplicationRequirements ?? Enumerable.Empty<Domain.Entities.ApplicationRequirement>()).Select(r => new ApplicationRequirementDto
            {
                Id = r.Id,
                ApplicantId = r.ApplicantId,
                RequirementId = r.RequirementId,
                RequirementName = r.Requirement?.Name ?? r.ServiceVariantRequirement?.Requirement?.Name ?? (!string.IsNullOrEmpty(r.Url) ? Path.GetFileName(r.Url) : "Document Requirement"),
                ServiceVariantRequirementId = r.ServiceVariantRequirementId,
                StoredFileId = r.StoredFileId,
                FileName = r.StoredFile?.FileName ?? (!string.IsNullOrEmpty(r.Url) ? Path.GetFileName(r.Url) : null),
                ContentType = r.StoredFile?.ContentType,
                FileSizeBytes = r.StoredFile?.FileSizeBytes,
                Url = r.Url,
                IsApproved = r.IsApproved
            }).ToList(),
            Applicants = (app.ApplicationApplicants ?? Enumerable.Empty<Domain.Entities.ApplicationApplicant>())
                .OrderBy(aa => aa.SequenceOrder)
                .Select(aa =>
            {
                var a = aa.Applicant;
                var resolvedApplicantId = a?.Id ?? aa.ApplicantId;
                var applicantDto = new ApplicantDto
                {
                    Id = resolvedApplicantId,
                    ApplicantId = resolvedApplicantId,
                    SequenceOrder = aa.SequenceOrder,
                    TenantId = a?.TenantId ?? Guid.Empty,
                    UserId = a?.UserId,
                    IsGuest = a?.IsGuest ?? true,
                    ApplicantType = a?.ApplicantType.ToString() ?? "Individual",
                    Status = a?.Status.ToString() ?? "Incomplete",
                    EvaluationRemarks = a?.EvaluationRemarks,
                    ServiceId = a?.ServiceId,
                    ServiceVariantId = a?.ServiceVariantId,
                    ServiceVariantName = a?.ServiceVariant?.Description ?? FormatServiceVariantType(a?.ServiceVariant?.Type) ?? primaryVariant?.Description ?? FormatServiceVariantType(primaryVariant?.Type),
                    SecondaryServiceVariantId = a?.SecondaryServiceVariantId,
                    SecondaryServiceVariantName = a?.SecondaryServiceVariant?.Description ?? FormatServiceVariantType(a?.SecondaryServiceVariant?.Type),
                    IncludeModification = a?.IncludeModification ?? false,
                    IncludeDuplicate = a?.IncludeDuplicate ?? false,
                    CombinationLabel = CombinationApplicationPolicyHelper.FormatCombinationLabel(
                        a?.ServiceVariant?.Type,
                        a?.IncludeModification ?? false,
                        a?.IncludeDuplicate ?? false,
                        a?.ServiceVariant?.Description),
                    ArtaProcessingTier = CombinationApplicationPolicyHelper.ResolveArtaProcessingTier(
                        a?.Service?.ServiceCategory?.Type,
                        a?.Service?.Code,
                        a?.Service?.Name,
                        a?.ServiceVariant?.Type,
                        a?.IncludeModification ?? false,
                        a?.IncludeDuplicate ?? false),
                    ApplicationType = FormatServiceVariantType(a?.ServiceVariant?.Type) ?? FormatServiceVariantType(primaryVariant?.Type),
                    SubmissionId = a?.FormSubmission != null ? a.FormSubmission.Id : (app.FormSubmissions ?? Enumerable.Empty<Domain.Entities.FormSubmission>()).FirstOrDefault(fs => fs.ApplicantId == a?.Id)?.Id
                };

                if (a?.ApplicantDetail != null)
                {
                    var ad = a.ApplicantDetail;
                    var orderedTrails = (app.CorrectionAuditTrails ?? Enumerable.Empty<Domain.Entities.CorrectionAuditTrail>())
                        .OrderByDescending(c => c.CorrectedAt)
                        .ToList();
                    var correctedBarangay = orderedTrails.FirstOrDefault(c => string.Equals(c.FieldName, "Barangay", StringComparison.OrdinalIgnoreCase))?.NewValue;
                    var correctedCity = orderedTrails.FirstOrDefault(c => string.Equals(c.FieldName, "City", StringComparison.OrdinalIgnoreCase))?.NewValue;
                    var correctedProvince = orderedTrails.FirstOrDefault(c => string.Equals(c.FieldName, "Province", StringComparison.OrdinalIgnoreCase))?.NewValue;
                    var correctedRegion = orderedTrails.FirstOrDefault(c => string.Equals(c.FieldName, "Region", StringComparison.OrdinalIgnoreCase))?.NewValue;
                    var correctedCivilStatus = orderedTrails.FirstOrDefault(c => string.Equals(c.FieldName, "CivilStatus", StringComparison.OrdinalIgnoreCase))?.NewValue;

                    applicantDto.Details = new ApplicantDetailDto
                    {
                        Id = ad.Id,
                        BarangayId = ad.BarangayId ?? Guid.Empty,
                        BarangayName = !string.IsNullOrWhiteSpace(correctedBarangay) ? correctedBarangay : (ad.Barangay?.Name ?? string.Empty),
                        CityMunicipalityName = !string.IsNullOrWhiteSpace(correctedCity) ? correctedCity : ad.Barangay?.Municipality?.Name,
                        ProvinceName = !string.IsNullOrWhiteSpace(correctedProvince) ? correctedProvince : ad.Barangay?.Municipality?.Province?.Name,
                        RegionName = !string.IsNullOrWhiteSpace(correctedRegion) ? correctedRegion : ad.Barangay?.Municipality?.Province?.Region?.Name,
                        Address = ad.Address,
                        FirstName = ad.FirstName,
                        MiddleName = ad.MiddleName,
                        LastName = ad.LastName,
                        Suffix = ad.Suffix,
                        Nationality = ad.Nationality,
                        Sex = ad.Sex,
                        CivilStatus = correctedCivilStatus,
                        Height = ad.Height,
                        Weight = ad.Weight,
                        BirthDate = ad.BirthDate,
                        ContactNumber = ad.ContactNumber,
                        EmailAddress = ad.EmailAddress,
                        ZipCode = ad.ZipCode,
                        SchoolAttended = ad.SchoolAttended,
                        CourseTaken = ad.CourseTaken,
                        YearGraduated = ad.YearGraduated,
                        ESignature = ad.ESignature
                    };
                }

                if (a?.CompanyDetail != null || a?.ApplicantDetail?.CompanyDetail != null)
                {
                    var cd = a?.CompanyDetail ?? a?.ApplicantDetail?.CompanyDetail;
                    if (cd != null)
                    {
                        applicantDto.Company = new CompanyDetailDto
                        {
                            Id = cd.Id,
                            BarangayId = cd.BarangayId,
                            BarangayName = cd.Barangay?.Name ?? string.Empty,
                            CityMunicipalityName = cd.Barangay?.Municipality?.Name,
                            ProvinceName = cd.Barangay?.Municipality?.Province?.Name,
                            RegionName = cd.Barangay?.Municipality?.Province?.Region?.Name,
                            Address = cd.Address,
                            Name = cd.Name,
                            RegistrationNumber = cd.RegistrationNumber,
                            ContactNumber = cd.ContactNumber,
                            Email = cd.Email,
                            EntityType = cd.EntityType?.ToString()
                        };
                    }
                }

                if (a != null)
                {
                    var formSubmissionsForApplicant = (app.FormSubmissions ?? Enumerable.Empty<Domain.Entities.FormSubmission>())
                        .Where(fs => fs.ApplicantId == a.Id || ((app.ApplicationApplicants?.Count ?? 0) == 1 && (fs.ApplicantId == Guid.Empty || fs.ApplicantId == app.Id)))
                        .ToList();

                    if (formSubmissionsForApplicant.Count == 0 && (app.ApplicationApplicants?.Count ?? 0) == 1)
                    {
                        formSubmissionsForApplicant = (app.FormSubmissions ?? Enumerable.Empty<Domain.Entities.FormSubmission>()).ToList();
                    }

                    applicantDto.FormFieldValues = formSubmissionsForApplicant
                        .SelectMany(fs => fs.FieldValues ?? Enumerable.Empty<Domain.Entities.FormFieldValue>())
                        .Select(fv => new FormFieldValueDto
                        {
                            FieldId = fv.FieldId,
                            FieldLabel = !string.IsNullOrWhiteSpace(fv.Field?.Label) ? fv.Field.Label : (!string.IsNullOrWhiteSpace(fv.CustomLabel) ? fv.CustomLabel : "Field"),
                            Value = fv.Value
                        })
                        .ToList();

                    if (applicantDto.Details != null && string.IsNullOrWhiteSpace(applicantDto.Details.CivilStatus))
                    {
                        var civilStatusFv = applicantDto.FormFieldValues.FirstOrDefault(fv =>
                            fv != null &&
                            !string.IsNullOrWhiteSpace(fv.Value) &&
                            (fv.FieldId == Guid.Parse("fd000000-0000-0000-0000-000000000042") ||
                             fv.FieldLabel.Contains("civil", StringComparison.OrdinalIgnoreCase) ||
                             fv.FieldLabel.Contains("marital", StringComparison.OrdinalIgnoreCase)))?.Value;
                        if (!string.IsNullOrWhiteSpace(civilStatusFv))
                        {
                            applicantDto.Details.CivilStatus = civilStatusFv.Trim();
                        }
                    }

                    var variantElementsPool = (a?.ServiceVariant?.ServiceVariantElements ?? Enumerable.Empty<Domain.Entities.ServiceVariantElement>())
                        .Concat(primaryVariant?.ServiceVariantElements ?? Enumerable.Empty<Domain.Entities.ServiceVariantElement>())
                        .ToList();

                    var rawApplicantElement = applicantDto.FormFieldValues.FirstOrDefault(fv =>
                        fv != null &&
                        (FormFieldConstants.ElementFieldIds.Contains(fv.FieldId) ||
                        fv.FieldLabel.Contains("element", StringComparison.OrdinalIgnoreCase) ||
                        fv.FieldLabel.Contains("station class", StringComparison.OrdinalIgnoreCase)))?.Value;

                    var applicantElement = ElementDisplayResolver.Resolve(rawApplicantElement, variantElementsPool);

                    if (string.IsNullOrWhiteSpace(applicantElement) && a?.ServiceVariant?.ServiceVariantElements != null && a.ServiceVariant.ServiceVariantElements.Any())
                    {
                        applicantElement = ElementDisplayResolver.FormatVariantElement(a.ServiceVariant.ServiceVariantElements.FirstOrDefault());
                    }

                    applicantDto.Element = applicantElement;

                    if (string.IsNullOrWhiteSpace(applicantDto.ApplicationType))
                    {
                        var appTypeFv = applicantDto.FormFieldValues.FirstOrDefault(fv =>
                            fv != null &&
                            !string.IsNullOrWhiteSpace(fv.Value) &&
                            (fv.FieldId == Guid.Parse("fd000000-0000-0000-0000-000000000007") ||
                             fv.FieldId == Guid.Parse("fd000000-0000-0000-0000-000000000008") ||
                             fv.FieldLabel.Contains("type of application", StringComparison.OrdinalIgnoreCase) ||
                             fv.FieldLabel.Contains("application type", StringComparison.OrdinalIgnoreCase) ||
                             fv.FieldLabel.Contains("examinee type", StringComparison.OrdinalIgnoreCase)))?.Value;
                        if (!string.IsNullOrWhiteSpace(appTypeFv))
                        {
                            applicantDto.ApplicationType = appTypeFv.Trim();
                        }
                    }
                }

                return applicantDto;
            }).ToList(),
            StatementsOfAccount = (app.StatementsOfAccount ?? Enumerable.Empty<Domain.Entities.StatementOfAccount>()).Where(s => !s.IsDeleted).Select(s => new StatementOfAccountDto
            {
                Id = s.Id,
                ApplicationId = s.ApplicationId,
                ApplicantId = s.ApplicantId,
                SoaNumber = s.SoaNumber,
                Status = s.Status.ToString(),
                IssuedToType = s.IssuedToType.ToString(),
                IssuedToName = s.IssuedToName,
                IssuedToAddress = s.IssuedToAddress,
                TotalAmount = s.TotalAmount,
                DueDate = s.DueDate,
                CreatedAt = s.CreatedAt,
                PreparedByUserId = s.PreparedByUserId,
                ApprovedByUserId = s.ApprovedByUserId,
                ApprovedAt = s.ApprovedAt,
                Remarks = s.Remarks,
                SoaNoteId = s.SoaNoteId,
                SoaNoteText = s.SoaNote != null ? s.SoaNote.Notes : null,
                OrNumbers = allOrNumbers,
                PreparedByName = regionalSignatories.GetResolvedEvaluatorName(resolvedEvaluatorName),
                PreparedByTitle = resolvedEvaluatorTitle,
                ApprovedByName = SoaSignatoryResolver.Resolve(
                    s,
                    app,
                    regionalConfigForSignatories,
                    regionalSignatories,
                    s.ApprovedByUserId.HasValue && soaApprovingOfficersById.TryGetValue(s.ApprovedByUserId.Value, out var officerForName)
                        ? officerForName
                        : null).Name,
                ApprovedByTitle = SoaSignatoryResolver.Resolve(
                    s,
                    app,
                    regionalConfigForSignatories,
                    regionalSignatories,
                    s.ApprovedByUserId.HasValue && soaApprovingOfficersById.TryGetValue(s.ApprovedByUserId.Value, out var officerForTitle)
                        ? officerForTitle
                        : null).Title,
                LineItems = (s.LineItems ?? Enumerable.Empty<Domain.Entities.SoaLineItem>())
                    .OrderBy(li => li.ParticularColumnIndex)
                    .ThenBy(li => li.Id)
                    .Select(li => new SoaLineItemDto
                    {
                        Id = li.Id,
                        Particular = li.Particular,
                        ItemCode = li.ItemCode,
                        Description = li.Description,
                        PeriodOfCoverageStart = li.PeriodOfCoverageStart,
                        PeriodOfCoverageEnd = li.PeriodOfCoverageEnd,
                        ValidityYears = li.ValidityYears,
                        NoOfUnits = li.NoOfUnits,
                        FeeRate = li.FeeRate,
                        Amount = li.Amount,
                        ParticularColumnIndex = li.ParticularColumnIndex > 0 ? li.ParticularColumnIndex : 1,
                        ParticularGroupHeader = li.ParticularGroupHeader,
                        Percentage = li.Percentage
                    }).ToList(),
                Histories = (s.Histories ?? Enumerable.Empty<Domain.Entities.SoaHistory>()).Select(sh => new SoaHistoryDto
                {
                    Id = sh.Id,
                    Action = sh.Action,
                    FromStatus = sh.FromStatus?.ToString(),
                    ToStatus = sh.ToStatus.ToString(),
                    StaffName = sh.StaffName,
                    StaffRole = sh.StaffRole,
                    Remarks = sh.Remarks,
                    Timestamp = sh.Timestamp
                }).ToList()
            }).ToList(),
            OrdersOfPayment = (app.OrdersOfPayment ?? Enumerable.Empty<Domain.Entities.OrderOfPayment>()).Where(op => !op.IsDeleted).Select(op =>
            {
                var opOrSources = new[] { op.OfficialReceiptNumber }
                    .Concat((op.Histories ?? Enumerable.Empty<Domain.Entities.OpHistory>())
                        .Where(h => h.Action == null || (!h.Action.Contains("Returned", StringComparison.OrdinalIgnoreCase) && !h.Action.Contains("Cancel", StringComparison.OrdinalIgnoreCase)))
                        .Select(h => h.OfficialReceiptNumber));
                var opOrNumbers = DelimitedStringHelper.ParseDistinctTokens(opOrSources, comparer: StringComparer.OrdinalIgnoreCase);

                return new OrderOfPaymentDto
                {
                    Id = op.Id,
                    ApplicationId = op.ApplicationId,
                    StatementOfAccountId = op.StatementOfAccountId,
                    OpNumber = op.OpNumber,
                    Status = op.Status.ToString(),
                    AmountDue = op.AmountDue,
                    AmountReceived = op.AmountReceived,
                    PaymentMethod = op.PaymentMethod?.ToString(),
                    OfficialReceiptNumber = op.OfficialReceiptNumber,
                    OrNumbers = opOrNumbers,
                    CheckNumber = op.CheckNumber,
                    CheckName = op.CheckName,
                    CheckBank = op.CheckBank,
                    CheckDate = op.CheckDate,
                    VerifiedByCashierId = op.VerifiedByCashierId,
                    PaidAt = op.PaidAt,
                    Remarks = op.Remarks,
                    Histories = (op.Histories ?? Enumerable.Empty<Domain.Entities.OpHistory>()).Select(oh => new OpHistoryDto
                    {
                        Id = oh.Id,
                        Action = oh.Action,
                        FromStatus = oh.FromStatus?.ToString(),
                        ToStatus = oh.ToStatus.ToString(),
                        StaffName = oh.StaffName,
                        StaffRole = oh.StaffRole,
                        OfficialReceiptNumber = oh.OfficialReceiptNumber,
                        Remarks = oh.Remarks,
                        Timestamp = oh.Timestamp
                    }).ToList()
                };
            }).ToList(),
            Histories = visibleHistories.Select(h => new ApplicationHistoryDto
            {
                Id = h.Id,
                Action = h.Action,
                FromStatus = h.FromStatus?.ToString(),
                ToStatus = h.ToStatus.ToString(),
                PerformedByUserId = h.PerformedByUserId,
                StaffName = h.StaffName,
                StaffRole = h.StaffRole,
                Remarks = h.Remarks,
                IsInternalOnly = h.IsInternalOnly,
                TargetStage = h.TargetStage,
                Timestamp = h.Timestamp
            }).ToList(),
            RenewedFromApplicationId = app.RenewedFromApplicationId,
            PriorLicenseSummary = priorLicenseSummary,
            HasActiveRenewal = (app.Renewals ?? Enumerable.Empty<Domain.Entities.Application>()).Any(r => r.Status != ApplicationStatus.Draft && r.Status != ApplicationStatus.Returned),
            ActiveRenewalApplicationId = (app.Renewals ?? Enumerable.Empty<Domain.Entities.Application>()).Where(r => r.Status != ApplicationStatus.Draft && r.Status != ApplicationStatus.Returned).Select(r => (Guid?)r.Id).FirstOrDefault(),
            ActiveRenewalReferenceNumber = (app.Renewals ?? Enumerable.Empty<Domain.Entities.Application>()).Where(r => r.Status != ApplicationStatus.Draft && r.Status != ApplicationStatus.Returned).Select(r => r.ReferenceNumber).FirstOrDefault(),
            IssuanceApprovalStage = primaryVisibleDoc?.ApprovalStage.ToString(),
            IssuanceEndorsedToUserId = primaryVisibleDoc?.EndorsedToUserId,
            IssuanceEndorsedToName = primaryVisibleDoc?.EndorsedToName,
            IssuanceEndorsedToRole = primaryVisibleDoc?.EndorsedToRole,
            IssuancePreparedByName = primaryVisibleDoc?.PreparedByStaffName,
            IssuanceChiefApprovedByName = primaryVisibleDoc?.ChiefApprovedByName,
            IssuanceChiefApprovedAt = primaryVisibleDoc?.ChiefApprovedAt,
            IssuanceRdApprovedByName = primaryVisibleDoc?.RdApprovedByName,
            IssuanceRdApprovedAt = primaryVisibleDoc?.RdApprovedAt,
            IssuanceReturnRemarks = primaryVisibleDoc?.IssuanceReturnRemarks,
            IssuedDocumentDetails = visibleIssuedDocs.Select(d => new IssuedDocumentDetailSummaryDto
            {
                Id = d.Id,
                ApplicationId = d.ApplicationId,
                ApplicantId = d.ApplicantId,
                DocumentType = d.DocumentType,
                FormNumber = d.FormNumber,
                LicenseNumber = d.LicenseNumber,
                CallSign = d.CallSign,
                StationClass = d.StationClass,
                FrequencyBand = d.FrequencyBand,
                IssueDate = d.IssueDate,
                ExpiryDate = d.ExpiryDate,
                OriginalEvaluatorUserId = d.OriginalEvaluatorUserId,
                OriginalEvaluatorName = d.OriginalEvaluatorName,
                IssuedByUserId = d.IssuedByUserId,
                IssuedByStaffName = d.IssuedByStaffName,
                IsAlternateIssuer = d.IsAlternateIssuer,
                OfficialReceiptNumber = d.OfficialReceiptNumber,
                QrVerificationCode = d.QrVerificationCode,
                DocumentFileUrl = d.DocumentFileUrl,
                ServiceNoteId = d.ServiceNoteId,
                ServiceNotes = d.ServiceNotes,
                IsServiceNotesLocked = d.IsServiceNotesLocked,
                Remarks = d.Remarks,
                ApprovalStage = d.ApprovalStage.ToString(),
                PreparedByUserId = d.PreparedByUserId,
                PreparedByStaffName = d.PreparedByStaffName,
                PreparedAt = d.PreparedAt,
                EndorsedToUserId = d.EndorsedToUserId,
                EndorsedToName = d.EndorsedToName,
                EndorsedToRole = d.EndorsedToRole,
                ChiefApprovedByUserId = d.ChiefApprovedByUserId,
                ChiefApprovedByName = d.ChiefApprovedByName,
                ChiefApprovedAt = d.ChiefApprovedAt,
                RdApprovedByUserId = d.RdApprovedByUserId,
                RdApprovedByName = d.RdApprovedByName,
                RdApprovedAt = d.RdApprovedAt,
                IssuanceReturnRemarks = d.IssuanceReturnRemarks
            }).ToList(),
            CorrectionAuditTrails = app.CorrectionAuditTrails.Select(c => new CorrectionAuditTrailDto
            {
                Id = c.Id,
                Category = c.Category,
                FieldName = c.FieldName,
                OldValue = c.OldValue,
                NewValue = c.NewValue,
                CorrectedByStaff = c.CorrectedByStaff,
                CorrectedAt = c.CorrectedAt
            }).ToList()
        };

        dto.Element = dto.Applicants.FirstOrDefault(a => !string.IsNullOrWhiteSpace(a.Element))?.Element;
        if (string.IsNullOrWhiteSpace(dto.Element))
        {
            var allFvs = (app.FormSubmissions ?? Enumerable.Empty<Domain.Entities.FormSubmission>())
                .Where(fs => fs != null)
                .SelectMany(fs => fs.FieldValues ?? Enumerable.Empty<Domain.Entities.FormFieldValue>())
                .Where(fv => fv != null)
                .ToList();
            var matchFv = allFvs.FirstOrDefault(fv =>
                FormFieldConstants.ElementFieldIds.Contains(fv.FieldId) ||
                (fv.Field?.Label != null && (fv.Field.Label.Contains("element", StringComparison.OrdinalIgnoreCase) || fv.Field.Label.Contains("station class", StringComparison.OrdinalIgnoreCase))) ||
                (fv.CustomLabel != null && (fv.CustomLabel.Contains("element", StringComparison.OrdinalIgnoreCase) || fv.CustomLabel.Contains("station class", StringComparison.OrdinalIgnoreCase))));
            if (matchFv != null && !string.IsNullOrWhiteSpace(matchFv.Value))
            {
                dto.Element = ElementDisplayResolver.Resolve(matchFv.Value, primaryVariant?.ServiceVariantElements);
            }
        }
        if (string.IsNullOrWhiteSpace(dto.Element) && primaryVariant?.ServiceVariantElements != null && primaryVariant.ServiceVariantElements.Any())
        {
            dto.Element = ElementDisplayResolver.FormatVariantElement(primaryVariant.ServiceVariantElements.FirstOrDefault());
        }

        foreach (var svc in dto.Services)
        {
            var matchedApplicant = dto.Applicants.FirstOrDefault(a => a.Id == svc.ApplicantId);
            if (string.IsNullOrWhiteSpace(svc.Element))
            {
                svc.Element = matchedApplicant?.Element ?? dto.Element;
            }
            if (string.IsNullOrWhiteSpace(svc.ApplicationType))
            {
                svc.ApplicationType = matchedApplicant?.ApplicationType ?? dto.ServiceVariantType;
            }
        }

        if (string.IsNullOrWhiteSpace(dto.ServiceVariantType))
        {
            dto.ServiceVariantType = dto.Applicants.FirstOrDefault(a => !string.IsNullOrWhiteSpace(a.ApplicationType))?.ApplicationType;
        }

        // Resolve Modification eligibility for completed official applications
        var isCompletedOfficial =
            (effectiveStatus == ApplicationStatus.Completed || effectiveStatus == ApplicationStatus.Approved) &&
            app.Intent == ApplicationIntent.Regular;
        var hasEligibleApplicant = (app.ApplicationApplicants ?? Enumerable.Empty<Domain.Entities.ApplicationApplicant>())
            .Any(aa => aa.Applicant != null && aa.Applicant.Status != ApplicantStatus.Incomplete);

        if (isCompletedOfficial && hasEligibleApplicant && primaryService != null)
        {
            var modVariant = primaryService.ServiceVariants?
                .FirstOrDefault(v => !v.IsDeleted && v.Type == ServiceVariantType.Modification);

            if (modVariant == null && _serviceVariantRepository != null)
            {
                var variants = await _serviceVariantRepository.GetByServiceIdAsync(primaryService.Id, cancellationToken);
                modVariant = variants.FirstOrDefault(v => !v.IsDeleted && v.Type == ServiceVariantType.Modification);
            }

            if (modVariant != null)
            {
                var isHiddenByRegion = false;
                if (_regionalConfigurationService != null && app.TenantId != Guid.Empty)
                {
                    var visibility = await _regionalConfigurationService.GetServiceVisibilityAsync(app.TenantId, cancellationToken);
                    if (visibility != null &&
                        (visibility.HiddenServiceIds.Contains(primaryService.Id) ||
                         visibility.HiddenVariantIds.Contains(modVariant.Id)))
                    {
                        isHiddenByRegion = true;
                    }
                }

                if (!isHiddenByRegion)
                {
                    dto.ModificationVariantId = modVariant.Id;
                    dto.CanApplyForModification = true;
                }
            }
        }

        return ApiResponse<ApplicationDto>.Success(dto, "Application details retrieved successfully.");
    }
}
