namespace EDGE.Domain.Enums;

public enum NotificationType
{
    ChatMessage = 1,
    GroupMention = 2,
    MeetingInvite = 3,
    MeetingStarted = 4,
    SystemAnnouncement = 5,
    ApplicationRenewalReminder = 6,
    ApplicationStatusUpdate = 7,
    ApplicationIncoming = 8,
    ApplicationEndorsed = 9,
    ApplicationReturned = 10,
    SupportTicketUpdate = 11,
    ClientFeedbackReceived = 12
}

public enum NotificationChannel
{
    InApp = 1,
    Email = 2,
    Push = 3
}
