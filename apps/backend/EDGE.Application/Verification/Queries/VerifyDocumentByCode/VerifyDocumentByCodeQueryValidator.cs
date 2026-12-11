using FluentValidation;

namespace EDGE.Application.Verification.Queries.VerifyDocumentByCode;

public sealed class VerifyDocumentByCodeQueryValidator : AbstractValidator<VerifyDocumentByCodeQuery>
{
    public VerifyDocumentByCodeQueryValidator()
    {
        RuleFor(x => x.Code)
            .NotEmpty().WithMessage("Verification code is required.")
            .MinimumLength(3).WithMessage("Verification code must be at least 3 characters.")
            .MaximumLength(512).WithMessage("Verification code must not exceed 512 characters.");
    }
}
