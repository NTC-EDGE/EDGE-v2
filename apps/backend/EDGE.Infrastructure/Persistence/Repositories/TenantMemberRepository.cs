using Microsoft.EntityFrameworkCore;
using EDGE.Domain.Entities;
using EDGE.Application.Common.Interfaces;

namespace EDGE.Infrastructure.Persistence.Repositories;

public class TenantMemberRepository : ITenantMemberRepository
{
    private readonly ApplicationDbContext _context;

    public TenantMemberRepository(ApplicationDbContext context)
    {
        _context = context;
    }

    public async Task AddAsync(TenantMember member, CancellationToken cancellationToken = default)
    {
        await _context.TenantMembers.AddAsync(member, cancellationToken);
    }

    public async Task<TenantMember?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        var local = _context.TenantMembers.Local
            .FirstOrDefault(m => m.Id == id);
        if (local != null) return local;

        return await _context.TenantMembers
            .Include(m => m.Tenant)
            .Include(m => m.User)
            .Include(m => m.Role)
                .ThenInclude(r => r.RolePermissions)
            .Include(m => m.FieldOffice)
            .FirstOrDefaultAsync(m => m.Id == id, cancellationToken);
    }

    public async Task<TenantMember?> GetByTenantAndUserAsync(Guid tenantId, Guid userId, CancellationToken cancellationToken = default)
    {
        var local = _context.TenantMembers.Local
            .Where(m => m.TenantId == tenantId && m.UserId == userId)
            .OrderBy(m => m.IsDeleted ? 1 : 0)
            .ThenBy(m => m.IsVacant ? 1 : 0)
            .FirstOrDefault();
        if (local != null) return local;

        return await _context.TenantMembers
            .IgnoreQueryFilters()
            .Include(m => m.Tenant)
            .Include(m => m.User)
            .Include(m => m.Role)
                .ThenInclude(r => r.RolePermissions)
            .Include(m => m.FieldOffice)
            .Where(m => m.TenantId == tenantId && m.UserId == userId)
            .OrderBy(m => m.IsDeleted ? 1 : 0)
            .ThenBy(m => m.IsVacant ? 1 : 0)
            .FirstOrDefaultAsync(cancellationToken);
    }

    public Task<List<TenantMember>> GetMembersByTenantAsync(Guid tenantId, CancellationToken cancellationToken = default)
        => GetMembersByTenantAsync(tenantId, includeVacant: false, cancellationToken);

    public async Task<List<TenantMember>> GetMembersByTenantAsync(Guid tenantId, bool includeVacant, CancellationToken cancellationToken = default)
    {
        var query = _context.TenantMembers
            .Include(m => m.User)
            .Include(m => m.Role)
                .ThenInclude(r => r.RolePermissions)
            .Include(m => m.FieldOffice)
            .Include(m => m.Tenant)
            .Where(m => m.TenantId == tenantId && !m.IsDeleted);

        if (!includeVacant)
        {
            query = query.Where(m => !m.IsVacant && m.UserId != null);
        }

        return await query
            .OrderBy(m => m.IsVacant)
            .ThenBy(m => m.CreatedAt)
            .ToListAsync(cancellationToken);
    }

    public async Task<List<TenantMember>> GetMembersByUserAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        return await _context.TenantMembers
            .Include(m => m.Tenant)
            .Include(m => m.Role)
                .ThenInclude(r => r.RolePermissions)
            .Include(m => m.FieldOffice)
            .Where(m => m.UserId == userId && !m.IsDeleted && !m.IsVacant)
            .ToListAsync(cancellationToken);
    }

    public async Task<TenantMember?> GetFirstAvailableMemberAsync(Guid? preferredTenantId = null, CancellationToken cancellationToken = default)
    {
        if (preferredTenantId.HasValue && preferredTenantId.Value != Guid.Empty)
        {
            var tenantMember = await _context.TenantMembers
                .Include(m => m.User)
                .Where(m => m.TenantId == preferredTenantId.Value && !m.IsDeleted && !m.IsVacant && m.UserId != null)
                .OrderBy(m => m.CreatedAt)
                .FirstOrDefaultAsync(cancellationToken);

            if (tenantMember != null)
            {
                return tenantMember;
            }
        }

        return await _context.TenantMembers
            .IgnoreQueryFilters()
            .Include(m => m.User)
            .Where(m => !m.IsVacant && m.UserId != null)
            .OrderBy(m => m.IsDeleted)
            .ThenBy(m => m.CreatedAt)
            .FirstOrDefaultAsync(cancellationToken);
    }

    public void Delete(TenantMember member)
    {
        _context.TenantMembers.Remove(member);
    }
}
