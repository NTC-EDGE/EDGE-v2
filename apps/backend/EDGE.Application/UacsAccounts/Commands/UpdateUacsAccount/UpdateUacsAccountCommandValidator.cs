using FluentValidation;
using EDGE.Application.UacsAccounts.DTOs;

namespace EDGE.Application.UacsAccounts.Commands.UpdateUacsAccount;

public class UpdateUacsAccountCommandValidator : AbstractValidator<UpdateUacsAccountCommand>
{
    public UpdateUacsAccountCommandValidator()
    {
        RuleFor(x => x.Id)
            .NotEmpty().WithMessage("UACS Account ID is required.");

        RuleFor(x => x.Code)
            .NotEmpty().WithMessage("UACS Account Code is required.")
            .MaximumLength(30).WithMessage("UACS Account Code must not exceed 30 characters.");

        RuleFor(x => x.Title)
            .NotEmpty().WithMessage("UACS Account Title is required.")
            .MaximumLength(200).WithMessage("UACS Account Title must not exceed 200 characters.");

        RuleFor(x => x.Description)
            .MaximumLength(500).WithMessage("Description must not exceed 500 characters.");

        RuleFor(x => x.LegalBasis)
            .MaximumLength(200).WithMessage("Legal Basis must not exceed 200 characters.");

        RuleFor(x => x.FundClusterLabel)
            .MaximumLength(150).WithMessage("Fund Cluster Label must not exceed 150 characters.");

        RuleFor(x => x.AccountCategory)
            .Must(v => UacsAccountValidationConstants.TryParseAccountCategory(v, out _))
            .WithMessage("AccountCategory must be one of: ServiceIncome, BusinessIncome, NonOperatingIncome, TaxTrustLiability.");

        RuleFor(x => x.NgcdsBucket)
            .Must(v => string.IsNullOrWhiteSpace(v) || UacsAccountValidationConstants.ValidNgcdsBuckets.Contains(v.Trim()))
            .WithMessage("NgcdsBucket must be one of: OtherFees, Suf, Dst, Uplrf.");

        RuleFor(x => x.DailyReportColumn)
            .Must(v => string.IsNullOrWhiteSpace(v) || UacsAccountValidationConstants.ValidDailyReportColumns.Contains(v.Trim()))
            .WithMessage("DailyReportColumn must be a valid Daily Collection column key.");

        RuleFor(x => x.SoaDisplayCode)
            .MaximumLength(30).WithMessage("SOA Display Code must not exceed 30 characters.");

        RuleFor(x => x.LegacyAliasCodes)
            .MaximumLength(500).WithMessage("Legacy Alias Codes must not exceed 500 characters.");

        When(x => x.DisplayOrder.HasValue, () =>
        {
            RuleFor(x => x.DisplayOrder!.Value)
                .InclusiveBetween(0, 9999).WithMessage("Display Order must be between 0 and 9999.");
        });
    }
}
