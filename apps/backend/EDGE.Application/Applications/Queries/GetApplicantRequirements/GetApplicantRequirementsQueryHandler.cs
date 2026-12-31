using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Domain.Entities;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;

namespace EDGE.Application.Applications.Queries.GetApplicantRequirements;

public class GetApplicantRequirementsQueryHandler
    : IRequestHandler<GetApplicantRequirementsQuery, ApiResponse<List<ApplicantRequirementItemDto>>>
{
    private readonly IApplicationFullRepository _applicationRepository;
    private readonly IRequirementRepository _requirementRepository;
    private readonly IServiceRepository _serviceRepository;
    private readonly IStoredFileRepository _storedFileRepository;

    public GetApplicantRequirementsQueryHandler(
        IApplicationFullRepository applicationRepository,
        IRequirementRepository requirementRepository,
        IServiceRepository serviceRepository,
        IStoredFileRepository storedFileRepository)
    {
        _applicationRepository = applicationRepository;
        _requirementRepository = requirementRepository;
        _serviceRepository = serviceRepository;
        _storedFileRepository = storedFileRepository;
    }

    public async Task<ApiResponse<List<ApplicantRequirementItemDto>>> Handle(
        GetApplicantRequirementsQuery request,
        CancellationToken cancellationToken)
    {
        var app = await _applicationRepository.GetByIdWithDetailsAsync(request.ApplicationId, cancellationToken);
        if (app == null)
        {
            return ApiResponse<List<ApplicantRequirementItemDto>>.Fail($"Application '{request.ApplicationId}' was not found.");
        }

        var appApplicant = app.ApplicationApplicants.FirstOrDefault(aa =>
            aa.ApplicantId == request.ApplicantId ||
            aa.Id == request.ApplicantId ||
            (app.ApplicationApplicants.Count == 1 && (request.ApplicantId == app.Id || request.ApplicantId == Guid.Empty)));

        if (appApplicant == null && (request.ApplicantId == app.Id || app.ApplicationApplicants.Count == 1))
        {
            appApplicant = app.ApplicationApplicants.FirstOrDefault();
        }

        if (appApplicant == null)
        {
            return ApiResponse<List<ApplicantRequirementItemDto>>.Fail($"Applicant '{request.ApplicantId}' was not linked to application '{request.ApplicationId}'.");
        }

        var applicant = appApplicant.Applicant;
        var targetApplicantId = appApplicant.ApplicantId;

        // Resolve ServiceId and ServiceVariantId for this applicant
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

        List<ServiceVariantRequirement> rules = new();

        if (serviceId.HasValue && serviceId.Value != Guid.Empty)
        {
            rules = await _requirementRepository.GetServiceVariantRequirementsAsync(
                serviceId.Value,
                variantId,
                cancellationToken);
        }

        // Distinct rules by RequirementId, preferring explicit IsRequired = true
        var distinctRules = rules
            .GroupBy(svr => svr.RequirementId)
            .Select(g => g.OrderByDescending(x => x.IsRequired).First())
            .ToList();

        // Get submitted requirements for this applicant
        var applicantSubmissions = app.ApplicationRequirements
            .Where(ar =>
                ar.ApplicantId == targetApplicantId ||
                ar.ApplicantId == appApplicant.Id ||
                (app.ApplicationApplicants.Count == 1 && (ar.ApplicantId == app.Id || ar.ApplicantId == Guid.Empty)))
            .ToList();

        var resultList = new List<ApplicantRequirementItemDto>();
        var matchedSubmissionIds = new HashSet<Guid>();

        async Task<ApplicantRequirementAttachmentDto> BuildAttachmentDtoAsync(EDGE.Domain.Entities.ApplicationRequirement sub)
        {
            StoredFile? storedFile = null;
            if (sub.StoredFile != null && sub.StoredFileId.HasValue && sub.StoredFile.Id == sub.StoredFileId.Value)
            {
                storedFile = sub.StoredFile;
            }
            else if (sub.StoredFileId.HasValue)
            {
                storedFile = await _storedFileRepository.GetByIdAsync(sub.StoredFileId.Value, cancellationToken);
            }

            string? fileName = storedFile?.FileName;
            if (string.IsNullOrEmpty(fileName) && !string.IsNullOrEmpty(sub.Url))
            {
                fileName = Path.GetFileName(sub.Url);
            }

            return new ApplicantRequirementAttachmentDto
            {
                SubmittedRequirementId = sub.Id,
                StoredFileId = sub.StoredFileId ?? storedFile?.Id,
                FileName = fileName,
                ContentType = storedFile?.ContentType,
                FileSizeBytes = storedFile?.FileSizeBytes,
                Url = sub.Url,
                IsApproved = sub.IsApproved,
                UploadedAt = sub.CreatedAt
            };
        }

        foreach (var rule in distinctRules)
        {
            var reqName = rule.Requirement?.Name ?? "Document Requirement";
            var reqDesc = rule.Requirement?.Description;

            var matchingSubs = applicantSubmissions
                .Where(ar =>
                    !ar.IsDeleted &&
                    ((ar.ServiceVariantRequirementId.HasValue && ar.ServiceVariantRequirementId == rule.Id) ||
                     ar.RequirementId == rule.RequirementId))
                .OrderBy(ar => ar.CreatedAt)
                .ToList();

            var attachments = new List<ApplicantRequirementAttachmentDto>(matchingSubs.Count);
            foreach (var sub in matchingSubs)
            {
                matchedSubmissionIds.Add(sub.Id);
                attachments.Add(await BuildAttachmentDtoAsync(sub));
            }

            var primary = attachments.FirstOrDefault();

            resultList.Add(new ApplicantRequirementItemDto
            {
                RequirementId = rule.RequirementId,
                ServiceVariantRequirementId = rule.Id,
                RequirementName = reqName,
                Description = reqDesc,
                IsRequired = rule.IsRequired,
                SubmittedRequirementId = primary?.SubmittedRequirementId,
                StoredFileId = primary?.StoredFileId,
                FileName = primary?.FileName,
                ContentType = primary?.ContentType,
                FileSizeBytes = primary?.FileSizeBytes,
                Url = primary?.Url,
                IsApproved = primary?.IsApproved ?? false,
                UploadedAt = primary?.UploadedAt,
                Attachments = attachments
            });
        }

        // Group any extra submitted requirements not part of active service rules by RequirementId
        var extraGroups = applicantSubmissions
            .Where(s => !s.IsDeleted && !matchedSubmissionIds.Contains(s.Id))
            .OrderBy(s => s.CreatedAt)
            .GroupBy(s => s.RequirementId)
            .ToList();

        foreach (var group in extraGroups)
        {
            var firstSub = group.First();
            var reqMaster = firstSub.Requirement ?? await _requirementRepository.GetRequirementByIdAsync(firstSub.RequirementId, cancellationToken);
            var attachments = new List<ApplicantRequirementAttachmentDto>();
            foreach (var sub in group)
            {
                attachments.Add(await BuildAttachmentDtoAsync(sub));
            }
            var primary = attachments.FirstOrDefault();

            resultList.Add(new ApplicantRequirementItemDto
            {
                RequirementId = firstSub.RequirementId,
                ServiceVariantRequirementId = firstSub.ServiceVariantRequirementId,
                RequirementName = reqMaster?.Name ?? "Additional Document Attachment",
                Description = reqMaster?.Description,
                IsRequired = false,
                SubmittedRequirementId = primary?.SubmittedRequirementId,
                StoredFileId = primary?.StoredFileId,
                FileName = primary?.FileName,
                ContentType = primary?.ContentType,
                FileSizeBytes = primary?.FileSizeBytes,
                Url = primary?.Url,
                IsApproved = primary?.IsApproved ?? false,
                UploadedAt = primary?.UploadedAt,
                Attachments = attachments
            });
        }

        return ApiResponse<List<ApplicantRequirementItemDto>>.Success(
            resultList,
            "Applicant service requirements retrieved successfully.");
    }
}
