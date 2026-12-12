using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Domain.Enums;

namespace EDGE.Application.Common.Interfaces;

public static class NotificationSoundEvents
{
    public const string IncomingApplication = "incoming_application";
    public const string EndorsedApplication = "endorsed_application";
    public const string ReturnedApplication = "returned_application";
    public const string ChatMessage = "chat_message";
    public const string General = "general";
    public const string None = "none";

    public static string FromNotificationType(NotificationType type) => type switch
    {
        NotificationType.ApplicationIncoming => IncomingApplication,
        NotificationType.ApplicationEndorsed => EndorsedApplication,
        NotificationType.ApplicationReturned => ReturnedApplication,
        NotificationType.ChatMessage => ChatMessage,
        NotificationType.GroupMention => ChatMessage,
        NotificationType.MeetingInvite => General,
        NotificationType.MeetingStarted => General,
        NotificationType.ApplicationStatusUpdate => General,
        NotificationType.ApplicationRenewalReminder => General,
        NotificationType.SupportTicketUpdate => General,
        NotificationType.ClientFeedbackReceived => General,
        NotificationType.SystemAnnouncement => None,
        _ => None
    };
}

public sealed record RealtimeNotificationPayload(
    Guid Id,
    NotificationType Type,
    string TypeName,
    string Title,
    string Body,
    string? ActionUrl,
    string? ReferenceId,
    Guid? TenantId,
    string? TargetRole,
    string SoundEvent,
    bool IsRead,
    DateTime CreatedAt
);

public interface IInAppNotificationDispatcher
{
    Task<int> DispatchToUsersAsync(
        IEnumerable<Guid> userIds,
        Guid? tenantId,
        NotificationType type,
        string title,
        string body,
        string? actionUrl = null,
        string? referenceId = null,
        string? targetRole = null,
        string? soundEvent = null,
        Guid? excludeUserId = null,
        CancellationToken cancellationToken = default);

    Task<int> DispatchToTenantRolesAsync(
        Guid tenantId,
        IEnumerable<string> roleKeywords,
        NotificationType type,
        string title,
        string body,
        string? actionUrl = null,
        string? referenceId = null,
        string? soundEvent = null,
        Guid? fieldOfficeId = null,
        Guid? excludeUserId = null,
        CancellationToken cancellationToken = default);

    Task<int> DispatchToSuperAdminsAsync(
        Guid? tenantId,
        NotificationType type,
        string title,
        string body,
        string? actionUrl = null,
        string? referenceId = null,
        string? soundEvent = null,
        Guid? excludeUserId = null,
        CancellationToken cancellationToken = default);

    Task<List<Guid>> ResolveTenantUserIdsByRolesAsync(
        Guid tenantId,
        IEnumerable<string> roleKeywords,
        Guid? fieldOfficeId = null,
        CancellationToken cancellationToken = default);

    Task<Guid?> ResolveTenantOfficerUserIdByNameAsync(
        Guid tenantId,
        string? officerName,
        string? roleKeyword = null,
        CancellationToken cancellationToken = default);

    Task PushExistingNotificationAsync(
        Guid userId,
        RealtimeNotificationPayload payload,
        CancellationToken cancellationToken = default);
}
