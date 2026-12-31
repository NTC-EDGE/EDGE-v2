using System;
using System.Linq;
using FluentValidation;

namespace EDGE.Application.Applications.Commands.TransitionIssuanceApproval;

public class TransitionIssuanceApprovalCommandValidator : AbstractValidator<TransitionIssuanceApprovalCommand>
{
    public TransitionIssuanceApprovalCommandValidator()
    {
        RuleFor(x => x.ApplicationId)
            .NotEmpty()
            .WithMessage("Application ID is required.");

        RuleFor(x => x.Action)
            .NotEmpty()
            .WithMessage("Transition action is required.")
            .Must(action => IssuanceTransitionActions.All.Contains(action, StringComparer.OrdinalIgnoreCase))
            .WithMessage("Action must be one of: EndorseToChief, EndorseToRd, ApproveForRelease, ReturnForRevision.");

        RuleFor(x => x.Remarks)
            .NotEmpty()
            .When(x => string.Equals(x.Action, IssuanceTransitionActions.ReturnForRevision, StringComparison.OrdinalIgnoreCase))
            .WithMessage("Remarks are required when returning an issuance draft for revision.");

        RuleFor(x => x.Remarks)
            .MaximumLength(1000)
            .WithMessage("Remarks must not exceed 1000 characters.");

        RuleFor(x => x.ReturnTarget)
            .Must(target => string.IsNullOrWhiteSpace(target)
                || string.Equals(target, IssuanceReturnTargets.Evaluator, StringComparison.OrdinalIgnoreCase)
                || string.Equals(target, IssuanceReturnTargets.Chief, StringComparison.OrdinalIgnoreCase))
            .WithMessage("ReturnTarget must be 'Evaluator' or 'Chief'.");
    }
}
