using System;
using MediatR;
using EDGE.Application.Feedback.DTOs;

namespace EDGE.Application.Feedback.Commands.SubmitFeedback;

public record SubmitFeedbackCommand(
    string SenderName,
    string SenderEmail,
    string Subject,
    string Message,
    int Rating,
    bool IsAnonymous = false,
    Guid? TenantId = null,
    Guid? ApplicationId = null,
    string? FeedbackContext = null,
    string? ReferenceNumber = null,
    string? ServiceName = null,
    string? SurveyRatingsJson = null
) : IRequest<FeedbackDto>;

