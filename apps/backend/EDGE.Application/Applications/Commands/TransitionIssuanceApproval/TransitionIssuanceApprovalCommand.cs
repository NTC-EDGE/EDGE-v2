using System;
using MediatR;
using EDGE.Application.Applications.Commands.IssueApplication;
using EDGE.Application.Common.Models;

namespace EDGE.Application.Applications.Commands.TransitionIssuanceApproval;

public static class IssuanceTransitionActions
{
    public const string EndorseToChief = "EndorseToChief";
    public const string EndorseToRd = "EndorseToRd";
    public const string ApproveForRelease = "ApproveForRelease";
    public const string ReturnForRevision = "ReturnForRevision";

    public static readonly string[] All =
    {
        EndorseToChief,
        EndorseToRd,
        ApproveForRelease,
        ReturnForRevision
    };
}

public static class IssuanceReturnTargets
{
    public const string Evaluator = "Evaluator";
    public const string Chief = "Chief";
}

/// <summary>
/// Advances or returns an application's post-payment issuance approval stage
/// while keeping the application in <c>ForIssuance</c>.
/// </summary>
public record TransitionIssuanceApprovalCommand : IRequest<ApiResponse<IssuedDocumentDto>>
{
    public Guid ApplicationId { get; init; }
    public string Action { get; init; } = string.Empty;
    public Guid? TargetUserId { get; init; }
    public string? TargetOfficerName { get; init; }
    public string? ReturnTarget { get; init; }
    public string? Remarks { get; init; }
}
