using System;
using System.Linq;
using FluentValidation;

namespace EDGE.Application.SupportTickets.Commands.UpdateSupportTicketStatus;

public class UpdateSupportTicketStatusCommandValidator : AbstractValidator<UpdateSupportTicketStatusCommand>
{
    public static readonly string[] AllowedStatuses =
    {
        "Open",
        "In Progress",
        "Resolved",
        "Closed"
    };

    public UpdateSupportTicketStatusCommandValidator()
    {
        RuleFor(x => x.Id)
            .NotEmpty().WithMessage("Ticket ID is required.");

        RuleFor(x => x.Status)
            .NotEmpty().WithMessage("Status is required.")
            .Must(st => AllowedStatuses.Contains(st?.Trim(), StringComparer.OrdinalIgnoreCase))
            .WithMessage($"Status must be one of: {string.Join(", ", AllowedStatuses)}.");

        RuleFor(x => x.ResolutionNotes)
            .MaximumLength(2000).WithMessage("Resolution notes must not exceed 2000 characters.")
            .When(x => !string.IsNullOrWhiteSpace(x.ResolutionNotes));
    }
}
