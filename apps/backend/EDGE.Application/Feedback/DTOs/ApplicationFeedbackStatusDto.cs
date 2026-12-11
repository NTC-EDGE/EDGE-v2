using System;

namespace EDGE.Application.Feedback.DTOs;

public class ApplicationFeedbackStatusDto
{
    public Guid ApplicationId { get; set; }
    public Guid? TenantId { get; set; }
    public string? ReferenceNumber { get; set; }
    public string? ServiceName { get; set; }
    public bool RequireFeedbackBeforeRelease { get; set; } = true;
    public bool HasSubmittedFeedback { get; set; }
    public Guid? FeedbackId { get; set; }
    public int? Rating { get; set; }
    public DateTime? SubmittedAt { get; set; }
}
