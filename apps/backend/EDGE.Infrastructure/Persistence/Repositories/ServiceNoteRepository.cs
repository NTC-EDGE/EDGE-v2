using Microsoft.EntityFrameworkCore;
using EDGE.Domain.Entities;
using EDGE.Application.Common.Interfaces;

namespace EDGE.Infrastructure.Persistence.Repositories;

public class ServiceNoteRepository : IServiceNoteRepository
{
    private readonly ApplicationDbContext _context;

    public ServiceNoteRepository(ApplicationDbContext context)
    {
        _context = context;
    }

    public async Task AddAsync(ServiceNote note, CancellationToken cancellationToken = default)
    {
        await _context.ServiceNotes.AddAsync(note, cancellationToken);
    }

    public async Task<ServiceNote?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        return await _context.ServiceNotes
            .Include(n => n.Service)
            .Include(n => n.ServiceVariant)
            .Include(n => n.Tenant)
            .FirstOrDefaultAsync(n => n.Id == id, cancellationToken);
    }

    public async Task<List<ServiceNote>> GetAllAsync(CancellationToken cancellationToken = default)
    {
        return await _context.ServiceNotes
            .Include(n => n.Service)
            .Include(n => n.ServiceVariant)
            .Include(n => n.Tenant)
            .ToListAsync(cancellationToken);
    }

    public async Task<List<ServiceNote>> GetByServiceAsync(
        Guid serviceId,
        Guid? serviceVariantId = null,
        Guid? tenantId = null,
        CancellationToken cancellationToken = default)
    {
        var query = _context.ServiceNotes.AsNoTracking()
            .Include(n => n.Service)
            .Include(n => n.ServiceVariant)
            .Include(n => n.Tenant)
            .Where(n => n.ServiceId == serviceId);

        if (serviceVariantId.HasValue && serviceVariantId.Value != Guid.Empty)
        {
            var variantId = serviceVariantId.Value;
            query = query.Where(n => n.ServiceVariantId == null || n.ServiceVariantId == variantId);
        }

        if (tenantId.HasValue && tenantId.Value != Guid.Empty)
        {
            var tid = tenantId.Value;
            query = query.Where(n => n.TenantId == null || n.TenantId == tid);
        }
        else
        {
            query = query.Where(n => n.TenantId == null);
        }

        var items = await query.ToListAsync(cancellationToken);

        return items
            .OrderByDescending(n => tenantId.HasValue && n.TenantId == tenantId.Value)
            .ThenByDescending(n => serviceVariantId.HasValue && n.ServiceVariantId == serviceVariantId.Value)
            .ThenByDescending(n => n.IsDefault)
            .ThenByDescending(n => n.CreatedAt)
            .ToList();
    }

    public async Task<(List<ServiceNote> Items, int TotalCount)> GetPagedAsync(int pageNumber, int pageSize, CancellationToken cancellationToken = default)
    {
        var query = _context.ServiceNotes.AsNoTracking()
            .Include(n => n.Service)
            .Include(n => n.ServiceVariant);
        var totalCount = await query.CountAsync(cancellationToken);
        var items = await query
            .OrderByDescending(n => n.CreatedAt)
            .Skip((pageNumber - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(cancellationToken);

        return (items, totalCount);
    }

    public void Delete(ServiceNote note)
    {
        _context.ServiceNotes.Remove(note);
    }
}
