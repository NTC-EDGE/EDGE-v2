using EDGE.Application.Common.Interfaces;
using MediatR;

namespace EDGE.Application.SystemConfigs.Commands.SendTestEmail;

public record SendTestEmailCommand(
    string RecipientEmail,
    bool? EmailEnabled = null,
    string? SmtpServer = null,
    int? SmtpPort = null,
    bool? UseSsl = null,
    string? SmtpUsername = null,
    string? SmtpPassword = null,
    string? FromEmail = null,
    string? FromName = null
) : IRequest<EmailDispatchResult>;
