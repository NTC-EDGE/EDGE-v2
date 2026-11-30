using System.Globalization;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Infrastructure.Persistence.Repositories;

public class ServiceVariantFeeRepository : IServiceVariantFeeRepository
{
    private readonly ApplicationDbContext _context;

    public ServiceVariantFeeRepository(ApplicationDbContext context)
    {
        _context = context;
    }

    public async Task<ServiceVariantFee?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        return await _context.ServiceVariantFees
            .Include(svf => svf.ServiceVariant)
                .ThenInclude(sv => sv!.Service)
            .Include(svf => svf.Fee)
            .FirstOrDefaultAsync(svf => svf.Id == id, cancellationToken);
    }

    public async Task<List<ServiceVariantFee>> GetByServiceVariantIdAsync(Guid serviceVariantId, CancellationToken cancellationToken = default)
    {
        return await _context.ServiceVariantFees
            .Include(svf => svf.ServiceVariant)
                .ThenInclude(sv => sv!.Service)
            .Include(svf => svf.Fee)
            .Where(svf => svf.ServiceVariantId == serviceVariantId)
            .ToListAsync(cancellationToken);
    }

    public async Task<List<ServiceVariantFee>> GetAllAsync(CancellationToken cancellationToken = default)
    {
        return await _context.ServiceVariantFees
            .Include(svf => svf.ServiceVariant)
                .ThenInclude(sv => sv!.Service)
            .Include(svf => svf.Fee)
            .ToListAsync(cancellationToken);
    }

    public async Task<(List<ServiceVariantFee> Items, int TotalGroupCount)> GetPagedByVariantAsync(
        Guid? serviceVariantId = null,
        Guid? serviceId = null,
        string? applicationType = null,
        string? searchTerm = null,
        int pageNumber = 1,
        int pageSize = 10,
        CancellationToken cancellationToken = default)
    {
        var baseQuery = _context.ServiceVariantFees
            .AsNoTracking()
            .AsQueryable();

        if (serviceVariantId.HasValue)
        {
            baseQuery = baseQuery.Where(svf => svf.ServiceVariantId == serviceVariantId.Value);
        }

        if (serviceId.HasValue)
        {
            baseQuery = baseQuery.Where(svf => svf.ServiceVariant != null && svf.ServiceVariant.ServiceId == serviceId.Value);
        }

        if (!string.IsNullOrWhiteSpace(applicationType))
        {
            var normalizedAppType = applicationType.Trim().Replace(" ", string.Empty).Replace("_", string.Empty).Replace("-", string.Empty);
            if (!Enum.TryParse<ServiceVariantType>(normalizedAppType, ignoreCase: true, out var parsedType))
            {
                return (new List<ServiceVariantFee>(), 0);
            }

            baseQuery = baseQuery.Where(svf => svf.ServiceVariant != null && svf.ServiceVariant.Type == parsedType);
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

            var matchingFormulaVariantIds = _context.ServiceVariantFormulas
                .AsNoTracking()
                .Where(f =>
                    f.FormulaExpression.ToLower().Contains(search) ||
                    (f.Description != null && f.Description.ToLower().Contains(search)))
                .Select(f => f.ServiceVariantId);

            matchQuery = matchQuery.Where(svf =>
                (svf.ServiceVariant != null && svf.ServiceVariant.Service != null && svf.ServiceVariant.Service.Name.ToLower().Contains(search)) ||
                (svf.ServiceVariant != null && svf.ServiceVariant.Service != null && svf.ServiceVariant.Service.Code != null && svf.ServiceVariant.Service.Code.ToLower().Contains(search)) ||
                (hasMatchingTypes && svf.ServiceVariant != null && matchingTypes.Contains(svf.ServiceVariant.Type)) ||
                (svf.ServiceVariant != null && svf.ServiceVariant.Description != null && svf.ServiceVariant.Description.ToLower().Contains(search)) ||
                (svf.Fee != null && svf.Fee.Code.ToLower().Contains(search)) ||
                (svf.Fee != null && svf.Fee.Name.ToLower().Contains(search)) ||
                (hasParsedAmount && svf.Amount == parsedAmount) ||
                matchingFormulaVariantIds.Contains(svf.ServiceVariantId));
        }

        var matchingVariantsQuery = matchQuery
            .Select(svf => new
            {
                svf.ServiceVariantId,
                ServiceName = svf.ServiceVariant != null && svf.ServiceVariant.Service != null
                    ? svf.ServiceVariant.Service.Name
                    : string.Empty,
                VariantDescription = svf.ServiceVariant != null && svf.ServiceVariant.Description != null
                    ? svf.ServiceVariant.Description
                    : string.Empty,
                VariantType = svf.ServiceVariant != null ? svf.ServiceVariant.Type : ServiceVariantType.NA
            })
            .Distinct();

        int totalGroupCount = await matchingVariantsQuery.CountAsync(cancellationToken);
        if (totalGroupCount == 0)
        {
            return (new List<ServiceVariantFee>(), 0);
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
            return (new List<ServiceVariantFee>(), totalGroupCount);
        }

        var items = await baseQuery
            .Include(svf => svf.ServiceVariant)
                .ThenInclude(sv => sv!.Service)
            .Include(svf => svf.Fee)
            .Where(svf => pageVariantIds.Contains(svf.ServiceVariantId))
            .OrderBy(svf => svf.ServiceVariant != null && svf.ServiceVariant.Service != null ? svf.ServiceVariant.Service.Name : string.Empty)
            .ThenBy(svf => svf.ServiceVariant != null && svf.ServiceVariant.Description != null ? svf.ServiceVariant.Description : string.Empty)
            .ThenBy(svf => svf.Fee != null ? svf.Fee.Code : string.Empty)
            .ToListAsync(cancellationToken);

        return (items, totalGroupCount);
    }

    public async Task AddAsync(ServiceVariantFee serviceVariantFee, CancellationToken cancellationToken = default)
    {
        await _context.ServiceVariantFees.AddAsync(serviceVariantFee, cancellationToken);
    }

    public void Delete(ServiceVariantFee serviceVariantFee)
    {
        _context.ServiceVariantFees.Remove(serviceVariantFee);
    }
}
