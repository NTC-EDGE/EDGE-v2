using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Mail;
using System.Net.Mime;
using System.Net.Sockets;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.SystemConfigs;
using EDGE.Infrastructure.Options;

namespace EDGE.Infrastructure.Services;

public class SmtpEmailService : IEmailService
{
    public const string NtcLogoContentId = "ntc-official-seal";
    private readonly EmailOptions _options;
    private readonly ISystemConfigRepository _systemConfigRepository;
    private readonly ILogger<SmtpEmailService> _logger;
    private readonly IReportLogoProvider? _reportLogoProvider;

    public SmtpEmailService(
        IOptions<EmailOptions> options,
        ISystemConfigRepository systemConfigRepository,
        ILogger<SmtpEmailService> logger,
        IReportLogoProvider? reportLogoProvider = null)
    {
        _options = options.Value;
        _systemConfigRepository = systemConfigRepository;
        _logger = logger;
        _reportLogoProvider = reportLogoProvider;
    }

    public async Task<bool> SendEmailAsync(
        string toEmail,
        string? toName,
        string subject,
        string htmlBody,
        CancellationToken cancellationToken = default)
    {
        var result = await SendEmailWithDiagnosticsAsync(
            toEmail,
            toName,
            subject,
            htmlBody,
            overrides: null,
            cancellationToken: cancellationToken);

        return result.Succeeded && !result.Simulated;
    }

    public async Task<EmailDispatchResult> SendEmailWithDiagnosticsAsync(
        string toEmail,
        string? toName,
        string subject,
        string htmlBody,
        EmailConnectionOverrides? overrides = null,
        CancellationToken cancellationToken = default)
    {
        var stopwatch = Stopwatch.StartNew();

        if (string.IsNullOrWhiteSpace(toEmail) || !toEmail.Contains('@'))
        {
            _logger.LogWarning("Skipped sending email because recipient address '{ToEmail}' is invalid.", toEmail);
            return new EmailDispatchResult(
                Succeeded: false,
                Simulated: false,
                Message: "Invalid recipient email address.",
                ErrorDetail: $"Recipient '{toEmail}' is not a valid email address.",
                ResolvedHost: null,
                ResolvedPort: 0,
                UseSsl: false,
                FromAddress: null,
                HasCredentials: false,
                DurationMs: stopwatch.ElapsedMilliseconds);
        }

        // Resolve enabled switch (overrides > DB > EmailOptions)
        var effectiveEnabled = _options.Enabled;
        var dbEmailEnabled = await _systemConfigRepository.GetByKeyAsync("EMAIL_ENABLED", cancellationToken);
        bool? parsedDbEmailEnabled = null;
        if (dbEmailEnabled != null && bool.TryParse(dbEmailEnabled.Value?.Trim(), out var isDbEmailEnabled))
        {
            parsedDbEmailEnabled = isDbEmailEnabled;
            effectiveEnabled = isDbEmailEnabled;
        }
        if (overrides?.EmailEnabled.HasValue == true)
        {
            effectiveEnabled = overrides.EmailEnabled.Value;
        }

        var smtpHost = _options.SmtpHost?.Trim() ?? string.Empty;
        var smtpPort = _options.SmtpPort;
        var useSsl = _options.UseSsl;
        var smtpUsername = _options.SmtpUsername?.Trim() ?? string.Empty;
        var smtpPassword = _options.SmtpPassword ?? string.Empty;
        var fromAddress = _options.FromAddress?.Trim() ?? string.Empty;
        var fromName = _options.FromName?.Trim() ?? string.Empty;

        // Read DB System Configuration values (non-empty DB values override EmailOptions,
        // except an untouched seeded placeholder host does not shadow a real configured env host)
        var dbHost = await _systemConfigRepository.GetByKeyAsync("SMTP_SERVER", cancellationToken);
        var dbUsername = await _systemConfigRepository.GetByKeyAsync("SMTP_USERNAME", cancellationToken);
        var dbHostValue = dbHost?.Value?.Trim();
        var dbUsernameValue = dbUsername?.Value?.Trim();
        var isDbPlaceholderHost = string.Equals(dbHostValue, "smtp.ntc.gov.ph", StringComparison.OrdinalIgnoreCase);
        var hasRealEnvHost = !string.IsNullOrWhiteSpace(smtpHost) &&
            !string.Equals(smtpHost, "smtp.ntc.gov.ph", StringComparison.OrdinalIgnoreCase);

        if (!string.IsNullOrWhiteSpace(dbHostValue))
        {
            if (!(isDbPlaceholderHost && string.IsNullOrWhiteSpace(dbUsernameValue) && hasRealEnvHost))
            {
                smtpHost = dbHostValue;
            }
        }

        var dbPort = await _systemConfigRepository.GetByKeyAsync("SMTP_PORT", cancellationToken);
        if (!string.IsNullOrWhiteSpace(dbPort?.Value) && int.TryParse(dbPort.Value.Trim(), out var parsedPort) && parsedPort > 0)
        {
            smtpPort = parsedPort;
        }
        else if (smtpPort <= 0)
        {
            smtpPort = 587;
        }

        var dbUseSsl = await _systemConfigRepository.GetByKeyAsync("SMTP_USE_SSL", cancellationToken);
        if (!string.IsNullOrWhiteSpace(dbUseSsl?.Value) && bool.TryParse(dbUseSsl.Value.Trim(), out var parsedSsl))
        {
            useSsl = parsedSsl;
        }

        if (!string.IsNullOrWhiteSpace(dbUsernameValue))
        {
            smtpUsername = dbUsernameValue;
        }

        var dbPassword = await _systemConfigRepository.GetByKeyAsync("SMTP_PASSWORD", cancellationToken);
        if (!string.IsNullOrWhiteSpace(dbPassword?.Value) && !SystemConfigSecrets.IsMaskedPlaceholder(dbPassword.Value))
        {
            smtpPassword = dbPassword.Value;
        }

        var dbFromEmail = await _systemConfigRepository.GetByKeyAsync("SMTP_FROM_EMAIL", cancellationToken);
        if (!string.IsNullOrWhiteSpace(dbFromEmail?.Value))
        {
            fromAddress = dbFromEmail.Value.Trim();
        }
        else if (string.IsNullOrWhiteSpace(fromAddress))
        {
            var dbSupportEmail = await _systemConfigRepository.GetByKeyAsync("SUPPORT_EMAIL", cancellationToken);
            fromAddress = !string.IsNullOrWhiteSpace(dbSupportEmail?.Value) ? dbSupportEmail.Value.Trim() : "no-reply@ntc.gov.ph";
        }

        var dbFromName = await _systemConfigRepository.GetByKeyAsync("SMTP_FROM_NAME", cancellationToken);
        if (!string.IsNullOrWhiteSpace(dbFromName?.Value))
        {
            fromName = dbFromName.Value.Trim();
        }

        // Apply optional in-memory overrides (e.g., testing unsaved Admin System Config inputs)
        if (overrides != null)
        {
            if (!string.IsNullOrWhiteSpace(overrides.SmtpServer)) smtpHost = overrides.SmtpServer.Trim();
            if (overrides.SmtpPort.HasValue && overrides.SmtpPort.Value > 0) smtpPort = overrides.SmtpPort.Value;
            if (overrides.UseSsl.HasValue) useSsl = overrides.UseSsl.Value;
            if (!string.IsNullOrWhiteSpace(overrides.SmtpUsername)) smtpUsername = overrides.SmtpUsername.Trim();
            if (!string.IsNullOrWhiteSpace(overrides.SmtpPassword) && !SystemConfigSecrets.IsMaskedPlaceholder(overrides.SmtpPassword))
            {
                smtpPassword = overrides.SmtpPassword;
            }
            if (!string.IsNullOrWhiteSpace(overrides.FromEmail)) fromAddress = overrides.FromEmail.Trim();
            if (!string.IsNullOrWhiteSpace(overrides.FromName)) fromName = overrides.FromName.Trim();
        }

        var hasCredentials = !string.IsNullOrWhiteSpace(smtpUsername) && !string.IsNullOrWhiteSpace(smtpPassword);

        if (!effectiveEnabled)
        {
            var disabledReason = overrides?.EmailEnabled == false
                ? "Outbound email delivery is disabled in the current test settings."
                : parsedDbEmailEnabled == false
                    ? "Outbound email delivery is disabled in System Configuration."
                    : "Outbound email delivery is disabled in server configuration.";
            _logger.LogInformation("{Reason} Skipped email to '{ToEmail}' with Subject: '{Subject}'.", disabledReason, toEmail, subject);
            return new EmailDispatchResult(
                Succeeded: false,
                Simulated: true,
                Message: "Outbound email delivery is currently disabled.",
                ErrorDetail: disabledReason,
                ResolvedHost: smtpHost,
                ResolvedPort: smtpPort,
                UseSsl: useSsl,
                FromAddress: fromAddress,
                HasCredentials: hasCredentials,
                DurationMs: stopwatch.ElapsedMilliseconds);
        }

        var placeholderAuthorizedUser = !string.IsNullOrWhiteSpace(overrides?.SmtpUsername)
            ? overrides.SmtpUsername.Trim()
            : (!string.IsNullOrWhiteSpace(dbUsernameValue)
                ? dbUsernameValue
                : (string.Equals(_options.SmtpHost?.Trim(), "smtp.ntc.gov.ph", StringComparison.OrdinalIgnoreCase)
                    ? _options.SmtpUsername?.Trim()
                    : null));

        bool isUnconfiguredPlaceholderHost = string.IsNullOrWhiteSpace(smtpHost) ||
            (string.Equals(smtpHost, "smtp.ntc.gov.ph", StringComparison.OrdinalIgnoreCase) && string.IsNullOrWhiteSpace(placeholderAuthorizedUser));

        if (isUnconfiguredPlaceholderHost)
        {
            _logger.LogWarning(
                "[Email Dispatch Skipped] To: {ToName} <{ToEmail}> | Subject: {Subject} — SMTP_SERVER ({Host}) or SMTP_USERNAME is not configured.",
                toName ?? "Recipient",
                toEmail,
                subject,
                smtpHost);
            return new EmailDispatchResult(
                Succeeded: false,
                Simulated: true,
                Message: "SMTP server is not configured yet.",
                ErrorDetail: "Configure a live SMTP Server Host (e.g. smtp.gmail.com, smtp-relay.brevo.com, or your agency relay) along with SMTP Username and Password.",
                ResolvedHost: smtpHost,
                ResolvedPort: smtpPort,
                UseSsl: useSsl,
                FromAddress: fromAddress,
                HasCredentials: hasCredentials,
                DurationMs: stopwatch.ElapsedMilliseconds);
        }

        if (smtpPort == 465 && useSsl)
        {
            return new EmailDispatchResult(
                Succeeded: false,
                Simulated: false,
                Message: "Port 465 (Implicit SSL) is not supported for outbound SMTP.",
                ErrorDetail: "Change SMTP Port to 587 with SSL/STARTTLS enabled (recommended by Gmail, Office 365, Brevo, SendGrid, and AWS SES).",
                ResolvedHost: smtpHost,
                ResolvedPort: smtpPort,
                UseSsl: useSsl,
                FromAddress: fromAddress,
                HasCredentials: hasCredentials,
                DurationMs: stopwatch.ElapsedMilliseconds);
        }

        MemoryStream? logoStream = null;
        try
        {
            var bodyContent = htmlBody ?? string.Empty;

            using var message = new MailMessage
            {
                From = new MailAddress(fromAddress, string.IsNullOrWhiteSpace(fromName) ? "NTC EDGE Portal" : fromName),
                Subject = subject,
                Body = bodyContent,
                IsBodyHtml = true
            };

            if (bodyContent.Contains($"cid:{NtcLogoContentId}", StringComparison.OrdinalIgnoreCase))
            {
                byte[]? configuredLogoBytes = null;
                string logoContentType = "image/png";
                string logoName = "ntc-seal.png";

                if (_reportLogoProvider != null)
                {
                    var logos = await _reportLogoProvider.GetLogosAsync(cancellationToken);
                    if (logos.ApplyToEmails && logos.AgencySeal.Bytes.Length > 0)
                    {
                        configuredLogoBytes = logos.AgencySeal.Bytes;
                        logoContentType = logos.AgencySeal.ContentType;
                        logoName = logos.AgencySeal.FileName;
                    }
                }

                if (configuredLogoBytes != null && configuredLogoBytes.Length > 0)
                {
                    var htmlView = AlternateView.CreateAlternateViewFromString(bodyContent, System.Text.Encoding.UTF8, MediaTypeNames.Text.Html);
                    logoStream = new MemoryStream(configuredLogoBytes);
                    var logoResource = new LinkedResource(logoStream, logoContentType)
                    {
                        ContentId = NtcLogoContentId,
                        TransferEncoding = TransferEncoding.Base64
                    };
                    logoResource.ContentType.Name = logoName;
                    htmlView.LinkedResources.Add(logoResource);
                    message.AlternateViews.Add(htmlView);
                }
                else
                {
                    var logoFilePath = ResolveNtcLogoPath();
                    if (!string.IsNullOrWhiteSpace(logoFilePath) && File.Exists(logoFilePath))
                    {
                        var htmlView = AlternateView.CreateAlternateViewFromString(bodyContent, System.Text.Encoding.UTF8, MediaTypeNames.Text.Html);
                        var logoResource = new LinkedResource(logoFilePath, "image/png")
                        {
                            ContentId = NtcLogoContentId,
                            TransferEncoding = TransferEncoding.Base64
                        };
                        logoResource.ContentType.Name = "ntc-seal.png";
                        htmlView.LinkedResources.Add(logoResource);
                        message.AlternateViews.Add(htmlView);
                    }
                }
            }

            message.To.Add(string.IsNullOrWhiteSpace(toName)
                ? new MailAddress(toEmail.Trim())
                : new MailAddress(toEmail.Trim(), toName.Trim()));

            using var smtpClient = new SmtpClient(smtpHost, smtpPort)
            {
                EnableSsl = useSsl,
                DeliveryMethod = SmtpDeliveryMethod.Network,
                Timeout = 15000
            };

            if (!string.IsNullOrWhiteSpace(smtpUsername))
            {
                smtpClient.UseDefaultCredentials = false;
                smtpClient.Credentials = new NetworkCredential(smtpUsername, smtpPassword);
            }

            await smtpClient.SendMailAsync(message, cancellationToken);
            _logger.LogInformation("Successfully sent email to '{ToEmail}' via {Host}:{Port} in {ElapsedMs}ms.", toEmail, smtpHost, smtpPort, stopwatch.ElapsedMilliseconds);

            return new EmailDispatchResult(
                Succeeded: true,
                Simulated: false,
                Message: $"Email delivered via {smtpHost}:{smtpPort}.",
                ErrorDetail: null,
                ResolvedHost: smtpHost,
                ResolvedPort: smtpPort,
                UseSsl: useSsl,
                FromAddress: fromAddress,
                HasCredentials: hasCredentials,
                DurationMs: stopwatch.ElapsedMilliseconds);
        }
        catch (SmtpException ex)
        {
            _logger.LogError(ex, "SMTP delivery failed to '{ToEmail}' via {Host}:{Port} (StatusCode={StatusCode}).", toEmail, smtpHost, smtpPort, ex.StatusCode);
            var hint = BuildSmtpHint(ex);
            return new EmailDispatchResult(
                Succeeded: false,
                Simulated: false,
                Message: hint,
                ErrorDetail: "Check SMTP server settings and server logs for full diagnostic details.",
                ResolvedHost: smtpHost,
                ResolvedPort: smtpPort,
                UseSsl: useSsl,
                FromAddress: fromAddress,
                HasCredentials: hasCredentials,
                DurationMs: stopwatch.ElapsedMilliseconds);
        }
        catch (FormatException ex)
        {
            _logger.LogError(ex, "Invalid email address format when sending to '{ToEmail}' from '{FromAddress}'.", toEmail, fromAddress);
            return new EmailDispatchResult(
                Succeeded: false,
                Simulated: false,
                Message: "Invalid sender or recipient email format.",
                ErrorDetail: "Verify both the sender and recipient email addresses are formatted correctly.",
                ResolvedHost: smtpHost,
                ResolvedPort: smtpPort,
                UseSsl: useSsl,
                FromAddress: fromAddress,
                HasCredentials: hasCredentials,
                DurationMs: stopwatch.ElapsedMilliseconds);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed to send SMTP email to '{ToEmail}' via {Host}:{Port}.", toEmail, smtpHost, smtpPort);
            var message = ex is SocketException || ex.InnerException is SocketException
                ? "Could not connect to the configured SMTP server. Check hostname, port, and firewall."
                : "SMTP delivery failed.";
            return new EmailDispatchResult(
                Succeeded: false,
                Simulated: false,
                Message: message,
                ErrorDetail: "Check server logs for detailed network diagnostics.",
                ResolvedHost: smtpHost,
                ResolvedPort: smtpPort,
                UseSsl: useSsl,
                FromAddress: fromAddress,
                HasCredentials: hasCredentials,
                DurationMs: stopwatch.ElapsedMilliseconds);
        }
        finally
        {
            logoStream?.Dispose();
        }
    }

    private static string BuildSmtpHint(SmtpException ex)
    {
        var combined = $"{ex.Message} {ex.InnerException?.Message}";
        if (combined.Contains("5.7.8", StringComparison.OrdinalIgnoreCase) ||
            combined.Contains("535", StringComparison.OrdinalIgnoreCase) ||
            combined.Contains("Authentication", StringComparison.OrdinalIgnoreCase) ||
            combined.Contains("credentials", StringComparison.OrdinalIgnoreCase))
        {
            return "SMTP authentication failed. Verify SMTP Username and Password (use an App Password for Gmail/Office 365).";
        }
        if (combined.Contains("5.7.0", StringComparison.OrdinalIgnoreCase) ||
            combined.Contains("STARTTLS", StringComparison.OrdinalIgnoreCase))
        {
            return "SMTP server requires TLS encryption. Enable SSL/STARTTLS and use port 587.";
        }
        if (combined.Contains("550", StringComparison.OrdinalIgnoreCase) ||
            combined.Contains("Sender", StringComparison.OrdinalIgnoreCase) ||
            combined.Contains("From", StringComparison.OrdinalIgnoreCase))
        {
            return "SMTP server rejected the Sender From Email Address. Verify the sender domain/address is authorized by your SMTP provider.";
        }
        return "SMTP server rejected the email delivery request. Verify SMTP settings and check server logs.";
    }

    private static string? ResolveNtcLogoPath()
    {
        var baseDir = AppContext.BaseDirectory;
        var candidate = Path.Combine(baseDir, "Printing", "Assets", "Logos", "ntc-Logo.png");
        if (File.Exists(candidate))
        {
            return candidate;
        }

        var currentDirCandidate = Path.Combine(Directory.GetCurrentDirectory(), "Printing", "Assets", "Logos", "ntc-Logo.png");
        return File.Exists(currentDirCandidate) ? currentDirCandidate : null;
    }
}
