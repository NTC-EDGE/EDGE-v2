using EDGE.Domain.Entities;

namespace EDGE.Application.Common.Interfaces;

public interface IServiceVariantElementFeeRepository
{
    Task<ServiceVariantElementFee?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default);
    Task<List<ServiceVariantElementFee>> GetByServiceVariantIdAsync(Guid serviceVariantId, CancellationToken cancellationToken = default);
    Task<List<ServiceVariantElementFee>> GetAllAsync(CancellationToken cancellationToken = default);
    Task<(List<ServiceVariantElementFee> Items, int TotalGroupCount)> GetPagedByVariantAsync(
        Guid? serviceVariantId = null,
        Guid? serviceId = null,
        Guid? elementId = null,
        string? applicationType = null,
        string? searchTerm = null,
        int pageNumber = 1,
        int pageSize = 10,
        CancellationToken cancellationToken = default);
    Task AddAsync(ServiceVariantElementFee serviceVariantElementFee, CancellationToken cancellationToken = default);
    void Delete(ServiceVariantElementFee serviceVariantElementFee);
}
