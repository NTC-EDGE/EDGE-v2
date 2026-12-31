using System.Text.Json.Serialization;

namespace EDGE.Domain.Enums;

[JsonConverter(typeof(JsonStringEnumConverter))]
public enum ApplicationStatus
{
    Draft = 0,
    Submitted = 1,
    Evaluating = 2,
    /// <summary>Returned to Client by Evaluator with Notice of Discrepancy for applicant correction and resubmission.</summary>
    Returned = 3,
    Approved = 4,
    Completed = 5,
    /// <summary>Evaluation approved — forwarded to Accountant for SOA review and approval.</summary>
    ForAccountant = 6,
    /// <summary>SOA approved by Accountant — awaiting Cashier payment verification.</summary>
    PendingPayment = 7,
    /// <summary>Payment verified by Cashier — forwarded to Regional Evaluator / Issuance Officer for Form and License configuration.</summary>
    ForIssuance = 8,
    /// <summary>Returned internally (by Accountant or Cashier) to Evaluator for re-evaluation / SOA revision.</summary>
    ReturnedForEvaluation = 9,
    /// <summary>Returned internally (by Cashier) to Accountant for Order of Payment revision / re-issuance.</summary>
    ReturnedForOp = 10
}
