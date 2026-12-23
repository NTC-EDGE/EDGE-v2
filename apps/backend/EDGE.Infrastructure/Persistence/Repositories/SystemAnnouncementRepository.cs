using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Application.Common.Interfaces;

namespace EDGE.Infrastructure.Persistence.Repositories;

public class SystemAnnouncementRepository : ISystemAnnouncementRepository
{
    private readonly ApplicationDbContext _context;

    public SystemAnnouncementRepository(ApplicationDbContext context)
    {
        _context = context;
    }

    public async Task AddAsync(SystemAnnouncement announcement, CancellationToken cancellationToken = default)
    {
        await _context.SystemAnnouncements.AddAsync(announcement, cancellationToken);
    }

    public async Task<SystemAnnouncement?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        return await _context.SystemAnnouncements
            .Include(a => a.Tenant)
            .FirstOrDefaultAsync(a => a.Id == id, cancellationToken);
    }

    public async Task<List<SystemAnnouncement>> GetAllAsync(CancellationToken cancellationToken = default)
    {
        return await _context.SystemAnnouncements
            .AsNoTracking()
            .Include(a => a.Tenant)
            .OrderByDescending(a => a.CreatedAt)
            .ToListAsync(cancellationToken);
    }

    public async Task<(List<SystemAnnouncement> Items, int TotalCount)> GetPagedAsync(int pageNumber, int pageSize, CancellationToken cancellationToken = default)
    {
        var query = _context.SystemAnnouncements
            .AsNoTracking()
            .Include(a => a.Tenant);
        var totalCount = await query.CountAsync(cancellationToken);
        var items = await query
            .OrderByDescending(a => a.CreatedAt)
            .Skip((pageNumber - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(cancellationToken);

        return (items, totalCount);
    }

    public async Task<HashSet<Guid>> GetClientTransactedTenantIdsAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        if (userId == Guid.Empty)
        {
            return new HashSet<Guid>();
        }

        // Include every regional office (Tenant) where the client has applications (including Drafts),
        // any ApplicationApplicant link, plus the active Tenant matching the client's registered Barangay -> Region (Row 43).
        var applicationTenantIds = await _context.Applications
            .AsNoTracking()
            .Where(a => a.UserId == userId && !a.IsDeleted)
            .Select(a => a.TenantId)
            .Distinct()
            .ToListAsync(cancellationToken);

        var applicantLinkedTenantIds = await _context.ApplicationApplicants
            .AsNoTracking()
            .Where(aa => aa.Applicant != null
                && aa.Applicant.UserId == userId
                && aa.Application != null
                && !aa.Application.IsDeleted)
            .Select(aa => aa.Application!.TenantId)
            .Distinct()
            .ToListAsync(cancellationToken);

        var userBarangayId = await _context.Users
            .AsNoTracking()
            .Where(u => u.Id == userId && u.BarangayId.HasValue && u.BarangayId.Value != Guid.Empty)
            .Select(u => u.BarangayId)
            .FirstOrDefaultAsync(cancellationToken);

        Guid? userRegionId = null;
        if (userBarangayId.HasValue && userBarangayId.Value != Guid.Empty)
        {
            userRegionId = await _context.Barangays
                .AsNoTracking()
                .Where(b => b.Id == userBarangayId.Value && b.Municipality != null && b.Municipality.Province != null)
                .Select(b => (Guid?)b.Municipality!.Province!.RegionId)
                .FirstOrDefaultAsync(cancellationToken);
        }

        var result = new HashSet<Guid>(applicationTenantIds);
        foreach (var tid in applicantLinkedTenantIds)
        {
            result.Add(tid);
        }

        if (userRegionId.HasValue && userRegionId.Value != Guid.Empty)
        {
            var regionTenantIds = await _context.Tenants
                .AsNoTracking()
                .Where(t => t.RegionId == userRegionId.Value && t.IsActive && !t.IsDeleted)
                .Select(t => t.Id)
                .ToListAsync(cancellationToken);

            foreach (var tid in regionTenantIds)
            {
                result.Add(tid);
            }
        }

        return result;
    }

    public void Update(SystemAnnouncement announcement)
    {
        var entry = _context.Entry(announcement);
        if (entry.State == EntityState.Detached)
        {
            _context.SystemAnnouncements.Update(announcement);
        }
    }

    public void Delete(SystemAnnouncement announcement)
    {
        _context.SystemAnnouncements.Remove(announcement);
    }
}
