using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;

namespace EDGE.Application.Common.Interfaces;

public sealed record UserTransactionSummary(
    bool HasTransactions,
    IReadOnlyList<string> Categories
);

public interface IUserTransactionCheckRepository
{
    /// <summary>
    /// Checks whether a specific user (client or internal) has any existing
    /// business, workflow, billing, cashiering, issuance, or operational transactions.
    /// </summary>
    Task<UserTransactionSummary> GetUserTransactionSummaryAsync(Guid userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// Batched check returning the subset of user IDs that have at least one existing transaction.
    /// </summary>
    Task<HashSet<Guid>> GetUserIdsWithTransactionsAsync(IReadOnlyCollection<Guid> userIds, CancellationToken cancellationToken = default);
}
