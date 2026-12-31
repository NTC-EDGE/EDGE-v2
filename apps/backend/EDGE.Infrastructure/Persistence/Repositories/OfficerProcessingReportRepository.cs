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

public sealed class OfficerProcessingReportRepository : IOfficerProcessingReportRepository
{
    private const string StageEvaluated = "Evaluated";
    private const string StageEndorsed = "Endorsed";
    private const string StageSoaApproved = "SOA Approved";
    private const string StagePaymentsVerified = "Payments Verified";
    private const string StageIssuanceApproved = "Issuance Approved";
    private const string StageIssuedReleased = "Issued / Released";
    private const string StageReturned = "Returned";

    private readonly ApplicationDbContext _context;

    public OfficerProcessingReportRepository(ApplicationDbContext context)
    {
        _context = context;
    }

    public async Task<StaffProcessingReportDto> GetStaffProcessingReportAsync(
        Guid tenantId,
        DateTime startUtc,
        DateTime endUtc,
        IReadOnlyList<string>? fieldOffices = null,
        string? roleFilter = null,
        Guid? officerUserId = null,
        string? officerNameFilter = null,
        bool includeDetails = false,
        CancellationToken cancellationToken = default)
    {
        var tenant = await _context.Tenants
            .AsNoTracking()
            .Where(t => t.Id == tenantId)
            .Select(t => new { t.Name, t.Code })
            .FirstOrDefaultAsync(cancellationToken);

        var tenantDisplayName = tenant?.Name ?? "Regional Office";

        // 1. Load staff roster for the tenant so every user resolves cleanly to full name, role, position, and office
        var members = await _context.TenantMembers
            .AsNoTracking()
            .Where(m => m.TenantId == tenantId && !m.IsDeleted && !m.IsVacant && m.UserId != null)
            .Include(m => m.User)
            .Include(m => m.Role)
            .Include(m => m.FieldOffice)
            .ToListAsync(cancellationToken);

        var staffByUserId = new Dictionary<Guid, StaffMeta>();
        var staffByName = new Dictionary<string, StaffMeta>(StringComparer.OrdinalIgnoreCase);

        foreach (var member in members)
        {
            if (!member.UserId.HasValue || member.User == null) continue;
            var fullName = member.User.GetFullName();
            if (string.IsNullOrWhiteSpace(fullName))
            {
                fullName = member.User.Email ?? "Staff Officer";
            }
            var roleName = !string.IsNullOrWhiteSpace(member.Role?.Name)
                ? member.Role.Name.Trim()
                : !string.IsNullOrWhiteSpace(member.Position)
                    ? member.Position.Trim()
                    : "Officer";
            var position = !string.IsNullOrWhiteSpace(member.Position)
                ? member.Position.Trim()
                : member.JobTitle?.Trim() ?? string.Empty;
            var officeName = member.FieldOffice?.Name?.Trim() ?? string.Empty;

            var meta = new StaffMeta(member.UserId.Value, fullName.Trim(), roleName, position, officeName);
            staffByUserId.TryAdd(member.UserId.Value, meta);
            staffByName.TryAdd(fullName.Trim(), meta);
        }

        // 2. Load non-draft applications for this tenant (optionally filtered by field office)
        var officeFilterSet = fieldOffices != null && fieldOffices.Count > 0
            ? new HashSet<string>(fieldOffices.Where(f => !string.IsNullOrWhiteSpace(f)).Select(f => f.Trim()), StringComparer.OrdinalIgnoreCase)
            : null;

        var rawApps = await _context.Applications
            .AsNoTracking()
            .Where(a => a.TenantId == tenantId && !a.IsDeleted && a.Status != ApplicationStatus.Draft)
            .Select(a => new
            {
                a.Id,
                a.ApplicationNumber,
                a.ReferenceNumber,
                a.Office,
                a.Status,
                PrimaryServiceName = a.ApplicationApplicants
                    .OrderBy(aa => aa.SequenceOrder)
                    .Select(aa => aa.Applicant != null && aa.Applicant.Service != null ? aa.Applicant.Service.Name : null)
                    .FirstOrDefault(),
                PrimaryCompanyName = a.ApplicationApplicants
                    .OrderBy(aa => aa.SequenceOrder)
                    .Select(aa => aa.Applicant != null && aa.Applicant.CompanyDetail != null ? aa.Applicant.CompanyDetail.Name : null)
                    .FirstOrDefault(),
                PrimaryFirstName = a.ApplicationApplicants
                    .OrderBy(aa => aa.SequenceOrder)
                    .Select(aa => aa.Applicant != null && aa.Applicant.ApplicantDetail != null ? aa.Applicant.ApplicantDetail.FirstName : null)
                    .FirstOrDefault(),
                PrimaryLastName = a.ApplicationApplicants
                    .OrderBy(aa => aa.SequenceOrder)
                    .Select(aa => aa.Applicant != null && aa.Applicant.ApplicantDetail != null ? aa.Applicant.ApplicantDetail.LastName : null)
                    .FirstOrDefault()
            })
            .ToListAsync(cancellationToken);

        var appsById = new Dictionary<Guid, AppMeta>();
        foreach (var app in rawApps)
        {
            var officeLabel = string.IsNullOrWhiteSpace(app.Office) ? "Regional Office" : app.Office.Trim();
            if (officeFilterSet != null && !officeFilterSet.Contains(officeLabel))
            {
                continue;
            }

            var applicantName = !string.IsNullOrWhiteSpace(app.PrimaryCompanyName)
                ? app.PrimaryCompanyName.Trim()
                : $"{app.PrimaryFirstName} {app.PrimaryLastName}".Trim();
            if (string.IsNullOrWhiteSpace(applicantName))
            {
                applicantName = "Applicant";
            }

            appsById[app.Id] = new AppMeta(
                app.Id,
                app.ApplicationNumber ?? string.Empty,
                app.ReferenceNumber ?? string.Empty,
                app.PrimaryServiceName ?? "NTC Service",
                applicantName,
                officeLabel,
                app.Status.ToString());
        }

        var eligibleAppIds = appsById.Keys.ToList();

        // Accumulators per resolved officer key
        var buckets = new Dictionary<string, OfficerBucket>(StringComparer.OrdinalIgnoreCase);

        void RecordEvent(
            Guid? actorUserId,
            string? actorName,
            string? actorRole,
            Guid appId,
            string stage,
            string action,
            DateTime timestamp,
            decimal amount = 0m)
        {
            if (!appsById.TryGetValue(appId, out var appMeta)) return;

            var resolved = ResolveOfficer(actorUserId, actorName, actorRole, staffByUserId, staffByName);
            if (resolved == null) return;

            if (!buckets.TryGetValue(resolved.Key, out var bucket))
            {
                bucket = new OfficerBucket(resolved.UserId, resolved.Name, resolved.RoleName, resolved.Position, resolved.FieldOfficeName);
                buckets[resolved.Key] = bucket;
            }
            else if (string.IsNullOrWhiteSpace(bucket.RoleName) || bucket.RoleName == "Officer")
            {
                if (!string.IsNullOrWhiteSpace(resolved.RoleName) && resolved.RoleName != "Officer")
                {
                    bucket.RoleName = resolved.RoleName;
                }
            }

            // Deduplicate per (ApplicationId, Stage) so multiple saves of the same stage don't double-count
            var isNewStageForApp = bucket.ApplicationStages.Add((appId, stage));
            bucket.UniqueApplications.Add(appId);

            if (isNewStageForApp)
            {
                switch (stage)
                {
                    case StageEvaluated:
                        bucket.EvaluatedCount++;
                        break;
                    case StageEndorsed:
                        bucket.EndorsedCount++;
                        break;
                    case StageSoaApproved:
                        bucket.SoaApprovedCount++;
                        break;
                    case StagePaymentsVerified:
                        bucket.PaymentsVerifiedCount++;
                        break;
                    case StageIssuanceApproved:
                        bucket.IssuanceApprovedCount++;
                        break;
                    case StageIssuedReleased:
                        bucket.IssuedReleasedCount++;
                        break;
                    case StageReturned:
                        bucket.ReturnedCount++;
                        break;
                }

                if (includeDetails)
                {
                    bucket.Details.Add(new OfficerProcessingDetailItemDto
                    {
                        ApplicationId = appId,
                        ApplicationNumber = appMeta.ApplicationNumber,
                        ReferenceNumber = appMeta.ReferenceNumber,
                        ServiceName = appMeta.ServiceName,
                        ApplicantName = appMeta.ApplicantName,
                        FieldOfficeName = appMeta.Office,
                        OfficerUserId = bucket.UserId,
                        OfficerName = bucket.OfficerName,
                        RoleName = bucket.RoleName,
                        Stage = stage,
                        Action = action,
                        Timestamp = timestamp,
                        CurrentStatus = appMeta.CurrentStatus,
                        Amount = amount
                    });
                }
            }
        }

        if (eligibleAppIds.Count > 0)
        {
            // 3A. ApplicationHistories within date range
            var histories = await _context.ApplicationHistories
                .AsNoTracking()
                .Where(h => eligibleAppIds.Contains(h.ApplicationId) && h.Timestamp >= startUtc && h.Timestamp <= endUtc)
                .OrderBy(h => h.Timestamp)
                .ToListAsync(cancellationToken);

            // Resolve any historical user IDs not in active TenantMembers (e.g. transferred/superadmin staff)
            var unknownUserIds = histories
                .Where(h => h.PerformedByUserId.HasValue && !staffByUserId.ContainsKey(h.PerformedByUserId.Value))
                .Select(h => h.PerformedByUserId!.Value)
                .Distinct()
                .ToList();

            // 3B. StatementsOfAccount prepared/approved in range
            var soas = await _context.StatementsOfAccount
                .AsNoTracking()
                .Where(s => eligibleAppIds.Contains(s.ApplicationId) && !s.IsDeleted &&
                            ((s.CreatedAt >= startUtc && s.CreatedAt <= endUtc && s.PreparedByUserId != null) ||
                             (s.ApprovedAt != null && s.ApprovedAt >= startUtc && s.ApprovedAt <= endUtc && s.ApprovedByUserId != null)))
                .Select(s => new { s.ApplicationId, s.PreparedByUserId, s.CreatedAt, s.ApprovedByUserId, s.ApprovedAt, s.TotalAmount })
                .ToListAsync(cancellationToken);

            // 3C. OrdersOfPayment verified in range
            var ops = await _context.OrdersOfPayment
                .AsNoTracking()
                .Where(o => eligibleAppIds.Contains(o.ApplicationId) && !o.IsDeleted &&
                            o.VerifiedByCashierId != null &&
                            o.PaidAt != null && o.PaidAt >= startUtc && o.PaidAt <= endUtc)
                .Select(o => new { o.ApplicationId, o.VerifiedByCashierId, o.PaidAt, o.AmountReceived, o.AmountDue })
                .ToListAsync(cancellationToken);

            // 3D. OfficialReceipts issued in range (non-cancelled)
            var receipts = await _context.OfficialReceipts
                .AsNoTracking()
                .Where(r => r.TenantId == tenantId && !r.IsDeleted &&
                            r.Status != ReceiptStatus.Cancelled &&
                            r.IssuedByUserId != null &&
                            r.IssuedAt >= startUtc && r.IssuedAt <= endUtc)
                .Select(r => new { r.Id, r.ApplicationId, r.IssuedByUserId, r.IssuedAt, r.Amount, r.OfficialReceiptNumber })
                .ToListAsync(cancellationToken);

            // 3E. IssuedDocumentDetails prepared / chief-approved / rd-approved / released in range
            var issuedDocs = await _context.IssuedDocumentDetails
                .AsNoTracking()
                .Where(d => eligibleAppIds.Contains(d.ApplicationId) && !d.IsDeleted)
                .Select(d => new
                {
                    d.ApplicationId,
                    d.ChiefApprovedByUserId,
                    d.ChiefApprovedByName,
                    d.ChiefApprovedAt,
                    d.RdApprovedByUserId,
                    d.RdApprovedByName,
                    d.RdApprovedAt,
                    d.IssuedByUserId,
                    d.IssuedByStaffName,
                    d.ApprovalStage,
                    d.IssueDate,
                    d.LicenseNumber,
                    d.DocumentType
                })
                .ToListAsync(cancellationToken);

            // Hydrate any missing Users referenced by IDs across SOA/OP/OR/IssuedDocs
            var extraUserIds = soas.SelectMany(s => new[] { s.PreparedByUserId, s.ApprovedByUserId })
                .Concat(ops.Select(o => o.VerifiedByCashierId))
                .Concat(receipts.Select(r => r.IssuedByUserId))
                .Concat(issuedDocs.SelectMany(d => new[] { d.ChiefApprovedByUserId, d.RdApprovedByUserId, d.IssuedByUserId }))
                .Where(id => id.HasValue && !staffByUserId.ContainsKey(id.Value))
                .Select(id => id!.Value)
                .Concat(unknownUserIds)
                .Distinct()
                .ToList();

            if (extraUserIds.Count > 0)
            {
                var extraUsers = await _context.Users
                    .AsNoTracking()
                    .Where(u => extraUserIds.Contains(u.Id))
                    .ToListAsync(cancellationToken);

                foreach (var u in extraUsers)
                {
                    var fullName = u.GetFullName();
                    if (string.IsNullOrWhiteSpace(fullName)) fullName = u.Email ?? "Staff Officer";
                    var meta = new StaffMeta(u.Id, fullName.Trim(), u.IsSuperAdmin ? "System Admin" : "Officer", string.Empty, string.Empty);
                    staffByUserId.TryAdd(u.Id, meta);
                    staffByName.TryAdd(fullName.Trim(), meta);
                }
            }

            // Process ApplicationHistories
            foreach (var h in histories)
            {
                var stage = ClassifyHistoryStage(h);
                if (stage == null) continue;

                RecordEvent(
                    h.PerformedByUserId,
                    h.StaffName,
                    h.StaffRole,
                    h.ApplicationId,
                    stage,
                    h.Action,
                    h.Timestamp);
            }

            // Process StatementsOfAccount
            foreach (var soa in soas)
            {
                if (soa.PreparedByUserId.HasValue && soa.CreatedAt >= startUtc && soa.CreatedAt <= endUtc)
                {
                    RecordEvent(
                        soa.PreparedByUserId,
                        null,
                        "Evaluator",
                        soa.ApplicationId,
                        StageEvaluated,
                        "SOA Prepared",
                        soa.CreatedAt,
                        soa.TotalAmount);
                }

                if (soa.ApprovedByUserId.HasValue && soa.ApprovedAt.HasValue &&
                    soa.ApprovedAt.Value >= startUtc && soa.ApprovedAt.Value <= endUtc)
                {
                    RecordEvent(
                        soa.ApprovedByUserId,
                        null,
                        "Accountant",
                        soa.ApplicationId,
                        StageSoaApproved,
                        "SOA Approved & OP Issued",
                        soa.ApprovedAt.Value,
                        soa.TotalAmount);
                }
            }

            // Process OrdersOfPayment
            foreach (var op in ops)
            {
                if (op.VerifiedByCashierId.HasValue && op.PaidAt.HasValue)
                {
                    var amt = op.AmountReceived > 0 ? op.AmountReceived : op.AmountDue;
                    RecordEvent(
                        op.VerifiedByCashierId,
                        null,
                        "Cashier",
                        op.ApplicationId,
                        StagePaymentsVerified,
                        "Payment Verified",
                        op.PaidAt.Value,
                        amt);
                }
            }

            // Process OfficialReceipts (attribute verified payment + sum collected PHP per cashier)
            var countedReceiptIds = new HashSet<Guid>();
            foreach (var or in receipts)
            {
                if (!or.IssuedByUserId.HasValue) continue;
                if (or.ApplicationId.HasValue && !appsById.ContainsKey(or.ApplicationId.Value)) continue;

                if (or.ApplicationId.HasValue)
                {
                    RecordEvent(
                        or.IssuedByUserId,
                        null,
                        "Cashier",
                        or.ApplicationId.Value,
                        StagePaymentsVerified,
                        $"Official Receipt #{or.OfficialReceiptNumber}",
                        or.IssuedAt,
                        or.Amount);
                }

                var resolvedCashier = ResolveOfficer(or.IssuedByUserId, null, "Cashier", staffByUserId, staffByName);
                if (resolvedCashier != null && countedReceiptIds.Add(or.Id))
                {
                    if (!buckets.TryGetValue(resolvedCashier.Key, out var cashierBucket))
                    {
                        cashierBucket = new OfficerBucket(
                            resolvedCashier.UserId,
                            resolvedCashier.Name,
                            resolvedCashier.RoleName,
                            resolvedCashier.Position,
                            resolvedCashier.FieldOfficeName);
                        buckets[resolvedCashier.Key] = cashierBucket;
                    }
                    cashierBucket.TotalAmountCollected += or.Amount;
                }
            }

            // Process IssuedDocumentDetails
            foreach (var doc in issuedDocs)
            {
                if (doc.ChiefApprovedByUserId.HasValue && doc.ChiefApprovedAt.HasValue &&
                    doc.ChiefApprovedAt.Value >= startUtc && doc.ChiefApprovedAt.Value <= endUtc)
                {
                    RecordEvent(
                        doc.ChiefApprovedByUserId,
                        doc.ChiefApprovedByName,
                        "Chief of EOD",
                        doc.ApplicationId,
                        StageIssuanceApproved,
                        "Chief Issuance Approval",
                        doc.ChiefApprovedAt.Value);
                }

                if (doc.RdApprovedByUserId.HasValue && doc.RdApprovedAt.HasValue &&
                    doc.RdApprovedAt.Value >= startUtc && doc.RdApprovedAt.Value <= endUtc)
                {
                    RecordEvent(
                        doc.RdApprovedByUserId,
                        doc.RdApprovedByName,
                        "Regional Director",
                        doc.ApplicationId,
                        StageIssuanceApproved,
                        "Regional Director Issuance Approval",
                        doc.RdApprovedAt.Value);
                }

                if (doc.ApprovalStage == IssuanceApprovalStage.Released &&
                    doc.IssueDate >= startUtc && doc.IssueDate <= endUtc &&
                    (doc.IssuedByUserId.HasValue || !string.IsNullOrWhiteSpace(doc.IssuedByStaffName)))
                {
                    var label = !string.IsNullOrWhiteSpace(doc.LicenseNumber)
                        ? $"Issued {doc.DocumentType} #{doc.LicenseNumber}"
                        : $"Issued {doc.DocumentType}";
                    RecordEvent(
                        doc.IssuedByUserId,
                        doc.IssuedByStaffName,
                        "Evaluator",
                        doc.ApplicationId,
                        StageIssuedReleased,
                        label,
                        doc.IssueDate);
                }
            }
        }

        // Build complete available filter options BEFORE applying role/officer filters
        var availableRoleSet = new SortedSet<string>(StringComparer.OrdinalIgnoreCase);
        var officerOptionMap = new Dictionary<string, StaffOfficerOptionDto>(StringComparer.OrdinalIgnoreCase);

        foreach (var meta in staffByUserId.Values)
        {
            if (!string.IsNullOrWhiteSpace(meta.RoleName)) availableRoleSet.Add(meta.RoleName);
            officerOptionMap.TryAdd(meta.UserId.ToString(), new StaffOfficerOptionDto
            {
                UserId = meta.UserId,
                FullName = meta.Name,
                RoleName = meta.RoleName,
                FieldOfficeName = meta.FieldOfficeName
            });
        }

        foreach (var b in buckets.Values)
        {
            if (!string.IsNullOrWhiteSpace(b.RoleName)) availableRoleSet.Add(b.RoleName);
            var optKey = b.UserId.HasValue ? b.UserId.Value.ToString() : b.OfficerName;
            officerOptionMap.TryAdd(optKey, new StaffOfficerOptionDto
            {
                UserId = b.UserId,
                FullName = b.OfficerName,
                RoleName = b.RoleName,
                FieldOfficeName = b.FieldOfficeName
            });
        }

        // Apply optional Role & Officer filters
        var normalizedRole = string.IsNullOrWhiteSpace(roleFilter) || roleFilter.Equals("ALL", StringComparison.OrdinalIgnoreCase)
            ? null
            : roleFilter.Trim();
        var normalizedOfficerName = string.IsNullOrWhiteSpace(officerNameFilter) || officerNameFilter.Equals("ALL", StringComparison.OrdinalIgnoreCase)
            ? null
            : officerNameFilter.Trim();

        var filteredBuckets = buckets.Values.Where(b =>
        {
            if (normalizedRole != null &&
                !b.RoleName.Equals(normalizedRole, StringComparison.OrdinalIgnoreCase) &&
                !b.RoleName.Contains(normalizedRole, StringComparison.OrdinalIgnoreCase))
            {
                return false;
            }

            if (officerUserId.HasValue && officerUserId.Value != Guid.Empty)
            {
                return b.UserId.HasValue && b.UserId.Value == officerUserId.Value;
            }

            if (normalizedOfficerName != null)
            {
                if (Guid.TryParse(normalizedOfficerName, out var parsedUid))
                {
                    return b.UserId.HasValue && b.UserId.Value == parsedUid;
                }
                return b.OfficerName.Equals(normalizedOfficerName, StringComparison.OrdinalIgnoreCase) ||
                       b.OfficerName.Contains(normalizedOfficerName, StringComparison.OrdinalIgnoreCase);
            }

            return true;
        }).ToList();

        var summaryRows = filteredBuckets
            .Select(b => new OfficerProcessingSummaryItemDto
            {
                UserId = b.UserId,
                OfficerName = b.OfficerName,
                RoleName = b.RoleName,
                Position = b.Position,
                FieldOfficeName = b.FieldOfficeName,
                EvaluatedCount = b.EvaluatedCount,
                EndorsedCount = b.EndorsedCount,
                SoaApprovedCount = b.SoaApprovedCount,
                PaymentsVerifiedCount = b.PaymentsVerifiedCount,
                IssuanceApprovedCount = b.IssuanceApprovedCount,
                IssuedReleasedCount = b.IssuedReleasedCount,
                ReturnedCount = b.ReturnedCount,
                UniqueApplicationsCount = b.UniqueApplications.Count,
                TotalActionsCount = b.EvaluatedCount + b.EndorsedCount + b.SoaApprovedCount +
                                    b.PaymentsVerifiedCount + b.IssuanceApprovedCount +
                                    b.IssuedReleasedCount + b.ReturnedCount,
                TotalAmountCollected = b.TotalAmountCollected
            })
            .OrderByDescending(r => r.UniqueApplicationsCount)
            .ThenByDescending(r => r.TotalActionsCount)
            .ThenBy(r => r.OfficerName, StringComparer.OrdinalIgnoreCase)
            .ToList();

        var distinctAppsAcrossFiltered = new HashSet<Guid>();
        foreach (var b in filteredBuckets)
        {
            foreach (var appId in b.UniqueApplications)
            {
                distinctAppsAcrossFiltered.Add(appId);
            }
        }

        var detailRows = includeDetails
            ? filteredBuckets
                .SelectMany(b => b.Details)
                .OrderByDescending(d => d.Timestamp)
                .Take(1000)
                .ToList()
            : new List<OfficerProcessingDetailItemDto>();

        return new StaffProcessingReportDto
        {
            TenantDisplayName = tenantDisplayName,
            StartDate = startUtc,
            EndDate = endUtc,
            TotalDistinctApplications = distinctAppsAcrossFiltered.Count,
            TotalOfficersActive = summaryRows.Count,
            TotalActions = summaryRows.Sum(r => r.TotalActionsCount),
            TotalAmountCollected = summaryRows.Sum(r => r.TotalAmountCollected),
            Officers = summaryRows,
            Details = detailRows,
            AvailableRoles = availableRoleSet.ToList(),
            AvailableOfficers = officerOptionMap.Values
                .OrderBy(o => o.FullName, StringComparer.OrdinalIgnoreCase)
                .ToList()
        };
    }

    private static string? ClassifyHistoryStage(ApplicationHistory h)
    {
        var role = (h.StaffRole ?? string.Empty).Trim();
        var action = (h.Action ?? string.Empty).Trim();

        if (role.Equals("Applicant", StringComparison.OrdinalIgnoreCase) ||
            role.Equals("Client", StringComparison.OrdinalIgnoreCase) ||
            role.Equals("System", StringComparison.OrdinalIgnoreCase))
        {
            return null;
        }

        if (string.IsNullOrWhiteSpace(action))
        {
            return null;
        }

        // Exclude non-processing utility events and client self-submissions
        if (action.Contains("Pinned", StringComparison.OrdinalIgnoreCase) ||
            action.Contains("Archived", StringComparison.OrdinalIgnoreCase) ||
            action.Contains("Record Edited", StringComparison.OrdinalIgnoreCase) ||
            action.Contains("by applicant", StringComparison.OrdinalIgnoreCase) ||
            action.Contains("Pre-Assessment submitted", StringComparison.OrdinalIgnoreCase) ||
            action.Contains("Modification Draft Created", StringComparison.OrdinalIgnoreCase) ||
            action.Contains("Released back to queue", StringComparison.OrdinalIgnoreCase) ||
            action.Contains("Returned to Queue", StringComparison.OrdinalIgnoreCase))
        {
            return null;
        }

        if (h.ToStatus == ApplicationStatus.Returned ||
            action.Contains("Returned", StringComparison.OrdinalIgnoreCase) ||
            action.Contains("Discrepancy", StringComparison.OrdinalIgnoreCase))
        {
            return StageReturned;
        }

        if ((action.Contains("Chief", StringComparison.OrdinalIgnoreCase) ||
             action.Contains("Regional Director", StringComparison.OrdinalIgnoreCase) ||
             action.Contains("RD ", StringComparison.OrdinalIgnoreCase)) &&
            (action.Contains("Approved", StringComparison.OrdinalIgnoreCase) ||
             action.Contains("Reviewed", StringComparison.OrdinalIgnoreCase)))
        {
            return StageIssuanceApproved;
        }

        if (action.Contains("Payment verified", StringComparison.OrdinalIgnoreCase) ||
            action.Contains("Official Receipt", StringComparison.OrdinalIgnoreCase) ||
            (action.Contains("OR #", StringComparison.OrdinalIgnoreCase) && !action.Contains("Cancelled", StringComparison.OrdinalIgnoreCase)))
        {
            return StagePaymentsVerified;
        }

        if (action.Contains("SOA Approved", StringComparison.OrdinalIgnoreCase) ||
            action.Contains("Order of Payment generated", StringComparison.OrdinalIgnoreCase) ||
            (role.Contains("Accountant", StringComparison.OrdinalIgnoreCase) && action.Contains("Approved", StringComparison.OrdinalIgnoreCase)))
        {
            return StageSoaApproved;
        }

        if (h.ToStatus == ApplicationStatus.Completed ||
            (action.Contains("Issued", StringComparison.OrdinalIgnoreCase) && !action.Contains("Order of Payment", StringComparison.OrdinalIgnoreCase)) ||
            action.Contains("Released", StringComparison.OrdinalIgnoreCase))
        {
            return StageIssuedReleased;
        }

        if (action.Contains("Endorsed", StringComparison.OrdinalIgnoreCase) ||
            action.Contains("Forwarded", StringComparison.OrdinalIgnoreCase))
        {
            return StageEndorsed;
        }

        if (h.ToStatus == ApplicationStatus.Evaluating ||
            h.ToStatus == ApplicationStatus.ForAccountant ||
            h.ToStatus == ApplicationStatus.Approved ||
            action.Contains("Evaluat", StringComparison.OrdinalIgnoreCase) ||
            action.Contains("Claimed", StringComparison.OrdinalIgnoreCase) ||
            action.Contains("Assessed", StringComparison.OrdinalIgnoreCase) ||
            action.Contains("SOA", StringComparison.OrdinalIgnoreCase))
        {
            return StageEvaluated;
        }

        return null;
    }

    private static ResolvedOfficer? ResolveOfficer(
        Guid? userId,
        string? fallbackName,
        string? fallbackRole,
        Dictionary<Guid, StaffMeta> staffByUserId,
        Dictionary<string, StaffMeta> staffByName)
    {
        if (userId.HasValue && userId.Value != Guid.Empty && staffByUserId.TryGetValue(userId.Value, out var byId))
        {
            var role = !string.IsNullOrWhiteSpace(byId.RoleName) && byId.RoleName != "Officer"
                ? byId.RoleName
                : (!string.IsNullOrWhiteSpace(fallbackRole) ? fallbackRole.Trim() : byId.RoleName);
            return new ResolvedOfficer(byId.UserId.ToString(), byId.UserId, byId.Name, role, byId.Position, byId.FieldOfficeName);
        }

        var cleanName = (fallbackName ?? string.Empty).Trim();
        if (!string.IsNullOrWhiteSpace(cleanName) && staffByName.TryGetValue(cleanName, out var byName))
        {
            return new ResolvedOfficer(byName.UserId.ToString(), byName.UserId, byName.Name, byName.RoleName, byName.Position, byName.FieldOfficeName);
        }

        if (string.IsNullOrWhiteSpace(cleanName))
        {
            return null;
        }

        var cleanRole = !string.IsNullOrWhiteSpace(fallbackRole) ? fallbackRole.Trim() : "Officer";
        return new ResolvedOfficer($"name:{cleanName}", userId, cleanName, cleanRole, string.Empty, string.Empty);
    }

    private sealed record StaffMeta(Guid UserId, string Name, string RoleName, string Position, string FieldOfficeName);
    private sealed record ResolvedOfficer(string Key, Guid? UserId, string Name, string RoleName, string Position, string FieldOfficeName);
    private sealed record AppMeta(
        Guid Id,
        string ApplicationNumber,
        string ReferenceNumber,
        string ServiceName,
        string ApplicantName,
        string Office,
        string CurrentStatus);

    private sealed class OfficerBucket
    {
        public Guid? UserId { get; }
        public string OfficerName { get; }
        public string RoleName { get; set; }
        public string Position { get; }
        public string FieldOfficeName { get; }
        public int EvaluatedCount { get; set; }
        public int EndorsedCount { get; set; }
        public int SoaApprovedCount { get; set; }
        public int PaymentsVerifiedCount { get; set; }
        public int IssuanceApprovedCount { get; set; }
        public int IssuedReleasedCount { get; set; }
        public int ReturnedCount { get; set; }
        public decimal TotalAmountCollected { get; set; }
        public HashSet<(Guid ApplicationId, string Stage)> ApplicationStages { get; } = new();
        public HashSet<Guid> UniqueApplications { get; } = new();
        public List<OfficerProcessingDetailItemDto> Details { get; } = new();

        public OfficerBucket(Guid? userId, string officerName, string roleName, string position, string fieldOfficeName)
        {
            UserId = userId;
            OfficerName = officerName;
            RoleName = roleName;
            Position = position;
            FieldOfficeName = fieldOfficeName;
        }
    }
}
