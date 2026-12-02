using FluentValidation;

namespace EDGE.Application.Applicants.Commands.UpdateApplicantDetail;

public class UpdateApplicantDetailCommandValidator : AbstractValidator<UpdateApplicantDetailCommand>
{
    public UpdateApplicantDetailCommandValidator()
    {
        RuleFor(x => x.Id)
            .NotEmpty().WithMessage("Applicant ID is required.");

        RuleFor(x => x.FirstName)
            .MaximumLength(100).WithMessage("First name must not exceed 100 characters.");

        RuleFor(x => x.LastName)
            .MaximumLength(100).WithMessage("Last name must not exceed 100 characters.");

        RuleFor(x => x.ContactNumber)
            .MaximumLength(30).WithMessage("Contact number must not exceed 30 characters.")
            .Must(v =>
            {
                var normalized = EDGE.Application.Common.Helpers.TextNormalizationHelper.NormalizeContactNumber(v);
                return System.Text.RegularExpressions.Regex.IsMatch(normalized, @"^(0\d{10}|\+63\d{10}|63\d{10})$");
            })
            .When(x => !string.IsNullOrEmpty(x.ContactNumber))
            .WithMessage("Contact number must start with 0 (11 digits, e.g. 09171234567) or +63 (e.g. +639171234567).");

        RuleFor(x => x.CompanyName)
            .MaximumLength(150).WithMessage("Company name must not exceed 150 characters.");

        RuleFor(x => x.CompanyRegistrationNumber)
            .MaximumLength(50).WithMessage("Company registration number must not exceed 50 characters.");

        RuleFor(x => x.CompanyContactNumber)
            .MaximumLength(30).WithMessage("Company contact number must not exceed 30 characters.")
            .Must(v =>
            {
                var normalized = EDGE.Application.Common.Helpers.TextNormalizationHelper.NormalizeContactNumber(v);
                return System.Text.RegularExpressions.Regex.IsMatch(normalized, @"^(0\d{10}|\+63\d{10}|63\d{10})$");
            })
            .When(x => !string.IsNullOrEmpty(x.CompanyContactNumber))
            .WithMessage("Company contact number must start with 0 (11 digits, e.g. 09171234567) or +63 (e.g. +639171234567).");
    }
}
