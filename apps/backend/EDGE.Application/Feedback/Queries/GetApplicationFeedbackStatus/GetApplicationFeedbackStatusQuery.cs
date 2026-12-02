using System;
using MediatR;
using EDGE.Application.Feedback.DTOs;

namespace EDGE.Application.Feedback.Queries.GetApplicationFeedbackStatus;

public record GetApplicationFeedbackStatusQuery(Guid ApplicationId) : IRequest<ApplicationFeedbackStatusDto?>;
