using System;
using System.Linq;
using FluentValidation;

namespace EDGE.Application.SupportTickets.Commands.SubmitSupportTicket;

public class SubmitSupportTicketCommandValidator : AbstractValidator<SubmitSupportTicketCommand>
{
    public static readonly string[] AllowedCategories =
    {
        "Login Issue",
        "Access Rights",
        "MFA Problem",
        "Region Scope",
        "Queue & Workflow",
        "Billing & Printing",
        "General Troubleshooting"
    };

    public static readonly string[] AllowedPriorities =
    {
        "Low",
        "Medium",
        "High",
        "Urgent"
    };

    public SubmitSupportTicketCommandValidator()
    {
        RuleFor(x => x.Category)
            .NotEmpty().WithMessage("Ticket category is required.")
            .Must(cat => AllowedCategories.Contains(cat?.Trim(), StringComparer.OrdinalIgnoreCase))
            .WithMessage($"Category must be one of: {string.Join(", ", AllowedCategories)}.");

        RuleFor(x => x.Priority)
            .NotEmpty().WithMessage("Priority level is required.")
            .Must(pri => AllowedPriorities.Contains(pri?.Trim(), StringComparer.OrdinalIgnoreCase))
            .WithMessage($"Priority must be one of: {string.Join(", ", AllowedPriorities)}.");

        RuleFor(x => x.Subject)
            .NotEmpty().WithMessage("Subject is required.")
            .MinimumLength(5).WithMessage("Subject must be at least 5 characters long.")
            .MaximumLength(200).WithMessage("Subject must not exceed 200 characters.");

        RuleFor(x => x.Description)
            .NotEmpty().WithMessage("Issue description is required.")
            .MinimumLength(15).WithMessage("Please provide at least 15 characters describing the issue.")
            .MaximumLength(4000).WithMessage("Description must not exceed 4000 characters.");

        RuleFor(x => x.AffectedModule)
            .MaximumLength(100).WithMessage("Affected module must not exceed 100 characters.")
            .When(x => !string.IsNullOrWhiteSpace(x.AffectedModule));

        RuleFor(x => x.ReporterRole)
            .MaximumLength(100).WithMessage("Reporter role must not exceed 100 characters.")
            .When(x => !string.IsNullOrWhiteSpace(x.ReporterRole));
    }
}
