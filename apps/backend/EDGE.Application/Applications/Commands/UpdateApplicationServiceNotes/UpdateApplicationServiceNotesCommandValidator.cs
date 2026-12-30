using System.Text.RegularExpressions;
using FluentValidation;

namespace EDGE.Application.Applications.Commands.UpdateApplicationServiceNotes;

public sealed partial class UpdateApplicationServiceNotesCommandValidator : AbstractValidator<UpdateApplicationServiceNotesCommand>
{
    [GeneratedRegex(@"<[^>]+>", RegexOptions.CultureInvariant)]
    private static partial Regex HtmlTagRegex();

    public UpdateApplicationServiceNotesCommandValidator()
    {
        RuleFor(x => x.ApplicationId)
            .NotEmpty().WithMessage("Application ID is required.");

        RuleFor(x => x.ServiceNotes)
            .NotNull().WithMessage("Service notes text is required.")
            .MaximumLength(4000).WithMessage("Service notes must not exceed 4000 characters.");

        When(x => x.IsAmendment, () =>
        {
            RuleFor(x => x.AmendmentReason)
                .NotEmpty().WithMessage("An amendment reason is required to modify locked service notes.")
                .MinimumLength(10).WithMessage("Amendment reason must be at least 10 characters.")
                .MaximumLength(1000).WithMessage("Amendment reason must not exceed 1000 characters.");

            RuleFor(x => x.ServiceNotes)
                .Must(HasVisibleContent)
                .WithMessage("Approved service notes cannot be deleted or cleared.");
        });
    }

    private static bool HasVisibleContent(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return false;
        var stripped = HtmlTagRegex().Replace(raw, string.Empty).Replace("&nbsp;", " ");
        return !string.IsNullOrWhiteSpace(stripped);
    }
}
