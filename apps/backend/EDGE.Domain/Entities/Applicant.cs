using System;
using System.Collections.Generic;
using EDGE.Domain.Common;
using EDGE.Domain.Enums;

namespace EDGE.Domain.Entities;

public class Applicant : AuditableEntity
{
    public Guid TenantId { get; set; }
    public Tenant? Tenant { get; set; }
    public Guid? UserId { get; set; }
    public User? User { get; set; }
    public bool IsGuest { get; set; }
    public ApplicantType ApplicantType { get; set; }
    public Guid? ApplicantDetailId { get; set; }
    public ApplicantDetail? ApplicantDetail { get; set; }
    public Guid? CompanyDetailId { get; set; }
    public CompanyDetail? CompanyDetail { get; set; }
    public ApplicantStatus Status { get; set; } = ApplicantStatus.Incomplete;
    public string? EvaluationRemarks { get; set; }

    public Guid? ServiceId { get; set; }
    public Service? Service { get; set; }
    public Guid? ServiceVariantId { get; set; }
    public ServiceVariant? ServiceVariant { get; set; }

    /// <summary>
    /// Optional secondary service variant for NTC Citizen's Charter / ARTA combination applications
    /// (e.g., linking the service's Modification variant when combined with a primary Renewal variant).
    /// </summary>
    public Guid? SecondaryServiceVariantId { get; set; }
    public ServiceVariant? SecondaryServiceVariant { get; set; }

    /// <summary>
    /// Indicates that this applicant's filing includes a Modification action (either as a combined modifier
    /// alongside Renewal, or when the primary variant itself is Modification).
    /// </summary>
    public bool IncludeModification { get; set; }

    /// <summary>
    /// Indicates that this applicant's filing includes a Duplicate replacement request (e.g., lost or mutilated
    /// credential supported by a Notarized Affidavit of Loss).
    /// </summary>
    public bool IncludeDuplicate { get; set; }

    public FormSubmission? FormSubmission { get; set; }
}

