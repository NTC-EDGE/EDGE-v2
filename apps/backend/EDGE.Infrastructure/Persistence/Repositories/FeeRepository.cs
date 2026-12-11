using Microsoft.EntityFrameworkCore;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Entities;

namespace EDGE.Infrastructure.Persistence.Repositories;

public class FeeRepository : IFeeRepository
{
    private readonly ApplicationDbContext _context;

    public FeeRepository(ApplicationDbContext context)
    {
        _context = context;
    }

    public async Task<Fee?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        return await _context.Fees
            .Include(f => f.UacsAccount)
                .ThenInclude(u => u!.MappedToUacsAccount)
            .FirstOrDefaultAsync(f => f.Id == id, cancellationToken);
    }

    public async Task<Fee?> GetByCodeAsync(string code, CancellationToken cancellationToken = default)
    {
        return await _context.Fees
            .Include(f => f.UacsAccount)
                .ThenInclude(u => u!.MappedToUacsAccount)
            .FirstOrDefaultAsync(f => f.Code.ToLower() == code.ToLower(), cancellationToken);
    }

    public async Task<List<Fee>> GetAllAsync(bool? activeOnly = null, CancellationToken cancellationToken = default)
    {
        var query = _context.Fees
            .Include(f => f.UacsAccount)
                .ThenInclude(u => u!.MappedToUacsAccount)
            .AsQueryable();

        if (activeOnly.HasValue && activeOnly.Value)
        {
            query = query.Where(f => f.IsActive);
        }

        return await query
            .OrderBy(f => f.Name)
            .ToListAsync(cancellationToken);
    }

    public async Task<(List<Fee> Items, int TotalCount)> GetPagedAsync(
        bool? activeOnly = null,
        string? searchTerm = null,
        int pageNumber = 1,
        int pageSize = 10,
        CancellationToken cancellationToken = default)
    {
        var query = _context.Fees
            .AsNoTracking()
            .Include(f => f.UacsAccount)
                .ThenInclude(u => u!.MappedToUacsAccount)
            .AsQueryable();

        if (activeOnly.HasValue && activeOnly.Value)
        {
            query = query.Where(f => f.IsActive);
        }

        if (!string.IsNullOrWhiteSpace(searchTerm))
        {
            var search = searchTerm.Trim().ToLower();
            query = query.Where(f =>
                f.Code.ToLower().Contains(search) ||
                f.Name.ToLower().Contains(search) ||
                (f.Description != null && f.Description.ToLower().Contains(search)) ||
                (f.UacsAccount != null && (f.UacsAccount.Code.ToLower().Contains(search) || f.UacsAccount.Title.ToLower().Contains(search))));
        }

        var rawFees = await query
            .OrderBy(f => f.Code.Length)
            .ThenBy(f => f.Name)
            .ToListAsync(cancellationToken);

        // Deduplicate by canonical fee code and fee name so legacy/synonymous codes
        // never appear as duplicate rows or skew paginated totalCount.
        var seenCodes = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var seenNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var deduped = new List<Fee>();

        foreach (var f in rawFees)
        {
            var canonicalCode = EDGE.Domain.Constants.FeeConstants.Codes.NormalizeCanonicalCode(f.Code, f.Name);
            var normName = (f.Name ?? string.Empty).Trim();
            if (!seenCodes.Add(canonicalCode) || (!string.IsNullOrEmpty(normName) && !seenNames.Add(normName)))
            {
                continue;
            }
            deduped.Add(f);
        }

        deduped = deduped.OrderBy(f => f.Name).ThenBy(f => f.Code).ToList();

        int totalCount = deduped.Count;
        int validPageNumber = pageNumber <= 0 ? 1 : pageNumber;
        int validPageSize = pageSize <= 0 ? 10 : pageSize;

        var items = deduped
            .Skip((validPageNumber - 1) * validPageSize)
            .Take(validPageSize)
            .ToList();

        return (items, totalCount);
    }

    public async Task AddAsync(Fee fee, CancellationToken cancellationToken = default)
    {
        await _context.Fees.AddAsync(fee, cancellationToken);
    }

    public void Delete(Fee fee)
    {
        _context.Fees.Remove(fee);
    }
}
