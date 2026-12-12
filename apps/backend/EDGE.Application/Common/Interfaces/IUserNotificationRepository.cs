using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.Common.Interfaces;

public interface IUserNotificationRepository
{
    Task<UserNotification> CreateNotificationAsync(UserNotification notification, CancellationToken cancellationToken = default);
    Task<List<UserNotification>> CreateNotificationsAsync(IEnumerable<UserNotification> notifications, CancellationToken cancellationToken = default);
    Task<List<UserNotification>> GetUserNotificationsAsync(Guid userId, CancellationToken cancellationToken = default);
    Task<(List<UserNotification> Items, int TotalCount)> GetPagedByUserIdAsync(
        Guid userId,
        Guid? tenantId = null,
        bool? isRead = null,
        NotificationType? type = null,
        int pageNumber = 1,
        int pageSize = 20,
        CancellationToken cancellationToken = default);
    Task<int> GetUnreadCountAsync(Guid userId, Guid? tenantId = null, CancellationToken cancellationToken = default);
    Task<bool> MarkAsReadAsync(Guid notificationId, CancellationToken cancellationToken = default);
    Task<bool> MarkAsReadAsync(Guid notificationId, Guid userId, CancellationToken cancellationToken = default);
    Task<int> MarkAllAsReadAsync(Guid userId, Guid? tenantId = null, CancellationToken cancellationToken = default);
}
