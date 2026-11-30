using FluentValidation;

namespace EDGE.Application.ServiceFees.Queries;

public class GetServiceFeesQueryValidator : AbstractValidator<GetServiceFeesQuery>
{
    public GetServiceFeesQueryValidator()
    {
        RuleFor(x => x.PageNumber)
            .GreaterThanOrEqualTo(1)
            .When(x => x.PageNumber.HasValue)
            .WithMessage("PageNumber must be at least 1.");

        RuleFor(x => x.PageSize)
            .GreaterThanOrEqualTo(1)
            .When(x => x.PageSize.HasValue)
            .WithMessage("PageSize must be at least 1.");
    }
}
