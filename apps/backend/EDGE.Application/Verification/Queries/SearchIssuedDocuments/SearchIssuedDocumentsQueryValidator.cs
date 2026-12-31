using System;
using System.Linq;
using FluentValidation;

namespace EDGE.Application.Verification.Queries.SearchIssuedDocuments;

public sealed class SearchIssuedDocumentsQueryValidator : AbstractValidator<SearchIssuedDocumentsQuery>
{
    private static readonly string[] AllowedStatuses = { "All", "Valid", "Expired", "Cancelled" };

    public SearchIssuedDocumentsQueryValidator()
    {
        RuleFor(x => x.Query)
            .NotEmpty().WithMessage("Search query is required.")
            .Must(q => !string.IsNullOrWhiteSpace(q) && q.Trim().Length >= 2)
            .WithMessage("Enter at least 2 characters to search official records.")
            .MaximumLength(250).WithMessage("Search query must not exceed 250 characters.");

        RuleFor(x => x.DocumentType)
            .MaximumLength(50).WithMessage("Document type filter must not exceed 50 characters.")
            .When(x => !string.IsNullOrWhiteSpace(x.DocumentType));

        RuleFor(x => x.Status)
            .Must(s => AllowedStatuses.Contains(s!.Trim(), StringComparer.OrdinalIgnoreCase))
            .WithMessage("Status filter must be one of: All, Valid, Expired, or Cancelled.")
            .When(x => !string.IsNullOrWhiteSpace(x.Status));

        RuleFor(x => x.Page)
            .GreaterThanOrEqualTo(1).WithMessage("Page must be at least 1.");

        RuleFor(x => x.PageSize)
            .InclusiveBetween(1, 50).WithMessage("Page size must be between 1 and 50.");
    }
}
