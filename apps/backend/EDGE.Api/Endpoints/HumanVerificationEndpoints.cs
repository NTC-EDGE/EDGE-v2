using System.Threading;
using System.Threading.Tasks;
using EDGE.Api.Services;
using EDGE.Application.Common.Models;
using FluentValidation;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;

namespace EDGE.Api.Endpoints;

public sealed record VerifyHumanChallengeRequest(
    string ChallengeToken,
    string Answer,
    string? Honeypot = null);

public sealed class VerifyHumanChallengeRequestValidator : AbstractValidator<VerifyHumanChallengeRequest>
{
    public VerifyHumanChallengeRequestValidator()
    {
        RuleFor(x => x.ChallengeToken)
            .NotEmpty()
            .WithMessage("Challenge token is required.")
            .MaximumLength(2048)
            .WithMessage("Challenge token is invalid.");

        RuleFor(x => x.Answer)
            .NotEmpty()
            .WithMessage("Please enter your answer.")
            .MaximumLength(32)
            .WithMessage("Answer is too long.");
    }
}

public static class HumanVerificationEndpoints
{
    public static RouteGroupBuilder MapHumanVerificationEndpoints(this RouteGroupBuilder group)
    {
        var authGroup = group.MapGroup("auth/human-challenge")
            .AllowAnonymous()
            .RequireRateLimiting(RateLimitPolicies.StrictMutation)
            .WithTags("Human Verification");

        authGroup.MapGet("/", IssueHumanChallenge)
            .WithName("IssueHumanChallenge")
            .WithSummary("Issue a signed human verification challenge")
            .WithDescription("Generates a short-lived, IP-bound, HMAC-signed human verification challenge for client registration.")
            .Produces<ApiResponse<HumanChallengeIssueResult>>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status429TooManyRequests);

        authGroup.MapPost("/verify", VerifyHumanChallenge)
            .WithName("VerifyHumanChallenge")
            .WithSummary("Verify a human challenge answer")
            .WithDescription("Validates the signed challenge token, honeypot field, solve timing, and answer for client registration.")
            .Produces<ApiResponse<HumanChallengeVerifyResult>>(StatusCodes.Status200OK)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status429TooManyRequests);

        return group;
    }

    public static IResult IssueHumanChallenge(
        HttpContext httpContext,
        IHumanVerificationService humanVerificationService)
    {
        var clientIp = RateLimitingConfiguration.ResolveClientIp(httpContext);
        var challenge = humanVerificationService.IssueChallenge(clientIp);
        return Results.Ok(ApiResponse<HumanChallengeIssueResult>.Success(challenge));
    }

    public static async Task<IResult> VerifyHumanChallenge(
        VerifyHumanChallengeRequest request,
        IValidator<VerifyHumanChallengeRequest> validator,
        HttpContext httpContext,
        IHumanVerificationService humanVerificationService,
        CancellationToken cancellationToken)
    {
        var validationResult = await validator.ValidateAsync(request, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var clientIp = RateLimitingConfiguration.ResolveClientIp(httpContext);
        var result = humanVerificationService.VerifyChallenge(
            request.ChallengeToken,
            request.Answer,
            request.Honeypot,
            clientIp);

        if (!result.Succeeded)
        {
            return Results.BadRequest(new ApiResponse<HumanChallengeVerifyResult>
            {
                Succeeded = false,
                Message = result.Message ?? "Human verification failed.",
                Data = result
            });
        }

        return Results.Ok(ApiResponse<HumanChallengeVerifyResult>.Success(result, result.Message ?? "Human verification passed."));
    }
}
