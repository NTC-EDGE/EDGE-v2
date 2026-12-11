using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Entities;

namespace EDGE.Infrastructure.Persistence.Repositories;

public class ServiceVariantComputationRuleRepository : IServiceVariantComputationRuleRepository
{
    private readonly ApplicationDbContext _context;

    public ServiceVariantComputationRuleRepository(ApplicationDbContext context)
    {
        _context = context;
    }

    public async Task<List<ServiceVariantComputationRule>> GetByServiceVariantIdAsync(
        Guid serviceVariantId,
        bool activeOnly = false,
        CancellationToken cancellationToken = default)
    {
        var query = _context.ServiceVariantComputationRules
            .AsNoTracking()
            .Where(r => r.ServiceVariantId == serviceVariantId && !r.IsDeleted);

        if (activeOnly)
        {
            query = query.Where(r => r.IsActive);
        }

        return await query
            .OrderBy(r => r.Priority)
            .ThenBy(r => r.RuleName)
            .ToListAsync(cancellationToken);
    }

    public async Task<Dictionary<Guid, int>> GetActiveRuleCountsByVariantIdsAsync(
        IEnumerable<Guid> serviceVariantIds,
        CancellationToken cancellationToken = default)
    {
        var ids = serviceVariantIds.Where(id => id != Guid.Empty).Distinct().ToList();
        if (ids.Count == 0)
        {
            return new Dictionary<Guid, int>();
        }

        return await _context.ServiceVariantComputationRules
            .AsNoTracking()
            .Where(r => !r.IsDeleted && r.IsActive && ids.Contains(r.ServiceVariantId))
            .GroupBy(r => r.ServiceVariantId)
            .Select(g => new { VariantId = g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.VariantId, x => x.Count, cancellationToken);
    }

    public async Task<List<ServiceVariantComputationRule>> GetByFormFieldReferenceAsync(
        Guid? serviceId,
        Guid? formId,
        CancellationToken cancellationToken = default)
    {
        var query = _context.ServiceVariantComputationRules
            .AsNoTracking()
            .Include(r => r.ServiceVariant)
            .Where(r => !r.IsDeleted && r.IsActive);

        if (formId.HasValue && formId.Value != Guid.Empty)
        {
            if (serviceId.HasValue && serviceId.Value != Guid.Empty)
            {
                query = query.Where(r =>
                    r.FormId == formId.Value ||
                    (r.FormId == null && r.ServiceVariant != null && r.ServiceVariant.ServiceId == serviceId.Value));
            }
            else
            {
                query = query.Where(r => r.FormId == formId.Value);
            }
        }
        else if (serviceId.HasValue && serviceId.Value != Guid.Empty)
        {
            query = query.Where(r => r.ServiceVariant != null && r.ServiceVariant.ServiceId == serviceId.Value);
        }

        return await query
            .OrderBy(r => r.Priority)
            .ThenBy(r => r.RuleName)
            .ToListAsync(cancellationToken);
    }

    public async Task<List<ServiceVariantComputationRule>> GetAllActiveWithVariantAsync(
        Guid? serviceId = null,
        string? searchTerm = null,
        CancellationToken cancellationToken = default)
    {
        var query = _context.ServiceVariantComputationRules
            .AsNoTracking()
            .Include(r => r.ServiceVariant)
                .ThenInclude(sv => sv!.Service)
            .Where(r => !r.IsDeleted && r.IsActive);

        if (serviceId.HasValue && serviceId.Value != Guid.Empty)
        {
            query = query.Where(r => r.ServiceVariant != null && r.ServiceVariant.ServiceId == serviceId.Value);
        }

        if (!string.IsNullOrWhiteSpace(searchTerm))
        {
            var term = searchTerm.Trim().ToLower();
            query = query.Where(r =>
                r.RuleName.ToLower().Contains(term) ||
                r.FormulaExpression.ToLower().Contains(term) ||
                (r.ServiceVariant != null && r.ServiceVariant.Description != null && r.ServiceVariant.Description.ToLower().Contains(term)) ||
                (r.ServiceVariant != null && r.ServiceVariant.Service != null && r.ServiceVariant.Service.Name.ToLower().Contains(term)));
        }

        return await query
            .OrderBy(r => r.ServiceVariant != null && r.ServiceVariant.Service != null ? r.ServiceVariant.Service.Name : string.Empty)
            .ThenBy(r => r.ServiceVariant != null && r.ServiceVariant.Description != null ? r.ServiceVariant.Description : string.Empty)
            .ThenBy(r => r.Priority)
            .ToListAsync(cancellationToken);
    }

    public async Task<ServiceVariantComputationRule?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        return await _context.ServiceVariantComputationRules
            .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted, cancellationToken);
    }

    public async Task AddAsync(ServiceVariantComputationRule rule, CancellationToken cancellationToken = default)
    {
        await _context.ServiceVariantComputationRules.AddAsync(rule, cancellationToken);
    }

    public void Update(ServiceVariantComputationRule rule)
    {
        _context.ServiceVariantComputationRules.Update(rule);
    }

    public void Delete(ServiceVariantComputationRule rule)
    {
        rule.IsDeleted = true;
        rule.IsActive = false;
        _context.ServiceVariantComputationRules.Update(rule);
    }
}
