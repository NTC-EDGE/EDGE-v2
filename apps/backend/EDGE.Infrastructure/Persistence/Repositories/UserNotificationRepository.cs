using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Persistence;

namespace EDGE.Infrastructure.Persistence.Repositories;

public class UserNotificationRepository : IUserNotificationRepository
{
    private readonly ApplicationDbContext _context;

    public UserNotificationRepository(ApplicationDbContext context)
    {
        _context = context;
    }

    public async Task<UserNotification> CreateNotificationAsync(UserNotification notification, CancellationToken cancellationToken = default)
    {
        await _context.UserNotifications.AddAsync(notification, cancellationToken);
        return notification;
    }

    public async Task<List<UserNotification>> CreateNotificationsAsync(IEnumerable<UserNotification> notifications, CancellationToken cancellationToken = default)
    {
        var list = notifications.ToList();
        if (list.Count > 0)
        {
            await _context.UserNotifications.AddRangeAsync(list, cancellationToken);
        }
        return list;
    }

    public async Task<List<UserNotification>> GetUserNotificationsAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        return await _context.UserNotifications
            .AsNoTracking()
            .Where(n => n.UserId == userId && !n.IsDeleted)
            .OrderByDescending(n => n.CreatedAt)
            .ToListAsync(cancellationToken);
    }

    public async Task<(List<UserNotification> Items, int TotalCount)> GetPagedByUserIdAsync(
        Guid userId,
        Guid? tenantId = null,
        bool? isRead = null,
        NotificationType? type = null,
        int pageNumber = 1,
        int pageSize = 20,
        CancellationToken cancellationToken = default)
    {
        var query = _context.UserNotifications
            .AsNoTracking()
            .Where(n => n.UserId == userId && !n.IsDeleted);

        if (tenantId.HasValue && tenantId.Value != Guid.Empty)
        {
            query = query.Where(n => n.TenantId == null || n.TenantId == tenantId.Value);
        }

        if (isRead.HasValue)
        {
            query = query.Where(n => n.IsRead == isRead.Value);
        }

        if (type.HasValue)
        {
            query = query.Where(n => n.Type == type.Value);
        }

        var totalCount = await query.CountAsync(cancellationToken);
        if (totalCount == 0)
        {
            return (new List<UserNotification>(), 0);
        }

        var safePage = pageNumber <= 0 ? 1 : pageNumber;
        var safeSize = pageSize <= 0 ? 20 : Math.Min(pageSize, 100);

        var items = await query
            .OrderByDescending(n => n.CreatedAt)
            .ThenByDescending(n => n.Id)
            .Skip((safePage - 1) * safeSize)
            .Take(safeSize)
            .ToListAsync(cancellationToken);

        return (items, totalCount);
    }

    public async Task<int> GetUnreadCountAsync(Guid userId, Guid? tenantId = null, CancellationToken cancellationToken = default)
    {
        var query = _context.UserNotifications
            .AsNoTracking()
            .Where(n => n.UserId == userId && !n.IsDeleted && !n.IsRead);

        if (tenantId.HasValue && tenantId.Value != Guid.Empty)
        {
            query = query.Where(n => n.TenantId == null || n.TenantId == tenantId.Value);
        }

        return await query.CountAsync(cancellationToken);
    }

    public async Task<bool> MarkAsReadAsync(Guid notificationId, CancellationToken cancellationToken = default)
    {
        var notif = await _context.UserNotifications.FirstOrDefaultAsync(
            n => n.Id == notificationId && !n.IsDeleted,
            cancellationToken);
        if (notif == null) return false;

        if (!notif.IsRead)
        {
            notif.IsRead = true;
            notif.ReadAt = DateTimeOffset.UtcNow;
        }
        return true;
    }

    public async Task<bool> MarkAsReadAsync(Guid notificationId, Guid userId, CancellationToken cancellationToken = default)
    {
        var notif = await _context.UserNotifications.FirstOrDefaultAsync(
            n => n.Id == notificationId && n.UserId == userId && !n.IsDeleted,
            cancellationToken);
        if (notif == null) return false;

        if (!notif.IsRead)
        {
            notif.IsRead = true;
            notif.ReadAt = DateTimeOffset.UtcNow;
        }
        return true;
    }

    public async Task<int> MarkAllAsReadAsync(Guid userId, Guid? tenantId = null, CancellationToken cancellationToken = default)
    {
        var query = _context.UserNotifications
            .Where(n => n.UserId == userId && !n.IsDeleted && !n.IsRead);

        if (tenantId.HasValue && tenantId.Value != Guid.Empty)
        {
            query = query.Where(n => n.TenantId == null || n.TenantId == tenantId.Value);
        }

        var unread = await query.ToListAsync(cancellationToken);
        if (unread.Count == 0) return 0;

        var now = DateTimeOffset.UtcNow;
        foreach (var notif in unread)
        {
            notif.IsRead = true;
            notif.ReadAt = now;
        }

        return unread.Count;
    }
}
