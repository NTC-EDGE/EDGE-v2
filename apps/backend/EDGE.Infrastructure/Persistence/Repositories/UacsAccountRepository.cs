using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace EDGE.Infrastructure.Persistence.Repositories;

public sealed class UacsAccountRepository : IUacsAccountRepository
{
    private readonly ApplicationDbContext _context;

    public UacsAccountRepository(ApplicationDbContext context)
    {
        _context = context;
    }

    public async Task<UacsAccount?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        return await _context.UacsAccounts
            .Include(u => u.MappedToUacsAccount)
            .FirstOrDefaultAsync(u => u.Id == id, cancellationToken);
    }

    public async Task<UacsAccount?> GetByCodeAsync(string code, CancellationToken cancellationToken = default)
    {
        var normalized = (code ?? string.Empty).Trim().ToLowerInvariant();
        return await _context.UacsAccounts
            .Include(u => u.MappedToUacsAccount)
            .FirstOrDefaultAsync(u => u.Code.ToLower() == normalized, cancellationToken);
    }

    public async Task<List<UacsAccount>> GetAllAsync(
        bool? activeOnly = null,
        bool? includeTax = null,
        string? searchTerm = null,
        CancellationToken cancellationToken = default)
    {
        var query = BuildFilteredQuery(activeOnly, includeTax, searchTerm);
        return await query
            .OrderBy(u => u.DisplayOrder)
            .ThenBy(u => u.Code)
            .ToListAsync(cancellationToken);
    }

    public async Task<(List<UacsAccount> Items, int TotalCount)> GetPagedAsync(
        bool? activeOnly = null,
        bool? includeTax = null,
        string? searchTerm = null,
        int pageNumber = 1,
        int pageSize = 25,
        CancellationToken cancellationToken = default)
    {
        var query = BuildFilteredQuery(activeOnly, includeTax, searchTerm);
        int totalCount = await query.CountAsync(cancellationToken);
        int validPage = pageNumber <= 0 ? 1 : pageNumber;
        int validSize = pageSize <= 0 ? 25 : pageSize;

        var items = await query
            .OrderBy(u => u.DisplayOrder)
            .ThenBy(u => u.Code)
            .Skip((validPage - 1) * validSize)
            .Take(validSize)
            .ToListAsync(cancellationToken);

        return (items, totalCount);
    }

    public async Task<Dictionary<Guid, int>> GetLinkedFeeCountsAsync(CancellationToken cancellationToken = default)
    {
        return await _context.Fees
            .AsNoTracking()
            .Where(f => f.UacsAccountId.HasValue)
            .GroupBy(f => f.UacsAccountId!.Value)
            .Select(g => new { UacsAccountId = g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.UacsAccountId, x => x.Count, cancellationToken);
    }

    public async Task<Dictionary<Guid, int>> GetSupersededAccountCountsAsync(CancellationToken cancellationToken = default)
    {
        return await _context.UacsAccounts
            .AsNoTracking()
            .Where(u => u.MappedToUacsAccountId.HasValue)
            .GroupBy(u => u.MappedToUacsAccountId!.Value)
            .Select(g => new { TargetId = g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.TargetId, x => x.Count, cancellationToken);
    }

    public async Task<List<Fee>> GetFeesByUacsAccountIdAsync(Guid uacsAccountId, CancellationToken cancellationToken = default)
    {
        return await _context.Fees
            .Where(f => f.UacsAccountId == uacsAccountId)
            .ToListAsync(cancellationToken);
    }

    public async Task<bool> HasDependentsAsync(Guid uacsAccountId, CancellationToken cancellationToken = default)
    {
        bool hasFees = await _context.Fees.AnyAsync(f => f.UacsAccountId == uacsAccountId, cancellationToken);
        if (hasFees) return true;
        return await _context.UacsAccounts.AnyAsync(u => u.MappedToUacsAccountId == uacsAccountId, cancellationToken);
    }

    public async Task AddAsync(UacsAccount account, CancellationToken cancellationToken = default)
    {
        await _context.UacsAccounts.AddAsync(account, cancellationToken);
    }

    public void Delete(UacsAccount account)
    {
        _context.UacsAccounts.Remove(account);
    }

    public async Task<(List<UacsAccount> Accounts, List<Fee> Fees)> GetCatalogDataAsync(CancellationToken cancellationToken = default)
    {
        var accounts = await _context.UacsAccounts
            .AsNoTracking()
            .Include(u => u.MappedToUacsAccount)
            .OrderBy(u => u.DisplayOrder)
            .ThenBy(u => u.Code)
            .ToListAsync(cancellationToken);

        var fees = await _context.Fees
            .AsNoTracking()
            .Where(f => f.UacsAccountId.HasValue)
            .ToListAsync(cancellationToken);

        return (accounts, fees);
    }

    private IQueryable<UacsAccount> BuildFilteredQuery(bool? activeOnly, bool? includeTax, string? searchTerm)
    {
        var query = _context.UacsAccounts
            .AsNoTracking()
            .Include(u => u.MappedToUacsAccount)
            .AsQueryable();

        if (activeOnly == true)
        {
            query = query.Where(u => u.IsActive);
        }

        if (includeTax == false)
        {
            query = query.Where(u => !u.IsTax);
        }

        if (!string.IsNullOrWhiteSpace(searchTerm))
        {
            var s = searchTerm.Trim().ToLowerInvariant();
            query = query.Where(u =>
                u.Code.ToLower().Contains(s) ||
                u.Title.ToLower().Contains(s) ||
                (u.Description != null && u.Description.ToLower().Contains(s)) ||
                (u.SoaDisplayCode != null && u.SoaDisplayCode.ToLower().Contains(s)) ||
                (u.LegacyAliasCodes != null && u.LegacyAliasCodes.ToLower().Contains(s)) ||
                u.FundClusterLabel.ToLower().Contains(s));
        }

        return query;
    }
}
