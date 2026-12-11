using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Domain.Entities;

namespace EDGE.Application.Common.Interfaces;

public interface IUacsAccountRepository
{
    Task<UacsAccount?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default);
    Task<UacsAccount?> GetByCodeAsync(string code, CancellationToken cancellationToken = default);
    Task<List<UacsAccount>> GetAllAsync(bool? activeOnly = null, bool? includeTax = null, string? searchTerm = null, CancellationToken cancellationToken = default);
    Task<(List<UacsAccount> Items, int TotalCount)> GetPagedAsync(
        bool? activeOnly = null,
        bool? includeTax = null,
        string? searchTerm = null,
        int pageNumber = 1,
        int pageSize = 25,
        CancellationToken cancellationToken = default);
    Task<Dictionary<Guid, int>> GetLinkedFeeCountsAsync(CancellationToken cancellationToken = default);
    Task<Dictionary<Guid, int>> GetSupersededAccountCountsAsync(CancellationToken cancellationToken = default);
    Task<List<Fee>> GetFeesByUacsAccountIdAsync(Guid uacsAccountId, CancellationToken cancellationToken = default);
    Task<bool> HasDependentsAsync(Guid uacsAccountId, CancellationToken cancellationToken = default);
    Task AddAsync(UacsAccount account, CancellationToken cancellationToken = default);
    void Delete(UacsAccount account);
    Task<(List<UacsAccount> Accounts, List<Fee> Fees)> GetCatalogDataAsync(CancellationToken cancellationToken = default);
}
