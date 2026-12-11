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

        // Include every regional office (Tenant) where the client has submitted/active/completed/returned
        // applications (excluding unsubmitted Drafts), plus any non-draft ApplicationApplicant link.
        var applicationTenantIds = await _context.Applications
            .AsNoTracking()
            .Where(a => a.UserId == userId && a.Status != ApplicationStatus.Draft)
            .Select(a => a.TenantId)
            .Distinct()
            .ToListAsync(cancellationToken);

        var applicantLinkedTenantIds = await _context.ApplicationApplicants
            .AsNoTracking()
            .Where(aa => aa.Applicant != null
                && aa.Applicant.UserId == userId
                && aa.Application != null
                && aa.Application.Status != ApplicationStatus.Draft)
            .Select(aa => aa.Application!.TenantId)
            .Distinct()
            .ToListAsync(cancellationToken);

        var result = new HashSet<Guid>(applicationTenantIds);
        foreach (var tid in applicantLinkedTenantIds)
        {
            result.Add(tid);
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
