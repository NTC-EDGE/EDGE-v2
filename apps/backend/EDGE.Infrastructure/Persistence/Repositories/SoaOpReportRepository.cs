using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Reports.DTOs;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Infrastructure.Persistence.Repositories;

public sealed class SoaOpReportRepository : ISoaOpReportRepository
{
    private readonly ApplicationDbContext _context;

    public SoaOpReportRepository(ApplicationDbContext context)
    {
        _context = context;
    }

    public async Task<SoaReportDto> GetSoaReportAsync(
        Guid tenantId,
        DateTime? startDateUtc = null,
        DateTime? endDateUtc = null,
        IReadOnlyCollection<string>? fieldOffices = null,
        string? soaStatus = null,
        string? filingIntent = null,
        string? serviceName = null,
        CancellationToken cancellationToken = default)
    {
        var tenantName = await _context.Tenants
            .AsNoTracking()
            .Where(t => t.Id == tenantId)
            .Select(t => t.Name)
            .FirstOrDefaultAsync(cancellationToken) ?? "NTC Regional Office";

        var mainOfficeName = await ResolveMainOfficeNameAsync(tenantId, cancellationToken);
        var officeTokens = NormalizeOfficeTokens(fieldOffices);
        var normalizedStatus = NormalizeSoaStatus(soaStatus);
        var normalizedIntent = NormalizeFilingIntent(filingIntent);
        var cleanService = NormalizeFilterText(serviceName);

        var query = _context.StatementsOfAccount
            .AsNoTracking()
            .Where(s =>
                !s.IsDeleted &&
                s.Application != null &&
                !s.Application.IsDeleted &&
                s.Application.TenantId == tenantId);

        if (startDateUtc.HasValue)
        {
            query = query.Where(s => s.CreatedAt >= startDateUtc.Value);
        }
        if (endDateUtc.HasValue)
        {
            query = query.Where(s => s.CreatedAt <= endDateUtc.Value);
        }

        var rawSoas = await query
            .Include(s => s.LineItems)
            .Include(s => s.Application)
                .ThenInclude(app => app.ApplicationApplicants)
                    .ThenInclude(aa => aa.Applicant)
                        .ThenInclude(a => a!.Service)
            .Include(s => s.Application)
                .ThenInclude(app => app.OrdersOfPayment)
            .OrderByDescending(s => s.CreatedAt)
            .ToListAsync(cancellationToken);

        var userIds = rawSoas
            .SelectMany(s => new[] { s.PreparedByUserId, s.ApprovedByUserId })
            .Where(id => id.HasValue && id.Value != Guid.Empty)
            .Select(id => id!.Value)
            .Distinct()
            .ToList();

        var userNameMap = await LoadUserDisplayNamesAsync(userIds, cancellationToken);

        var allMapped = new List<SoaReportItemDto>(rawSoas.Count);
        foreach (var soa in rawSoas)
        {
            var app = soa.Application;
            var officeName = ResolveOfficeName(app?.Office, mainOfficeName);
            if (officeTokens != null && !MatchesOfficeFilter(officeName, officeTokens))
            {
                continue;
            }

            var resolvedService = ResolveServiceName(app);
            var resolvedIntent = app?.Intent == ApplicationIntent.AssessmentOnly ? "AssessmentOnly" : "Regular";
            var linkedOp = app?.OrdersOfPayment
                .Where(op => !op.IsDeleted && op.StatementOfAccountId == soa.Id)
                .OrderByDescending(op => op.CreatedAt)
                .FirstOrDefault()
                ?? app?.OrdersOfPayment
                    .Where(op => !op.IsDeleted)
                    .OrderByDescending(op => op.CreatedAt)
                    .FirstOrDefault();

            var preparedBy = ResolveUserName(soa.PreparedByUserId, userNameMap);
            var approvedBy = ResolveUserName(soa.ApprovedByUserId, userNameMap);

            allMapped.Add(new SoaReportItemDto
            {
                SoaId = soa.Id,
                ApplicationId = soa.ApplicationId,
                SoaNumber = string.IsNullOrWhiteSpace(soa.SoaNumber) ? "—" : soa.SoaNumber.Trim(),
                ReferenceNumber = app?.ReferenceNumber ?? app?.ApplicationNumber ?? soa.ApplicationId.ToString("N")[..8].ToUpperInvariant(),
                PayorName = string.IsNullOrWhiteSpace(soa.IssuedToName) ? "Applicant" : soa.IssuedToName.Trim(),
                IssuedToType = soa.IssuedToType.ToString(),
                ServiceName = resolvedService,
                FieldOfficeName = officeName,
                FilingIntent = resolvedIntent,
                Status = soa.Status.ToString(),
                CreatedAt = soa.CreatedAt,
                DueDate = soa.DueDate,
                ApprovedAt = soa.ApprovedAt,
                PreparedByName = preparedBy,
                ApprovedByName = approvedBy,
                LinkedOpNumber = linkedOp != null && !string.IsNullOrWhiteSpace(linkedOp.OpNumber) ? linkedOp.OpNumber.Trim() : null,
                LinkedOpStatus = linkedOp?.Status.ToString(),
                LineItemCount = soa.LineItems?.Count ?? 0,
                TotalAmount = soa.TotalAmount,
                Remarks = soa.Remarks,
            });
        }

        var availableServices = allMapped
            .Select(i => i.ServiceName)
            .Where(s => !string.IsNullOrWhiteSpace(s))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .OrderBy(s => s, StringComparer.OrdinalIgnoreCase)
            .ToList();

        IEnumerable<SoaReportItemDto> filtered = allMapped;
        if (normalizedStatus != "all")
        {
            filtered = filtered.Where(i => i.Status.Equals(normalizedStatus, StringComparison.OrdinalIgnoreCase));
        }
        if (normalizedIntent != "all")
        {
            filtered = filtered.Where(i => i.FilingIntent.Equals(normalizedIntent, StringComparison.OrdinalIgnoreCase));
        }
        if (cleanService != null)
        {
            filtered = filtered.Where(i => i.ServiceName.Equals(cleanService, StringComparison.OrdinalIgnoreCase));
        }

        var items = filtered
            .OrderByDescending(i => i.CreatedAt)
            .ThenBy(i => i.SoaNumber, StringComparer.OrdinalIgnoreCase)
            .ToList();

        var approvedItems = items.Where(i => i.Status.Equals(nameof(SoaStatus.Approved), StringComparison.OrdinalIgnoreCase)).ToList();
        var forOpItems = items.Where(i => i.Status.Equals(nameof(SoaStatus.ForOrderOfPayment), StringComparison.OrdinalIgnoreCase)).ToList();
        var pendingItems = items.Where(i => i.Status.Equals(nameof(SoaStatus.Pending), StringComparison.OrdinalIgnoreCase)).ToList();
        var returnedItems = items.Where(i => i.Status.Equals(nameof(SoaStatus.Returned), StringComparison.OrdinalIgnoreCase)).ToList();

        var statusBreakdown = new List<BillingStatusBreakdownDto>
        {
            new() { Status = "Approved", Count = approvedItems.Count, TotalAmount = approvedItems.Sum(x => x.TotalAmount) },
            new() { Status = "For Order of Payment", Count = forOpItems.Count, TotalAmount = forOpItems.Sum(x => x.TotalAmount) },
            new() { Status = "Pending", Count = pendingItems.Count, TotalAmount = pendingItems.Sum(x => x.TotalAmount) },
            new() { Status = "Returned", Count = returnedItems.Count, TotalAmount = returnedItems.Sum(x => x.TotalAmount) },
        };

        var serviceBreakdown = items
            .GroupBy(i => i.ServiceName, StringComparer.OrdinalIgnoreCase)
            .Select(g => new BillingGroupBreakdownDto
            {
                GroupName = g.Key,
                Count = g.Count(),
                TotalAmount = g.Sum(x => x.TotalAmount),
                CollectedAmount = g.Where(x => x.Status.Equals(nameof(SoaStatus.Approved), StringComparison.OrdinalIgnoreCase)).Sum(x => x.TotalAmount),
                BalanceAmount = g.Where(x => !x.Status.Equals(nameof(SoaStatus.Approved), StringComparison.OrdinalIgnoreCase)).Sum(x => x.TotalAmount),
            })
            .OrderByDescending(g => g.TotalAmount)
            .ThenBy(g => g.GroupName, StringComparer.OrdinalIgnoreCase)
            .ToList();

        return new SoaReportDto
        {
            TenantDisplayName = tenantName,
            StartDate = startDateUtc,
            EndDate = endDateUtc,
            StatusFilter = normalizedStatus,
            FilingIntentFilter = normalizedIntent,
            ServiceFilter = cleanService,
            TotalSoaCount = items.Count,
            TotalAssessedAmount = items.Sum(x => x.TotalAmount),
            ApprovedCount = approvedItems.Count,
            ApprovedAmount = approvedItems.Sum(x => x.TotalAmount),
            ForOpCount = forOpItems.Count,
            ForOpAmount = forOpItems.Sum(x => x.TotalAmount),
            PendingCount = pendingItems.Count,
            PendingAmount = pendingItems.Sum(x => x.TotalAmount),
            ReturnedCount = returnedItems.Count,
            ReturnedAmount = returnedItems.Sum(x => x.TotalAmount),
            RegularCount = items.Count(i => i.FilingIntent == "Regular"),
            AssessmentOnlyCount = items.Count(i => i.FilingIntent == "AssessmentOnly"),
            StatusBreakdown = statusBreakdown,
            ServiceBreakdown = serviceBreakdown,
            Items = items,
            AvailableServices = availableServices,
        };
    }

    public async Task<OpReportDto> GetOpReportAsync(
        Guid tenantId,
        DateTime? startDateUtc = null,
        DateTime? endDateUtc = null,
        IReadOnlyCollection<string>? fieldOffices = null,
        string? opStatus = null,
        string? paymentMethod = null,
        string? serviceName = null,
        CancellationToken cancellationToken = default)
    {
        var tenantName = await _context.Tenants
            .AsNoTracking()
            .Where(t => t.Id == tenantId)
            .Select(t => t.Name)
            .FirstOrDefaultAsync(cancellationToken) ?? "NTC Regional Office";

        var mainOfficeName = await ResolveMainOfficeNameAsync(tenantId, cancellationToken);
        var officeTokens = NormalizeOfficeTokens(fieldOffices);
        var normalizedStatus = NormalizeOpStatus(opStatus);
        var normalizedMethod = NormalizePaymentMethod(paymentMethod);
        var cleanService = NormalizeFilterText(serviceName);

        var query = _context.OrdersOfPayment
            .AsNoTracking()
            .Where(op =>
                !op.IsDeleted &&
                op.Application != null &&
                !op.Application.IsDeleted &&
                op.Application.TenantId == tenantId);

        if (startDateUtc.HasValue)
        {
            query = query.Where(op => op.CreatedAt >= startDateUtc.Value);
        }
        if (endDateUtc.HasValue)
        {
            query = query.Where(op => op.CreatedAt <= endDateUtc.Value);
        }

        var rawOps = await query
            .Include(op => op.StatementOfAccount)
            .Include(op => op.Application)
                .ThenInclude(app => app.ApplicationApplicants)
                    .ThenInclude(aa => aa.Applicant)
                        .ThenInclude(a => a!.Service)
            .OrderByDescending(op => op.CreatedAt)
            .ToListAsync(cancellationToken);

        var opIds = rawOps.Select(o => o.Id).ToList();
        var orByOpId = await _context.OfficialReceipts
            .AsNoTracking()
            .Where(or => !or.IsDeleted && or.Status != ReceiptStatus.Cancelled && or.OrderOfPaymentId.HasValue && opIds.Contains(or.OrderOfPaymentId.Value))
            .OrderByDescending(or => or.CreatedAt)
            .Select(or => new { OrderOfPaymentId = or.OrderOfPaymentId!.Value, or.OfficialReceiptNumber })
            .ToListAsync(cancellationToken);

        var orMap = new Dictionary<Guid, string>();
        foreach (var entry in orByOpId)
        {
            if (!orMap.ContainsKey(entry.OrderOfPaymentId) && !string.IsNullOrWhiteSpace(entry.OfficialReceiptNumber))
            {
                orMap[entry.OrderOfPaymentId] = entry.OfficialReceiptNumber.Trim();
            }
        }

        var cashierIds = rawOps
            .Where(op => op.VerifiedByCashierId.HasValue && op.VerifiedByCashierId.Value != Guid.Empty)
            .Select(op => op.VerifiedByCashierId!.Value)
            .Distinct()
            .ToList();
        var cashierNameMap = await LoadUserDisplayNamesAsync(cashierIds, cancellationToken);

        var allMapped = new List<OpReportItemDto>(rawOps.Count);
        foreach (var op in rawOps)
        {
            var app = op.Application;
            var officeName = ResolveOfficeName(app?.Office, mainOfficeName);
            if (officeTokens != null && !MatchesOfficeFilter(officeName, officeTokens))
            {
                continue;
            }

            var resolvedService = ResolveServiceName(app);
            var methodLabel = op.PaymentMethod.HasValue ? op.PaymentMethod.Value.ToString() : "Unpaid";
            var resolvedOrNumber = !string.IsNullOrWhiteSpace(op.OfficialReceiptNumber)
                ? op.OfficialReceiptNumber.Trim()
                : orMap.TryGetValue(op.Id, out var linkedOr)
                    ? linkedOr
                    : null;

            var received = op.Status == OpStatus.Paid
                ? (op.AmountReceived > 0 ? op.AmountReceived : op.AmountDue)
                : op.AmountReceived;
            var balance = Math.Max(0m, op.AmountDue - received);

            allMapped.Add(new OpReportItemDto
            {
                OpId = op.Id,
                ApplicationId = op.ApplicationId,
                StatementOfAccountId = op.StatementOfAccountId,
                OpNumber = string.IsNullOrWhiteSpace(op.OpNumber) ? "—" : op.OpNumber.Trim(),
                SoaNumber = op.StatementOfAccount != null && !string.IsNullOrWhiteSpace(op.StatementOfAccount.SoaNumber)
                    ? op.StatementOfAccount.SoaNumber.Trim()
                    : "—",
                ReferenceNumber = app?.ReferenceNumber ?? app?.ApplicationNumber ?? op.ApplicationId.ToString("N")[..8].ToUpperInvariant(),
                PayorName = op.StatementOfAccount != null && !string.IsNullOrWhiteSpace(op.StatementOfAccount.IssuedToName)
                    ? op.StatementOfAccount.IssuedToName.Trim()
                    : "Applicant",
                ServiceName = resolvedService,
                FieldOfficeName = officeName,
                Status = op.Status.ToString(),
                PaymentMethod = methodLabel,
                OfficialReceiptNumber = resolvedOrNumber,
                CheckNumber = op.CheckNumber,
                CheckBank = op.CheckBank,
                CreatedAt = op.CreatedAt,
                PaidAt = op.PaidAt,
                VerifiedByCashierName = ResolveUserName(op.VerifiedByCashierId, cashierNameMap),
                AmountDue = op.AmountDue,
                AmountReceived = received,
                Balance = balance,
                Remarks = op.Remarks,
            });
        }

        var availableServices = allMapped
            .Select(i => i.ServiceName)
            .Where(s => !string.IsNullOrWhiteSpace(s))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .OrderBy(s => s, StringComparer.OrdinalIgnoreCase)
            .ToList();

        var availableMethods = allMapped
            .Select(i => i.PaymentMethod)
            .Where(m => !string.IsNullOrWhiteSpace(m))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .OrderBy(m => m, StringComparer.OrdinalIgnoreCase)
            .ToList();

        IEnumerable<OpReportItemDto> filtered = allMapped;
        if (normalizedStatus != "all")
        {
            filtered = filtered.Where(i => i.Status.Equals(normalizedStatus, StringComparison.OrdinalIgnoreCase));
        }
        if (normalizedMethod != "all")
        {
            filtered = filtered.Where(i => i.PaymentMethod.Equals(normalizedMethod, StringComparison.OrdinalIgnoreCase));
        }
        if (cleanService != null)
        {
            filtered = filtered.Where(i => i.ServiceName.Equals(cleanService, StringComparison.OrdinalIgnoreCase));
        }

        var items = filtered
            .OrderByDescending(i => i.CreatedAt)
            .ThenBy(i => i.OpNumber, StringComparer.OrdinalIgnoreCase)
            .ToList();

        var billedItems = items.Where(i => i.Status.Equals(nameof(OpStatus.Billed), StringComparison.OrdinalIgnoreCase)).ToList();
        var processingItems = items.Where(i => i.Status.Equals(nameof(OpStatus.Processing), StringComparison.OrdinalIgnoreCase)).ToList();
        var paidItems = items.Where(i => i.Status.Equals(nameof(OpStatus.Paid), StringComparison.OrdinalIgnoreCase)).ToList();
        var returnedItems = items.Where(i => i.Status.Equals(nameof(OpStatus.Returned), StringComparison.OrdinalIgnoreCase)).ToList();

        var totalDue = items.Sum(x => x.AmountDue);
        var totalReceived = items.Sum(x => x.AmountReceived);
        var totalBalance = items.Sum(x => x.Balance);
        var collectionRate = totalDue > 0 ? Math.Round((double)(totalReceived / totalDue) * 100.0, 1) : 0.0;

        var statusBreakdown = new List<BillingStatusBreakdownDto>
        {
            new() { Status = "Paid", Count = paidItems.Count, TotalAmount = paidItems.Sum(x => x.AmountDue), CollectedAmount = paidItems.Sum(x => x.AmountReceived) },
            new() { Status = "Processing", Count = processingItems.Count, TotalAmount = processingItems.Sum(x => x.AmountDue), CollectedAmount = processingItems.Sum(x => x.AmountReceived) },
            new() { Status = "Billed (Unpaid)", Count = billedItems.Count, TotalAmount = billedItems.Sum(x => x.AmountDue), CollectedAmount = billedItems.Sum(x => x.AmountReceived) },
            new() { Status = "Returned", Count = returnedItems.Count, TotalAmount = returnedItems.Sum(x => x.AmountDue), CollectedAmount = returnedItems.Sum(x => x.AmountReceived) },
        };

        var methodBreakdown = items
            .GroupBy(i => i.PaymentMethod, StringComparer.OrdinalIgnoreCase)
            .Select(g => new BillingGroupBreakdownDto
            {
                GroupName = g.Key,
                Count = g.Count(),
                TotalAmount = g.Sum(x => x.AmountDue),
                CollectedAmount = g.Sum(x => x.AmountReceived),
                BalanceAmount = g.Sum(x => x.Balance),
            })
            .OrderByDescending(g => g.TotalAmount)
            .ToList();

        var serviceBreakdown = items
            .GroupBy(i => i.ServiceName, StringComparer.OrdinalIgnoreCase)
            .Select(g => new BillingGroupBreakdownDto
            {
                GroupName = g.Key,
                Count = g.Count(),
                TotalAmount = g.Sum(x => x.AmountDue),
                CollectedAmount = g.Sum(x => x.AmountReceived),
                BalanceAmount = g.Sum(x => x.Balance),
            })
            .OrderByDescending(g => g.TotalAmount)
            .ThenBy(g => g.GroupName, StringComparer.OrdinalIgnoreCase)
            .ToList();

        return new OpReportDto
        {
            TenantDisplayName = tenantName,
            StartDate = startDateUtc,
            EndDate = endDateUtc,
            StatusFilter = normalizedStatus,
            PaymentMethodFilter = normalizedMethod,
            ServiceFilter = cleanService,
            TotalOpCount = items.Count,
            TotalAmountDue = totalDue,
            TotalAmountReceived = totalReceived,
            TotalOutstandingBalance = totalBalance,
            CollectionRatePercent = collectionRate,
            BilledCount = billedItems.Count,
            BilledAmount = billedItems.Sum(x => x.AmountDue),
            ProcessingCount = processingItems.Count,
            ProcessingAmount = processingItems.Sum(x => x.AmountDue),
            PaidCount = paidItems.Count,
            PaidAmount = paidItems.Sum(x => x.AmountReceived),
            ReturnedCount = returnedItems.Count,
            ReturnedAmount = returnedItems.Sum(x => x.AmountDue),
            StatusBreakdown = statusBreakdown,
            PaymentMethodBreakdown = methodBreakdown,
            ServiceBreakdown = serviceBreakdown,
            Items = items,
            AvailableServices = availableServices,
            AvailablePaymentMethods = availableMethods,
        };
    }

    public async Task<(int SoaCount, decimal SoaTotal, int OpCount, decimal OpTotalDue, decimal OpTotalPaid)> GetPeriodBillingCountsAsync(
        Guid tenantId,
        DateTime? startDateUtc = null,
        DateTime? endDateUtc = null,
        IReadOnlyCollection<string>? fieldOffices = null,
        CancellationToken cancellationToken = default)
    {
        var mainOfficeName = await ResolveMainOfficeNameAsync(tenantId, cancellationToken);
        var officeTokens = NormalizeOfficeTokens(fieldOffices);

        var soaQuery = _context.StatementsOfAccount
            .AsNoTracking()
            .Where(s =>
                !s.IsDeleted &&
                s.Application != null &&
                !s.Application.IsDeleted &&
                s.Application.TenantId == tenantId);

        if (startDateUtc.HasValue) soaQuery = soaQuery.Where(s => s.CreatedAt >= startDateUtc.Value);
        if (endDateUtc.HasValue) soaQuery = soaQuery.Where(s => s.CreatedAt <= endDateUtc.Value);

        var soaRows = await soaQuery
            .Select(s => new { s.TotalAmount, Office = s.Application.Office })
            .ToListAsync(cancellationToken);

        var filteredSoas = officeTokens == null
            ? soaRows
            : soaRows.Where(r => MatchesOfficeFilter(ResolveOfficeName(r.Office, mainOfficeName), officeTokens)).ToList();

        var opQuery = _context.OrdersOfPayment
            .AsNoTracking()
            .Where(op =>
                !op.IsDeleted &&
                op.Application != null &&
                !op.Application.IsDeleted &&
                op.Application.TenantId == tenantId);

        if (startDateUtc.HasValue) opQuery = opQuery.Where(op => op.CreatedAt >= startDateUtc.Value);
        if (endDateUtc.HasValue) opQuery = opQuery.Where(op => op.CreatedAt <= endDateUtc.Value);

        var opRows = await opQuery
            .Select(op => new { op.AmountDue, op.AmountReceived, op.Status, Office = op.Application.Office })
            .ToListAsync(cancellationToken);

        var filteredOps = officeTokens == null
            ? opRows
            : opRows.Where(r => MatchesOfficeFilter(ResolveOfficeName(r.Office, mainOfficeName), officeTokens)).ToList();

        var opPaid = filteredOps.Sum(o => o.Status == OpStatus.Paid ? (o.AmountReceived > 0 ? o.AmountReceived : o.AmountDue) : o.AmountReceived);

        return (
            filteredSoas.Count,
            filteredSoas.Sum(s => s.TotalAmount),
            filteredOps.Count,
            filteredOps.Sum(o => o.AmountDue),
            opPaid);
    }

    private async Task<string> ResolveMainOfficeNameAsync(Guid tenantId, CancellationToken cancellationToken)
    {
        var activeOffices = await _context.FieldOffices
            .AsNoTracking()
            .Where(f => f.TenantId == tenantId && !f.IsDeleted)
            .Select(f => new { f.Name, f.Category })
            .ToListAsync(cancellationToken);

        return activeOffices.FirstOrDefault(f => f.Category == FieldOfficeCategory.Main)?.Name
            ?? "Regional Main Office";
    }

    private async Task<Dictionary<Guid, string>> LoadUserDisplayNamesAsync(
        IReadOnlyCollection<Guid> userIds,
        CancellationToken cancellationToken)
    {
        if (userIds.Count == 0) return new Dictionary<Guid, string>();
        var users = await _context.Users
            .AsNoTracking()
            .Where(u => userIds.Contains(u.Id))
            .ToListAsync(cancellationToken);

        var map = new Dictionary<Guid, string>();
        foreach (var u in users)
        {
            var fullName = u.GetFullName();
            if (!string.IsNullOrWhiteSpace(fullName))
            {
                map[u.Id] = fullName;
            }
            else if (!string.IsNullOrWhiteSpace(u.Email))
            {
                map[u.Id] = u.Email.Trim();
            }
        }
        return map;
    }

    private static string ResolveUserName(Guid? userId, Dictionary<Guid, string> userMap)
    {
        if (!userId.HasValue || userId.Value == Guid.Empty) return "—";
        return userMap.TryGetValue(userId.Value, out var name) && !string.IsNullOrWhiteSpace(name) ? name : "—";
    }

    private static string ResolveServiceName(Domain.Entities.Application? app)
    {
        if (app?.ApplicationApplicants != null)
        {
            var name = app.ApplicationApplicants
                .Select(aa => aa.Applicant?.Service?.Name)
                .FirstOrDefault(n => !string.IsNullOrWhiteSpace(n));
            if (!string.IsNullOrWhiteSpace(name)) return name.Trim();
        }
        return "Regulatory Service";
    }

    private static string ResolveOfficeName(string? office, string mainOfficeName) =>
        string.IsNullOrWhiteSpace(office) ? mainOfficeName : office.Trim();

    private static List<string>? NormalizeOfficeTokens(IReadOnlyCollection<string>? fieldOffices)
    {
        if (fieldOffices == null || fieldOffices.Count == 0) return null;
        var list = fieldOffices
            .Where(o => !string.IsNullOrWhiteSpace(o) && !o.Equals("ALL", StringComparison.OrdinalIgnoreCase))
            .Select(o => o.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
        return list.Count == 0 ? null : list;
    }

    private static bool MatchesOfficeFilter(string officeName, List<string> tokens) =>
        tokens.Any(t => officeName.Equals(t, StringComparison.OrdinalIgnoreCase) ||
                        officeName.Contains(t, StringComparison.OrdinalIgnoreCase));

    private static string? NormalizeFilterText(string? value)
    {
        if (string.IsNullOrWhiteSpace(value) || value.Trim().Equals("all", StringComparison.OrdinalIgnoreCase))
        {
            return null;
        }
        return value.Trim();
    }

    private static string NormalizeSoaStatus(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return "all";
        var v = value.Trim().ToLowerInvariant();
        return v switch
        {
            "pending" => nameof(SoaStatus.Pending),
            "fororderofpayment" or "for-op" or "forop" => nameof(SoaStatus.ForOrderOfPayment),
            "approved" => nameof(SoaStatus.Approved),
            "returned" => nameof(SoaStatus.Returned),
            _ => "all",
        };
    }

    private static string NormalizeFilingIntent(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return "all";
        var v = value.Trim().ToLowerInvariant();
        return v switch
        {
            "regular" => "Regular",
            "assessmentonly" or "assessment" or "assessment-only" => "AssessmentOnly",
            _ => "all",
        };
    }

    private static string NormalizeOpStatus(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return "all";
        var v = value.Trim().ToLowerInvariant();
        return v switch
        {
            "billed" or "unpaid" => nameof(OpStatus.Billed),
            "processing" => nameof(OpStatus.Processing),
            "paid" => nameof(OpStatus.Paid),
            "returned" => nameof(OpStatus.Returned),
            _ => "all",
        };
    }

    private static string NormalizePaymentMethod(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return "all";
        var v = value.Trim().ToLowerInvariant();
        return v switch
        {
            "cash" => nameof(PaymentMethod.Cash),
            "check" => nameof(PaymentMethod.Check),
            "online" => nameof(PaymentMethod.Online),
            "unpaid" or "none" => "Unpaid",
            _ => "all",
        };
    }
}
