using FluentValidation;

namespace EDGE.Application.SystemConfigs.Commands.SendTestEmail;

public class SendTestEmailCommandValidator : AbstractValidator<SendTestEmailCommand>
{
    public SendTestEmailCommandValidator()
    {
        RuleFor(x => x.RecipientEmail)
            .NotEmpty().WithMessage("Recipient email address is required.")
            .EmailAddress().WithMessage("A valid recipient email address is required.")
            .MaximumLength(255).WithMessage("Recipient email must not exceed 255 characters.");

        When(x => x.SmtpPort.HasValue, () =>
        {
            RuleFor(x => x.SmtpPort!.Value)
                .InclusiveBetween(1, 65535)
                .WithMessage("SMTP port must be between 1 and 65535.");
        });

        When(x => !string.IsNullOrWhiteSpace(x.FromEmail), () =>
        {
            RuleFor(x => x.FromEmail!)
                .EmailAddress().WithMessage("Sender From email address must be a valid email address.")
                .MaximumLength(255).WithMessage("Sender From email must not exceed 255 characters.");
        });
    }
}
