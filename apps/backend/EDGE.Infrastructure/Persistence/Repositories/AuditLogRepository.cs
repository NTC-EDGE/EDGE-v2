using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using EDGE.Domain.Entities;
using EDGE.Application.Common.Interfaces;

namespace EDGE.Infrastructure.Persistence.Repositories;

public class AuditLogRepository : IAuditLogRepository
{
    private readonly ApplicationDbContext _context;

    public AuditLogRepository(ApplicationDbContext context)
    {
        _context = context;
    }

    public async Task<(List<AuditLog> Items, int TotalCount)> GetPagedAuditLogsAsync(
        int pageNumber,
        int pageSize,
        string? searchTerm = null,
        Guid? tenantId = null,
        CancellationToken cancellationToken = default,
        string? type = null,
        string? action = null,
        bool strictTenantIsolation = false,
        IReadOnlyCollection<Guid>? excludedTenantIds = null)
    {
        var query = _context.AuditLogs.AsNoTracking();

        if (tenantId.HasValue && tenantId.Value != Guid.Empty)
        {
            query = strictTenantIsolation
                ? query.Where(a => a.TenantId == tenantId.Value)
                : query.Where(a => a.TenantId == tenantId.Value || a.TenantId == null);
        }
        else if (strictTenantIsolation)
        {
            return (new List<AuditLog>(), 0);
        }

        if (excludedTenantIds != null && excludedTenantIds.Count > 0)
        {
            query = query.Where(a => !a.TenantId.HasValue || !excludedTenantIds.Contains(a.TenantId.Value));
        }

        if (!string.IsNullOrWhiteSpace(type) && !string.Equals(type.Trim(), "All", StringComparison.OrdinalIgnoreCase))
        {
            var normalizedType = type.Trim().ToLower();
            query = query.Where(a => a.Type != null && a.Type.ToLower() == normalizedType);
        }

        if (!string.IsNullOrWhiteSpace(action) && !string.Equals(action.Trim(), "All", StringComparison.OrdinalIgnoreCase))
        {
            var normalizedAction = action.Trim().ToLower();
            query = query.Where(a => a.Action.ToLower().Contains(normalizedAction));
        }

        if (!string.IsNullOrWhiteSpace(searchTerm))
        {
            var search = searchTerm.Trim().ToLower();
            query = query.Where(a =>
                a.Action.ToLower().Contains(search) ||
                a.EntityName.ToLower().Contains(search) ||
                (a.Event != null && a.Event.ToLower().Contains(search)) ||
                (a.ChangedBy != null && a.ChangedBy.ToLower().Contains(search)) ||
                (a.Resource != null && a.Resource.ToLower().Contains(search)) ||
                (a.KeyValues != null && a.KeyValues.ToLower().Contains(search)) ||
                (a.NewValues != null && a.NewValues.ToLower().Contains(search)) ||
                (a.OldValues != null && a.OldValues.ToLower().Contains(search)));
        }

        var totalCount = await query.CountAsync(cancellationToken);
        var items = await query
            .OrderByDescending(a => a.ChangedAt)
            .Skip((pageNumber - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(cancellationToken);

        return (items, totalCount);
    }

    public async Task<(List<ActivityLog> Items, int TotalCount)> GetPagedActivityLogsAsync(int pageNumber, int pageSize, string? searchTerm = null, CancellationToken cancellationToken = default)
    {
        var query = _context.ActivityLogs.AsNoTracking();

        if (!string.IsNullOrWhiteSpace(searchTerm))
        {
            var search = searchTerm.Trim().ToLower();
            query = query.Where(a => a.ActivityType.ToLower().Contains(search) || a.Description.ToLower().Contains(search) || a.UserId.ToLower().Contains(search));
        }

        var totalCount = await query.CountAsync(cancellationToken);
        var items = await query
            .OrderByDescending(a => a.Timestamp)
            .Skip((pageNumber - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(cancellationToken);

        return (items, totalCount);
    }
}
