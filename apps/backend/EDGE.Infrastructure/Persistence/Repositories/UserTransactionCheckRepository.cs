using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using EDGE.Application.Common.Interfaces;

namespace EDGE.Infrastructure.Persistence.Repositories;

public class UserTransactionCheckRepository : IUserTransactionCheckRepository
{
    private readonly ApplicationDbContext _context;

    public UserTransactionCheckRepository(ApplicationDbContext context)
    {
        _context = context;
    }

    public async Task<UserTransactionSummary> GetUserTransactionSummaryAsync(
        Guid userId,
        CancellationToken cancellationToken = default)
    {
        if (userId == Guid.Empty)
        {
            return new UserTransactionSummary(false, Array.Empty<string>());
        }

        var categories = new List<string>();

        // 1. Client / Applicant transactions
        var hasApplications = await _context.Applications
            .AsNoTracking()
            .IgnoreQueryFilters()
            .AnyAsync(a => a.UserId == userId, cancellationToken)
            || await _context.Applicants
                .AsNoTracking()
                .IgnoreQueryFilters()
                .AnyAsync(a => a.UserId == userId, cancellationToken);

        if (hasApplications)
        {
            categories.Add("Applications");
        }

        // 2. Internal evaluation / workflow actions
        var hasWorkflowHistory = await _context.ApplicationHistories
            .AsNoTracking()
            .AnyAsync(h => h.PerformedByUserId == userId, cancellationToken)
            || await _context.ApplicationStatusHistories
                .AsNoTracking()
                .AnyAsync(h => h.UserId == userId, cancellationToken);

        if (hasWorkflowHistory)
        {
            categories.Add("Application Evaluations");
        }

        // 3. Statements of Account
        var hasSoa = await _context.StatementsOfAccount
            .AsNoTracking()
            .IgnoreQueryFilters()
            .AnyAsync(s => s.PreparedByUserId == userId || s.ApprovedByUserId == userId, cancellationToken)
            || await _context.SoaHistories
                .AsNoTracking()
                .AnyAsync(h => h.PerformedByUserId == userId, cancellationToken);

        if (hasSoa)
        {
            categories.Add("Statements of Account");
        }

        // 4. Orders of Payment
        var hasOp = await _context.OrdersOfPayment
            .AsNoTracking()
            .IgnoreQueryFilters()
            .AnyAsync(o => o.VerifiedByCashierId == userId, cancellationToken)
            || await _context.OpHistories
                .AsNoTracking()
                .AnyAsync(h => h.PerformedByUserId == userId, cancellationToken);

        if (hasOp)
        {
            categories.Add("Orders of Payment");
        }

        // 5. Official Receipts & OR Booklets
        var hasReceipts = await _context.OfficialReceipts
            .AsNoTracking()
            .IgnoreQueryFilters()
            .AnyAsync(r => r.IssuedByUserId == userId || r.CancelledByUserId == userId, cancellationToken)
            || await _context.OrBooklets
                .AsNoTracking()
                .IgnoreQueryFilters()
                .AnyAsync(b => b.AssignedUserId == userId, cancellationToken)
            || await _context.OrBookletCashiers
                .AsNoTracking()
                .AnyAsync(c => c.CashierUserId == userId, cancellationToken);

        if (hasReceipts)
        {
            categories.Add("Official Receipts");
        }

        // 6. Bank Deposits
        var hasDeposits = await _context.BankDeposits
            .AsNoTracking()
            .IgnoreQueryFilters()
            .AnyAsync(d => d.DepositedByUserId == userId || d.VerifiedByUserId == userId, cancellationToken);

        if (hasDeposits)
        {
            categories.Add("Bank Deposits");
        }

        // 7. Issued Documents / Accountable Forms
        var hasIssuedDocuments = await _context.IssuedDocumentDetails
            .AsNoTracking()
            .IgnoreQueryFilters()
            .AnyAsync(d =>
                d.OriginalEvaluatorUserId == userId ||
                d.IssuedByUserId == userId ||
                d.PreparedByUserId == userId ||
                d.EndorsedToUserId == userId ||
                d.ChiefApprovedByUserId == userId ||
                d.RdApprovedByUserId == userId,
                cancellationToken);

        if (hasIssuedDocuments)
        {
            categories.Add("Issued Documents");
        }

        // 8. Support Tickets
        var hasSupportTickets = await _context.SupportTickets
            .AsNoTracking()
            .IgnoreQueryFilters()
            .AnyAsync(t => t.UserId == userId || t.ResolvedByUserId == userId, cancellationToken);

        if (hasSupportTickets)
        {
            categories.Add("Support Tickets");
        }

        // 9. Hosted Meetings & Chat Messages
        var hasCommunications = await _context.Meetings
            .AsNoTracking()
            .IgnoreQueryFilters()
            .AnyAsync(m => m.HostUserId == userId, cancellationToken)
            || await _context.ChatMessages
                .AsNoTracking()
                .IgnoreQueryFilters()
                .AnyAsync(c => c.SenderId == userId, cancellationToken);

        if (hasCommunications)
        {
            categories.Add("Meetings & Messages");
        }

        return new UserTransactionSummary(categories.Count > 0, categories);
    }

    public async Task<HashSet<Guid>> GetUserIdsWithTransactionsAsync(
        IReadOnlyCollection<Guid> userIds,
        CancellationToken cancellationToken = default)
    {
        var result = new HashSet<Guid>();
        if (userIds == null || userIds.Count == 0)
        {
            return result;
        }

        var idList = userIds.Where(id => id != Guid.Empty).Distinct().ToList();
        if (idList.Count == 0)
        {
            return result;
        }

        void Collect(IEnumerable<Guid> found)
        {
            foreach (var id in found)
            {
                result.Add(id);
            }
        }

        void CollectNullable(IEnumerable<Guid?> found)
        {
            foreach (var id in found)
            {
                if (id.HasValue && id.Value != Guid.Empty)
                {
                    result.Add(id.Value);
                }
            }
        }

        // Applications & Applicants
        CollectNullable(await _context.Applications
            .AsNoTracking()
            .IgnoreQueryFilters()
            .Where(a => a.UserId.HasValue && idList.Contains(a.UserId.Value))
            .Select(a => a.UserId)
            .Distinct()
            .ToListAsync(cancellationToken));

        var remaining = idList.Where(id => !result.Contains(id)).ToList();
        if (remaining.Count == 0) return result;

        CollectNullable(await _context.Applicants
            .AsNoTracking()
            .IgnoreQueryFilters()
            .Where(a => a.UserId.HasValue && remaining.Contains(a.UserId.Value))
            .Select(a => a.UserId)
            .Distinct()
            .ToListAsync(cancellationToken));

        remaining = idList.Where(id => !result.Contains(id)).ToList();
        if (remaining.Count == 0) return result;

        // Application workflow histories
        CollectNullable(await _context.ApplicationHistories
            .AsNoTracking()
            .Where(h => h.PerformedByUserId.HasValue && remaining.Contains(h.PerformedByUserId.Value))
            .Select(h => h.PerformedByUserId)
            .Distinct()
            .ToListAsync(cancellationToken));

        remaining = idList.Where(id => !result.Contains(id)).ToList();
        if (remaining.Count == 0) return result;

        CollectNullable(await _context.ApplicationStatusHistories
            .AsNoTracking()
            .Where(h => h.UserId.HasValue && remaining.Contains(h.UserId.Value))
            .Select(h => h.UserId)
            .Distinct()
            .ToListAsync(cancellationToken));

        remaining = idList.Where(id => !result.Contains(id)).ToList();
        if (remaining.Count == 0) return result;

        // SOA & SOA Histories
        var soaUsers = await _context.StatementsOfAccount
            .AsNoTracking()
            .IgnoreQueryFilters()
            .Where(s =>
                (s.PreparedByUserId.HasValue && remaining.Contains(s.PreparedByUserId.Value)) ||
                (s.ApprovedByUserId.HasValue && remaining.Contains(s.ApprovedByUserId.Value)))
            .Select(s => new { s.PreparedByUserId, s.ApprovedByUserId })
            .ToListAsync(cancellationToken);

        foreach (var row in soaUsers)
        {
            if (row.PreparedByUserId.HasValue && remaining.Contains(row.PreparedByUserId.Value)) result.Add(row.PreparedByUserId.Value);
            if (row.ApprovedByUserId.HasValue && remaining.Contains(row.ApprovedByUserId.Value)) result.Add(row.ApprovedByUserId.Value);
        }

        remaining = idList.Where(id => !result.Contains(id)).ToList();
        if (remaining.Count == 0) return result;

        CollectNullable(await _context.SoaHistories
            .AsNoTracking()
            .Where(h => h.PerformedByUserId.HasValue && remaining.Contains(h.PerformedByUserId.Value))
            .Select(h => h.PerformedByUserId)
            .Distinct()
            .ToListAsync(cancellationToken));

        remaining = idList.Where(id => !result.Contains(id)).ToList();
        if (remaining.Count == 0) return result;

        // OP & OP Histories
        CollectNullable(await _context.OrdersOfPayment
            .AsNoTracking()
            .IgnoreQueryFilters()
            .Where(o => o.VerifiedByCashierId.HasValue && remaining.Contains(o.VerifiedByCashierId.Value))
            .Select(o => o.VerifiedByCashierId)
            .Distinct()
            .ToListAsync(cancellationToken));

        remaining = idList.Where(id => !result.Contains(id)).ToList();
        if (remaining.Count == 0) return result;

        CollectNullable(await _context.OpHistories
            .AsNoTracking()
            .Where(h => h.PerformedByUserId.HasValue && remaining.Contains(h.PerformedByUserId.Value))
            .Select(h => h.PerformedByUserId)
            .Distinct()
            .ToListAsync(cancellationToken));

        remaining = idList.Where(id => !result.Contains(id)).ToList();
        if (remaining.Count == 0) return result;

        // Official Receipts & Booklets
        var receiptUsers = await _context.OfficialReceipts
            .AsNoTracking()
            .IgnoreQueryFilters()
            .Where(r =>
                (r.IssuedByUserId.HasValue && remaining.Contains(r.IssuedByUserId.Value)) ||
                (r.CancelledByUserId.HasValue && remaining.Contains(r.CancelledByUserId.Value)))
            .Select(r => new { r.IssuedByUserId, r.CancelledByUserId })
            .ToListAsync(cancellationToken);

        foreach (var row in receiptUsers)
        {
            if (row.IssuedByUserId.HasValue && remaining.Contains(row.IssuedByUserId.Value)) result.Add(row.IssuedByUserId.Value);
            if (row.CancelledByUserId.HasValue && remaining.Contains(row.CancelledByUserId.Value)) result.Add(row.CancelledByUserId.Value);
        }

        remaining = idList.Where(id => !result.Contains(id)).ToList();
        if (remaining.Count == 0) return result;

        CollectNullable(await _context.OrBooklets
            .AsNoTracking()
            .IgnoreQueryFilters()
            .Where(b => b.AssignedUserId.HasValue && remaining.Contains(b.AssignedUserId.Value))
            .Select(b => b.AssignedUserId)
            .Distinct()
            .ToListAsync(cancellationToken));

        remaining = idList.Where(id => !result.Contains(id)).ToList();
        if (remaining.Count == 0) return result;

        Collect(await _context.OrBookletCashiers
            .AsNoTracking()
            .Where(c => remaining.Contains(c.CashierUserId))
            .Select(c => c.CashierUserId)
            .Distinct()
            .ToListAsync(cancellationToken));

        remaining = idList.Where(id => !result.Contains(id)).ToList();
        if (remaining.Count == 0) return result;

        // Bank Deposits
        var depositUsers = await _context.BankDeposits
            .AsNoTracking()
            .IgnoreQueryFilters()
            .Where(d =>
                (d.DepositedByUserId.HasValue && remaining.Contains(d.DepositedByUserId.Value)) ||
                (d.VerifiedByUserId.HasValue && remaining.Contains(d.VerifiedByUserId.Value)))
            .Select(d => new { d.DepositedByUserId, d.VerifiedByUserId })
            .ToListAsync(cancellationToken);

        foreach (var row in depositUsers)
        {
            if (row.DepositedByUserId.HasValue && remaining.Contains(row.DepositedByUserId.Value)) result.Add(row.DepositedByUserId.Value);
            if (row.VerifiedByUserId.HasValue && remaining.Contains(row.VerifiedByUserId.Value)) result.Add(row.VerifiedByUserId.Value);
        }

        remaining = idList.Where(id => !result.Contains(id)).ToList();
        if (remaining.Count == 0) return result;

        // Issued Documents
        var issuedRows = await _context.IssuedDocumentDetails
            .AsNoTracking()
            .IgnoreQueryFilters()
            .Where(d =>
                (d.OriginalEvaluatorUserId.HasValue && remaining.Contains(d.OriginalEvaluatorUserId.Value)) ||
                (d.IssuedByUserId.HasValue && remaining.Contains(d.IssuedByUserId.Value)) ||
                (d.PreparedByUserId.HasValue && remaining.Contains(d.PreparedByUserId.Value)) ||
                (d.EndorsedToUserId.HasValue && remaining.Contains(d.EndorsedToUserId.Value)) ||
                (d.ChiefApprovedByUserId.HasValue && remaining.Contains(d.ChiefApprovedByUserId.Value)) ||
                (d.RdApprovedByUserId.HasValue && remaining.Contains(d.RdApprovedByUserId.Value)))
            .Select(d => new
            {
                d.OriginalEvaluatorUserId,
                d.IssuedByUserId,
                d.PreparedByUserId,
                d.EndorsedToUserId,
                d.ChiefApprovedByUserId,
                d.RdApprovedByUserId
            })
            .ToListAsync(cancellationToken);

        foreach (var row in issuedRows)
        {
            if (row.OriginalEvaluatorUserId.HasValue && remaining.Contains(row.OriginalEvaluatorUserId.Value)) result.Add(row.OriginalEvaluatorUserId.Value);
            if (row.IssuedByUserId.HasValue && remaining.Contains(row.IssuedByUserId.Value)) result.Add(row.IssuedByUserId.Value);
            if (row.PreparedByUserId.HasValue && remaining.Contains(row.PreparedByUserId.Value)) result.Add(row.PreparedByUserId.Value);
            if (row.EndorsedToUserId.HasValue && remaining.Contains(row.EndorsedToUserId.Value)) result.Add(row.EndorsedToUserId.Value);
            if (row.ChiefApprovedByUserId.HasValue && remaining.Contains(row.ChiefApprovedByUserId.Value)) result.Add(row.ChiefApprovedByUserId.Value);
            if (row.RdApprovedByUserId.HasValue && remaining.Contains(row.RdApprovedByUserId.Value)) result.Add(row.RdApprovedByUserId.Value);
        }

        remaining = idList.Where(id => !result.Contains(id)).ToList();
        if (remaining.Count == 0) return result;

        // Support Tickets
        var ticketUsers = await _context.SupportTickets
            .AsNoTracking()
            .IgnoreQueryFilters()
            .Where(t => remaining.Contains(t.UserId) || (t.ResolvedByUserId.HasValue && remaining.Contains(t.ResolvedByUserId.Value)))
            .Select(t => new { t.UserId, t.ResolvedByUserId })
            .ToListAsync(cancellationToken);

        foreach (var row in ticketUsers)
        {
            if (remaining.Contains(row.UserId)) result.Add(row.UserId);
            if (row.ResolvedByUserId.HasValue && remaining.Contains(row.ResolvedByUserId.Value)) result.Add(row.ResolvedByUserId.Value);
        }

        remaining = idList.Where(id => !result.Contains(id)).ToList();
        if (remaining.Count == 0) return result;

        // Meetings & Chat Messages
        Collect(await _context.Meetings
            .AsNoTracking()
            .IgnoreQueryFilters()
            .Where(m => remaining.Contains(m.HostUserId))
            .Select(m => m.HostUserId)
            .Distinct()
            .ToListAsync(cancellationToken));

        remaining = idList.Where(id => !result.Contains(id)).ToList();
        if (remaining.Count == 0) return result;

        Collect(await _context.ChatMessages
            .AsNoTracking()
            .IgnoreQueryFilters()
            .Where(c => remaining.Contains(c.SenderId))
            .Select(c => c.SenderId)
            .Distinct()
            .ToListAsync(cancellationToken));

        return result;
    }
}
