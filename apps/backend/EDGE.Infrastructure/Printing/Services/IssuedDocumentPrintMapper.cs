using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.Json;
using EDGE.Application.Applications.Common;
using EDGE.Application.Applications.Dtos;
using EDGE.Application.Applications.Helpers;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Entities;
using EDGE.Infrastructure.Printing.Models;
using EDGE.Infrastructure.Printing.Services.AcroForm;

namespace EDGE.Infrastructure.Printing.Services;

/// <summary>
/// Maps database IssuedDocumentDetail and Application entities
/// to a printable IssuedDocumentModel matching statutory NTC standards
/// across Exam, Accreditation, and Certificate categories.
/// </summary>
public static class IssuedDocumentPrintMapper
{
    public const string DefaultAdmissionSlipRemarks =
        "1. Examinees shall present this Admission Slip and any valid government issued ID with picture or School ID, for students. (No Admission Slip and ID, No Exam.)\n" +
        "2. Examinees who are late for more than 30 minutes shall not be allowed to take the examination.\n" +
        "3. Request for re-schedule of examination must be filed at least 1 week before the date of examination.\n" +
        "4. In case of suspension/cancellation of work in government offices due to force majeure, the scheduled regular examination shall be conducted on the next regular working day.";

    public static IssuedDocumentModel MapToPrintModel(
        IssuedDocumentDetail doc,
        EDGE.Domain.Entities.Application? app = null,
        RegionalSignatoriesDto? regionalSignatories = null,
        ReportSignatoriesDto? configuredSignatories = null,
        string? defaultServiceNotes = null)
    {
        var model = new IssuedDocumentModel();

        model.DocumentType = !string.IsNullOrWhiteSpace(doc.DocumentType) ? doc.DocumentType : "License";
        model.FormNumber = doc.FormNumber;
        model.LicenseNumber = doc.LicenseNumber ?? doc.FormNumber;
        model.ReferenceNumber = app?.ReferenceNumber ?? doc.FormNumber;
        model.ApplicationNumber = app?.ApplicationNumber ?? app?.ReferenceNumber;

        // 1. Resolve Applicant FIRST (scoped to doc.ApplicantId for bulk applications)
        var appApplicants = app?.ApplicationApplicants ?? Enumerable.Empty<ApplicationApplicant>();
        var isBulkApp = app != null && (app.SubmissionMode == Domain.Enums.SubmissionMode.Bulk || (app.ApplicationApplicants?.Count ?? 0) > 1);
        var applicant = doc.Applicant
            ?? (doc.ApplicantId.HasValue
                ? app?.ApplicationApplicants?.FirstOrDefault(aa => aa.ApplicantId == doc.ApplicantId.Value)?.Applicant
                : null)
            ?? app?.ApplicationApplicants?.OrderBy(aa => aa.SequenceOrder).Select(aa => aa.Applicant).FirstOrDefault();

        // 2. Resolve Service, Variant, and Category (preferring the target applicant's Service/Variant for bulk)
        var primaryService = applicant?.Service
            ?? appApplicants.Select(aa => aa?.Applicant?.Service).FirstOrDefault(s => s != null);
        var primaryVariant = applicant?.ServiceVariant
            ?? appApplicants.Select(aa => aa?.Applicant?.ServiceVariant).FirstOrDefault(v => v != null);
        var serviceName = primaryService?.Name ?? "Statutory Application";
        var serviceCode = primaryService?.Code ?? string.Empty;
        var categoryName = primaryService?.ServiceCategory?.Name ?? primaryService?.Group ?? string.Empty;

        var issuanceProfile = primaryService != null
            ? IssuedDocumentTypeHelper.ResolveProfile(
                serviceCode,
                serviceName,
                categoryName,
                primaryVariant?.Description ?? primaryVariant?.Type.ToString())
            : IssuedDocumentTypeHelper.ResolveProfile(null, doc.DocumentType, categoryName, null);

        model.DocumentType = issuanceProfile.CanonicalDocumentType;
        model.ServiceName = serviceName;
        model.ServiceCode = serviceCode;
        model.ServiceCategory = !string.IsNullOrWhiteSpace(categoryName) ? categoryName : "Telecommunications";

        var matchedSubmission = (app?.FormSubmissions ?? Enumerable.Empty<FormSubmission>())
            .FirstOrDefault(fs => applicant != null && fs.ApplicantId == applicant.Id)
            ?? applicant?.FormSubmission
            ?? (!isBulkApp ? app?.FormSubmissions?.FirstOrDefault() : null);

        var rawApplicantFieldValues = (app?.FormSubmissions ?? Enumerable.Empty<FormSubmission>())
            .Where(fs => applicant != null && fs.ApplicantId == applicant.Id)
            .SelectMany(fs => fs.FieldValues ?? Enumerable.Empty<FormFieldValue>())
            .ToList();

        if (rawApplicantFieldValues.Count == 0 && applicant?.FormSubmission?.FieldValues != null)
        {
            rawApplicantFieldValues = applicant.FormSubmission.FieldValues.ToList();
        }

        if (rawApplicantFieldValues.Count == 0 && !isBulkApp)
        {
            rawApplicantFieldValues = app?.FormSubmissions?.SelectMany(fs => fs.FieldValues ?? Enumerable.Empty<FormFieldValue>()).ToList() ?? new List<FormFieldValue>();
        }

        // Filter out values from hidden Form Builder conditional branches so Preview and Issued Accountable Form stay 1-to-1
        var applicantFieldValues = FormBuilderVisibilityAndOptionResolver.FilterActiveFieldValues(
            rawApplicantFieldValues,
            matchedSubmission?.Form,
            primaryVariant);

        var applicantPerson = applicant?.ApplicantDetail;
        var company = applicant?.CompanyDetail ?? (!isBulkApp ? app?.User?.CompanyDetail : null);

        var repNameFromFields = FindScalarFieldValue(applicantFieldValues, "authorized representative name", "representative name");
        var filingUserFullName = app?.User != null ? $"{app.User.FirstName} {app.User.LastName}".Trim() : null;

        var personNameFromDetail = applicantPerson != null
            ? string.Join(" ", new[] { applicantPerson.FirstName, applicantPerson.MiddleName, applicantPerson.LastName, applicantPerson.Suffix }
                .Where(s => !string.IsNullOrWhiteSpace(s))
                .Select(s => s!.Trim())).Trim()
            : null;

        var firstNameFromFields = FindScalarFieldValue(applicantFieldValues, "first name", "given name");
        var middleNameFromFields = FindScalarFieldValue(applicantFieldValues, "middle name");
        var lastNameFromFields = FindScalarFieldValue(applicantFieldValues, "last name", "surname", "family name");
        var suffixFromFields = FindScalarFieldValue(applicantFieldValues, "suffix", "extension");
        var personNameFromFields = string.Join(" ", new[] { firstNameFromFields, middleNameFromFields, lastNameFromFields, suffixFromFields }
            .Where(s => !string.IsNullOrWhiteSpace(s))).Trim();

        var fullLegalNameFromFields = FindScalarFieldValue(applicantFieldValues, "full legal name", "full name", "applicant name", "name of applicant");
        var companyNameFromFields = FindScalarFieldValue(applicantFieldValues, "company / business name", "company name", "business name", "corporate name");

        var resolvedCompanyName = !string.IsNullOrWhiteSpace(applicant?.CompanyDetail?.Name)
            ? applicant.CompanyDetail.Name.Trim()
            : (!string.IsNullOrWhiteSpace(companyNameFromFields)
                ? companyNameFromFields
                : (!isBulkApp ? company?.Name : null));

        bool isPersonDetailRepresentative = !string.IsNullOrWhiteSpace(personNameFromDetail) &&
            ((!string.IsNullOrWhiteSpace(repNameFromFields) && string.Equals(personNameFromDetail, repNameFromFields, StringComparison.OrdinalIgnoreCase)) ||
             (isBulkApp && !string.IsNullOrWhiteSpace(filingUserFullName) && string.Equals(personNameFromDetail, filingUserFullName, StringComparison.OrdinalIgnoreCase) &&
              (!string.IsNullOrWhiteSpace(personNameFromFields) || !string.IsNullOrWhiteSpace(fullLegalNameFromFields) || !string.IsNullOrWhiteSpace(resolvedCompanyName))));

        var isCompanyApplicant = applicant?.ApplicantType == Domain.Enums.ApplicantType.Company;

        string? resolvedApplicantName;
        if (isCompanyApplicant && !string.IsNullOrWhiteSpace(resolvedCompanyName) && (isPersonDetailRepresentative || string.IsNullOrWhiteSpace(personNameFromDetail)))
        {
            resolvedApplicantName = resolvedCompanyName;
        }
        else if (!string.IsNullOrWhiteSpace(personNameFromDetail) && !isPersonDetailRepresentative)
        {
            resolvedApplicantName = personNameFromDetail;
        }
        else if (!string.IsNullOrWhiteSpace(personNameFromFields))
        {
            resolvedApplicantName = personNameFromFields;
        }
        else if (!string.IsNullOrWhiteSpace(fullLegalNameFromFields))
        {
            resolvedApplicantName = fullLegalNameFromFields;
        }
        else if (!string.IsNullOrWhiteSpace(resolvedCompanyName))
        {
            resolvedApplicantName = resolvedCompanyName;
        }
        else if (!string.IsNullOrWhiteSpace(personNameFromDetail))
        {
            resolvedApplicantName = personNameFromDetail;
        }
        else
        {
            resolvedApplicantName = !isBulkApp && !string.IsNullOrWhiteSpace(filingUserFullName) ? filingUserFullName : "Grantee";
        }

        var addressFromFields = FindScalarFieldValueExcluding(
            applicantFieldValues,
            new[] { "email", "dealer", "supplier", "seller", "source", "seminar", "exam", "club" },
            "complete address", "mailing address", "street address", "residential address", "business address", "company address", "address");

        model.LicenseeName = resolvedApplicantName;
        model.CompanyName = isCompanyApplicant ? resolvedCompanyName : null;
        model.AuthorizedRepresentative = repNameFromFields;
        model.Address = BuildStructuredAddress(applicantPerson, applicant?.CompanyDetail ?? (!isBulkApp ? company : null), addressFromFields)
            ?? "Address on Record";

        model.ContactNumber = (!string.IsNullOrWhiteSpace(applicantPerson?.ContactNumber) ? applicantPerson.ContactNumber : null)
            ?? FindScalarFieldValue(applicantFieldValues, "contact / mobile number", "contact number", "mobile number")
            ?? company?.ContactNumber;
        model.Email = (!string.IsNullOrWhiteSpace(applicantPerson?.EmailAddress) ? applicantPerson.EmailAddress : null)
            ?? FindScalarFieldValue(applicantFieldValues, "email address", "email")
            ?? company?.Email
            ?? (!isBulkApp ? app?.User?.Email : null);

        // Personal specifics (ROC, Exam, Amateur)
        if (applicantPerson != null)
        {
            model.Citizenship = !string.IsNullOrWhiteSpace(applicantPerson.Nationality) ? applicantPerson.Nationality : "Filipino";
            model.BirthDate = applicantPerson.BirthDate != default ? applicantPerson.BirthDate.ToString("MM/dd/yyyy") : null;
            model.Sex = applicantPerson.Sex;
            model.Height = applicantPerson.Height.HasValue ? $"{applicantPerson.Height.Value} cm" : null;
            model.Weight = applicantPerson.Weight.HasValue ? $"{applicantPerson.Weight.Value} kg" : null;
        }
        else
        {
            model.Citizenship = "Filipino";
        }

        // 3. Technical, Station & Call Sign Specifications
        model.CallSign = SanitizeScalarText(doc.CallSign);
        model.StationClass = SanitizeScalarText(doc.StationClass);
        model.FrequencyBand = SanitizeScalarText(doc.FrequencyBand);

        var allFieldValues = applicantFieldValues.Count > 0
            ? applicantFieldValues
            : (app?.FormSubmissions?
                .Where(fs => fs != null)
                .SelectMany(fs => fs.FieldValues ?? Enumerable.Empty<FormFieldValue>())
                .ToList() ?? new List<FormFieldValue>());

        // Extract Equipment, Station, & Technical Details (including Form Builder Repeater Rows & nested equipments[])
        ExtractEquipmentAndTechnicalDetails(allFieldValues, model);

        model.CallSign ??= FindScalarFieldValueExcluding(allFieldValues, new[] { "trustee" }, "assigned call sign", "call sign", "preferred call sign")
            ?? FindScalarFieldValue(allFieldValues, "call sign", "preferred call sign");
        model.StationClass ??= FindScalarFieldValue(allFieldValues, "station class", "class of station", "class of amateur");
        var explicitFreq = FindScalarFieldValueExcluding(
            allFieldValues,
            new[] { "unit", "band" },
            "assigned frequency", "assigned frequencies", "operating frequency", "frequency(ies)", "frequency range", "frequencies", "frequency");
        var freqUnit = FindScalarFieldValue(allFieldValues, "frequency unit", "freq unit");
        if (!string.IsNullOrWhiteSpace(explicitFreq) && !string.IsNullOrWhiteSpace(freqUnit) &&
            !explicitFreq.Contains(freqUnit, StringComparison.OrdinalIgnoreCase))
        {
            explicitFreq = $"{explicitFreq} {freqUnit}";
        }
        var coarseFreqBand = FindScalarFieldValueExcluding(allFieldValues, new[] { "unit" }, "frequency band", "authorized band");
        model.FrequencyRange ??= explicitFreq ?? model.FrequencyBand ?? coarseFreqBand;
        model.FrequencyBand ??= model.FrequencyRange ?? explicitFreq ?? coarseFreqBand;

        var locationValue = FindScalarFieldValueExcluding(
            allFieldValues,
            new[] { "email", "dealer", "supplier", "seller", "source" },
            "station location", "stationlocation", "exact location", "station address", "installation address", "base of operation", "site address", "venue");
        model.LocationOrServiceArea = locationValue ?? model.LocationOrServiceArea ?? model.Address;
        model.StationLocation = locationValue ?? model.StationLocation ?? model.LocationOrServiceArea;
        model.ServiceArea ??= FindScalarFieldValue(allFieldValues, "service area", "area of operation", "points of comm", "coverage area") ?? model.LocationOrServiceArea;
        model.ApplicationStatusLabel = primaryVariant?.Type.ToString().ToUpperInvariant() ?? primaryVariant?.Description;

        // 4. Validity & Financial Cross-Reference
        model.IssueDate = doc.IssueDate != default ? doc.IssueDate : (app?.LastModifiedAt ?? DateTime.UtcNow);
        if (issuanceProfile.RequiresExpiryDate)
        {
            model.ExpiryDate = doc.ExpiryDate ?? (model.IssueDate.AddYears(issuanceProfile.DefaultValidityYears ?? 3));
            model.ValidityPeriod = model.ExpiryDate.HasValue ? $"VALID UNTIL {model.ExpiryDate.Value:MMMM dd, yyyy}".ToUpperInvariant() : "THREE (3) YEARS";
            if (model.ExpiryDate.HasValue && model.ExpiryDate.Value > model.IssueDate)
            {
                var totalDays = Math.Max(1, (int)Math.Round((model.ExpiryDate.Value - model.IssueDate).TotalDays));
                model.ValidityDays = totalDays.ToString();
                model.NoOfYears ??= Math.Max(1, (int)Math.Round(totalDays / 365.25)).ToString();
            }
        }
        else
        {
            model.ExpiryDate = null;
            model.ValidityPeriod = null;
            model.ValidityDays = null;
        }
        if (!issuanceProfile.RequiresSecondaryNumber)
        {
            model.LicenseNumber = null;
        }

        // Scope OP lookup to the applicant's SOA when available (for bulk applications)
        var applicantSoaId = applicant != null
            ? app?.StatementsOfAccount?.FirstOrDefault(s => !s.IsDeleted && s.ApplicantId == applicant.Id)?.Id
            : null;
        var paidOp = (applicantSoaId.HasValue
                ? app?.OrdersOfPayment?.FirstOrDefault(o => o.StatementOfAccountId == applicantSoaId.Value && o.Status == Domain.Enums.OpStatus.Paid)
                : null)
            ?? app?.OrdersOfPayment?.FirstOrDefault(o => o.Status == Domain.Enums.OpStatus.Paid)
            ?? app?.OrdersOfPayment?.OrderByDescending(o => o.CreatedAt).FirstOrDefault();

        model.OfficialReceiptNumber = doc.OfficialReceiptNumber
            ?? paidOp?.OfficialReceiptNumber;
        model.AmountPaid = paidOp?.AmountDue;
        model.OrAmount = paidOp != null && paidOp.AmountDue > 0 ? paidOp.AmountDue.ToString("N2") : string.Empty;
        model.OrDate = paidOp?.PaidAt?.ToString("MM/dd/yyyy") ?? model.IssueDate.ToString("MM/dd/yyyy");
        var mergedSignatories = SignatoryTitleResolver.MergeWithConfigured(regionalSignatories, configuredSignatories);

        var regionalOfficeLabel = !string.IsNullOrWhiteSpace(app?.Office)
            ? app.Office
            : (!string.IsNullOrWhiteSpace(mergedSignatories.OfficeName)
                ? mergedSignatories.OfficeName
                : (!string.IsNullOrWhiteSpace(app?.Region?.Name) ? $"NTC {app.Region.Name}" : null));

        model.OrBy = !string.IsNullOrWhiteSpace(mergedSignatories.CollectingOfficerName)
            ? mergedSignatories.CollectingOfficerName.Trim()
            : (!string.IsNullOrWhiteSpace(regionalOfficeLabel)
                ? $"Special Collecting Officer, {regionalOfficeLabel}"
                : "Special Collecting Officer");

        // 5. Regional & Signatories
        model.QrVerificationCode = doc.QrVerificationCode ?? $"NTC-VERIFY-{doc.Id.ToString("N")[..12].ToUpperInvariant()}";
        model.OfficeName = "NATIONAL TELECOMMUNICATIONS COMMISSION";
        model.RegionalOffice = !string.IsNullOrWhiteSpace(app?.Office)
            ? app.Office
            : (!string.IsNullOrWhiteSpace(app?.Tenant?.Name)
                ? app.Tenant.Name
                : (!string.IsNullOrWhiteSpace(mergedSignatories.OfficeName)
                    ? mergedSignatories.OfficeName
                    : (app?.Region?.Name ?? string.Empty)));
        model.PlaceCreated = !string.IsNullOrWhiteSpace(model.RegionalOffice) ? model.RegionalOffice : "Quezon City, Philippines";

        // Pair SignatoryName and SignatoryTitle strictly to the same resolved signatory
        if (!string.IsNullOrWhiteSpace(mergedSignatories.RegionalDirectorName))
        {
            model.SignatoryName = mergedSignatories.RegionalDirectorName.Trim();
            model.SignatoryTitle = !string.IsNullOrWhiteSpace(mergedSignatories.RegionalDirectorTitle)
                ? mergedSignatories.RegionalDirectorTitle.Trim()
                : "Regional Director";
            model.SignatorySignatureBytes = SignatoryImageHelper.TryDecodeInlineSignatureBytes(
                mergedSignatories.RegionalDirectorSignature);
        }
        else if (!string.IsNullOrWhiteSpace(mergedSignatories.ChiefEodName))
        {
            model.SignatoryName = mergedSignatories.ChiefEodName.Trim();
            model.SignatoryTitle = !string.IsNullOrWhiteSpace(mergedSignatories.ChiefEodTitle)
                ? mergedSignatories.ChiefEodTitle.Trim()
                : "Chief, Enforcement & Operations Division";
            model.SignatorySignatureBytes = SignatoryImageHelper.TryDecodeInlineSignatureBytes(
                mergedSignatories.ChiefEodSignature);
        }
        else if (!string.IsNullOrWhiteSpace(doc.IssuedByStaffName) &&
                 !string.Equals(doc.IssuedByStaffName.Trim(), "Authorized Licensing Officer", StringComparison.OrdinalIgnoreCase))
        {
            model.SignatoryName = doc.IssuedByStaffName.Trim();
            var matchedConfiguredTitle = SignatoryTitleResolver.TryResolveConfiguredTitleForName(
                model.SignatoryName,
                configuredSignatories);
            model.SignatoryTitle = !string.IsNullOrWhiteSpace(matchedConfiguredTitle)
                ? matchedConfiguredTitle
                : (!string.IsNullOrWhiteSpace(mergedSignatories.RegionalDirectorTitle)
                    ? mergedSignatories.RegionalDirectorTitle.Trim()
                    : "Regional Director / Authorized Signatory");
            model.SignatorySignatureBytes = SignatoryImageHelper.TryDecodeInlineSignatureBytes(
                mergedSignatories.RegionalDirectorSignature ?? mergedSignatories.ChiefEodSignature);
        }
        else
        {
            model.SignatoryName = "REGIONAL DIRECTOR";
            model.SignatoryTitle = !string.IsNullOrWhiteSpace(mergedSignatories.RegionalDirectorTitle)
                ? mergedSignatories.RegionalDirectorTitle.Trim()
                : "Regional Director / Authorized Signatory";
            model.SignatorySignatureBytes = SignatoryImageHelper.TryDecodeInlineSignatureBytes(
                mergedSignatories.RegionalDirectorSignature ?? mergedSignatories.ChiefEodSignature);
        }

        model.CommissionerName = !string.IsNullOrWhiteSpace(mergedSignatories.CommissionerName)
            ? mergedSignatories.CommissionerName.Trim()
            : null;
        model.CommissionerTitle = !string.IsNullOrWhiteSpace(mergedSignatories.CommissionerTitle)
            ? mergedSignatories.CommissionerTitle.Trim()
            : SignatoryTitleResolver.DefaultCommissionerTitle;
        model.CommissionerSignatureBytes = SignatoryImageHelper.TryDecodeInlineSignatureBytes(
            mergedSignatories.CommissionerSignature);

        var resolvedProcessingEvaluator = ResolveProcessingEvaluatorName(doc, app);
        model.OriginalEvaluatorName = !string.IsNullOrWhiteSpace(doc.OriginalEvaluatorName)
            ? doc.OriginalEvaluatorName.Trim()
            : resolvedProcessingEvaluator;
        model.EvaluatorName = !string.IsNullOrWhiteSpace(model.OriginalEvaluatorName)
            ? model.OriginalEvaluatorName
            : (!string.IsNullOrWhiteSpace(mergedSignatories.ChiefEodName)
                ? mergedSignatories.ChiefEodName.Trim()
                : "Licensing Officer");
        var evaluatorMatchesChiefEod =
            !string.IsNullOrWhiteSpace(mergedSignatories.ChiefEodName) &&
            string.Equals(model.EvaluatorName.Trim(), mergedSignatories.ChiefEodName.Trim(), StringComparison.OrdinalIgnoreCase);
        model.EvaluatorSignatureBytes = evaluatorMatchesChiefEod
            ? SignatoryImageHelper.TryDecodeInlineSignatureBytes(mergedSignatories.ChiefEodSignature)
            : null;
        // Priority for printable Service Notes:
        // 1. Frozen per-document snapshot (doc.ServiceNotes)
        // 2. Evaluator/Preparer application snapshot (app.ServiceNotes)
        // 3. Resolved catalog default per service/variant (defaultServiceNotes)
        var resolvedServiceNotes = !string.IsNullOrWhiteSpace(doc.ServiceNotes)
            ? doc.ServiceNotes.Trim()
            : (!string.IsNullOrWhiteSpace(app?.ServiceNotes)
                ? app.ServiceNotes.Trim()
                : (!string.IsNullOrWhiteSpace(defaultServiceNotes) ? defaultServiceNotes.Trim() : null));

        model.Notes = resolvedServiceNotes;
        model.Remarks = !string.IsNullOrWhiteSpace(doc.Remarks) ? doc.Remarks.Trim() : resolvedServiceNotes;
        model.IsAlternateIssuer = doc.IsAlternateIssuer;

        // 6. Template & Category Resolution (Exam, Accreditation, Certificates)
        var variantDesc = primaryVariant?.Description ?? primaryVariant?.Type.ToString();
        ResolveCategoryAndTemplate(model, serviceCode, serviceName, categoryName, variantDesc, allFieldValues, app, primaryVariant);

        // Apply "Commercial Station" fallback ONLY for non-exam, non-ROC, non-amateur commercial radio station licenses
        if (string.IsNullOrWhiteSpace(model.StationClass) &&
            string.Equals(model.DocumentType, "License", StringComparison.OrdinalIgnoreCase) &&
            !(serviceName.Contains("AMATEUR", StringComparison.OrdinalIgnoreCase)))
        {
            model.StationClass = "Commercial Station";
        }

        var allAppRequirements = (app?.ApplicationRequirements ?? Enumerable.Empty<ApplicationRequirement>()).ToList();
        var candidateRequirements = allAppRequirements
            .Where(r => applicant != null && r.ApplicantId == applicant.Id)
            .ToList();

        if (candidateRequirements.Count == 0 && !isBulkApp)
        {
            candidateRequirements = allAppRequirements;
        }

        var photoReq = candidateRequirements.FirstOrDefault(r => HasUploadedFile(r) && IsPhotoRequirement(r))
            ?? (!isBulkApp ? allAppRequirements.FirstOrDefault(r => HasUploadedFile(r) && IsPhotoRequirement(r)) : null)
            ?? candidateRequirements.LastOrDefault(r => HasUploadedFile(r) && IsImageAttachment(r))
            ?? (!isBulkApp ? allAppRequirements.LastOrDefault(r => HasUploadedFile(r) && IsImageAttachment(r)) : null)
            ?? candidateRequirements.FirstOrDefault(IsPhotoRequirement);

        if (photoReq != null)
        {
            model.ApplicantPhotoUrl = !string.IsNullOrWhiteSpace(photoReq.Url) ? photoReq.Url : null;
            model.ApplicantPhotoStoredFileId = photoReq.StoredFileId ?? photoReq.StoredFile?.Id ?? TryParseStoredFileIdFromUrl(photoReq.Url);
            model.ApplicantPhotoBytes = TryDecodeBase64DataUrl(photoReq.Url);
        }

        if (model.ApplicantPhotoStoredFileId == null && (model.ApplicantPhotoBytes == null || model.ApplicantPhotoBytes.Length == 0))
        {
            var photoFieldVal = FindField(allFieldValues, "1x1", "2x2", "photo", "picture", "id pic")?.Value?.Trim();
            if (!string.IsNullOrWhiteSpace(photoFieldVal))
            {
                model.ApplicantPhotoUrl ??= photoFieldVal;
                model.ApplicantPhotoStoredFileId = TryParseStoredFileIdFromUrl(photoFieldVal);
                model.ApplicantPhotoBytes = TryDecodeBase64DataUrl(photoFieldVal);
            }
        }

        return model;
    }

    private static bool HasUploadedFile(ApplicationRequirement r)
    {
        return (r.StoredFileId.HasValue && r.StoredFileId.Value != Guid.Empty) ||
               r.StoredFile != null ||
               !string.IsNullOrWhiteSpace(r.Url);
    }

    private static bool IsImageAttachment(ApplicationRequirement r)
    {
        var contentType = r.StoredFile?.ContentType ?? string.Empty;
        if (contentType.StartsWith("image/", StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        var fileName = (r.StoredFile?.FileName ?? r.Url ?? string.Empty).ToLowerInvariant();
        return fileName.EndsWith(".jpg", StringComparison.Ordinal) ||
               fileName.EndsWith(".jpeg", StringComparison.Ordinal) ||
               fileName.EndsWith(".png", StringComparison.Ordinal) ||
               fileName.EndsWith(".webp", StringComparison.Ordinal) ||
               fileName.EndsWith(".bmp", StringComparison.Ordinal) ||
               fileName.EndsWith(".gif", StringComparison.Ordinal);
    }

    private static bool IsPhotoRequirement(ApplicationRequirement r)
    {
        if (r.RequirementId == Guid.Parse("70000000-0000-0000-0000-000000000503") || // Exam 1x1 ID Picture
            r.RequirementId == Guid.Parse("70000000-0000-0000-0000-000000000003") || // Certificates/Licenses/Permits 1x1 ID Picture
            r.RequirementId == Guid.Parse("70000000-0000-0000-0000-000000000033"))
        {
            return true;
        }

        var reqName = r.Requirement?.Name ?? string.Empty;
        var fileName = r.StoredFile?.FileName ?? string.Empty;

        return reqName.Contains("1x1", StringComparison.OrdinalIgnoreCase) ||
               reqName.Contains("2x2", StringComparison.OrdinalIgnoreCase) ||
               reqName.Contains("photo", StringComparison.OrdinalIgnoreCase) ||
               reqName.Contains("picture", StringComparison.OrdinalIgnoreCase) ||
               reqName.Contains("id pic", StringComparison.OrdinalIgnoreCase) ||
               fileName.Contains("1x1", StringComparison.OrdinalIgnoreCase) ||
               fileName.Contains("photo", StringComparison.OrdinalIgnoreCase) ||
               fileName.Contains("picture", StringComparison.OrdinalIgnoreCase);
    }

    private static Guid? TryParseStoredFileIdFromUrl(string? url)
    {
        if (string.IsNullOrWhiteSpace(url)) return null;
        var trimmed = url.Trim();
        if (Guid.TryParse(trimmed, out var directGuid) && directGuid != Guid.Empty)
        {
            return directGuid;
        }

        const string marker = "/storage/files/";
        var idx = trimmed.IndexOf(marker, StringComparison.OrdinalIgnoreCase);
        if (idx >= 0)
        {
            var segment = trimmed[(idx + marker.Length)..].Split('?', '#', '/')[0];
            if (Guid.TryParse(segment, out var parsedGuid) && parsedGuid != Guid.Empty)
            {
                return parsedGuid;
            }
        }

        return null;
    }

    private static byte[]? TryDecodeBase64DataUrl(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;
        var trimmed = value.Trim();
        const string base64Marker = ";base64,";
        var idx = trimmed.IndexOf(base64Marker, StringComparison.OrdinalIgnoreCase);
        if (idx >= 0)
        {
            var b64 = trimmed[(idx + base64Marker.Length)..].Trim();
            try
            {
                return Convert.FromBase64String(b64);
            }
            catch
            {
                return null;
            }
        }
        return null;
    }

    private static void ResolveCategoryAndTemplate(
        IssuedDocumentModel model,
        string serviceCode,
        string serviceName,
        string categoryName,
        string? variantName,
        List<FormFieldValue> fieldValues,
        EDGE.Domain.Entities.Application? app = null,
        ServiceVariant? primaryVariant = null)
    {
        var sName = serviceName.ToUpperInvariant();
        var cName = categoryName.ToUpperInvariant();
        var sCode = serviceCode.ToUpperInvariant().Replace("-", "_");
        var vName = (variantName ?? string.Empty).ToUpperInvariant();

        // ----------------------------------------------------
        // A. EXAM CATEGORY (Service-1-Admission-Slip.pdf)
        // ----------------------------------------------------
        if (sCode.StartsWith("NTC_1_01", StringComparison.Ordinal) ||
            sCode.StartsWith("EXAM_", StringComparison.Ordinal) ||
            cName.Contains("EXAM", StringComparison.Ordinal) ||
            sName.Contains("EXAMINATION", StringComparison.Ordinal) ||
            sName.Contains("ADMISSION SLIP", StringComparison.Ordinal) ||
            model.DocumentType.Equals("Admission Slip", StringComparison.OrdinalIgnoreCase))
        {
            model.TemplateName = "Service-1-Admission-Slip.pdf";
            model.DocumentType = "Admission Slip";
            model.DocumentTitle = "EXAMINATION ADMISSION SLIP";

            var examTypeField = FindScalarFieldValue(
                fieldValues,
                "exam category",
                "type of examination",
                "examination type",
                "exam type",
                "amateur class",
                "class");
            var cleanVariant = !string.IsNullOrWhiteSpace(variantName) &&
                               !string.Equals(variantName.Trim(), "NA", StringComparison.OrdinalIgnoreCase) &&
                               !string.Equals(variantName.Trim(), "New", StringComparison.OrdinalIgnoreCase)
                ? variantName.Trim()
                : null;
            var examDescriptor = !string.IsNullOrWhiteSpace(examTypeField)
                ? examTypeField.Trim()
                : cleanVariant;

            if (!string.IsNullOrWhiteSpace(examDescriptor))
            {
                var baseExam = !string.IsNullOrWhiteSpace(serviceName)
                    ? serviceName.Trim()
                    : "Radio Operator Examination";
                if (baseExam.StartsWith("Admission Slip for ", StringComparison.OrdinalIgnoreCase))
                {
                    baseExam = baseExam["Admission Slip for ".Length..].Trim();
                }

                model.Exam = baseExam.Contains(examDescriptor, StringComparison.OrdinalIgnoreCase)
                    ? baseExam.ToUpperInvariant()
                    : $"{examDescriptor.ToUpperInvariant()} — {baseExam.ToUpperInvariant()}";
            }
            else
            {
                model.Exam = !string.IsNullOrWhiteSpace(serviceName)
                    ? serviceName.ToUpperInvariant()
                    : "COMMERCIAL RADIO OPERATOR EXAMINATION";
            }

            var scheduleVenue = !string.IsNullOrWhiteSpace(app?.Schedule?.Venue) ? app.Schedule.Venue.Trim() : null;
            var venueVal = scheduleVenue
                ?? FindScalarFieldValue(fieldValues, "exam venue", "test center", "venue", "place of exam");
            model.ExamVenue = venueVal ?? "NTC Examination Center / Regional Office";

            var scheduleDate = app?.Schedule != null && app.Schedule.StartDate != default
                ? app.Schedule.StartDate.ToString("MM/dd/yyyy")
                : null;
            var rawExamDateField = FindScalarFieldValue(
                fieldValues,
                "date of examination",
                "examination date",
                "exam date",
                "date of exam",
                "scheduled date",
                "schedule date",
                "schedule");
            string? parsedFieldExamDate = null;
            if (!string.IsNullOrWhiteSpace(rawExamDateField))
            {
                parsedFieldExamDate = DateTime.TryParse(rawExamDateField.Trim(), out var dtExam)
                    ? dtExam.ToString("MM/dd/yyyy")
                    : rawExamDateField.Trim();
            }
            model.ExamDate = scheduleDate ?? parsedFieldExamDate ?? model.IssueDate.ToString("MM/dd/yyyy");

            var scheduleTime = !string.IsNullOrWhiteSpace(app?.Schedule?.StartTime) ? app.Schedule.StartTime.Trim() : null;
            model.ExamTime = scheduleTime
                ?? FindScalarFieldValue(fieldValues, "exam time", "time of exam", "time of examination")
                ?? "08:00 AM";

            var variantElements = (primaryVariant?.ServiceVariantElements ?? Enumerable.Empty<ServiceVariantElement>())
                .Where(e => e != null)
                .ToList();
            var rawElementField = FindField(fieldValues, "selected exam elements", "exam element", "elements", "subjects");
            var resolvedElements = rawElementField != null
                ? ElementDisplayResolver.Resolve(rawElementField.Value, variantElements)
                : null;
            if (string.IsNullOrWhiteSpace(resolvedElements) && variantElements.Count > 0)
            {
                var variantElems = variantElements
                    .Select(ElementDisplayResolver.FormatVariantElement)
                    .Where(s => !string.IsNullOrWhiteSpace(s))
                    .Distinct(StringComparer.OrdinalIgnoreCase)
                    .ToList();
                if (variantElems.Count > 0)
                {
                    resolvedElements = string.Join(", ", variantElems);
                }
            }
            var rawElementsDisplay = resolvedElements
                ?? FindScalarFieldValue(fieldValues, "selected exam elements", "exam element", "elements", "subjects")
                ?? "Elements 1, 2, 3, 4";

            if (!string.IsNullOrWhiteSpace(examDescriptor) &&
                !rawElementsDisplay.Contains(examDescriptor, StringComparison.OrdinalIgnoreCase))
            {
                model.ExamElements = $"{examDescriptor} — {rawElementsDisplay}";
            }
            else
            {
                model.ExamElements = rawElementsDisplay;
            }

            if (string.IsNullOrWhiteSpace(model.Notes) && string.IsNullOrWhiteSpace(model.Remarks))
            {
                model.Notes = DefaultAdmissionSlipRemarks;
                model.Remarks = DefaultAdmissionSlipRemarks;
            }
            return;
        }

        // ----------------------------------------------------
        // A2. REQUESTS & COMPLAINTS ACKNOWLEDGEMENT RECEIPTS (Service-22-*.pdf - Row 54)
        // ----------------------------------------------------
        if (sCode.StartsWith("NTC_1_24", StringComparison.Ordinal) ||
            sCode.StartsWith("NTC_1_25", StringComparison.Ordinal) ||
            cName.Contains("COMPLAINT", StringComparison.Ordinal) ||
            cName.Contains("REQUEST", StringComparison.Ordinal) ||
            sName.Contains("COMPLAINT", StringComparison.Ordinal) ||
            sName.Contains("BLOCKING", StringComparison.Ordinal) ||
            sName.Contains("TAPE PRESERVATION", StringComparison.Ordinal))
        {
            model.DocumentType = "Acknowledgement Receipt";
            model.DocumentTitle = "ACKNOWLEDGEMENT RECEIPT";

            if (vName.Contains("UNBLOCK", StringComparison.Ordinal))
                model.TemplateName = "Service-22-Acknowledgement-Receipt2.pdf";
            else if (vName.Contains("BLOCK", StringComparison.Ordinal) || sCode.StartsWith("NTC_1_24", StringComparison.Ordinal))
                model.TemplateName = "Service-22-Acknowledgement-Receipt.pdf";
            else if (vName.Contains("SPAM", StringComparison.Ordinal) || vName.Contains("SCAM", StringComparison.Ordinal) || vName.Contains("TEXT", StringComparison.Ordinal))
                model.TemplateName = "Service-22-Acknowledgement-Receipt3.pdf";
            else if (vName.Contains("TAPE", StringComparison.Ordinal) || vName.Contains("PRESERVATION", StringComparison.Ordinal))
                model.TemplateName = "Service-22-Acknowledgement-Receipt5.pdf";
            else
                model.TemplateName = "Service-22-Acknowledgement-Receipt4.pdf";
            return;
        }

        // ----------------------------------------------------
        // B. ACCREDITATION & DEALER/EQUIPMENT/MP PERMITS (Service-15-*.pdf)
        // ----------------------------------------------------
        if (sCode.StartsWith("NTC_1_15", StringComparison.Ordinal) ||
            sCode.StartsWith("NTC_1_18", StringComparison.Ordinal) ||
            sCode == "NTC_EQUIP_PERMITS" ||
            sCode == "NTC_MP_PERMITS" ||
            cName.Contains("ACCREDITATION", StringComparison.Ordinal) ||
            sName.Contains("ACCREDITATION", StringComparison.Ordinal) ||
            sName.Contains("MOBILE PHONE", StringComparison.Ordinal) ||
            sName.Contains("RADIO COMMUNICATIONS EQUIPMENT", StringComparison.Ordinal) ||
            model.DocumentType.Equals("Accreditation", StringComparison.OrdinalIgnoreCase))
        {
            // Permit to Transport under NTC_EQUIP_PERMITS uses Service-14 (Row 88)
            if (vName.Contains("TRANSPORT", StringComparison.Ordinal) || sName.Contains("TRANSPORT", StringComparison.Ordinal))
            {
                model.DocumentType = "Permit";
                model.DocumentTitle = "PERMIT TO TRANSPORT";
                model.TemplateName = "Service-14-Permit-To-Transport.pdf";
                return;
            }

            // CPE Supplier Accreditation (NTC_1_18) uses Service-15-Supplier-Accreditation.pdf,
            // even when its variant is "MOBILE PHONES" or "NON-MOBILE PHONES" (Row 88)
            if (sCode.StartsWith("NTC_1_18", StringComparison.Ordinal) ||
                sName.Contains("SUPPLIER ACCREDITATION", StringComparison.Ordinal) ||
                sName.Contains("CUSTOMER PREMISES", StringComparison.Ordinal))
            {
                model.DocumentType = "Accreditation";
                model.DocumentTitle = "CERTIFICATE OF ACCREDITATION";
                model.TemplateName = "Service-15-Supplier-Accreditation.pdf";
                return;
            }

            bool isPermit = sCode is "NTC_EQUIP_PERMITS" or "NTC_MP_PERMITS" ||
                            cName.Contains("PERMIT", StringComparison.Ordinal) ||
                            sName.Contains("PERMIT", StringComparison.Ordinal);
            model.DocumentType = isPermit ? "Permit" : "Accreditation";
            model.DocumentTitle = isPermit ? "EQUIPMENT / DEALER PERMIT" : "CERTIFICATE OF ACCREDITATION";

            if (sName.Contains("CPE", StringComparison.Ordinal) || vName.Contains("CPE", StringComparison.Ordinal))
            {
                if (sName.Contains("MANUFACTURER", StringComparison.Ordinal) || vName.Contains("MANUFACTURER", StringComparison.Ordinal))
                    model.TemplateName = "Service-15-CPE-Manufacturer-Permit.pdf";
                else if (sName.Contains("SERVICE CENTER", StringComparison.Ordinal) || vName.Contains("SERVICE CENTER", StringComparison.Ordinal))
                    model.TemplateName = "Service-15-CPE-Service-Center-Permit.pdf";
                else
                    model.TemplateName = "Service-15-CPE-Dealers-Permit.pdf";
            }
            else if (sCode == "NTC_MP_PERMITS" || sName.Contains("MOBILE PHONE", StringComparison.Ordinal) || vName.Contains("MOBILE PHONE", StringComparison.Ordinal) || sName.Contains("CELLULAR", StringComparison.Ordinal))
            {
                if (sName.Contains("RETAILER", StringComparison.Ordinal) || vName.Contains("RETAILER", StringComparison.Ordinal) || vName.Contains("RESELLER", StringComparison.Ordinal))
                    model.TemplateName = "Service-15-Mobile-Phone-Retailer-Permit.pdf";
                else if (sName.Contains("SERVICE CENTER", StringComparison.Ordinal) || vName.Contains("SERVICE CENTER", StringComparison.Ordinal))
                    model.TemplateName = "Service-15-Mobile-Phone-Service-Center-Permit.pdf";
                else
                    model.TemplateName = "Service-15-Mobile-Phone-Dealers-Permit.pdf";
            }
            else if (sCode == "NTC_EQUIP_PERMITS" || sName.Contains("RCE", StringComparison.Ordinal) || vName.Contains("RCE", StringComparison.Ordinal) || sName.Contains("RADIO COMMUNICATIONS EQUIPMENT", StringComparison.Ordinal))
            {
                if (sName.Contains("MANUFACTURER", StringComparison.Ordinal) || vName.Contains("MANUFACTURER", StringComparison.Ordinal))
                    model.TemplateName = "Service-15-RCE-Manufacturer-Permit.pdf";
                else if (sName.Contains("SERVICE CENTER", StringComparison.Ordinal) || vName.Contains("SERVICE CENTER", StringComparison.Ordinal))
                    model.TemplateName = "Service-15-RCE-Service-Center-Permit.pdf";
                else
                    model.TemplateName = "Service-15-RCE-Dealers-Permit.pdf";
            }
            else
            {
                model.TemplateName = "Service-15-Supplier-Accreditation.pdf";
            }
            return;
        }

        // ----------------------------------------------------
        // C. CERTIFICATES CATEGORY (Service-2, 3, 16, 17/18/19, 20)
        // ----------------------------------------------------
        // 1. Radio Operator Certificates (Service-2-*.pdf - Row 88)
        if (sCode.StartsWith("NTC_1_02", StringComparison.Ordinal) || sName.Contains("RADIO OPERATOR", StringComparison.Ordinal) || sName.Contains("ROC", StringComparison.Ordinal))
        {
            model.DocumentType = "Certificate";
            model.DocumentTitle = "RADIO OPERATOR CERTIFICATE";

            var certType = FindScalarFieldValue(fieldValues, "type of certificate", "certificate type", "operator class", "class of operator");
            var certSignal = $"{sName} {vName} {(certType ?? string.Empty).ToUpperInvariant()}";

            if (certSignal.Contains("GROC", StringComparison.Ordinal) || certSignal.Contains("GOVERNMENT RADIO OPERATOR", StringComparison.Ordinal))
                model.TemplateName = "Service-2-GROC.pdf";
            else if (certSignal.Contains("RLM", StringComparison.Ordinal) || certSignal.Contains("LAND MOBILE", StringComparison.Ordinal))
                model.TemplateName = "Service-2-RLM.pdf";
            else if (certSignal.Contains("AIRCRAFT", StringComparison.Ordinal) || certSignal.Contains("RROC", StringComparison.Ordinal))
                model.TemplateName = "Service-2-RROC-Aircraft.pdf";
            else if (certSignal.Contains("SROP-FB", StringComparison.Ordinal) || certSignal.Contains("FIXED BASE", StringComparison.Ordinal))
                model.TemplateName = "Service-2-SROP-FB.pdf";
            else if (certSignal.Contains("SROP", StringComparison.Ordinal) || certSignal.Contains("SPECIAL RADIO OPERATOR", StringComparison.Ordinal))
                model.TemplateName = "Service-2-SROP.pdf";
            else if (certSignal.Contains("TEMPORARY", StringComparison.Ordinal) || certSignal.Contains("FOREIGN PILOT", StringComparison.Ordinal))
                model.TemplateName = "Service-2-Temporary-ROC.pdf";
            else
                model.TemplateName = "Service-2-ROC.pdf";

            model.Category ??= certType ?? (!string.IsNullOrWhiteSpace(variantName) ? variantName : null);
            model.Exam = certType ?? (!string.IsNullOrWhiteSpace(variantName) ? variantName.ToUpperInvariant() : sName);
            model.ExamVenue ??= FindScalarFieldValue(fieldValues, "seminar / exam address", "exam venue", "place of exam", "exam address", "venue");
            model.ExamDate ??= FindScalarFieldValue(fieldValues, "date of exam", "exam date", "seminar / exam date", "date of seminar");
            return;
        }

        // 2. Amateur Certificates, Licenses & Amateur Permits (Service-3-*.pdf - Row 88)
        if (sCode.StartsWith("NTC_1_03", StringComparison.Ordinal) || sCode == "NTC_AMA_LICENSES" || sName.Contains("AMATEUR", StringComparison.Ordinal))
        {
            bool isAmateurPermit = cName.Contains("PERMIT", StringComparison.Ordinal) || sName.Contains("PERMIT", StringComparison.Ordinal) ||
                                   vName.Contains("PURCHASE", StringComparison.Ordinal) || vName.Contains("POSSESS", StringComparison.Ordinal) ||
                                   vName.Contains("SELL", StringComparison.Ordinal) || vName.Contains("VANITY", StringComparison.Ordinal) ||
                                   vName.Contains("SPECIAL EVENT", StringComparison.Ordinal) || vName.Contains("TEMPORARY", StringComparison.Ordinal);

            if (isAmateurPermit)
            {
                model.DocumentType = "Permit";
                model.DocumentTitle = "AMATEUR RADIO PERMIT";
                if (vName.Contains("PURCHASE", StringComparison.Ordinal) && vName.Contains("POSSESS", StringComparison.Ordinal))
                    model.TemplateName = "Service-3-Permit-to-PurchasePossess-Amateur.pdf";
                else if (vName.Contains("SELL", StringComparison.Ordinal) || vName.Contains("TRANSFER", StringComparison.Ordinal))
                    model.TemplateName = "Service-3-Permit-to-Sell-Transfer-Amateur.pdf";
                else if (vName.Contains("VANITY", StringComparison.Ordinal))
                    model.TemplateName = "Service-3-Special-Permit-Vanity.pdf";
                else if (vName.Contains("SPECIAL EVENT", StringComparison.Ordinal))
                    model.TemplateName = "Service-3-Special-Permit-Special-Event.pdf";
                else if (vName.Contains("TEMPORARY", StringComparison.Ordinal) || vName.Contains("FOREIGN", StringComparison.Ordinal))
                    model.TemplateName = "Service-3-Temporary-Permit.pdf";
                else
                    model.TemplateName = "Service-3-Permit-to-Purchase-Amateur.pdf";
                return;
            }

            bool isAmateurCertificate = (sCode.StartsWith("NTC_1_03", StringComparison.Ordinal) || cName.Contains("CERTIFICATE", StringComparison.Ordinal) || vName.Contains("OPERATOR CERTIFICATE", StringComparison.Ordinal)) &&
                                        !sCode.Equals("NTC_AMA_LICENSES", StringComparison.Ordinal) &&
                                        !vName.Contains("STATION LICENSE", StringComparison.Ordinal);

            if (isAmateurCertificate)
            {
                model.DocumentType = "Certificate";
                bool isLifetime = sName.Contains("LIFETIME", StringComparison.Ordinal) || vName.Contains("LIFETIME", StringComparison.Ordinal);
                model.DocumentTitle = isLifetime
                    ? "LIFETIME AMATEUR RADIO STATION SUPPLEMENTARY CERTIFICATE"
                    : "AMATEUR RADIO OPERATOR CERTIFICATE";
                model.TemplateName = isLifetime ? "Service-3-AT-LIFETIME.pdf" : "Service-3-Amateur-License.pdf";
                return;
            }

            model.DocumentType = "License";
            model.DocumentTitle = "AMATEUR RADIO STATION LICENSE";

            if (sName.Contains("LIFETIME", StringComparison.Ordinal) || vName.Contains("LIFETIME", StringComparison.Ordinal))
                model.TemplateName = "Service-3-AT-LIFETIME.pdf";
            else if (sName.Contains("CLUB", StringComparison.Ordinal) || vName.Contains("CLUB", StringComparison.Ordinal))
                model.TemplateName = "Service-3-AT-CLUB-RSL.pdf";
            else if (sName.Contains("RSL", StringComparison.Ordinal) || vName.Contains("RSL", StringComparison.Ordinal))
                model.TemplateName = "Service-3-AT-RSL.pdf";
            else
                model.TemplateName = "Service-3-Amateur-License.pdf";
            return;
        }

        // 3. WDN / SRD / RFID Certificates of Registration (Service-16-*.pdf - Row 88)
        if (sCode.StartsWith("NTC_1_16", StringComparison.Ordinal) || sCode.StartsWith("NTC_1_19", StringComparison.Ordinal) ||
            sName.Contains("WDN", StringComparison.Ordinal) || sName.Contains("SRD", StringComparison.Ordinal) || sName.Contains("RFID", StringComparison.Ordinal))
        {
            model.DocumentType = "Certificate";
            model.DocumentTitle = "CERTIFICATE OF REGISTRATION";

            bool isNonDealer = vName.Contains("NON-DEALER", StringComparison.Ordinal) || vName.Contains("NON DEALER", StringComparison.Ordinal);
            bool isDealer = !isNonDealer && (sName.Contains("DEALER", StringComparison.Ordinal) || vName.Contains("DEALER", StringComparison.Ordinal));

            var deviceTypeField = (FindScalarFieldValue(fieldValues, "deviceType", "device type", "device / equipment type", "equipment type", "type of device") ?? string.Empty).ToUpperInvariant();
            if (deviceTypeField.Contains("SRD", StringComparison.Ordinal) || deviceTypeField.Contains("SHORT RANGE", StringComparison.Ordinal))
                model.TemplateName = isDealer ? "Service-16-Certificate-of-Registration-SRD-Dealer.pdf" : "Service-16-Certificate-of-Registration-SRD.pdf";
            else if (deviceTypeField.Contains("WDN", StringComparison.Ordinal) || deviceTypeField.Contains("WIRELESS DATA", StringComparison.Ordinal))
                model.TemplateName = isDealer ? "Service-16-Certificate-of-Registration-WDN-Dealer.pdf" : "Service-16-Certificate-of-Registration-WDN.pdf";
            else if (deviceTypeField.Contains("RFID", StringComparison.Ordinal))
                model.TemplateName = isDealer ? "Service-16-Certificate-of-Registration-RFID - Dealer.pdf" : "Service-16-Certificate-of-Registration-RFID.pdf";
            else if (vName.Contains("SRD", StringComparison.Ordinal))
                model.TemplateName = isDealer ? "Service-16-Certificate-of-Registration-SRD-Dealer.pdf" : "Service-16-Certificate-of-Registration-SRD.pdf";
            else if (vName.Contains("WDN", StringComparison.Ordinal))
                model.TemplateName = isDealer ? "Service-16-Certificate-of-Registration-WDN-Dealer.pdf" : "Service-16-Certificate-of-Registration-WDN.pdf";
            else if (vName.Contains("RFID", StringComparison.Ordinal))
                model.TemplateName = isDealer ? "Service-16-Certificate-of-Registration-RFID - Dealer.pdf" : "Service-16-Certificate-of-Registration-RFID.pdf";
            else if (sName.Contains("RFID", StringComparison.Ordinal))
                model.TemplateName = isDealer ? "Service-16-Certificate-of-Registration-RFID - Dealer.pdf" : "Service-16-Certificate-of-Registration-RFID.pdf";
            else if (sName.Contains("SRD", StringComparison.Ordinal))
                model.TemplateName = isDealer ? "Service-16-Certificate-of-Registration-SRD-Dealer.pdf" : "Service-16-Certificate-of-Registration-SRD.pdf";
            else
                model.TemplateName = isDealer ? "Service-16-Certificate-of-Registration-WDN-Dealer.pdf" : "Service-16-Certificate-of-Registration-WDN.pdf";
            return;
        }

        // 4. TVRO / CATV Certificates & Station Licenses (Service-17, 18, 19)
        if (sName.Contains("TVRO", StringComparison.Ordinal) || sName.Contains("CATV", StringComparison.Ordinal) ||
            sCode == "NTC_TVRO_CATV_LICENSES" || sCode == "NTC_TVRO_LICENSES" ||
            sCode.StartsWith("NTC_1_17", StringComparison.Ordinal) || sCode.StartsWith("NTC_1_22", StringComparison.Ordinal))
        {
            if (sName.Contains("CATV", StringComparison.Ordinal) || vName.Contains("CATV", StringComparison.Ordinal))
            {
                model.DocumentType = "License";
                model.DocumentTitle = "CATV STATION LICENSE";
                model.TemplateName = "Service-18-CATV-Station-License.pdf";
                return;
            }

            if (cName.Contains("LICENSE", StringComparison.Ordinal) || sName.Contains("STATION LICENSE", StringComparison.Ordinal) || vName.Contains("STATION LICENSE", StringComparison.Ordinal))
            {
                model.DocumentType = "License";
                model.DocumentTitle = "TVRO STATION LICENSE";
                model.TemplateName = "Service-17-TVRO-Station-License.pdf";
                return;
            }

            model.DocumentType = "Certificate";
            model.DocumentTitle = "TVRO CERTIFICATE OF REGISTRATION";
            if (sName.Contains("18", StringComparison.Ordinal) || vName.Contains("COMMERCIAL", StringComparison.Ordinal) && !vName.Contains("NON-COMMERCIAL", StringComparison.Ordinal))
                model.TemplateName = "Service-18-TVRO-Certificate-of-Registration.pdf";
            else if (sName.Contains("19", StringComparison.Ordinal) || vName.Contains("NON-COMMERCIAL", StringComparison.Ordinal))
                model.TemplateName = "Service-19-TVRO-Certificate-of-Registration.pdf";
            else
                model.TemplateName = "Service-17-TVRO-Certificate-of-Registration.pdf";
            return;
        }

        // 4B. Value-Added Service (VAS) Provider Certificate of Registration (NTC_1_20 - Row 88)
        if (sCode.StartsWith("NTC_1_20", StringComparison.Ordinal) ||
            sName.Contains("VALUE-ADDED", StringComparison.Ordinal) ||
            sName.Contains("VALUE ADDED", StringComparison.Ordinal))
        {
            model.DocumentType = "Certificate";
            model.DocumentTitle = "CERTIFICATE OF REGISTRATION (VALUE-ADDED SERVICE PROVIDER)";
            model.TemplateName = null; // Render crisp VAS Certificate of Registration (never Certificate of Exemption)
            return;
        }

        // 5. Certificate of Exemption / Permit to Import (Service-20)
        if (sName.Contains("EXEMPTION", StringComparison.Ordinal) || sName.Contains("IMPORT", StringComparison.Ordinal))
        {
            if (sName.Contains("IMPORT", StringComparison.Ordinal) || vName.Contains("IMPORT", StringComparison.Ordinal))
            {
                model.DocumentType = "Permit";
                model.DocumentTitle = "PERMIT TO IMPORT";
                model.TemplateName = "Service-20-Permit-to-Import.pdf";
            }
            else
            {
                model.DocumentType = "Certificate";
                model.DocumentTitle = "CERTIFICATE OF EXEMPTION";
                model.TemplateName = "Service-20-Certificate-Of-Exemption.pdf";
            }
            return;
        }

        // 6. Aeronautical / Aircraft Station License & Permits (Service-4)
        if (sCode == "NTC_AERO_LICENSES" || sCode == "NTC_AERO_PERMITS" ||
            sName.Contains("AIRCRAFT", StringComparison.Ordinal) || sName.Contains("AERONAUTICAL", StringComparison.Ordinal) || sName.Contains("ASL", StringComparison.Ordinal))
        {
            if ((sName.Contains("PURCHASE", StringComparison.Ordinal) || vName.Contains("PURCHASE", StringComparison.Ordinal)) &&
                (sName.Contains("POSSESS", StringComparison.Ordinal) || vName.Contains("POSSESS", StringComparison.Ordinal)))
                model.TemplateName = "Service-4-Permit-to-PurchasePossess.pdf";
            else if (sName.Contains("PURCHASE", StringComparison.Ordinal) || vName.Contains("PURCHASE", StringComparison.Ordinal))
                model.TemplateName = "Service-4-Permit-to-Purchase.pdf";
            else if (sName.Contains("POSSESS", StringComparison.Ordinal) || vName.Contains("POSSESS", StringComparison.Ordinal))
                model.TemplateName = "Service-4-Permit-to-Possess.pdf";
            else if (sName.Contains("FASL", StringComparison.Ordinal) || sName.Contains("FIXED", StringComparison.Ordinal) || vName.Contains("FIXED", StringComparison.Ordinal))
                model.TemplateName = "Service-4-FASL.pdf";
            else
                model.TemplateName = "Service-4-ASL.pdf";
            return;
        }

        // 7. Maritime / Ship & Coastal Station Licenses & Permits (Service-5 / Service-6)
        if (sCode.StartsWith("NTC_1_04", StringComparison.Ordinal) || sCode.StartsWith("NTC_1_05", StringComparison.Ordinal) ||
            sCode == "NTC_MAR_LICENSES" || sCode == "NTC_MAR_PERMITS" ||
            sName.Contains("MARITIME", StringComparison.Ordinal) || sName.Contains("SHIP", StringComparison.Ordinal) ||
            sName.Contains("VESSEL", StringComparison.Ordinal) || sName.Contains("COASTAL", StringComparison.Ordinal))
        {
            bool isCoastal = sName.Contains("COASTAL", StringComparison.Ordinal) || vName.Contains("COASTAL", StringComparison.Ordinal);
            if (isCoastal)
            {
                if ((sName.Contains("PURCHASE", StringComparison.Ordinal) || vName.Contains("PURCHASE", StringComparison.Ordinal)) &&
                    (sName.Contains("POSSESS", StringComparison.Ordinal) || vName.Contains("POSSESS", StringComparison.Ordinal)))
                    model.TemplateName = "Service-6-Permit-to-PurchasePossess.pdf";
                else if (sName.Contains("PURCHASE", StringComparison.Ordinal) || vName.Contains("PURCHASE", StringComparison.Ordinal))
                    model.TemplateName = "Service-6-Permit-to-Purchase.pdf";
                else if (sName.Contains("POSSESS", StringComparison.Ordinal) || vName.Contains("POSSESS", StringComparison.Ordinal))
                    model.TemplateName = "Service-6-Permit-to-Possess.pdf";
                else if (sName.Contains("PRIVATE", StringComparison.Ordinal) || vName.Contains("PRIVATE", StringComparison.Ordinal))
                    model.TemplateName = "Service-6-Private-Coastal-Station-License.pdf";
                else
                    model.TemplateName = "Service-6-Public-Coastal-Station-License.pdf";
                return;
            }

            if ((sName.Contains("PURCHASE", StringComparison.Ordinal) || vName.Contains("PURCHASE", StringComparison.Ordinal)) &&
                (sName.Contains("POSSESS", StringComparison.Ordinal) || vName.Contains("POSSESS", StringComparison.Ordinal)))
                model.TemplateName = "Service-5-Permit-to-PurchasePossess.pdf";
            else if (sName.Contains("PURCHASE", StringComparison.Ordinal) || vName.Contains("PURCHASE", StringComparison.Ordinal))
                model.TemplateName = "Service-5-Permit-to-Purchase.pdf";
            else if (sName.Contains("POSSESS", StringComparison.Ordinal) || vName.Contains("POSSESS", StringComparison.Ordinal))
                model.TemplateName = "Service-5-Permit-to-Possess.pdf";
            else
                model.TemplateName = "Service-5-Ship-Station-License.pdf";
            return;
        }

        // 8. Cellular / Network / BTS / PTE Radio Station License & Permits (Service-8)
        if (sCode.StartsWith("NTC_1_08", StringComparison.Ordinal) || sCode == "NTC_PTE_PERMITS" ||
            sName.Contains("BTS", StringComparison.Ordinal) || sName.Contains("CELLULAR", StringComparison.Ordinal) ||
            sName.Contains("BASE TRANSCEIVER", StringComparison.Ordinal) || sName.Contains("PUBLIC TELECOMMUNICATIONS", StringComparison.Ordinal))
        {
            if (sName.Contains("STORAGE", StringComparison.Ordinal) || vName.Contains("STORAGE", StringComparison.Ordinal))
                model.TemplateName = "Service-8-Permit-to-Possess-for-Storage-BTS.pdf";
            else if (sName.Contains("BTS", StringComparison.Ordinal) || vName.Contains("BTS", StringComparison.Ordinal))
                model.TemplateName = "Service-8-Radio-Station-License-BTS.pdf";
            else if (sName.Contains("NETWORK", StringComparison.Ordinal) || vName.Contains("NETWORK", StringComparison.Ordinal))
                model.TemplateName = "Service-8-Network-Radio-Station-License.pdf";
            else
                model.TemplateName = "Service-8-Radio-Station-License.pdf";
            return;
        }

        // 9. Construction Permit & License (Service-10)
        if (sCode.StartsWith("NTC_1_10", StringComparison.Ordinal) || sName.Contains("CONSTRUCTION PERMIT", StringComparison.Ordinal) || vName.Contains("CONSTRUCTION PERMIT", StringComparison.Ordinal))
        {
            model.TemplateName = "Service-10-Construction-Permit-And-License.pdf";
            return;
        }

        // 10. Temporary Permit to Demonstrate (Service-13)
        if (sCode.StartsWith("NTC_1_13", StringComparison.Ordinal) || sName.Contains("DEMONSTRATE", StringComparison.Ordinal))
        {
            model.TemplateName = "Service-13-Temporary-Permit-to-Demonstrate.pdf";
            return;
        }

        // 11. Permit to Transport (Service-14)
        if (sCode.StartsWith("NTC_1_14", StringComparison.Ordinal) || (sName.Contains("TRANSPORT", StringComparison.Ordinal) && !sName.Contains("FIXED", StringComparison.Ordinal)))
        {
            model.TemplateName = "Service-14-Permit-To-Transport.pdf";
            return;
        }

        // 12. Commercial / Private Fixed & Land Mobile Radio Station Licenses & Permits (Service-9)
        if (sCode.StartsWith("NTC_1_09", StringComparison.Ordinal) || sCode.StartsWith("NTC_1_11", StringComparison.Ordinal) ||
            sCode == "NTC_FLM_LICENSES" || sCode == "NTC_OTHER_LICENSES" || sCode == "NTC_FLM_PERMITS" ||
            sName.Contains("RADIO STATION", StringComparison.Ordinal) || sName.Contains("FIXED AND LAND MOBILE", StringComparison.Ordinal) ||
            cName.Contains("LICENSE", StringComparison.Ordinal) || cName.Contains("PERMIT", StringComparison.Ordinal))
        {
            if (sName.Contains("DEALER", StringComparison.Ordinal) || vName.Contains("DEALER", StringComparison.Ordinal))
                model.TemplateName = "Service-9-Dealers-Permit.pdf";
            else if ((sName.Contains("PURCHASE", StringComparison.Ordinal) || vName.Contains("PURCHASE", StringComparison.Ordinal)) &&
                     (sName.Contains("POSSESS", StringComparison.Ordinal) || vName.Contains("POSSESS", StringComparison.Ordinal)))
                model.TemplateName = "Service-9-Permit-to-PurchasePossess.pdf";
            else if (sName.Contains("PURCHASE", StringComparison.Ordinal) || vName.Contains("PURCHASE", StringComparison.Ordinal))
                model.TemplateName = (sName.Contains("GOVERNMENT", StringComparison.Ordinal) || sName.Contains("PRIVATE", StringComparison.Ordinal))
                    ? "Service-9-Permit-to-Purchase-for-Private-Government.pdf"
                    : "Service-9-Permit-to-Purchase.pdf";
            else if (sName.Contains("POSSESS", StringComparison.Ordinal) || vName.Contains("POSSESS", StringComparison.Ordinal))
                model.TemplateName = (sName.Contains("GOVERNMENT", StringComparison.Ordinal) || sName.Contains("PRIVATE", StringComparison.Ordinal))
                    ? "Service-9-Permit-to-Possess-for-Private-Government.pdf"
                    : "Service-9-Permit-to-Possess.pdf";
            else if (sName.Contains("TRANSPORT", StringComparison.Ordinal) || vName.Contains("TRANSPORT", StringComparison.Ordinal))
                model.TemplateName = "Service-9-Permit-To-Transport.pdf";
            else
                model.TemplateName = "Service-9-Radio-Station-License.pdf";
            return;
        }

        // Default Title based on DocumentType
        if (model.DocumentType.Equals("Certificate", StringComparison.OrdinalIgnoreCase))
            model.DocumentTitle = $"CERTIFICATE OF {sName}";
        else if (model.DocumentType.Equals("Permit", StringComparison.OrdinalIgnoreCase))
            model.DocumentTitle = $"PERMIT TO {sName}";
        else
            model.DocumentTitle = $"{sName} LICENSE";
    }

    private static void ExtractEquipmentAndTechnicalDetails(List<FormFieldValue> fieldValues, IssuedDocumentModel model)
    {
        var makes = new List<string>();
        var models = new List<string>();
        var serials = new List<string>();
        var frequencies = new List<string>();
        var powers = new List<string>();
        var bandwidths = new List<string>();
        var emissions = new List<string>();
        var antennas = new List<string>();
        var locations = new List<string>();
        var serviceAreas = new List<string>();
        var callSigns = new List<string>();
        var stationClasses = new List<string>();
        int totalUnits = 0;

        string? freqUnitScalar = FindScalarFieldValue(fieldValues, "frequency unit", "freq unit");
        string? bwUnitScalar = FindScalarFieldValue(fieldValues, "bandwidth unit");

        void IngestJsonNode(JsonElement node, Dictionary<string, FormBuilderVisibilityAndOptionResolver.RepeaterColumnRuleInfo>? colRules)
        {
            if (node.ValueKind == JsonValueKind.Array)
            {
                foreach (var item in node.EnumerateArray())
                {
                    if (item.ValueKind == JsonValueKind.Object)
                    {
                        int nestedUnits = 0;
                        ExtractRepeaterRowObject(
                            item,
                            makes, models, serials, frequencies, powers, bandwidths, emissions,
                            antennas, locations, serviceAreas, callSigns, stationClasses, model, ref nestedUnits, colRules);
                        totalUnits += Math.Max(1, nestedUnits);
                    }
                    else if (item.ValueKind == JsonValueKind.String)
                    {
                        var innerRaw = item.GetString()?.Trim();
                        if (!string.IsNullOrWhiteSpace(innerRaw) &&
                            ((innerRaw.StartsWith("[", StringComparison.Ordinal) && innerRaw.EndsWith("]", StringComparison.Ordinal)) ||
                             (innerRaw.StartsWith("{", StringComparison.Ordinal) && innerRaw.EndsWith("}", StringComparison.Ordinal))))
                        {
                            try
                            {
                                using var innerDoc = JsonDocument.Parse(innerRaw);
                                IngestJsonNode(innerDoc.RootElement, colRules);
                            }
                            catch { }
                        }
                    }
                }
            }
            else if (node.ValueKind == JsonValueKind.Object)
            {
                // Unwrap compact Bulk Spreadsheet envelopes: {"__format":"spreadsheet","columns":[...],"rows":[[...]]}
                if (EDGE.Application.Common.Helpers.TabularFieldPayloadHelper.TryEnumerateSpreadsheetRowsAsDictionaries(
                    node,
                    maxRows: 30,
                    out var sheetRows,
                    out var sheetTotalRows))
                {
                    foreach (var rowDict in sheetRows)
                    {
                        var rowJson = JsonSerializer.Serialize(rowDict);
                        using var rowDoc = JsonDocument.Parse(rowJson);
                        int sheetRowUnits = 0;
                        ExtractRepeaterRowObject(
                            rowDoc.RootElement,
                            makes, models, serials, frequencies, powers, bandwidths, emissions,
                            antennas, locations, serviceAreas, callSigns, stationClasses, model, ref sheetRowUnits, colRules);
                    }
                    totalUnits += sheetTotalRows;
                    return;
                }

                // Unwrap repeatable section envelopes: {"__sectionInstances": true, "instances": [...]} or {"__sectionInstances": [...]}
                if (TryGetSectionInstancesArray(node, out var instancesArr))
                {
                    foreach (var inst in instancesArr.EnumerateArray())
                    {
                        IngestJsonNode(inst, colRules);
                    }
                    return;
                }

                int nestedUnits = 0;
                ExtractRepeaterRowObject(
                    node,
                    makes, models, serials, frequencies, powers, bandwidths, emissions,
                    antennas, locations, serviceAreas, callSigns, stationClasses, model, ref nestedUnits, colRules);
                if (nestedUnits > 0) totalUnits += nestedUnits;
            }
        }

        foreach (var f in fieldValues)
        {
            if (string.IsNullOrWhiteSpace(f.Value)) continue;
            var colRules = FormBuilderVisibilityAndOptionResolver.ParseRepeaterColumnRules(f.Field?.ValidationRules);

            var trimmed = UnwrapDoubleEncodedJsonString(f.Value.Trim());
            if ((trimmed.StartsWith("[", StringComparison.Ordinal) && trimmed.EndsWith("]", StringComparison.Ordinal)) ||
                (trimmed.StartsWith("{", StringComparison.Ordinal) && trimmed.EndsWith("}", StringComparison.Ordinal)))
            {
                bool handledAsStructured = false;
                try
                {
                    using var doc = JsonDocument.Parse(trimmed);
                    if (doc.RootElement.ValueKind == JsonValueKind.Array)
                    {
                        // Check if this is an array of objects (repeater) vs array of scalar strings (checkboxes)
                        bool hasObjectItems = doc.RootElement.EnumerateArray().Any(e => e.ValueKind == JsonValueKind.Object);
                        if (hasObjectItems)
                        {
                            IngestJsonNode(doc.RootElement, colRules);
                            handledAsStructured = true;
                        }
                    }
                    else if (doc.RootElement.ValueKind == JsonValueKind.Object)
                    {
                        if (TryGetSectionInstancesArray(doc.RootElement, out var instancesArr))
                        {
                            bool hasStructuredInstances = instancesArr.EnumerateArray().Any(e =>
                                e.ValueKind == JsonValueKind.Object ||
                                e.ValueKind == JsonValueKind.Array ||
                                (e.ValueKind == JsonValueKind.String &&
                                 (e.GetString()?.TrimStart().StartsWith("[", StringComparison.Ordinal) == true ||
                                  e.GetString()?.TrimStart().StartsWith("{", StringComparison.Ordinal) == true)));
                            if (hasStructuredInstances)
                            {
                                IngestJsonNode(doc.RootElement, colRules);
                                handledAsStructured = true;
                            }
                        }
                        else if (TryExtractWrapperOptionText(doc.RootElement) == null)
                        {
                            IngestJsonNode(doc.RootElement, colRules);
                            handledAsStructured = true;
                        }
                    }
                }
                catch
                {
                    // Never copy malformed JSON into printable fields
                    continue;
                }

                if (handledAsStructured) continue;
            }

            var scalarVal = FormBuilderVisibilityAndOptionResolver.ResolveOptionLabel(
                SanitizeScalarText(f.Value),
                f.Field?.ValidationRules);
            if (string.IsNullOrWhiteSpace(scalarVal)) continue;

            var label = (f.CustomLabel ?? f.Field?.Label ?? string.Empty).ToLowerInvariant();
            if (label.Contains("make", StringComparison.Ordinal) && !label.Contains("serial", StringComparison.Ordinal))
                makes.Add(scalarVal);
            else if (label.Contains("model", StringComparison.Ordinal) && !label.Contains("serial", StringComparison.Ordinal))
                models.Add(scalarVal);
            else if (label.Contains("serial", StringComparison.Ordinal))
                serials.Add(scalarVal);
            else if (label.Contains("frequency", StringComparison.Ordinal) &&
                     !label.Contains("unit", StringComparison.Ordinal) &&
                     !label.Contains("band", StringComparison.Ordinal))
            {
                var combinedFreq = !string.IsNullOrWhiteSpace(freqUnitScalar) &&
                                   !scalarVal.Contains(freqUnitScalar, StringComparison.OrdinalIgnoreCase) &&
                                   double.TryParse(scalarVal, out _)
                    ? $"{scalarVal} {freqUnitScalar}"
                    : scalarVal;
                frequencies.Add(combinedFreq);
            }
            else if (label.Contains("power", StringComparison.Ordinal))
                powers.Add(scalarVal);
            else if (label.Contains("bandwidth", StringComparison.Ordinal) && !label.Contains("unit", StringComparison.Ordinal))
            {
                var combinedBw = !string.IsNullOrWhiteSpace(bwUnitScalar) &&
                                 !scalarVal.Contains(bwUnitScalar, StringComparison.OrdinalIgnoreCase) &&
                                 double.TryParse(scalarVal, out _)
                    ? $"{scalarVal} {bwUnitScalar}"
                    : scalarVal;
                bandwidths.Add(combinedBw);
            }
            else if (label.Contains("emission", StringComparison.Ordinal))
                emissions.Add(scalarVal);
            else if (label.Contains("antenna", StringComparison.Ordinal))
                antennas.Add(scalarVal);
        }

        var distinctMakes = makes.Where(s => !string.IsNullOrWhiteSpace(s)).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        var distinctModels = models.Where(s => !string.IsNullOrWhiteSpace(s)).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        var distinctSerials = serials.Where(s => !string.IsNullOrWhiteSpace(s)).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        var distinctFreqs = frequencies.Where(s => !string.IsNullOrWhiteSpace(s)).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        var distinctPowers = powers.Where(s => !string.IsNullOrWhiteSpace(s)).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        var distinctBandwidths = bandwidths.Where(s => !string.IsNullOrWhiteSpace(s)).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        var distinctEmissions = emissions.Where(s => !string.IsNullOrWhiteSpace(s)).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        var distinctAntennas = antennas.Where(s => !string.IsNullOrWhiteSpace(s)).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        var distinctLocations = locations.Where(s => !string.IsNullOrWhiteSpace(s)).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        var distinctServiceAreas = serviceAreas.Where(s => !string.IsNullOrWhiteSpace(s)).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        var distinctCallSigns = callSigns.Where(s => !string.IsNullOrWhiteSpace(s)).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        var distinctStationClasses = stationClasses.Where(s => !string.IsNullOrWhiteSpace(s)).Distinct(StringComparer.OrdinalIgnoreCase).ToList();

        if (distinctMakes.Count > 0 || distinctModels.Count > 0)
        {
            var combinedMakeModel = string.Join(" / ", distinctMakes.Concat(distinctModels).Distinct(StringComparer.OrdinalIgnoreCase));
            model.MakeTypeModel = combinedMakeModel;
            model.EquipmentDetails = combinedMakeModel;
            model.AuthorizedEquipment ??= combinedMakeModel;
        }

        if (distinctSerials.Count > 0)
        {
            model.SerialNumber = EDGE.Application.Common.Helpers.TabularFieldPayloadHelper.JoinWithOverflowSummary(
                distinctSerials, ", ", 15, totalUnits > 15 ? totalUnits : null, "serials");
        }

        if (distinctFreqs.Count > 0)
        {
            var freqSummary = EDGE.Application.Common.Helpers.TabularFieldPayloadHelper.JoinWithOverflowSummary(
                distinctFreqs, ", ", 15, totalUnits > 15 ? totalUnits : null, "frequencies");
            model.FrequencyRange ??= freqSummary;
            model.FrequencyBand ??= freqSummary;
        }

        if (distinctPowers.Count > 0)
        {
            model.PowerOutput ??= EDGE.Application.Common.Helpers.TabularFieldPayloadHelper.JoinWithOverflowSummary(
                distinctPowers, ", ", 15, null, "entries");
        }

        if (distinctBandwidths.Count > 0)
        {
            model.Bandwidth ??= EDGE.Application.Common.Helpers.TabularFieldPayloadHelper.JoinWithOverflowSummary(
                distinctBandwidths, ", ", 15, null, "entries");
        }

        if (distinctEmissions.Count > 0)
        {
            model.EmissionType ??= EDGE.Application.Common.Helpers.TabularFieldPayloadHelper.JoinWithOverflowSummary(
                distinctEmissions, ", ", 15, null, "entries");
        }

        if (distinctAntennas.Count > 0)
        {
            model.ParticularsOfAntenna ??= EDGE.Application.Common.Helpers.TabularFieldPayloadHelper.JoinWithOverflowSummary(
                distinctAntennas, ", ", 15, null, "entries");
        }

        if (distinctLocations.Count > 0)
        {
            model.StationLocation ??= EDGE.Application.Common.Helpers.TabularFieldPayloadHelper.JoinWithOverflowSummary(
                distinctLocations, "; ", 10, null, "locations");
            model.LocationOrServiceArea ??= model.StationLocation;
        }

        if (distinctServiceAreas.Count > 0)
        {
            model.ServiceArea ??= EDGE.Application.Common.Helpers.TabularFieldPayloadHelper.JoinWithOverflowSummary(
                distinctServiceAreas, "; ", 10, null, "areas");
        }

        if (distinctCallSigns.Count > 0)
        {
            model.CallSign ??= EDGE.Application.Common.Helpers.TabularFieldPayloadHelper.JoinWithOverflowSummary(
                distinctCallSigns, ", ", 15, null, "call signs");
        }

        if (distinctStationClasses.Count > 0)
        {
            model.StationClass ??= EDGE.Application.Common.Helpers.TabularFieldPayloadHelper.JoinWithOverflowSummary(
                distinctStationClasses, ", ", 15, null, "classes");
        }

        if (totalUnits > 0)
        {
            model.Quantity = totalUnits.ToString();
            model.NumberOfUnits = totalUnits.ToString();
        }
        else
        {
            var unitsScalar = FindScalarFieldValue(fieldValues, "number of units", "no. of units", "quantity");
            if (!string.IsNullOrWhiteSpace(unitsScalar))
            {
                model.Quantity = unitsScalar;
                model.NumberOfUnits = unitsScalar;
            }
        }

        // Additional structured scalar fields
        model.HoursOfOperation ??= FindScalarFieldValue(fieldValues, "hours of operation");
        model.NatureOfService ??= FindScalarFieldValue(fieldValues, "nature of service", "service nature");
        model.Latitude ??= FindScalarFieldValue(fieldValues, "latitude");
        model.Longitude ??= FindScalarFieldValue(fieldValues, "longitude");
        model.Diameter ??= FindScalarFieldValue(fieldValues, "dish diameter", "diameter");
        model.Polarization ??= FindScalarFieldValue(fieldValues, "polarization");
        model.AzimuthAndAngleOfElevation ??= FindScalarFieldValue(fieldValues, "azimuth", "angle of elevation");
        model.Satellite ??= FindScalarFieldValue(fieldValues, "satellite");
        model.TypeModelDish ??= FindScalarFieldValue(fieldValues, "dish make", "type/model of dish");
        model.LNALNBMakeTypeModel ??= FindScalarFieldValue(fieldValues, "lna/lnb make", "lnb make");
        model.LNALNBRange ??= FindScalarFieldValue(fieldValues, "lna/lnb range", "lnb frequency");
        model.LNALNBSerialNumber ??= FindScalarFieldValue(fieldValues, "lna/lnb serial", "lnb serial");
        model.ReceiverMakeTypeModel ??= FindScalarFieldValue(fieldValues, "receiver make", "receiver model");
        model.ReceiverRange ??= FindScalarFieldValue(fieldValues, "receiver range", "receiver frequency");
        model.ReceiverSerialNumber ??= FindScalarFieldValue(fieldValues, "receiver serial");
        model.ReceiveFrequency ??= FindScalarFieldValue(fieldValues, "received frequency", "receive frequency");
        model.BSDNumber ??= FindScalarFieldValue(fieldValues, "bsd no");
        model.ExamRating ??= FindScalarFieldValueExcluding(fieldValues, new[] { "operating" }, "exam rating", "ratings", "rating", "exam score");
        model.NoOfYears ??= FindScalarFieldValue(fieldValues, "number of years", "no. of years");
        model.SourceOfEquipment ??= FindScalarFieldValue(fieldValues, "name of dealer", "authorized seller", "source of equipment");
        model.AddressOfSource ??= FindScalarFieldValue(fieldValues, "dealer / supplier address", "seller address", "address of source");
        model.PermitToPurchaseNumber ??= FindScalarFieldValue(fieldValues, "permit/rsl no", "permit to purchase");
        model.PlaceOfStorage ??= FindScalarFieldValue(fieldValues, "place of storage", "storage at");
        model.IntendedUseOfEquipment ??= FindScalarFieldValue(fieldValues, "intended use of equipment", "intended use");
        model.ShipName ??= FindScalarFieldValue(fieldValues, "vessel name", "ship name");
        model.ShipType ??= FindScalarFieldValue(fieldValues, "vessel type", "ship type");
        model.RegistrationMark ??= FindScalarFieldValue(fieldValues, "aircraft reg", "registration mark");
        model.TypeOfAircraft ??= FindScalarFieldValue(fieldValues, "aircraft make", "type of aircraft");
        model.OwnerOfAircraft ??= FindScalarFieldValue(fieldValues, "registered owner", "owner of aircraft");
        model.ValueAddedServices ??= FindScalarFieldValue(fieldValues, "value-added services", "service classification");
        model.Origin ??= FindScalarFieldValue(fieldValues, "origin", "from location");
        model.Destination ??= FindScalarFieldValue(fieldValues, "destination", "to location");
        model.ReasonForMovement ??= FindScalarFieldValue(fieldValues, "reason for movement", "purpose of transport");
    }

    private static void ExtractRepeaterRowObject(
        JsonElement item,
        List<string> makes,
        List<string> models,
        List<string> serials,
        List<string> frequencies,
        List<string> powers,
        List<string> bandwidths,
        List<string> emissions,
        List<string> antennas,
        List<string> locations,
        List<string> serviceAreas,
        List<string> callSigns,
        List<string> stationClasses,
        IssuedDocumentModel model,
        ref int nestedEquipmentUnits,
        Dictionary<string, FormBuilderVisibilityAndOptionResolver.RepeaterColumnRuleInfo>? colRules = null)
    {
        foreach (var prop in item.EnumerateObject())
        {
            var normKey = NormalizePropertyKey(prop.Name);

            // Skip hidden per-row conditional repeater columns to match Form Builder & Application Preview
            FormBuilderVisibilityAndOptionResolver.RepeaterColumnRuleInfo? matchedColRule = null;
            if (colRules != null && colRules.TryGetValue(normKey, out matchedColRule))
            {
                if (!FormBuilderVisibilityAndOptionResolver.IsRepeaterColumnVisibleInRow(matchedColRule.VisibilityConditionJson, item))
                {
                    continue;
                }
            }

            // Recurse into nested equipment / serial arrays or objects (including JSON-encoded strings like "equipments": "[{...}]")
            if (TryEnumerateNestedObjects(prop.Value, out var nestedObjects))
            {
                bool isEquipmentList = normKey.Contains("equip", StringComparison.Ordinal) ||
                                       normKey.Contains("unit", StringComparison.Ordinal) ||
                                       normKey.Contains("device", StringComparison.Ordinal) ||
                                       normKey.Contains("serial", StringComparison.Ordinal);
                foreach (var nested in nestedObjects)
                {
                    if (isEquipmentList) nestedEquipmentUnits++;
                    ExtractRepeaterRowObject(
                        nested,
                        makes, models, serials, frequencies, powers, bandwidths, emissions,
                        antennas, locations, serviceAreas, callSigns, stationClasses, model, ref nestedEquipmentUnits, colRules);
                }
                continue;
            }

            var valStr = ExtractJsonElementScalar(prop.Value);
            if (string.IsNullOrWhiteSpace(valStr)) continue;
            if (matchedColRule != null && matchedColRule.OptionMap.Count > 0)
            {
                valStr = FormBuilderVisibilityAndOptionResolver.MapValueUsingOptionMap(valStr, matchedColRule.OptionMap);
            }

            if (normKey is "make" or "maketype" or "maketypemodel" or "makemodel" or "makemodeltype" or "nametypemodel"
                or "brand" or "equipmentmake" or "equipmentname" or "devicetype" or "typeofequipment" or "typeofequipmentdevice"
                or "transceiver")
            {
                makes.Add(valStr);
            }
            else if (normKey is "model" or "typemodel" or "equipmentmodel")
            {
                models.Add(valStr);
            }
            else if (normKey is "sn" or "serialno" or "serialnumber" or "equipmentserials" || normKey.Contains("serial", StringComparison.Ordinal))
            {
                if (normKey.Contains("lnb", StringComparison.Ordinal) || normKey.Contains("lna", StringComparison.Ordinal))
                    model.LNALNBSerialNumber ??= valStr;
                else if (normKey.Contains("receiver", StringComparison.Ordinal) || normKey.Contains("reciever", StringComparison.Ordinal))
                    model.ReceiverSerialNumber ??= valStr;
                else
                    serials.Add(valStr);
            }
            else if (normKey.Contains("freq", StringComparison.Ordinal) && !normKey.Contains("unit", StringComparison.Ordinal))
            {
                if (normKey.Contains("receive", StringComparison.Ordinal) || normKey.Contains("recieve", StringComparison.Ordinal))
                    model.ReceiveFrequency ??= valStr;
                frequencies.Add(valStr);
            }
            else if (normKey.Contains("power", StringComparison.Ordinal))
            {
                powers.Add(valStr);
            }
            else if (normKey.Contains("bandwidth", StringComparison.Ordinal) && !normKey.Contains("unit", StringComparison.Ordinal))
            {
                bandwidths.Add(valStr);
            }
            else if (normKey.Contains("emission", StringComparison.Ordinal))
            {
                emissions.Add(valStr);
            }
            else if (normKey.Contains("antenna", StringComparison.Ordinal))
            {
                antennas.Add(valStr);
            }
            else if (normKey is "exactlocation" or "location" or "siteaddress" or "installationaddress" or "stationaddress" or "baseofoperation"
                     || normKey.Contains("stationlocation", StringComparison.Ordinal))
            {
                locations.Add(valStr);
            }
            else if (normKey is "servicearea" or "areaofoperation" or "coveragearea" or "pointsofcomm")
            {
                serviceAreas.Add(valStr);
            }
            else if (normKey is "callsign" or "preferredcallsign" or "assignedcallsign")
            {
                callSigns.Add(valStr);
            }
            else if (normKey is "classofstation" or "stationclass" or "classofamateur")
            {
                stationClasses.Add(valStr);
            }
            else if (normKey == "latitude")
            {
                model.Latitude ??= valStr;
            }
            else if (normKey == "longitude")
            {
                model.Longitude ??= valStr;
            }
            else if (normKey is "hoursofoperation")
            {
                model.HoursOfOperation ??= valStr;
            }
            else if (normKey is "natureofservice")
            {
                model.NatureOfService ??= valStr;
            }
            else if (normKey is "remarks" or "note" or "notes")
            {
                model.Remarks ??= valStr;
            }
            else if (normKey.Contains("satellite", StringComparison.Ordinal))
            {
                model.Satellite ??= valStr;
            }
            else if (normKey.Contains("diameter", StringComparison.Ordinal))
            {
                model.Diameter ??= valStr;
            }
            else if (normKey.Contains("polarization", StringComparison.Ordinal))
            {
                model.Polarization ??= valStr;
            }
            else if (normKey.Contains("azimuth", StringComparison.Ordinal) || normKey.Contains("elevation", StringComparison.Ordinal))
            {
                model.AzimuthAndAngleOfElevation = string.IsNullOrWhiteSpace(model.AzimuthAndAngleOfElevation)
                    ? valStr
                    : $"{model.AzimuthAndAngleOfElevation} / {valStr}";
            }
            else if (normKey.Contains("lnb", StringComparison.Ordinal) || normKey.Contains("lna", StringComparison.Ordinal))
            {
                if (normKey.Contains("range", StringComparison.Ordinal))
                    model.LNALNBRange ??= valStr;
                else
                    model.LNALNBMakeTypeModel ??= valStr;
            }
            else if (normKey.Contains("receiver", StringComparison.Ordinal) || normKey.Contains("reciever", StringComparison.Ordinal))
            {
                if (normKey.Contains("range", StringComparison.Ordinal))
                    model.ReceiverRange ??= valStr;
                else
                    model.ReceiverMakeTypeModel ??= valStr;
            }
            else if (normKey.Contains("dish", StringComparison.Ordinal))
            {
                model.TypeModelDish ??= valStr;
            }
            else if (normKey is "quantity" or "noofunits" or "numberofunits" or "units" && int.TryParse(valStr, out var parsedQty) && parsedQty > 0)
            {
                nestedEquipmentUnits = Math.Max(nestedEquipmentUnits, parsedQty);
            }
        }
    }

    private static bool TryEnumerateNestedObjects(JsonElement value, out List<JsonElement> nestedObjects)
    {
        nestedObjects = new List<JsonElement>();

        if (value.ValueKind == JsonValueKind.Array)
        {
            foreach (var el in value.EnumerateArray())
            {
                if (el.ValueKind == JsonValueKind.Object)
                {
                    nestedObjects.Add(el.Clone());
                }
            }
            return nestedObjects.Count > 0;
        }

        if (value.ValueKind == JsonValueKind.Object)
        {
            if (TryGetSectionInstancesArray(value, out var instArr))
            {
                foreach (var el in instArr.EnumerateArray())
                {
                    if (el.ValueKind == JsonValueKind.Object)
                    {
                        nestedObjects.Add(el.Clone());
                    }
                }
                return nestedObjects.Count > 0;
            }

            if (TryExtractWrapperOptionText(value) == null)
            {
                nestedObjects.Add(value.Clone());
                return true;
            }
            return false;
        }

        if (value.ValueKind == JsonValueKind.String)
        {
            var raw = UnwrapDoubleEncodedJsonString(value.GetString()?.Trim() ?? string.Empty);
            if ((raw.StartsWith("[", StringComparison.Ordinal) && raw.EndsWith("]", StringComparison.Ordinal)) ||
                (raw.StartsWith("{", StringComparison.Ordinal) && raw.EndsWith("}", StringComparison.Ordinal)))
            {
                try
                {
                    using var nestedDoc = JsonDocument.Parse(raw);
                    return TryEnumerateNestedObjects(nestedDoc.RootElement, out nestedObjects);
                }
                catch
                {
                    return false;
                }
            }
        }

        return false;
    }

    private static bool TryGetSectionInstancesArray(JsonElement obj, out JsonElement instancesArr)
    {
        instancesArr = default;
        if (obj.ValueKind != JsonValueKind.Object) return false;

        if (obj.TryGetProperty("__sectionInstances", out var secProp))
        {
            if (secProp.ValueKind == JsonValueKind.Array)
            {
                instancesArr = secProp;
                return true;
            }
            if (obj.TryGetProperty("instances", out var instProp) && instProp.ValueKind == JsonValueKind.Array)
            {
                instancesArr = instProp;
                return true;
            }
        }

        return false;
    }

    private static string UnwrapDoubleEncodedJsonString(string raw)
    {
        var current = raw;
        for (int i = 0; i < 3; i++)
        {
            if (current.Length >= 2 && current.StartsWith("\"", StringComparison.Ordinal) && current.EndsWith("\"", StringComparison.Ordinal))
            {
                try
                {
                    var unwrapped = JsonSerializer.Deserialize<string>(current);
                    if (!string.IsNullOrWhiteSpace(unwrapped))
                    {
                        current = unwrapped.Trim();
                        continue;
                    }
                }
                catch
                {
                    break;
                }
            }
            break;
        }
        return current;
    }

    private static string? TryExtractWrapperOptionText(JsonElement obj)
    {
        if (obj.ValueKind != JsonValueKind.Object) return null;

        var allowedKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "id", "_id", "key", "uid", "label", "displaylabel", "displayname", "text", "title", "name",
            "value", "code", "description", "elementcode", "elementname", "selected", "checked", "disabled",
            "fee", "amount", "price", "sortorder", "order", "serialnumber", "serial", "serialno", "sn"
        };

        var props = obj.EnumerateObject().ToList();
        if (props.Count == 0) return null;
        if (!props.All(p => allowedKeys.Contains(p.Name))) return null;

        string? ReadProp(params string[] names)
        {
            foreach (var n in names)
            {
                var found = props.FirstOrDefault(p => string.Equals(p.Name, n, StringComparison.OrdinalIgnoreCase));
                if (found.Value.ValueKind == JsonValueKind.String)
                {
                    var s = found.Value.GetString()?.Trim();
                    if (!string.IsNullOrWhiteSpace(s) && !Guid.TryParse(s, out _)) return s;
                }
                else if (found.Value.ValueKind == JsonValueKind.Number)
                {
                    return found.Value.GetRawText();
                }
            }
            return null;
        }

        var code = ReadProp("elementCode", "code");
        var desc = ReadProp("elementName", "description", "name");
        if (!string.IsNullOrWhiteSpace(code) && !string.IsNullOrWhiteSpace(desc))
        {
            return desc.Contains(code, StringComparison.OrdinalIgnoreCase) ? desc : $"{code} - {desc}";
        }

        return ReadProp("label", "displayLabel", "displayName", "text", "title", "elementName", "description", "name", "serialNumber", "serialNo", "serial", "sn", "code", "value");
    }

    private static string? BuildStructuredAddress(
        ApplicantDetail? person,
        CompanyDetail? company,
        string? addressFromFields)
    {
        var segments = new List<string>();
        void AddSegment(string? raw, string? prefix = null)
        {
            if (string.IsNullOrWhiteSpace(raw)) return;
            var clean = raw.Trim();
            if (IsPlaceholderText(clean)) return;
            if (segments.Any(existing => existing.Contains(clean, StringComparison.OrdinalIgnoreCase))) return;
            if (!string.IsNullOrWhiteSpace(prefix) && !clean.StartsWith(prefix, StringComparison.OrdinalIgnoreCase) && !clean.StartsWith("Barangay", StringComparison.OrdinalIgnoreCase))
            {
                segments.Add($"{prefix} {clean}");
            }
            else
            {
                segments.Add(clean);
            }
        }

        if (person != null)
        {
            AddSegment(person.Address);
            AddSegment(person.Barangay?.Name, "Brgy.");
            AddSegment(person.Barangay?.Municipality?.Name);
            AddSegment(person.Barangay?.Municipality?.Province?.Name);
            AddSegment(person.Barangay?.Municipality?.Province?.Region?.Name);
            AddSegment(person.ZipCode);
        }

        if (segments.Count > 0)
        {
            return string.Join(", ", segments);
        }

        if (!string.IsNullOrWhiteSpace(addressFromFields) && !IsPlaceholderText(addressFromFields))
        {
            return addressFromFields.Trim();
        }

        if (!string.IsNullOrWhiteSpace(company?.Address) && !IsPlaceholderText(company.Address))
        {
            return company.Address.Trim();
        }

        return null;
    }

    private static bool IsPlaceholderText(string value)
    {
        var trimmed = value.Trim();
        return trimmed.Length == 0 ||
               trimmed.Equals("N/A", StringComparison.OrdinalIgnoreCase) ||
               trimmed.Equals("NA", StringComparison.OrdinalIgnoreCase) ||
               trimmed.Equals("NONE", StringComparison.OrdinalIgnoreCase) ||
               trimmed.Equals("NULL", StringComparison.OrdinalIgnoreCase) ||
               trimmed == "-" ||
               trimmed == "--" ||
               trimmed == "[]" ||
               trimmed == "{}" ||
               trimmed == "[{}]" ||
               trimmed.Equals("[object Object]", StringComparison.OrdinalIgnoreCase);
    }

    private static string NormalizePropertyKey(string key)
    {
        var sb = new StringBuilder(key.Length);
        foreach (var ch in key)
        {
            if (char.IsLetterOrDigit(ch))
            {
                sb.Append(char.ToLowerInvariant(ch));
            }
        }
        return sb.ToString();
    }

    private static string? ExtractJsonElementScalar(JsonElement el)
    {
        return el.ValueKind switch
        {
            JsonValueKind.String => SanitizeScalarText(el.GetString()),
            JsonValueKind.Number => el.GetRawText(),
            JsonValueKind.True => "Yes",
            JsonValueKind.False => "No",
            JsonValueKind.Array => string.Join(", ", el.EnumerateArray()
                .Select(ExtractJsonElementScalar)
                .Where(s => !string.IsNullOrWhiteSpace(s))),
            JsonValueKind.Object => TryExtractWrapperOptionText(el),
            _ => null
        };
    }

    /// <summary>
    /// Ensures raw JSON form responses (repeater arrays, serialized objects) never leak
    /// verbatim into plain-text fields on issued documents.
    /// Unwraps repeatable __sectionInstances envelopes, option wrapper objects, and
    /// JSON string arrays (e.g. checkbox selections) into readable comma-separated text.
    /// </summary>
    public static string? SanitizeScalarText(string? rawValue)
    {
        if (string.IsNullOrWhiteSpace(rawValue)) return null;
        var trimmed = UnwrapDoubleEncodedJsonString(rawValue.Trim());
        if (IsPlaceholderText(trimmed)) return null;

        if ((trimmed.StartsWith("[", StringComparison.Ordinal) && trimmed.EndsWith("]", StringComparison.Ordinal)) ||
            (trimmed.StartsWith("{", StringComparison.Ordinal) && trimmed.EndsWith("}", StringComparison.Ordinal)))
        {
            try
            {
                using var doc = JsonDocument.Parse(trimmed);
                if (doc.RootElement.ValueKind == JsonValueKind.Array)
                {
                    var scalarItems = new List<string>();
                    foreach (var item in doc.RootElement.EnumerateArray())
                    {
                        if (item.ValueKind == JsonValueKind.String)
                        {
                            var s = SanitizeScalarText(item.GetString());
                            if (!string.IsNullOrWhiteSpace(s)) scalarItems.Add(s);
                        }
                        else if (item.ValueKind == JsonValueKind.Number)
                        {
                            scalarItems.Add(item.GetRawText());
                        }
                        else if (item.ValueKind == JsonValueKind.Object)
                        {
                            var optText = TryExtractWrapperOptionText(item);
                            if (string.IsNullOrWhiteSpace(optText))
                            {
                                // Contains nested multi-column repeater row — do not dump raw JSON as scalar text
                                return null;
                            }
                            scalarItems.Add(optText);
                        }
                        else if (item.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined)
                        {
                            continue;
                        }
                        else
                        {
                            return null;
                        }
                    }

                    return scalarItems.Count > 0 ? string.Join(", ", scalarItems.Distinct(StringComparer.OrdinalIgnoreCase)) : null;
                }

                if (doc.RootElement.ValueKind == JsonValueKind.Object)
                {
                    if (TryGetSectionInstancesArray(doc.RootElement, out var instancesArr))
                    {
                        var vals = instancesArr.EnumerateArray()
                            .Select(ExtractJsonElementScalar)
                            .Where(s => !string.IsNullOrWhiteSpace(s))
                            .Distinct(StringComparer.OrdinalIgnoreCase)
                            .ToList();
                        return vals.Count > 0 ? string.Join(", ", vals) : null;
                    }

                    // Unwrap recognized single-value option/element objects; reject arbitrary raw objects
                    return TryExtractWrapperOptionText(doc.RootElement);
                }

                return null;
            }
            catch
            {
                // Looks like broken/truncated JSON form response
                if (trimmed.StartsWith("[{", StringComparison.Ordinal) || trimmed.StartsWith("{\"", StringComparison.Ordinal))
                {
                    return null;
                }
            }
        }

        return trimmed;
    }

    private static string? FindScalarFieldValue(List<FormFieldValue> fieldValues, params string[] keywords)
    {
        return FindScalarFieldValueExcluding(fieldValues, Array.Empty<string>(), keywords);
    }

    private static string? FindScalarFieldValueExcluding(
        List<FormFieldValue> fieldValues,
        string[] excludeKeywords,
        params string[] keywords)
    {
        // Prioritize keywords in order so exact/high-priority labels win over generic fallbacks
        foreach (var k in keywords)
        {
            foreach (var f in fieldValues)
            {
                if (string.IsNullOrWhiteSpace(f.Value)) continue;

                var customLabel = f.CustomLabel ?? string.Empty;
                var fieldLabel = f.Field?.Label ?? string.Empty;
                var combinedLabel = $"{customLabel} {fieldLabel}";

                if (excludeKeywords.Length > 0 &&
                    excludeKeywords.Any(ex => combinedLabel.Contains(ex, StringComparison.OrdinalIgnoreCase)))
                {
                    continue;
                }

                bool labelMatched =
                    customLabel.Contains(k, StringComparison.OrdinalIgnoreCase) ||
                    fieldLabel.Contains(k, StringComparison.OrdinalIgnoreCase);
                if (!labelMatched) continue;

                var sanitized = FormBuilderVisibilityAndOptionResolver.ResolveOptionLabel(
                    SanitizeScalarText(f.Value),
                    f.Field?.ValidationRules);
                if (!string.IsNullOrWhiteSpace(sanitized))
                {
                    return sanitized;
                }
            }
        }

        return null;
    }

    private static FormFieldValue? FindField(List<FormFieldValue> fieldValues, params string[] keywords)
    {
        foreach (var k in keywords)
        {
            var found = fieldValues.FirstOrDefault(f =>
                !string.IsNullOrWhiteSpace(f.Value) &&
                ((f.CustomLabel != null && f.CustomLabel.Contains(k, StringComparison.OrdinalIgnoreCase)) ||
                 (f.Field?.Label != null && f.Field.Label.Contains(k, StringComparison.OrdinalIgnoreCase))));
            if (found != null) return found;
        }
        return null;
    }

    private static string? ResolveProcessingEvaluatorName(
        IssuedDocumentDetail doc,
        EDGE.Domain.Entities.Application? app)
    {
        if (!string.IsNullOrWhiteSpace(doc.OriginalEvaluatorName))
        {
            return doc.OriginalEvaluatorName.Trim();
        }

        var histories = app?.Histories;
        if (histories == null || histories.Count == 0)
        {
            return null;
        }

        // Prefer the latest evaluation / SOA / endorsement action performed by an Evaluator
        var evaluatorEntry = histories
            .Where(h => !string.IsNullOrWhiteSpace(h.StaffName))
            .OrderByDescending(h => h.Timestamp)
            .FirstOrDefault(h =>
                (!string.IsNullOrWhiteSpace(h.StaffRole) &&
                 h.StaffRole.Contains("Evaluator", StringComparison.OrdinalIgnoreCase)) ||
                (!string.IsNullOrWhiteSpace(h.Action) &&
                 (h.Action.Contains("Evaluat", StringComparison.OrdinalIgnoreCase) ||
                  h.Action.Contains("SOA", StringComparison.OrdinalIgnoreCase) ||
                  h.Action.Contains("Forward", StringComparison.OrdinalIgnoreCase))));

        return evaluatorEntry?.StaffName?.Trim();
    }
}
