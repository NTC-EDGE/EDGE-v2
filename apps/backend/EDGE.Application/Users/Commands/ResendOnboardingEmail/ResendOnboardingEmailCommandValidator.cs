using System;
using FluentValidation;
using EDGE.Application.Users.Commands.AdminCreateUser;

namespace EDGE.Application.Users.Commands.ResendOnboardingEmail;

public class ResendOnboardingEmailCommandValidator : AbstractValidator<ResendOnboardingEmailCommand>
{
    public ResendOnboardingEmailCommandValidator()
    {
        RuleFor(x => x.UserId)
            .NotEqual(Guid.Empty).WithMessage("User ID is required.");

        When(x => !string.IsNullOrWhiteSpace(x.RedirectUrl), () =>
        {
            RuleFor(x => x.RedirectUrl)
                .MaximumLength(500).WithMessage("Redirect URL must not exceed 500 characters.")
                .Must(InvitationRedirectUrlResolver.IsValidHttpUrl)
                .WithMessage("Redirect URL must be a valid absolute http:// or https:// URL.");
        });
    }
}
