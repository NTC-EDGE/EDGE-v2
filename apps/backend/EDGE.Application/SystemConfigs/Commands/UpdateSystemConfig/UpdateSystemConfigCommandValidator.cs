using System;
using System.Net.Mail;
using FluentValidation;

namespace EDGE.Application.SystemConfigs.Commands.UpdateSystemConfig;

public class UpdateSystemConfigCommandValidator : AbstractValidator<UpdateSystemConfigCommand>
{
    public UpdateSystemConfigCommandValidator()
    {
        RuleFor(x => x.Key)
            .NotEmpty().WithMessage("Config key is required.")
            .MaximumLength(100).WithMessage("Key cannot exceed 100 characters.");

        RuleFor(x => x.Value)
            .NotNull().WithMessage("Config value cannot be null.");

        When(x => string.Equals(x.Key, "SMTP_PORT", StringComparison.OrdinalIgnoreCase) && !string.IsNullOrWhiteSpace(x.Value), () =>
        {
            RuleFor(x => x.Value)
                .Must(v => int.TryParse(v.Trim(), out var port) && port >= 1 && port <= 65535)
                .WithMessage("SMTP port must be a valid number between 1 and 65535.")
                .Must(v => !int.TryParse(v.Trim(), out var port) || port != 465)
                .WithMessage("Port 465 (Implicit SSL) is not supported. Use Port 587 with STARTTLS.");
        });

        When(x => string.Equals(x.Key, "SMTP_FROM_EMAIL", StringComparison.OrdinalIgnoreCase) && !string.IsNullOrWhiteSpace(x.Value), () =>
        {
            RuleFor(x => x.Value)
                .Must(IsValidEmail)
                .WithMessage("Sender From email address must be a valid email address.");
        });

        When(x => (string.Equals(x.Key, "CLIENT_PORTAL_BASE_URL", StringComparison.OrdinalIgnoreCase) ||
                   string.Equals(x.Key, "INTERNAL_PORTAL_BASE_URL", StringComparison.OrdinalIgnoreCase)) &&
                  !string.IsNullOrWhiteSpace(x.Value), () =>
        {
            RuleFor(x => x.Value)
                .Must(IsValidHttpUrl)
                .WithMessage("Portal Base URL must be a valid http:// or https:// URL.");
        });
    }

    private static bool IsValidEmail(string value)
    {
        try
        {
            var trimmed = value.Trim();
            var addr = new MailAddress(trimmed);
            return string.Equals(addr.Address, trimmed, StringComparison.OrdinalIgnoreCase);
        }
        catch
        {
            return false;
        }
    }

    private static bool IsValidHttpUrl(string value)
    {
        return Uri.TryCreate(value.Trim(), UriKind.Absolute, out var uri) &&
               (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps);
    }
}
