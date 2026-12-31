namespace EDGE.Domain.Enums;

/// <summary>
/// Tracks the internal post-payment issuance preparation and approval lifecycle
/// while an application remains in <see cref="ApplicationStatus.ForIssuance"/>.
/// </summary>
public enum IssuanceApprovalStage
{
    /// <summary>Evaluator is preparing or revising accountable form / license / permit details.</summary>
    Draft = 0,

    /// <summary>Endorsed by the preparing Evaluator to the Chief of EOD for supervisory review.</summary>
    PendingChiefApproval = 1,

    /// <summary>Endorsed by the Chief of EOD to the Regional Director for final approval.</summary>
    PendingRdApproval = 2,

    /// <summary>Approved by the Regional Director and ready for printing and final release to the client.</summary>
    ApprovedForRelease = 3,

    /// <summary>Officially issued and released to the client (ApplicationStatus.Completed).</summary>
    Released = 4
}
