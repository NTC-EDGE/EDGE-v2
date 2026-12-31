using System;
using System.Text.Json.Serialization;
using MediatR;
using EDGE.Application.Common.Models;

namespace EDGE.Application.Applications.Commands.UploadApplicantRequirement;

public record UploadApplicantRequirementCommand : IRequest<ApiResponse<Guid>>
{
    // Injected from route params by endpoint — not from request body
    [JsonIgnore]
    public Guid ApplicationId { get; init; }
    [JsonIgnore]
    public Guid ApplicantId { get; init; }

    // Public request body
    public Guid? RequirementId { get; init; }
    public Guid? ServiceVariantRequirementId { get; init; }
    public required Guid StoredFileId { get; init; }

    /// <summary>
    /// When true, replaces all existing attachments for this requirement (e.g., 1x1 ID photo).
    /// When false (default), appends a new attachment row to support multi-page requirements.
    /// </summary>
    public bool ReplaceExisting { get; init; } = false;

    /// <summary>
    /// When set, replaces only this specific submitted requirement attachment row in-place
    /// (e.g., cropping or replacing Page 2 of a multi-page document without touching sibling pages).
    /// </summary>
    public Guid? ReplaceSubmittedRequirementId { get; init; }
}