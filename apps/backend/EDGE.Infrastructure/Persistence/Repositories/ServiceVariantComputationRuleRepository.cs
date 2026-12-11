using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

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

    public async Task<(List<ServiceVariantComputationRule> Items, int TotalCount)> GetPagedByServiceVariantIdAsync(
        Guid serviceVariantId,
        int pageNumber = 1,
        int pageSize = 10,
        CancellationToken cancellationToken = default)
    {
        var query = _context.ServiceVariantComputationRules
            .AsNoTracking()
            .Where(r => r.ServiceVariantId == serviceVariantId && !r.IsDeleted);

        int totalCount = await query.CountAsync(cancellationToken);
        if (totalCount == 0)
        {
            return (new List<ServiceVariantComputationRule>(), 0);
        }

        int validPageNumber = pageNumber <= 0 ? 1 : pageNumber;
        int validPageSize = pageSize <= 0 ? 10 : pageSize;

        var items = await query
            .OrderBy(r => r.Priority)
            .ThenBy(r => r.RuleName)
            .ThenBy(r => r.Id)
            .Skip((validPageNumber - 1) * validPageSize)
            .Take(validPageSize)
            .ToListAsync(cancellationToken);

        return (items, totalCount);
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

    public async Task<(List<ServiceVariantComputationRule> Items, int TotalGroupCount)> GetPagedActiveByVariantAsync(
        Guid? serviceId = null,
        string? applicationType = null,
        string? searchTerm = null,
        int pageNumber = 1,
        int pageSize = 10,
        CancellationToken cancellationToken = default)
    {
        var baseQuery = _context.ServiceVariantComputationRules
            .AsNoTracking()
            .Where(r => !r.IsDeleted && r.IsActive);

        if (serviceId.HasValue && serviceId.Value != Guid.Empty)
        {
            baseQuery = baseQuery.Where(r => r.ServiceVariant != null && r.ServiceVariant.ServiceId == serviceId.Value);
        }

        if (!string.IsNullOrWhiteSpace(applicationType))
        {
            var normalizedAppType = applicationType.Trim().Replace(" ", string.Empty).Replace("_", string.Empty).Replace("-", string.Empty);
            if (!Enum.TryParse<ServiceVariantType>(normalizedAppType, ignoreCase: true, out var parsedType))
            {
                return (new List<ServiceVariantComputationRule>(), 0);
            }

            baseQuery = baseQuery.Where(r => r.ServiceVariant != null && r.ServiceVariant.Type == parsedType);
        }

        var matchQuery = baseQuery;

        if (!string.IsNullOrWhiteSpace(searchTerm))
        {
            var search = searchTerm.Trim().ToLower();
            var compactSearch = search.Replace(" ", string.Empty).Replace("_", string.Empty).Replace("-", string.Empty);

            var matchingTypes = Enum.GetValues<ServiceVariantType>()
                .Where(t =>
                {
                    var raw = t.ToString().ToLower();
                    var spaced = Regex.Replace(t.ToString(), "([a-z])([A-Z])", "$1 $2").ToLower();
                    return raw.Contains(search) || raw.Contains(compactSearch) || spaced.Contains(search);
                })
                .ToList();
            bool hasMatchingTypes = matchingTypes.Count > 0;

            matchQuery = matchQuery.Where(r =>
                r.RuleName.ToLower().Contains(search) ||
                r.FormulaExpression.ToLower().Contains(search) ||
                (r.ServiceVariant != null && r.ServiceVariant.Description != null && r.ServiceVariant.Description.ToLower().Contains(search)) ||
                (r.ServiceVariant != null && r.ServiceVariant.Service != null && r.ServiceVariant.Service.Name.ToLower().Contains(search)) ||
                (r.ServiceVariant != null && r.ServiceVariant.Service != null && r.ServiceVariant.Service.Code != null && r.ServiceVariant.Service.Code.ToLower().Contains(search)) ||
                (hasMatchingTypes && r.ServiceVariant != null && matchingTypes.Contains(r.ServiceVariant.Type)));
        }

        var matchingVariantsQuery = matchQuery
            .Select(r => new
            {
                r.ServiceVariantId,
                ServiceName = r.ServiceVariant != null && r.ServiceVariant.Service != null
                    ? r.ServiceVariant.Service.Name
                    : string.Empty,
                VariantDescription = r.ServiceVariant != null && r.ServiceVariant.Description != null
                    ? r.ServiceVariant.Description
                    : string.Empty,
                VariantType = r.ServiceVariant != null ? r.ServiceVariant.Type : ServiceVariantType.NA
            })
            .Distinct();

        int totalGroupCount = await matchingVariantsQuery.CountAsync(cancellationToken);
        if (totalGroupCount == 0)
        {
            return (new List<ServiceVariantComputationRule>(), 0);
        }

        int validPageNumber = pageNumber <= 0 ? 1 : pageNumber;
        int validPageSize = pageSize <= 0 ? 10 : pageSize;

        var pageVariantIds = await matchingVariantsQuery
            .OrderBy(x => x.ServiceName)
            .ThenBy(x => x.VariantDescription)
            .ThenBy(x => x.VariantType)
            .ThenBy(x => x.ServiceVariantId)
            .Skip((validPageNumber - 1) * validPageSize)
            .Take(validPageSize)
            .Select(x => x.ServiceVariantId)
            .ToListAsync(cancellationToken);

        if (pageVariantIds.Count == 0)
        {
            return (new List<ServiceVariantComputationRule>(), totalGroupCount);
        }

        var items = await baseQuery
            .Include(r => r.ServiceVariant)
                .ThenInclude(sv => sv!.Service)
            .Where(r => pageVariantIds.Contains(r.ServiceVariantId))
            .OrderBy(r => r.ServiceVariant != null && r.ServiceVariant.Service != null ? r.ServiceVariant.Service.Name : string.Empty)
            .ThenBy(r => r.ServiceVariant != null && r.ServiceVariant.Description != null ? r.ServiceVariant.Description : string.Empty)
            .ThenBy(r => r.Priority)
            .ThenBy(r => r.RuleName)
            .ToListAsync(cancellationToken);

        return (items, totalGroupCount);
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
