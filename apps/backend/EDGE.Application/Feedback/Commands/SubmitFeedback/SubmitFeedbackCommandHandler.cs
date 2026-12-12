using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;
using EDGE.Application.Common.Helpers;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Feedback.DTOs;

namespace EDGE.Application.Feedback.Commands.SubmitFeedback;

public class SubmitFeedbackCommandHandler : IRequestHandler<SubmitFeedbackCommand, FeedbackDto>
{
    private readonly IFeedbackRepository _feedbackRepository;
    private readonly ITenantRepository _tenantRepository;
    private readonly ITenantContextService _tenantContextService;
    private readonly IApplicationFullRepository _applicationRepository;
    private readonly IUnitOfWork _unitOfWork;
    private readonly IInAppNotificationDispatcher? _notificationDispatcher;

    public SubmitFeedbackCommandHandler(
        IFeedbackRepository feedbackRepository,
        ITenantRepository tenantRepository,
        ITenantContextService tenantContextService,
        IApplicationFullRepository applicationRepository,
        IUnitOfWork unitOfWork,
        IInAppNotificationDispatcher? notificationDispatcher = null)
    {
        _feedbackRepository = feedbackRepository;
        _tenantRepository = tenantRepository;
        _tenantContextService = tenantContextService;
        _applicationRepository = applicationRepository;
        _unitOfWork = unitOfWork;
        _notificationDispatcher = notificationDispatcher;
    }

    public async Task<FeedbackDto> Handle(SubmitFeedbackCommand request, CancellationToken cancellationToken)
    {
        var rawName = (request.SenderName ?? string.Empty).Trim();
        var rawEmail = (request.SenderEmail ?? string.Empty).Trim();
        var normalizedContext = string.Equals(request.FeedbackContext?.Trim(), "PreRelease", StringComparison.OrdinalIgnoreCase)
            ? "PreRelease"
            : "General";

        var resolvedTenantId = request.TenantId ?? _tenantContextService.TenantId;
        var resolvedReferenceNumber = string.IsNullOrWhiteSpace(request.ReferenceNumber) ? null : request.ReferenceNumber.Trim();
        var resolvedServiceName = string.IsNullOrWhiteSpace(request.ServiceName) ? null : request.ServiceName.Trim();

        if (request.ApplicationId.HasValue && request.ApplicationId.Value != Guid.Empty)
        {
            if (string.Equals(normalizedContext, "PreRelease", StringComparison.Ordinal))
            {
                var existingPreRelease = await _feedbackRepository.GetByApplicationIdAsync(
                    request.ApplicationId.Value,
                    "PreRelease",
                    cancellationToken);

                if (existingPreRelease != null)
                {
                    Tenant? existingTenant = existingPreRelease.TenantId.HasValue
                        ? await _tenantRepository.GetByIdAsync(existingPreRelease.TenantId.Value, cancellationToken)
                        : null;
                    return MapToDto(existingPreRelease, existingTenant);
                }
            }

            var linkedApp = await _applicationRepository.GetByIdWithDetailsAsync(request.ApplicationId.Value, false, cancellationToken);
            if (linkedApp != null)
            {
                if (linkedApp.TenantId != Guid.Empty)
                {
                    resolvedTenantId = linkedApp.TenantId;
                }
                if (string.IsNullOrWhiteSpace(resolvedReferenceNumber) && !string.IsNullOrWhiteSpace(linkedApp.ReferenceNumber))
                {
                    resolvedReferenceNumber = linkedApp.ReferenceNumber.Trim();
                }
                var primaryAppApplicantRow = linkedApp.ApplicationApplicants?
                    .OrderBy(aa => aa.SequenceOrder)
                    .FirstOrDefault();
                var primaryForm = linkedApp.FormSubmissions?.FirstOrDefault()?.Form;
                var appServiceName = primaryForm?.Service?.Name
                    ?? primaryForm?.ServiceVariant?.Service?.Name
                    ?? primaryForm?.Name;
                if (string.IsNullOrWhiteSpace(resolvedServiceName) && !string.IsNullOrWhiteSpace(appServiceName))
                {
                    resolvedServiceName = appServiceName.Trim();
                }
                if (!request.IsAnonymous && string.IsNullOrWhiteSpace(rawName))
                {
                    var primaryAppApplicant = primaryAppApplicantRow?.Applicant;
                    var detail = primaryAppApplicant?.ApplicantDetail;
                    var company = primaryAppApplicant?.CompanyDetail;
                    var fullName = detail != null
                        ? string.Join(" ", new[] { detail.FirstName, detail.LastName }.Where(s => !string.IsNullOrWhiteSpace(s)))
                        : company?.Name;
                    if (!string.IsNullOrWhiteSpace(fullName))
                    {
                        rawName = fullName.Trim();
                    }
                    if (string.IsNullOrWhiteSpace(rawEmail))
                    {
                        rawEmail = (detail?.EmailAddress ?? company?.Email ?? string.Empty).Trim();
                    }
                }
            }
        }

        Tenant? targetTenant = null;

        if (resolvedTenantId.HasValue && resolvedTenantId.Value != Guid.Empty)
        {
            targetTenant = await _tenantRepository.GetByIdAsync(resolvedTenantId.Value, cancellationToken);
        }

        if (targetTenant == null)
        {
            var allTenants = await _tenantRepository.GetAllAsync(cancellationToken);
            targetTenant = allTenants
                .Where(t => t.IsActive && !t.IsDeleted)
                .OrderBy(t => t.Code.Contains("NCR", StringComparison.OrdinalIgnoreCase) ? 0 : 1)
                .ThenBy(t => t.Code)
                .FirstOrDefault();
            resolvedTenantId = targetTenant?.Id;
        }

        var trimmedMessage = (request.Message ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(trimmedMessage) && string.Equals(normalizedContext, "PreRelease", StringComparison.Ordinal))
        {
            trimmedMessage = $"Client completed NTC / ARTA CSM Pre-Release Survey (Overall Satisfaction: {request.Rating}/5).";
        }

        var feedback = new EDGE.Domain.Entities.Feedback
        {
            TenantId = resolvedTenantId,
            ApplicationId = request.ApplicationId,
            FeedbackContext = normalizedContext,
            ReferenceNumber = resolvedReferenceNumber,
            ServiceName = resolvedServiceName,
            SenderName = request.IsAnonymous || string.IsNullOrWhiteSpace(rawName) ? "Anonymous User" : rawName,
            SenderEmail = request.IsAnonymous || string.IsNullOrWhiteSpace(rawEmail) ? "anonymous@hidden.local" : rawEmail,
            Subject = request.Subject.Trim(),
            Message = trimmedMessage,
            Rating = request.Rating,
            SurveyRatingsJson = string.IsNullOrWhiteSpace(request.SurveyRatingsJson) ? null : request.SurveyRatingsJson.Trim(),
            Status = "Pending",
            IsAnonymous = request.IsAnonymous
        };

        await _feedbackRepository.AddAsync(feedback, cancellationToken);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        if (_notificationDispatcher != null)
        {
            await _notificationDispatcher.DispatchToSuperAdminsAsync(
                tenantId: feedback.TenantId,
                type: EDGE.Domain.Enums.NotificationType.ClientFeedbackReceived,
                title: string.Equals(normalizedContext, "PreRelease", StringComparison.Ordinal)
                    ? $"ARTA CSM Survey Submitted ({feedback.Rating}/5)"
                    : $"New Client Feedback ({feedback.Rating}/5)",
                body: $"{feedback.SenderName}: {feedback.Subject}",
                actionUrl: "/feedback",
                referenceId: feedback.Id.ToString(),
                soundEvent: NotificationSoundEvents.General,
                cancellationToken: cancellationToken);
        }

        return MapToDto(feedback, targetTenant);
    }

    private static FeedbackDto MapToDto(EDGE.Domain.Entities.Feedback feedback, Tenant? targetTenant)
    {
        return new FeedbackDto
        {
            Id = feedback.Id,
            TenantId = feedback.TenantId,
            TenantName = targetTenant?.Name,
            TenantCode = targetTenant?.Code,
            ApplicationId = feedback.ApplicationId,
            FeedbackContext = feedback.FeedbackContext,
            ReferenceNumber = feedback.ReferenceNumber,
            ServiceName = feedback.ServiceName,
            SenderName = feedback.IsAnonymous ? IdentityMasker.MaskName(feedback.SenderName) : feedback.SenderName,
            SenderEmail = feedback.IsAnonymous ? IdentityMasker.MaskEmail(feedback.SenderEmail) : feedback.SenderEmail,
            Subject = feedback.Subject,
            Message = feedback.Message,
            Rating = feedback.Rating,
            SurveyRatingsJson = feedback.SurveyRatingsJson,
            Status = feedback.Status,
            IsAnonymous = feedback.IsAnonymous,
            CreatedAt = feedback.CreatedAt
        };
    }
}

