using FluentValidation;
using EDGE.Application.Common.Interfaces;

namespace EDGE.Application.SystemConfigs.Commands.ResetReportLogo;

public sealed class ResetReportLogoCommandValidator : AbstractValidator<ResetReportLogoCommand>
{
    public ResetReportLogoCommandValidator()
    {
        RuleFor(x => x.Slot)
            .NotEmpty().WithMessage("Logo slot is required.")
            .Must(slot => ReportLogoSlots.TryParse(slot, out _))
            .WithMessage($"Logo slot must be '{ReportLogoSlots.LeftSealKey}' or '{ReportLogoSlots.AgencySealKey}'.");
    }
}
