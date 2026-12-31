using System;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Application.Applications.Helpers;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;

using Microsoft.Extensions.Logging;

namespace EDGE.Application.Applications.Commands.UpdateApplicationStatus;

public class UpdateApplicationStatusCommandHandler : IRequestHandler<UpdateApplicationStatusCommand, ApiResponse<Guid>>
{
    private readonly IApplicationFullRepository _applicationRepository;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ICurrentUserService _currentUserService;
    private readonly ILogger<UpdateApplicationStatusCommandHandler> _logger;
    private readonly INumberingSeriesService? _numberingSeriesService;
    private readonly IApplicationEmailNotificationService? _emailNotificationService;
    private readonly ISystemConfigRepository? _systemConfigRepository;
    private readonly IRegionalConfigurationService? _regionalConfigService;
    private readonly IUserRepository? _userRepository;
    private readonly ITenantMemberRepository? _tenantMemberRepository;
    private readonly ITenantContextService? _tenantContextService;
    private readonly IInAppNotificationDispatcher? _notificationDispatcher;

    public UpdateApplicationStatusCommandHandler(
        IApplicationFullRepository applicationRepository,
        IUnitOfWork unitOfWork,
        ICurrentUserService currentUserService,
        ILogger<UpdateApplicationStatusCommandHandler> logger,
        INumberingSeriesService? numberingSeriesService = null,
        IApplicationEmailNotificationService? emailNotificationService = null,
        ISystemConfigRepository? systemConfigRepository = null,
        IRegionalConfigurationService? regionalConfigService = null,
        IUserRepository? userRepository = null,
        ITenantMemberRepository? tenantMemberRepository = null,
        ITenantContextService? tenantContextService = null,
        IInAppNotificationDispatcher? notificationDispatcher = null)
    {
        _applicationRepository = applicationRepository;
        _unitOfWork = unitOfWork;
        _currentUserService = currentUserService;
        _logger = logger;
        _numberingSeriesService = numberingSeriesService;
        _emailNotificationService = emailNotificationService;
        _systemConfigRepository = systemConfigRepository;
        _regionalConfigService = regionalConfigService;
        _userRepository = userRepository;
        _tenantMemberRepository = tenantMemberRepository;
        _tenantContextService = tenantContextService;
        _notificationDispatcher = notificationDispatcher;
    }

    public async Task<ApiResponse<Guid>> Handle(UpdateApplicationStatusCommand request, CancellationToken cancellationToken)
    {
        if (_systemConfigRepository != null)
        {
            var maintCfg = await _systemConfigRepository.GetByKeyAsync("MAINTENANCE_MODE", cancellationToken);
            var internalMaintCfg = await _systemConfigRepository.GetByKeyAsync("INTERNAL_MAINTENANCE_MODE", cancellationToken);
            if ((maintCfg != null && string.Equals(maintCfg.Value?.Trim(), "true", StringComparison.OrdinalIgnoreCase)) ||
                (internalMaintCfg != null && string.Equals(internalMaintCfg.Value?.Trim(), "true", StringComparison.OrdinalIgnoreCase)))
            {
                return ApiResponse<Guid>.Fail(
                    "Internal Officer Portal is currently under scheduled maintenance. Officer evaluation actions and account interactions are temporarily disabled.");
            }
        }

        var app = await _applicationRepository.GetByIdWithDetailsAsync(request.Id, cancellationToken)
                  ?? await _applicationRepository.GetByIdAsync(request.Id, cancellationToken);
        if (app == null)
        {
            return ApiResponse<Guid>.Fail($"Application with ID '{request.Id}' was not found.");
        }

        if (!Enum.TryParse<ApplicationStatus>(request.Status, true, out var newStatus))
        {
            return ApiResponse<Guid>.Fail($"Invalid application status '{request.Status}'.");
        }

        var currentUserIdStr = _currentUserService.UserId;
        Guid? actingUserId = null;
        if (!string.IsNullOrEmpty(currentUserIdStr))
        {
            var parsed = Guid.TryParse(currentUserIdStr, out var g) ? g : CreateGuidFromString(currentUserIdStr);
            if (await _applicationRepository.UserExistsAsync(parsed, cancellationToken))
            {
                actingUserId = parsed;
            }
            else
            {
                _logger.LogWarning("Acting user ID '{UserIdRaw}' (parsed as '{ParsedUserId}') was provided in current context but could not be found in user database. History entry logged without user association.", currentUserIdStr, parsed);
            }
        }

        bool isAssessmentCompletion = app.Intent == ApplicationIntent.AssessmentOnly &&
            (newStatus == ApplicationStatus.ForAccountant || newStatus == ApplicationStatus.Completed || newStatus == ApplicationStatus.Approved);

        if (isAssessmentCompletion)
        {
            newStatus = ApplicationStatus.Completed;
            app.AssessedAt = DateTime.UtcNow;
        }
        else if (newStatus == ApplicationStatus.ForIssuance &&
                 app.OrdersOfPayment != null &&
                 app.OrdersOfPayment.Any(o => o.Status == OpStatus.Billed || o.Status == OpStatus.Processing))
        {
            // Prevent premature transition to ForIssuance when a bulk application still has unpaid Orders of Payment
            newStatus = ApplicationStatus.PendingPayment;
        }

        var previousAppStatus = app.Status;

        // Enforce per-tenant Endorsement-Only Evaluation Roles policy (e.g. Regional Director, Chief of EOD, Legal)
        if (_regionalConfigService != null &&
            app.TenantId != Guid.Empty &&
            EvaluationTakePolicyHelper.IsEvaluationTakeAttempt(previousAppStatus, newStatus, request.Action))
        {
            var isSuperAdmin = _tenantContextService != null &&
                await _tenantContextService.IsCurrentUserSuperAdminAsync(cancellationToken);

            if (!isSuperAdmin)
            {
                var regionalConfig = await _regionalConfigService.GetConfigurationAsync(app.TenantId, cancellationToken);
                var restrictedRoles = regionalConfig.EndorsementOnlyEvaluationRoles;

                if (restrictedRoles != null && restrictedRoles.Count > 0)
                {
                    User? actingUser = _userRepository != null
                        ? await _userRepository.ResolveCurrentUserAsync(_currentUserService, cancellationToken)
                        : null;

                    TenantMember? membership = null;
                    if (actingUser != null && _tenantMemberRepository != null)
                    {
                        membership = await _tenantMemberRepository.GetByTenantAndUserAsync(app.TenantId, actingUser.Id, cancellationToken);
                    }

                    var roleKey = membership?.Role?.Key;
                    var roleName = membership?.Role?.Name ?? request.StaffRole;

                    var isTenantAdmin =
                        string.Equals(EvaluationTakePolicyHelper.NormalizeRoleToken(roleKey), "admin", StringComparison.OrdinalIgnoreCase) ||
                        string.Equals(EvaluationTakePolicyHelper.NormalizeRoleToken(roleKey), "tenant_admin", StringComparison.OrdinalIgnoreCase) ||
                        string.Equals(EvaluationTakePolicyHelper.NormalizeRoleToken(roleName), "admin", StringComparison.OrdinalIgnoreCase);

                    if (!isTenantAdmin &&
                        EvaluationTakePolicyHelper.MatchesConfiguredRole(roleKey, roleName, restrictedRoles))
                    {
                        bool isLegalComplaintException =
                            EvaluationTakePolicyHelper.IsLegalRole(roleKey, roleName) &&
                            EvaluationTakePolicyHelper.IsComplaintOrRequestApplication(app) &&
                            !string.Equals(regionalConfig.RequestAndComplaintRouting, "DirectToEvaluator", StringComparison.OrdinalIgnoreCase);

                        bool isEndorsedToCaller = EvaluationTakePolicyHelper.IsApplicationActivelyEndorsedToUser(
                            app,
                            actingUser,
                            request.StaffName ?? _currentUserService.FullName,
                            _currentUserService.Email);

                        if (!isLegalComplaintException && !isEndorsedToCaller)
                        {
                            return ApiResponse<Guid>.Fail(
                                "403 Forbidden: Your role is configured as endorsement-only and cannot take unclaimed applications for evaluation. An application must be endorsed to you first.",
                                ApiErrorCode.Forbidden);
                        }
                    }
                }
            }
        }

        app.Status = newStatus;
        app.LastModifiedAt = DateTime.UtcNow;
        if (!string.IsNullOrWhiteSpace(request.Remarks))
        {
            app.Remarks = request.Remarks;
        }
        else if (isAssessmentCompletion)
        {
            app.Remarks = "Pre-Assessment completed by Evaluator. Statement of Account released to Applicant.";
        }

        await _unitOfWork.BeginTransactionAsync(cancellationToken);
        try
        {
            await _applicationRepository.UpdateAsync(app, cancellationToken);

            var statusHistory = new ApplicationStatusHistory
            {
                Id = Guid.NewGuid(),
                ApplicationId = app.Id,
                Status = newStatus,
                Remarks = request.Remarks ?? $"Status updated to {newStatus}",
                Timestamp = DateTime.UtcNow,
                UserId = actingUserId
            };
            await _applicationRepository.AddApplicationStatusHistoryAsync(statusHistory, cancellationToken);

            var actionTitle = !string.IsNullOrWhiteSpace(request.Action)
                ? request.Action
                : $"Status updated to {newStatus}";

            var defaultRoleFallback = isAssessmentCompletion ? "Evaluating Officer" :
                   newStatus == ApplicationStatus.Evaluating ? "Evaluating Officer" :
                   newStatus == ApplicationStatus.ForAccountant ? "Evaluating Officer" :
                   newStatus == ApplicationStatus.PendingPayment ? "Accountant" :
                   newStatus == ApplicationStatus.Completed ? "Cashier" :
                   newStatus == ApplicationStatus.ReturnedForEvaluation ? "Accountant" :
                   newStatus == ApplicationStatus.ReturnedForOp ? "Cashier" :
                   newStatus == ApplicationStatus.Returned ? "Evaluating Officer" : "NTC Engineer";

            StaffUserContext? resolvedStaffContext = null;
            if (_userRepository != null &&
                (string.IsNullOrWhiteSpace(request.StaffName) || string.IsNullOrWhiteSpace(request.StaffRole) || !actingUserId.HasValue))
            {
                resolvedStaffContext = await _userRepository.GetStaffUserContextAsync(currentUserIdStr, defaultRoleFallback, cancellationToken);
                if (!actingUserId.HasValue &&
                    resolvedStaffContext.UserId.HasValue &&
                    await _applicationRepository.UserExistsAsync(resolvedStaffContext.UserId.Value, cancellationToken))
                {
                    actingUserId = resolvedStaffContext.UserId.Value;
                }

                if (!actingUserId.HasValue)
                {
                    var resolvedUser = await _userRepository.ResolveCurrentUserAsync(_currentUserService, cancellationToken);
                    if (resolvedUser != null &&
                        await _applicationRepository.UserExistsAsync(resolvedUser.Id, cancellationToken))
                    {
                        actingUserId = resolvedUser.Id;
                        if (string.IsNullOrWhiteSpace(resolvedStaffContext?.StaffName))
                        {
                            var fullName = resolvedUser.GetFullName();
                            resolvedStaffContext = new StaffUserContext(
                                resolvedUser.Id,
                                !string.IsNullOrWhiteSpace(fullName) ? fullName : resolvedUser.Email,
                                resolvedStaffContext?.StaffRole ?? defaultRoleFallback);
                        }
                    }
                }
            }

            var staffName = !string.IsNullOrWhiteSpace(request.StaffName)
                ? request.StaffName
                : (!string.IsNullOrWhiteSpace(resolvedStaffContext?.StaffName)
                    ? resolvedStaffContext.StaffName
                    : (_currentUserService.FullName ?? _currentUserService.Email ?? currentUserIdStr ?? "Authorized Officer"));

            var staffRole = !string.IsNullOrWhiteSpace(request.StaffRole)
                ? request.StaffRole
                : (!string.IsNullOrWhiteSpace(resolvedStaffContext?.StaffRole)
                    ? resolvedStaffContext.StaffRole
                    : defaultRoleFallback);

            if (isAssessmentCompletion && (string.IsNullOrWhiteSpace(request.Action) || request.Action.Contains("Accountant")))
            {
                actionTitle = "Assessment Approved & SOA Released to Client";
            }

            // When Evaluator approves Assessment application:
            // Complete application and release SOA directly to client (no Order of Payment or Accountant review needed)
            if (isAssessmentCompletion)
            {
                var latestSoa = app.StatementsOfAccount?.OrderByDescending(s => s.CreatedAt).FirstOrDefault();
                if (latestSoa != null)
                {
                    var prevSoaStatus = latestSoa.Status;
                    latestSoa.Status = SoaStatus.Approved;
                    latestSoa.ApprovedByUserId = actingUserId;
                    latestSoa.ApprovedAt = DateTime.UtcNow;

                    await _applicationRepository.AddSoaHistoryAsync(new SoaHistory
                    {
                        Id = Guid.NewGuid(),
                        StatementOfAccountId = latestSoa.Id,
                        Action = "Assessment approved by Evaluator. Statement of Account released to Client.",
                        FromStatus = prevSoaStatus,
                        ToStatus = SoaStatus.Approved,
                        PerformedByUserId = actingUserId,
                        StaffName = staffName,
                        StaffRole = staffRole,
                        Remarks = request.Remarks ?? "Assessment SOA approved and released to Client",
                        Timestamp = DateTime.UtcNow
                    }, cancellationToken);
                }

                // If any dangling Orders of Payment exist from prior transitions (e.g. if the application transitioned back from an accountant or prior cycle),
                // withdraw them to prevent active billing in cashier queues
                if (app.OrdersOfPayment != null)
                {
                    foreach (var op in app.OrdersOfPayment.Where(o => o.Status == OpStatus.Billed || o.Status == OpStatus.Processing))
                    {
                        var prevOpStatus = op.Status;
                        op.Status = OpStatus.Returned;
                        op.Remarks = "Withdrawn: Completed as Pre-Assessment without Order of Payment.";
                        await _applicationRepository.AddOpHistoryAsync(new OpHistory
                        {
                            Id = Guid.NewGuid(),
                            OrderOfPaymentId = op.Id,
                            Action = "Order of Payment withdrawn. Assessment released directly without payment.",
                            FromStatus = prevOpStatus,
                            ToStatus = OpStatus.Returned,
                            PerformedByUserId = actingUserId,
                            StaffName = staffName,
                            StaffRole = staffRole,
                            Remarks = op.Remarks,
                            Timestamp = DateTime.UtcNow
                        }, cancellationToken);
                    }
                }
            }
            // When Evaluator approves official application:
            // SOA status changes to FOR Order of Payment.
            // When Regional Configuration sets AllowManualOpNumber == true, ensure an OrderOfPayment record
            // with a prefilled OP number value already exists before Accountant approval so the officer can preview and edit it.
            // When AllowManualOpNumber == false (Auto mode), do NOT create a new OP or allocate an OpNumber before Accountant approval.
            else if (newStatus == ApplicationStatus.ForAccountant)
            {
                var allowManualOpNumber = false;
                if (_regionalConfigService != null)
                {
                    var regionalConfig = await _regionalConfigService.GetConfigurationAsync(app.TenantId, cancellationToken);
                    allowManualOpNumber = regionalConfig.AllowManualOpNumber;
                }

                var activeSoas = app.StatementsOfAccount?
                    .Where(s => !s.IsDeleted)
                    .OrderBy(s => s.CreatedAt)
                    .ToList() ?? new System.Collections.Generic.List<StatementOfAccount>();

                foreach (var targetSoa in activeSoas)
                {
                    var prevSoaStatus = targetSoa.Status;
                    targetSoa.Status = SoaStatus.ForOrderOfPayment;

                    await _applicationRepository.AddSoaHistoryAsync(new SoaHistory
                    {
                        Id = Guid.NewGuid(),
                        StatementOfAccountId = targetSoa.Id,
                        Action = "Assessment approved by Evaluator. SOA endorsed FOR Order of Payment.",
                        FromStatus = prevSoaStatus,
                        ToStatus = SoaStatus.ForOrderOfPayment,
                        PerformedByUserId = actingUserId,
                        StaffName = staffName,
                        StaffRole = staffRole,
                        Remarks = request.Remarks ?? "Endorsed for Order of Payment review",
                        Timestamp = DateTime.UtcNow
                    }, cancellationToken);

                    var existingOp = app.OrdersOfPayment?.FirstOrDefault(o => !o.IsDeleted && o.StatementOfAccountId == targetSoa.Id)
                                     ?? (activeSoas.Count == 1
                                         ? app.OrdersOfPayment?.OrderByDescending(o => o.CreatedAt).FirstOrDefault(o => !o.IsDeleted && (o.Status == OpStatus.Billed || o.Status == OpStatus.Processing || o.Status == OpStatus.Returned))
                                         : null);

                    if (existingOp != null)
                    {
                        var prevOpStatus = existingOp.Status;
                        existingOp.Status = OpStatus.Billed;
                        existingOp.AmountDue = targetSoa.TotalAmount;
                        existingOp.AmountReceived = 0;
                        existingOp.PaymentMethod = null;
                        existingOp.CheckNumber = null;
                        existingOp.CheckBank = null;
                        existingOp.CheckDate = null;
                        existingOp.PaidAt = null;
                        existingOp.OfficialReceiptNumber = null;
                        existingOp.Remarks = request.Remarks;

                        if (allowManualOpNumber &&
                            (string.IsNullOrWhiteSpace(existingOp.OpNumber) ||
                             existingOp.OpNumber.StartsWith("PENDING", StringComparison.OrdinalIgnoreCase) ||
                             existingOp.OpNumber.StartsWith("OP-TEMP", StringComparison.OrdinalIgnoreCase)))
                        {
                            existingOp.OpNumber = _numberingSeriesService != null
                                ? await _numberingSeriesService.GenerateOpNumberAsync(app.TenantId, cancellationToken)
                                : $"OP-{DateTime.UtcNow:yyyy}-{Guid.NewGuid().ToString()[..6].ToUpper()}";
                        }

                        await _applicationRepository.AddOpHistoryAsync(new OpHistory
                        {
                            Id = Guid.NewGuid(),
                            OrderOfPaymentId = existingOp.Id,
                            Action = "Order of Payment submitted for Accountant review.",
                            FromStatus = prevOpStatus,
                            ToStatus = OpStatus.Billed,
                            PerformedByUserId = actingUserId,
                            StaffName = staffName,
                            StaffRole = staffRole,
                            Remarks = request.Remarks ?? "Submitted for Order of Payment review",
                            Timestamp = DateTime.UtcNow
                        }, cancellationToken);
                    }
                    else if (allowManualOpNumber)
                    {
                        var opNumber = _numberingSeriesService != null
                            ? await _numberingSeriesService.GenerateOpNumberAsync(app.TenantId, cancellationToken)
                            : $"OP-{DateTime.UtcNow:yyyy}-{Guid.NewGuid().ToString()[..6].ToUpper()}";

                        var draftOp = new OrderOfPayment
                        {
                            Id = Guid.NewGuid(),
                            ApplicationId = app.Id,
                            StatementOfAccountId = targetSoa.Id,
                            OpNumber = opNumber,
                            AmountDue = targetSoa.TotalAmount,
                            AmountReceived = 0m,
                            Status = OpStatus.Billed,
                            Remarks = request.Remarks ?? "Order of Payment pre-assigned for manual editing and Accountant review.",
                            CreatedAt = DateTime.UtcNow
                        };
                        await _applicationRepository.AddOpAsync(draftOp, cancellationToken);

                        await _applicationRepository.AddOpHistoryAsync(new OpHistory
                        {
                            Id = Guid.NewGuid(),
                            OrderOfPaymentId = draftOp.Id,
                            Action = "Order of Payment initialized for Accountant review.",
                            ToStatus = OpStatus.Billed,
                            PerformedByUserId = actingUserId,
                            StaffName = staffName,
                            StaffRole = staffRole,
                            Remarks = request.Remarks ?? "Order of Payment pre-assigned for manual editing",
                            Timestamp = DateTime.UtcNow
                        }, cancellationToken);
                    }
                }
            }
            else if (newStatus == ApplicationStatus.PendingPayment)
            {
                var activeSoas = app.StatementsOfAccount?
                    .Where(s => !s.IsDeleted && s.Status != SoaStatus.Returned)
                    .OrderBy(s => s.CreatedAt)
                    .ToList() ?? new System.Collections.Generic.List<StatementOfAccount>();

                foreach (var targetSoa in activeSoas)
                {
                    if (targetSoa.Status != SoaStatus.Approved)
                    {
                        var prevSoaStatus = targetSoa.Status;
                        targetSoa.Status = SoaStatus.Approved;
                        targetSoa.ApprovedByUserId = actingUserId;
                        targetSoa.ApprovedAt = DateTime.UtcNow;

                        await _applicationRepository.AddSoaHistoryAsync(new SoaHistory
                        {
                            Id = Guid.NewGuid(),
                            StatementOfAccountId = targetSoa.Id,
                            Action = "SOA approved for payment.",
                            FromStatus = prevSoaStatus,
                            ToStatus = SoaStatus.Approved,
                            PerformedByUserId = actingUserId,
                            StaffName = staffName,
                            StaffRole = staffRole,
                            Remarks = request.Remarks ?? "SOA approved and ready for payment",
                            Timestamp = DateTime.UtcNow
                        }, cancellationToken);
                    }

                    var existingOp = app.OrdersOfPayment?.FirstOrDefault(o => !o.IsDeleted && o.StatementOfAccountId == targetSoa.Id)
                                     ?? (activeSoas.Count == 1
                                         ? app.OrdersOfPayment?.OrderByDescending(o => o.CreatedAt).FirstOrDefault(o => !o.IsDeleted && (o.Status == OpStatus.Billed || o.Status == OpStatus.Processing || o.Status == OpStatus.Returned))
                                         : null);

                    if (existingOp != null && existingOp.Status == OpStatus.Returned)
                    {
                        var prevOpStatus = existingOp.Status;
                        existingOp.Status = OpStatus.Billed;
                        existingOp.AmountDue = targetSoa.TotalAmount;
                        existingOp.AmountReceived = 0m;
                        existingOp.PaymentMethod = null;
                        existingOp.CheckNumber = null;
                        existingOp.CheckBank = null;
                        existingOp.CheckDate = null;
                        existingOp.PaidAt = null;
                        existingOp.OfficialReceiptNumber = null;
                        existingOp.Remarks = request.Remarks ?? "Order of Payment re-issued. Ready for client payment.";

                        await _applicationRepository.AddOpHistoryAsync(new OpHistory
                        {
                            Id = Guid.NewGuid(),
                            OrderOfPaymentId = existingOp.Id,
                            Action = "Order of Payment re-issued.",
                            FromStatus = prevOpStatus,
                            ToStatus = OpStatus.Billed,
                            PerformedByUserId = actingUserId,
                            StaffName = staffName,
                            StaffRole = staffRole,
                            Remarks = request.Remarks,
                            Timestamp = DateTime.UtcNow
                        }, cancellationToken);
                    }
                    else if (existingOp == null)
                    {
                        var opNumber = _numberingSeriesService != null
                            ? await _numberingSeriesService.GenerateOpNumberAsync(app.TenantId, cancellationToken)
                            : $"OP-{DateTime.UtcNow:yyyy}-{Guid.NewGuid().ToString()[..6].ToUpper()}";

                        var newOp = new OrderOfPayment
                        {
                            Id = Guid.NewGuid(),
                            ApplicationId = app.Id,
                            StatementOfAccountId = targetSoa.Id,
                            OpNumber = opNumber,
                            AmountDue = targetSoa.TotalAmount,
                            AmountReceived = 0m,
                            Status = OpStatus.Billed,
                            Remarks = request.Remarks ?? "Order of Payment issued. Ready for client payment.",
                            CreatedAt = DateTime.UtcNow
                        };
                        await _applicationRepository.AddOpAsync(newOp, cancellationToken);

                        await _applicationRepository.AddOpHistoryAsync(new OpHistory
                        {
                            Id = Guid.NewGuid(),
                            OrderOfPaymentId = newOp.Id,
                            Action = "Order of Payment issued.",
                            ToStatus = OpStatus.Billed,
                            PerformedByUserId = actingUserId,
                            StaffName = staffName,
                            StaffRole = staffRole,
                            Timestamp = DateTime.UtcNow
                        }, cancellationToken);
                    }
                }
            }
            else if (newStatus == ApplicationStatus.ReturnedForEvaluation && previousAppStatus != ApplicationStatus.ReturnedForEvaluation)
            {
                // Internal return to Evaluator: mark active SOAs/OPs Returned without overwriting saved SOA Notes (soa.Remarks / soa.SoaNoteId).
                if (app.StatementsOfAccount != null)
                {
                    foreach (var targetSoa in app.StatementsOfAccount.Where(s => !s.IsDeleted && s.Status != SoaStatus.Returned))
                    {
                        var prevSoaStatus = targetSoa.Status;
                        targetSoa.Status = SoaStatus.Returned;
                        await _applicationRepository.AddSoaHistoryAsync(new SoaHistory
                        {
                            Id = Guid.NewGuid(),
                            StatementOfAccountId = targetSoa.Id,
                            Action = $"SOA returned for evaluation. Reason: {request.Remarks}",
                            FromStatus = prevSoaStatus,
                            ToStatus = SoaStatus.Returned,
                            PerformedByUserId = actingUserId,
                            StaffName = staffName,
                            StaffRole = staffRole,
                            Remarks = request.Remarks,
                            Timestamp = DateTime.UtcNow
                        }, cancellationToken);
                    }
                }

                if (app.OrdersOfPayment != null)
                {
                    foreach (var op in app.OrdersOfPayment.Where(o => !o.IsDeleted && (o.Status == OpStatus.Billed || o.Status == OpStatus.Processing)))
                    {
                        var prevOpStatus = op.Status;
                        op.Status = OpStatus.Returned;
                        op.Remarks = request.Remarks;
                        await _applicationRepository.AddOpHistoryAsync(new OpHistory
                        {
                            Id = Guid.NewGuid(),
                            OrderOfPaymentId = op.Id,
                            Action = $"Order of Payment returned to Evaluator. Reason: {request.Remarks}",
                            FromStatus = prevOpStatus,
                            ToStatus = OpStatus.Returned,
                            PerformedByUserId = actingUserId,
                            StaffName = staffName,
                            StaffRole = staffRole,
                            Remarks = request.Remarks,
                            Timestamp = DateTime.UtcNow
                        }, cancellationToken);
                    }
                }
            }
            else if (newStatus == ApplicationStatus.ReturnedForOp && previousAppStatus != ApplicationStatus.ReturnedForOp)
            {
                // Internal return to Accountant for OP revision: keep saved SOA Notes untouched and set SOA back to ForOrderOfPayment.
                if (app.StatementsOfAccount != null)
                {
                    foreach (var targetSoa in app.StatementsOfAccount.Where(s => !s.IsDeleted && s.Status == SoaStatus.Approved))
                    {
                        var prevSoaStatus = targetSoa.Status;
                        targetSoa.Status = SoaStatus.ForOrderOfPayment;
                        await _applicationRepository.AddSoaHistoryAsync(new SoaHistory
                        {
                            Id = Guid.NewGuid(),
                            StatementOfAccountId = targetSoa.Id,
                            Action = $"SOA returned for Order of Payment revision. Reason: {request.Remarks}",
                            FromStatus = prevSoaStatus,
                            ToStatus = SoaStatus.ForOrderOfPayment,
                            PerformedByUserId = actingUserId,
                            StaffName = staffName,
                            StaffRole = staffRole,
                            Remarks = request.Remarks,
                            Timestamp = DateTime.UtcNow
                        }, cancellationToken);
                    }
                }

                if (app.OrdersOfPayment != null)
                {
                    foreach (var op in app.OrdersOfPayment.Where(o => !o.IsDeleted && (o.Status == OpStatus.Billed || o.Status == OpStatus.Processing)))
                    {
                        var prevOpStatus = op.Status;
                        op.Status = OpStatus.Returned;
                        op.Remarks = request.Remarks;
                        await _applicationRepository.AddOpHistoryAsync(new OpHistory
                        {
                            Id = Guid.NewGuid(),
                            OrderOfPaymentId = op.Id,
                            Action = $"Order of Payment returned to Accountant. Reason: {request.Remarks}",
                            FromStatus = prevOpStatus,
                            ToStatus = OpStatus.Returned,
                            PerformedByUserId = actingUserId,
                            StaffName = staffName,
                            StaffRole = staffRole,
                            Remarks = request.Remarks,
                            Timestamp = DateTime.UtcNow
                        }, cancellationToken);
                    }
                }
            }

            if (newStatus == ApplicationStatus.ReturnedForEvaluation || newStatus == ApplicationStatus.Evaluating)
            {
                app.IsServiceNotesLocked = false;
            }
            else if (newStatus == ApplicationStatus.Approved || newStatus == ApplicationStatus.Completed)
            {
                app.IsServiceNotesLocked = true;
            }

            var isInternalTransition =
                newStatus == ApplicationStatus.ReturnedForEvaluation ||
                newStatus == ApplicationStatus.ReturnedForOp ||
                newStatus == ApplicationStatus.ForAccountant ||
                (actionTitle != null && actionTitle.Contains("Endorse", StringComparison.OrdinalIgnoreCase));

            await _applicationRepository.AddApplicationHistoryAsync(new ApplicationHistory
            {
                Id = Guid.NewGuid(),
                ApplicationId = app.Id,
                Action = actionTitle,
                FromStatus = previousAppStatus,
                ToStatus = newStatus,
                IsInternalOnly = isInternalTransition,
                TargetStage = EDGE.Application.Applications.Helpers.OfficerHandoffHelper.ResolveTargetStage(newStatus, actionTitle),
                PerformedByUserId = actingUserId,
                StaffName = staffName,
                StaffRole = staffRole,
                Remarks = request.Remarks,
                Timestamp = DateTime.UtcNow
            }, cancellationToken);

            await _unitOfWork.SaveChangesAsync(cancellationToken);
            await _unitOfWork.CommitTransactionAsync(cancellationToken);

            if (_emailNotificationService != null)
            {
                if (newStatus == ApplicationStatus.Returned)
                {
                    await _emailNotificationService.SendApplicationReturnedForComplianceAsync(app.Id, request.Remarks, cancellationToken);
                }
                else if (newStatus == ApplicationStatus.ForAccountant || isAssessmentCompletion)
                {
                    await _emailNotificationService.SendApplicationUnderAccountingReviewAsync(app.Id, cancellationToken);
                }
                else if (newStatus == ApplicationStatus.PendingPayment)
                {
                    await _emailNotificationService.SendApplicationReadyForPaymentAsync(app.Id, null, cancellationToken);
                }
                else if (newStatus == ApplicationStatus.Completed && !isAssessmentCompletion)
                {
                    await _emailNotificationService.SendApplicationCompletedAsync(app.Id, null, cancellationToken);
                }
            }

            // Role-scoped Endorsement & Return-from-Endorsement real-time in-app notifications
            if (_notificationDispatcher != null)
            {
                var refNo = !string.IsNullOrWhiteSpace(app.ReferenceNumber) ? app.ReferenceNumber : app.Id.ToString("N")[..8].ToUpperInvariant();
                var actionLower = (actionTitle ?? string.Empty).ToLowerInvariant();
                var remarksLower = (request.Remarks ?? string.Empty).ToLowerInvariant();
                var combined = $"{actionLower} {remarksLower}";

                if (actionLower.Contains("endorse") || actionLower.Contains("forward") || actionLower.Contains("route") || actionLower.Contains("refer"))
                {
                    var targetRoles = new System.Collections.Generic.List<string>();
                    if (combined.Contains("legal")) targetRoles.Add("legal");
                    if (combined.Contains("chief of eod") || combined.Contains("chief eod") || combined.Contains("supervisor")) targetRoles.Add("chief_eod");
                    if (combined.Contains("regional director") || combined.Contains("director")) targetRoles.Add("regional_director");
                    if (combined.Contains("accountant") || combined.Contains("accounting")) targetRoles.Add("accountant");
                    if (combined.Contains("cashier")) targetRoles.Add("cashier");
                    if (combined.Contains("evaluator")) targetRoles.Add("evaluator");

                    if (targetRoles.Count > 0)
                    {
                        await _notificationDispatcher.DispatchToTenantRolesAsync(
                            tenantId: app.TenantId,
                            roleKeywords: targetRoles,
                            type: NotificationType.ApplicationEndorsed,
                            title: $"Application Endorsed ({refNo})",
                            body: !string.IsNullOrWhiteSpace(request.Remarks)
                                ? $"{staffName} endorsed application {refNo}: {request.Remarks}"
                                : $"{staffName} endorsed application {refNo} for your review.",
                            actionUrl: $"/queue?applicationId={app.Id}",
                            referenceId: $"APP_ENDORSED:{app.Id}:{DateTime.UtcNow:yyyyMMddHHmm}",
                            soundEvent: NotificationSoundEvents.EndorsedApplication,
                            fieldOfficeId: null,
                            excludeUserId: actingUserId,
                            cancellationToken: cancellationToken);
                    }
                }
                else if (newStatus == ApplicationStatus.ReturnedForOp && previousAppStatus != ApplicationStatus.ReturnedForOp)
                {
                    await _notificationDispatcher.DispatchToTenantRolesAsync(
                        tenantId: app.TenantId,
                        roleKeywords: new[] { "accountant" },
                        type: NotificationType.ApplicationReturned,
                        title: $"Returned for OP ({refNo})",
                        body: !string.IsNullOrWhiteSpace(request.Remarks)
                            ? $"{staffName} returned application {refNo} for OP revision: {request.Remarks}"
                            : $"{staffName} returned application {refNo} to Accounting for OP revision.",
                        actionUrl: $"/queue?applicationId={app.Id}",
                        referenceId: $"APP_RETURNED_OP:{app.Id}:{DateTime.UtcNow:yyyyMMddHHmm}",
                        soundEvent: NotificationSoundEvents.ReturnedApplication,
                        fieldOfficeId: null,
                        excludeUserId: actingUserId,
                        cancellationToken: cancellationToken);
                }
                else if ((newStatus == ApplicationStatus.ReturnedForEvaluation && previousAppStatus != ApplicationStatus.ReturnedForEvaluation) ||
                         ((newStatus == ApplicationStatus.Evaluating || newStatus == ApplicationStatus.Submitted) &&
                          (actionLower.Contains("return") || actionLower.Contains("release") || actionLower.Contains("revert"))))
                {
                    var prevEvaluatorId = app.Histories?
                        .Where(h => h.PerformedByUserId.HasValue &&
                                    h.PerformedByUserId.Value != Guid.Empty &&
                                    h.PerformedByUserId != actingUserId &&
                                    !string.IsNullOrWhiteSpace(h.StaffRole) &&
                                    h.StaffRole.Contains("Evaluator", StringComparison.OrdinalIgnoreCase))
                        .OrderByDescending(h => h.Timestamp)
                        .Select(h => h.PerformedByUserId)
                        .FirstOrDefault();

                    if (prevEvaluatorId.HasValue)
                    {
                        await _notificationDispatcher.DispatchToUsersAsync(
                            userIds: new[] { prevEvaluatorId.Value },
                            tenantId: app.TenantId,
                            type: NotificationType.ApplicationReturned,
                            title: $"Application Returned to Evaluator ({refNo})",
                            body: !string.IsNullOrWhiteSpace(request.Remarks)
                                ? $"{staffName} returned application {refNo}: {request.Remarks}"
                                : $"{staffName} returned application {refNo} to your evaluation queue.",
                            actionUrl: $"/queue?applicationId={app.Id}",
                            referenceId: $"APP_ENDORSE_RETURNED:{app.Id}:{DateTime.UtcNow:yyyyMMddHHmm}",
                            targetRole: "evaluator",
                            soundEvent: NotificationSoundEvents.ReturnedApplication,
                            excludeUserId: actingUserId,
                            cancellationToken: cancellationToken);
                    }
                    else
                    {
                        await _notificationDispatcher.DispatchToTenantRolesAsync(
                            tenantId: app.TenantId,
                            roleKeywords: new[] { "evaluator" },
                            type: NotificationType.ApplicationReturned,
                            title: $"Application Returned to Evaluation Queue ({refNo})",
                            body: !string.IsNullOrWhiteSpace(request.Remarks)
                                ? $"{staffName} returned application {refNo}: {request.Remarks}"
                                : $"{staffName} returned application {refNo} to the evaluation queue.",
                            actionUrl: $"/queue?applicationId={app.Id}",
                            referenceId: $"APP_QUEUE_RETURNED:{app.Id}:{DateTime.UtcNow:yyyyMMddHHmm}",
                            soundEvent: NotificationSoundEvents.ReturnedApplication,
                            fieldOfficeId: null,
                            excludeUserId: actingUserId,
                            cancellationToken: cancellationToken);
                    }
                }
            }

            return ApiResponse<Guid>.Success(app.Id, $"Application status updated to '{newStatus}' successfully.");
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed to update application status for ApplicationId '{ApplicationId}' to '{Status}'.", request.Id, request.Status);
            try
            {
                await _unitOfWork.RollbackTransactionAsync(cancellationToken);
            }
            catch (Exception rollbackEx)
            {
                _logger.LogWarning(rollbackEx, "Transaction rollback failed during application status update for ApplicationId '{ApplicationId}'.", request.Id);
            }
            return ApiResponse<Guid>.Fail("An unexpected error occurred while updating the application status. Please try again later.");
        }
    }

    private static Guid CreateGuidFromString(string input)
    {
        using var md5 = MD5.Create();
        byte[] hash = md5.ComputeHash(Encoding.UTF8.GetBytes(input));
        return new Guid(hash);
    }
}
