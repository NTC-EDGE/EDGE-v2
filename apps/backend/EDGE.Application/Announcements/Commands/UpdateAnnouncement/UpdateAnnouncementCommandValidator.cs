using System;
using System.Linq;
using FluentValidation;
using EDGE.Domain.Entities;

namespace EDGE.Application.Announcements.Commands.UpdateAnnouncement;

public class UpdateAnnouncementCommandValidator : AbstractValidator<UpdateAnnouncementCommand>
{
    public UpdateAnnouncementCommandValidator()
    {
        RuleFor(x => x.Id)
            .NotEmpty().WithMessage("Announcement ID is required.");

        RuleFor(x => x.Title)
            .NotEmpty().WithMessage("Title is required.")
            .MaximumLength(200).WithMessage("Title cannot exceed 200 characters.");

        RuleFor(x => x.Message)
            .NotEmpty().WithMessage("Message is required.")
            .MaximumLength(4000).WithMessage("Message cannot exceed 4000 characters.");

        RuleFor(x => x.Type)
            .NotEmpty().WithMessage("Announcement type is required.")
            .Must(t => AnnouncementTypes.All.Any(v => string.Equals(v, t?.Trim(), StringComparison.OrdinalIgnoreCase)))
            .WithMessage($"Announcement type must be one of: {string.Join(", ", AnnouncementTypes.All)}.");

        RuleFor(x => x.TargetAudience)
            .NotEmpty().WithMessage("Target audience is required.")
            .Must(a =>
            {
                var normalized = AnnouncementAudiences.Normalize(a);
                return AnnouncementAudiences.AllValues.Any(v => string.Equals(v, normalized, StringComparison.OrdinalIgnoreCase));
            })
            .WithMessage($"Target audience must be one of: {string.Join(", ", AnnouncementAudiences.AllValues)}.");

        RuleFor(x => x.Scope)
            .Must(s => string.IsNullOrWhiteSpace(s) ||
                AnnouncementScopes.All.Any(v => string.Equals(v, s.Trim(), StringComparison.OrdinalIgnoreCase)))
            .WithMessage($"Scope must be one of: {string.Join(", ", AnnouncementScopes.All)}.");

        RuleFor(x => x.EndDate)
            .GreaterThanOrEqualTo(x => x.StartDate!.Value)
            .When(x => x.StartDate.HasValue && x.EndDate.HasValue)
            .WithMessage("End date must be on or after start date.");
    }
}
