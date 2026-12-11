using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Domain.Entities;

namespace EDGE.Application.Common.Interfaces;

public interface ISupportTicketRepository
{
    Task AddAsync(SupportTicket ticket, CancellationToken cancellationToken = default);
    Task<SupportTicket?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default);
    Task<List<SupportTicket>> GetByUserIdAsync(Guid userId, CancellationToken cancellationToken = default);
    Task<List<SupportTicket>> GetAllAsync(
        Guid? tenantId = null,
        string? status = null,
        string? priority = null,
        string? search = null,
        CancellationToken cancellationToken = default);
    void Update(SupportTicket ticket);
}
