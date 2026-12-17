using System;
using System.Linq;
using FluentValidation;

namespace EDGE.Application.Users.Commands.ChangeUserPassword;

public class AdminChangeUserPasswordCommandValidator : AbstractValidator<AdminChangeUserPasswordCommand>
{
    public AdminChangeUserPasswordCommandValidator()
    {
        RuleFor(x => x.Id)
            .NotEmpty()
            .WithMessage("A valid user ID is required.");

        RuleFor(x => x.NewPassword)
            .NotEmpty()
            .WithMessage("New password is required.")
            .MinimumLength(8)
            .WithMessage("Password must be at least 8 characters long.")
            .MaximumLength(72)
            .WithMessage("Password must not exceed 72 characters.")
            .Must(p => p == null || p == p.Trim())
            .WithMessage("Password must not start or end with whitespace.")
            .Must(p => !string.IsNullOrEmpty(p) && p.Any(char.IsUpper))
            .WithMessage("Password must contain at least one uppercase letter.")
            .Must(p => !string.IsNullOrEmpty(p) && p.Any(char.IsLower))
            .WithMessage("Password must contain at least one lowercase letter.")
            .Must(p => !string.IsNullOrEmpty(p) && p.Any(char.IsDigit))
            .WithMessage("Password must contain at least one number.")
            .Must(p => !string.IsNullOrEmpty(p) && p.Any(ch => !char.IsLetterOrDigit(ch)))
            .WithMessage("Password must contain at least one special character.");

        RuleFor(x => x.ConfirmPassword)
            .NotEmpty()
            .WithMessage("Please confirm the new password.")
            .Equal(x => x.NewPassword)
            .WithMessage("Passwords do not match.");
    }
}
