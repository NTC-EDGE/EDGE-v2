using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using FluentValidation;
using MediatR;
using Microsoft.Extensions.Logging;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Domain.Authorization;
using EDGE.Domain.Enums;

namespace EDGE.Application.Applications.Commands.DeleteApplicantRequirement;

public sealed record DeleteApplicantRequirementCommand(
    Guid ApplicationId,
    Guid ApplicantId,
    Guid SubmittedRequirementId
) : IRequest<ApiResponse<bool>>;

public sealed class DeleteApplicantRequirementCommandValidator : AbstractValidator<DeleteApplicantRequirementCommand>
{
    public DeleteApplicantRequirementCommandValidator()
    {
        RuleFor(x => x.ApplicationId)
            .NotEmpty()
            .WithMessage("Application ID is required.");

        RuleFor(x => x.ApplicantId)
            .NotEmpty()
            .WithMessage("Applicant ID is required.");

        RuleFor(x => x.SubmittedRequirementId)
            .NotEmpty()
            .WithMessage("Submitted requirement attachment ID is required.");
    }
}

public sealed class DeleteApplicantRequirementCommandHandler
    : IRequestHandler<DeleteApplicantRequirementCommand, ApiResponse<bool>>
{
    private readonly IApplicationFullRepository _applicationRepository;
    private readonly ICurrentUserService _currentUserService;
    private readonly IUserRepository _userRepository;
    private readonly ITenantContextService _tenantContextService;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ILogger<DeleteApplicantRequirementCommandHandler> _logger;

    public DeleteApplicantRequirementCommandHandler(
        IApplicationFullRepository applicationRepository,
        ICurrentUserService currentUserService,
        IUserRepository userRepository,
        ITenantContextService tenantContextService,
        IUnitOfWork unitOfWork,
        ILogger<DeleteApplicantRequirementCommandHandler> logger)
    {
        _applicationRepository = applicationRepository;
        _currentUserService = currentUserService;
        _userRepository = userRepository;
        _tenantContextService = tenantContextService;
        _unitOfWork = unitOfWork;
        _logger = logger;
    }

    public async Task<ApiResponse<bool>> Handle(
        DeleteApplicantRequirementCommand request,
        CancellationToken cancellationToken)
    {
        var app = await _applicationRepository.GetByIdWithDetailsAsync(request.ApplicationId, asNoTracking: false, cancellationToken);
        if (app == null || app.IsDeleted)
        {
            return ApiResponse<bool>.Fail("Application was not found.");
        }

        // Authorization: active tenant member / SuperAdmin OR application owner (only while Draft/Returned)
        var isSuperAdmin = await _tenantContextService.IsCurrentUserSuperAdminAsync(cancellationToken);
        var isTenantStaff = isSuperAdmin || await _tenantContextService.IsUserActiveMemberAsync(app.TenantId, cancellationToken);

        var currentUser = await _userRepository.ResolveCurrentUserAsync(_currentUserService, cancellationToken);
        var currentUserIdRaw = _currentUserService.UserId;
        var isOwner =
            (currentUser != null && app.UserId.HasValue && app.UserId.Value == currentUser.Id) ||
            (Guid.TryParse(currentUserIdRaw, out var parsedUid) && app.UserId.HasValue && app.UserId.Value == parsedUid) ||
            (!string.IsNullOrWhiteSpace(currentUserIdRaw) && string.Equals(app.CreatedBy, currentUserIdRaw, StringComparison.OrdinalIgnoreCase));

        if (!isTenantStaff && !isOwner)
        {
            return ApiResponse<bool>.Fail("403 Forbidden: You do not have permission to remove attachments from this application.");
        }

        if (!isTenantStaff && isOwner)
        {
            var clientEditable = app.Status == ApplicationStatus.Draft
                || app.Status == ApplicationStatus.Returned;
            if (!clientEditable)
            {
                return ApiResponse<bool>.Fail("Attachments can only be removed while the application is a draft or returned for revision.");
            }
        }

        var resolvedApplicantId = request.ApplicantId;
        var matchedApplicant = app.ApplicationApplicants
            .FirstOrDefault(aa => aa.ApplicantId == request.ApplicantId || aa.Id == request.ApplicantId);
        if (matchedApplicant != null)
        {
            resolvedApplicantId = matchedApplicant.ApplicantId;
        }

        var applicantRequirements = await _applicationRepository.GetApplicantRequirementsAsync(
            request.ApplicationId, resolvedApplicantId, cancellationToken);

        var target = applicantRequirements.FirstOrDefault(ar => !ar.IsDeleted && ar.Id == request.SubmittedRequirementId);
        if (target == null)
        {
            return ApiResponse<bool>.Fail("Requirement attachment was not found.");
        }

        await _unitOfWork.BeginTransactionAsync(cancellationToken);
        try
        {
            await _applicationRepository.DeleteApplicationRequirementAsync(target, cancellationToken);
            await _unitOfWork.SaveChangesAsync(cancellationToken);
            await _unitOfWork.CommitTransactionAsync(cancellationToken);
            return ApiResponse<bool>.Success(true, "Requirement attachment removed successfully.");
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed to delete requirement attachment '{SubmittedRequirementId}' on Application '{ApplicationId}'.",
                request.SubmittedRequirementId, request.ApplicationId);
            try
            {
                await _unitOfWork.RollbackTransactionAsync(cancellationToken);
            }
            catch (Exception rollbackEx)
            {
                _logger.LogWarning(rollbackEx, "Rollback failed while deleting requirement attachment '{SubmittedRequirementId}'.",
                    request.SubmittedRequirementId);
            }
            return ApiResponse<bool>.Fail("Unable to remove the requirement attachment right now. Please try again.");
        }
    }
}
