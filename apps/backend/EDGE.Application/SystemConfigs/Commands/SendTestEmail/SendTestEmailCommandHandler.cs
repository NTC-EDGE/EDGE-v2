using System;
using System.Net;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Common.Interfaces;
using MediatR;

namespace EDGE.Application.SystemConfigs.Commands.SendTestEmail;

public class SendTestEmailCommandHandler : IRequestHandler<SendTestEmailCommand, EmailDispatchResult>
{
    private readonly IEmailService _emailService;

    public SendTestEmailCommandHandler(IEmailService emailService)
    {
        _emailService = emailService;
    }

    public async Task<EmailDispatchResult> Handle(SendTestEmailCommand request, CancellationToken cancellationToken)
    {
        var recipient = request.RecipientEmail.Trim();
        var utcStamp = DateTime.UtcNow.ToString("yyyy-MM-dd HH:mm:ss 'UTC'");
        var safeHost = WebUtility.HtmlEncode(request.SmtpServer ?? "(configured server)");

        var subject = $"NTC EDGE SMTP Test Email ({utcStamp})";
        var htmlBody = $@"<div style=""font-family:Inter,Segoe UI,Arial,sans-serif;max-width:560px;margin:0 auto;color:#0F172A;line-height:1.55;"">
  <h2 style=""margin:0 0 8px;color:#1E3A8A;"">NTC EDGE Email Delivery Verified</h2>
  <p>Your outbound SMTP configuration is working properly.</p>
  <p style=""margin:12px 0;padding:12px 14px;background:#F8FAFC;border:1px solid #CBD5E1;border-radius:8px;font-size:13px;"">
    <strong>Sent At:</strong> {WebUtility.HtmlEncode(utcStamp)}<br/>
    <strong>SMTP Host:</strong> {safeHost}
  </p>
</div>";

        var overrides = new EmailConnectionOverrides(
            EmailEnabled: request.EmailEnabled,
            SmtpServer: request.SmtpServer,
            SmtpPort: request.SmtpPort,
            UseSsl: request.UseSsl,
            SmtpUsername: request.SmtpUsername,
            SmtpPassword: request.SmtpPassword,
            FromEmail: request.FromEmail,
            FromName: request.FromName);

        return await _emailService.SendEmailWithDiagnosticsAsync(
            recipient,
            null,
            subject,
            htmlBody,
            overrides,
            cancellationToken);
    }
}
