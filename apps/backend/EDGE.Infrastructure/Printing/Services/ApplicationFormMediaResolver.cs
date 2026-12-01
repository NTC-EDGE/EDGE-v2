using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Applications.Dtos;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Storage.Queries.GetFileDownload;
using EDGE.Domain.Entities;
using EDGE.Infrastructure.Printing.Models;
using EDGE.Infrastructure.Printing.Services.AcroForm;
using MediatR;
using SkiaSharp;

namespace EDGE.Infrastructure.Printing.Services;

/// <summary>
/// Resolves system-aware enrichment assets for official NTC application form PDFs:
/// - Applicant's submitted 1x1 / 2x2 ID picture from <see cref="Application.ApplicationRequirements"/> or file fields.
/// - Officer signatories (Cashier / Collecting Officer, Authorized Examination Officer) and their e-signatures.
/// - Applicant e-signature bytes from <see cref="ApplicantDetail.ESignature"/> or signature form fields.
/// </summary>
public static class ApplicationFormMediaResolver
{
    private static readonly HashSet<Guid> CanonicalPhotoRequirementIds = new()
    {
        Guid.Parse("70000000-0000-0000-0000-000000000003"), // ID_PICTURE_1X1 / PHOTO_1X1 / PHOTO_1X1_RECENT
        Guid.Parse("70000000-0000-0000-0000-000000000033"), // ID_PICTURE_FOR_ROC
    };

    private static readonly Regex StorageFileIdRegex = new(
        @"/api/v2/storage/files/([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})",
        RegexOptions.Compiled | RegexOptions.IgnoreCase);

    public static async Task<ApplicationFormPrintContext> BuildPrintContextAsync(
        EDGE.Domain.Entities.Application app,
        Guid? applicantId,
        IReadOnlyList<OfficialReceipt>? officialReceipts,
        RegionalSignatoriesDto? regionalSignatories,
        ReportSignatoriesDto? configuredSignatories,
        IUserRepository? userRepository,
        IMediator? mediator,
        CancellationToken cancellationToken = default)
    {
        var context = new ApplicationFormPrintContext
        {
            OfficialReceipts = officialReceipts,
            RegionalSignatories = regionalSignatories,
            ConfiguredSignatories = configuredSignatories
        };

        var applicant = ResolveApplicant(app, applicantId);

        // 1. Resolve Cashier / Collecting Officer user & e-signature
        string? rawCashierSignature = null;
        var activeReceipts = (officialReceipts ?? Array.Empty<OfficialReceipt>())
            .Where(r => r != null && !r.IsDeleted && r.Status != EDGE.Domain.Enums.ReceiptStatus.Cancelled)
            .OrderByDescending(r => r.IssuedAt)
            .ToList();

        var latestReceipt = activeReceipts.FirstOrDefault();
        if (latestReceipt?.IssuedByUser != null)
        {
            context.CashierUserName = FormatStaffName(latestReceipt.IssuedByUser);
            rawCashierSignature = latestReceipt.IssuedByUser.ESignature;
        }
        else if (latestReceipt?.IssuedByUserId is Guid issuedById && issuedById != Guid.Empty && userRepository != null)
        {
            var user = await TryGetUserAsync(userRepository, issuedById, cancellationToken);
            if (user != null)
            {
                context.CashierUserName = FormatStaffName(user);
                rawCashierSignature = user.ESignature;
            }
        }

        if (string.IsNullOrWhiteSpace(context.CashierUserName))
        {
            var paidOp = (app.OrdersOfPayment ?? Enumerable.Empty<OrderOfPayment>())
                .Where(o => !o.IsDeleted && o.VerifiedByCashierId.HasValue && o.VerifiedByCashierId.Value != Guid.Empty)
                .OrderByDescending(o => o.PaidAt ?? o.CreatedAt)
                .FirstOrDefault();

            if (paidOp?.VerifiedByCashierId is Guid cashierId && userRepository != null)
            {
                var cashierUser = await TryGetUserAsync(userRepository, cashierId, cancellationToken);
                if (cashierUser != null)
                {
                    context.CashierUserName = FormatStaffName(cashierUser);
                    rawCashierSignature ??= cashierUser.ESignature;
                }
            }
        }

        if (string.IsNullOrWhiteSpace(rawCashierSignature))
        {
            rawCashierSignature = regionalSignatories?.CollectingOfficerSignature;
        }

        if (!string.IsNullOrWhiteSpace(rawCashierSignature))
        {
            context.CashierSignatureBytes = await ResolveImageBytesFromRawReferenceAsync(
                rawCashierSignature,
                mediator,
                maxEdgePx: 600,
                cancellationToken);
        }

        // 2. Resolve Authorized Examination Officer (used on NTC 1-01 Admission Slip)
        string? rawAuthorizedOfficerSignature = null;
        if (!string.IsNullOrWhiteSpace(configuredSignatories?.ExamProctorName))
        {
            context.AuthorizedOfficerName = configuredSignatories.ExamProctorName.Trim();
            rawAuthorizedOfficerSignature = regionalSignatories?.ExamProctorSignature;
        }
        else if (!string.IsNullOrWhiteSpace(regionalSignatories?.ExamProctorName))
        {
            context.AuthorizedOfficerName = regionalSignatories.ExamProctorName.Trim();
            rawAuthorizedOfficerSignature = regionalSignatories.ExamProctorSignature;
        }
        else
        {
            // Check if an internal Evaluator or Issuing Officer handled this application
            var officerHistory = (app.Histories ?? Enumerable.Empty<ApplicationHistory>())
                .Where(h => !string.IsNullOrWhiteSpace(h.StaffName) &&
                            (h.StaffRole == null || (!h.StaffRole.Contains("Applicant", StringComparison.OrdinalIgnoreCase) &&
                                                     !h.StaffRole.Contains("Client", StringComparison.OrdinalIgnoreCase) &&
                                                     !h.StaffRole.Contains("Cashier", StringComparison.OrdinalIgnoreCase))))
                .OrderByDescending(h => h.Timestamp)
                .FirstOrDefault(h =>
                    (h.StaffRole != null && (h.StaffRole.Contains("Proctor", StringComparison.OrdinalIgnoreCase) ||
                                             h.StaffRole.Contains("Evaluator", StringComparison.OrdinalIgnoreCase) ||
                                             h.StaffRole.Contains("Issuing", StringComparison.OrdinalIgnoreCase) ||
                                             h.StaffRole.Contains("Chief", StringComparison.OrdinalIgnoreCase))) ||
                    (h.Action != null && (h.Action.Contains("Approved", StringComparison.OrdinalIgnoreCase) ||
                                          h.Action.Contains("Evaluat", StringComparison.OrdinalIgnoreCase) ||
                                          h.Action.Contains("Issu", StringComparison.OrdinalIgnoreCase))));

            if (officerHistory != null)
            {
                context.AuthorizedOfficerName = officerHistory.StaffName!.Trim();
                if (officerHistory.PerformedByUserId is Guid officerUserId && officerUserId != Guid.Empty && userRepository != null)
                {
                    var officerUser = await TryGetUserAsync(userRepository, officerUserId, cancellationToken);
                    rawAuthorizedOfficerSignature = officerUser?.ESignature;
                }
            }
            else if (!string.IsNullOrWhiteSpace(configuredSignatories?.ChiefEodName))
            {
                context.AuthorizedOfficerName = configuredSignatories.ChiefEodName.Trim();
                rawAuthorizedOfficerSignature = regionalSignatories?.ChiefEodSignature;
            }
            else if (!string.IsNullOrWhiteSpace(regionalSignatories?.ChiefEodName))
            {
                context.AuthorizedOfficerName = regionalSignatories.ChiefEodName.Trim();
                rawAuthorizedOfficerSignature = regionalSignatories.ChiefEodSignature;
            }
            else if (!string.IsNullOrWhiteSpace(configuredSignatories?.RegionalDirectorName))
            {
                context.AuthorizedOfficerName = configuredSignatories.RegionalDirectorName.Trim();
                rawAuthorizedOfficerSignature = regionalSignatories?.RegionalDirectorSignature;
            }
            else if (!string.IsNullOrWhiteSpace(regionalSignatories?.RegionalDirectorName))
            {
                context.AuthorizedOfficerName = regionalSignatories.RegionalDirectorName.Trim();
                rawAuthorizedOfficerSignature = regionalSignatories.RegionalDirectorSignature;
            }
        }

        if (!string.IsNullOrWhiteSpace(rawAuthorizedOfficerSignature))
        {
            context.AuthorizedOfficerSignatureBytes = await ResolveImageBytesFromRawReferenceAsync(
                rawAuthorizedOfficerSignature,
                mediator,
                maxEdgePx: 600,
                cancellationToken);
        }

        // 3. Resolve Applicant's submitted 1x1 / 2x2 ID photo (needed for NTC 1-01 photo boxes)
        var photoFileId = FindApplicantPhotoFileId(app, applicant);
        if (photoFileId.HasValue && photoFileId.Value != Guid.Empty && mediator != null)
        {
            context.ApplicantPhotoBytes = await DownloadAndNormalizeRasterImageAsync(
                photoFileId.Value,
                mediator,
                maxEdgePx: 600,
                cancellationToken);
        }

        // 4. Resolve Applicant's raster e-signature (optional; skips typed:cursive:... text signatures cleanly)
        var rawApplicantSig = applicant?.ApplicantDetail?.ESignature
            ?? FindSignatureFieldValue(app, applicant);
        if (!string.IsNullOrWhiteSpace(rawApplicantSig))
        {
            context.ApplicantSignatureBytes = await ResolveImageBytesFromRawReferenceAsync(
                rawApplicantSig,
                mediator,
                maxEdgePx: 600,
                cancellationToken);
        }

        return context;
    }

    /// <summary>
    /// Locates the best matching submitted 1x1 / 2x2 ID picture <see cref="StoredFile"/> ID for the target applicant.
    /// </summary>
    public static Guid? FindApplicantPhotoFileId(EDGE.Domain.Entities.Application app, EDGE.Domain.Entities.Applicant? applicant)
    {
        var allReqs = (app.ApplicationRequirements ?? Enumerable.Empty<ApplicationRequirement>())
            .Where(ar => ar != null && !ar.IsDeleted)
            .ToList();

        // Scope to the specific applicant first when available; fall back to all application requirements
        var candidateSets = new List<List<ApplicationRequirement>>();
        if (applicant != null && applicant.Id != Guid.Empty)
        {
            var scoped = allReqs.Where(ar => ar.ApplicantId == applicant.Id).ToList();
            if (scoped.Count > 0) candidateSets.Add(scoped);
        }
        if (allReqs.Count > 0)
        {
            candidateSets.Add(allReqs);
        }

        foreach (var set in candidateSets)
        {
            // Priority 1: Canonical seeded 1x1 ID photo requirement IDs with an image attachment
            var canonicalMatch = set
                .Where(ar => CanonicalPhotoRequirementIds.Contains(ar.RequirementId) && HasImagePayload(ar))
                .OrderByDescending(ar => ar.LastModifiedAt ?? ar.CreatedAt)
                .FirstOrDefault();

            var canonicalId = ExtractStoredFileId(canonicalMatch);
            if (canonicalId.HasValue) return canonicalId;

            // Priority 2: Requirement Name / Description / StoredFile FileName matching ID photo keywords
            var keywordMatch = set
                .Where(ar => IsPhotoRequirement(ar) && HasImagePayload(ar))
                .OrderByDescending(ar => ar.LastModifiedAt ?? ar.CreatedAt)
                .FirstOrDefault();

            var keywordId = ExtractStoredFileId(keywordMatch);
            if (keywordId.HasValue) return keywordId;
        }

        // Priority 3: File-type FormFieldValue whose label indicates 1x1 / ID photo
        var fieldValues = CollectApplicantFieldValues(app, applicant);
        foreach (var fv in fieldValues)
        {
            if (fv == null || string.IsNullOrWhiteSpace(fv.Value)) continue;
            var label = $"{fv.CustomLabel} {fv.Field?.Label}".Trim();
            if (!IsPhotoTextMatch(label)) continue;

            var extracted = ExtractGuidFromReference(fv.Value);
            if (extracted.HasValue) return extracted;
        }

        return null;
    }

    public static bool IsPhotoRequirement(ApplicationRequirement? ar)
    {
        if (ar == null) return false;
        if (CanonicalPhotoRequirementIds.Contains(ar.RequirementId)) return true;

        var reqText = $"{ar.Requirement?.Name} {ar.Requirement?.Description}".Trim();
        var fileName = ar.StoredFile?.FileName ?? string.Empty;

        return IsPhotoTextMatch(reqText) || IsPhotoTextMatch(fileName);
    }

    private static bool IsPhotoTextMatch(string? text)
    {
        if (string.IsNullOrWhiteSpace(text)) return false;
        var lower = text.ToLowerInvariant();

        // Explicit 1x1 / 2x2 / ID picture phrases always win (even inside combined requirement descriptions)
        if (lower.Contains("1x1") ||
            lower.Contains("1 x 1") ||
            lower.Contains("1\"x1\"") ||
            lower.Contains("1\" x 1\"") ||
            lower.Contains("2x2") ||
            lower.Contains("2 x 2") ||
            lower.Contains("id picture") ||
            lower.Contains("id photo") ||
            lower.Contains("passport photo") ||
            lower.Contains("applicant photo") ||
            lower.Contains("examinee photo"))
        {
            return true;
        }

        // Reject "photocopy of ..." documents (very common in NTC requirements)
        if (lower.Contains("photocopy") ||
            lower.Contains("scanned copy") ||
            lower.Contains("receipt") ||
            lower.Contains("affidavit") ||
            lower.Contains("certificate") ||
            lower.Contains("license") ||
            lower.Contains("permit"))
        {
            return false;
        }

        return lower.Contains("photo") || lower.Contains("picture") || lower.Contains("portrait");
    }

    private static bool HasImagePayload(ApplicationRequirement ar)
    {
        if (ar.StoredFile != null)
        {
            var ct = (ar.StoredFile.ContentType ?? string.Empty).Trim().ToLowerInvariant();
            if (ct.StartsWith("image/", StringComparison.Ordinal)) return true;

            var ext = Path.GetExtension(ar.StoredFile.FileName ?? string.Empty).ToLowerInvariant();
            if (ext is ".jpg" or ".jpeg" or ".png" or ".webp" or ".bmp") return true;

            // Reject PDFs / Word docs explicitly
            if (ct == "application/pdf" || ext == ".pdf" || ext is ".doc" or ".docx") return false;
        }

        return ExtractStoredFileId(ar).HasValue;
    }

    private static Guid? ExtractStoredFileId(ApplicationRequirement? ar)
    {
        if (ar == null) return null;
        if (ar.StoredFileId.HasValue && ar.StoredFileId.Value != Guid.Empty) return ar.StoredFileId.Value;
        if (ar.StoredFile != null && ar.StoredFile.Id != Guid.Empty) return ar.StoredFile.Id;
        return ExtractGuidFromReference(ar.Url);
    }

    private static Guid? ExtractGuidFromReference(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var trimmed = raw.Trim();
        if (Guid.TryParse(trimmed, out var direct) && direct != Guid.Empty) return direct;

        var m = StorageFileIdRegex.Match(trimmed);
        if (m.Success && Guid.TryParse(m.Groups[1].Value, out var urlGuid) && urlGuid != Guid.Empty)
        {
            return urlGuid;
        }

        return null;
    }

    private static async Task<byte[]?> ResolveImageBytesFromRawReferenceAsync(
        string rawReference,
        IMediator? mediator,
        int maxEdgePx,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(rawReference)) return null;
        var trimmed = rawReference.Trim();

        // Typed cursive signatures (e.g. "typed:cursive:Juan Dela Cruz") are not raster images
        if (trimmed.StartsWith("typed:", StringComparison.OrdinalIgnoreCase))
        {
            return null;
        }

        var inlineBytes = SignatoryImageHelper.TryDecodeInlineSignatureBytes(trimmed);
        if (inlineBytes != null)
        {
            return NormalizeRasterImageBytes(inlineBytes, maxEdgePx);
        }

        var fileId = ExtractGuidFromReference(trimmed);
        if (fileId.HasValue && mediator != null)
        {
            return await DownloadAndNormalizeRasterImageAsync(fileId.Value, mediator, maxEdgePx, cancellationToken);
        }

        return null;
    }

    private static async Task<byte[]?> DownloadAndNormalizeRasterImageAsync(
        Guid fileId,
        IMediator mediator,
        int maxEdgePx,
        CancellationToken cancellationToken)
    {
        try
        {
            var res = await mediator.Send(new GetFileDownloadQuery(fileId, Guid.Empty), cancellationToken);
            if (!res.Succeeded || res.Data?.FileStream == null) return null;

            using var stream = res.Data.FileStream;
            using var ms = new MemoryStream();
            await stream.CopyToAsync(ms, cancellationToken);
            var rawBytes = ms.ToArray();
            return NormalizeRasterImageBytes(rawBytes, maxEdgePx);
        }
        catch
        {
            return null;
        }
    }

    /// <summary>
    /// Decodes raster images (JPEG, PNG, WebP, BMP) via SkiaSharp, honors EXIF orientation,
    /// downscales oversized images cleanly, and returns PNG bytes (preserving transparency for signatures)
    /// or valid JPEG/PNG bytes guaranteed to be readable by iText7.
    /// </summary>
    public static byte[]? NormalizeRasterImageBytes(byte[]? rawBytes, int maxEdgePx = 600)
    {
        if (rawBytes == null || rawBytes.Length < 8) return null;

        try
        {
            using var codec = SKCodec.Create(new MemoryStream(rawBytes));
            if (codec == null)
            {
                return SignatoryImageHelper.IsSupportedRasterImage(rawBytes) ? rawBytes : null;
            }

            var info = codec.Info;
            if (info.Width <= 0 || info.Height <= 0) return null;

            using var decoded = SKBitmap.Decode(codec);
            if (decoded == null || decoded.Width <= 0 || decoded.Height <= 0) return null;

            using var oriented = ApplyExifOrientation(decoded, codec.EncodedOrigin);

            bool needsResize = maxEdgePx > 0 && (oriented.Width > maxEdgePx || oriented.Height > maxEdgePx);
            if (!needsResize && codec.EncodedOrigin == SKEncodedOrigin.TopLeft && SignatoryImageHelper.IsSupportedRasterImage(rawBytes))
            {
                return rawBytes;
            }

            SKBitmap outputBitmap = oriented;
            SKBitmap? resized = null;
            try
            {
                if (needsResize)
                {
                    float scale = Math.Min((float)maxEdgePx / oriented.Width, (float)maxEdgePx / oriented.Height);
                    int targetW = Math.Max(1, (int)Math.Round(oriented.Width * scale));
                    int targetH = Math.Max(1, (int)Math.Round(oriented.Height * scale));
                    resized = oriented.Resize(new SKImageInfo(targetW, targetH, oriented.ColorType, oriented.AlphaType), SKFilterQuality.High);
                    if (resized != null) outputBitmap = resized;
                }

                using var img = SKImage.FromBitmap(outputBitmap);
                using var encoded = img.Encode(SKEncodedImageFormat.Png, 95);
                return encoded?.ToArray();
            }
            finally
            {
                resized?.Dispose();
            }
        }
        catch
        {
            return SignatoryImageHelper.IsSupportedRasterImage(rawBytes) ? rawBytes : null;
        }
    }

    private static SKBitmap ApplyExifOrientation(SKBitmap source, SKEncodedOrigin origin)
    {
        if (origin is SKEncodedOrigin.TopLeft or SKEncodedOrigin.Default)
        {
            return source.Copy();
        }

        bool swapDimensions = origin is SKEncodedOrigin.RightTop or SKEncodedOrigin.LeftBottom
            or SKEncodedOrigin.LeftTop or SKEncodedOrigin.RightBottom;
        int targetW = swapDimensions ? source.Height : source.Width;
        int targetH = swapDimensions ? source.Width : source.Height;

        var rotated = new SKBitmap(targetW, targetH, source.ColorType, source.AlphaType);
        using var canvas = new SKCanvas(rotated);
        switch (origin)
        {
            case SKEncodedOrigin.BottomRight:
                canvas.RotateDegrees(180, targetW / 2f, targetH / 2f);
                break;
            case SKEncodedOrigin.RightTop:
                canvas.Translate(targetW, 0);
                canvas.RotateDegrees(90);
                break;
            case SKEncodedOrigin.LeftBottom:
                canvas.Translate(0, targetH);
                canvas.RotateDegrees(270);
                break;
            case SKEncodedOrigin.TopRight:
                canvas.Scale(-1, 1, targetW / 2f, targetH / 2f);
                break;
            case SKEncodedOrigin.BottomLeft:
                canvas.Scale(1, -1, targetW / 2f, targetH / 2f);
                break;
        }
        canvas.DrawBitmap(source, 0, 0);
        return rotated;
    }

    private static string? FindSignatureFieldValue(EDGE.Domain.Entities.Application app, EDGE.Domain.Entities.Applicant? applicant)
    {
        var fieldValues = CollectApplicantFieldValues(app, applicant);
        foreach (var fv in fieldValues)
        {
            if (fv == null || string.IsNullOrWhiteSpace(fv.Value)) continue;
            var ft = (fv.Field?.FieldType ?? string.Empty).Trim().ToLowerInvariant();
            if (ft == "signature")
            {
                return fv.Value.Trim();
            }
        }
        return null;
    }

    private static List<FormFieldValue> CollectApplicantFieldValues(EDGE.Domain.Entities.Application app, EDGE.Domain.Entities.Applicant? applicant)
    {
        var list = new List<FormFieldValue>();
        if (applicant?.FormSubmission?.FieldValues != null)
        {
            list.AddRange(applicant.FormSubmission.FieldValues);
        }
        if (app.FormSubmissions != null)
        {
            var scoped = applicant != null && applicant.Id != Guid.Empty
                ? app.FormSubmissions.Where(fs => fs.ApplicantId == applicant.Id || fs.ApplicantId == Guid.Empty)
                : app.FormSubmissions;
            foreach (var fs in scoped)
            {
                if (fs?.FieldValues != null) list.AddRange(fs.FieldValues);
            }
        }
        return list;
    }

    private static EDGE.Domain.Entities.Applicant? ResolveApplicant(EDGE.Domain.Entities.Application app, Guid? applicantId)
    {
        var ordered = (app.ApplicationApplicants ?? Enumerable.Empty<ApplicationApplicant>())
            .OrderBy(aa => aa.SequenceOrder)
            .ToList();

        if (applicantId.HasValue && applicantId.Value != Guid.Empty)
        {
            var match = ordered.FirstOrDefault(aa => aa.ApplicantId == applicantId.Value || aa.Applicant?.Id == applicantId.Value);
            if (match?.Applicant != null) return match.Applicant;
        }

        return ordered.Select(aa => aa.Applicant).FirstOrDefault(a => a != null);
    }

    private static async Task<User?> TryGetUserAsync(IUserRepository userRepository, Guid userId, CancellationToken cancellationToken)
    {
        try
        {
            return await userRepository.GetByIdAsync(userId, cancellationToken);
        }
        catch
        {
            return null;
        }
    }

    private static string FormatStaffName(User u)
    {
        var middleInitial = !string.IsNullOrWhiteSpace(u.MiddleName) ? $" {u.MiddleName.Trim()[0]}." : "";
        var suffix = !string.IsNullOrWhiteSpace(u.Suffix) ? $" {u.Suffix.Trim()}" : "";
        return $"{u.FirstName?.Trim()}{middleInitial} {u.LastName?.Trim()}{suffix}".Trim();
    }
}
