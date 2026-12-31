using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Constants;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Hubs;
using EDGE.Infrastructure.Persistence;

namespace EDGE.Infrastructure.Services;

public sealed class InAppNotificationDispatcher : IInAppNotificationDispatcher
{
    private readonly IUserNotificationRepository _notificationRepo;
    private readonly ITenantMemberRepository _tenantMemberRepo;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ApplicationDbContext _context;
    private readonly IHubContext<NotificationHub, INotificationClient>? _hubContext;
    private readonly ILogger<InAppNotificationDispatcher> _logger;

    public InAppNotificationDispatcher(
        IUserNotificationRepository notificationRepo,
        ITenantMemberRepository tenantMemberRepo,
        IUnitOfWork unitOfWork,
        ApplicationDbContext context,
        ILogger<InAppNotificationDispatcher> logger,
        IHubContext<NotificationHub, INotificationClient>? hubContext = null)
    {
        _notificationRepo = notificationRepo;
        _tenantMemberRepo = tenantMemberRepo;
        _unitOfWork = unitOfWork;
        _context = context;
        _logger = logger;
        _hubContext = hubContext;
    }

    public async Task<int> DispatchToUsersAsync(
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
        CancellationToken cancellationToken = default)
    {
        var distinctIds = userIds
            .Where(id => id != Guid.Empty && (!excludeUserId.HasValue || id != excludeUserId.Value))
            .Distinct()
            .ToList();

        if (distinctIds.Count == 0)
        {
            return 0;
        }

        // Verify users exist to avoid FK violations
        var validUserIds = await _context.Users
            .AsNoTracking()
            .Where(u => !u.IsDeleted && distinctIds.Contains(u.Id))
            .Select(u => u.Id)
            .ToListAsync(cancellationToken);

        if (validUserIds.Count == 0)
        {
            return 0;
        }

        var effectiveSound = string.IsNullOrWhiteSpace(soundEvent)
            ? NotificationSoundEvents.FromNotificationType(type)
            : soundEvent;

        var effectiveTenantId = tenantId.HasValue && tenantId.Value != Guid.Empty ? tenantId : null;
        var entities = new List<UserNotification>(validUserIds.Count);

        foreach (var uid in validUserIds)
        {
            entities.Add(new UserNotification
            {
                Id = Guid.NewGuid(),
                UserId = uid,
                TenantId = effectiveTenantId,
                Type = type,
                Title = title,
                Body = body,
                ActionUrl = actionUrl,
                ReferenceId = referenceId,
                IsRead = false,
                CreatedAt = DateTime.UtcNow
            });
        }

        try
        {
            await _notificationRepo.CreateNotificationsAsync(entities, cancellationToken);
            await _unitOfWork.SaveChangesAsync(cancellationToken);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Failed to persist {Count} UserNotification record(s) for Type={Type}, Ref={Ref}.", entities.Count, type, referenceId);
            return 0;
        }

        if (_hubContext != null)
        {
            foreach (var entity in entities)
            {
                try
                {
                    var payload = new RealtimeNotificationPayload(
                        Id: entity.Id,
                        Type: entity.Type,
                        TypeName: entity.Type.ToString(),
                        Title: entity.Title,
                        Body: entity.Body,
                        ActionUrl: entity.ActionUrl,
                        ReferenceId: entity.ReferenceId,
                        TenantId: entity.TenantId,
                        TargetRole: targetRole,
                        SoundEvent: effectiveSound,
                        IsRead: false,
                        CreatedAt: entity.CreatedAt
                    );

                    var groupName = $"user_{entity.UserId}";
                    await _hubContext.Clients.Group(groupName).ReceiveNotification(payload);
                    var unread = await _notificationRepo.GetUnreadCountAsync(entity.UserId, entity.TenantId, cancellationToken);
                    await _hubContext.Clients.Group(groupName).UnreadCountUpdated(unread);
                }
                catch (Exception ex)
                {
                    _logger.LogDebug(ex, "Non-fatal SignalR push error for UserId '{UserId}'.", entity.UserId);
                }
            }
        }

        return entities.Count;
    }

    public async Task<int> DispatchToTenantRolesAsync(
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
        CancellationToken cancellationToken = default)
    {
        if (tenantId == Guid.Empty) return 0;

        var keywords = roleKeywords
            .Where(k => !string.IsNullOrWhiteSpace(k))
            .Select(k => k.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

        if (keywords.Count == 0) return 0;

        var targetUserIds = await ResolveTenantUserIdsByRolesAsync(tenantId, keywords, fieldOfficeId, cancellationToken);
        if (targetUserIds.Count == 0) return 0;

        return await DispatchToUsersAsync(
            userIds: targetUserIds,
            tenantId: tenantId,
            type: type,
            title: title,
            body: body,
            actionUrl: actionUrl,
            referenceId: referenceId,
            targetRole: string.Join(",", keywords),
            soundEvent: soundEvent,
            excludeUserId: excludeUserId,
            cancellationToken: cancellationToken);
    }

    public async Task<int> DispatchToSuperAdminsAsync(
        Guid? tenantId,
        NotificationType type,
        string title,
        string body,
        string? actionUrl = null,
        string? referenceId = null,
        string? soundEvent = null,
        Guid? excludeUserId = null,
        CancellationToken cancellationToken = default)
    {
        var superAdminIds = await _context.TenantMembers
            .AsNoTracking()
            .Where(m => !m.IsDeleted && !m.IsVacant && m.UserId.HasValue &&
                (m.RoleId == SeedConstants.Roles.SuperAdminRoleId ||
                 (m.Role != null && (m.Role.Key.ToLower().Contains("superadmin") || m.Role.Key.ToLower().Contains("super_admin")))))
            .Select(m => m.UserId!.Value)
            .Distinct()
            .ToListAsync(cancellationToken);

        var targetIds = new HashSet<Guid>(superAdminIds);
        if (tenantId.HasValue && tenantId.Value != Guid.Empty)
        {
            var tenantAdminIds = await ResolveTenantUserIdsByRolesAsync(tenantId.Value, new[] { "admin" }, null, cancellationToken);
            foreach (var aid in tenantAdminIds)
            {
                targetIds.Add(aid);
            }
        }

        if (targetIds.Count == 0) return 0;

        return await DispatchToUsersAsync(
            userIds: targetIds,
            tenantId: tenantId,
            type: type,
            title: title,
            body: body,
            actionUrl: actionUrl,
            referenceId: referenceId,
            targetRole: "admin",
            soundEvent: soundEvent,
            excludeUserId: excludeUserId,
            cancellationToken: cancellationToken);
    }

    public async Task<List<Guid>> ResolveTenantUserIdsByRolesAsync(
        Guid tenantId,
        IEnumerable<string> roleKeywords,
        Guid? fieldOfficeId = null,
        CancellationToken cancellationToken = default)
    {
        if (tenantId == Guid.Empty) return new List<Guid>();

        var keywords = roleKeywords
            .Where(k => !string.IsNullOrWhiteSpace(k))
            .Select(k => k.Trim())
            .ToList();

        if (keywords.Count == 0) return new List<Guid>();

        var members = await _tenantMemberRepo.GetMembersByTenantAsync(tenantId, cancellationToken)
                      ?? new List<TenantMember>();

        var activeMembers = members
            .Where(m => !m.IsDeleted && !m.IsVacant && m.UserId.HasValue && m.UserId.Value != Guid.Empty)
            .Where(m => keywords.Any(k => MatchesRole(m, k)))
            .ToList();

        if (activeMembers.Count == 0) return new List<Guid>();

        // If a FieldOfficeId is specified and field-office-assigned officers exist, prefer officers assigned to that field office
        // plus regional-level officers (FieldOfficeId == null). Otherwise fall back to all matching tenant officers.
        if (fieldOfficeId.HasValue && fieldOfficeId.Value != Guid.Empty)
        {
            var fieldScoped = activeMembers
                .Where(m => m.FieldOfficeId == fieldOfficeId.Value || m.FieldOfficeId == null)
                .Select(m => m.UserId!.Value)
                .Distinct()
                .ToList();

            if (fieldScoped.Count > 0)
            {
                return fieldScoped;
            }
        }

        return activeMembers
            .Select(m => m.UserId!.Value)
            .Distinct()
            .ToList();
    }

    public async Task<Guid?> ResolveTenantOfficerUserIdByNameAsync(
        Guid tenantId,
        string? officerName,
        string? roleKeyword = null,
        CancellationToken cancellationToken = default)
    {
        if (tenantId == Guid.Empty || string.IsNullOrWhiteSpace(officerName)) return null;

        var needle = officerName.Trim();
        var members = await _tenantMemberRepo.GetMembersByTenantAsync(tenantId, cancellationToken)
                      ?? new List<TenantMember>();

        var candidates = members
            .Where(m => !m.IsDeleted && !m.IsVacant && m.UserId.HasValue && m.UserId.Value != Guid.Empty && m.User != null)
            .ToList();

        if (!string.IsNullOrWhiteSpace(roleKeyword))
        {
            var roleFiltered = candidates.Where(m => MatchesRole(m, roleKeyword)).ToList();
            if (roleFiltered.Count > 0)
            {
                candidates = roleFiltered;
            }
        }

        foreach (var member in candidates)
        {
            var fullName = $"{member.User!.FirstName} {member.User.LastName}".Trim();
            if (string.Equals(fullName, needle, StringComparison.OrdinalIgnoreCase) ||
                string.Equals(member.User.Email, needle, StringComparison.OrdinalIgnoreCase) ||
                (!string.IsNullOrWhiteSpace(fullName) && needle.Contains(fullName, StringComparison.OrdinalIgnoreCase)))
            {
                return member.UserId!.Value;
            }
        }

        return null;
    }

    public async Task PushExistingNotificationAsync(
        Guid userId,
        RealtimeNotificationPayload payload,
        CancellationToken cancellationToken = default)
    {
        if (_hubContext == null || userId == Guid.Empty) return;

        try
        {
            var groupName = $"user_{userId}";
            await _hubContext.Clients.Group(groupName).ReceiveNotification(payload);
            var unread = await _notificationRepo.GetUnreadCountAsync(userId, payload.TenantId, cancellationToken);
            await _hubContext.Clients.Group(groupName).UnreadCountUpdated(unread);
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "Non-fatal SignalR push error for existing notification to UserId '{UserId}'.", userId);
        }
    }

    public static bool MatchesRole(TenantMember member, string roleKeyword)
    {
        var key = (member.Role?.Key ?? string.Empty).Trim().ToLowerInvariant();
        var name = (member.Role?.Name ?? string.Empty).Trim().ToLowerInvariant();
        var target = roleKeyword.Trim().ToLowerInvariant().Replace(" ", string.Empty).Replace("-", string.Empty).Replace("_", string.Empty);

        return target switch
        {
            "legal" or "legalofficer" or "legaldivision" =>
                member.RoleId == SeedConstants.Roles.LegalRoleId ||
                key.Contains("legal") || name.Contains("legal"),

            "evaluator" or "regionalevaluator" or "evaluation" =>
                member.RoleId == SeedConstants.Roles.EvaluatorRoleId ||
                key.Contains("evaluator") || name.Contains("evaluator"),

            "accountant" or "accounting" =>
                member.RoleId == SeedConstants.Roles.AccountantRoleId ||
                key.Contains("accountant") || name.Contains("accountant"),

            "cashier" or "collecting" or "collectingofficer" =>
                member.RoleId == SeedConstants.Roles.CashierRoleId ||
                key.Contains("cashier") || name.Contains("cashier"),

            "chiefeod" or "chiefofeod" or "eod" or "supervisor" =>
                member.RoleId == SeedConstants.Roles.ChiefEodRoleId ||
                key.Contains("chief_eod") || key.Contains("chiefeod") || name.Contains("chief of eod") || name.Contains("chief eod"),

            "regionaldirector" or "director" or "rd" =>
                member.RoleId == SeedConstants.Roles.RegionalDirectorRoleId ||
                key.Contains("regional_director") || key.Contains("regionaldirector") || name.Contains("regional director"),

            "admin" or "regionaladmin" =>
                member.RoleId == SeedConstants.Roles.AdminRoleId ||
                (key == "admin" || key == "regional_admin" || name == "admin" || name.Contains("regional admin")),

            "superadmin" or "systemadmin" =>
                member.RoleId == SeedConstants.Roles.SuperAdminRoleId ||
                key.Contains("superadmin") || key.Contains("super_admin") || name.Contains("super admin"),

            "client" =>
                member.RoleId == SeedConstants.Roles.ClientRoleId ||
                key == "client" || name == "client",

            _ => key.Contains(target) || name.Contains(target)
        };
    }
}
