using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using Microsoft.Extensions.Logging;
using EDGE.Domain.Entities;
using EDGE.Domain.Authorization;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;

namespace EDGE.Application.Applications.Commands.UploadApplicantRequirement;

public class UploadApplicantRequirementCommandHandler
    : IRequestHandler<UploadApplicantRequirementCommand, ApiResponse<Guid>>
{
    private readonly IApplicationFullRepository _applicationRepository;
    private readonly IRequirementRepository _requirementRepository;
    private readonly IServiceRepository _serviceRepository;
    private readonly ITenantContextService _tenantContext;
    private readonly ICurrentUserService _currentUserService;
    private readonly IUserRepository _userRepository;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ILogger<UploadApplicantRequirementCommandHandler> _logger;

    public UploadApplicantRequirementCommandHandler(
        IApplicationFullRepository applicationRepository,
        IRequirementRepository requirementRepository,
        IServiceRepository serviceRepository,
        ITenantContextService tenantContext,
        ICurrentUserService currentUserService,
        IUserRepository userRepository,
        IUnitOfWork unitOfWork,
        ILogger<UploadApplicantRequirementCommandHandler> logger)
    {
        _applicationRepository = applicationRepository;
        _requirementRepository = requirementRepository;
        _serviceRepository = serviceRepository;
        _tenantContext = tenantContext;
        _currentUserService = currentUserService;
        _userRepository = userRepository;
        _unitOfWork = unitOfWork;
        _logger = logger;
    }

    public async Task<ApiResponse<Guid>> Handle(
        UploadApplicantRequirementCommand request,
        CancellationToken cancellationToken)
    {
        // 1. Load application with full details (includes FormSubmissions → FieldValues → Field)
        var app = await _applicationRepository.GetByIdWithDetailsAsync(
            request.ApplicationId, cancellationToken);
        if (app == null)
            return ApiResponse<Guid>.Fail(
                $"Application '{request.ApplicationId}' was not found.");

        // 2. Verify authorization: Current user must be:
        //    - An active member/staff of this application's tenant, OR
        //    - A super admin, OR
        //    - The owner/applicant who created the application (app.UserId or app.CreatedBy).
        var isMember = await _tenantContext.IsUserActiveMemberAsync(app.TenantId, cancellationToken);
        var isSuperAdmin = await _tenantContext.IsCurrentUserSuperAdminAsync(cancellationToken);
        var currentUserIdStr = _currentUserService.UserId;
        var isOwner = false;

        if (!string.IsNullOrWhiteSpace(currentUserIdStr))
        {
            if (string.Equals(app.CreatedBy, currentUserIdStr, StringComparison.OrdinalIgnoreCase))
            {
                isOwner = true;
            }
            else if (Guid.TryParse(currentUserIdStr, out var parsedGuid) && app.UserId.HasValue && app.UserId.Value == parsedGuid)
            {
                isOwner = true;
            }
            else
            {
                var dbUser = await _userRepository.GetByAuthUserIdAsync(currentUserIdStr, cancellationToken)
                             ?? await _userRepository.ResolveCurrentUserAsync(_currentUserService, cancellationToken);
                if (dbUser != null && app.UserId.HasValue && app.UserId.Value == dbUser.Id)
                {
                    isOwner = true;
                }
                else if (app.Status == EDGE.Domain.Enums.ApplicationStatus.Draft && !app.UserId.HasValue)
                {
                    isOwner = true;
                }
            }
        }

        if (!isMember && !isSuperAdmin && !isOwner)
            return ApiResponse<Guid>.Fail(
                "You do not have permission to upload requirements for this application.");

        // 3. Verify the applicant is a member of this application
        var appApplicant = app.ApplicationApplicants.FirstOrDefault(aa =>
            aa.ApplicantId == request.ApplicantId ||
            aa.Id == request.ApplicantId ||
            (app.ApplicationApplicants.Count == 1 && (request.ApplicantId == app.Id || request.ApplicantId == Guid.Empty)));

        if (appApplicant == null && (request.ApplicantId == app.Id || app.ApplicationApplicants.Count == 1))
        {
            appApplicant = app.ApplicationApplicants.FirstOrDefault();
        }

        if (appApplicant == null)
            return ApiResponse<Guid>.Fail(
                $"Applicant '{request.ApplicantId}' is not linked to application '{request.ApplicationId}'.");

        var resolvedApplicantId = appApplicant.ApplicantId;

        // 5. Resolve RequirementId — prefer ServiceVariantRequirementId (auto-derives RequirementId)
        Guid resolvedRequirementId;
        if (request.ServiceVariantRequirementId.HasValue)
        {
            var svr = await _requirementRepository.GetServiceVariantRequirementByIdAsync(
                request.ServiceVariantRequirementId.Value, cancellationToken);
            if (svr == null)
                return ApiResponse<Guid>.Fail(
                    $"ServiceVariantRequirement '{request.ServiceVariantRequirementId}' was not found.");

            resolvedRequirementId = svr.RequirementId;
        }
        else if (request.RequirementId.HasValue)
        {
            resolvedRequirementId = request.RequirementId.Value;
        }
        else
        {
            return ApiResponse<Guid>.Fail(
                "Either RequirementId or ServiceVariantRequirementId must be provided.");
        }

        // 6. Verify requirement exists in master catalog
        var reqMaster = await _requirementRepository.GetRequirementByIdAsync(
            resolvedRequirementId, cancellationToken);
        if (reqMaster == null)
            return ApiResponse<Guid>.Fail(
                $"Requirement '{resolvedRequirementId}' was not found in the master catalog.");

        // 7. Verify requirement is valid for the applicant's service & variant
        var applicant = appApplicant.Applicant;

        Guid? serviceId = applicant?.ServiceId;
        Guid? variantId = applicant?.ServiceVariantId;

        // Fallback to any applicant service/variant if not explicitly specified on target applicant record
        if (!serviceId.HasValue || serviceId.Value == Guid.Empty)
        {
            var appWithService = app.ApplicationApplicants
                .OrderBy(aa => aa.SequenceOrder)
                .FirstOrDefault(aa => aa.Applicant?.ServiceId != null && aa.Applicant.ServiceId != Guid.Empty);
            if (appWithService?.Applicant != null)
            {
                serviceId = appWithService.Applicant.ServiceId;
            }
        }

        if (!variantId.HasValue || variantId.Value == Guid.Empty)
        {
            var appWithVariant = app.ApplicationApplicants
                .OrderBy(aa => aa.SequenceOrder)
                .FirstOrDefault(aa => aa.Applicant?.ServiceVariantId != null && aa.Applicant.ServiceVariantId != Guid.Empty);
            if (appWithVariant?.Applicant != null)
            {
                variantId = appWithVariant.Applicant.ServiceVariantId;
            }
        }

        if (serviceId.HasValue && serviceId.Value != Guid.Empty)
        {
            // Query rules scoped to this applicant's primary service & variant
            var validRules = await _requirementRepository.GetServiceVariantRequirementsAsync(
                serviceId.Value,
                variantId,
                cancellationToken);

            // Include secondary combination variant requirements (e.g., Renewal + Modification)
            var secondaryVariantId = applicant?.SecondaryServiceVariantId;
            if (secondaryVariantId.HasValue && secondaryVariantId.Value != Guid.Empty && secondaryVariantId != variantId)
            {
                var secondaryRules = await _requirementRepository.GetServiceVariantRequirementsAsync(
                    serviceId.Value,
                    secondaryVariantId,
                    cancellationToken);
                if (secondaryRules.Any())
                {
                    validRules = validRules.Concat(secondaryRules).ToList();
                }
            }

            // Allow Notarized Affidavit of Loss when applicant includes a Duplicate replacement modifier
            var isPermittedDuplicateAffidavit =
                applicant?.IncludeDuplicate == true
                && !string.IsNullOrWhiteSpace(reqMaster.Name)
                && reqMaster.Name.Contains("Affidavit", StringComparison.OrdinalIgnoreCase);

            // If rules are configured for this variant, enforce them strictly.
            // If no rules exist yet, remain permissive (graceful degradation).
            if (validRules.Any()
                && !isPermittedDuplicateAffidavit
                && !validRules.Any(r => r.RequirementId == resolvedRequirementId))
            {
                return ApiResponse<Guid>.Fail(
                    $"Requirement '{reqMaster.Name}' is not permitted for this applicant's service variant.");
            }
        }

        // 8. Auto-generate storage URL — never accepted from client
        var url = $"/api/v2/tenants/{app.TenantId}/storage/files/{request.StoredFileId}";

        // 9. Resolve existing submission records for this requirement and applicant
        const int maxAttachmentsPerRequirement = 15;
        var applicantRequirements = await _applicationRepository.GetApplicantRequirementsAsync(
            request.ApplicationId, resolvedApplicantId, cancellationToken);

        var matchingRequirements = applicantRequirements
            .Where(ar =>
                !ar.IsDeleted &&
                ((request.ServiceVariantRequirementId.HasValue && ar.ServiceVariantRequirementId == request.ServiceVariantRequirementId.Value) ||
                 ar.RequirementId == resolvedRequirementId))
            .OrderBy(ar => ar.CreatedAt)
            .ToList();

        // Idempotent check in append mode: if exact same file is already linked to this requirement, return its ID
        if (!request.ReplaceSubmittedRequirementId.HasValue && !request.ReplaceExisting)
        {
            var duplicateExisting = matchingRequirements.FirstOrDefault(ar =>
                ar.StoredFileId.HasValue && ar.StoredFileId.Value == request.StoredFileId);
            if (duplicateExisting != null)
            {
                return ApiResponse<Guid>.Success(
                    duplicateExisting.Id,
                    "Applicant requirement document is already attached.");
            }

            if (matchingRequirements.Count >= maxAttachmentsPerRequirement)
            {
                return ApiResponse<Guid>.Fail(
                    $"Maximum of {maxAttachmentsPerRequirement} attachments per requirement reached. Remove an existing page before adding another.");
            }
        }

        Guid requirementEntityId;

        await _unitOfWork.BeginTransactionAsync(cancellationToken);
        try
        {
            if (request.ReplaceSubmittedRequirementId.HasValue && request.ReplaceSubmittedRequirementId.Value != Guid.Empty)
            {
                var targetRow = applicantRequirements.FirstOrDefault(ar =>
                    !ar.IsDeleted && ar.Id == request.ReplaceSubmittedRequirementId.Value);
                if (targetRow == null)
                {
                    await _unitOfWork.RollbackTransactionAsync(cancellationToken);
                    return ApiResponse<Guid>.Fail("The specified requirement attachment was not found.");
                }

                targetRow.ApplicantId = resolvedApplicantId;
                targetRow.StoredFileId = request.StoredFileId;
                targetRow.StoredFile = null;
                targetRow.ServiceVariantRequirementId = request.ServiceVariantRequirementId ?? targetRow.ServiceVariantRequirementId;
                targetRow.RequirementId = resolvedRequirementId;
                targetRow.Url = url;
                targetRow.IsApproved = false;
                requirementEntityId = targetRow.Id;
            }
            else if (request.ReplaceExisting && matchingRequirements.Count > 0)
            {
                var primary = matchingRequirements[0];
                primary.ApplicantId = resolvedApplicantId;
                primary.StoredFileId = request.StoredFileId;
                primary.StoredFile = null;
                primary.ServiceVariantRequirementId = request.ServiceVariantRequirementId ?? primary.ServiceVariantRequirementId;
                primary.RequirementId = resolvedRequirementId;
                primary.Url = url;
                primary.IsApproved = false;
                requirementEntityId = primary.Id;

                for (var i = 1; i < matchingRequirements.Count; i++)
                {
                    await _applicationRepository.DeleteApplicationRequirementAsync(matchingRequirements[i], cancellationToken);
                }
            }
            else
            {
                var entity = new ApplicationRequirement
                {
                    ApplicationId               = request.ApplicationId,
                    ApplicantId                 = resolvedApplicantId,
                    RequirementId               = resolvedRequirementId,
                    ServiceVariantRequirementId = request.ServiceVariantRequirementId,
                    StoredFileId                = request.StoredFileId,
                    TenantId                    = app.TenantId,
                    Url                         = url,
                    IsApproved                  = false
                };

                await _applicationRepository.AddApplicationRequirementAsync(
                    entity, cancellationToken);
                requirementEntityId = entity.Id;
            }

            await _unitOfWork.SaveChangesAsync(cancellationToken);
            await _unitOfWork.CommitTransactionAsync(cancellationToken);

            return ApiResponse<Guid>.Success(
                requirementEntityId, "Applicant requirement document uploaded successfully.");
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed to upload applicant requirement for ApplicationId '{ApplicationId}', StoredFileId '{StoredFileId}'.", request.ApplicationId, request.StoredFileId);
            try
            {
                await _unitOfWork.RollbackTransactionAsync(cancellationToken);
            }
            catch (Exception rollbackEx)
            {
                _logger.LogWarning(rollbackEx, "Transaction rollback failed during requirement upload for ApplicationId '{ApplicationId}'.", request.ApplicationId);
            }
            return ApiResponse<Guid>.Fail("An unexpected error occurred while uploading the requirement document. Please try again later.");
        }
    }
}