using System.Globalization;
using Microsoft.EntityFrameworkCore;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Entities;

namespace EDGE.Infrastructure.Persistence.Repositories;

public class ServiceFeeRepository : IServiceFeeRepository
{
    private readonly ApplicationDbContext _context;

    public ServiceFeeRepository(ApplicationDbContext context)
    {
        _context = context;
    }

    public async Task<ServiceFee?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        return await _context.ServiceFees
            .Include(sf => sf.Fee)
            .Include(sf => sf.Service)
            .FirstOrDefaultAsync(sf => sf.Id == id, cancellationToken);
    }

    public async Task<List<ServiceFee>> GetAllAsync(
        Guid? serviceId = null,
        Guid? feeId = null,
        bool? activeOnly = null,
        CancellationToken cancellationToken = default)
    {
        var query = _context.ServiceFees
            .Include(sf => sf.Fee)
            .Include(sf => sf.Service)
            .AsQueryable();

        if (serviceId.HasValue)
        {
            query = query.Where(sf => sf.ServiceId == serviceId.Value);
        }

        if (feeId.HasValue)
        {
            query = query.Where(sf => sf.FeeId == feeId.Value);
        }

        if (activeOnly.HasValue && activeOnly.Value)
        {
            query = query.Where(sf => sf.IsActive);
        }

        return await query
            .OrderByDescending(sf => sf.CreatedAt)
            .ToListAsync(cancellationToken);
    }

    public async Task<(List<ServiceFee> Items, int TotalGroupCount)> GetPagedByServiceAsync(
        Guid? serviceId = null,
        Guid? feeId = null,
        bool? activeOnly = null,
        string? searchTerm = null,
        int pageNumber = 1,
        int pageSize = 10,
        CancellationToken cancellationToken = default)
    {
        var baseQuery = _context.ServiceFees
            .AsNoTracking()
            .AsQueryable();

        if (serviceId.HasValue)
        {
            baseQuery = baseQuery.Where(sf => sf.ServiceId == serviceId.Value);
        }

        if (feeId.HasValue)
        {
            baseQuery = baseQuery.Where(sf => sf.FeeId == feeId.Value);
        }

        if (activeOnly.HasValue && activeOnly.Value)
        {
            baseQuery = baseQuery.Where(sf => sf.IsActive);
        }

        var matchQuery = baseQuery;

        if (!string.IsNullOrWhiteSpace(searchTerm))
        {
            var trimmed = searchTerm.Trim();
            var search = trimmed.ToLower();
            var numericCandidate = trimmed.Replace("₱", string.Empty).Replace(",", string.Empty).Trim();
            bool hasParsedAmount = decimal.TryParse(
                numericCandidate,
                NumberStyles.Any,
                CultureInfo.InvariantCulture,
                out var parsedAmount);

            matchQuery = matchQuery.Where(sf =>
                (sf.Service != null && sf.Service.Name.ToLower().Contains(search)) ||
                (sf.Service != null && sf.Service.Code != null && sf.Service.Code.ToLower().Contains(search)) ||
                (sf.Fee != null && sf.Fee.Code.ToLower().Contains(search)) ||
                (sf.Fee != null && sf.Fee.Name.ToLower().Contains(search)) ||
                (hasParsedAmount && sf.Amount == parsedAmount));
        }

        var matchingServicesQuery = matchQuery
            .Select(sf => new
            {
                sf.ServiceId,
                ServiceName = sf.Service != null ? sf.Service.Name : string.Empty
            })
            .Distinct();

        int totalGroupCount = await matchingServicesQuery.CountAsync(cancellationToken);
        if (totalGroupCount == 0)
        {
            return (new List<ServiceFee>(), 0);
        }

        int validPageNumber = pageNumber <= 0 ? 1 : pageNumber;
        int validPageSize = pageSize <= 0 ? 10 : pageSize;

        var pageServiceIds = await matchingServicesQuery
            .OrderBy(x => x.ServiceName)
            .ThenBy(x => x.ServiceId)
            .Skip((validPageNumber - 1) * validPageSize)
            .Take(validPageSize)
            .Select(x => x.ServiceId)
            .ToListAsync(cancellationToken);

        if (pageServiceIds.Count == 0)
        {
            return (new List<ServiceFee>(), totalGroupCount);
        }

        var items = await baseQuery
            .Include(sf => sf.Fee)
            .Include(sf => sf.Service)
            .Where(sf => pageServiceIds.Contains(sf.ServiceId))
            .OrderBy(sf => sf.Service != null ? sf.Service.Name : string.Empty)
            .ThenBy(sf => sf.Fee != null ? sf.Fee.Code : string.Empty)
            .ToListAsync(cancellationToken);

        return (items, totalGroupCount);
    }

    public async Task AddAsync(ServiceFee serviceFee, CancellationToken cancellationToken = default)
    {
        await _context.ServiceFees.AddAsync(serviceFee, cancellationToken);
    }

    public void Delete(ServiceFee serviceFee)
    {
        _context.ServiceFees.Remove(serviceFee);
    }
}
