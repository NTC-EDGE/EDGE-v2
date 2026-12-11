using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Domain.Entities;

namespace EDGE.Application.Common.Interfaces;

public interface IServiceVariantComputationRuleRepository
{
    Task<List<ServiceVariantComputationRule>> GetByServiceVariantIdAsync(
        Guid serviceVariantId,
        bool activeOnly = false,
        CancellationToken cancellationToken = default);

    Task<(List<ServiceVariantComputationRule> Items, int TotalCount)> GetPagedByServiceVariantIdAsync(
        Guid serviceVariantId,
        int pageNumber = 1,
        int pageSize = 10,
        CancellationToken cancellationToken = default);

    Task<Dictionary<Guid, int>> GetActiveRuleCountsByVariantIdsAsync(
        IEnumerable<Guid> serviceVariantIds,
        CancellationToken cancellationToken = default);

    Task<List<ServiceVariantComputationRule>> GetByFormFieldReferenceAsync(
        Guid? serviceId,
        Guid? formId,
        CancellationToken cancellationToken = default);

    Task<List<ServiceVariantComputationRule>> GetAllActiveWithVariantAsync(
        Guid? serviceId = null,
        string? searchTerm = null,
        CancellationToken cancellationToken = default);

    Task<(List<ServiceVariantComputationRule> Items, int TotalGroupCount)> GetPagedActiveByVariantAsync(
        Guid? serviceId = null,
        string? applicationType = null,
        string? searchTerm = null,
        int pageNumber = 1,
        int pageSize = 10,
        CancellationToken cancellationToken = default);

    Task<ServiceVariantComputationRule?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default);

    Task AddAsync(ServiceVariantComputationRule rule, CancellationToken cancellationToken = default);

    void Update(ServiceVariantComputationRule rule);

    void Delete(ServiceVariantComputationRule rule);
}
