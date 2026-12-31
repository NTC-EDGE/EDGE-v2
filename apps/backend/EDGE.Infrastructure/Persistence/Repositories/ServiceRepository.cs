using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using EDGE.Domain.Entities;
using EDGE.Application.Common.Interfaces;

namespace EDGE.Infrastructure.Persistence.Repositories;

public class ServiceRepository : IServiceRepository
{
    private readonly ApplicationDbContext _context;

    public ServiceRepository(ApplicationDbContext context)
    {
        _context = context;
    }

    public async Task<List<Service>> GetServicesAsync(
        Guid? serviceCategoryId = null,
        Guid? tenantId = null,
        CancellationToken cancellationToken = default)
    {
        var query = _context.Services
            .AsNoTracking()
            .Include(s => s.ServiceCategory)
            .AsQueryable();

        if (serviceCategoryId.HasValue)
            query = query.Where(s => s.ServiceCategoryId == serviceCategoryId.Value);

        if (tenantId.HasValue)
            query = query.Where(s => s.TenantId == tenantId.Value || s.TenantId == null);

        return await query.ToListAsync(cancellationToken);
    }

    public async Task<(List<Service> Items, int TotalCount)> GetPagedAsync(
        Guid? serviceCategoryId = null,
        Guid? tenantId = null,
        string? searchTerm = null,
        int pageNumber = 1,
        int pageSize = 10,
        CancellationToken cancellationToken = default)
    {
        var query = _context.Services
            .AsNoTracking()
            .Include(s => s.ServiceCategory)
            .AsQueryable();

        if (serviceCategoryId.HasValue)
            query = query.Where(s => s.ServiceCategoryId == serviceCategoryId.Value);

        if (tenantId.HasValue)
            query = query.Where(s => s.TenantId == tenantId.Value || s.TenantId == null);

        if (!string.IsNullOrWhiteSpace(searchTerm))
        {
            var search = searchTerm.Trim().ToLower();
            query = query.Where(s =>
                s.Name.ToLower().Contains(search) ||
                (s.Code != null && s.Code.ToLower().Contains(search)) ||
                (s.Description != null && s.Description.ToLower().Contains(search)) ||
                (s.ServiceCategory != null && s.ServiceCategory.Name.ToLower().Contains(search)));
        }

        int totalCount = await query.CountAsync(cancellationToken);
        int validPageNumber = pageNumber <= 0 ? 1 : pageNumber;
        int validPageSize = pageSize <= 0 ? 10 : pageSize;

        var items = await query
            .OrderBy(s => s.Name)
            .ThenBy(s => s.Id)
            .Skip((validPageNumber - 1) * validPageSize)
            .Take(validPageSize)
            .ToListAsync(cancellationToken);

        return (items, totalCount);
    }

    public async Task<Service?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        return await _context.Services
            .Include(s => s.ServiceCategory)
            .Include(s => s.ServiceVariants)
            .FirstOrDefaultAsync(s => s.Id == id, cancellationToken);
    }

    public async Task<List<ServiceVariant>> GetVariantsByServiceIdAsync(Guid serviceId, CancellationToken cancellationToken = default)
    {
        return await _context.ServiceVariants
            .Where(v => v.ServiceId == serviceId)
            .ToListAsync(cancellationToken);
    }

    public async Task<ServiceVariant?> GetVariantByIdAsync(Guid variantId, CancellationToken cancellationToken = default)
    {
        return await _context.ServiceVariants
            .FirstOrDefaultAsync(v => v.Id == variantId, cancellationToken);
    }

    public async Task AddAsync(Service service, CancellationToken cancellationToken = default)
    {
        await _context.Services.AddAsync(service, cancellationToken);
    }

    public void Delete(Service service)
    {
        _context.Services.Remove(service);
    }

    public async Task<bool> IsCodeUniqueAsync(string code, Guid? excludeId = null, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(code))
            return true;

        var query = _context.Services.AsQueryable();
        if (excludeId.HasValue)
        {
            query = query.Where(s => s.Id != excludeId.Value);
        }

        return !await query.AnyAsync(s => s.Code != null && s.Code.ToLower() == code.ToLower(), cancellationToken);
    }

    public async Task<bool> HasApplicationsAsync(Guid serviceId, CancellationToken cancellationToken = default)
    {
        return await _context.Applicants.AnyAsync(a => a.ServiceId == serviceId, cancellationToken);
    }
}
