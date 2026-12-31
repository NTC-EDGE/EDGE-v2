using System;
using System.Collections.Generic;

namespace EDGE.Application.Applications.Queries.GetApplicantRequirements;

public class ApplicantRequirementAttachmentDto
{
    public Guid SubmittedRequirementId { get; set; }
    public Guid? StoredFileId { get; set; }
    public string? FileName { get; set; }
    public string? ContentType { get; set; }
    public long? FileSizeBytes { get; set; }
    public string? Url { get; set; }
    public bool IsApproved { get; set; }
    public DateTime? UploadedAt { get; set; }
}

public class ApplicantRequirementItemDto
{
    public Guid RequirementId { get; set; }
    public Guid? ServiceVariantRequirementId { get; set; }
    public string RequirementName { get; set; } = string.Empty;
    public string? Description { get; set; }
    public bool IsRequired { get; set; }

    // Legacy top-level flat fields (populated from Attachments[0] for backward compatibility)
    public Guid? SubmittedRequirementId { get; set; }
    public Guid? StoredFileId { get; set; }
    public string? FileName { get; set; }
    public string? ContentType { get; set; }
    public long? FileSizeBytes { get; set; }
    public string? Url { get; set; }
    public bool IsApproved { get; set; }
    public DateTime? UploadedAt { get; set; }

    // All attachments/pages uploaded for this requirement, ordered chronologically
    public List<ApplicantRequirementAttachmentDto> Attachments { get; set; } = new();
}
