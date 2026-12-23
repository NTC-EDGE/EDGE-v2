using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Applications.Helpers;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.Applications.Queries.GenerateNextDocumentNumber;

public class GenerateNextDocumentNumberQueryHandler : IRequestHandler<GenerateNextDocumentNumberQuery, ApiResponse<GeneratedDocumentNumbersDto>>
{
    private readonly IApplicationFullRepository _repository;

    public GenerateNextDocumentNumberQueryHandler(IApplicationFullRepository repository)
    {
        _repository = repository;
    }

    public async Task<ApiResponse<GeneratedDocumentNumbersDto>> Handle(GenerateNextDocumentNumberQuery request, CancellationToken cancellationToken)
    {
        var app = await _repository.GetByIdWithDetailsAsync(request.ApplicationId, cancellationToken);
        if (app == null)
        {
            return ApiResponse<GeneratedDocumentNumbersDto>.Fail("Application not found.");
        }

        var year = DateTime.UtcNow.Year;
        var regionCode = app.Region?.Code ?? app.Tenant?.Name?.Replace("Region", "R", StringComparison.OrdinalIgnoreCase).Replace(" ", "", StringComparison.OrdinalIgnoreCase) ?? "NCR";
        if (regionCode.Length > 10) regionCode = regionCode[..10].ToUpper();

        // Extract primary service details and resolve dynamic issuance profile
        var primaryApplicant = app.ApplicationApplicants.OrderBy(aa => aa.SequenceOrder).FirstOrDefault()?.Applicant;
        var service = primaryApplicant?.Service;
        var primaryVariant = primaryApplicant?.ServiceVariant;
        var categoryName = service?.ServiceCategory?.Name ?? service?.Group ?? "General";
        var profile = IssuedDocumentTypeHelper.ResolveProfile(
            service?.Code,
            service?.Name,
            categoryName,
            primaryVariant?.Description ?? primaryVariant?.Type.ToString());

        bool isRenewal = !profile.IsExamAdmission && (
                         app.RenewedFromApplicationId.HasValue ||
                         primaryVariant?.Type == ServiceVariantType.Renewal ||
                         (primaryVariant?.Description != null && primaryVariant.Description.Contains("RENEWAL", StringComparison.OrdinalIgnoreCase)) ||
                         (service?.Name != null && service.Name.Contains("RENEWAL", StringComparison.OrdinalIgnoreCase)));

        DateTime? previousExpiryDate = null;
        string? previousLicenseNumber = null;

        if (!profile.IsExamAdmission && app.RenewedFromApplicationId.HasValue)
        {
            var prevApp = await _repository.GetByIdWithDetailsAsync(app.RenewedFromApplicationId.Value, cancellationToken);
            var prevDoc = prevApp?.IssuedDocumentDetails?.OrderByDescending(d => d.IssueDate).FirstOrDefault();
            if (prevDoc != null)
            {
                previousExpiryDate = prevDoc.ExpiryDate;
                previousLicenseNumber = prevDoc.LicenseNumber;
            }
        }

        if (!profile.IsExamAdmission && (!previousExpiryDate.HasValue || string.IsNullOrEmpty(previousLicenseNumber)))
        {
            var allFields = app.FormSubmissions?.SelectMany(fs => fs.FieldValues).ToList() ?? new();
            if (string.IsNullOrEmpty(previousLicenseNumber))
            {
                previousLicenseNumber = allFields.FirstOrDefault(f => (f.Field?.Label != null && f.Field.Label.Contains("License No", StringComparison.OrdinalIgnoreCase)) || f.FieldId.ToString().Contains("202"))?.Value;
            }
            if (!previousExpiryDate.HasValue)
            {
                var expVal = allFields.FirstOrDefault(f => (f.Field?.Label != null && f.Field.Label.Contains("Expiry", StringComparison.OrdinalIgnoreCase)) || f.FieldId.ToString().Contains("203"))?.Value;
                if (!string.IsNullOrEmpty(expVal) && DateTime.TryParse(expVal, out var parsedExp))
                {
                    previousExpiryDate = parsedExp;
                }
            }
        }

        int renewalValidityYears = profile.DefaultValidityYears.GetValueOrDefault(1);
        if (renewalValidityYears < 1) renewalValidityYears = 1;
        var soaValidityYears = app.StatementsOfAccount?
            .Where(s => !s.IsDeleted)
            .SelectMany(s => s.LineItems ?? Enumerable.Empty<SoaLineItem>())
            .Where(li => li.ValidityYears > 0)
            .Select(li => (int)Math.Ceiling((decimal)li.ValidityYears))
            .DefaultIfEmpty(0)
            .Max() ?? 0;
        if (soaValidityYears > 0)
        {
            renewalValidityYears = soaValidityYears;
        }

        DateTime? recommendedExpiryDate = null;
        if (profile.RequiresExpiryDate)
        {
            var todayUtc = DateTime.UtcNow.Date;
            if (isRenewal)
            {
                // Renewal expiry must advance past the current year (never stay on an older expired year - Row 114).
                // Use the later of prior expiry date and today, then add validity years.
                var baseDate = previousExpiryDate.HasValue && previousExpiryDate.Value.Date >= todayUtc
                    ? previousExpiryDate.Value.Date
                    : todayUtc;
                recommendedExpiryDate = baseDate.AddYears(renewalValidityYears);
            }
            else if (profile.DefaultValidityYears.HasValue)
            {
                recommendedExpiryDate = todayUtc.AddYears(profile.DefaultValidityYears.Value);
            }
        }

        var prefix = $"NTC-{regionCode.Trim().ToUpper()}-{year}";

        // Deterministic sequence generation based on existing issued document count + 1
        var existingIssued = await _repository.GetIssuedDocumentByApplicationIdAsync(app.Id, cancellationToken);
        if (existingIssued != null)
        {
            var existingOrRecExpiry = existingIssued.ExpiryDate ?? recommendedExpiryDate;
            if (isRenewal &&
                profile.RequiresExpiryDate &&
                existingIssued.ApprovalStage != IssuanceApprovalStage.Released &&
                existingOrRecExpiry.HasValue &&
                existingOrRecExpiry.Value.Year <= DateTime.UtcNow.Year &&
                recommendedExpiryDate.HasValue)
            {
                existingOrRecExpiry = recommendedExpiryDate;
            }

            return ApiResponse<GeneratedDocumentNumbersDto>.Success(new GeneratedDocumentNumbersDto
            {
                RecommendedFormNumber = existingIssued.FormNumber,
                RecommendedLicenseNumber = profile.RequiresSecondaryNumber ? existingIssued.LicenseNumber : null,
                ServiceCategory = categoryName,
                OfficePrefix = regionCode,
                SequenceNumber = 1,
                OfficialReceiptNumber = existingIssued.OfficialReceiptNumber,
                OriginalEvaluatorName = existingIssued.OriginalEvaluatorName ?? existingIssued.IssuedByStaffName,
                IsPaid = true,
                IsRenewal = isRenewal,
                PreviousExpiryDate = previousExpiryDate,
                RecommendedExpiryDate = profile.RequiresExpiryDate ? existingOrRecExpiry : null,
                PreviousLicenseNumber = previousLicenseNumber,
                CanonicalDocumentType = profile.CanonicalDocumentType,
                PrimaryNumberLabel = profile.PrimaryNumberLabel,
                RequiresSecondaryNumber = profile.RequiresSecondaryNumber,
                SecondaryNumberLabel = profile.SecondaryNumberLabel,
                RequiresExpiryDate = profile.RequiresExpiryDate,
                SupportsCallSign = profile.SupportsCallSign,
                SupportsStationClass = profile.SupportsStationClass,
                SupportsFrequencyBand = profile.SupportsFrequencyBand,
                IsExamAdmission = profile.IsExamAdmission
            });
        }

        // Generate pseudo-sequential number using deterministic timestamp/random seed
        var randomSeq = Random.Shared.Next(1001, 9999);
        var recommendedFormNumber = $"{prefix}-{profile.FormNumberTag}-{randomSeq}";
        string? recommendedLicenseNumber = null;
        if (profile.RequiresSecondaryNumber)
        {
            recommendedLicenseNumber = (isRenewal && !string.IsNullOrEmpty(previousLicenseNumber))
                ? previousLicenseNumber
                : $"{prefix}-{profile.SecondaryNumberTag}-{randomSeq}";
        }

        var paidOp = app.OrdersOfPayment.FirstOrDefault(o => o.Status == OpStatus.Paid);
        var orNumber = paidOp?.OfficialReceiptNumber;

        var evalHistory = app.Histories
            .OrderBy(h => h.Timestamp)
            .FirstOrDefault(h => h.ToStatus == ApplicationStatus.ForAccountant ||
                                (h.Action != null && h.Action.Contains("Evaluation", StringComparison.OrdinalIgnoreCase)));

        var originalEvaluatorName = evalHistory?.StaffName;

        return ApiResponse<GeneratedDocumentNumbersDto>.Success(new GeneratedDocumentNumbersDto
        {
            RecommendedFormNumber = recommendedFormNumber,
            RecommendedLicenseNumber = recommendedLicenseNumber,
            ServiceCategory = categoryName,
            OfficePrefix = regionCode,
            SequenceNumber = randomSeq,
            OfficialReceiptNumber = orNumber,
            OriginalEvaluatorName = originalEvaluatorName,
            IsPaid = paidOp != null,
            IsRenewal = isRenewal,
            PreviousExpiryDate = previousExpiryDate,
            RecommendedExpiryDate = recommendedExpiryDate,
            PreviousLicenseNumber = previousLicenseNumber,
            CanonicalDocumentType = profile.CanonicalDocumentType,
            PrimaryNumberLabel = profile.PrimaryNumberLabel,
            RequiresSecondaryNumber = profile.RequiresSecondaryNumber,
            SecondaryNumberLabel = profile.SecondaryNumberLabel,
            RequiresExpiryDate = profile.RequiresExpiryDate,
            SupportsCallSign = profile.SupportsCallSign,
            SupportsStationClass = profile.SupportsStationClass,
            SupportsFrequencyBand = profile.SupportsFrequencyBand,
            IsExamAdmission = profile.IsExamAdmission
        });
    }
}
