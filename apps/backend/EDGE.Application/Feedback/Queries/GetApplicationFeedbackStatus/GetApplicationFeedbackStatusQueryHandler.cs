using System;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Feedback.DTOs;

namespace EDGE.Application.Feedback.Queries.GetApplicationFeedbackStatus;

public class GetApplicationFeedbackStatusQueryHandler
    : IRequestHandler<GetApplicationFeedbackStatusQuery, ApplicationFeedbackStatusDto?>
{
    private readonly IApplicationFullRepository _applicationRepository;
    private readonly IFeedbackRepository _feedbackRepository;
    private readonly IRegionalConfigurationService _regionalConfigurationService;

    public GetApplicationFeedbackStatusQueryHandler(
        IApplicationFullRepository applicationRepository,
        IFeedbackRepository feedbackRepository,
        IRegionalConfigurationService regionalConfigurationService)
    {
        _applicationRepository = applicationRepository;
        _feedbackRepository = feedbackRepository;
        _regionalConfigurationService = regionalConfigurationService;
    }

    public async Task<ApplicationFeedbackStatusDto?> Handle(
        GetApplicationFeedbackStatusQuery request,
        CancellationToken cancellationToken)
    {
        if (request.ApplicationId == Guid.Empty)
        {
            return null;
        }

        var app = await _applicationRepository.GetByIdWithDetailsAsync(request.ApplicationId, false, cancellationToken);
        if (app == null)
        {
            return null;
        }

        var requireFeedbackBeforeRelease = true;
        if (app.TenantId != Guid.Empty)
        {
            var config = await _regionalConfigurationService.GetConfigurationAsync(app.TenantId, cancellationToken);
            requireFeedbackBeforeRelease = config.RequireFeedbackBeforeRelease;
        }

        var existingFeedback =
            await _feedbackRepository.GetByApplicationIdAsync(request.ApplicationId, "PreRelease", cancellationToken)
            ?? await _feedbackRepository.GetByApplicationIdAsync(request.ApplicationId, null, cancellationToken);

        var primaryForm = System.Linq.Enumerable.FirstOrDefault(
            app.FormSubmissions ?? Array.Empty<EDGE.Domain.Entities.FormSubmission>())?.Form;

        return new ApplicationFeedbackStatusDto
        {
            ApplicationId = app.Id,
            TenantId = app.TenantId != Guid.Empty ? app.TenantId : null,
            ReferenceNumber = app.ReferenceNumber,
            ServiceName = primaryForm?.Service?.Name ?? primaryForm?.ServiceVariant?.Service?.Name ?? primaryForm?.Name,
            RequireFeedbackBeforeRelease = requireFeedbackBeforeRelease,
            HasSubmittedFeedback = existingFeedback != null,
            FeedbackId = existingFeedback?.Id,
            Rating = existingFeedback?.Rating,
            SubmittedAt = existingFeedback?.CreatedAt
        };
    }
}
