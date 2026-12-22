using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Applications.Helpers;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Verification.DTOs;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using Microsoft.EntityFrameworkCore;

namespace EDGE.Infrastructure.Persistence.Repositories;

public sealed class DocumentVerificationRepository : IDocumentVerificationRepository
{
    private readonly ApplicationDbContext _context;

    public DocumentVerificationRepository(ApplicationDbContext context)
    {
        _context = context;
    }

    public async Task<DocumentVerificationDto?> FindByVerificationCodeAsync(
        string normalizedCode,
        CancellationToken cancellationToken = default)
    {
        var code = (normalizedCode ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(code))
        {
            return null;
        }

        var upperCode = code.ToUpperInvariant();

        // 1. Check explicit financial prefixes first for fast deterministic lookup
        if (upperCode.StartsWith("NTC-OR-", StringComparison.Ordinal))
        {
            var orNo = code["NTC-OR-".Length..].Trim();
            return await FindOfficialReceiptAsync(orNo, code, cancellationToken);
        }

        if (upperCode.StartsWith("NTC-SOA-", StringComparison.Ordinal))
        {
            var soaNo = code["NTC-SOA-".Length..].Trim();
            return await FindSoaAsync(soaNo, code, cancellationToken);
        }

        if (upperCode.StartsWith("NTC-OP-", StringComparison.Ordinal))
        {
            var opNo = code["NTC-OP-".Length..].Trim();
            return await FindOpAsync(opNo, code, cancellationToken);
        }

        // 2. Look up Issued Licenses, Certificates, Permits, Accreditations & Admission Slips
        var issuedResult = await FindIssuedDocumentAsync(code, cancellationToken);
        if (issuedResult != null)
        {
            return issuedResult;
        }

        // 3. Fallback: allow manual entry of bare Official Receipt, SOA, or Order of Payment control numbers
        var orFallback = await FindOfficialReceiptAsync(code, $"NTC-OR-{code}", cancellationToken);
        if (orFallback != null)
        {
            return orFallback;
        }

        var soaFallback = await FindSoaAsync(code, $"NTC-SOA-{code}", cancellationToken);
        if (soaFallback != null)
        {
            return soaFallback;
        }

        return await FindOpAsync(code, $"NTC-OP-{code}", cancellationToken);
    }

    public async Task<InternalLicenseVerificationSearchResultDto> SearchInternalIssuedDocumentsAsync(
        string query,
        string? detectedQrCode,
        string? documentType,
        string? status,
        Guid? regionId,
        Guid? callerTenantId,
        int page,
        int pageSize,
        CancellationToken cancellationToken = default)
    {
        var nowUtc = DateTime.UtcNow;
        var trimmed = (query ?? string.Empty).Trim();
        var lowered = trimmed.ToLowerInvariant();
        var strippedPrefix = trimmed.StartsWith("NTC-VERIFY-", StringComparison.OrdinalIgnoreCase)
            ? trimmed["NTC-VERIFY-".Length..].Trim().ToLowerInvariant()
            : lowered;

        var tokens = lowered
            .Split(new[] { ' ', '\t', ',' }, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Distinct()
            .Take(6)
            .ToArray();

        IQueryable<IssuedDocumentDetail> baseQuery = _context.IssuedDocumentDetails
            .AsNoTracking()
            .IgnoreQueryFilters()
            .Include(d => d.Applicant)
                .ThenInclude(a => a!.ApplicantDetail)
            .Include(d => d.Applicant)
                .ThenInclude(a => a!.CompanyDetail)
            .Include(d => d.Applicant)
                .ThenInclude(a => a!.Service)
                    .ThenInclude(s => s!.ServiceCategory)
            .Include(d => d.Applicant)
                .ThenInclude(a => a!.ServiceVariant)
            .Include(d => d.Application)
                .ThenInclude(a => a!.Tenant)
                    .ThenInclude(t => t!.Region)
            .Include(d => d.Application)
                .ThenInclude(a => a!.Region)
            .Include(d => d.Application)
                .ThenInclude(a => a!.User)
                    .ThenInclude(u => u!.CompanyDetail)
            .Where(d => !d.IsDeleted && d.ApprovalStage == IssuanceApprovalStage.Released);

        if (!string.IsNullOrWhiteSpace(documentType))
        {
            var docTypeLower = documentType.Trim().ToLowerInvariant();
            baseQuery = baseQuery.Where(d => d.DocumentType != null && d.DocumentType.ToLower() == docTypeLower);
        }

        if (regionId.HasValue && regionId.Value != Guid.Empty)
        {
            var targetRegionId = regionId.Value;
            baseQuery = baseQuery.Where(d =>
                d.Application != null &&
                (d.Application.RegionId == targetRegionId ||
                 (d.Application.Tenant != null && d.Application.Tenant.RegionId == targetRegionId)));
        }

        if (!string.IsNullOrWhiteSpace(status))
        {
            var today = nowUtc.Date;
            if (string.Equals(status, "Cancelled", StringComparison.OrdinalIgnoreCase))
            {
                baseQuery = baseQuery.Where(d =>
                    d.Application != null &&
                    (d.Application.IsDeleted || d.Application.Status == ApplicationStatus.Returned));
            }
            else if (string.Equals(status, "Expired", StringComparison.OrdinalIgnoreCase))
            {
                baseQuery = baseQuery.Where(d =>
                    (d.Application == null || (!d.Application.IsDeleted && d.Application.Status != ApplicationStatus.Returned)) &&
                    d.ExpiryDate.HasValue &&
                    d.ExpiryDate.Value.Date < today);
            }
            else if (string.Equals(status, "Valid", StringComparison.OrdinalIgnoreCase))
            {
                baseQuery = baseQuery.Where(d =>
                    (d.Application == null || (!d.Application.IsDeleted && d.Application.Status != ApplicationStatus.Returned)) &&
                    (!d.ExpiryDate.HasValue || d.ExpiryDate.Value.Date >= today));
            }
        }

        if (tokens.Length <= 1)
        {
            baseQuery = baseQuery.Where(d =>
                (d.QrVerificationCode != null && (d.QrVerificationCode.ToLower().Contains(lowered) || d.QrVerificationCode.ToLower().Contains(strippedPrefix))) ||
                (d.LicenseNumber != null && (d.LicenseNumber.ToLower().Contains(lowered) || d.LicenseNumber.ToLower().Contains(strippedPrefix))) ||
                (d.FormNumber != null && (d.FormNumber.ToLower().Contains(lowered) || d.FormNumber.ToLower().Contains(strippedPrefix))) ||
                (d.CallSign != null && d.CallSign.ToLower().Contains(lowered)) ||
                (d.OfficialReceiptNumber != null && d.OfficialReceiptNumber.ToLower().Contains(lowered)) ||
                (d.Applicant != null && d.Applicant.Service != null && (
                    (d.Applicant.Service.Name != null && d.Applicant.Service.Name.ToLower().Contains(lowered)) ||
                    (d.Applicant.Service.Code != null && d.Applicant.Service.Code.ToLower().Contains(lowered)))) ||
                (d.Application != null && d.Application.ReferenceNumber != null && d.Application.ReferenceNumber.ToLower().Contains(lowered)) ||
                (d.Application != null && d.Application.ApplicationNumber != null && d.Application.ApplicationNumber.ToLower().Contains(lowered)) ||
                (d.Applicant != null && d.Applicant.CompanyDetail != null && d.Applicant.CompanyDetail.Name != null && d.Applicant.CompanyDetail.Name.ToLower().Contains(lowered)) ||
                (d.Applicant != null && d.Applicant.ApplicantDetail != null && (
                    (d.Applicant.ApplicantDetail.FirstName != null && d.Applicant.ApplicantDetail.FirstName.ToLower().Contains(lowered)) ||
                    (d.Applicant.ApplicantDetail.MiddleName != null && d.Applicant.ApplicantDetail.MiddleName.ToLower().Contains(lowered)) ||
                    (d.Applicant.ApplicantDetail.LastName != null && d.Applicant.ApplicantDetail.LastName.ToLower().Contains(lowered)))) ||
                (d.Application != null && d.Application.User != null && (
                    (d.Application.User.FirstName != null && d.Application.User.FirstName.ToLower().Contains(lowered)) ||
                    (d.Application.User.LastName != null && d.Application.User.LastName.ToLower().Contains(lowered)) ||
                    (d.Application.User.CompanyDetail != null && d.Application.User.CompanyDetail.Name != null && d.Application.User.CompanyDetail.Name.ToLower().Contains(lowered)))));
        }
        else
        {
            foreach (var token in tokens)
            {
                var t = token;
                baseQuery = baseQuery.Where(d =>
                    (d.QrVerificationCode != null && d.QrVerificationCode.ToLower().Contains(t)) ||
                    (d.LicenseNumber != null && d.LicenseNumber.ToLower().Contains(t)) ||
                    (d.FormNumber != null && d.FormNumber.ToLower().Contains(t)) ||
                    (d.CallSign != null && d.CallSign.ToLower().Contains(t)) ||
                    (d.OfficialReceiptNumber != null && d.OfficialReceiptNumber.ToLower().Contains(t)) ||
                    (d.Applicant != null && d.Applicant.Service != null && (
                        (d.Applicant.Service.Name != null && d.Applicant.Service.Name.ToLower().Contains(t)) ||
                        (d.Applicant.Service.Code != null && d.Applicant.Service.Code.ToLower().Contains(t)))) ||
                    (d.Application != null && d.Application.ReferenceNumber != null && d.Application.ReferenceNumber.ToLower().Contains(t)) ||
                    (d.Application != null && d.Application.ApplicationNumber != null && d.Application.ApplicationNumber.ToLower().Contains(t)) ||
                    (d.Applicant != null && d.Applicant.CompanyDetail != null && d.Applicant.CompanyDetail.Name != null && d.Applicant.CompanyDetail.Name.ToLower().Contains(t)) ||
                    (d.Applicant != null && d.Applicant.ApplicantDetail != null && (
                        (d.Applicant.ApplicantDetail.FirstName != null && d.Applicant.ApplicantDetail.FirstName.ToLower().Contains(t)) ||
                        (d.Applicant.ApplicantDetail.MiddleName != null && d.Applicant.ApplicantDetail.MiddleName.ToLower().Contains(t)) ||
                        (d.Applicant.ApplicantDetail.LastName != null && d.Applicant.ApplicantDetail.LastName.ToLower().Contains(t)))) ||
                    (d.Application != null && d.Application.User != null && (
                        (d.Application.User.FirstName != null && d.Application.User.FirstName.ToLower().Contains(t)) ||
                        (d.Application.User.LastName != null && d.Application.User.LastName.ToLower().Contains(t)) ||
                        (d.Application.User.CompanyDetail != null && d.Application.User.CompanyDetail.Name != null && d.Application.User.CompanyDetail.Name.ToLower().Contains(t)))));
            }
        }

        var totalCount = await baseQuery.CountAsync(cancellationToken);
        var safePage = Math.Max(1, page);
        var safePageSize = Math.Clamp(pageSize, 1, 50);

        var matchedDocs = await baseQuery
            .OrderByDescending(d =>
                (d.QrVerificationCode != null && (d.QrVerificationCode.ToLower() == lowered || d.QrVerificationCode.ToLower() == strippedPrefix)) ||
                (d.LicenseNumber != null && (d.LicenseNumber.ToLower() == lowered || d.LicenseNumber.ToLower() == strippedPrefix)) ||
                (d.FormNumber != null && (d.FormNumber.ToLower() == lowered || d.FormNumber.ToLower() == strippedPrefix)) ||
                (d.CallSign != null && d.CallSign.ToLower() == lowered))
            .ThenByDescending(d => d.IssueDate)
            .ThenByDescending(d => d.CreatedAt)
            .Skip((safePage - 1) * safePageSize)
            .Take(safePageSize)
            .ToListAsync(cancellationToken);

        // Batch-load direct predecessor (RenewedFromApplicationId) and successor (Renewals) issued documents for lineage display
        var appIds = matchedDocs
            .Select(d => d.ApplicationId)
            .Where(id => id != Guid.Empty)
            .Distinct()
            .ToList();
        var parentAppIds = matchedDocs
            .Select(d => d.Application?.RenewedFromApplicationId)
            .Where(id => id.HasValue && id.Value != Guid.Empty)
            .Select(id => id!.Value)
            .Distinct()
            .ToList();

        var lineageDocsByAppId = new Dictionary<Guid, List<IssuedDocumentDetail>>();
        var renewalChildrenByParentId = new Dictionary<Guid, List<IssuedDocumentDetail>>();

        if (appIds.Count > 0)
        {
            var relatedDocs = await _context.IssuedDocumentDetails
                .AsNoTracking()
                .IgnoreQueryFilters()
                .Include(d => d.Application)
                    .ThenInclude(a => a!.Tenant)
                        .ThenInclude(t => t!.Region)
                .Include(d => d.Application)
                    .ThenInclude(a => a!.Region)
                .Where(d => !d.IsDeleted &&
                    d.ApprovalStage == IssuanceApprovalStage.Released &&
                    d.Application != null &&
                    (parentAppIds.Contains(d.ApplicationId) ||
                     (d.Application.RenewedFromApplicationId.HasValue && appIds.Contains(d.Application.RenewedFromApplicationId.Value))))
                .OrderByDescending(d => d.IssueDate)
                .ToListAsync(cancellationToken);

            foreach (var rel in relatedDocs)
            {
                if (!lineageDocsByAppId.TryGetValue(rel.ApplicationId, out var list))
                {
                    list = new List<IssuedDocumentDetail>();
                    lineageDocsByAppId[rel.ApplicationId] = list;
                }
                list.Add(rel);

                if (rel.Application?.RenewedFromApplicationId is Guid parentId && parentId != Guid.Empty)
                {
                    if (!renewalChildrenByParentId.TryGetValue(parentId, out var childList))
                    {
                        childList = new List<IssuedDocumentDetail>();
                        renewalChildrenByParentId[parentId] = childList;
                    }
                    childList.Add(rel);
                }
            }
        }

        var items = new List<InternalLicenseVerificationItemDto>(matchedDocs.Count);
        foreach (var doc in matchedDocs)
        {
            var (authStatus, isValid, statusMessage) = EvaluateIssuedDocumentStatus(doc, nowUtc);
            var issuingTenantId = doc.Application?.TenantId ?? Guid.Empty;
            var issuingRegion = doc.Application?.Region ?? doc.Application?.Tenant?.Region;
            var issuingOffice = ResolveIssuingOffice(doc.Application);
            var issuingRegionName = !string.IsNullOrWhiteSpace(issuingRegion?.Name)
                ? issuingRegion.Name.Trim()
                : issuingOffice;
            var isCrossRegion = callerTenantId.HasValue &&
                                callerTenantId.Value != Guid.Empty &&
                                issuingTenantId != Guid.Empty &&
                                issuingTenantId != callerTenantId.Value;

            var applicantType = doc.Applicant?.ApplicantType == ApplicantType.Company ||
                                !string.IsNullOrWhiteSpace(doc.Applicant?.CompanyDetail?.Name)
                ? "Company"
                : "Individual";

            var daysUntilExpiry = doc.ExpiryDate.HasValue
                ? (int)(doc.ExpiryDate.Value.Date - nowUtc.Date).TotalDays
                : (int?)null;

            var chain = new List<IssuedDocumentLineageItemDto>();
            if (doc.Application?.RenewedFromApplicationId is Guid prevAppId &&
                prevAppId != Guid.Empty &&
                lineageDocsByAppId.TryGetValue(prevAppId, out var prevDocs))
            {
                foreach (var prev in prevDocs.Take(3))
                {
                    var (prevStatus, _, _) = EvaluateIssuedDocumentStatus(prev, nowUtc);
                    chain.Add(new IssuedDocumentLineageItemDto
                    {
                        IssuedDocumentId = prev.Id,
                        ApplicationId = prev.ApplicationId,
                        Relationship = "Previous",
                        DocumentType = prev.DocumentType,
                        FormNumber = prev.FormNumber,
                        LicenseNumber = prev.LicenseNumber,
                        IssuingOffice = ResolveIssuingOffice(prev.Application),
                        IssuingRegionName = prev.Application?.Region?.Name ?? prev.Application?.Tenant?.Region?.Name,
                        IssueDate = prev.IssueDate,
                        ExpiryDate = prev.ExpiryDate,
                        AuthenticityStatus = prevStatus
                    });
                }
            }

            if (renewalChildrenByParentId.TryGetValue(doc.ApplicationId, out var childDocs))
            {
                foreach (var next in childDocs.Take(3))
                {
                    var (nextStatus, _, _) = EvaluateIssuedDocumentStatus(next, nowUtc);
                    chain.Add(new IssuedDocumentLineageItemDto
                    {
                        IssuedDocumentId = next.Id,
                        ApplicationId = next.ApplicationId,
                        Relationship = "RenewedBy",
                        DocumentType = next.DocumentType,
                        FormNumber = next.FormNumber,
                        LicenseNumber = next.LicenseNumber,
                        IssuingOffice = ResolveIssuingOffice(next.Application),
                        IssuingRegionName = next.Application?.Region?.Name ?? next.Application?.Tenant?.Region?.Name,
                        IssueDate = next.IssueDate,
                        ExpiryDate = next.ExpiryDate,
                        AuthenticityStatus = nextStatus
                    });
                }
            }

            var serviceName = doc.Applicant?.Service?.Name;
            var serviceCode = doc.Applicant?.Service?.Code;
            var serviceCategory = doc.Applicant?.Service?.ServiceCategory?.Name ?? doc.Applicant?.Service?.Group;
            var variantName = doc.Applicant?.ServiceVariant?.Description ?? doc.Applicant?.ServiceVariant?.Type.ToString();

            var issuanceProfile = doc.Applicant?.Service != null
                ? IssuedDocumentTypeHelper.ResolveProfile(serviceCode, serviceName, serviceCategory, variantName)
                : IssuedDocumentTypeHelper.ResolveProfile(null, doc.DocumentType, serviceCategory, variantName);

            var canonicalDocType = !string.IsNullOrWhiteSpace(doc.DocumentType) &&
                                   !string.Equals(doc.DocumentType.Trim(), "Certificate", StringComparison.OrdinalIgnoreCase)
                ? doc.DocumentType.Trim()
                : (!string.IsNullOrWhiteSpace(issuanceProfile.CanonicalDocumentType)
                    ? issuanceProfile.CanonicalDocumentType
                    : (!string.IsNullOrWhiteSpace(doc.DocumentType) ? doc.DocumentType.Trim() : "Official NTC Document"));

            var primaryNumberLabel = ResolvePrimaryNumberLabel(canonicalDocType, !string.IsNullOrWhiteSpace(doc.LicenseNumber));

            items.Add(new InternalLicenseVerificationItemDto
            {
                IssuedDocumentId = doc.Id,
                ApplicationId = doc.ApplicationId,
                AuthenticityStatus = authStatus,
                IsValid = isValid,
                StatusMessage = statusMessage,
                DocumentType = canonicalDocType,
                PrimaryNumberLabel = primaryNumberLabel,
                ServiceName = serviceName,
                ServiceCode = serviceCode,
                ServiceCategory = serviceCategory,
                ServiceVariantName = variantName,
                FormNumber = doc.FormNumber,
                LicenseNumber = doc.LicenseNumber,
                CallSign = doc.CallSign,
                StationClass = doc.StationClass,
                FrequencyBand = doc.FrequencyBand,
                GranteeName = ResolveGranteeName(doc),
                ApplicantType = applicantType,
                IssuingTenantId = issuingTenantId,
                IssuingRegionId = issuingRegion?.Id ?? doc.Application?.RegionId,
                IssuingRegionName = issuingRegionName,
                IssuingRegionCode = issuingRegion?.Code,
                IssuingOffice = issuingOffice,
                IsCrossRegion = isCrossRegion,
                IssueDate = doc.IssueDate,
                ExpiryDate = doc.ExpiryDate,
                DaysUntilExpiry = daysUntilExpiry,
                OfficialReceiptNumber = doc.OfficialReceiptNumber,
                QrVerificationCode = doc.QrVerificationCode,
                IssuedByStaffName = string.IsNullOrWhiteSpace(doc.IssuedByStaffName) ? null : doc.IssuedByStaffName.Trim(),
                OriginalEvaluatorName = string.IsNullOrWhiteSpace(doc.OriginalEvaluatorName) ? null : doc.OriginalEvaluatorName.Trim(),
                ApplicationReferenceNumber = doc.Application?.ReferenceNumber ?? doc.Application?.ApplicationNumber,
                RenewalChain = chain
            });
        }

        var totalPages = totalCount == 0
            ? 1
            : (int)Math.Ceiling(totalCount / (double)safePageSize);

        return new InternalLicenseVerificationSearchResultDto
        {
            Query = trimmed,
            DetectedQrCode = detectedQrCode,
            TotalCount = totalCount,
            Page = safePage,
            PageSize = safePageSize,
            TotalPages = totalPages,
            HasPreviousPage = safePage > 1,
            HasNextPage = safePage < totalPages,
            VerifiedAtUtc = nowUtc,
            Items = items
        };
    }

    private static string ResolvePrimaryNumberLabel(string canonicalDocType, bool hasLicenseNumber)
    {
        var lower = (canonicalDocType ?? string.Empty).Trim().ToLowerInvariant();
        if (lower.Contains("admission")) return "Admission Slip No.";
        if (lower.Contains("accreditation")) return "Accreditation No.";
        if (lower.Contains("permit")) return "Permit No.";
        if (lower.Contains("certificate")) return "Certificate No.";
        if (lower.Contains("license")) return hasLicenseNumber ? "License No." : "Form / License No.";
        return hasLicenseNumber ? "License / Control No." : "Control No.";
    }

    private static (string Status, bool IsValid, string StatusMessage) EvaluateIssuedDocumentStatus(
        IssuedDocumentDetail doc,
        DateTime nowUtc)
    {
        bool isExpired = doc.ExpiryDate.HasValue && doc.ExpiryDate.Value.Date < nowUtc.Date;
        bool isReturnedApp = doc.Application?.IsDeleted == true ||
                             doc.Application?.Status == ApplicationStatus.Returned;

        if (isReturnedApp)
        {
            return (
                "Cancelled",
                false,
                "This NTC document is no longer active because the underlying record was returned or withdrawn.");
        }

        if (isExpired)
        {
            return (
                "Expired",
                false,
                $"This official NTC {doc.DocumentType} expired on {doc.ExpiryDate!.Value:MMMM dd, yyyy}.");
        }

        return (
            "Valid",
            true,
            $"Authentic and active NTC {doc.DocumentType} verified against official records.");
    }

    private async Task<DocumentVerificationDto?> FindIssuedDocumentAsync(
        string code,
        CancellationToken cancellationToken)
    {
        var stripped = code.StartsWith("NTC-VERIFY-", StringComparison.OrdinalIgnoreCase)
            ? code["NTC-VERIFY-".Length..].Trim()
            : code;

        var lowered = code.ToLowerInvariant();
        var loweredStripped = stripped.ToLowerInvariant();

        var doc = await _context.IssuedDocumentDetails
            .AsNoTracking()
            .IgnoreQueryFilters()
            .Include(d => d.Applicant)
                .ThenInclude(a => a!.ApplicantDetail)
            .Include(d => d.Applicant)
                .ThenInclude(a => a!.CompanyDetail)
            .Include(d => d.Application)
                .ThenInclude(a => a!.Tenant)
            .Include(d => d.Application)
                .ThenInclude(a => a!.Region)
            .Include(d => d.Application)
                .ThenInclude(a => a!.User)
                    .ThenInclude(u => u!.CompanyDetail)
            .Where(d => !d.IsDeleted &&
                ((d.QrVerificationCode != null && d.QrVerificationCode.ToLower() == lowered) ||
                 (d.LicenseNumber != null && (d.LicenseNumber.ToLower() == lowered || d.LicenseNumber.ToLower() == loweredStripped)) ||
                 (d.FormNumber != null && (d.FormNumber.ToLower() == lowered || d.FormNumber.ToLower() == loweredStripped))))
            .OrderByDescending(d => d.IssueDate)
            .FirstOrDefaultAsync(cancellationToken);

        if (doc == null)
        {
            return null;
        }

        var nowUtc = DateTime.UtcNow;
        bool isExpired = doc.ExpiryDate.HasValue && doc.ExpiryDate.Value.Date < nowUtc.Date;
        bool isReturnedApp = doc.Application?.IsDeleted == true ||
                             doc.Application?.Status == ApplicationStatus.Returned;

        string status;
        bool isValid;
        string statusMessage;

        if (isReturnedApp)
        {
            status = "Cancelled";
            isValid = false;
            statusMessage = "This NTC document is no longer active because the underlying record was returned or withdrawn.";
        }
        else if (isExpired)
        {
            status = "Expired";
            isValid = false;
            statusMessage = $"This official NTC {doc.DocumentType} expired on {doc.ExpiryDate!.Value:MMMM dd, yyyy}.";
        }
        else
        {
            status = "Valid";
            isValid = true;
            statusMessage = $"Authentic and active NTC {doc.DocumentType} verified against official records.";
        }

        var granteeName = ResolveGranteeName(doc);
        var issuingOffice = ResolveIssuingOffice(doc.Application);

        return new DocumentVerificationDto
        {
            IsValid = isValid,
            Status = status,
            StatusMessage = statusMessage,
            DocumentCategory = "IssuedDocument",
            DocumentType = string.IsNullOrWhiteSpace(doc.DocumentType) ? "Official NTC Document" : doc.DocumentType,
            VerificationCode = doc.QrVerificationCode ?? code,
            ControlNumber = doc.FormNumber,
            LicenseNumber = doc.LicenseNumber,
            CallSign = doc.CallSign,
            StationClass = doc.StationClass,
            GranteeName = granteeName,
            IssuingOffice = issuingOffice,
            IssueDate = doc.IssueDate,
            ExpiryDate = doc.ExpiryDate,
            OfficialReceiptNumber = doc.OfficialReceiptNumber,
            VerifiedAtUtc = nowUtc
        };
    }

    private async Task<DocumentVerificationDto?> FindOfficialReceiptAsync(
        string orNumber,
        string displayCode,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(orNumber)) return null;
        var lowered = orNumber.Trim().ToLowerInvariant();

        var receipt = await _context.OfficialReceipts
            .AsNoTracking()
            .IgnoreQueryFilters()
            .Include(r => r.Tenant)
            .Where(r => !r.IsDeleted && r.OfficialReceiptNumber.ToLower() == lowered)
            .OrderByDescending(r => r.IssuedAt)
            .FirstOrDefaultAsync(cancellationToken);

        if (receipt == null) return null;

        bool isCancelled = receipt.Status == ReceiptStatus.Cancelled;
        return new DocumentVerificationDto
        {
            IsValid = !isCancelled,
            Status = isCancelled ? "Cancelled" : "Valid",
            StatusMessage = isCancelled
                ? "This Official Receipt has been CANCELLED / VOIDED in NTC cashier records."
                : "Authentic NTC Official Receipt (Accountable Form No. 51) verified against treasury records.",
            DocumentCategory = "OfficialReceipt",
            DocumentType = "Official Receipt (AF-51)",
            VerificationCode = displayCode,
            ControlNumber = receipt.OfficialReceiptNumber,
            OfficialReceiptNumber = receipt.OfficialReceiptNumber,
            GranteeName = receipt.PayorName,
            IssuingOffice = receipt.Tenant?.Name ?? "National Telecommunications Commission",
            IssueDate = receipt.IssuedAt,
            Amount = receipt.Amount,
            VerifiedAtUtc = DateTime.UtcNow
        };
    }

    private async Task<DocumentVerificationDto?> FindSoaAsync(
        string soaNumber,
        string displayCode,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(soaNumber)) return null;
        var lowered = soaNumber.Trim().ToLowerInvariant();

        var soa = await _context.StatementsOfAccount
            .AsNoTracking()
            .IgnoreQueryFilters()
            .Include(s => s.Application)
                .ThenInclude(a => a.Tenant)
            .Include(s => s.Application)
                .ThenInclude(a => a.Region)
            .Where(s => !s.IsDeleted && s.SoaNumber.ToLower() == lowered)
            .OrderByDescending(s => s.CreatedAt)
            .FirstOrDefaultAsync(cancellationToken);

        if (soa == null) return null;

        bool isReturned = soa.Status == SoaStatus.Returned;
        return new DocumentVerificationDto
        {
            IsValid = !isReturned,
            Status = isReturned ? "Cancelled" : "Valid",
            StatusMessage = isReturned
                ? "This Statement of Account has been returned or superseded."
                : "Authentic NTC Statement of Account verified against billing records.",
            DocumentCategory = "StatementOfAccount",
            DocumentType = "Statement of Account (SOA)",
            VerificationCode = displayCode,
            ControlNumber = soa.SoaNumber,
            GranteeName = soa.IssuedToName,
            IssuingOffice = ResolveIssuingOffice(soa.Application),
            IssueDate = soa.ApprovedAt ?? soa.CreatedAt,
            ExpiryDate = soa.DueDate,
            Amount = soa.TotalAmount,
            VerifiedAtUtc = DateTime.UtcNow
        };
    }

    private async Task<DocumentVerificationDto?> FindOpAsync(
        string opNumber,
        string displayCode,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(opNumber)) return null;
        var lowered = opNumber.Trim().ToLowerInvariant();

        var op = await _context.OrdersOfPayment
            .AsNoTracking()
            .IgnoreQueryFilters()
            .Include(o => o.StatementOfAccount)
            .Include(o => o.Application)
                .ThenInclude(a => a.Tenant)
            .Include(o => o.Application)
                .ThenInclude(a => a.Region)
            .Where(o => !o.IsDeleted && o.OpNumber.ToLower() == lowered)
            .OrderByDescending(o => o.CreatedAt)
            .FirstOrDefaultAsync(cancellationToken);

        if (op == null) return null;

        bool isReturned = op.Status == OpStatus.Returned;
        bool isPaid = op.Status == OpStatus.Paid;

        var status = isReturned ? "Cancelled" : (isPaid ? "Valid" : "Pending");
        var message = isReturned
            ? "This Order of Payment has been returned or superseded."
            : (isPaid
                ? "Authentic NTC Order of Payment verified as PAID."
                : "Authentic NTC Order of Payment verified (Awaiting Cashier Payment).");

        return new DocumentVerificationDto
        {
            IsValid = !isReturned,
            Status = status,
            StatusMessage = message,
            DocumentCategory = "OrderOfPayment",
            DocumentType = "Order of Payment (OP)",
            VerificationCode = displayCode,
            ControlNumber = op.OpNumber,
            OfficialReceiptNumber = op.OfficialReceiptNumber,
            GranteeName = op.StatementOfAccount?.IssuedToName,
            IssuingOffice = ResolveIssuingOffice(op.Application),
            IssueDate = op.CreatedAt,
            Amount = op.AmountDue,
            VerifiedAtUtc = DateTime.UtcNow
        };
    }

    private static string ResolveGranteeName(IssuedDocumentDetail doc)
    {
        if (!string.IsNullOrWhiteSpace(doc.Applicant?.CompanyDetail?.Name))
        {
            return doc.Applicant.CompanyDetail.Name.Trim();
        }

        if (doc.Applicant?.ApplicantDetail != null)
        {
            var detail = doc.Applicant.ApplicantDetail;
            var fullName = string.Join(" ", new[] { detail.FirstName, detail.MiddleName, detail.LastName, detail.Suffix }
                .Where(s => !string.IsNullOrWhiteSpace(s))
                .Select(s => s!.Trim()));
            if (!string.IsNullOrWhiteSpace(fullName))
            {
                return fullName;
            }
        }

        if (!string.IsNullOrWhiteSpace(doc.Application?.User?.CompanyDetail?.Name))
        {
            return doc.Application.User.CompanyDetail.Name.Trim();
        }

        if (doc.Application?.User != null)
        {
            var userFull = $"{doc.Application.User.FirstName} {doc.Application.User.LastName}".Trim();
            if (!string.IsNullOrWhiteSpace(userFull))
            {
                return userFull;
            }
        }

        return "Registered Grantee";
    }

    private static string ResolveIssuingOffice(Domain.Entities.Application? app)
    {
        if (!string.IsNullOrWhiteSpace(app?.Office))
        {
            return app.Office.Trim();
        }

        if (!string.IsNullOrWhiteSpace(app?.Tenant?.Name))
        {
            return app.Tenant.Name.Trim();
        }

        if (!string.IsNullOrWhiteSpace(app?.Region?.Name))
        {
            return $"NTC {app.Region.Name.Trim()}";
        }

        return "National Telecommunications Commission";
    }
}
