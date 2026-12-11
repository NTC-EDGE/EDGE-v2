using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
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
