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

public sealed class ExpiringAuthorizationsReportRepository : IExpiringAuthorizationsReportRepository
{
    private readonly ApplicationDbContext _context;

    public ExpiringAuthorizationsReportRepository(ApplicationDbContext context)
    {
        _context = context;
    }

    public async Task<ExpiringAuthorizationsReportDto> GetExpiringAuthorizationsReportAsync(
        Guid tenantId,
        string expiryStatus = "all",
        DateTime? startDateUtc = null,
        DateTime? endDateUtc = null,
        IReadOnlyCollection<string>? fieldOffices = null,
        string? documentType = null,
        string? serviceName = null,
        string renewalStatus = "unrenewed",
        CancellationToken cancellationToken = default)
    {
        var todayUtc = DateTime.UtcNow.Date;
        var normalizedExpiryStatus = NormalizeExpiryStatus(expiryStatus);
        var normalizedRenewalStatus = NormalizeRenewalStatus(renewalStatus);
        var cleanDocType = string.IsNullOrWhiteSpace(documentType) || documentType.Equals("all", StringComparison.OrdinalIgnoreCase)
            ? null
            : documentType.Trim();
        var cleanServiceName = string.IsNullOrWhiteSpace(serviceName) || serviceName.Equals("all", StringComparison.OrdinalIgnoreCase)
            ? null
            : serviceName.Trim();

        var tenantName = await _context.Tenants
            .AsNoTracking()
            .Where(t => t.Id == tenantId)
            .Select(t => t.Name)
            .FirstOrDefaultAsync(cancellationToken) ?? "NTC Regional Office";

        var activeFieldOffices = await _context.FieldOffices
            .AsNoTracking()
            .Where(f => f.TenantId == tenantId && !f.IsDeleted)
            .Select(f => new { f.Name, f.Category })
            .ToListAsync(cancellationToken);

        var mainOfficeName = activeFieldOffices
            .FirstOrDefault(f => f.Category == FieldOfficeCategory.Main)?.Name
            ?? "Regional Main Office";

        var officeFilterTokens = fieldOffices != null && fieldOffices.Count > 0
            ? fieldOffices
                .Where(o => !string.IsNullOrWhiteSpace(o) && !o.Equals("ALL", StringComparison.OrdinalIgnoreCase))
                .Select(o => o.Trim())
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToList()
            : null;
        if (officeFilterTokens != null && officeFilterTokens.Count == 0)
        {
            officeFilterTokens = null;
        }

        // Fetch released issued documents with expiration dates for completed applications in this tenant
        var rawDocs = await _context.IssuedDocumentDetails
            .AsNoTracking()
            .Where(d =>
                !d.IsDeleted &&
                d.ExpiryDate.HasValue &&
                d.ApprovalStage == IssuanceApprovalStage.Released &&
                d.Application != null &&
                !d.Application.IsDeleted &&
                d.Application.TenantId == tenantId &&
                d.Application.Status == ApplicationStatus.Completed)
            .Include(d => d.Applicant)
                .ThenInclude(a => a!.Service)
                    .ThenInclude(s => s!.ServiceCategory)
            .Include(d => d.Applicant)
                .ThenInclude(a => a!.ApplicantDetail)
            .Include(d => d.Applicant)
                .ThenInclude(a => a!.CompanyDetail)
            .Include(d => d.Application)
                .ThenInclude(app => app!.User)
                    .ThenInclude(u => u!.CompanyDetail)
            .Include(d => d.Application)
                .ThenInclude(app => app!.ApplicationApplicants)
                    .ThenInclude(aa => aa.Applicant)
                        .ThenInclude(a => a!.Service)
                            .ThenInclude(s => s!.ServiceCategory)
            .Include(d => d.Application)
                .ThenInclude(app => app!.ApplicationApplicants)
                    .ThenInclude(aa => aa.Applicant)
                        .ThenInclude(a => a!.ApplicantDetail)
            .Include(d => d.Application)
                .ThenInclude(app => app!.ApplicationApplicants)
                    .ThenInclude(aa => aa.Applicant)
                        .ThenInclude(a => a!.CompanyDetail)
            .Include(d => d.Application)
                .ThenInclude(app => app!.Renewals)
            .ToListAsync(cancellationToken);

        var allEvaluated = new List<ExpiringAuthorizationItemDto>(rawDocs.Count);

        foreach (var doc in rawDocs)
        {
            var docType = string.IsNullOrWhiteSpace(doc.DocumentType) ? "Certificate" : doc.DocumentType.Trim();
            if (docType.Equals("Admission Slip", StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            var app = doc.Application;
            if (app == null || !doc.ExpiryDate.HasValue)
            {
                continue;
            }

            var resolvedOffice = !string.IsNullOrWhiteSpace(app.Office) ? app.Office.Trim() : mainOfficeName;
            if (officeFilterTokens != null && !MatchesFieldOffice(resolvedOffice, officeFilterTokens, mainOfficeName))
            {
                continue;
            }

            var applicant = doc.Applicant
                ?? app.ApplicationApplicants
                    .OrderBy(aa => aa.SequenceOrder)
                    .Select(aa => aa.Applicant)
                    .FirstOrDefault(a => a != null);

            var serviceNameResolved = !string.IsNullOrWhiteSpace(applicant?.Service?.Name)
                ? applicant!.Service!.Name.Trim()
                : "General Regulatory Service";
            var serviceCategoryResolved = !string.IsNullOrWhiteSpace(applicant?.Service?.ServiceCategory?.Name)
                ? applicant!.Service!.ServiceCategory!.Name.Trim()
                : docType;

            var granteeName = ResolveGranteeName(applicant, app.User);
            var contactEmail = ResolveContactEmail(applicant, app.User);
            var contactNumber = ResolveContactNumber(applicant, app.User);

            var activeRenewals = (app.Renewals ?? Enumerable.Empty<EDGE.Domain.Entities.Application>())
                .Where(r => !r.IsDeleted && r.Status != ApplicationStatus.Draft && r.Status != ApplicationStatus.Returned)
                .OrderByDescending(r => r.CreatedAt)
                .ToList();

            var completedRenewal = activeRenewals.FirstOrDefault(r => r.Status == ApplicationStatus.Completed);
            var inProgressRenewal = activeRenewals.FirstOrDefault(r => r.Status != ApplicationStatus.Completed);

            string itemRenewalStatus;
            string? renewalRefNumber;
            if (completedRenewal != null)
            {
                itemRenewalStatus = "Renewed";
                renewalRefNumber = !string.IsNullOrWhiteSpace(completedRenewal.ApplicationNumber)
                    ? completedRenewal.ApplicationNumber
                    : completedRenewal.ReferenceNumber;
            }
            else if (inProgressRenewal != null)
            {
                itemRenewalStatus = "RenewalInProgress";
                renewalRefNumber = !string.IsNullOrWhiteSpace(inProgressRenewal.ApplicationNumber)
                    ? inProgressRenewal.ApplicationNumber
                    : inProgressRenewal.ReferenceNumber;
            }
            else
            {
                itemRenewalStatus = "Unrenewed";
                renewalRefNumber = null;
            }

            var expiryDate = doc.ExpiryDate.Value.Date;
            var daysUntilExpiry = (int)(expiryDate - todayUtc).TotalDays;
            var bucket = ClassifyExpiryBucket(daysUntilExpiry);

            var licenseOrControl = !string.IsNullOrWhiteSpace(doc.LicenseNumber)
                ? doc.LicenseNumber.Trim()
                : (!string.IsNullOrWhiteSpace(doc.FormNumber) ? doc.FormNumber.Trim() : "-");

            allEvaluated.Add(new ExpiringAuthorizationItemDto(
                IssuedDocumentId: doc.Id,
                ApplicationId: app.Id,
                ApplicationNumber: !string.IsNullOrWhiteSpace(app.ApplicationNumber) ? app.ApplicationNumber.Trim() : (app.ReferenceNumber ?? string.Empty),
                ReferenceNumber: app.ReferenceNumber ?? string.Empty,
                DocumentType: docType,
                LicenseNumber: licenseOrControl,
                FormNumber: doc.FormNumber ?? string.Empty,
                CallSign: doc.CallSign?.Trim() ?? string.Empty,
                ServiceName: serviceNameResolved,
                ServiceCategory: serviceCategoryResolved,
                GranteeName: granteeName,
                ContactEmail: contactEmail,
                ContactNumber: contactNumber,
                FieldOfficeName: resolvedOffice,
                IssueDate: doc.IssueDate,
                ExpiryDate: doc.ExpiryDate.Value,
                DaysUntilExpiry: daysUntilExpiry,
                ExpiryBucket: bucket,
                RenewalStatus: itemRenewalStatus,
                ActiveRenewalReferenceNumber: renewalRefNumber));
        }

        // Dynamic filter options reflect all released documents with expiry dates in the active office scope
        var availableDocumentTypes = allEvaluated
            .Select(i => i.DocumentType)
            .Where(t => !string.IsNullOrWhiteSpace(t))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .OrderBy(t => t, StringComparer.OrdinalIgnoreCase)
            .ToList();

        var availableServices = allEvaluated
            .Select(i => i.ServiceName)
            .Where(s => !string.IsNullOrWhiteSpace(s))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .OrderBy(s => s, StringComparer.OrdinalIgnoreCase)
            .ToList();

        // Apply Document Type, Application/Service, Renewal Status, and Expiry Window filters
        var filtered = allEvaluated
            .Where(item =>
            {
                if (cleanDocType != null && !item.DocumentType.Equals(cleanDocType, StringComparison.OrdinalIgnoreCase))
                {
                    return false;
                }

                if (cleanServiceName != null && !item.ServiceName.Equals(cleanServiceName, StringComparison.OrdinalIgnoreCase))
                {
                    return false;
                }

                if (!MatchesRenewalFilter(item.RenewalStatus, normalizedRenewalStatus))
                {
                    return false;
                }

                return MatchesExpiryFilter(item.ExpiryDate.Date, item.DaysUntilExpiry, normalizedExpiryStatus, startDateUtc, endDateUtc);
            })
            .OrderBy(i => i.ExpiryDate)
            .ThenBy(i => i.GranteeName, StringComparer.OrdinalIgnoreCase)
            .ToList();

        var summaryGroups = filtered
            .GroupBy(
                i => new { DocType = i.DocumentType, Svc = i.ServiceName, Cat = i.ServiceCategory },
                (key, grp) =>
                {
                    var list = grp.ToList();
                    return new ExpiringAuthorizationGroupSummaryDto(
                        DocumentType: key.DocType,
                        ServiceName: key.Svc,
                        ServiceCategory: key.Cat,
                        ExpiredCount: list.Count(x => x.DaysUntilExpiry < 0),
                        Expiring30Count: list.Count(x => x.DaysUntilExpiry >= 0 && x.DaysUntilExpiry <= 30),
                        Expiring60Count: list.Count(x => x.DaysUntilExpiry > 30 && x.DaysUntilExpiry <= 60),
                        Expiring90Count: list.Count(x => x.DaysUntilExpiry > 60 && x.DaysUntilExpiry <= 90),
                        RenewalInProgressCount: list.Count(x => x.RenewalStatus == "RenewalInProgress"),
                        TotalCount: list.Count);
                })
            .OrderByDescending(g => g.ExpiredCount)
            .ThenByDescending(g => g.TotalCount)
            .ThenBy(g => g.ServiceName, StringComparer.OrdinalIgnoreCase)
            .ToList();

        return new ExpiringAuthorizationsReportDto(
            TenantDisplayName: tenantName,
            AsOfDate: todayUtc,
            StartDate: startDateUtc,
            EndDate: endDateUtc,
            ExpiryStatusFilter: normalizedExpiryStatus,
            RenewalStatusFilter: normalizedRenewalStatus,
            TotalMonitoredCount: filtered.Count,
            ExpiredUnrenewedCount: filtered.Count(x => x.DaysUntilExpiry < 0 && x.RenewalStatus == "Unrenewed"),
            ExpiringWithin30DaysCount: filtered.Count(x => x.DaysUntilExpiry >= 0 && x.DaysUntilExpiry <= 30),
            ExpiringWithin60DaysCount: filtered.Count(x => x.DaysUntilExpiry > 30 && x.DaysUntilExpiry <= 60),
            ExpiringWithin90DaysCount: filtered.Count(x => x.DaysUntilExpiry > 60 && x.DaysUntilExpiry <= 90),
            RenewalInProgressCount: filtered.Count(x => x.RenewalStatus == "RenewalInProgress"),
            RenewedCount: filtered.Count(x => x.RenewalStatus == "Renewed"),
            SummaryByApplication: summaryGroups,
            Items: filtered,
            AvailableDocumentTypes: availableDocumentTypes,
            AvailableServices: availableServices);
    }

    private static string NormalizeExpiryStatus(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return "all";
        var v = raw.Trim().ToLowerInvariant();
        return v switch
        {
            "expired" => "expired",
            "expiring-30" => "expiring-30",
            "expiring-60" => "expiring-60",
            "expiring-90" => "expiring-90",
            "custom" => "custom",
            _ => "all"
        };
    }

    private static string NormalizeRenewalStatus(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return "unrenewed";
        var v = raw.Trim().ToLowerInvariant();
        return v switch
        {
            "in-progress" => "in-progress",
            "renewed" => "renewed",
            "all" => "all",
            _ => "unrenewed"
        };
    }

    private static bool MatchesRenewalFilter(string itemStatus, string filter)
    {
        return filter switch
        {
            "unrenewed" => itemStatus == "Unrenewed",
            "in-progress" => itemStatus == "RenewalInProgress",
            "renewed" => itemStatus == "Renewed",
            _ => true
        };
    }

    private static bool MatchesExpiryFilter(
        DateTime expiryDate,
        int daysUntilExpiry,
        string filter,
        DateTime? startDateUtc,
        DateTime? endDateUtc)
    {
        return filter switch
        {
            "expired" => daysUntilExpiry < 0,
            "expiring-30" => daysUntilExpiry >= 0 && daysUntilExpiry <= 30,
            "expiring-60" => daysUntilExpiry >= 0 && daysUntilExpiry <= 60,
            "expiring-90" => daysUntilExpiry >= 0 && daysUntilExpiry <= 90,
            "custom" => (!startDateUtc.HasValue || expiryDate >= startDateUtc.Value.Date)
                     && (!endDateUtc.HasValue || expiryDate <= endDateUtc.Value.Date),
            // Default "all": all already-expired credentials plus anything expiring within the next 90 days
            _ => daysUntilExpiry <= 90
        };
    }

    private static string ClassifyExpiryBucket(int daysUntilExpiry)
    {
        if (daysUntilExpiry < 0) return "Expired";
        if (daysUntilExpiry <= 30) return "Expiring <= 30d";
        if (daysUntilExpiry <= 60) return "Expiring 31-60d";
        if (daysUntilExpiry <= 90) return "Expiring 61-90d";
        return "Active (>90d)";
    }

    private static bool MatchesFieldOffice(string appOffice, List<string> selectedOffices, string mainOfficeName)
    {
        foreach (var token in selectedOffices)
        {
            if (appOffice.Equals(token, StringComparison.OrdinalIgnoreCase) ||
                appOffice.Contains(token, StringComparison.OrdinalIgnoreCase) ||
                token.Contains(appOffice, StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }

            if (token.Contains("Main Office", StringComparison.OrdinalIgnoreCase) &&
                appOffice.Equals(mainOfficeName, StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }
        }
        return false;
    }

    private static string ResolveGranteeName(Applicant? applicant, User? user)
    {
        if (!string.IsNullOrWhiteSpace(applicant?.CompanyDetail?.Name))
        {
            return applicant!.CompanyDetail!.Name.Trim();
        }

        if (applicant?.ApplicantDetail != null)
        {
            var ad = applicant.ApplicantDetail;
            var parts = new[] { ad.FirstName, ad.MiddleName, ad.LastName, ad.Suffix }
                .Where(p => !string.IsNullOrWhiteSpace(p))
                .Select(p => p!.Trim());
            var joined = string.Join(" ", parts);
            if (!string.IsNullOrWhiteSpace(joined)) return joined;
        }

        if (!string.IsNullOrWhiteSpace(user?.CompanyDetail?.Name))
        {
            return user!.CompanyDetail!.Name.Trim();
        }

        if (user != null)
        {
            var full = user.GetFullName();
            if (!string.IsNullOrWhiteSpace(full)) return full;
            if (!string.IsNullOrWhiteSpace(user.Email)) return user.Email.Trim();
        }

        return "Unnamed Grantee";
    }

    private static string ResolveContactEmail(Applicant? applicant, User? user)
    {
        return applicant?.ApplicantDetail?.EmailAddress?.Trim()
            ?? applicant?.CompanyDetail?.Email?.Trim()
            ?? user?.Email?.Trim()
            ?? string.Empty;
    }

    private static string ResolveContactNumber(Applicant? applicant, User? user)
    {
        return applicant?.ApplicantDetail?.ContactNumber?.Trim()
            ?? applicant?.CompanyDetail?.ContactNumber?.Trim()
            ?? user?.ContactNumber?.Trim()
            ?? string.Empty;
    }
}
