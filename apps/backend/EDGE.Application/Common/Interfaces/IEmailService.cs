using System.Threading;
using System.Threading.Tasks;

namespace EDGE.Application.Common.Interfaces;

public record EmailConnectionOverrides(
    bool? EmailEnabled = null,
    string? SmtpServer = null,
    int? SmtpPort = null,
    bool? UseSsl = null,
    string? SmtpUsername = null,
    string? SmtpPassword = null,
    string? FromEmail = null,
    string? FromName = null);

public record EmailDispatchResult(
    bool Succeeded,
    bool Simulated,
    string Message,
    string? ErrorDetail,
    string? ResolvedHost,
    int ResolvedPort,
    bool UseSsl,
    string? FromAddress,
    bool HasCredentials,
    long DurationMs);

public interface IEmailService
{
    Task<bool> SendEmailAsync(
        string toEmail,
        string? toName,
        string subject,
        string htmlBody,
        CancellationToken cancellationToken = default);

    async Task<EmailDispatchResult> SendEmailWithDiagnosticsAsync(
        string toEmail,
        string? toName,
        string subject,
        string htmlBody,
        EmailConnectionOverrides? overrides = null,
        CancellationToken cancellationToken = default)
    {
        var sent = await SendEmailAsync(toEmail, toName, subject, htmlBody, cancellationToken);
        return new EmailDispatchResult(
            Succeeded: sent,
            Simulated: false,
            Message: sent ? "Email dispatched successfully." : "Email delivery failed.",
            ErrorDetail: sent ? null : "Check server logs for SMTP details.",
            ResolvedHost: overrides?.SmtpServer,
            ResolvedPort: overrides?.SmtpPort ?? 587,
            UseSsl: overrides?.UseSsl ?? true,
            FromAddress: overrides?.FromEmail,
            HasCredentials: !string.IsNullOrWhiteSpace(overrides?.SmtpUsername),
            DurationMs: 0);
    }
}
