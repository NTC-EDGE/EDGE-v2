using System.Globalization;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Infrastructure.Persistence.Repositories;

public class ServiceVariantElementFeeRepository : IServiceVariantElementFeeRepository
{
    private readonly ApplicationDbContext _context;

    public ServiceVariantElementFeeRepository(ApplicationDbContext context)
    {
        _context = context;
    }

    public async Task<ServiceVariantElementFee?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        return await _context.ServiceVariantElementFees
            .Include(svef => svef.ServiceVariant)
                .ThenInclude(sv => sv!.Service)
            .Include(svef => svef.Element)
            .Include(svef => svef.Fee)
            .FirstOrDefaultAsync(svef => svef.Id == id, cancellationToken);
    }

    public async Task<List<ServiceVariantElementFee>> GetByServiceVariantIdAsync(Guid serviceVariantId, CancellationToken cancellationToken = default)
    {
        return await _context.ServiceVariantElementFees
            .Include(svef => svef.ServiceVariant)
                .ThenInclude(sv => sv!.Service)
            .Include(svef => svef.Element)
            .Include(svef => svef.Fee)
            .Where(svef => svef.ServiceVariantId == serviceVariantId)
            .ToListAsync(cancellationToken);
    }

    public async Task<List<ServiceVariantElementFee>> GetAllAsync(CancellationToken cancellationToken = default)
    {
        return await _context.ServiceVariantElementFees
            .Include(svef => svef.ServiceVariant)
                .ThenInclude(sv => sv!.Service)
            .Include(svef => svef.Element)
            .Include(svef => svef.Fee)
            .ToListAsync(cancellationToken);
    }

    public async Task<(List<ServiceVariantElementFee> Items, int TotalGroupCount)> GetPagedByVariantAsync(
        Guid? serviceVariantId = null,
        Guid? serviceId = null,
        Guid? elementId = null,
        string? applicationType = null,
        string? searchTerm = null,
        int pageNumber = 1,
        int pageSize = 10,
        CancellationToken cancellationToken = default)
    {
        var baseQuery = _context.ServiceVariantElementFees
            .AsNoTracking()
            .AsQueryable();

        if (serviceVariantId.HasValue)
        {
            baseQuery = baseQuery.Where(svef => svef.ServiceVariantId == serviceVariantId.Value);
        }

        if (serviceId.HasValue)
        {
            baseQuery = baseQuery.Where(svef => svef.ServiceVariant != null && svef.ServiceVariant.ServiceId == serviceId.Value);
        }

        if (elementId.HasValue)
        {
            baseQuery = baseQuery.Where(svef => svef.ElementId == elementId.Value);
        }

        if (!string.IsNullOrWhiteSpace(applicationType))
        {
            var normalizedAppType = applicationType.Trim().Replace(" ", string.Empty).Replace("_", string.Empty).Replace("-", string.Empty);
            if (!Enum.TryParse<ServiceVariantType>(normalizedAppType, ignoreCase: true, out var parsedType))
            {
                return (new List<ServiceVariantElementFee>(), 0);
            }

            baseQuery = baseQuery.Where(svef => svef.ServiceVariant != null && svef.ServiceVariant.Type == parsedType);
        }

        var matchQuery = baseQuery;

        if (!string.IsNullOrWhiteSpace(searchTerm))
        {
            var trimmed = searchTerm.Trim();
            var search = trimmed.ToLower();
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

            var numericCandidate = trimmed.Replace("₱", string.Empty).Replace(",", string.Empty).Trim();
            bool hasParsedAmount = decimal.TryParse(
                numericCandidate,
                NumberStyles.Any,
                CultureInfo.InvariantCulture,
                out var parsedAmount);

            var matchingElementFormulaVariantIds = _context.ServiceVariantElementFormulas
                .AsNoTracking()
                .Where(f =>
                    f.FormulaExpression.ToLower().Contains(search) ||
                    (f.Description != null && f.Description.ToLower().Contains(search)))
                .Select(f => f.ServiceVariantId);

            var matchingVariantFormulaIds = _context.ServiceVariantFormulas
                .AsNoTracking()
                .Where(f =>
                    f.FormulaExpression.ToLower().Contains(search) ||
                    (f.Description != null && f.Description.ToLower().Contains(search)))
                .Select(f => f.ServiceVariantId);

            matchQuery = matchQuery.Where(svef =>
                (svef.ServiceVariant != null && svef.ServiceVariant.Service != null && svef.ServiceVariant.Service.Name.ToLower().Contains(search)) ||
                (svef.ServiceVariant != null && svef.ServiceVariant.Service != null && svef.ServiceVariant.Service.Code != null && svef.ServiceVariant.Service.Code.ToLower().Contains(search)) ||
                (hasMatchingTypes && svef.ServiceVariant != null && matchingTypes.Contains(svef.ServiceVariant.Type)) ||
                (svef.ServiceVariant != null && svef.ServiceVariant.Description != null && svef.ServiceVariant.Description.ToLower().Contains(search)) ||
                (svef.Element != null && svef.Element.Code.ToLower().Contains(search)) ||
                (svef.Element != null && svef.Element.Name.ToLower().Contains(search)) ||
                (svef.Element != null && svef.Element.Description != null && svef.Element.Description.ToLower().Contains(search)) ||
                (svef.Fee != null && svef.Fee.Code.ToLower().Contains(search)) ||
                (svef.Fee != null && svef.Fee.Name.ToLower().Contains(search)) ||
                (hasParsedAmount && svef.Amount == parsedAmount) ||
                matchingElementFormulaVariantIds.Contains(svef.ServiceVariantId) ||
                matchingVariantFormulaIds.Contains(svef.ServiceVariantId));
        }

        var matchingVariantsQuery = matchQuery
            .Select(svef => new
            {
                svef.ServiceVariantId,
                ServiceName = svef.ServiceVariant != null && svef.ServiceVariant.Service != null
                    ? svef.ServiceVariant.Service.Name
                    : string.Empty,
                VariantDescription = svef.ServiceVariant != null && svef.ServiceVariant.Description != null
                    ? svef.ServiceVariant.Description
                    : string.Empty,
                VariantType = svef.ServiceVariant != null ? svef.ServiceVariant.Type : ServiceVariantType.NA
            })
            .Distinct();

        int totalGroupCount = await matchingVariantsQuery.CountAsync(cancellationToken);
        if (totalGroupCount == 0)
        {
            return (new List<ServiceVariantElementFee>(), 0);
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
            return (new List<ServiceVariantElementFee>(), totalGroupCount);
        }

        var items = await baseQuery
            .Include(svef => svef.ServiceVariant)
                .ThenInclude(sv => sv!.Service)
            .Include(svef => svef.Element)
            .Include(svef => svef.Fee)
            .Where(svef => pageVariantIds.Contains(svef.ServiceVariantId))
            .OrderBy(svef => svef.ServiceVariant != null && svef.ServiceVariant.Service != null ? svef.ServiceVariant.Service.Name : string.Empty)
            .ThenBy(svef => svef.ServiceVariant != null && svef.ServiceVariant.Description != null ? svef.ServiceVariant.Description : string.Empty)
            .ThenBy(svef => svef.Element != null ? svef.Element.Code : string.Empty)
            .ThenBy(svef => svef.Fee != null ? svef.Fee.Code : string.Empty)
            .ToListAsync(cancellationToken);

        return (items, totalGroupCount);
    }

    public async Task AddAsync(ServiceVariantElementFee serviceVariantElementFee, CancellationToken cancellationToken = default)
    {
        await _context.ServiceVariantElementFees.AddAsync(serviceVariantElementFee, cancellationToken);
    }

    public void Delete(ServiceVariantElementFee serviceVariantElementFee)
    {
        _context.ServiceVariantElementFees.Remove(serviceVariantElementFee);
    }
}
