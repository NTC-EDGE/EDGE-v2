using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using Microsoft.Extensions.Logging;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.Applications.Commands.RenewApplication;

public sealed class RenewApplicationCommandHandler
    : IRequestHandler<RenewApplicationCommand, ApiResponse<RenewApplicationResult>>
{
    private const int DefaultRenewalMaxDaysBeforeExpiration = 60;

    private readonly IApplicationFullRepository _applicationRepository;
    private readonly IApplicantRepository _applicantRepository;
    private readonly IServiceVariantRepository _serviceVariantRepository;
    private readonly IFormRepository _formRepository;
    private readonly ICurrentUserService _currentUserService;
    private readonly IUserRepository _userRepository;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ILogger<RenewApplicationCommandHandler> _logger;
    private readonly ITenantRepository? _tenantRepository;
    private readonly ISystemConfigRepository? _systemConfigRepository;
    private readonly IRegionalConfigurationService? _regionalConfigurationService;
    private readonly IApplicationEmailNotificationService? _emailNotificationService;

    public RenewApplicationCommandHandler(
        IApplicationFullRepository applicationRepository,
        IApplicantRepository applicantRepository,
        IServiceVariantRepository serviceVariantRepository,
        IFormRepository formRepository,
        ICurrentUserService currentUserService,
        IUserRepository userRepository,
        IUnitOfWork unitOfWork,
        ILogger<RenewApplicationCommandHandler> logger,
        ITenantRepository? tenantRepository = null,
        ISystemConfigRepository? systemConfigRepository = null,
        IRegionalConfigurationService? regionalConfigurationService = null,
        IApplicationEmailNotificationService? emailNotificationService = null)
    {
        _applicationRepository = applicationRepository;
        _applicantRepository = applicantRepository;
        _serviceVariantRepository = serviceVariantRepository;
        _formRepository = formRepository;
        _currentUserService = currentUserService;
        _userRepository = userRepository;
        _unitOfWork = unitOfWork;
        _logger = logger;
        _tenantRepository = tenantRepository;
        _systemConfigRepository = systemConfigRepository;
        _regionalConfigurationService = regionalConfigurationService;
        _emailNotificationService = emailNotificationService;
    }

    public async Task<ApiResponse<RenewApplicationResult>> Handle(
        RenewApplicationCommand request,
        CancellationToken cancellationToken)
    {
        var currentUser = await _userRepository.ResolveCurrentUserAsync(_currentUserService, cancellationToken);
        if (currentUser == null || currentUser.IsDeleted)
        {
            throw new UnauthorizedAccessException("Unable to identify your signed-in account.");
        }

        var source = await _applicationRepository.GetByIdWithDetailsAsync(
            request.SourceApplicationId,
            cancellationToken);

        if (source == null || source.IsDeleted)
        {
            return ApiResponse<RenewApplicationResult>.Fail("The source application could not be found.");
        }

        // Verify ownership (supports both standard applications and legacy-imported records matched by UserId or email)
        if (!IsOwnedByUser(source, currentUser))
        {
            throw new UnauthorizedAccessException("You can only renew your own issued permits or licenses.");
        }

        if (source.Intent == ApplicationIntent.AssessmentOnly)
        {
            return ApiResponse<RenewApplicationResult>.Fail("Pre-assessment applications cannot be renewed.");
        }

        // Check duplicate active renewal
        var activeRenewal = (source.Renewals ?? Enumerable.Empty<Domain.Entities.Application>())
            .FirstOrDefault(r => !r.IsDeleted &&
                                 r.Status != ApplicationStatus.Draft &&
                                 r.Status != ApplicationStatus.Returned);
        if (activeRenewal != null)
        {
            return ApiResponse<RenewApplicationResult>.Fail(
                $"A renewal application is already in progress for this license (Ref #{activeRenewal.ReferenceNumber}).");
        }

        // Verify issued document with an expiration date exists
        var issuedDocs = (source.IssuedDocumentDetails ?? Enumerable.Empty<IssuedDocumentDetail>())
            .Where(d => !d.IsDeleted)
            .ToList();
        var docWithExpiry = issuedDocs.FirstOrDefault(d => d.ExpiryDate.HasValue);
        if (docWithExpiry == null || !docWithExpiry.ExpiryDate.HasValue)
        {
            return ApiResponse<RenewApplicationResult>.Fail(
                "This application does not have an issued license or permit with an expiration date eligible for renewal.");
        }

        // Enforce configured renewal window (allows both within N days before expiration AND already-expired licenses)
        var maxDaysBeforeExpiration = await ResolveMaxRenewalDaysBeforeExpirationAsync(cancellationToken);
        var expiryUtc = docWithExpiry.ExpiryDate.Value.Kind == DateTimeKind.Utc
            ? docWithExpiry.ExpiryDate.Value
            : docWithExpiry.ExpiryDate.Value.ToUniversalTime();
        var daysRemaining = (int)Math.Ceiling((expiryUtc - DateTime.UtcNow).TotalDays);
        if (daysRemaining > maxDaysBeforeExpiration)
        {
            return ApiResponse<RenewApplicationResult>.Fail(
                $"This license is not yet eligible for renewal. Renewals open {maxDaysBeforeExpiration} days before expiration ({daysRemaining} days remaining).");
        }

        if (_tenantRepository != null && source.TenantId != Guid.Empty)
        {
            var tenant = await _tenantRepository.GetByIdAsync(source.TenantId, cancellationToken);
            if (tenant != null && (!tenant.IsActive || tenant.IsDeleted))
            {
                return ApiResponse<RenewApplicationResult>.Fail(
                    $"Regional Office '{tenant.Name}' is currently inactive and cannot accept renewal applications.");
            }
        }

        var sourceApplicants = (source.ApplicationApplicants ?? Enumerable.Empty<ApplicationApplicant>())
            .Where(aa => aa.Applicant != null)
            .OrderBy(aa => aa.SequenceOrder)
            .ToList();

        if (sourceApplicants.Count == 0)
        {
            return ApiResponse<RenewApplicationResult>.Fail("This application has no applicant records to renew.");
        }

        // Resolve Renewal service variant per service (prefer ServiceVariantType.Renewal, fallback to source variant)
        var renewalVariantByServiceId = new Dictionary<Guid, Guid?>();
        var renewalFormByServiceVariant = new Dictionary<(Guid ServiceId, Guid? VariantId), Form?>();

        var visibility = (_regionalConfigurationService != null && source.TenantId != Guid.Empty)
            ? await _regionalConfigurationService.GetServiceVisibilityAsync(source.TenantId, cancellationToken)
            : null;

        foreach (var aa in sourceApplicants)
        {
            var srcApplicant = aa.Applicant!;
            var svcId = srcApplicant.ServiceId ?? srcApplicant.Service?.Id;
            if (!svcId.HasValue || svcId.Value == Guid.Empty) continue;

            if (!renewalVariantByServiceId.ContainsKey(svcId.Value))
            {
                var variants = await _serviceVariantRepository.GetByServiceIdAsync(svcId.Value, cancellationToken);
                var renewalVariant = variants.FirstOrDefault(v => !v.IsDeleted && v.Type == ServiceVariantType.Renewal);
                var resolvedVariantId = renewalVariant?.Id ?? srcApplicant.ServiceVariantId;

                if (visibility != null)
                {
                    if (visibility.HiddenServiceIds.Contains(svcId.Value))
                    {
                        return ApiResponse<RenewApplicationResult>.Fail(
                            "This service is currently disabled in the selected regional office.");
                    }
                    if (resolvedVariantId.HasValue && visibility.HiddenVariantIds.Contains(resolvedVariantId.Value))
                    {
                        return ApiResponse<RenewApplicationResult>.Fail(
                            "Renewal for this service is currently unavailable in the selected regional office.");
                    }
                }

                renewalVariantByServiceId[svcId.Value] = resolvedVariantId;
            }
        }

        var nowUtc = DateTime.UtcNow;
        var newAppNumber = $"APP-{nowUtc:yyyyMMdd}-{Random.Shared.Next(1000, 9999)}";
        var newRefNumber = $"REF-{Guid.NewGuid().ToString("N")[..8].ToUpperInvariant()}";
        var sourceRefLabel = source.ReferenceNumber ?? source.ApplicationNumber ?? source.Id.ToString("N")[..8].ToUpperInvariant();
        var priorLicenseNo = !string.IsNullOrWhiteSpace(docWithExpiry.LicenseNumber)
            ? docWithExpiry.LicenseNumber.Trim()
            : (!string.IsNullOrWhiteSpace(docWithExpiry.FormNumber) ? docWithExpiry.FormNumber.Trim() : sourceRefLabel);

        var submitterName = $"{currentUser.FirstName} {currentUser.LastName}".Trim();
        if (string.IsNullOrWhiteSpace(submitterName))
        {
            submitterName = !string.IsNullOrWhiteSpace(currentUser.Email) ? currentUser.Email : "Applicant";
        }

        await _unitOfWork.BeginTransactionAsync(cancellationToken);
        try
        {
            // 1. Create the new Renewal Application directly in Submitted status linked via RenewedFromApplicationId
            var newApp = new Domain.Entities.Application
            {
                Id = Guid.NewGuid(),
                TenantId = source.TenantId,
                ScheduleId = null,
                RegionId = source.RegionId,
                Office = source.Office,
                ApplicationNumber = newAppNumber,
                ReferenceNumber = newRefNumber,
                Status = ApplicationStatus.Submitted,
                Intent = ApplicationIntent.Regular,
                SubmissionMode = source.SubmissionMode,
                DataEntryMethod = DataEntryMethod.Manual,
                UserId = source.UserId ?? currentUser.Id,
                IsGuest = false,
                RenewedFromApplicationId = source.Id,
                Remarks = !string.IsNullOrWhiteSpace(request.Remarks)
                    ? request.Remarks.Trim()
                    : $"Renewal application submitted for License #{priorLicenseNo} (Ref #{sourceRefLabel})."
            };

            await _applicationRepository.AddAsync(newApp, cancellationToken);
            await _unitOfWork.SaveChangesAsync(cancellationToken);

            // 2. Clone Applicants, ApplicantDetails, CompanyDetails with resolved Renewal variant
            var oldToNewApplicantIds = new Dictionary<Guid, Guid>();
            var newApplicantServiceContext = new Dictionary<Guid, (Guid? ServiceId, Guid? VariantId)>();
            int seq = 1;

            foreach (var srcEntry in sourceApplicants)
            {
                var srcApplicant = srcEntry.Applicant!;
                var svcId = srcApplicant.ServiceId ?? srcApplicant.Service?.Id;
                var targetVariantId = (svcId.HasValue && renewalVariantByServiceId.TryGetValue(svcId.Value, out var resolvedVar))
                    ? resolvedVar
                    : srcApplicant.ServiceVariantId;

                ApplicantDetail? clonedDetail = null;
                if (srcApplicant.ApplicantDetail != null)
                {
                    var srcDetail = srcApplicant.ApplicantDetail;
                    CompanyDetail? detailCompany = null;
                    if (srcDetail.CompanyDetail != null)
                    {
                        detailCompany = new CompanyDetail
                        {
                            Id = Guid.NewGuid(),
                            BarangayId = srcDetail.CompanyDetail.BarangayId,
                            Address = srcDetail.CompanyDetail.Address,
                            Name = srcDetail.CompanyDetail.Name,
                            RegistrationNumber = srcDetail.CompanyDetail.RegistrationNumber,
                            ContactNumber = srcDetail.CompanyDetail.ContactNumber,
                            Email = srcDetail.CompanyDetail.Email,
                            EntityType = srcDetail.CompanyDetail.EntityType
                        };
                        await _applicantRepository.AddCompanyDetailAsync(detailCompany, cancellationToken);
                    }

                    clonedDetail = new ApplicantDetail
                    {
                        Id = Guid.NewGuid(),
                        BarangayId = srcDetail.BarangayId,
                        CompanyDetailId = detailCompany?.Id,
                        CompanyDetail = detailCompany,
                        Address = srcDetail.Address,
                        FirstName = srcDetail.FirstName,
                        MiddleName = srcDetail.MiddleName,
                        LastName = srcDetail.LastName,
                        Suffix = srcDetail.Suffix,
                        Nationality = srcDetail.Nationality,
                        Sex = srcDetail.Sex,
                        Height = srcDetail.Height,
                        Weight = srcDetail.Weight,
                        BirthDate = srcDetail.BirthDate,
                        EmailAddress = srcDetail.EmailAddress,
                        ContactNumber = srcDetail.ContactNumber,
                        ZipCode = srcDetail.ZipCode,
                        SchoolAttended = srcDetail.SchoolAttended,
                        CourseTaken = srcDetail.CourseTaken,
                        YearGraduated = srcDetail.YearGraduated,
                        ESignature = srcDetail.ESignature
                    };
                    await _applicantRepository.AddApplicantDetailAsync(clonedDetail, cancellationToken);
                }

                CompanyDetail? clonedCompany = null;
                if (srcApplicant.CompanyDetail != null)
                {
                    var srcComp = srcApplicant.CompanyDetail;
                    clonedCompany = new CompanyDetail
                    {
                        Id = Guid.NewGuid(),
                        BarangayId = srcComp.BarangayId,
                        Address = srcComp.Address,
                        Name = srcComp.Name,
                        RegistrationNumber = srcComp.RegistrationNumber,
                        ContactNumber = srcComp.ContactNumber,
                        Email = srcComp.Email,
                        EntityType = srcComp.EntityType
                    };
                    await _applicantRepository.AddCompanyDetailAsync(clonedCompany, cancellationToken);
                }

                var newApplicant = new Applicant
                {
                    Id = Guid.NewGuid(),
                    TenantId = srcApplicant.TenantId != Guid.Empty ? srcApplicant.TenantId : newApp.TenantId,
                    UserId = srcApplicant.UserId ?? newApp.UserId,
                    IsGuest = false,
                    ApplicantType = srcApplicant.ApplicantType,
                    ApplicantDetailId = clonedDetail?.Id,
                    ApplicantDetail = clonedDetail,
                    CompanyDetailId = clonedCompany?.Id,
                    CompanyDetail = clonedCompany,
                    Status = ApplicantStatus.Complete,
                    ServiceId = svcId,
                    ServiceVariantId = targetVariantId
                };

                await _applicantRepository.AddApplicantAsync(newApplicant, cancellationToken);
                oldToNewApplicantIds[srcApplicant.Id] = newApplicant.Id;
                newApplicantServiceContext[newApplicant.Id] = (svcId, targetVariantId);

                await _applicationRepository.AddApplicationApplicantAsync(new ApplicationApplicant
                {
                    ApplicationId = newApp.Id,
                    ApplicantId = newApplicant.Id,
                    Applicant = newApplicant,
                    SequenceOrder = srcEntry.SequenceOrder > 0 ? srcEntry.SequenceOrder : seq
                }, cancellationToken);
                seq++;
            }

            await _unitOfWork.SaveChangesAsync(cancellationToken);

            // 3. Clone FormSubmissions and FormFieldValues (mapping onto target Renewal form if available)
            var allSourceSubmissions = (source.FormSubmissions ?? Enumerable.Empty<FormSubmission>())
                .Concat(sourceApplicants.Where(aa => aa.Applicant?.FormSubmission != null).Select(aa => aa.Applicant!.FormSubmission!))
                .GroupBy(fs => fs.Id)
                .Select(g => g.First())
                .ToList();

            var clonedApplicantSubmissionSet = new HashSet<Guid>();
            var defaultNewApplicantId = oldToNewApplicantIds.Values.FirstOrDefault();

            foreach (var srcSubmission in allSourceSubmissions)
            {
                Guid targetNewApplicantId = oldToNewApplicantIds.TryGetValue(srcSubmission.ApplicantId, out var mapped)
                    ? mapped
                    : defaultNewApplicantId;

                if (targetNewApplicantId == Guid.Empty || !clonedApplicantSubmissionSet.Add(targetNewApplicantId))
                {
                    continue;
                }

                Guid targetFormId = srcSubmission.FormId;
                if (newApplicantServiceContext.TryGetValue(targetNewApplicantId, out var svcCtx) &&
                    svcCtx.ServiceId.HasValue && svcCtx.ServiceId.Value != Guid.Empty)
                {
                    var cacheKey = (svcCtx.ServiceId.Value, svcCtx.VariantId);
                    if (!renewalFormByServiceVariant.TryGetValue(cacheKey, out var targetForm))
                    {
                        targetForm = await _formRepository.GetFormByServiceIdAsync(
                            svcCtx.ServiceId.Value,
                            svcCtx.VariantId,
                            null,
                            cancellationToken);
                        renewalFormByServiceVariant[cacheKey] = targetForm;
                    }
                    if (targetForm != null && targetForm.Id != Guid.Empty)
                    {
                        targetFormId = targetForm.Id;
                    }
                }

                var newSubmission = new FormSubmission
                {
                    Id = Guid.NewGuid(),
                    ApplicationId = newApp.Id,
                    FormId = targetFormId,
                    ApplicantId = targetNewApplicantId
                };
                await _applicationRepository.AddFormSubmissionAsync(newSubmission, cancellationToken);
                await _unitOfWork.SaveChangesAsync(cancellationToken);

                var distinctFieldValues = (srcSubmission.FieldValues ?? Enumerable.Empty<FormFieldValue>())
                    .GroupBy(fv => fv.FieldId)
                    .Select(g => g.Last())
                    .ToList();

                foreach (var srcFv in distinctFieldValues)
                {
                    await _applicationRepository.AddFormFieldValueAsync(new FormFieldValue
                    {
                        Id = Guid.NewGuid(),
                        FormSubmissionId = newSubmission.Id,
                        FieldId = srcFv.FieldId,
                        CustomLabel = srcFv.CustomLabel,
                        Value = srcFv.Value
                    }, cancellationToken);
                }
            }

            // 4. Clone existing ApplicationRequirements (resetting IsApproved for fresh renewal evaluation)
            var sourceRequirements = (source.ApplicationRequirements ?? Enumerable.Empty<ApplicationRequirement>())
                .Where(r => !r.IsDeleted)
                .ToList();

            foreach (var srcReq in sourceRequirements)
            {
                Guid targetNewApplicantId = oldToNewApplicantIds.TryGetValue(srcReq.ApplicantId, out var mapped)
                    ? mapped
                    : defaultNewApplicantId;

                if (targetNewApplicantId == Guid.Empty) continue;

                await _applicationRepository.AddApplicationRequirementAsync(new ApplicationRequirement
                {
                    Id = Guid.NewGuid(),
                    ApplicationId = newApp.Id,
                    ApplicantId = targetNewApplicantId,
                    RequirementId = srcReq.RequirementId,
                    ServiceVariantRequirementId = srcReq.ServiceVariantRequirementId,
                    StoredFileId = srcReq.StoredFileId,
                    TenantId = srcReq.TenantId != Guid.Empty ? srcReq.TenantId : newApp.TenantId,
                    Url = srcReq.Url,
                    IsApproved = false
                }, cancellationToken);
            }

            // 5. Log history on the original expired/expiring application so its timeline reflects Renewal In Progress
            await _applicationRepository.AddApplicationHistoryAsync(new ApplicationHistory
            {
                Id = Guid.NewGuid(),
                ApplicationId = source.Id,
                Action = "Renewal Initiated",
                FromStatus = source.Status,
                ToStatus = source.Status,
                PerformedByUserId = currentUser.Id,
                StaffName = submitterName,
                StaffRole = "Applicant",
                Remarks = $"Renewal application #{newRefNumber} submitted for evaluation.",
                IsInternalOnly = false,
                Timestamp = nowUtc
            }, cancellationToken);

            // 6. Log status history and application history on the new Submitted renewal application
            await _applicationRepository.AddApplicationStatusHistoryAsync(new ApplicationStatusHistory
            {
                Id = Guid.NewGuid(),
                ApplicationId = newApp.Id,
                Status = ApplicationStatus.Submitted,
                Remarks = $"Renewal application submitted from License #{priorLicenseNo} (Ref #{sourceRefLabel}).",
                Timestamp = nowUtc,
                UserId = currentUser.Id
            }, cancellationToken);

            await _applicationRepository.AddApplicationHistoryAsync(new ApplicationHistory
            {
                Id = Guid.NewGuid(),
                ApplicationId = newApp.Id,
                Action = "Renewal Application Submitted",
                FromStatus = null,
                ToStatus = ApplicationStatus.Submitted,
                PerformedByUserId = currentUser.Id,
                StaffName = submitterName,
                StaffRole = "Applicant",
                Remarks = $"Renewal application submitted for License #{priorLicenseNo} (Ref #{sourceRefLabel}).",
                IsInternalOnly = false,
                TargetStage = "Evaluator",
                Timestamp = nowUtc
            }, cancellationToken);

            await _unitOfWork.SaveChangesAsync(cancellationToken);
            await _unitOfWork.CommitTransactionAsync(cancellationToken);

            if (_emailNotificationService != null)
            {
                try
                {
                    await _emailNotificationService.SendApplicationSubmittedAsync(newApp.Id, cancellationToken);
                }
                catch (Exception emailEx)
                {
                    _logger.LogWarning(emailEx, "Failed to send renewal submission email for Application '{ApplicationId}'.", newApp.Id);
                }
            }

            return ApiResponse<RenewApplicationResult>.Success(
                new RenewApplicationResult(
                    ApplicationId: newApp.Id,
                    ReferenceNumber: newRefNumber,
                    ApplicationNumber: newAppNumber,
                    Status: ApplicationStatus.Submitted.ToString(),
                    RenewedFromApplicationId: source.Id),
                $"Renewal application #{newRefNumber} submitted for evaluation.");
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed to submit renewal application from '{SourceApplicationId}'.", request.SourceApplicationId);
            try
            {
                await _unitOfWork.RollbackTransactionAsync(cancellationToken);
            }
            catch (Exception rollbackEx)
            {
                _logger.LogWarning(rollbackEx, "Transaction rollback failed during renewal submission for '{SourceApplicationId}'.", request.SourceApplicationId);
            }

            return ApiResponse<RenewApplicationResult>.Fail(
                "An unexpected error occurred while submitting your renewal application. Please try again.");
        }
    }

    private static bool IsOwnedByUser(Domain.Entities.Application source, User currentUser)
    {
        if (currentUser.IsSuperAdmin)
        {
            return true;
        }

        if (source.UserId.HasValue && source.UserId.Value == currentUser.Id)
        {
            return true;
        }

        var normalizedEmail = currentUser.Email?.Trim().ToLowerInvariant();
        if (!string.IsNullOrEmpty(normalizedEmail) &&
            !string.IsNullOrWhiteSpace(source.User?.Email) &&
            string.Equals(source.User.Email.Trim(), normalizedEmail, StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        foreach (var aa in source.ApplicationApplicants ?? Enumerable.Empty<ApplicationApplicant>())
        {
            var applicant = aa.Applicant;
            if (applicant == null) continue;

            if (applicant.UserId.HasValue && applicant.UserId.Value == currentUser.Id)
            {
                return true;
            }

            if (!string.IsNullOrEmpty(normalizedEmail))
            {
                if (!string.IsNullOrWhiteSpace(applicant.ApplicantDetail?.EmailAddress) &&
                    string.Equals(applicant.ApplicantDetail.EmailAddress.Trim(), normalizedEmail, StringComparison.OrdinalIgnoreCase))
                {
                    return true;
                }
                if (!string.IsNullOrWhiteSpace(applicant.CompanyDetail?.Email) &&
                    string.Equals(applicant.CompanyDetail.Email.Trim(), normalizedEmail, StringComparison.OrdinalIgnoreCase))
                {
                    return true;
                }
            }
        }

        return false;
    }

    private async Task<int> ResolveMaxRenewalDaysBeforeExpirationAsync(CancellationToken cancellationToken)
    {
        if (_systemConfigRepository == null)
        {
            return DefaultRenewalMaxDaysBeforeExpiration;
        }

        var cfg = await _systemConfigRepository.GetByKeyAsync("Renewal:DaysBeforeExpiration", cancellationToken);
        if (cfg == null || string.IsNullOrWhiteSpace(cfg.Value))
        {
            return DefaultRenewalMaxDaysBeforeExpiration;
        }

        var parsed = cfg.Value
            .Split(new[] { ',', ';' }, StringSplitOptions.RemoveEmptyEntries)
            .Select(s => int.TryParse(s.Trim(), out var v) && v >= 0 ? (int?)v : null)
            .Where(v => v.HasValue)
            .Select(v => v!.Value)
            .ToList();

        return parsed.Count > 0 ? parsed.Max() : DefaultRenewalMaxDaysBeforeExpiration;
    }
}
