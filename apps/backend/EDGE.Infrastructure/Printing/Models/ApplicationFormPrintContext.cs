using System.Collections.Generic;
using EDGE.Application.Applications.Dtos;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Entities;

namespace EDGE.Infrastructure.Printing.Models;

/// <summary>
/// Optional runtime enrichment context for official NTC application form PDF generation:
/// carries Cashier-issued Official Receipts, regional/tenant officer signatories,
/// verified cashier/proctor names &amp; e-signatures, and the applicant's submitted 1x1 ID photo.
/// </summary>
public sealed class ApplicationFormPrintContext
{
    public IReadOnlyList<OfficialReceipt>? OfficialReceipts { get; set; }
    public RegionalSignatoriesDto? RegionalSignatories { get; set; }
    public ReportSignatoriesDto? ConfiguredSignatories { get; set; }

    /// <summary>Resolved full name of the Cashier who verified/issued payment (e.g. from OfficialReceipt.IssuedByUser or op.VerifiedByCashierId).</summary>
    public string? CashierUserName { get; set; }
    /// <summary>Optional raster PNG/JPEG e-signature bytes for the Collecting Officer / Cashier.</summary>
    public byte[]? CashierSignatureBytes { get; set; }

    /// <summary>Resolved full name of the Authorized Examination Officer (for NTC 1-01 Admission Slip).</summary>
    public string? AuthorizedOfficerName { get; set; }
    /// <summary>Optional raster PNG/JPEG e-signature bytes for the Authorized Examination Officer.</summary>
    public byte[]? AuthorizedOfficerSignatureBytes { get; set; }

    /// <summary>Resolved 1x1 ID picture image bytes from the applicant's submitted requirements.</summary>
    public byte[]? ApplicantPhotoBytes { get; set; }

    /// <summary>Optional raster PNG/JPEG e-signature bytes for the applicant (stamped above Declaration.SignatoryName).</summary>
    public byte[]? ApplicantSignatureBytes { get; set; }
}
