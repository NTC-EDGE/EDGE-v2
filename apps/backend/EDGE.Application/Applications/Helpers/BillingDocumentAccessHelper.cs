using System;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.Applications.Helpers;

public static class BillingDocumentAccessHelper
{
    public const string AccountantApprovalRequiredCode = "ACCOUNTANT_APPROVAL_REQUIRED";
    public const string AccountantApprovalRequiredMessage =
        "Statement of Account (SOA) and Order of Payment (OP) are only viewable after approval by the Regional Accountant.";

    /// <summary>
    /// Determines whether a non-staff client is permitted to view/print the SOA or OP for an application.
    /// Regular applications strictly require Accountant approval (PendingPayment or later).
    /// Pre-Assessment (AssessmentOnly) applications never route to the Accountant and allow SOA viewing once completed by the Evaluator.
    /// </summary>
    public static bool CanClientAccessBillingDocument(
        EDGE.Domain.Entities.Application? app,
        StatementOfAccount? soa,
        OrderOfPayment? op,
        bool isOrderOfPayment)
    {
        if (app == null)
        {
            return false;
        }

        if (app.Intent == ApplicationIntent.AssessmentOnly)
        {
            if (isOrderOfPayment)
            {
                return false;
            }

            return app.Status == ApplicationStatus.Completed ||
                   app.Status == ApplicationStatus.Approved ||
                   soa?.Status == SoaStatus.Approved ||
                   app.AssessedAt.HasValue;
        }

        if (op != null &&
            (op.Status == OpStatus.Paid ||
             op.Status == OpStatus.Processing ||
             !string.IsNullOrWhiteSpace(op.OfficialReceiptNumber)))
        {
            return true;
        }

        if (app.Status is ApplicationStatus.Draft
            or ApplicationStatus.Submitted
            or ApplicationStatus.Evaluating
            or ApplicationStatus.Returned
            or ApplicationStatus.ReturnedForEvaluation
            or ApplicationStatus.ReturnedForOp
            or ApplicationStatus.ForAccountant)
        {
            return false;
        }

        if (soa != null &&
            soa.Status is SoaStatus.Pending
                or SoaStatus.ForOrderOfPayment
                or SoaStatus.Returned)
        {
            return false;
        }

        return app.Status is ApplicationStatus.PendingPayment
            or ApplicationStatus.ForIssuance
            or ApplicationStatus.Approved
            or ApplicationStatus.Completed
            || soa?.Status == SoaStatus.Approved;
    }
}
