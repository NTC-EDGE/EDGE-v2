using System;
using MediatR;
using EDGE.Application.Applications.Commands.IssueApplication;
using EDGE.Application.Common.Models;

namespace EDGE.Application.Applications.Commands.SaveIssuanceDraft;

/// <summary>
/// Saves or updates accountable form / license / permit draft details while keeping
/// the application in <c>ForIssuance</c>, and optionally endorses the draft to Chief of EOD.
/// </summary>
public record SaveIssuanceDraftCommand : IRequest<ApiResponse<IssuedDocumentDto>>
{
    public Guid ApplicationId { get; init; }
    public Guid? ApplicantId { get; init; }
    public string DocumentType { get; init; } = "Certificate";
    public string FormNumber { get; init; } = string.Empty;
    public string? LicenseNumber { get; init; }
    public string? CallSign { get; init; }
    public string? StationClass { get; init; }
    public string? FrequencyBand { get; init; }
    public DateTime IssueDate { get; init; } = DateTime.UtcNow;
    public DateTime? ExpiryDate { get; init; }
    public Guid? ServiceNoteId { get; init; }
    public string? ServiceNotes { get; init; }
    public string? Remarks { get; init; }

    /// <summary>When true, atomically advances the saved draft to PendingChiefApproval.</summary>
    public bool EndorseToChief { get; init; } = false;
    public Guid? TargetUserId { get; init; }
    public string? TargetOfficerName { get; init; }
    public string? EndorsementRemarks { get; init; }
}
