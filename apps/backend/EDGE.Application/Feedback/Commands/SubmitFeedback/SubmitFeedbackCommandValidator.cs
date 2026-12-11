using System;
using System.Text.Json;
using FluentValidation;

namespace EDGE.Application.Feedback.Commands.SubmitFeedback;

public class SubmitFeedbackCommandValidator : AbstractValidator<SubmitFeedbackCommand>
{
    private static bool IsPreReleaseContext(string? context) =>
        string.Equals(context?.Trim(), "PreRelease", StringComparison.OrdinalIgnoreCase);

    private static bool BeAllowedContext(string? context)
    {
        if (string.IsNullOrWhiteSpace(context)) return true;
        var normalized = context.Trim();
        return string.Equals(normalized, "General", StringComparison.OrdinalIgnoreCase)
            || string.Equals(normalized, "PreRelease", StringComparison.OrdinalIgnoreCase);
    }

    private static bool BeValidJsonIfPresent(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return true;
        try
        {
            using var _ = JsonDocument.Parse(json);
            return true;
        }
        catch (JsonException)
        {
            return false;
        }
    }

    public SubmitFeedbackCommandValidator()
    {
        When(x => !x.IsAnonymous && !IsPreReleaseContext(x.FeedbackContext), () =>
        {
            RuleFor(x => x.SenderName)
                .NotEmpty().WithMessage("SenderName is required.");

            RuleFor(x => x.SenderEmail)
                .NotEmpty().WithMessage("SenderEmail is required.")
                .EmailAddress().WithMessage("SenderEmail must be a valid email address.");
        });

        When(x => !x.IsAnonymous && IsPreReleaseContext(x.FeedbackContext) && !string.IsNullOrWhiteSpace(x.SenderEmail), () =>
        {
            RuleFor(x => x.SenderEmail)
                .EmailAddress().WithMessage("SenderEmail must be a valid email address.");
        });

        RuleFor(x => x.Subject)
            .NotEmpty().WithMessage("Subject is required.")
            .MaximumLength(200).WithMessage("Subject must not exceed 200 characters.");

        When(x => !IsPreReleaseContext(x.FeedbackContext), () =>
        {
            RuleFor(x => x.Message)
                .NotEmpty().WithMessage("Message is required.")
                .MaximumLength(2000).WithMessage("Message must not exceed 2000 characters.");
        });

        When(x => IsPreReleaseContext(x.FeedbackContext), () =>
        {
            RuleFor(x => x.Message)
                .MaximumLength(2000).WithMessage("Message must not exceed 2000 characters.");

            RuleFor(x => x.ApplicationId)
                .NotNull().WithMessage("ApplicationId is required for pre-release CSM feedback.");
        });

        RuleFor(x => x.Rating)
            .InclusiveBetween(1, 5).WithMessage("Rating must be between 1 and 5.");

        RuleFor(x => x.FeedbackContext)
            .Must(BeAllowedContext)
            .WithMessage("FeedbackContext must be either 'General' or 'PreRelease'.");

        When(x => x.TenantId.HasValue, () =>
        {
            RuleFor(x => x.TenantId!.Value)
                .NotEqual(Guid.Empty).WithMessage("Selected Regional Office TenantId must be a valid identifier.");
        });

        When(x => x.ApplicationId.HasValue, () =>
        {
            RuleFor(x => x.ApplicationId!.Value)
                .NotEqual(Guid.Empty).WithMessage("ApplicationId must be a valid identifier.");
        });

        RuleFor(x => x.ReferenceNumber)
            .MaximumLength(100).WithMessage("ReferenceNumber must not exceed 100 characters.");

        RuleFor(x => x.ServiceName)
            .MaximumLength(250).WithMessage("ServiceName must not exceed 250 characters.");

        RuleFor(x => x.SurveyRatingsJson)
            .MaximumLength(8000).WithMessage("SurveyRatingsJson must not exceed 8000 characters.")
            .Must(BeValidJsonIfPresent).WithMessage("SurveyRatingsJson must be valid JSON.");
    }
}

