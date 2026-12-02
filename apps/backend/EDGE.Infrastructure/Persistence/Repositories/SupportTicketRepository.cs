using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Entities;

namespace EDGE.Infrastructure.Persistence.Repositories;

public class SupportTicketRepository : ISupportTicketRepository
{
    private readonly ApplicationDbContext _context;

    public SupportTicketRepository(ApplicationDbContext context)
    {
        _context = context;
    }

    public async Task AddAsync(SupportTicket ticket, CancellationToken cancellationToken = default)
    {
        await _context.SupportTickets.AddAsync(ticket, cancellationToken);
    }

    public async Task<SupportTicket?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        return await _context.SupportTickets
            .Include(t => t.Tenant)
            .FirstOrDefaultAsync(t => t.Id == id, cancellationToken);
    }

    public async Task<List<SupportTicket>> GetByUserIdAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        return await _context.SupportTickets
            .AsNoTracking()
            .Include(t => t.Tenant)
            .Where(t => t.UserId == userId)
            .OrderByDescending(t => t.CreatedAt)
            .ToListAsync(cancellationToken);
    }

    public async Task<List<SupportTicket>> GetAllAsync(
        Guid? tenantId = null,
        string? status = null,
        string? priority = null,
        string? search = null,
        CancellationToken cancellationToken = default)
    {
        var query = _context.SupportTickets
            .AsNoTracking()
            .Include(t => t.Tenant)
            .AsQueryable();

        if (tenantId.HasValue && tenantId.Value != Guid.Empty)
        {
            query = query.Where(t => t.TenantId == tenantId.Value);
        }

        if (!string.IsNullOrWhiteSpace(status) && !string.Equals(status.Trim(), "ALL", StringComparison.OrdinalIgnoreCase))
        {
            var statusLower = status.Trim().ToLowerInvariant();
            query = query.Where(t => t.Status.ToLower() == statusLower);
        }

        if (!string.IsNullOrWhiteSpace(priority) && !string.Equals(priority.Trim(), "ALL", StringComparison.OrdinalIgnoreCase))
        {
            var priLower = priority.Trim().ToLowerInvariant();
            query = query.Where(t => t.Priority.ToLower() == priLower);
        }

        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim().ToLowerInvariant();
            query = query.Where(t =>
                t.TicketNumber.ToLower().Contains(term) ||
                t.Subject.ToLower().Contains(term) ||
                t.Description.ToLower().Contains(term) ||
                t.ReporterName.ToLower().Contains(term) ||
                t.ReporterEmail.ToLower().Contains(term) ||
                t.Category.ToLower().Contains(term));
        }

        return await query
            .OrderByDescending(t => t.CreatedAt)
            .ToListAsync(cancellationToken);
    }

    public void Update(SupportTicket ticket)
    {
        var entry = _context.Entry(ticket);
        if (entry.State == EntityState.Detached)
        {
            _context.SupportTickets.Update(ticket);
        }
    }
}
