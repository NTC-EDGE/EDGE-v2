using System;
using FluentValidation;

namespace EDGE.Application.Reports.Queries.GenerateStatutoryReportExcel;

public sealed class GenerateStatutoryReportExcelQueryValidator : AbstractValidator<GenerateStatutoryReportExcelQuery>
{
    public GenerateStatutoryReportExcelQueryValidator()
    {
        RuleFor(x => x.Code)
            .Must(c =>
                string.IsNullOrWhiteSpace(c) ||
                string.Equals(c.Trim(), "ARTA-CSM-EXT", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(c.Trim(), "NTC-CSMR-8888", StringComparison.OrdinalIgnoreCase))
            .WithMessage("Excel export is currently supported for 'ARTA-CSM-EXT' and 'NTC-CSMR-8888'.");

        RuleFor(x => x.Period)
            .MaximumLength(100)
            .When(x => !string.IsNullOrWhiteSpace(x.Period))
            .WithMessage("Period label cannot exceed 100 characters.");

        RuleFor(x => x.SecondaryFilter)
            .MaximumLength(200)
            .When(x => !string.IsNullOrWhiteSpace(x.SecondaryFilter))
            .WithMessage("Secondary filter cannot exceed 200 characters.");

        RuleFor(x => x.FieldOffices)
            .MaximumLength(500)
            .When(x => !string.IsNullOrWhiteSpace(x.FieldOffices))
            .WithMessage("Field offices filter cannot exceed 500 characters.");

        RuleFor(x => x.EndDate)
            .GreaterThanOrEqualTo(x => x.StartDate!.Value)
            .When(x => x.StartDate.HasValue && x.EndDate.HasValue)
            .WithMessage("EndDate must be greater than or equal to StartDate.");
    }
}
