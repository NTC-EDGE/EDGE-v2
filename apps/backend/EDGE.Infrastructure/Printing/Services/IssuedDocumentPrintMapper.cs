using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.Json;
using EDGE.Application.Applications.Helpers;
using EDGE.Domain.Entities;
using EDGE.Infrastructure.Printing.Models;

namespace EDGE.Infrastructure.Printing.Services;

/// <summary>
/// Maps database IssuedDocumentDetail and Application entities
/// to a printable IssuedDocumentModel matching statutory NTC standards
/// across Exam, Accreditation, and Certificate categories.
/// </summary>
public static class IssuedDocumentPrintMapper
{
    public static IssuedDocumentModel MapToPrintModel(
        IssuedDocumentDetail doc,
        EDGE.Domain.Entities.Application? app = null)
    {
        var model = new IssuedDocumentModel();

        model.DocumentType = !string.IsNullOrWhiteSpace(doc.DocumentType) ? doc.DocumentType : "License";
        model.FormNumber = doc.FormNumber;
        model.LicenseNumber = doc.LicenseNumber ?? doc.FormNumber;
        model.ReferenceNumber = app?.ReferenceNumber ?? doc.FormNumber;
        model.ApplicationNumber = app?.ApplicationNumber ?? app?.ReferenceNumber;

        // 1. Resolve Service, Variant, and Category
        var appApplicants = app?.ApplicationApplicants ?? Enumerable.Empty<ApplicationApplicant>();
        var primaryService = appApplicants.Select(aa => aa?.Applicant?.Service).FirstOrDefault(s => s != null);
        var primaryVariant = appApplicants.Select(aa => aa?.Applicant?.ServiceVariant).FirstOrDefault(v => v != null);
        var serviceName = primaryService?.Name ?? "Statutory Application";
        var serviceCode = primaryService?.Code ?? string.Empty;
        var categoryName = primaryService?.ServiceCategory?.Name ?? primaryService?.Group ?? string.Empty;

        model.DocumentType = IssuedDocumentTypeHelper.Normalize(doc.DocumentType, serviceName, categoryName);
        model.ServiceName = serviceName;
        model.ServiceCode = serviceCode;
        model.ServiceCategory = !string.IsNullOrWhiteSpace(categoryName) ? categoryName : "Telecommunications";

        // 2. Resolve Applicant / Licensee / Examinee (scoped to doc.ApplicantId for bulk applications)
        var isBulkApp = app != null && (app.SubmissionMode == Domain.Enums.SubmissionMode.Bulk || (app.ApplicationApplicants?.Count ?? 0) > 1);
        var applicant = doc.Applicant
            ?? (doc.ApplicantId.HasValue
                ? app?.ApplicationApplicants?.FirstOrDefault(aa => aa.ApplicantId == doc.ApplicantId.Value)?.Applicant
                : null)
            ?? app?.ApplicationApplicants?.OrderBy(aa => aa.SequenceOrder).Select(aa => aa.Applicant).FirstOrDefault();

        var applicantFieldValues = (app?.FormSubmissions ?? Enumerable.Empty<FormSubmission>())
            .Where(fs => applicant != null && fs.ApplicantId == applicant.Id)
            .SelectMany(fs => fs.FieldValues ?? Enumerable.Empty<FormFieldValue>())
            .ToList();

        if (applicantFieldValues.Count == 0 && !isBulkApp)
        {
            applicantFieldValues = app?.FormSubmissions?.SelectMany(fs => fs.FieldValues ?? Enumerable.Empty<FormFieldValue>()).ToList() ?? new List<FormFieldValue>();
        }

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

        var addressFromFields = FindScalarFieldValue(applicantFieldValues, "complete address", "street address", "address");

        model.LicenseeName = resolvedApplicantName;
        model.CompanyName = isCompanyApplicant ? resolvedCompanyName : null;
        model.AuthorizedRepresentative = repNameFromFields;
        model.Address = (!string.IsNullOrWhiteSpace(applicantPerson?.Address) ? applicantPerson.Address : null)
            ?? (!string.IsNullOrWhiteSpace(addressFromFields) ? addressFromFields : null)
            ?? (!string.IsNullOrWhiteSpace(applicant?.CompanyDetail?.Address) ? applicant.CompanyDetail.Address : null)
            ?? (!isBulkApp ? company?.Address : null)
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

        // Extract Equipment, Station, & Technical Details (including Form Builder Repeater Rows)
        ExtractEquipmentAndTechnicalDetails(allFieldValues, model);

        model.CallSign ??= FindScalarFieldValue(allFieldValues, "call sign", "preferred call sign");
        model.StationClass ??= FindScalarFieldValue(allFieldValues, "station class", "class of station", "class of amateur") ?? "Commercial Station";
        model.FrequencyBand ??= model.FrequencyRange ?? FindScalarFieldValue(allFieldValues, "frequency band", "frequency range", "frequency(ies)", "frequency");
        model.FrequencyRange ??= model.FrequencyBand;

        var locationValue = FindScalarFieldValue(allFieldValues, "station location", "stationlocation", "exact location", "station address", "installation address", "venue");
        model.LocationOrServiceArea = locationValue ?? model.LocationOrServiceArea ?? model.Address;
        model.StationLocation = locationValue ?? model.StationLocation ?? model.LocationOrServiceArea;
        model.ServiceArea ??= FindScalarFieldValue(allFieldValues, "service area", "points of comm", "coverage area") ?? model.LocationOrServiceArea;
        model.ApplicationStatusLabel = primaryVariant?.Type.ToString().ToUpperInvariant() ?? primaryVariant?.Description;

        // 4. Validity & Financial Cross-Reference
        model.IssueDate = doc.IssueDate != default ? doc.IssueDate : (app?.LastModifiedAt ?? DateTime.UtcNow);
        model.ExpiryDate = doc.ExpiryDate ?? (model.IssueDate.AddYears(3));
        model.ValidityPeriod = model.ExpiryDate.HasValue ? $"VALID UNTIL {model.ExpiryDate.Value:MMMM dd, yyyy}".ToUpperInvariant() : "THREE (3) YEARS";
        if (model.ExpiryDate.HasValue && model.ExpiryDate.Value > model.IssueDate)
        {
            var totalDays = Math.Max(1, (int)Math.Round((model.ExpiryDate.Value - model.IssueDate).TotalDays));
            model.ValidityDays = totalDays.ToString();
            model.NoOfYears ??= Math.Max(1, (int)Math.Round(totalDays / 365.25)).ToString();
        }

        var paidOp = app?.OrdersOfPayment?.FirstOrDefault(o => o.Status == Domain.Enums.OpStatus.Paid)
            ?? app?.OrdersOfPayment?.OrderByDescending(o => o.CreatedAt).FirstOrDefault();

        model.OfficialReceiptNumber = doc.OfficialReceiptNumber
            ?? paidOp?.OfficialReceiptNumber;
        model.AmountPaid = paidOp?.AmountDue;
        model.OrAmount = paidOp != null && paidOp.AmountDue > 0 ? paidOp.AmountDue.ToString("N2") : string.Empty;
        model.OrDate = paidOp?.PaidAt?.ToString("MM/dd/yyyy") ?? model.IssueDate.ToString("MM/dd/yyyy");
        var regionalOfficeLabel = !string.IsNullOrWhiteSpace(app?.Office)
            ? app.Office
            : (!string.IsNullOrWhiteSpace(app?.Region?.Name) ? $"NTC {app.Region.Name}" : null);

        model.OrBy = !string.IsNullOrWhiteSpace(regionalOfficeLabel)
            ? $"Special Collecting Officer, {regionalOfficeLabel}"
            : "Special Collecting Officer";

        // 5. Regional & Signatories
        model.QrVerificationCode = doc.QrVerificationCode ?? $"NTC-VERIFY-{doc.Id.ToString("N")[..12].ToUpperInvariant()}";
        model.OfficeName = "NATIONAL TELECOMMUNICATIONS COMMISSION";
        model.RegionalOffice = !string.IsNullOrWhiteSpace(app?.Office)
            ? app.Office
            : (!string.IsNullOrWhiteSpace(app?.Tenant?.Name)
                ? app.Tenant.Name
                : (app?.Region?.Name ?? string.Empty));
        model.PlaceCreated = !string.IsNullOrWhiteSpace(model.RegionalOffice) ? model.RegionalOffice : "Quezon City, Philippines";

        model.SignatoryName = !string.IsNullOrWhiteSpace(doc.IssuedByStaffName)
            ? doc.IssuedByStaffName
            : "REGIONAL DIRECTOR";
        model.SignatoryTitle = "Regional Director / Authorized Signatory";
        model.OriginalEvaluatorName = doc.OriginalEvaluatorName;
        model.EvaluatorName = doc.OriginalEvaluatorName ?? "Licensing Officer";
        model.Remarks = doc.Remarks;
        model.IsAlternateIssuer = doc.IsAlternateIssuer;

        // 6. Template & Category Resolution (Exam, Accreditation, Certificates)
        var variantDesc = primaryVariant?.Description ?? primaryVariant?.Type.ToString();
        ResolveCategoryAndTemplate(model, serviceCode, serviceName, categoryName, variantDesc, allFieldValues);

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
        List<FormFieldValue> fieldValues)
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

            model.Exam = !string.IsNullOrWhiteSpace(serviceName) ? serviceName.ToUpperInvariant() : "COMMERCIAL RADIO OPERATOR EXAMINATION";
            var venueVal = FindScalarFieldValue(fieldValues, "exam venue", "test center", "venue", "place of exam");
            model.ExamVenue = venueVal ?? "NTC Examination Center / Regional Office";

            var examDateVal = FindScalarFieldValue(fieldValues, "exam date", "date of exam", "schedule");
            model.ExamDate = examDateVal ?? model.IssueDate.ToString("MM/dd/yyyy");
            model.ExamTime = FindScalarFieldValue(fieldValues, "exam time", "time of exam") ?? "08:00 AM";

            var elementsVal = FindScalarFieldValue(fieldValues, "selected exam elements", "exam element", "elements", "subjects");
            model.ExamElements = elementsVal ?? "Elements 1, 2, 3, 4";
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
        // 1. Radio Operator Certificates (Service-2-*.pdf)
        if (sCode.StartsWith("NTC_1_02", StringComparison.Ordinal) || sName.Contains("RADIO OPERATOR", StringComparison.Ordinal) || sName.Contains("ROC", StringComparison.Ordinal))
        {
            model.DocumentType = "Certificate";
            model.DocumentTitle = "RADIO OPERATOR CERTIFICATE";

            if (sName.Contains("GROC", StringComparison.Ordinal) || vName.Contains("GROC", StringComparison.Ordinal))
                model.TemplateName = "Service-2-GROC.pdf";
            else if (sName.Contains("RLM", StringComparison.Ordinal) || vName.Contains("RLM", StringComparison.Ordinal))
                model.TemplateName = "Service-2-RLM.pdf";
            else if (sName.Contains("AIRCRAFT", StringComparison.Ordinal) || sName.Contains("RROC", StringComparison.Ordinal) || vName.Contains("AIRCRAFT", StringComparison.Ordinal))
                model.TemplateName = "Service-2-RROC-Aircraft.pdf";
            else if (sName.Contains("SROP-FB", StringComparison.Ordinal) || sName.Contains("FIXED BASE", StringComparison.Ordinal))
                model.TemplateName = "Service-2-SROP-FB.pdf";
            else if (sName.Contains("SROP", StringComparison.Ordinal) || vName.Contains("SROP", StringComparison.Ordinal))
                model.TemplateName = "Service-2-SROP.pdf";
            else if (sName.Contains("TEMPORARY", StringComparison.Ordinal) || vName.Contains("TEMPORARY", StringComparison.Ordinal))
                model.TemplateName = "Service-2-Temporary-ROC.pdf";
            else
                model.TemplateName = "Service-2-ROC.pdf";

            model.Exam = sName;
            return;
        }

        // 2. Amateur Licenses & Amateur Permits (Service-3-*.pdf)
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

        // 3. WDN / SRD / RFID Certificates of Registration (Service-16-*.pdf)
        if (sCode.StartsWith("NTC_1_16", StringComparison.Ordinal) || sCode.StartsWith("NTC_1_19", StringComparison.Ordinal) ||
            sName.Contains("WDN", StringComparison.Ordinal) || sName.Contains("SRD", StringComparison.Ordinal) || sName.Contains("RFID", StringComparison.Ordinal))
        {
            model.DocumentType = "Certificate";
            model.DocumentTitle = "CERTIFICATE OF REGISTRATION";

            bool isDealer = sName.Contains("DEALER", StringComparison.Ordinal) || vName.Contains("DEALER", StringComparison.Ordinal);

            if (sName.Contains("RFID", StringComparison.Ordinal) || vName.Contains("RFID", StringComparison.Ordinal))
                model.TemplateName = isDealer ? "Service-16-Certificate-of-Registration-RFID - Dealer.pdf" : "Service-16-Certificate-of-Registration-RFID.pdf";
            else if (sName.Contains("SRD", StringComparison.Ordinal) || vName.Contains("SRD", StringComparison.Ordinal))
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
            if (sName.Contains("18", StringComparison.Ordinal))
                model.TemplateName = "Service-18-TVRO-Certificate-of-Registration.pdf";
            else if (sName.Contains("19", StringComparison.Ordinal))
                model.TemplateName = "Service-19-TVRO-Certificate-of-Registration.pdf";
            else
                model.TemplateName = "Service-17-TVRO-Certificate-of-Registration.pdf";
            return;
        }

        // 5. Certificate of Exemption / Permit to Import (Service-20)
        if (sCode.StartsWith("NTC_1_20", StringComparison.Ordinal) || sName.Contains("EXEMPTION", StringComparison.Ordinal) || sName.Contains("IMPORT", StringComparison.Ordinal))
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
        int totalUnits = 0;

        foreach (var f in fieldValues)
        {
            if (string.IsNullOrWhiteSpace(f.Value)) continue;

            var trimmed = f.Value.Trim();
            if ((trimmed.StartsWith("[", StringComparison.Ordinal) && trimmed.EndsWith("]", StringComparison.Ordinal)) ||
                (trimmed.StartsWith("{", StringComparison.Ordinal) && trimmed.EndsWith("}", StringComparison.Ordinal)))
            {
                try
                {
                    using var doc = JsonDocument.Parse(trimmed);
                    if (doc.RootElement.ValueKind == JsonValueKind.Array)
                    {
                        foreach (var item in doc.RootElement.EnumerateArray())
                        {
                            if (item.ValueKind != JsonValueKind.Object) continue;
                            totalUnits++;
                            ExtractRepeaterRowObject(item, makes, models, serials, frequencies, powers, bandwidths, emissions, antennas, locations, model);
                        }
                    }
                    else if (doc.RootElement.ValueKind == JsonValueKind.Object)
                    {
                        ExtractRepeaterRowObject(doc.RootElement, makes, models, serials, frequencies, powers, bandwidths, emissions, antennas, locations, model);
                    }
                }
                catch
                {
                    // Never copy malformed JSON into printable fields
                }
                continue;
            }

            var label = (f.CustomLabel ?? f.Field?.Label ?? string.Empty).ToLowerInvariant();
            if (label.Contains("make", StringComparison.Ordinal) && !label.Contains("serial", StringComparison.Ordinal))
                makes.Add(trimmed);
            else if (label.Contains("model", StringComparison.Ordinal) && !label.Contains("serial", StringComparison.Ordinal))
                models.Add(trimmed);
            else if (label.Contains("serial", StringComparison.Ordinal))
                serials.Add(trimmed);
            else if (label.Contains("frequency", StringComparison.Ordinal) && !label.Contains("unit", StringComparison.Ordinal))
                frequencies.Add(trimmed);
            else if (label.Contains("power", StringComparison.Ordinal))
                powers.Add(trimmed);
            else if (label.Contains("bandwidth", StringComparison.Ordinal) && !label.Contains("unit", StringComparison.Ordinal))
                bandwidths.Add(trimmed);
            else if (label.Contains("emission", StringComparison.Ordinal))
                emissions.Add(trimmed);
            else if (label.Contains("antenna", StringComparison.Ordinal))
                antennas.Add(trimmed);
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

        if (distinctMakes.Count > 0 || distinctModels.Count > 0)
        {
            var combinedMakeModel = string.Join(" / ", distinctMakes.Concat(distinctModels).Distinct(StringComparer.OrdinalIgnoreCase));
            model.MakeTypeModel = combinedMakeModel;
            model.EquipmentDetails = combinedMakeModel;
            model.AuthorizedEquipment ??= combinedMakeModel;
        }

        if (distinctSerials.Count > 0)
        {
            model.SerialNumber = string.Join(", ", distinctSerials);
        }

        if (distinctFreqs.Count > 0)
        {
            var freqSummary = string.Join(", ", distinctFreqs);
            model.FrequencyRange ??= freqSummary;
            model.FrequencyBand ??= freqSummary;
        }

        if (distinctPowers.Count > 0)
        {
            model.PowerOutput ??= string.Join(", ", distinctPowers);
        }

        if (distinctBandwidths.Count > 0)
        {
            model.Bandwidth ??= string.Join(", ", distinctBandwidths);
        }

        if (distinctEmissions.Count > 0)
        {
            model.EmissionType ??= string.Join(", ", distinctEmissions);
        }

        if (distinctAntennas.Count > 0)
        {
            model.ParticularsOfAntenna ??= string.Join(", ", distinctAntennas);
        }

        if (distinctLocations.Count > 0)
        {
            model.StationLocation ??= string.Join("; ", distinctLocations);
            model.LocationOrServiceArea ??= model.StationLocation;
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
        model.NatureOfService ??= FindScalarFieldValue(fieldValues, "nature of service");
        model.Latitude ??= FindScalarFieldValue(fieldValues, "latitude");
        model.Longitude ??= FindScalarFieldValue(fieldValues, "longitude");
        model.Diameter ??= FindScalarFieldValue(fieldValues, "diameter");
        model.Polarization ??= FindScalarFieldValue(fieldValues, "polarization");
        model.BSDNumber ??= FindScalarFieldValue(fieldValues, "bsd no");
        model.ExamRating ??= FindScalarFieldValue(fieldValues, "ratings", "rating", "exam score");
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
        IssuedDocumentModel model)
    {
        foreach (var prop in item.EnumerateObject())
        {
            var valStr = ExtractJsonElementScalar(prop.Value);
            if (string.IsNullOrWhiteSpace(valStr)) continue;

            var normKey = NormalizePropertyKey(prop.Name);
            if (normKey is "make" or "maketype" or "maketypemodel" or "brand" or "equipmentmake" or "equipmentname")
            {
                makes.Add(valStr);
            }
            else if (normKey is "model" or "typemodel" or "equipmentmodel")
            {
                models.Add(valStr);
            }
            else if (normKey.Contains("serial", StringComparison.Ordinal))
            {
                serials.Add(valStr);
            }
            else if (normKey.Contains("freq", StringComparison.Ordinal) && !normKey.Contains("unit", StringComparison.Ordinal))
            {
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
            else if (normKey.Contains("stationlocation", StringComparison.Ordinal) || normKey == "location")
            {
                locations.Add(valStr);
            }
            else if (normKey is "classofstation" or "stationclass")
            {
                model.StationClass ??= valStr;
            }
            else if (normKey == "latitude")
            {
                model.Latitude ??= valStr;
            }
            else if (normKey == "longitude")
            {
                model.Longitude ??= valStr;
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
        }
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
            _ => null
        };
    }

    /// <summary>
    /// Ensures raw JSON form responses (repeater arrays, serialized objects) never leak
    /// verbatim into plain-text fields on issued documents.
    /// Converts JSON string arrays (e.g. checkbox selections) to readable comma-separated text.
    /// </summary>
    public static string? SanitizeScalarText(string? rawValue)
    {
        if (string.IsNullOrWhiteSpace(rawValue)) return null;
        var trimmed = rawValue.Trim();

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
                            var s = item.GetString()?.Trim();
                            if (!string.IsNullOrWhiteSpace(s)) scalarItems.Add(s);
                        }
                        else if (item.ValueKind == JsonValueKind.Number)
                        {
                            scalarItems.Add(item.GetRawText());
                        }
                        else
                        {
                            // Contains nested object/repeater row — do not dump raw JSON as scalar text
                            return null;
                        }
                    }

                    return scalarItems.Count > 0 ? string.Join(", ", scalarItems.Distinct(StringComparer.OrdinalIgnoreCase)) : null;
                }

                // Raw JSON object — do not dump verbatim into scalar text fields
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
        foreach (var f in fieldValues)
        {
            if (string.IsNullOrWhiteSpace(f.Value)) continue;
            bool labelMatched = keywords.Any(k =>
                (f.CustomLabel != null && f.CustomLabel.Contains(k, StringComparison.OrdinalIgnoreCase)) ||
                (f.Field?.Label != null && f.Field.Label.Contains(k, StringComparison.OrdinalIgnoreCase)));
            if (!labelMatched) continue;

            var sanitized = SanitizeScalarText(f.Value);
            if (!string.IsNullOrWhiteSpace(sanitized))
            {
                return sanitized;
            }
        }

        return null;
    }

    private static FormFieldValue? FindField(List<FormFieldValue> fieldValues, params string[] keywords)
    {
        return fieldValues.FirstOrDefault(f =>
            !string.IsNullOrWhiteSpace(f.Value) &&
            keywords.Any(k =>
                (f.CustomLabel != null && f.CustomLabel.Contains(k, StringComparison.OrdinalIgnoreCase)) ||
                (f.Field?.Label != null && f.Field.Label.Contains(k, StringComparison.OrdinalIgnoreCase))));
    }
}
