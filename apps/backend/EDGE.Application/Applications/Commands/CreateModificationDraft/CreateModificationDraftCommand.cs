using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using FluentValidation;
using MediatR;
using Microsoft.Extensions.Logging;
using EDGE.Application.Applications.Dtos;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.Applications.Commands.CreateModificationDraft;

public sealed record CreateModificationDraftCommand(
    Guid SourceApplicationId,
    List<Guid>? ApplicantIds = null) : IRequest<ApiResponse<ApplicationDto>>;

public sealed class CreateModificationDraftCommandValidator : AbstractValidator<CreateModificationDraftCommand>
{
    public CreateModificationDraftCommandValidator()
    {
        RuleFor(x => x.SourceApplicationId)
            .NotEmpty().WithMessage("Source application ID is required.");

        When(x => x.ApplicantIds != null, () =>
        {
            RuleForEach(x => x.ApplicantIds!)
                .NotEmpty().WithMessage("Applicant IDs must be valid identifiers.");
        });
    }
}

public sealed class CreateModificationDraftCommandHandler
    : IRequestHandler<CreateModificationDraftCommand, ApiResponse<ApplicationDto>>
{
    private readonly IApplicationFullRepository _applicationRepository;
    private readonly IApplicantRepository _applicantRepository;
    private readonly IServiceVariantRepository _serviceVariantRepository;
    private readonly IFormRepository _formRepository;
    private readonly ICurrentUserService _currentUserService;
    private readonly IUserRepository _userRepository;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ILogger<CreateModificationDraftCommandHandler> _logger;
    private readonly IRegionalConfigurationService? _regionalConfigurationService;

    public CreateModificationDraftCommandHandler(
        IApplicationFullRepository applicationRepository,
        IApplicantRepository applicantRepository,
        IServiceVariantRepository serviceVariantRepository,
        IFormRepository formRepository,
        ICurrentUserService currentUserService,
        IUserRepository userRepository,
        IUnitOfWork unitOfWork,
        ILogger<CreateModificationDraftCommandHandler> logger,
        IRegionalConfigurationService? regionalConfigurationService = null)
    {
        _applicationRepository = applicationRepository;
        _applicantRepository = applicantRepository;
        _serviceVariantRepository = serviceVariantRepository;
        _formRepository = formRepository;
        _currentUserService = currentUserService;
        _userRepository = userRepository;
        _unitOfWork = unitOfWork;
        _logger = logger;
        _regionalConfigurationService = regionalConfigurationService;
    }

    public async Task<ApiResponse<ApplicationDto>> Handle(
        CreateModificationDraftCommand request,
        CancellationToken cancellationToken)
    {
        var currentUser = await _userRepository.ResolveCurrentUserAsync(_currentUserService, cancellationToken);
        if (currentUser == null || currentUser.IsDeleted)
        {
            throw new UnauthorizedAccessException("Unable to identify your signed-in account.");
        }

        var source = await _applicationRepository.GetByIdWithDetailsAsync(
            request.SourceApplicationId,
            asNoTracking: true,
            cancellationToken);

        if (source == null || source.IsDeleted)
        {
            return ApiResponse<ApplicationDto>.Fail("The source application could not be found.");
        }

        if (!currentUser.IsSuperAdmin && (!source.UserId.HasValue || source.UserId.Value != currentUser.Id))
        {
            throw new UnauthorizedAccessException("You can only apply for modification on your own completed applications.");
        }

        if (source.Intent == ApplicationIntent.AssessmentOnly)
        {
            return ApiResponse<ApplicationDto>.Fail("Pre-assessment applications cannot be modified. Submit an official application first.");
        }

        if (source.Status != ApplicationStatus.Completed && source.Status != ApplicationStatus.Approved)
        {
            return ApiResponse<ApplicationDto>.Fail("Only completed applications are eligible for modification.");
        }

        var orderedEntries = (source.ApplicationApplicants ?? Enumerable.Empty<ApplicationApplicant>())
            .Where(aa => aa.Applicant != null)
            .OrderBy(aa => aa.SequenceOrder)
            .ToList();

        var eligibleEntries = orderedEntries
            .Where(aa => aa.Applicant != null && aa.Applicant.Status != ApplicantStatus.Incomplete)
            .ToList();

        if (eligibleEntries.Count == 0)
        {
            return ApiResponse<ApplicationDto>.Fail("This application has no completed applicants eligible for modification.");
        }

        List<ApplicationApplicant> selectedEntries;
        if (request.ApplicantIds != null && request.ApplicantIds.Count > 0)
        {
            var requestedSet = new HashSet<Guid>(request.ApplicantIds);
            var eligibleById = eligibleEntries.ToDictionary(aa => aa.ApplicantId);

            foreach (var requestedId in requestedSet)
            {
                if (!eligibleById.ContainsKey(requestedId))
                {
                    return ApiResponse<ApplicationDto>.Fail(
                        "One or more selected applicants are not completed or do not belong to this application.");
                }
            }

            selectedEntries = eligibleEntries
                .Where(aa => requestedSet.Contains(aa.ApplicantId))
                .ToList();
        }
        else
        {
            selectedEntries = eligibleEntries;
        }

        var primarySourceApplicant = selectedEntries[0].Applicant!;
        var primaryService = primarySourceApplicant.Service
            ?? orderedEntries.Select(e => e.Applicant?.Service).FirstOrDefault(s => s != null);
        var primaryServiceId = primarySourceApplicant.ServiceId ?? primaryService?.Id;

        if (!primaryServiceId.HasValue || primaryServiceId.Value == Guid.Empty)
        {
            return ApiResponse<ApplicationDto>.Fail("Unable to determine the service for this application.");
        }

        var serviceVariants = await _serviceVariantRepository.GetByServiceIdAsync(primaryServiceId.Value, cancellationToken);
        var modificationVariant = serviceVariants.FirstOrDefault(v => !v.IsDeleted && v.Type == ServiceVariantType.Modification);
        if (modificationVariant == null)
        {
            return ApiResponse<ApplicationDto>.Fail("Modification is not available for this service.");
        }

        if (_regionalConfigurationService != null && source.TenantId != Guid.Empty)
        {
            var visibility = await _regionalConfigurationService.GetServiceVisibilityAsync(source.TenantId, cancellationToken);
            if (visibility != null &&
                (visibility.HiddenServiceIds.Contains(primaryServiceId.Value) ||
                 visibility.HiddenVariantIds.Contains(modificationVariant.Id)))
            {
                return ApiResponse<ApplicationDto>.Fail("Modification for this service is currently unavailable in this regional office.");
            }
        }

        var targetSubmissionMode = selectedEntries.Count > 1 ? SubmissionMode.Bulk : SubmissionMode.Single;
        if (targetSubmissionMode == SubmissionMode.Bulk &&
            primaryService != null &&
            !AllowsBulkFromContract(primaryService.Contract))
        {
            return ApiResponse<ApplicationDto>.Fail("Bulk modification is not enabled for this service. Please select one item at a time.");
        }

        var targetForm = await _formRepository.GetFormByServiceIdAsync(
            primaryServiceId.Value,
            modificationVariant.Id,
            null,
            cancellationToken);

        var targetFields = (targetForm?.Sections ?? Enumerable.Empty<FormSection>())
            .SelectMany(s => s.SectionFields ?? Enumerable.Empty<SectionField>())
            .Select(sf => sf.Field)
            .Where(f => f != null && !f.IsDeleted)
            .Cast<Field>()
            .GroupBy(f => f.Id)
            .Select(g => g.First())
            .ToList();

        var targetFieldsById = targetFields.ToDictionary(f => f.Id);
        var targetFieldsByLabel = new Dictionary<string, Field>(StringComparer.OrdinalIgnoreCase);
        foreach (var field in targetFields)
        {
            var normalized = NormalizeLabel(field.Label);
            if (!string.IsNullOrEmpty(normalized) && !targetFieldsByLabel.ContainsKey(normalized))
            {
                targetFieldsByLabel[normalized] = field;
            }
        }

        var newApplication = new Domain.Entities.Application
        {
            TenantId = source.TenantId,
            RegionId = source.RegionId,
            Office = source.Office,
            ReferenceNumber = $"REF-{Guid.NewGuid().ToString("N")[..8].ToUpperInvariant()}",
            Status = ApplicationStatus.Draft,
            Intent = ApplicationIntent.Regular,
            SubmissionMode = targetSubmissionMode,
            DataEntryMethod = DataEntryMethod.Manual,
            UserId = currentUser.Id,
            IsGuest = false,
            RenewedFromApplicationId = null
        };

        await _applicationRepository.AddAsync(newApplication, cancellationToken);

        var sourceFormSubmissions = (source.FormSubmissions ?? Enumerable.Empty<FormSubmission>()).ToList();
        var sourceIssuedDocs = (source.IssuedDocumentDetails ?? Enumerable.Empty<IssuedDocumentDetail>())
            .Where(d => !d.IsDeleted)
            .ToList();

        var seq = 1;
        foreach (var entry in selectedEntries)
        {
            var srcApplicant = entry.Applicant!;

            CompanyDetail? clonedCompany = null;
            var srcCompany = srcApplicant.CompanyDetail ?? srcApplicant.ApplicantDetail?.CompanyDetail;
            if (srcCompany != null)
            {
                clonedCompany = new CompanyDetail
                {
                    BarangayId = srcCompany.BarangayId,
                    Address = srcCompany.Address,
                    Name = srcCompany.Name,
                    RegistrationNumber = srcCompany.RegistrationNumber,
                    ContactNumber = srcCompany.ContactNumber,
                    Email = srcCompany.Email,
                    EntityType = srcCompany.EntityType
                };
                await _applicantRepository.AddCompanyDetailAsync(clonedCompany, cancellationToken);
            }

            ApplicantDetail? clonedDetail = null;
            if (srcApplicant.ApplicantDetail != null)
            {
                var sd = srcApplicant.ApplicantDetail;
                clonedDetail = new ApplicantDetail
                {
                    BarangayId = sd.BarangayId,
                    CompanyDetailId = clonedCompany?.Id,
                    CompanyDetail = clonedCompany,
                    Address = sd.Address,
                    FirstName = sd.FirstName,
                    MiddleName = sd.MiddleName,
                    LastName = sd.LastName,
                    Suffix = sd.Suffix,
                    Nationality = sd.Nationality,
                    Sex = sd.Sex,
                    Height = sd.Height,
                    Weight = sd.Weight,
                    BirthDate = sd.BirthDate,
                    EmailAddress = sd.EmailAddress,
                    ContactNumber = sd.ContactNumber,
                    ZipCode = sd.ZipCode,
                    SchoolAttended = sd.SchoolAttended,
                    CourseTaken = sd.CourseTaken,
                    YearGraduated = sd.YearGraduated,
                    ESignature = sd.ESignature
                };
                await _applicantRepository.AddApplicantDetailAsync(clonedDetail, cancellationToken);
            }

            var newApplicant = new Applicant
            {
                TenantId = source.TenantId,
                UserId = currentUser.Id,
                IsGuest = false,
                ApplicantType = srcApplicant.ApplicantType,
                ApplicantDetailId = clonedDetail?.Id,
                ApplicantDetail = clonedDetail,
                CompanyDetailId = clonedCompany?.Id,
                CompanyDetail = clonedCompany,
                Status = ApplicantStatus.Incomplete,
                ServiceId = srcApplicant.ServiceId ?? primaryServiceId.Value,
                ServiceVariantId = modificationVariant.Id,
                SecondaryServiceVariantId = null,
                IncludeModification = false,
                IncludeDuplicate = false
            };

            await _applicantRepository.AddApplicantAsync(newApplicant, cancellationToken);
            await _applicationRepository.AddApplicationApplicantAsync(new ApplicationApplicant
            {
                ApplicationId = newApplication.Id,
                ApplicantId = newApplicant.Id,
                SequenceOrder = seq++
            }, cancellationToken);

            var srcSubmission = sourceFormSubmissions.FirstOrDefault(fs => fs.ApplicantId == srcApplicant.Id)
                ?? (selectedEntries.Count == 1 ? sourceFormSubmissions.FirstOrDefault() : null);

            var resolvedFormId = targetForm?.Id ?? srcSubmission?.FormId;
            if (resolvedFormId.HasValue && resolvedFormId.Value != Guid.Empty)
            {
                var newSubmission = new FormSubmission
                {
                    ApplicationId = newApplication.Id,
                    FormId = resolvedFormId.Value,
                    ApplicantId = newApplicant.Id
                };
                await _applicationRepository.AddFormSubmissionAsync(newSubmission, cancellationToken);

                var valuesByFieldId = new Dictionary<Guid, (string? CustomLabel, string Value)>();

                if (srcSubmission?.FieldValues != null)
                {
                    foreach (var fv in srcSubmission.FieldValues)
                    {
                        if (string.IsNullOrWhiteSpace(fv.Value))
                        {
                            continue;
                        }

                        Guid mappedFieldId = fv.FieldId;
                        string? customLabel = fv.CustomLabel;

                        if (targetFields.Count > 0 && !targetFieldsById.ContainsKey(fv.FieldId))
                        {
                            var sourceLabel = NormalizeLabel(fv.Field?.Label ?? fv.CustomLabel);
                            if (!string.IsNullOrEmpty(sourceLabel) &&
                                targetFieldsByLabel.TryGetValue(sourceLabel, out var matchedTarget))
                            {
                                mappedFieldId = matchedTarget.Id;
                                customLabel = matchedTarget.Label;
                            }
                            else
                            {
                                continue;
                            }
                        }

                        valuesByFieldId[mappedFieldId] = (customLabel, fv.Value);
                    }
                }

                // Inject issued credential metadata into matching modification form fields
                var matchedIssuedDoc = sourceIssuedDocs.FirstOrDefault(d => d.ApplicantId == srcApplicant.Id)
                    ?? (orderedEntries.Count == 1 ? sourceIssuedDocs.FirstOrDefault() : null);

                if (matchedIssuedDoc != null && targetFields.Count > 0)
                {
                    TryInjectCredentialField(
                        targetFields,
                        valuesByFieldId,
                        matchedIssuedDoc.LicenseNumber,
                        overwriteExisting: true,
                        label => label.Contains("license number") || label.Contains("license no") ||
                                 label.Contains("permit number") || label.Contains("permit no") ||
                                 label.Contains("certificate number") || label.Contains("certificate no") ||
                                 label.Contains("accreditation number") || label.Contains("accreditation no") ||
                                 label.Contains("previous license") || label.Contains("existing license"));

                    TryInjectCredentialField(
                        targetFields,
                        valuesByFieldId,
                        matchedIssuedDoc.CallSign,
                        overwriteExisting: false,
                        label => label.Contains("call sign") || label.Contains("callsign"));

                    TryInjectCredentialField(
                        targetFields,
                        valuesByFieldId,
                        matchedIssuedDoc.StationClass,
                        overwriteExisting: false,
                        label => label.Contains("class of station") || label.Contains("station class"));

                    TryInjectCredentialField(
                        targetFields,
                        valuesByFieldId,
                        matchedIssuedDoc.FrequencyBand,
                        overwriteExisting: false,
                        label => label.Contains("frequency band"));

                    if (matchedIssuedDoc.ExpiryDate.HasValue)
                    {
                        TryInjectCredentialField(
                            targetFields,
                            valuesByFieldId,
                            matchedIssuedDoc.ExpiryDate.Value.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                            overwriteExisting: true,
                            label => label.Contains("expiry date") || label.Contains("expiration date") ||
                                     label.Contains("valid until"));
                    }
                }

                foreach (var kvp in valuesByFieldId)
                {
                    await _applicationRepository.AddFormFieldValueAsync(new FormFieldValue
                    {
                        FormSubmissionId = newSubmission.Id,
                        FieldId = kvp.Key,
                        CustomLabel = kvp.Value.CustomLabel,
                        Value = kvp.Value.Value
                    }, cancellationToken);
                }
            }
        }

        var sourceRef = !string.IsNullOrWhiteSpace(source.ApplicationNumber)
            ? source.ApplicationNumber
            : source.ReferenceNumber ?? source.Id.ToString("N")[..8].ToUpperInvariant();

        await _applicationRepository.AddApplicationHistoryAsync(new ApplicationHistory
        {
            ApplicationId = newApplication.Id,
            FromStatus = ApplicationStatus.Draft,
            ToStatus = ApplicationStatus.Draft,
            PerformedByUserId = currentUser.Id,
            StaffName = currentUser.GetFullName(),
            StaffRole = "Applicant",
            Action = "Modification Draft Created",
            Remarks = $"Created from completed application #{sourceRef} ({selectedEntries.Count} selected item{(selectedEntries.Count == 1 ? "" : "s")}).",
            Timestamp = DateTime.UtcNow
        }, cancellationToken);

        await _unitOfWork.SaveChangesAsync(cancellationToken);

        _logger.LogInformation(
            "Created modification draft {NewApplicationId} ({Mode}, {Count} applicants) from completed application {SourceApplicationId} for user {UserId}.",
            newApplication.Id,
            targetSubmissionMode,
            selectedEntries.Count,
            source.Id,
            currentUser.Id);

        var resultDto = new ApplicationDto
        {
            Id = newApplication.Id,
            TenantId = newApplication.TenantId,
            RegionId = newApplication.RegionId,
            Office = newApplication.Office,
            ReferenceNumber = newApplication.ReferenceNumber,
            Status = newApplication.Status.ToString(),
            Intent = newApplication.Intent.ToString(),
            SubmissionMode = newApplication.SubmissionMode.ToString(),
            UserId = newApplication.UserId,
            CreatedAt = newApplication.CreatedAt,
            ServiceId = primaryServiceId.Value,
            ServiceName = primaryService?.Name,
            ServiceCategoryId = primaryService?.ServiceCategoryId,
            ServiceCategory = primaryService?.ServiceCategory?.Name,
            ServiceCategoryName = primaryService?.ServiceCategory?.Name,
            ServiceCategoryCode = primaryService?.ServiceCategory?.Code,
            ServiceVariantId = modificationVariant.Id,
            ServiceVariantName = string.IsNullOrWhiteSpace(modificationVariant.Description) ? "Modification" : modificationVariant.Description,
            ServiceVariantType = ServiceVariantType.Modification.ToString()
        };

        return ApiResponse<ApplicationDto>.Success(
            resultDto,
            "Modification draft created successfully.");
    }

    private static string NormalizeLabel(string? label)
    {
        if (string.IsNullOrWhiteSpace(label)) return string.Empty;
        return string.Join(' ', label.Trim().ToLowerInvariant().Split(' ', StringSplitOptions.RemoveEmptyEntries));
    }

    private static void TryInjectCredentialField(
        List<Field> targetFields,
        Dictionary<Guid, (string? CustomLabel, string Value)> valuesByFieldId,
        string? credentialValue,
        bool overwriteExisting,
        Func<string, bool> predicate)
    {
        if (string.IsNullOrWhiteSpace(credentialValue)) return;

        foreach (var field in targetFields)
        {
            var normalized = NormalizeLabel(field.Label);
            if (!predicate(normalized)) continue;

            if (!overwriteExisting &&
                valuesByFieldId.TryGetValue(field.Id, out var existing) &&
                !string.IsNullOrWhiteSpace(existing.Value))
            {
                continue;
            }

            valuesByFieldId[field.Id] = (field.Label, credentialValue.Trim());
        }
    }

    private static bool AllowsBulkFromContract(string? contractJson)
    {
        if (string.IsNullOrWhiteSpace(contractJson)) return true;
        try
        {
            using var doc = JsonDocument.Parse(contractJson);
            if (doc.RootElement.TryGetProperty("allowsBulkSubmission", out var prop) &&
                (prop.ValueKind == JsonValueKind.True || prop.ValueKind == JsonValueKind.False))
            {
                return prop.GetBoolean();
            }
        }
        catch
        {
            // Ignore malformed contract JSON and default to allowing bulk
        }
        return true;
    }
}
