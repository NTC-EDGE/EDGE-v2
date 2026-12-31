using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Printing.Models;

namespace EDGE.Infrastructure.Printing.Services;

/// <summary>
/// Maps database Application entities (with FormFieldValues, ApplicantDetail, CompanyDetail, User,
/// StatementsOfAccount, and OrdersOfPayment) to all 13 official printable NTC Application Form models
/// (plus NTC 1-14 Temporary Permit to Propagate/Demonstrate).
/// </summary>
public static class ApplicationFormPrintMapper
{
    public static string ResolveCanonicalFormCode(EDGE.Domain.Entities.Application app, Guid? applicantId = null)
    {
        var applicant = ResolveApplicant(app, applicantId);
        var service = applicant?.Service
            ?? app.ApplicationApplicants?.Select(aa => aa.Applicant?.Service).FirstOrDefault(s => s != null);
        var variant = applicant?.ServiceVariant
            ?? app.ApplicationApplicants?.Select(aa => aa.Applicant?.ServiceVariant).FirstOrDefault(v => v != null);

        var sId = service?.Id ?? applicant?.ServiceId ?? Guid.Empty;
        var sCode = (service?.Code ?? string.Empty).Trim().ToUpperInvariant().Replace("-", "_");
        var sName = (service?.Name ?? string.Empty).Trim().ToUpperInvariant();
        var cName = (service?.ServiceCategory?.Name ?? service?.Group ?? string.Empty).Trim().ToUpperInvariant();
        var vDesc = (variant?.Description ?? variant?.Type.ToString() ?? string.Empty).Trim().ToUpperInvariant();

        var fieldValues = GetApplicantFieldValues(app, applicant);

        // 1. Direct Service Code checks
        if (sCode == "NTC_1_14")
            return "NTC_1_14";

        if (sCode is "NTC_1_01" or "EXAM_RTG" or "EXAM_RTP" or "EXAM_AMA" or "EXAM_RROC_AC" ||
            sId == Guid.Parse("50000000-0000-0000-0000-000000000001"))
            return "NTC_1_01";

        if (sCode == "NTC_1_02" ||
            sId == Guid.Parse("50000000-0000-0000-0000-000000000002"))
            return "NTC_1_02";

        if (sCode is "NTC_1_03" or "NTC_AMA_LICENSES" ||
            sId == Guid.Parse("50000000-0000-0000-0000-000000000003") ||
            sId == Guid.Parse("50000000-0000-0000-0000-000000000070") ||
            sId == Guid.Parse("50000000-0000-0000-0000-000000000011"))
            return "NTC_1_03";

        if (sCode is "NTC_1_04" or "NTC_MAR_LICENSES" ||
            sId == Guid.Parse("50000000-0000-0000-0000-000000000072") ||
            sId == Guid.Parse("50000000-0000-0000-0000-000000000013"))
            return "NTC_1_04";

        if (sCode is "NTC_1_09" or "NTC_AERO_PERMITS" or "NTC_MAR_PERMITS" or "NTC_FLM_PERMITS" or "NTC_PTE_PERMITS" ||
            sId == Guid.Parse("50000000-0000-0000-0000-000000000009") ||
            sId == Guid.Parse("50000000-0000-0000-0000-000000000060") ||
            sId == Guid.Parse("50000000-0000-0000-0000-000000000061") ||
            sId == Guid.Parse("50000000-0000-0000-0000-000000000062") ||
            sId == Guid.Parse("50000000-0000-0000-0000-000000000063"))
            return "NTC_1_09";

        if (sCode is "NTC_1_11" or "NTC_FLM_LICENSES" or "NTC_AERO_LICENSES" or "NTC_OTHER_LICENSES" ||
            sId == Guid.Parse("50000000-0000-0000-0000-000000000073") ||
            sId == Guid.Parse("50000000-0000-0000-0000-000000000071") ||
            sId == Guid.Parse("50000000-0000-0000-0000-000000000074") ||
            sId == Guid.Parse("50000000-0000-0000-0000-000000000012") ||
            sId == Guid.Parse("50000000-0000-0000-0000-000000000014") ||
            sId == Guid.Parse("50000000-0000-0000-0000-000000000015"))
            return "NTC_1_11";

        if (sCode is "NTC_1_18" or "NTC_EQUIP_PERMITS" or "NTC_MP_PERMITS" ||
            sId == Guid.Parse("50000000-0000-0000-0000-000000000018") ||
            sId == Guid.Parse("50000000-0000-0000-0000-000000000064") ||
            sId == Guid.Parse("50000000-0000-0000-0000-000000000065"))
            return "NTC_1_18";

        if (sCode == "NTC_1_19" ||
            sId == Guid.Parse("50000000-0000-0000-0000-000000000019"))
            return "NTC_1_19";

        if (sCode == "NTC_1_20" ||
            sId == Guid.Parse("50000000-0000-0000-0000-000000000020"))
            return "NTC_1_20";

        if (sCode is "NTC_1_21" or "NTC_COPY_PERMITS" or "NTC_COPY_LICENSES" ||
            sId == Guid.Parse("50000000-0000-0000-0000-000000000021") ||
            sId == Guid.Parse("50000000-0000-0000-0000-000000000066") ||
            sId == Guid.Parse("50000000-0000-0000-0000-000000000076") ||
            sId == Guid.Parse("50000000-0000-0000-0000-000000000017"))
            return "NTC_1_21";

        if (sCode is "NTC_1_22" or "NTC_TVRO_CATV_LICENSES" or "NTC_TVRO_LICENSES" ||
            sId == Guid.Parse("50000000-0000-0000-0000-000000000022") ||
            sId == Guid.Parse("50000000-0000-0000-0000-000000000075") ||
            sId == Guid.Parse("50000000-0000-0000-0000-000000000016"))
            return "NTC_1_22";

        if (sCode == "NTC_1_24" ||
            sId == Guid.Parse("50000000-0000-0000-0000-000000000081"))
            return "NTC_1_24";

        if (sCode == "NTC_1_25" ||
            sId == Guid.Parse("50000000-0000-0000-0000-000000000080"))
            return "NTC_1_25";

        if (sCode == "NTC_REQ_COMPLAINTS")
            return IsBlockingOrUnblocking(app, applicantId) ? "NTC_1_24" : "NTC_1_25";

        // 2. Keyword & Category heuristics
        var allText = $"{sCode} {sName} {cName} {vDesc}";

        if (allText.Contains("BLOCKING") || allText.Contains("UNBLOCKING") || IsBlockingOrUnblocking(app, applicantId))
            return "NTC_1_24";

        if (allText.Contains("COMPLAINT") || allText.Contains("TAPE PRESERVATION") || allText.Contains("SPAM") || allText.Contains("SCAM") ||
            fieldValues.Any(f => MatchesKey(f, "provider_business_name", "complaint_types", "state_briefly_details")))
            return "NTC_1_25";

        if (allText.Contains("CERTIFIED TRUE COPY") || allText.Contains("DUPLICATE COPY") ||
            allText.Contains("COPY OF CERTIFICATES") || allText.Contains("COPY OF LICENSES") || allText.Contains("COPY OF PERMITS") ||
            (applicant?.IncludeDuplicate != true && fieldValues.Any(f => MatchesKey(f, "circumstances", "noOfCopies", "targetCertificateNumber"))))
            return "NTC_1_21";

        if (allText.Contains("TVRO") || allText.Contains("CATV") ||
            fieldValues.Any(f => MatchesKey(f, "tvroEquipment", "tvroAntenna", "tvroSignal")))
            return "NTC_1_22";

        if (allText.Contains("RFID") || allText.Contains("SRD") || allText.Contains("WDN") ||
            fieldValues.Any(f => MatchesKey(f, "devicesDetails", "Registered Devices Details")))
            return "NTC_1_19";

        if (allText.Contains("VALUE-ADDED") || allText.Contains("VALUE ADDED") || allText.Contains("(VAS)") ||
            fieldValues.Any(f => MatchesKey(f, "corVasNo", "valueAddedServices")))
            return "NTC_1_20";

        if (allText.Contains("CPE") || allText.Contains("ACCREDITATION") ||
            allText.Contains("MOBILE PHONE") || allText.Contains("DEALER PERMIT") ||
            allText.Contains("MANUFACTURER PERMIT") || allText.Contains("SERVICE CENTER PERMIT") ||
            allText.Contains("RETAILER/RESELLER") || allText.Contains("PERMIT TO TRANSPORT") ||
            fieldValues.Any(f => MatchesKey(f, "supervisingEngineer", "certificateEctNo", "technicianCertNo")))
            return "NTC_1_18";

        if (allText.Contains("SHIP STATION") || allText.Contains("SHIP EARTH") ||
            allText.Contains("COASTAL STATION") || (allText.Contains("MARITIME") && !allText.Contains("PERMIT")) ||
            fieldValues.Any(f => MatchesKey(f, "vesselName", "imoNumber", "radioOfficers")))
            return "NTC_1_04";

        if (allText.Contains("EXAMINATION") || allText.Contains("ADMISSION SLIP") || cName.Contains("EXAM") ||
            fieldValues.Any(f => MatchesKey(f, "examCategory", "examineeType", "schoolName", "courseDegree")))
            return "NTC_1_01";

        if (allText.Contains("EXCLUDING AMATEUR") || allText.Contains("COMMERCIAL RADIO OPERATOR") ||
            allText.Contains("GOVERNMENT RADIO OPERATOR") || allText.Contains("FOREIGN PILOT") ||
            allText.Contains("SPECIAL RADIO OPERATOR") || allText.Contains("1RTG") || allText.Contains("1PHN") ||
            fieldValues.Any(f => MatchesKey(f, "weight_kg", "height_cm", "employmentStatus", "typeOfCertificate")))
            return "NTC_1_02";

        if ((allText.Contains("AMATEUR") && !allText.Contains("PERMIT TO PURCHASE") && !allText.Contains("PERMIT TO POSSESS") && !allText.Contains("PERMIT TO SELL") && !cName.Contains("PERMIT")) ||
            fieldValues.Any(f => MatchesKey(f, "classOfAmateur", "clubName", "trusteeName")))
            return "NTC_1_03";

        if (allText.Contains("DEMONSTRATE") && allText.Contains("PROPAGATE"))
            return "NTC_1_14";

        if (cName.Contains("PERMIT") || allText.Contains("PERMIT TO PURCHASE") || allText.Contains("PERMIT TO POSSESS") ||
            allText.Contains("PERMIT TO SELL") || allText.Contains("VANITY CALL SIGN") ||
            fieldValues.Any(f => MatchesKey(f, "dealerName", "intendedUseType", "preferredCallSign")))
            return "NTC_1_09";

        if (cName.Contains("LICENSE") || allText.Contains("RADIO STATION LICENSE") || allText.Contains("CONSTRUCTION PERMIT"))
            return "NTC_1_11";

        return "NTC_1_11";
    }

    public static (byte[] PdfBytes, string FileName, string FormCode) PrintApplicationForm(
        EDGE.Domain.Entities.Application app,
        IFormPrintingService printingService,
        Guid? applicantId = null,
        IReadOnlyList<OfficialReceipt>? officialReceipts = null)
    {
        var context = officialReceipts != null
            ? new ApplicationFormPrintContext { OfficialReceipts = officialReceipts }
            : null;
        return PrintApplicationForm(app, printingService, applicantId, context);
    }

    public static (byte[] PdfBytes, string FileName, string FormCode) PrintApplicationForm(
        EDGE.Domain.Entities.Application app,
        IFormPrintingService printingService,
        Guid? applicantId,
        ApplicationFormPrintContext? context,
        string? formCodeOverride = null)
    {
        var officialReceipts = context?.OfficialReceipts;
        var formCode = !string.IsNullOrWhiteSpace(formCodeOverride)
            ? formCodeOverride.Trim().ToUpperInvariant().Replace("-", "_")
            : ResolveCanonicalFormCode(app, applicantId);
        var rawRefCode = app.ApplicationNumber ?? app.ReferenceNumber ?? app.Id.ToString();
        var refCode = SanitizeFileToken(rawRefCode);

        switch (formCode)
        {
            case "NTC_1_01":
            {
                var model = MapToNtc101(app, applicantId, officialReceipts, context);
                return (printingService.PrintNtc101(model), $"NTC_1-01_Exam_Application_{refCode}.pdf", formCode);
            }
            case "NTC_1_02":
            {
                var model = MapToNtc102(app, applicantId, officialReceipts, context);
                return (printingService.PrintNtc102(model), $"NTC_1-02_Operator_Certificate_{refCode}.pdf", formCode);
            }
            case "NTC_1_03":
            {
                var model = MapToNtc103(app, applicantId, officialReceipts, context);
                return (printingService.PrintNtc103(model), $"NTC_1-03_Amateur_Service_{refCode}.pdf", formCode);
            }
            case "NTC_1_04":
            {
                var model = MapToNtc104(app, applicantId, officialReceipts, context);
                return (printingService.PrintNtc104(model), $"NTC_1-04_Maritime_Station_{refCode}.pdf", formCode);
            }
            case "NTC_1_09":
            {
                var model = MapToNtc109(app, applicantId, officialReceipts, context);
                return (printingService.PrintPurchasePossessSellTransfer(model), $"NTC_1-09_Radio_Permit_{refCode}.pdf", formCode);
            }
            case "NTC_1_11":
            {
                var model = MapToNtc111(app, applicantId, officialReceipts, context);
                return (printingService.PrintConstructionPermit(model), $"NTC_1-11_Station_License_{refCode}.pdf", formCode);
            }
            case "NTC_1_14":
            {
                var model = MapToNtc114(app, applicantId, officialReceipts, context);
                return (printingService.PrintNtc114(model), $"NTC_1-14_Demo_Permit_{refCode}.pdf", formCode);
            }
            case "NTC_1_18":
            {
                var model = MapToNtc118(app, applicantId, officialReceipts, context);
                return (printingService.PrintNtc118(model), $"NTC_1-18_Accreditation_Permit_{refCode}.pdf", formCode);
            }
            case "NTC_1_19":
            {
                var model = MapToNtc119(app, applicantId, officialReceipts, context);
                return (printingService.PrintCertificateOfRegistration(model), $"NTC_1-19_Device_Registration_{refCode}.pdf", formCode);
            }
            case "NTC_1_20":
            {
                var model = MapToNtc120(app, applicantId, officialReceipts, context);
                return (printingService.PrintNtc120(model), $"NTC_1-20_VAS_Registration_{refCode}.pdf", formCode);
            }
            case "NTC_1_21":
            {
                var model = MapToNtc121(app, applicantId, officialReceipts, context);
                return (printingService.PrintNtc121(model), $"NTC_1-21_Duplicate_Copy_{refCode}.pdf", formCode);
            }
            case "NTC_1_22":
            {
                var model = MapToNtc122(app, applicantId, officialReceipts, context);
                return (printingService.PrintNtc122(model), $"NTC_1-22_TVRO_CATV_{refCode}.pdf", formCode);
            }
            case "NTC_1_24":
            {
                var model = MapToNtc124(app, applicantId, context);
                return (printingService.PrintNtc124(model), $"NTC_1-24_Affidavit_{refCode}.pdf", formCode);
            }
            case "NTC_1_25":
            default:
            {
                var model = MapToNtc125(app, applicantId, context);
                return (printingService.PrintNtc125(model), $"NTC_1-25_Complaint_{refCode}.pdf", "NTC_1_25");
            }
        }
    }

    public static bool IsRequestOrComplaint(EDGE.Domain.Entities.Application app)
    {
        var primaryService = app.ApplicationApplicants?.Select(aa => aa.Applicant?.Service).FirstOrDefault(s => s != null);
        var primaryVariant = app.ApplicationApplicants?.Select(aa => aa.Applicant?.ServiceVariant).FirstOrDefault(v => v != null);

        var sCode = (primaryService?.Code ?? string.Empty).ToUpperInvariant();
        var sName = (primaryService?.Name ?? string.Empty).ToUpperInvariant();
        var cName = (primaryService?.ServiceCategory?.Name ?? primaryService?.Group ?? string.Empty).ToUpperInvariant();
        var vDesc = (primaryVariant?.Description ?? primaryVariant?.Type.ToString() ?? string.Empty).ToUpperInvariant();

        if (sCode.Contains("NTC_1_24") || sCode.Contains("NTC_1_25") || sCode.Contains("NTC_REQ_COMPLAINTS"))
            return true;

        if (cName.Contains("REQUEST") || cName.Contains("COMPLAINT") || sName.Contains("REQUEST") || sName.Contains("COMPLAINT"))
            return true;

        if (vDesc.Contains("BLOCKING") || vDesc.Contains("UNBLOCKING") || vDesc.Contains("SPAM") || vDesc.Contains("SCAM") || vDesc.Contains("TAPE PRESERVATION"))
            return true;

        var allFieldValues = app.FormSubmissions?
            .Where(fs => fs != null)
            .SelectMany(fs => fs.FieldValues ?? Enumerable.Empty<FormFieldValue>())
            .ToList() ?? new List<FormFieldValue>();
        return allFieldValues.Any(f => MatchesKey(f, "action_requested", "device_particulars", "sim_mobile_numbers", "provider_business_name", "complaint_types", "state_briefly_details"));
    }

    public static bool IsBlockingOrUnblocking(EDGE.Domain.Entities.Application app, Guid? applicantId = null)
    {
        var applicant = ResolveApplicant(app, applicantId);
        var primaryVariant = applicant?.ServiceVariant
            ?? app.ApplicationApplicants?.Select(aa => aa.Applicant?.ServiceVariant).FirstOrDefault(v => v != null);
        var primaryService = applicant?.Service
            ?? app.ApplicationApplicants?.Select(aa => aa.Applicant?.Service).FirstOrDefault(s => s != null);

        var sCode = (primaryService?.Code ?? string.Empty).ToUpperInvariant();
        if (sCode.Contains("NTC_1_24"))
            return true;

        var vDesc = (primaryVariant?.Description ?? primaryVariant?.Type.ToString() ?? string.Empty).ToUpperInvariant();
        if (vDesc.Contains("BLOCKING") || vDesc.Contains("UNBLOCKING"))
            return true;

        var allFieldValues = GetApplicantFieldValues(app, applicant);
        var actionReq = FindFieldValue(allFieldValues, "action_requested", "action requested");
        if (!string.IsNullOrWhiteSpace(actionReq))
            return true;

        var devPart = FindFieldValue(allFieldValues, "device_particulars", "device particulars");
        var simPart = FindFieldValue(allFieldValues, "sim_mobile_numbers", "sim mobile");
        return !string.IsNullOrWhiteSpace(devPart) || !string.IsNullOrWhiteSpace(simPart);
    }

    // =========================================================================
    // 1. NTC 1-01 — Application for Radio Operator Examination
    // =========================================================================
    public static Ntc101Application MapToNtc101(
        EDGE.Domain.Entities.Application app,
        Guid? applicantId = null,
        IReadOnlyList<OfficialReceipt>? officialReceipts = null,
        ApplicationFormPrintContext? context = null)
    {
        var applicant = ResolveApplicant(app, applicantId);
        var fields = GetApplicantFieldValues(app, applicant);
        var person = BuildApplicantPerson(app, applicant, fields);
        var variant = applicant?.ServiceVariant;
        var vDesc = (variant?.Description ?? string.Empty).ToUpperInvariant();

        var school = FirstNonEmpty(
            FindFieldValue(fields, "schoolName", "school / university", "school attended", "education"),
            person.SchoolAttended);
        if (!string.IsNullOrWhiteSpace(school)) person.SchoolAttended = school;

        var course = FirstNonEmpty(
            FindFieldValue(fields, "courseDegree", "course / degree", "course taken"),
            person.CourseTaken);
        if (!string.IsNullOrWhiteSpace(course)) person.CourseTaken = course;

        var yrGrad = FindFieldValue(fields, "yearGraduated", "year graduated");
        if (!string.IsNullOrWhiteSpace(yrGrad) && int.TryParse(yrGrad.Trim(), out var parsedYr))
            person.YearGraduated = parsedYr;

        var rawElementsText = FirstNonEmpty(
            FindFieldValue(fields, "elements", "selected exam elements", "examCategory", "exam category"),
            vDesc) ?? "";
        var elementsText = EDGE.Application.Applications.Common.ElementDisplayResolver.Resolve(
            rawElementsText,
            variant?.ServiceVariantElements) ?? rawElementsText;
        var examCode = ResolveExamCode(elementsText, vDesc);

        var examDateStr = FindFieldValue(fields, "examDate", "date of exam", "schedule");
        var examDate = TryParseDateOnly(examDateStr)
            ?? (app.Schedule != null && app.Schedule.StartDate != default
                ? DateOnly.FromDateTime(app.Schedule.StartDate)
                : DateOnly.FromDateTime(app.CreatedAt != default ? app.CreatedAt.AddDays(14) : DateTime.UtcNow.AddDays(14)));

        var placeOfExam = FirstNonEmpty(
            app.Schedule?.Venue,
            FindFieldValue(fields, "placeOfExam", "place of exam", "examVenue", "venue"),
            app.Office,
            app.Region?.Name,
            "NTC Regional Examination Center")!;

        var scheduleTime = (!string.IsNullOrWhiteSpace(app.Schedule?.StartTime) && !string.IsNullOrWhiteSpace(app.Schedule?.EndTime))
            ? $"{app.Schedule.StartTime} - {app.Schedule.EndTime}"
            : FirstNonEmpty(app.Schedule?.StartTime, "08:00 AM - 12:00 PM")!;

        var specialNeeds = FindFieldValue(fields, "specialNeeds", "special assistance", "assistance");
        var fullName = string.Join(" ", new[] { person.FirstName, person.MiddleName, person.LastName }
            .Where(s => !string.IsNullOrWhiteSpace(s))).Trim();
        if (string.IsNullOrWhiteSpace(fullName)) fullName = ResolveDisplayName(app, applicant, fields);

        var (mailingLine1, mailingLine2) = person.Address.ToTwoLines(maxLine1Chars: 68);
        var authorizedOfficer = FirstNonEmpty(
            context?.AuthorizedOfficerName,
            context?.ConfiguredSignatories?.ExamProctorName,
            context?.RegionalSignatories?.ExamProctorName,
            context?.ConfiguredSignatories?.ChiefEodName,
            context?.RegionalSignatories?.ChiefEodName,
            context?.ConfiguredSignatories?.RegionalDirectorName,
            context?.RegionalSignatories?.RegionalDirectorName);

        return new Ntc101Application
        {
            ApplicationId = app.Id,
            RevisionNo = "03",
            RevisionDate = new DateOnly(2023, 3, 31),
            TypeOfApplication = ResolveTypeOfApplication(variant, fields),
            ExamCode = examCode,
            DateOfExam = examDate,
            ApplicantPerson = person,
            ApplicantPhotoBytes = context?.ApplicantPhotoBytes,
            AssistanceRequest = new AssistanceRequest
            {
                NeedsAssistance = !string.IsNullOrWhiteSpace(specialNeeds) && !specialNeeds.Equals("No", StringComparison.OrdinalIgnoreCase) && !specialNeeds.Equals("None", StringComparison.OrdinalIgnoreCase),
                Details = specialNeeds
            },
            AdmissionSlip = new AdmissionSlip
            {
                ExamineeName = fullName,
                MailingAddressLine1 = mailingLine1,
                MailingAddressLine2 = mailingLine2,
                ExaminationFor = FirstNonEmpty(variant?.Description, applicant?.Service?.Name, "Radio Operator Examination")!,
                PlaceOfExam = placeOfExam,
                DateOfExam = examDate,
                TimeOfExam = scheduleTime,
                AuthorizedOfficer = authorizedOfficer,
                AuthorizedOfficerSignatureBytes = context?.AuthorizedOfficerSignatureBytes
            },
            Payment = BuildPayment(app, applicant, officialReceipts, context),
            Declaration = BuildDeclaration(app, fullName, context)
        };
    }

    // =========================================================================
    // 2. NTC 1-02 — Application for Commercial Radio Operator Certificate
    // =========================================================================
    public static Ntc102Application MapToNtc102(
        EDGE.Domain.Entities.Application app,
        Guid? applicantId = null,
        IReadOnlyList<OfficialReceipt>? officialReceipts = null,
        ApplicationFormPrintContext? context = null)
    {
        var applicant = ResolveApplicant(app, applicantId);
        var fields = GetApplicantFieldValues(app, applicant);
        var basePerson = BuildApplicantPerson(app, applicant, fields);
        var variant = applicant?.ServiceVariant;
        var vDesc = (variant?.Description ?? string.Empty).ToUpperInvariant();

        var person102 = new ApplicantPerson102
        {
            FirstName = basePerson.FirstName,
            MiddleName = basePerson.MiddleName,
            LastName = basePerson.LastName,
            DateOfBirth = basePerson.DateOfBirth,
            Sex = basePerson.Sex,
            Nationality = basePerson.Nationality,
            Address = basePerson.Address,
            ContactNumber = basePerson.ContactNumber,
            Email = basePerson.Email,
            HeightCm = applicant?.ApplicantDetail?.Height,
            WeightKg = applicant?.ApplicantDetail?.Weight
        };

        var heightVal = FindFieldValue(fields, "height_cm", "height");
        if (!string.IsNullOrWhiteSpace(heightVal) && double.TryParse(heightVal, out var h))
            person102.HeightCm = h;

        var weightVal = FindFieldValue(fields, "weight_kg", "weight");
        if (!string.IsNullOrWhiteSpace(weightVal) && double.TryParse(weightVal, out var w))
            person102.WeightKg = w;

        var empStatus = FindFieldValue(fields, "employmentStatus", "employment status") ?? "";
        var empType = FindFieldValue(fields, "employmentType", "employmentLocation") ?? "";
        if (empStatus.Contains("Employed", StringComparison.OrdinalIgnoreCase) && !empStatus.Contains("Unemployed", StringComparison.OrdinalIgnoreCase))
        {
            person102.EmploymentStatus = empType.Contains("Foreign", StringComparison.OrdinalIgnoreCase)
                ? EmploymentStatus.EmployedForeign
                : EmploymentStatus.EmployedLocal;
        }
        else
        {
            person102.EmploymentStatus = EmploymentStatus.Unemployed;
        }

        var certTypeStr = FindFieldValue(fields, "typeOfCertificate", "type of certificate", "elements") ?? vDesc;
        var (certType, otherDetails) = ResolveCertificateType102(certTypeStr, vDesc);

        var fullName = $"{person102.FirstName} {person102.MiddleName} {person102.LastName}".Replace("  ", " ").Trim();
        if (string.IsNullOrWhiteSpace(fullName)) fullName = ResolveDisplayName(app, applicant, fields);

        return new Ntc102Application
        {
            ApplicationId = app.Id,
            RevisionNo = "02",
            RevisionDate = new DateOnly(2023, 3, 31),
            TypeOfApplication = ResolveTypeOfApplication(variant, fields),
            IncludeModification = applicant?.IncludeModification == true || applicant?.SecondaryServiceVariantId != null,
            IncludeDuplicate = applicant?.IncludeDuplicate == true,
            ModificationReason = FindFieldValue(fields, "modificationDueTo", "modificationReason", "modification reason"),
            NoOfYears = ResolveNoOfYears(fields, app, applicant),
            TypeOfCertificate = certType,
            OtherCertificateDetails = otherDetails,
            ApplicantPerson = person102,
            ExamSeminarDetails = new ExamSeminarDetails
            {
                PlaceOfExamSeminar = FindFieldValue(fields, "examSeminarAddress", "placeOfExamSeminar", "seminar / exam address", "place of exam") ?? "",
                Date = TryParseDateOnly(FindFieldValue(fields, "examSeminarDate", "dateOfExamSeminar", "exam date")) ?? DateOnly.FromDateTime(app.CreatedAt),
                Rating = FindFieldValue(fields, "examSeminarRating", "ratings", "rating") ?? ""
            },
            Payment = BuildPayment(app, applicant, officialReceipts, context),
            Declaration = BuildDeclaration(app, fullName, context)
        };
    }

    // =========================================================================
    // 3. NTC 1-03 — Application for Amateur Radio Operator Certificate / License
    // =========================================================================
    public static Ntc103Application MapToNtc103(
        EDGE.Domain.Entities.Application app,
        Guid? applicantId = null,
        IReadOnlyList<OfficialReceipt>? officialReceipts = null,
        ApplicationFormPrintContext? context = null)
    {
        var applicant = ResolveApplicant(app, applicantId);
        var fields = GetApplicantFieldValues(app, applicant);
        var person = BuildApplicantPerson(app, applicant, fields);
        var variant = applicant?.ServiceVariant;
        var vDesc = (variant?.Description ?? string.Empty).ToUpperInvariant();

        var permitTypeStr = FindFieldValue(fields, "permitType", "permit / license type") ?? vDesc;
        var permitType = TypeOfPermitLicenseCert103.AmateurRadioOperatorCertificate;
        if (permitTypeStr.Contains("CLUB", StringComparison.OrdinalIgnoreCase) || vDesc.Contains("CLUB"))
            permitType = TypeOfPermitLicenseCert103.ClubRadioStationLicense;
        else if (permitTypeStr.Contains("FOREIGN", StringComparison.OrdinalIgnoreCase) || permitTypeStr.Contains("TEMPORARY", StringComparison.OrdinalIgnoreCase))
            permitType = TypeOfPermitLicenseCert103.TemporaryPermitForeignVisitor;
        else if (permitTypeStr.Contains("VANITY", StringComparison.OrdinalIgnoreCase) || permitTypeStr.Contains("SPECIAL", StringComparison.OrdinalIgnoreCase))
            permitType = TypeOfPermitLicenseCert103.SpecialPermitVanityCallSign;
        else if (permitTypeStr.Contains("STATION LICENSE", StringComparison.OrdinalIgnoreCase) || vDesc.Contains("STATION LICENSE"))
            permitType = TypeOfPermitLicenseCert103.AmateurRadioStationLicense;

        var classStr = FindFieldValue(fields, "classOfAmateur", "classOfStation", "class of station", "class of amateur") ?? vDesc;
        var stationClass = ClassOfStationAmateur.ClassA;
        if (classStr.Contains("CLASS D", StringComparison.OrdinalIgnoreCase)) stationClass = ClassOfStationAmateur.ClassD;
        else if (classStr.Contains("CLASS C", StringComparison.OrdinalIgnoreCase)) stationClass = ClassOfStationAmateur.ClassC;
        else if (classStr.Contains("CLASS B", StringComparison.OrdinalIgnoreCase)) stationClass = ClassOfStationAmateur.ClassB;

        var fullName = $"{person.FirstName} {person.MiddleName} {person.LastName}".Replace("  ", " ").Trim();
        if (string.IsNullOrWhiteSpace(fullName)) fullName = ResolveDisplayName(app, applicant, fields);

        return new Ntc103Application
        {
            ApplicationId = app.Id,
            RevisionNo = "02",
            RevisionDate = new DateOnly(2023, 3, 31),
            TypeOfApplication = ResolveTypeOfApplication(variant, fields),
            IncludeModification = applicant?.IncludeModification == true || applicant?.SecondaryServiceVariantId != null,
            IncludeDuplicate = applicant?.IncludeDuplicate == true,
            ModificationReason = FindFieldValue(fields, "modificationDueTo", "modificationReason", "modification due to"),
            NoOfYears = ResolveNoOfYears(fields, app, applicant),
            TypeOfPermitLicenseCert = permitType,
            ClassOfStation = stationClass,
            NameOfClub = FindFieldValue(fields, "clubName", "clubDetails", "club name", "amateur club"),
            AssignedFreq = FindFieldValue(fields, "frequencyBands", "frequency", "assigned freq"),
            PreferredCallSigns = FindFieldValue(fields, "preferredCallSign", "preferred call sign"),
            ApplicantPerson = person,
            CallSign = FindFieldValue(fields, "callSign", "call sign", "trusteeCallSign") ?? "",
            AtrocArslNo = FindFieldValue(fields, "licenseNo", "existing license no", "trusteeLicenseNo", "amateurLicenseNo") ?? "",
            Validity = TryParseDateOnly(FindFieldValue(fields, "dateOfExpiry", "license expiry date", "expiryDate")) ?? DateOnly.FromDateTime(app.CreatedAt.AddYears(3)),
            ExamSeminarDetails = new ExamSeminarDetails
            {
                PlaceOfExamSeminar = FindFieldValue(fields, "examSeminarAddress", "placeOfExamSeminar", "seminar / exam address", "place of exam") ?? "",
                Date = TryParseDateOnly(FindFieldValue(fields, "examSeminarDate", "dateOfExamSeminar")) ?? DateOnly.FromDateTime(app.CreatedAt),
                Rating = FindFieldValue(fields, "examSeminarRating", "ratings", "rating") ?? ""
            },
            Equipment = ExtractEquipmentList(app.Id, fields),
            Payment = BuildPayment(app, applicant, officialReceipts, context),
            Declaration = BuildDeclaration(app, fullName, context)
        };
    }

    // =========================================================================
    // 4. NTC 1-04 — Application for Maritime / Ship Radio Station License
    // =========================================================================
    public static Ntc104Application MapToNtc104(
        EDGE.Domain.Entities.Application app,
        Guid? applicantId = null,
        IReadOnlyList<OfficialReceipt>? officialReceipts = null,
        ApplicationFormPrintContext? context = null)
    {
        var applicant = ResolveApplicant(app, applicantId);
        var fields = GetApplicantFieldValues(app, applicant);
        var orgApplicant = BuildApplicantEntity(app, applicant, fields);
        var variant = applicant?.ServiceVariant;
        var vDesc = (variant?.Description ?? string.Empty).ToUpperInvariant();

        var certType = TypeOfPermitLicenseCert104.ShipStationLicense;
        if (vDesc.Contains("SHIP EARTH")) certType = TypeOfPermitLicenseCert104.ShipEarthStationLicense;
        else if (vDesc.Contains("SAFETY RADIO")) certType = TypeOfPermitLicenseCert104.CargoShipSafetyRadioCertificate;
        else if (vDesc.Contains("FERRYING")) certType = TypeOfPermitLicenseCert104.FerryingPermit;
        else if (vDesc.Contains("TEMPORARY")) certType = TypeOfPermitLicenseCert104.TemporaryPermit;

        var vesselCatStr = FindFieldValue(fields, "vesselCategory", "vessel category", "vesselType", "vessel type") ?? "";
        var vesselCategory = VesselCategory.Ship;
        string? otherVesselCategoryDetails = null;
        if (vesselCatStr.Contains("Aircraft", StringComparison.OrdinalIgnoreCase))
        {
            vesselCategory = VesselCategory.Aircraft;
        }
        else if (!string.IsNullOrWhiteSpace(vesselCatStr) &&
                 !vesselCatStr.Contains("Ship", StringComparison.OrdinalIgnoreCase) &&
                 !vesselCatStr.Contains("Vessel", StringComparison.OrdinalIgnoreCase))
        {
            vesselCategory = VesselCategory.Others;
            otherVesselCategoryDetails = vesselCatStr;
        }

        var routeStr = FindFieldValue(fields, "tradingRoute", "trading route") ?? vDesc;
        var route = routeStr.Contains("INTERNATIONAL", StringComparison.OrdinalIgnoreCase) ? TradingRoute.International : TradingRoute.Domestic;

        var operators = ExtractRadioOperators(fields);

        return new Ntc104Application
        {
            ApplicationId = app.Id,
            RevisionNo = "02",
            RevisionDate = new DateOnly(2023, 3, 31),
            TypeOfApplication = ResolveTypeOfApplication(variant, fields),
            IncludeModification = applicant?.IncludeModification == true || applicant?.SecondaryServiceVariantId != null,
            IncludeDuplicate = applicant?.IncludeDuplicate == true,
            ModificationReason = FindFieldValue(fields, "modificationDueTo", "modificationReason", "modification reason"),
            NoOfYears = ResolveNoOfYears(fields, app, applicant),
            TypeOfPermitLicenseCert = certType,
            VesselCategory = vesselCategory,
            OtherVesselCategoryDetails = otherVesselCategoryDetails,
            TradingRoute = route,
            Applicant = orgApplicant,
            ShipDetails = new ShipDetails
            {
                NameOfShipVessel = FindFieldValue(fields, "vesselName", "vessel name") ?? orgApplicant.Name,
                CallSign = FindFieldValue(fields, "callSign", "call sign") ?? "",
                MmsiNo = FindFieldValue(fields, "mmsi", "mmsiNo") ?? "",
                StationLicenseNo = FindFieldValue(fields, "stationLicenseNo", "station license no") ?? "",
                ImoNo = FindFieldValue(fields, "imoNumber", "imo number", "gross tonnage") ?? "",
                Validity = TryParseDateOnly(FindFieldValue(fields, "dateOfExpiry", "expiryDate")) ?? DateOnly.FromDateTime(app.CreatedAt.AddYears(3))
            },
            Equipment = ExtractEquipmentList(app.Id, fields),
            Operators = operators,
            Payment = BuildPayment(app, applicant, officialReceipts, context),
            Declaration = BuildDeclaration(app, orgApplicant.Name, context)
        };
    }

    // =========================================================================
    // 5. NTC 1-09 — Permit to Purchase / Possess / Storage / Sell / Transfer
    // =========================================================================
    public static PurchasePossessSellTransferApplication MapToNtc109(
        EDGE.Domain.Entities.Application app,
        Guid? applicantId = null,
        IReadOnlyList<OfficialReceipt>? officialReceipts = null,
        ApplicationFormPrintContext? context = null)
    {
        var applicant = ResolveApplicant(app, applicantId);
        var fields = GetApplicantFieldValues(app, applicant);
        var orgApplicant = BuildApplicantEntity(app, applicant, fields);
        var variant = applicant?.ServiceVariant;
        var service = applicant?.Service;
        var vDesc = (variant?.Description ?? string.Empty).ToUpperInvariant();
        var sCode = (service?.Code ?? string.Empty).ToUpperInvariant();
        var sName = (service?.Name ?? string.Empty).ToUpperInvariant();

        var specificType = TypeOfApplicationSpecific.Purchase;
        if (vDesc.Contains("STORAGE")) specificType = TypeOfApplicationSpecific.PossessForStorage;
        else if (vDesc.Contains("SELL") || vDesc.Contains("TRANSFER")) specificType = TypeOfApplicationSpecific.SellTransfer;
        else if (vDesc.Contains("POSSESS") && !vDesc.Contains("PURCHASE")) specificType = TypeOfApplicationSpecific.Possess;

        var radioServiceStr = FindFieldValue(fields, "radioService", "typeOfRadioService", "type of radio service") ?? "";
        var radioService = TypeOfRadioService.FixedAndLandMobile;
        if (sCode.Contains("AMA") || sName.Contains("AMATEUR") || vDesc.Contains("AMATEUR") || radioServiceStr.Contains("AMATEUR", StringComparison.OrdinalIgnoreCase)) radioService = TypeOfRadioService.Amateur;
        else if (sCode.Contains("AERO") || sName.Contains("AERONAUTICAL") || vDesc.Contains("AERONAUTICAL") || vDesc.Contains("AIRCRAFT") || radioServiceStr.Contains("AERONAUTICAL", StringComparison.OrdinalIgnoreCase)) radioService = TypeOfRadioService.Aeronautical;
        else if (sCode.Contains("MAR") || sName.Contains("MARITIME") || vDesc.Contains("SHIP") || vDesc.Contains("COASTAL") || radioServiceStr.Contains("MARITIME", StringComparison.OrdinalIgnoreCase)) radioService = TypeOfRadioService.MaritimePublicPrivateCoastal;
        else if (sName.Contains("BROADCAST") || vDesc.Contains("BROADCAST") || radioServiceStr.Contains("BROADCAST", StringComparison.OrdinalIgnoreCase)) radioService = TypeOfRadioService.Broadcast;
        else if (radioServiceStr.Contains("OTHER", StringComparison.OrdinalIgnoreCase)) radioService = TypeOfRadioService.Other;

        var natureStr = FindFieldValue(fields, "natureOfService", "nature of service") ?? vDesc;
        var nature = NatureOfService.CvPrivate;
        if (natureStr.Contains("GOV", StringComparison.OrdinalIgnoreCase) || natureStr.Contains("CO ", StringComparison.OrdinalIgnoreCase))
            nature = NatureOfService.CoGovernment;
        else if (natureStr.Contains("PUBLIC", StringComparison.OrdinalIgnoreCase) || sCode.Contains("PTE"))
            nature = NatureOfService.CpPublicCorrespondence;

        var intendedStr = FindFieldValue(fields, "intendedUseType", "intended use") ?? "";
        var intended = IntendedUse.NewRadioStation;
        if (intendedStr.Contains("Additional Radio Station", StringComparison.OrdinalIgnoreCase)) intended = IntendedUse.AdditionalRadioStation;
        else if (intendedStr.Contains("Additional Radio Equipment", StringComparison.OrdinalIgnoreCase)) intended = IntendedUse.AdditionalEquipment;
        else if (intendedStr.Contains("Change of Equipment", StringComparison.OrdinalIgnoreCase)) intended = IntendedUse.ChangeOfEquipment;
        else if (intendedStr.Contains("Storage", StringComparison.OrdinalIgnoreCase) || vDesc.Contains("STORAGE")) intended = IntendedUse.Storage;
        else if (intendedStr.Contains("Other", StringComparison.OrdinalIgnoreCase)) intended = IntendedUse.Other;

        var stations = ExtractStationsList(app.Id, fields);
        var proposedStation = stations.FirstOrDefault() ?? new Station
        {
            StationId = Guid.NewGuid(),
            ApplicationId = app.Id,
            ExactLocation = FindFieldValue(fields, "stationLocation", "exactLocation", "location") ?? orgApplicant.Address.ToSingleLine(),
            Longitude = FindFieldValue(fields, "longitude") ?? "",
            Latitude = FindFieldValue(fields, "latitude") ?? "",
            PointsOfCommServiceArea = FindFieldValue(fields, "serviceArea", "points of comm") ?? "",
            AssignedFreq = FindFieldValue(fields, "frequency", "frequency(ies)") ?? "",
            BwEmission = $"{FindFieldValue(fields, "bandwidth") ?? ""} {FindFieldValue(fields, "bandwidthUnit") ?? ""} / {FindFieldValue(fields, "emission") ?? ""}".Trim(' ', '/'),
            Configuration = FindFieldValue(fields, "configuration") ?? "",
            DataRate = FindFieldValue(fields, "dataRate", "data rate") ?? "",
            CallSign = FindFieldValue(fields, "callSign", "preferredCallSign", "call sign") ?? "",
            RslNo = FindFieldValue(fields, "permitRslNo", "amateurLicenseNoPermitNo") ?? "",
            Others = FindFieldValue(fields, "remarks", "hoursOfOperation") ?? ""
        };

        return new PurchasePossessSellTransferApplication
        {
            ApplicationId = app.Id,
            RevisionNo = "03",
            RevisionDate = new DateOnly(2023, 3, 31),
            TypeOfApplication = ResolveTypeOfApplication(variant, fields),
            NoOfYears = ResolveNoOfYears(fields, app, applicant),
            Applicant = orgApplicant,
            Equipment = ExtractEquipmentList(app.Id, fields),
            Payment = BuildPayment(app, applicant, officialReceipts, context),
            Declaration = BuildDeclaration(app, orgApplicant.Name, context),
            TypeOfApplicationSpecific = specificType,
            TypeOfRadioService = radioService,
            NatureOfService = nature,
            ClassOfStation = BuildClassOfStation(fields),
            CpcCpcnPaRslNo = FindFieldValue(fields, "permitRslNo", "cpcnPaCaNo", "amateurLicenseNo") ?? "",
            Validity = TryParseDateOnly(FindFieldValue(fields, "dateOfExpiry", "expiryDate")) ?? DateOnly.FromDateTime(app.CreatedAt.AddYears(1)),
            ProposedStation = proposedStation,
            SourceOfEquipment = new SourceOfEquipment
            {
                NameOfDealer = FindFieldValue(fields, "dealerName", "name of dealer") ?? "",
                SellerAddress = FindFieldValue(fields, "dealerAddress", "sellerAddress", "dealer / supplier address") ?? "",
                OrInvoiceNo = FindFieldValue(fields, "orInvoiceNo", "invoiceNumber", "or/invoice") ?? "",
                AuthorizedSellerBuyer = FindFieldValue(fields, "authorizedSellerBuyer", "authorized seller") ?? "",
                PermitRslNo = FindFieldValue(fields, "permitRslNo", "amateurLicenseNoPermitNo") ?? "",
                AmateurLicenseNo = FindFieldValue(fields, "amateurLicenseNo", "amateur license no") ?? ""
            },
            IntendedUse = intended
        };
    }

    // =========================================================================
    // 6. NTC 1-11 — Construction Permit / Radio Station License
    // =========================================================================
    public static ConstructionPermitApplication MapToNtc111(
        EDGE.Domain.Entities.Application app,
        Guid? applicantId = null,
        IReadOnlyList<OfficialReceipt>? officialReceipts = null,
        ApplicationFormPrintContext? context = null)
    {
        var applicant = ResolveApplicant(app, applicantId);
        var fields = GetApplicantFieldValues(app, applicant);
        var orgApplicant = BuildApplicantEntity(app, applicant, fields);
        var variant = applicant?.ServiceVariant;
        var service = applicant?.Service;
        var vDesc = (variant?.Description ?? string.Empty).ToUpperInvariant();
        var sCode = (service?.Code ?? string.Empty).ToUpperInvariant();
        var sName = (service?.Name ?? string.Empty).ToUpperInvariant();

        var subtype = vDesc.Contains("CONSTRUCTION PERMIT")
            ? PermitSubtype.ConstructionPermit
            : PermitSubtype.RadioStationLicense;

        var radioServiceStr = FindFieldValue(fields, "radioService", "typeOfRadioService", "type of radio service") ?? "";
        var radioService = TypeOfRadioService.FixedAndLandMobile;
        if (sCode.Contains("AERO") || sName.Contains("AERONAUTICAL") || vDesc.Contains("AERONAUTICAL") || vDesc.Contains("AIRCRAFT") || radioServiceStr.Contains("AERONAUTICAL", StringComparison.OrdinalIgnoreCase))
            radioService = TypeOfRadioService.Aeronautical;
        else if (sCode.Contains("MAR") || vDesc.Contains("COASTAL") || radioServiceStr.Contains("MARITIME", StringComparison.OrdinalIgnoreCase))
            radioService = TypeOfRadioService.MaritimePublicPrivateCoastal;
        else if (sName.Contains("BROADCAST") || vDesc.Contains("BROADCAST") || radioServiceStr.Contains("BROADCAST", StringComparison.OrdinalIgnoreCase))
            radioService = TypeOfRadioService.Broadcast;
        else if (radioServiceStr.Contains("OTHER", StringComparison.OrdinalIgnoreCase))
            radioService = TypeOfRadioService.Other;

        var natureStr = FindFieldValue(fields, "natureOfService", "nature of service") ?? vDesc;
        var nature = NatureOfService.CvPrivate;
        if (natureStr.Contains("GOV", StringComparison.OrdinalIgnoreCase)) nature = NatureOfService.CoGovernment;
        else if (natureStr.Contains("PUBLIC", StringComparison.OrdinalIgnoreCase)) nature = NatureOfService.CpPublicCorrespondence;

        var stations = ExtractStationsList(app.Id, fields);
        if (stations.Count == 0)
        {
            stations.Add(new Station
            {
                StationId = Guid.NewGuid(),
                ApplicationId = app.Id,
                ExactLocation = FindFieldValue(fields, "stationLocation", "baseOfOperation", "exactLocation") ?? orgApplicant.Address.ToSingleLine(),
                Longitude = FindFieldValue(fields, "longitude") ?? "",
                Latitude = FindFieldValue(fields, "latitude") ?? "",
                PointsOfCommServiceArea = FindFieldValue(fields, "serviceArea", "points of comm") ?? "",
                AssignedFreq = FindFieldValue(fields, "frequency", "frequency(ies)") ?? "",
                BwEmission = $"{FindFieldValue(fields, "bandwidth") ?? ""} / {FindFieldValue(fields, "emission") ?? ""}".Trim(' ', '/'),
                Configuration = FindFieldValue(fields, "configuration") ?? "",
                DataRate = FindFieldValue(fields, "dataRate") ?? "",
                CallSign = FindFieldValue(fields, "callSign", "aircraftRegNo") ?? "",
                RslNo = FindFieldValue(fields, "stationLicenseNo", "permitRslNo") ?? "",
                Validity = DateOnly.FromDateTime(app.CreatedAt.AddYears(3)),
                Others = FindFieldValue(fields, "remarks", "aircraftMakeModel") ?? "",
                Antenna = BuildSingleAntenna(fields)
            });
        }

        return new ConstructionPermitApplication
        {
            ApplicationId = app.Id,
            RevisionNo = "02",
            RevisionDate = new DateOnly(2023, 3, 31),
            TypeOfApplication = ResolveTypeOfApplication(variant, fields),
            IncludeModification = applicant?.IncludeModification == true || applicant?.SecondaryServiceVariantId != null,
            IncludeDuplicate = applicant?.IncludeDuplicate == true,
            ModificationReason = FindFieldValue(fields, "modificationDueTo", "modificationReason", "modification reason"),
            NoOfYears = ResolveNoOfYears(fields, app, applicant),
            Applicant = orgApplicant,
            Equipment = ExtractEquipmentList(app.Id, fields),
            Stations = stations,
            Payment = BuildPayment(app, applicant, officialReceipts, context),
            Declaration = BuildDeclaration(app, orgApplicant.Name, context),
            PermitSubtype = subtype,
            TypeOfRadioService = radioService,
            NatureOfService = nature,
            ClassOfStation = BuildClassOfStation(fields)
        };
    }

    // =========================================================================
    // 7. NTC 1-14 — Temporary Permit to Propagate / Demonstrate
    // =========================================================================
    public static Ntc114Application MapToNtc114(
        EDGE.Domain.Entities.Application app,
        Guid? applicantId = null,
        IReadOnlyList<OfficialReceipt>? officialReceipts = null,
        ApplicationFormPrintContext? context = null)
    {
        var applicant = ResolveApplicant(app, applicantId);
        var fields = GetApplicantFieldValues(app, applicant);
        var orgApplicant = BuildApplicantEntity(app, applicant, fields);
        var stations = ExtractStationsList(app.Id, fields);
        var equipmentList = ExtractEquipmentList(app.Id, fields);

        var natureStr = FindFieldValue(fields, "natureOfService", "nature of service") ?? "";
        var nature114 = NatureOfService114.CV;
        string? natureOther = null;
        if (natureStr.Contains("GOV", StringComparison.OrdinalIgnoreCase) || natureStr.Contains("CO", StringComparison.OrdinalIgnoreCase)) nature114 = NatureOfService114.CO;
        else if (natureStr.Contains("PUBLIC", StringComparison.OrdinalIgnoreCase) || natureStr.Contains("CP", StringComparison.OrdinalIgnoreCase)) nature114 = NatureOfService114.CP;
        else if (!string.IsNullOrWhiteSpace(natureStr) && !natureStr.Contains("PRIVATE", StringComparison.OrdinalIgnoreCase) && !natureStr.Contains("CV", StringComparison.OrdinalIgnoreCase))
        {
            nature114 = NatureOfService114.Others;
            natureOther = natureStr;
        }

        var radioStr = FindFieldValue(fields, "radioService", "typeOfRadioService", "type of radio service") ?? "";
        var radio114 = TypeOfRadioService114.FixedAndLandMobile;
        string? radioOther = null;
        if (radioStr.Contains("AERONAUTICAL", StringComparison.OrdinalIgnoreCase)) radio114 = TypeOfRadioService114.Aeronautical;
        else if (radioStr.Contains("BROADCAST", StringComparison.OrdinalIgnoreCase)) radio114 = TypeOfRadioService114.Broadcast;
        else if (!string.IsNullOrWhiteSpace(radioStr) && !radioStr.Contains("FIXED", StringComparison.OrdinalIgnoreCase) && !radioStr.Contains("LAND", StringComparison.OrdinalIgnoreCase))
        {
            radio114 = TypeOfRadioService114.Others;
            radioOther = radioStr;
        }

        return new Ntc114Application
        {
            ApplicationId = app.Id,
            RevisionNo = "02",
            RevisionDate = new DateOnly(2023, 3, 31),
            NatureOfService = nature114,
            NatureOfServiceOther = natureOther,
            TypeOfRadioService = radio114,
            TypeOfRadioServiceOther = radioOther,
            ClassOfStation = BuildClassOfStation(fields),
            Applicant = orgApplicant,
            ProposedStation = stations.FirstOrDefault() ?? new Station
            {
                StationId = Guid.NewGuid(),
                ApplicationId = app.Id,
                ExactLocation = FindFieldValue(fields, "stationLocation", "exactLocation") ?? orgApplicant.Address.ToSingleLine(),
                Longitude = FindFieldValue(fields, "longitude") ?? "",
                Latitude = FindFieldValue(fields, "latitude") ?? "",
                PointsOfCommServiceArea = FindFieldValue(fields, "serviceArea") ?? "",
                AssignedFreq = FindFieldValue(fields, "frequency") ?? "",
                BwEmission = $"{FindFieldValue(fields, "bandwidth") ?? ""} / {FindFieldValue(fields, "emission") ?? ""}".Trim(' ', '/'),
                DataRate = FindFieldValue(fields, "dataRate") ?? "",
                Others = FindFieldValue(fields, "remarks") ?? ""
            },
            Equipment = equipmentList.FirstOrDefault() ?? new Equipment
            {
                EquipmentId = Guid.NewGuid(),
                ApplicationId = app.Id,
                Make = FindFieldValue(fields, "makeModel", "makeTypeModel") ?? "Radio Transceiver",
                SerialNumber = FindFieldValue(fields, "serialNumber") ?? "",
                PowerOutput = FindFieldValue(fields, "powerOutput") ?? "",
                FrequencyRange = FindFieldValue(fields, "frequencyRange", "frequency") ?? ""
            },
            Payment = BuildPayment(app, applicant, officialReceipts, context),
            Declaration = BuildDeclaration(app, orgApplicant.Name, context)
        };
    }

    // =========================================================================
    // 8. NTC 1-18 — CPE Supplier Accreditation & Dealer/Mfg/Service Center Permit
    // =========================================================================
    public static Ntc118Application MapToNtc118(
        EDGE.Domain.Entities.Application app,
        Guid? applicantId = null,
        IReadOnlyList<OfficialReceipt>? officialReceipts = null,
        ApplicationFormPrintContext? context = null)
    {
        var applicant = ResolveApplicant(app, applicantId);
        var fields = GetApplicantFieldValues(app, applicant);
        var orgApplicant = BuildApplicantEntity(app, applicant, fields);
        var variant = applicant?.ServiceVariant;
        var service = applicant?.Service;
        var vDesc = (variant?.Description ?? string.Empty).ToUpperInvariant();
        var sCode = (service?.Code ?? string.Empty).ToUpperInvariant();
        var sName = (service?.Name ?? string.Empty).ToUpperInvariant();

        var cat = new PermitCategorySelection();
        if (sCode == "NTC_1_18" || sName.Contains("CUSTOMER PREMISES") || sName.Contains("CPE") || vDesc.Contains("CPE"))
        {
            cat.CpeSupplierAccreditation = true;
        }
        else if (sCode == "NTC_MP_PERMITS" || sName.Contains("MOBILE PHONE"))
        {
            cat.MobilePhoneCategory = true;
            if (vDesc.Contains("RETAILER") || vDesc.Contains("RESELLER")) cat.MpRetailerReseller = true;
            else if (vDesc.Contains("SERVICE CENTER")) cat.MpServiceCenter = true;
            else cat.MpDealer = true;
        }
        else
        {
            cat.RceCategory = true;
            if (vDesc.Contains("MANUFACTURER")) cat.RceManufacturer = true;
            else if (vDesc.Contains("SERVICE CENTER")) cat.RceServiceCenter = true;
            else
            {
                cat.RceDealer = true;
                var dealerSubStr = FindFieldValue(fields, "dealerType", "equipmentCategory", "equipment type") ?? vDesc;
                if (dealerSubStr.Contains("WDN", StringComparison.OrdinalIgnoreCase) ||
                    dealerSubStr.Contains("SRD", StringComparison.OrdinalIgnoreCase) ||
                    dealerSubStr.Contains("RFID", StringComparison.OrdinalIgnoreCase))
                {
                    cat.RceDealerWdnIndoorSrdRfid = true;
                }
                else
                {
                    cat.RceDealerTransceiver = true;
                }
            }
        }

        return new Ntc118Application
        {
            ApplicationId = app.Id,
            RevisionNo = "02",
            RevisionDate = new DateOnly(2023, 3, 31),
            TypeOfApplication = ResolveTypeOfApplication(variant, fields),
            IncludeModification = applicant?.IncludeModification == true || applicant?.SecondaryServiceVariantId != null,
            IncludeDuplicate = applicant?.IncludeDuplicate == true,
            ModificationReason = FindFieldValue(fields, "modificationDueTo", "modificationReason", "modification reason"),
            PermitCategory = cat,
            Applicant = orgApplicant,
            EntityTypeOther = orgApplicant.TypeOfEntity == EntityType.Other ? FindFieldValue(fields, "entityTypeOther", "otherEntityType", "entity type") : null,
            ExistingPermitNo = FindFieldValue(fields, "permitNo", "licenseNo", "permitRslNo"),
            ExistingPermitValidity = TryParseDateOnly(FindFieldValue(fields, "dateOfExpiry", "expiryDate")) ?? default,
            SupervisingEngineer = new RequiredPersonnel
            {
                Name = FindFieldValue(fields, "supervisingEngineer", "supervising engineer") ?? "",
                LicenseNo = FindFieldValue(fields, "certificateEctNo", "certificate/ect no") ?? "",
                ValidityDate = TryParseDateOnly(FindFieldValue(fields, "certificateEctExpiryDate", "ect no. date of expiry")) ?? default
            },
            Technician = new RequiredPersonnel
            {
                Name = FindFieldValue(fields, "technicianName", "technician name") ?? "",
                LicenseNo = FindFieldValue(fields, "technicianCertNo", "certificate/number") ?? "",
                ValidityDate = TryParseDateOnly(FindFieldValue(fields, "technicianExpiryDate", "certificate/number date of expiry")) ?? default
            },
            Payment = BuildPayment(app, applicant, officialReceipts, context),
            Declaration = BuildDeclaration(app, orgApplicant.Name, context)
        };
    }

    // =========================================================================
    // 9. NTC 1-19 — Certificate of Registration (RFID / SRD / WDN Devices)
    // =========================================================================
    public static CertificateOfRegistrationApplication MapToNtc119(
        EDGE.Domain.Entities.Application app,
        Guid? applicantId = null,
        IReadOnlyList<OfficialReceipt>? officialReceipts = null,
        ApplicationFormPrintContext? context = null)
    {
        var applicant = ResolveApplicant(app, applicantId);
        var fields = GetApplicantFieldValues(app, applicant);
        var orgApplicant = BuildApplicantEntity(app, applicant, fields);
        var variant = applicant?.ServiceVariant;

        var devTypeStr = FindFieldValue(fields, "deviceType", "device / equipment type") ?? "";
        var devType = EquipmentDeviceType.Rfid;
        if (devTypeStr.Contains("WDN", StringComparison.OrdinalIgnoreCase) || devTypeStr.Contains("Wireless Data", StringComparison.OrdinalIgnoreCase))
            devType = EquipmentDeviceType.WdnIndoor;
        else if (devTypeStr.Contains("SRD", StringComparison.OrdinalIgnoreCase) || devTypeStr.Contains("Short Range Device", StringComparison.OrdinalIgnoreCase))
            devType = EquipmentDeviceType.Srd;
        else if (devTypeStr.Contains("SRRS", StringComparison.OrdinalIgnoreCase))
            devType = EquipmentDeviceType.Srrs;
        else if (devTypeStr.Contains("Trunked", StringComparison.OrdinalIgnoreCase))
            devType = EquipmentDeviceType.PublicTrunkedRadioMobilePortable;

        var devices = ExtractDevices119(fields);

        return new CertificateOfRegistrationApplication
        {
            ApplicationId = app.Id,
            RevisionNo = "02",
            RevisionDate = new DateOnly(2023, 3, 31),
            TypeOfApplication = ResolveTypeOfApplication(variant, fields),
            Applicant = orgApplicant,
            EquipmentDeviceType = devType,
            PermitToImportNo = FindFieldValue(fields, "permitRslNo", "permit to import") ?? "",
            InvoiceNo = FindFieldValue(fields, "invoiceNumber", "orInvoiceNo", "invoice number") ?? "",
            CpcnPaRslNo = FindFieldValue(fields, "cpcnPaCaNo", "dtiSecRegistration") ?? "",
            Validity = TryParseDateOnly(FindFieldValue(fields, "dateOfExpiry", "expiryDate")) ?? DateOnly.FromDateTime(app.CreatedAt.AddYears(3)),
            Devices = devices,
            Payment = BuildPayment(app, applicant, officialReceipts, context),
            Declaration = BuildDeclaration(app, orgApplicant.Name, context)
        };
    }

    // =========================================================================
    // 10. NTC 1-20 — Certificate of Registration (VAS / VOIP / PCSOTSP)
    // =========================================================================
    public static Ntc120Application MapToNtc120(
        EDGE.Domain.Entities.Application app,
        Guid? applicantId = null,
        IReadOnlyList<OfficialReceipt>? officialReceipts = null,
        ApplicationFormPrintContext? context = null)
    {
        var applicant = ResolveApplicant(app, applicantId);
        var fields = GetApplicantFieldValues(app, applicant);
        var orgApplicant = BuildApplicantEntity(app, applicant, fields);
        var variant = applicant?.ServiceVariant;

        var svcClassStr = FindFieldValue(fields, "serviceClassification", "valueAddedServices") ?? "";
        var isPcsotsp = svcClassStr.Contains("PCSOTSP", StringComparison.OrdinalIgnoreCase);
        var isVoipReseller = svcClassStr.Contains("RESELLER", StringComparison.OrdinalIgnoreCase);
        var isVoipProvider = svcClassStr.Contains("VOIP", StringComparison.OrdinalIgnoreCase) && !isVoipReseller;
        var isVas = svcClassStr.Contains("VAS", StringComparison.OrdinalIgnoreCase) ||
                    svcClassStr.Contains("VALUE-ADDED", StringComparison.OrdinalIgnoreCase) ||
                    svcClassStr.Contains("VALUE ADDED", StringComparison.OrdinalIgnoreCase) ||
                    (!isPcsotsp && !isVoipProvider && !isVoipReseller);

        var regCat = new RegistrationCategory120
        {
            PcsotspProvider = isPcsotsp,
            VoipProvider = isVoipProvider,
            VoipReseller = isVoipReseller,
            VasProvider = isVas
        };

        var vasStr = FindFieldValue(fields, "valueAddedServices", "value-added services") ?? "";
        var vasOthersSpec = FindFieldValue(fields, "otherVasServices", "vasOthersSpecify", "others_specify", "other value-added");
        var vas = new VasServicesSelection
        {
            MessagingService = vasStr.Contains("Messaging", StringComparison.OrdinalIgnoreCase) || (string.IsNullOrWhiteSpace(vasStr) && string.IsNullOrWhiteSpace(vasOthersSpec)),
            ContentAndProgramService = vasStr.Contains("Content", StringComparison.OrdinalIgnoreCase),
            AudioConferencing = vasStr.Contains("Audio Conferencing", StringComparison.OrdinalIgnoreCase),
            AudiotextService = vasStr.Contains("Audiotext", StringComparison.OrdinalIgnoreCase),
            AudioAndVideoConferencing = vasStr.Contains("Video", StringComparison.OrdinalIgnoreCase),
            FacsimileService = vasStr.Contains("Facsimile", StringComparison.OrdinalIgnoreCase),
            VoiceMailService = vasStr.Contains("Voice", StringComparison.OrdinalIgnoreCase),
            VirtualPrivateNetworkService = vasStr.Contains("VPN", StringComparison.OrdinalIgnoreCase) || vasStr.Contains("Virtual Private", StringComparison.OrdinalIgnoreCase),
            ElectronicMailService = vasStr.Contains("Mail", StringComparison.OrdinalIgnoreCase),
            HostingService = vasStr.Contains("Hosting", StringComparison.OrdinalIgnoreCase),
            InformationService = vasStr.Contains("Information", StringComparison.OrdinalIgnoreCase),
            ElectronicGamingServices = vasStr.Contains("Gaming", StringComparison.OrdinalIgnoreCase),
            ApplicationService = vasStr.Contains("Application", StringComparison.OrdinalIgnoreCase),
            Others = vasStr.Contains("Other", StringComparison.OrdinalIgnoreCase) || !string.IsNullOrWhiteSpace(vasOthersSpec),
            OthersSpecify = vasOthersSpec
        };

        var knownOther = FindFieldValue(fields, "knownByAnotherName", "known by other name") ?? "";
        var otherTrade = FindFieldValue(fields, "otherTradeName", "please specify");

        return new Ntc120Application
        {
            ApplicationId = app.Id,
            RevisionNo = "02",
            RevisionDate = new DateOnly(2023, 3, 31),
            TypeOfApplication = ResolveTypeOfApplication(variant, fields),
            IncludeModification = applicant?.IncludeModification == true || applicant?.SecondaryServiceVariantId != null,
            IncludeDuplicate = applicant?.IncludeDuplicate == true,
            ModificationReason = FindFieldValue(fields, "modificationDueTo", "modificationReason", "modification reason"),
            RegistrationCategory = regCat,
            Applicant = orgApplicant,
            EntityTypeOther = orgApplicant.TypeOfEntity == EntityType.Other ? FindFieldValue(fields, "entityTypeOther", "otherEntityType", "entity type") : null,
            CpcnPaCaNo = FindFieldValue(fields, "cpcnPaCaNo", "cpcn / pa / ca no") ?? "",
            CpcnPaCaValidity = TryParseDateOnly(FindFieldValue(fields, "cpcnDateOfExpiry", "cpcn / pa / ca no. date of expiry")) ?? default,
            CorNo = FindFieldValue(fields, "corVasNo", "cor / vas no") ?? "",
            CorValidity = TryParseDateOnly(FindFieldValue(fields, "corVasExpiryDate", "cor / vas no. date of expiry")) ?? default,
            FormerNameInfo = new FormerNameInfo
            {
                IsKnownByFormerName = knownOther.Equals("Yes", StringComparison.OrdinalIgnoreCase) || !string.IsNullOrWhiteSpace(otherTrade),
                FormerName = otherTrade
            },
            VasServices = vas,
            Payment = BuildPayment(app, applicant, officialReceipts, context),
            Declaration = BuildDeclaration(app, orgApplicant.Name, context)
        };
    }

    // =========================================================================
    // 11. NTC 1-21 — Certified True Copy / Duplicate Copy
    // =========================================================================
    public static Ntc121Application MapToNtc121(
        EDGE.Domain.Entities.Application app,
        Guid? applicantId = null,
        IReadOnlyList<OfficialReceipt>? officialReceipts = null,
        ApplicationFormPrintContext? context = null)
    {
        var applicant = ResolveApplicant(app, applicantId);
        var fields = GetApplicantFieldValues(app, applicant);
        var person = BuildApplicantPerson(app, applicant, fields);
        var variant = applicant?.ServiceVariant;

        var docType = FindFieldValue(fields, "targetCertificateType", "targetPermitType", "targetService", "detailsService")
            ?? variant?.Description
            ?? applicant?.Service?.Name
            ?? "Permit / License / Certificate";

        var docNo = FindFieldValue(fields, "targetCertificateNumber", "permitNo", "permitRslNo", "licenseNo", "callSign")
            ?? app.ApplicationNumber
            ?? app.ReferenceNumber
            ?? "";

        var fullName = $"{person.FirstName} {person.MiddleName} {person.LastName}".Replace("  ", " ").Trim();
        if (string.IsNullOrWhiteSpace(fullName)) fullName = ResolveDisplayName(app, applicant, fields);

        return new Ntc121Application
        {
            ApplicationId = app.Id,
            RevisionNo = "02",
            RevisionDate = new DateOnly(2023, 3, 31),
            ApplicantPerson = person,
            CircumstancesOfLossMutilation = FindFieldValue(fields, "circumstancesOfLoss", "circumstances", "circumstances relating to lost") ?? (variant?.Description ?? "Certified True Copy / Duplicate Request"),
            PermitLicenseCertType = docType,
            PermitLicenseCertNo = docNo,
            PermitLicenseCertValidity = TryParseDateOnly(FindFieldValue(fields, "dateOfExpiry", "expiryDate")) ?? DateOnly.FromDateTime(app.CreatedAt.AddYears(1)),
            Payment = BuildPayment(app, applicant, officialReceipts, context),
            Declaration = BuildDeclaration(app, fullName, context)
        };
    }

    // =========================================================================
    // 12. NTC 1-22 — TVRO Registration Certificate / TVRO & CATV Station License
    // =========================================================================
    public static Ntc122Application MapToNtc122(
        EDGE.Domain.Entities.Application app,
        Guid? applicantId = null,
        IReadOnlyList<OfficialReceipt>? officialReceipts = null,
        ApplicationFormPrintContext? context = null)
    {
        var applicant = ResolveApplicant(app, applicantId);
        var fields = GetApplicantFieldValues(app, applicant);
        var orgApplicant = BuildApplicantEntity(app, applicant, fields);
        var variant = applicant?.ServiceVariant;
        var vDesc = (variant?.Description ?? string.Empty).ToUpperInvariant();

        var licType = TypeOfLicenseCert122.TvroRegistrationCert;
        if (vDesc.Contains("CATV")) licType = TypeOfLicenseCert122.CatvStationLicense;
        else if (vDesc.Contains("STATION LICENSE")) licType = TypeOfLicenseCert122.TvroStationLicense;

        var classStr = FindFieldValue(fields, "applicantClassification", "classification") ?? vDesc;
        var classification = ClassificationOfApplicant122.CommercialBroadcasting;
        string? classOtherDetails = null;
        if (classStr.Contains("NON-COMMERCIAL", StringComparison.OrdinalIgnoreCase)) classification = ClassificationOfApplicant122.NonCommercial;
        else if (classStr.Contains("CATV", StringComparison.OrdinalIgnoreCase)) classification = ClassificationOfApplicant122.Catv;
        else if (classStr.Contains("OTHER", StringComparison.OrdinalIgnoreCase))
        {
            classification = ClassificationOfApplicant122.Others;
            classOtherDetails = FindFieldValue(fields, "classificationOther", "othersSpecify", "please specify");
        }

        var tvroEq = ExtractTvroEquipment(fields);
        var tvroAnt = ExtractTvroAntenna(fields);
        var tvroSig = ExtractTvroSignal(fields);

        return new Ntc122Application
        {
            ApplicationId = app.Id,
            RevisionNo = "02",
            RevisionDate = new DateOnly(2023, 3, 31),
            TypeOfApplication = ResolveTypeOfApplication(variant, fields),
            IncludeModification = applicant?.IncludeModification == true || applicant?.SecondaryServiceVariantId != null,
            IncludeDuplicate = applicant?.IncludeDuplicate == true,
            ModificationReason = FindFieldValue(fields, "modificationDueTo", "modificationReason", "modification reason"),
            TypeOfLicenseCert = licType,
            ClassificationOfApplicant = classification,
            ClassificationOthersDetails = classOtherDetails,
            NoOfYears = ResolveNoOfYears(fields, app, applicant),
            Applicant = orgApplicant,
            PaCaNo = FindFieldValue(fields, "cpcnPaCaNo", "bsdNo", "permitRslNo") ?? "",
            Validity = TryParseDateOnly(FindFieldValue(fields, "dateOfExpiry", "expiryDate")) ?? DateOnly.FromDateTime(app.CreatedAt.AddYears(3)),
            ServiceArea = FindFieldValue(fields, "serviceArea", "points of comm") ?? "",
            ProposedStation = new Station
            {
                StationId = Guid.NewGuid(),
                ApplicationId = app.Id,
                ExactLocation = FindFieldValue(fields, "exactLocation", "exact location of tvro", "stationLocation") ?? orgApplicant.Address.ToSingleLine(),
                Longitude = FindFieldValue(fields, "longitude") ?? "",
                Latitude = FindFieldValue(fields, "latitude") ?? ""
            },
            Equipment = tvroEq,
            AntennaSystem = tvroAnt,
            SignalToBeReceived = tvroSig,
            Payment = BuildPayment(app, applicant, officialReceipts, context),
            Declaration = BuildDeclaration(app, orgApplicant.Name, context)
        };
    }

    // =========================================================================
    // 13. NTC 1-24 — Affidavit of Ownership and Loss (Blocking / Unblocking)
    // =========================================================================
    public static Ntc124Application MapToNtc124(
        EDGE.Domain.Entities.Application app,
        Guid? applicantId = null,
        ApplicationFormPrintContext? context = null)
    {
        var model = new Ntc124Application
        {
            ApplicationId = app.Id,
            RevisionNo = "02",
            RevisionDate = new DateOnly(2023, 3, 31)
        };

        var applicant = ResolveApplicant(app, applicantId);
        var person = applicant?.ApplicantDetail;
        var company = applicant?.CompanyDetail ?? person?.CompanyDetail ?? app.User?.CompanyDetail;
        var allFieldValues = GetApplicantFieldValues(app, applicant);

        var resolvedPerson = BuildApplicantPerson(app, applicant, allFieldValues);
        var fullName = string.Join(" ", new[] { resolvedPerson.FirstName, resolvedPerson.MiddleName, resolvedPerson.LastName }
            .Where(s => !string.IsNullOrWhiteSpace(s))).Trim();
        if (string.IsNullOrWhiteSpace(fullName))
        {
            fullName = ResolveDisplayName(app, applicant, allFieldValues);
        }

        model.AffiantName = FirstNonEmpty(fullName, "Applicant")!;
        model.Citizenship = FirstNonEmpty(resolvedPerson.Nationality, "Filipino")!;

        if (resolvedPerson.DateOfBirth != default && resolvedPerson.DateOfBirth.Year > 1900)
        {
            var today = DateOnly.FromDateTime(DateTime.UtcNow);
            var age = today.Year - resolvedPerson.DateOfBirth.Year;
            if (resolvedPerson.DateOfBirth > today.AddYears(-age)) age--;
            model.Age = Math.Max(1, age);
        }

        model.ResidentialAddress = resolvedPerson.Address;
        model.TelephoneNumber = FirstNonEmpty(resolvedPerson.ContactNumber, company?.ContactNumber, app.User?.ContactNumber) ?? "";

        var officeAddrStr = FirstNonEmpty(
            FindFieldValue(allFieldValues, "office_address", "officeAddress", "office address"),
            company?.Address);
        if (!string.IsNullOrWhiteSpace(officeAddrStr))
        {
            model.OfficeAddress = new Address { Street = officeAddrStr };
        }
        model.OfficeTelephoneNumber = FirstNonEmpty(
            FindFieldValue(allFieldValues, "office_telephone", "officeTelephone", "office telephone", "office_contact"),
            company?.ContactNumber) ?? "";

        // Action Requested
        var actionVal = FindFieldValue(allFieldValues, "action_requested", "action requested") ?? "";
        var primaryVariant = applicant?.ServiceVariant ?? app.ApplicationApplicants?.Select(aa => aa.Applicant?.ServiceVariant).FirstOrDefault(v => v != null);
        var vDesc = (primaryVariant?.Description ?? primaryVariant?.Type.ToString() ?? string.Empty).ToUpperInvariant();

        if (actionVal.Contains("UNBLOCK", StringComparison.OrdinalIgnoreCase) || vDesc.Contains("UNBLOCKING"))
        {
            model.ActionRequested = ActionRequested124.Unblock;
        }
        else
        {
            model.ActionRequested = ActionRequested124.Block;
        }

        // Device Particulars
        ExtractDeviceParticulars(allFieldValues, model);

        // Incident Details
        var incident = model.Incident;
        var lossReason = FindFieldValue(allFieldValues, "loss_reason", "incident type", "incident", "reason", "loss") ?? "";
        if (lossReason.Contains("stolen", StringComparison.OrdinalIgnoreCase))
        {
            incident.IncidentType = IncidentType124.Stolen;
        }
        else if (lossReason.Contains("other", StringComparison.OrdinalIgnoreCase))
        {
            incident.IncidentType = IncidentType124.Others;
            incident.OthersSpecification = FindFieldValue(allFieldValues, "incident_others_specify", "others_specification", "please specify") ?? "";
        }
        else
        {
            incident.IncidentType = IncidentType124.LostMisplaced;
        }

        var filingDateVal = FindFieldValue(allFieldValues, "date_of_filing", "date of filing");
        if (!string.IsNullOrWhiteSpace(filingDateVal) && DateOnly.TryParse(filingDateVal, out var parsedFilingDate))
        {
            incident.DateOfFiling = parsedFilingDate;
        }

        var recoveryDateVal = FindFieldValue(allFieldValues, "date_of_recovery", "date of recovery");
        if (!string.IsNullOrWhiteSpace(recoveryDateVal) && DateOnly.TryParse(recoveryDateVal, out var parsedRecoveryDate))
        {
            incident.DateOfRecovery = parsedRecoveryDate;
        }

        incident.UnblockingDetails = FindFieldValue(allFieldValues, "unblocking_details", "details") ?? "";

        var sexVal = FindFieldValue(allFieldValues, "sex") ?? person?.Sex ?? app.User?.Sex ?? "";
        incident.Sex = sexVal.StartsWith("F", StringComparison.OrdinalIgnoreCase) ? Sex.Female : Sex.Male;

        var ageGroupVal = FindFieldValue(allFieldValues, "age_group", "age") ?? "";
        incident.AgeGroup = ResolveAgeGroup(ageGroupVal, model.Age);

        var timeOfDayVal = FindFieldValue(allFieldValues, "time_of_day", "time of incident") ?? "";
        incident.TimeOfDay = timeOfDayVal.Contains("night", StringComparison.OrdinalIgnoreCase)
            ? TimeOfDay124.Nighttime
            : TimeOfDay124.Daytime;

        incident.PlaceOfIncident = FindFieldValue(allFieldValues, "place_of_incident", "place") ?? "";

        var dateVal = FindFieldValue(allFieldValues, "date_of_incident", "date");
        if (!string.IsNullOrWhiteSpace(dateVal) && DateOnly.TryParse(dateVal, out var parsedDate))
        {
            incident.DateOfIncident = parsedDate;
        }
        else
        {
            incident.DateOfIncident = DateOnly.FromDateTime(app.CreatedAt);
        }

        // Proof of Ownership checkboxes
        var proofType = FindFieldValue(allFieldValues, "proof_of_ownership_type", "ownership") ?? "";
        var idType = FindFieldValue(allFieldValues, "identity_proof_type", "valid id") ?? "";

        var p = model.ProofOfOwnership;
        if (idType.Contains("school", StringComparison.OrdinalIgnoreCase)) p.CopySchoolId = true;
        else if (idType.Contains("birth", StringComparison.OrdinalIgnoreCase) || idType.Contains("nbi", StringComparison.OrdinalIgnoreCase)) p.CopyBirthCertOrNbi = true;
        else p.CopyGovernmentId = true;

        if (proofType.Contains("box", StringComparison.OrdinalIgnoreCase)) p.BoxWithImei = true;
        else if (proofType.Contains("certificate", StringComparison.OrdinalIgnoreCase)) p.CertificateOfPurchase = true;
        else if (proofType.Contains("affidavit", StringComparison.OrdinalIgnoreCase)) p.AffidavitInAbsence = true;
        else p.ProofOfOwnershipReceipt = true;

        // Notary Public (populated when captured via form fields)
        var notaryDay = FindFieldValue(allFieldValues, "subscribed_day", "notary_day");
        var notaryMonthYear = FindFieldValue(allFieldValues, "subscribed_month_year", "notary_month_year");
        var resCertNo = FindFieldValue(allFieldValues, "residence_cert_no", "ctc_no", "residence certificate");
        var resCertIssuedAt = FindFieldValue(allFieldValues, "residence_cert_issued_at", "issued_at");
        var resCertIssuedDate = FindFieldValue(allFieldValues, "residence_cert_issued_date", "issued_on");
        var docNo = FindFieldValue(allFieldValues, "notary_doc_no", "doc_no");
        var pageNo = FindFieldValue(allFieldValues, "notary_page_no", "page_no");
        var bookNo = FindFieldValue(allFieldValues, "notary_book_no", "book_no");
        var seriesOf = FindFieldValue(allFieldValues, "notary_series_of", "series_of");
        if (!string.IsNullOrWhiteSpace(notaryDay) || !string.IsNullOrWhiteSpace(notaryMonthYear) ||
            !string.IsNullOrWhiteSpace(resCertNo) || !string.IsNullOrWhiteSpace(docNo))
        {
            model.NotaryPublic = new NotaryPublicDetails
            {
                SubscribedDay = notaryDay ?? "",
                SubscribedMonthYear = notaryMonthYear ?? "",
                ResidenceCertNo = resCertNo ?? "",
                IssuedAt = resCertIssuedAt ?? "",
                IssuedDate = resCertIssuedDate ?? "",
                DocNo = docNo ?? "",
                PageNo = pageNo ?? "",
                BookNo = bookNo ?? "",
                SeriesOf = seriesOf ?? ""
            };
        }

        // Declaration
        model.Declaration = BuildDeclaration(app, model.AffiantName, context);

        return model;
    }

    // =========================================================================
    // 14. NTC 1-25 — Consumer Complaints & Mandatory Tape Preservation
    // =========================================================================
    public static Ntc125Application MapToNtc125(
        EDGE.Domain.Entities.Application app,
        Guid? applicantId = null,
        ApplicationFormPrintContext? context = null)
    {
        var model = new Ntc125Application
        {
            ApplicationId = app.Id,
            ApplicationNumber = app.ApplicationNumber ?? app.ReferenceNumber ?? app.Id.ToString(),
            ReferenceNumber = app.ReferenceNumber ?? app.ApplicationNumber ?? app.Id.ToString(),
            FormNo = "NTC 1-25",
            RevisionNo = "03",
            RevisionDate = new DateOnly(2025, 3, 31)
        };

        var applicant = ResolveApplicant(app, applicantId);
        var person = applicant?.ApplicantDetail;
        var company = applicant?.CompanyDetail ?? person?.CompanyDetail ?? app.User?.CompanyDetail;
        var allFieldValues = GetApplicantFieldValues(app, applicant);

        var resolvedPerson = BuildApplicantPerson(app, applicant, allFieldValues);
        var fullName = string.Join(" ", new[] { resolvedPerson.FirstName, resolvedPerson.MiddleName, resolvedPerson.LastName }
            .Where(s => !string.IsNullOrWhiteSpace(s))).Trim();
        if (string.IsNullOrWhiteSpace(fullName))
        {
            fullName = ResolveDisplayName(app, applicant, allFieldValues);
        }

        var comp = model.Complainant;
        comp.Name = FirstNonEmpty(fullName, "Applicant")!;
        comp.Sex = FirstNonEmpty(person?.Sex, FindFieldValue(allFieldValues, "sex"), app.User?.Sex, resolvedPerson.Sex.ToString())!;
        comp.Nationality = FirstNonEmpty(resolvedPerson.Nationality, "Filipino")!;

        comp.ResidentialAddress = resolvedPerson.Address;
        comp.ContactNumber = FirstNonEmpty(resolvedPerson.ContactNumber, company?.ContactNumber, app.User?.ContactNumber) ?? "";
        comp.Email = FirstNonEmpty(resolvedPerson.Email, company?.Email, app.User?.Email) ?? "";

        var civilVal = FindFieldValue(allFieldValues, "civil_status", "civil status");
        comp.CivilStatus = !string.IsNullOrWhiteSpace(civilVal) ? civilVal : "Single";

        // Service Provider Particulars
        var sp = model.ServiceProvider;
        sp.BusinessName = FindFieldValue(allFieldValues, "provider_business_name", "business name", "telecommunications provider", "broadcast_station") ?? "";
        sp.BusinessAddress = FindFieldValue(allFieldValues, "provider_business_address", "business address") ?? "";
        sp.ContactNumber = FindFieldValue(allFieldValues, "provider_contact_number", "provider contact") ?? "";

        // Nature of Complaint
        var nat = model.NatureOfComplaint;
        var complaintTypesVal = FindFieldValue(allFieldValues, "complaint_types", "nature of complaint") ?? "";
        if (!string.IsNullOrWhiteSpace(complaintTypesVal))
        {
            var trimmed = complaintTypesVal.Trim();
            if (trimmed.StartsWith("[") && trimmed.EndsWith("]"))
            {
                try
                {
                    using var doc = JsonDocument.Parse(trimmed);
                    if (doc.RootElement.ValueKind == JsonValueKind.Array)
                    {
                        foreach (var el in doc.RootElement.EnumerateArray())
                        {
                            var s = el.GetString();
                            if (!string.IsNullOrWhiteSpace(s)) nat.ComplaintTypes.Add(s);
                        }
                    }
                }
                catch
                {
                    nat.ComplaintTypes.Add(complaintTypesVal);
                }
            }
            else
            {
                nat.ComplaintTypes.AddRange(complaintTypesVal.Split(new[] { ',', ';' }, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries));
            }
        }

        if (nat.ComplaintTypes.Count == 0)
        {
            var primaryVariant = applicant?.ServiceVariant ?? app.ApplicationApplicants?.Select(aa => aa.Applicant?.ServiceVariant).FirstOrDefault(v => v != null);
            var vDesc = (primaryVariant?.Description ?? primaryVariant?.Type.ToString() ?? string.Empty).ToLowerInvariant();
            if (vDesc.Contains("spam")) nat.ComplaintTypes.Add("Spam");
            else if (vDesc.Contains("scam")) nat.ComplaintTypes.Add("Scam");
            else if (vDesc.Contains("service")) nat.ComplaintTypes.Add("Poor Service (Technical Service/Customer Service)");
            else if (vDesc.Contains("tape")) nat.ComplaintTypes.Add("Request for Mandatory Tape Preservation");
            else nat.ComplaintTypes.Add("Billing Complaint");
        }

        nat.OthersSpecification = FindFieldValue(allFieldValues, "others_specification", "if others") ?? "";

        var dateVal = FindFieldValue(allFieldValues, "date_of_incident", "date of transaction");
        if (!string.IsNullOrWhiteSpace(dateVal) && DateOnly.TryParse(dateVal, out var pDate))
        {
            nat.DateOfIncident = pDate;
        }
        else
        {
            nat.DateOfIncident = DateOnly.FromDateTime(app.CreatedAt);
        }

        nat.TimeOfIncident = FindFieldValue(allFieldValues, "time_of_incident", "time of transaction", "time_of_airing") ?? "";

        // Details of Complaint
        model.StateBrieflyDetails = FindFieldValue(allFieldValues, "state_briefly_details", "details of complaint", "briefly details") ?? "";

        // Attached Proof Documents Repeater
        ExtractAttachedProofDocuments(allFieldValues, model);

        // Declaration
        model.Declaration = BuildDeclaration(app, comp.Name, context);

        return model;
    }

    // =========================================================================
    // Shared Mapping Helpers
    // =========================================================================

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

    private static List<FormFieldValue> GetApplicantFieldValues(EDGE.Domain.Entities.Application app, EDGE.Domain.Entities.Applicant? applicant)
    {
        var result = new List<FormFieldValue>();
        var seenFieldIds = new HashSet<Guid>();
        var seenValueIds = new HashSet<Guid>();

        void AddRange(IEnumerable<FormFieldValue>? source)
        {
            if (source == null) return;
            foreach (var fv in source)
            {
                if (fv == null) continue;
                if (fv.Id != Guid.Empty && !seenValueIds.Add(fv.Id)) continue;

                // Keep first non-empty value per FieldId when deduplicating across multiple submissions
                if (fv.FieldId != Guid.Empty && !string.IsNullOrWhiteSpace(fv.Value))
                {
                    if (!seenFieldIds.Add(fv.FieldId)) continue;
                }

                result.Add(fv);
            }
        }

        // 1. Direct applicant.FormSubmission (primary live link via Applicant.FormSubmissionId)
        AddRange(applicant?.FormSubmission?.FieldValues);

        var submissions = (app.FormSubmissions ?? Enumerable.Empty<FormSubmission>())
            .Where(fs => fs != null)
            .OrderByDescending(fs => fs.CreatedAt)
            .ToList();

        // 2. Application.FormSubmissions scoped to this applicant
        if (applicant != null && applicant.Id != Guid.Empty)
        {
            foreach (var fs in submissions.Where(fs => fs.ApplicantId == applicant.Id))
            {
                AddRange(fs.FieldValues);
            }
        }

        // 3. Fallback to application-level submissions without an applicant filter
        if (result.Count == 0 || applicant == null)
        {
            foreach (var fs in submissions)
            {
                AddRange(fs.FieldValues);
            }
        }
        else
        {
            foreach (var fs in submissions.Where(fs => fs.ApplicantId == Guid.Empty))
            {
                AddRange(fs.FieldValues);
            }
        }

        // Filter out values belonging to hidden conditional Form Builder branches so downloaded PDFs
        // reflect only the active choices filled out by the client (Row 94).
        var formForFiltering = applicant?.FormSubmission?.Form
            ?? submissions.FirstOrDefault(fs => fs.ApplicantId == applicant?.Id && fs.Form != null)?.Form
            ?? submissions.FirstOrDefault(fs => fs.Form != null)?.Form;

        if (formForFiltering != null)
        {
            return FormBuilderVisibilityAndOptionResolver.FilterActiveFieldValues(
                result,
                formForFiltering,
                applicant?.ServiceVariant);
        }

        return result;
    }

    private static ApplicantPerson BuildApplicantPerson(
        EDGE.Domain.Entities.Application app,
        EDGE.Domain.Entities.Applicant? applicant,
        List<FormFieldValue> fields)
    {
        var detail = applicant?.ApplicantDetail;
        var company = applicant?.CompanyDetail ?? detail?.CompanyDetail ?? app.User?.CompanyDetail;
        var user = app.User;

        var firstName = FirstNonEmpty(
            NonPlaceholderName(detail?.FirstName),
            FindFieldValue(fields, "first name", "firstName"),
            NonPlaceholderName(user?.FirstName)) ?? "";
        var middleName = FirstNonEmpty(
            NonPlaceholderName(detail?.MiddleName),
            FindFieldValue(fields, "middleName", "middle name"),
            NonPlaceholderName(user?.MiddleName)) ?? "";
        var lastName = FirstNonEmpty(
            NonPlaceholderName(detail?.LastName),
            FindFieldValue(fields, "last name", "lastName"),
            NonPlaceholderName(user?.LastName)) ?? "";

        if (string.IsNullOrWhiteSpace(firstName) && string.IsNullOrWhiteSpace(lastName))
        {
            var full = FirstNonEmpty(
                FindFieldValue(fields, "fullName", "full legal name", "applicantName"),
                company?.Name) ?? "";
            var parts = full.Split(' ', StringSplitOptions.RemoveEmptyEntries);
            if (parts.Length == 1)
            {
                lastName = parts[0];
            }
            else if (parts.Length == 2)
            {
                firstName = parts[0];
                lastName = parts[1];
            }
            else if (parts.Length >= 3)
            {
                firstName = parts[0];
                middleName = string.IsNullOrWhiteSpace(middleName) ? string.Join(" ", parts.Skip(1).Take(parts.Length - 2)) : middleName;
                lastName = parts[^1];
            }
        }

        var dob = (detail != null && detail.BirthDate != default && detail.BirthDate.Year > 1900)
            ? detail.BirthDate
            : (TryParseDateOnly(FindFieldValue(fields, "birthDate", "date of birth"))
               ?? (user?.DateOfBirth.HasValue == true && user.DateOfBirth.Value.Year > 1900
                   ? DateOnly.FromDateTime(user.DateOfBirth.Value)
                   : new DateOnly(1990, 1, 1)));

        var sexStr = FirstNonEmpty(detail?.Sex, FindFieldValue(fields, "sex"), user?.Sex, "Male")!;
        var sex = sexStr.StartsWith("F", StringComparison.OrdinalIgnoreCase) ? Sex.Female : Sex.Male;

        var nationality = FirstNonEmpty(
            detail?.Nationality,
            FindFieldValue(fields, "nationality", "citizenship"),
            user?.Nationality,
            "Filipino")!;

        var address = BuildAddress(app, applicant, fields);
        var contact = FirstNonEmpty(
            detail?.ContactNumber,
            FindFieldValue(fields, "contactNo", "contact / mobile number", "contact number"),
            company?.ContactNumber,
            user?.ContactNumber) ?? "";
        var email = FirstNonEmpty(
            NonPlaceholderEmail(detail?.EmailAddress),
            FindFieldValue(fields, "email", "email address"),
            NonPlaceholderEmail(company?.Email),
            NonPlaceholderEmail(user?.Email)) ?? "";

        var school = FirstNonEmpty(
            detail?.SchoolAttended,
            FindFieldValue(fields, "schoolName", "school / university", "school attended", "education"),
            user?.SchoolAttended);
        var course = FirstNonEmpty(
            detail?.CourseTaken,
            FindFieldValue(fields, "courseDegree", "course / degree", "course taken"),
            user?.CourseTaken);
        int? yearGraduated = null;
        var yearGradRaw = FirstNonEmpty(detail?.YearGraduated, FindFieldValue(fields, "yearGraduated", "year graduated"));
        if (!string.IsNullOrWhiteSpace(yearGradRaw) && int.TryParse(yearGradRaw.Trim(), out var parsedYearGrad))
        {
            yearGraduated = parsedYearGrad;
        }

        return new ApplicantPerson
        {
            FirstName = firstName,
            MiddleName = middleName,
            LastName = lastName,
            DateOfBirth = dob,
            Sex = sex,
            Nationality = nationality,
            Address = address,
            ContactNumber = contact,
            Email = email,
            SchoolAttended = school ?? "",
            CourseTaken = course ?? "",
            YearGraduated = yearGraduated
        };
    }

    private static EDGE.Infrastructure.Printing.Models.Applicant BuildApplicantEntity(
        EDGE.Domain.Entities.Application app,
        EDGE.Domain.Entities.Applicant? applicant,
        List<FormFieldValue> fields)
    {
        var detail = applicant?.ApplicantDetail;
        var company = applicant?.CompanyDetail ?? detail?.CompanyDetail ?? app.User?.CompanyDetail;
        var user = app.User;

        var name = ResolveDisplayName(app, applicant, fields);
        var entityTypeStr = FirstNonEmpty(
            FindFieldValue(fields, "entityType", "entity type"),
            company?.EntityType?.ToString()) ?? "";
        var entityType = EntityType.Other;
        if (entityTypeStr.Contains("Single", StringComparison.OrdinalIgnoreCase) || entityTypeStr.Contains("Sole", StringComparison.OrdinalIgnoreCase)) entityType = EntityType.SingleProprietorship;
        else if (entityTypeStr.Contains("Partnership", StringComparison.OrdinalIgnoreCase)) entityType = EntityType.Partnership;
        else if (entityTypeStr.Contains("Corp", StringComparison.OrdinalIgnoreCase) || applicant?.ApplicantType == ApplicantType.Company || company != null)
            entityType = EntityType.Corporation;

        return new EDGE.Infrastructure.Printing.Models.Applicant
        {
            ApplicantId = applicant?.Id ?? app.Id,
            Name = name,
            TypeOfEntity = entityType,
            Address = BuildAddress(app, applicant, fields),
            ContactNumber = FirstNonEmpty(
                detail?.ContactNumber,
                company?.ContactNumber,
                FindFieldValue(fields, "contactNo", "contact / mobile number", "contact number"),
                user?.ContactNumber) ?? "",
            Email = FirstNonEmpty(
                NonPlaceholderEmail(detail?.EmailAddress),
                NonPlaceholderEmail(company?.Email),
                FindFieldValue(fields, "email", "email address"),
                NonPlaceholderEmail(user?.Email)) ?? ""
        };
    }

    private static string ResolveDisplayName(
        EDGE.Domain.Entities.Application app,
        EDGE.Domain.Entities.Applicant? applicant,
        List<FormFieldValue> fields)
    {
        var companyName = FirstNonEmpty(
            applicant?.CompanyDetail?.Name,
            applicant?.ApplicantDetail?.CompanyDetail?.Name,
            FindFieldValue(fields, "companyName", "company / business name"),
            applicant?.ApplicantType == ApplicantType.Company ? app.User?.CompanyDetail?.Name : null);

        if (!string.IsNullOrWhiteSpace(companyName))
            return companyName.Trim();

        var detail = applicant?.ApplicantDetail;
        if (detail != null)
        {
            var personName = string.Join(" ", new[]
            {
                NonPlaceholderName(detail.FirstName),
                NonPlaceholderName(detail.MiddleName),
                NonPlaceholderName(detail.LastName),
                NonPlaceholderName(detail.Suffix)
            }.Where(s => !string.IsNullOrWhiteSpace(s))).Trim();
            if (!string.IsNullOrWhiteSpace(personName))
                return personName;
        }

        var fieldFullName = FirstNonEmpty(
            FindFieldValue(fields, "fullName", "full legal name", "applicantName", "registeredOwner"),
            string.Join(" ", new[]
            {
                FindFieldValue(fields, "first name", "firstName"),
                FindFieldValue(fields, "middleName", "middle name"),
                FindFieldValue(fields, "last name", "lastName"),
                FindFieldValue(fields, "suffix")
            }.Where(s => !string.IsNullOrWhiteSpace(s))).Trim());
        if (!string.IsNullOrWhiteSpace(fieldFullName))
            return fieldFullName.Trim();

        if (app.User != null)
        {
            var userName = string.Join(" ", new[] { app.User.FirstName, app.User.MiddleName, app.User.LastName, app.User.Suffix }
                .Where(s => !string.IsNullOrWhiteSpace(s))).Trim();
            if (!string.IsNullOrWhiteSpace(userName))
                return userName;
        }

        return "Applicant";
    }

    private static Address BuildAddress(
        EDGE.Domain.Entities.Application app,
        EDGE.Domain.Entities.Applicant? applicant,
        List<FormFieldValue> fields)
    {
        var detail = applicant?.ApplicantDetail;
        var company = applicant?.CompanyDetail ?? detail?.CompanyDetail ?? app.User?.CompanyDetail;
        var user = app.User;

        var detailBrgy = detail?.Barangay;
        var companyBrgy = company?.Barangay;
        var effectiveBrgy = detailBrgy ?? companyBrgy;

        var unit = FirstNonEmpty(
            FindFieldValue(fields, "unit", "house", "bldg", "room"),
            user?.Unit) ?? "";

        var street = FirstNonEmpty(
            FindFieldValue(fields, "street", "street address"),
            detail?.Address,
            company?.Address,
            FindFieldValue(fields, "address", "complete address"),
            user?.Street) ?? "";

        var barangay = FirstNonEmpty(
            FindFieldValue(fields, "barangay"),
            effectiveBrgy?.Name) ?? "";

        var city = FirstNonEmpty(
            FindFieldValue(fields, "city", "city / municipality"),
            effectiveBrgy?.Municipality?.Name) ?? "";

        var province = FirstNonEmpty(
            FindFieldValue(fields, "province"),
            effectiveBrgy?.Municipality?.Province?.Name) ?? "";

        var zip = FirstNonEmpty(
            FindFieldValue(fields, "zipCode", "zip / postal code"),
            detail?.ZipCode,
            user?.ZipCode) ?? "";

        // When structured barangay/city/province are empty but street contains a composite comma-separated address
        // (e.g. "123 Rizal St, Brgy. San Jose, Calamba, Laguna"), decompose segments cleanly across the boxes.
        if (!string.IsNullOrWhiteSpace(street) &&
            street.Contains(',') &&
            string.IsNullOrWhiteSpace(barangay) &&
            string.IsNullOrWhiteSpace(city) &&
            string.IsNullOrWhiteSpace(province))
        {
            var segments = street
                .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                .Where(s => !string.IsNullOrWhiteSpace(s))
                .ToList();

            if (segments.Count >= 4)
            {
                street = string.Join(", ", segments.Take(segments.Count - 3));
                barangay = segments[^3];
                city = segments[^2];
                province = segments[^1];
            }
            else if (segments.Count == 3)
            {
                street = segments[0];
                city = segments[1];
                province = segments[2];
            }
            else if (segments.Count == 2)
            {
                street = segments[0];
                city = segments[1];
            }
        }

        // Balance very long Street values that contain a leading unit/room/floor/building prefix
        // when UnitRoomBldgNo is empty so both address columns share the text cleanly.
        if (string.IsNullOrWhiteSpace(unit) && !string.IsNullOrWhiteSpace(street) && street.Contains(','))
        {
            var streetSegs = street
                .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                .Where(s => !string.IsNullOrWhiteSpace(s))
                .ToList();

            if (streetSegs.Count >= 2)
            {
                var firstLower = streetSegs[0].ToLowerInvariant();
                bool looksLikeUnitOrBldg =
                    firstLower.Contains("unit") || firstLower.Contains("room") || firstLower.Contains("rm.") ||
                    firstLower.Contains("bldg") || firstLower.Contains("building") || firstLower.Contains("floor") ||
                    firstLower.Contains("flr") || firstLower.Contains("suite") || firstLower.Contains("lot ") ||
                    firstLower.Contains("blk ") || firstLower.Contains("block ") || firstLower.Contains("door ") ||
                    firstLower.Contains("house ") || firstLower.Contains("apt") || firstLower.Contains("purok") ||
                    street.Length > 42;

                if (looksLikeUnitOrBldg)
                {
                    unit = streetSegs[0];
                    street = string.Join(", ", streetSegs.Skip(1));
                }
            }
        }

        return new Address
        {
            UnitRoomBldgNo = unit,
            Street = street,
            Barangay = barangay,
            CityMunicipality = city,
            Province = province,
            ZipCode = zip
        };
    }

    private static TypeOfApplication ResolveTypeOfApplication(ServiceVariant? variant, List<FormFieldValue> fields)
    {
        if (variant != null)
        {
            if (variant.Type == ServiceVariantType.Renewal) return TypeOfApplication.Renewal;
            if (variant.Type == ServiceVariantType.Modification) return TypeOfApplication.Modification;
            var desc = (variant.Description ?? "").ToUpperInvariant();
            if (desc.Contains("RENEWAL")) return TypeOfApplication.Renewal;
            if (desc.Contains("MODIFICATION")) return TypeOfApplication.Modification;
        }

        var appTypeStr = FindFieldValue(fields, "appType", "application type") ?? "";
        if (appTypeStr.Contains("RENEWAL", StringComparison.OrdinalIgnoreCase)) return TypeOfApplication.Renewal;
        if (appTypeStr.Contains("MODIFICATION", StringComparison.OrdinalIgnoreCase)) return TypeOfApplication.Modification;

        return TypeOfApplication.New;
    }

    private static int? ResolveNoOfYears(List<FormFieldValue> fields, EDGE.Domain.Entities.Application app, EDGE.Domain.Entities.Applicant? applicant)
    {
        var yrStr = FindFieldValue(fields, "noOfYears", "number of years");
        if (!string.IsNullOrWhiteSpace(yrStr) && int.TryParse(yrStr.Trim(), out var yrs) && yrs > 0)
            return yrs;

        return 3;
    }

    private static Payment? BuildPayment(
        EDGE.Domain.Entities.Application app,
        EDGE.Domain.Entities.Applicant? applicant,
        IReadOnlyList<OfficialReceipt>? officialReceipts = null,
        ApplicationFormPrintContext? context = null)
    {
        var effectiveReceipts = context?.OfficialReceipts ?? officialReceipts;

        var activeSoas = (app.StatementsOfAccount ?? Enumerable.Empty<StatementOfAccount>())
            .Where(s => !s.IsDeleted)
            .OrderByDescending(s => s.CreatedAt)
            .ToList();

        var soa = (applicant != null && applicant.Id != Guid.Empty
                ? activeSoas.FirstOrDefault(s => s.ApplicantId == applicant.Id)
                : null)
            ?? activeSoas.FirstOrDefault(s => s.ApplicantId == null || s.ApplicantId == Guid.Empty)
            ?? activeSoas.FirstOrDefault();

        var activeOps = (app.OrdersOfPayment ?? Enumerable.Empty<OrderOfPayment>())
            .Where(o => !o.IsDeleted)
            .ToList();

        var scopedOps = soa != null
            ? activeOps.Where(o => o.StatementOfAccountId == soa.Id).ToList()
            : activeOps;
        if (scopedOps.Count == 0)
        {
            scopedOps = activeOps;
        }

        // Prioritize Orders of Payment that already have an Official Receipt number or Paid status
        // (never let a newer unpaid/pending OP hide an already-paid OP with an OR number).
        var op = scopedOps
                .Where(o => !string.IsNullOrWhiteSpace(o.OfficialReceiptNumber))
                .OrderByDescending(o => o.PaidAt ?? o.CreatedAt)
                .FirstOrDefault()
            ?? activeOps
                .Where(o => !string.IsNullOrWhiteSpace(o.OfficialReceiptNumber))
                .OrderByDescending(o => o.PaidAt ?? o.CreatedAt)
                .FirstOrDefault()
            ?? scopedOps
                .Where(o => o.Status == OpStatus.Paid)
                .OrderByDescending(o => o.PaidAt ?? o.CreatedAt)
                .FirstOrDefault()
            ?? activeOps
                .Where(o => o.Status == OpStatus.Paid)
                .OrderByDescending(o => o.PaidAt ?? o.CreatedAt)
                .FirstOrDefault()
            ?? scopedOps
                .OrderByDescending(o => o.PaidAt ?? o.CreatedAt)
                .FirstOrDefault()
            ?? activeOps
                .OrderByDescending(o => o.PaidAt ?? o.CreatedAt)
                .FirstOrDefault();

        // 1. Collect active (non-cancelled, non-deleted) OfficialReceipt records linked to this application / OP
        var activeReceipts = (effectiveReceipts ?? Array.Empty<OfficialReceipt>())
            .Where(r => r != null && !r.IsDeleted && r.Status != ReceiptStatus.Cancelled && !string.IsNullOrWhiteSpace(r.OfficialReceiptNumber))
            .OrderBy(r => r.IssuedAt)
            .ToList();

        static bool OpTokensContainOr(string? opOrRaw, string? receiptOr)
        {
            if (string.IsNullOrWhiteSpace(opOrRaw) || string.IsNullOrWhiteSpace(receiptOr)) return false;
            var cleanTarget = receiptOr.TrimStart('#').Trim();
            foreach (var tok in opOrRaw.Split(new[] { ',', ';', '/' }, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
            {
                if (string.Equals(tok.TrimStart('#').Trim(), cleanTarget, StringComparison.OrdinalIgnoreCase))
                    return true;
            }
            return false;
        }

        var directOpReceipts = op != null
            ? activeReceipts.Where(r => r.OrderOfPaymentId == op.Id).ToList()
            : new List<OfficialReceipt>();

        var scopedReceipts = directOpReceipts.Count > 0
            ? directOpReceipts
            : (op != null
                ? activeReceipts.Where(r => OpTokensContainOr(op.OfficialReceiptNumber, r.OfficialReceiptNumber)).ToList()
                : activeReceipts);

        if (scopedReceipts.Count == 0)
        {
            scopedReceipts = activeReceipts;
        }

        // 2. Gather distinct OR numbers from OfficialReceipts -> OrderOfPayment -> OpHistories -> IssuedDocumentDetails
        var orNumbers = new List<string>();
        void AddOrTokens(string? raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return;
            foreach (var token in raw.Split(new[] { ',', ';', '/' }, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
            {
                var clean = token.TrimStart('#').Trim();
                if (!string.IsNullOrWhiteSpace(clean) && !orNumbers.Contains(clean, StringComparer.OrdinalIgnoreCase))
                {
                    orNumbers.Add(clean);
                }
            }
        }

        foreach (var r in scopedReceipts)
        {
            AddOrTokens(r.OfficialReceiptNumber);
        }

        if (orNumbers.Count == 0 && op != null)
        {
            AddOrTokens(op.OfficialReceiptNumber);
        }

        if (orNumbers.Count == 0 && op?.Histories != null)
        {
            foreach (var h in op.Histories.OrderByDescending(h => h.Timestamp))
            {
                if (!string.IsNullOrWhiteSpace(h.OfficialReceiptNumber) &&
                    (h.Action == null || (!h.Action.Contains("Cancel", StringComparison.OrdinalIgnoreCase) && !h.Action.Contains("Return", StringComparison.OrdinalIgnoreCase))))
                {
                    AddOrTokens(h.OfficialReceiptNumber);
                }
            }
        }

        if (orNumbers.Count == 0 && app.IssuedDocumentDetails != null)
        {
            foreach (var doc in app.IssuedDocumentDetails.Where(d => !d.IsDeleted))
            {
                AddOrTokens(doc.OfficialReceiptNumber);
            }
        }

        if (orNumbers.Count == 0)
        {
            return null;
        }

        var latestReceipt = scopedReceipts.OrderByDescending(r => r.IssuedAt).FirstOrDefault();
        var orDateTime = latestReceipt?.IssuedAt != default && latestReceipt != null
            ? latestReceipt.IssuedAt
            : (op?.PaidAt ?? op?.CreatedAt ?? app.CreatedAt);
        var orDate = orDateTime != default
            ? DateOnly.FromDateTime(orDateTime)
            : DateOnly.FromDateTime(DateTime.UtcNow);

        // When one bulk OfficialReceipt covers multiple OPs, show this applicant's OP amount rather than the combined bulk total
        var receiptsTotal = scopedReceipts.Sum(r => r.Amount);
        bool isBulkSharedReceipt = op != null &&
                                   activeOps.Count > 1 &&
                                   scopedReceipts.Count > 0 &&
                                   (directOpReceipts.Count == 0 ||
                                    (op.AmountDue > 0 && receiptsTotal > op.AmountDue + 0.01m &&
                                     activeOps.Count(o => OpTokensContainOr(o.OfficialReceiptNumber, latestReceipt?.OfficialReceiptNumber)) > 1));

        decimal amount = isBulkSharedReceipt
            ? (op!.AmountReceived > 0 ? op.AmountReceived : (op.AmountDue > 0 ? op.AmountDue : receiptsTotal))
            : (receiptsTotal > 0
                ? receiptsTotal
                : (op != null && op.AmountReceived > 0
                    ? op.AmountReceived
                    : (op != null && op.AmountDue > 0
                        ? op.AmountDue
                        : (soa?.TotalAmount ?? 0m))));

        string? receiptIssuerName = null;
        if (latestReceipt?.IssuedByUser != null)
        {
            var u = latestReceipt.IssuedByUser;
            var mid = !string.IsNullOrWhiteSpace(u.MiddleName) ? $" {u.MiddleName.Trim()[0]}." : "";
            var suf = !string.IsNullOrWhiteSpace(u.Suffix) ? $" {u.Suffix.Trim()}" : "";
            receiptIssuerName = $"{u.FirstName?.Trim()}{mid} {u.LastName?.Trim()}{suf}".Trim();
        }

        var cashierName = FirstNonEmpty(
            receiptIssuerName,
            context?.CashierUserName,
            op?.Histories?
                .OrderByDescending(h => h.Timestamp)
                .FirstOrDefault(h => h.Action != null && (h.Action.Contains("Verified", StringComparison.OrdinalIgnoreCase) || h.Action.Contains("Paid", StringComparison.OrdinalIgnoreCase) || h.Action.Contains("Receipt", StringComparison.OrdinalIgnoreCase)))?.StaffName,
            app.Histories?
                .OrderByDescending(h => h.Timestamp)
                .FirstOrDefault(h => h.StaffRole != null && (h.StaffRole.Contains("Cashier", StringComparison.OrdinalIgnoreCase) || h.StaffRole.Contains("Collecting", StringComparison.OrdinalIgnoreCase)))?.StaffName,
            context?.ConfiguredSignatories?.CollectingOfficerName,
            context?.RegionalSignatories?.CollectingOfficerName,
            "Special Collecting Officer")!;

        return new Payment
        {
            PaymentId = latestReceipt?.Id ?? op?.Id ?? app.Id,
            ApplicationId = app.Id,
            OrNo = string.Join(", ", orNumbers),
            OrDate = orDate,
            Amount = amount,
            CollectingOfficer = cashierName,
            CollectingOfficerSignatureBytes = context?.CashierSignatureBytes
        };
    }

    private static Declaration BuildDeclaration(
        EDGE.Domain.Entities.Application app,
        string signatoryName,
        ApplicationFormPrintContext? context = null)
    {
        return new Declaration
        {
            SignatoryName = !string.IsNullOrWhiteSpace(signatoryName) ? signatoryName : "Applicant",
            DateAccomplished = DateOnly.FromDateTime(app.CreatedAt != default ? app.CreatedAt : DateTime.UtcNow),
            SignatureBytes = context?.ApplicantSignatureBytes
        };
    }

    private static ClassOfStation BuildClassOfStation(List<FormFieldValue> fields)
    {
        var cos = new ClassOfStation();
        var stationClassStr = (FindFieldValue(fields, "stationClass", "aeroClassOfStation", "classOfStation", "station class") ?? "").ToUpperInvariant();

        // Also unpack stationClass from Form Builder 'particulars' repeater rows when top-level field is not set
        if (string.IsNullOrWhiteSpace(stationClassStr))
        {
            var repField = FindField(fields, "particulars", "aeroStationParticulars");
            if (repField != null && !string.IsNullOrWhiteSpace(repField.Value))
            {
                var trimmed = repField.Value.Trim();
                if (trimmed.StartsWith("[") && trimmed.EndsWith("]"))
                {
                    try
                    {
                        using var doc = JsonDocument.Parse(trimmed);
                        if (doc.RootElement.ValueKind == JsonValueKind.Array)
                        {
                            var classes = new List<string>();
                            foreach (var row in doc.RootElement.EnumerateArray())
                            {
                                var sc = GetJsonString(row, "stationClass", "classOfStation");
                                if (!string.IsNullOrWhiteSpace(sc)) classes.Add(sc.Trim().ToUpperInvariant());
                            }
                            if (classes.Count > 0)
                            {
                                foreach (var sc in classes)
                                {
                                    ApplyStationClassIncrement(cos, sc);
                                }
                                return cos;
                            }
                        }
                    }
                    catch
                    {
                        // Ignore malformed JSON
                    }
                }
            }
        }

        if (!string.IsNullOrWhiteSpace(stationClassStr))
        {
            ApplyStationClassIncrement(cos, stationClassStr);
        }
        else
        {
            cos.FX = 1;
        }

        return cos;
    }

    private static void ApplyStationClassIncrement(ClassOfStation cos, string stationClassStr)
    {
        if (stationClassStr == "RT") cos.RT++;
        else if (stationClassStr == "FX") cos.FX++;
        else if (stationClassStr == "FB") cos.FB++;
        else if (stationClassStr == "FX/FB") { cos.FX++; cos.FB++; }
        else if (stationClassStr == "ML") cos.ML++;
        else if (stationClassStr == "P") cos.P++;
        else if (stationClassStr == "BC") cos.BC++;
        else if (stationClassStr == "FC") cos.FC++;
        else if (stationClassStr == "FA") cos.FA++;
        else if (stationClassStr == "MA") cos.MA++;
        else if (stationClassStr == "TC") cos.TC++;
        else if (!string.IsNullOrWhiteSpace(stationClassStr)) cos.Other = stationClassStr;
    }

    private static Antenna? BuildSingleAntenna(List<FormFieldValue> fields)
    {
        var type = FindFieldValue(fields, "antennaType", "antenna type");
        var heightStr = FindFieldValue(fields, "height", "antenna height");
        var gainStr = FindFieldValue(fields, "gain", "antenna gain");
        var dirStr = FindFieldValue(fields, "directivity", "antenna directivity");
        var pol = FindFieldValue(fields, "polarization", "antenna polarization");
        var diameter = FindFieldValue(fields, "diameter", "dishDiameter", "antenna diameter");
        var beamwidthStr = FindFieldValue(fields, "beamwidth", "beamwidthDegrees", "antenna beamwidth");

        if (string.IsNullOrWhiteSpace(type) && string.IsNullOrWhiteSpace(heightStr) &&
            string.IsNullOrWhiteSpace(pol) && string.IsNullOrWhiteSpace(diameter) &&
            string.IsNullOrWhiteSpace(beamwidthStr))
            return null;

        double.TryParse(heightStr, out var h);
        double.TryParse(gainStr, out var g);
        double.TryParse(dirStr, out var d);
        double.TryParse(beamwidthStr, out var bw);

        return new Antenna
        {
            AntennaId = Guid.NewGuid(),
            Type = type ?? "Omnidirectional",
            HeightM = h,
            GainDbi = g,
            DirectivityDegrees = d,
            Diameter = diameter ?? "",
            Polarization = pol ?? "Vertical",
            BeamwidthDegrees = bw
        };
    }

    private static List<Equipment> ExtractEquipmentList(Guid applicationId, List<FormFieldValue> fields)
    {
        var list = new List<Equipment>();
        var repField = FindField(fields, "equipmentDetails", "particulars", "proposedEquipments", "particulars of equipment");
        var candidateRows = ExtractRepeaterRows(repField?.Value);

        // Fallback: dynamically discover Form Builder dropdown-option-branch or custom-labeled repeaters
        // whose row objects carry equipment fields.
        if (candidateRows.Count == 0)
        {
            candidateRows = FindDynamicRepeaterRows(fields, "make", "makeTypeModel", "makeModel", "serialNumber", "serialNumbers", "powerOutput");
        }

        if (candidateRows.Count > 0)
        {
            foreach (var row in candidateRows)
            {
                var make = GetJsonString(row, "make", "makeTypeModel", "makeModel") ?? "";
                var model = GetJsonString(row, "model", "typeModel", "makeTypeModel") ?? "";
                var serial = GetJsonString(row, "serialNumber", "serial", "serialNumbers") ?? "";
                var power = GetJsonString(row, "powerOutput", "power") ?? "";
                var freq = GetJsonString(row, "frequencyRange", "frequency") ?? "";
                var qtyStr = GetJsonString(row, "quantity", "noOfUnits") ?? "1";
                int.TryParse(qtyStr, out var qty);

                // Unpack nested 'equipments' array inside Form Builder 'particulars' repeater rows
                if (row.ValueKind == JsonValueKind.Object &&
                    row.TryGetProperty("equipments", out var nestedEq) &&
                    nestedEq.ValueKind == JsonValueKind.Array &&
                    nestedEq.GetArrayLength() > 0)
                {
                    foreach (var eqRow in nestedEq.EnumerateArray())
                    {
                        var eqMake = FirstNonEmpty(GetJsonString(eqRow, "make", "makeTypeModel", "makeModel"), make) ?? "";
                        var eqModel = FirstNonEmpty(GetJsonString(eqRow, "model", "typeModel", "makeTypeModel"), model) ?? "";
                        var eqSerial = FirstNonEmpty(GetJsonString(eqRow, "serialNumber", "serial", "serialNumbers"), serial) ?? "";
                        var eqPower = FirstNonEmpty(GetJsonString(eqRow, "powerOutput", "power"), power) ?? "";
                        var eqFreq = FirstNonEmpty(GetJsonString(eqRow, "frequencyRange", "frequency"), freq) ?? "";

                        list.Add(new Equipment
                        {
                            EquipmentId = Guid.NewGuid(),
                            ApplicationId = applicationId,
                            RadioEquipment = !string.IsNullOrWhiteSpace(eqMake) ? eqMake : "Radio Transceiver",
                            Make = eqMake,
                            TypeModel = eqModel,
                            SerialNumber = eqSerial,
                            PowerOutput = eqPower,
                            FrequencyRange = eqFreq,
                            Quantity = 1
                        });
                    }
                    continue;
                }

                if (!string.IsNullOrWhiteSpace(make) || !string.IsNullOrWhiteSpace(model) ||
                    !string.IsNullOrWhiteSpace(serial) || !string.IsNullOrWhiteSpace(power) ||
                    !string.IsNullOrWhiteSpace(freq))
                {
                    list.Add(new Equipment
                    {
                        EquipmentId = Guid.NewGuid(),
                        ApplicationId = applicationId,
                        RadioEquipment = !string.IsNullOrWhiteSpace(make) ? make : (!string.IsNullOrWhiteSpace(model) ? model : "Radio Transceiver"),
                        Make = make,
                        TypeModel = model,
                        SerialNumber = serial,
                        PowerOutput = power,
                        FrequencyRange = freq,
                        Quantity = Math.Max(1, qty)
                    });
                }
            }
        }

        if (list.Count == 0)
        {
            var makeModel = FindFieldValue(fields, "makeModel", "makeTypeModel", "aircraftMakeModel");
            var serial = FindFieldValue(fields, "serialNumber", "serialNumbers", "aircraftSerialNo");
            var power = FindFieldValue(fields, "powerOutput", "authorizedPower");
            var freq = FindFieldValue(fields, "frequencyRange", "frequency", "frequencyBands");

            if (!string.IsNullOrWhiteSpace(makeModel) || !string.IsNullOrWhiteSpace(serial) || !string.IsNullOrWhiteSpace(power) || !string.IsNullOrWhiteSpace(freq))
            {
                list.Add(new Equipment
                {
                    EquipmentId = Guid.NewGuid(),
                    ApplicationId = applicationId,
                    RadioEquipment = makeModel ?? "Radio Transceiver",
                    Make = makeModel ?? "",
                    TypeModel = makeModel ?? "",
                    SerialNumber = serial ?? "",
                    PowerOutput = power ?? "",
                    FrequencyRange = freq ?? "",
                    Quantity = 1
                });
            }
        }

        return list;
    }

    private static List<Station> ExtractStationsList(Guid applicationId, List<FormFieldValue> fields)
    {
        var list = new List<Station>();
        var repField = FindField(fields, "particulars", "stations");
        var rows = ExtractRepeaterRows(repField?.Value);
        if (rows.Count == 0)
        {
            rows = FindDynamicRepeaterRows(fields, "exactLocation", "stationLocation", "serviceArea", "callSign");
        }

        foreach (var row in rows)
        {
            list.Add(new Station
            {
                StationId = Guid.NewGuid(),
                ApplicationId = applicationId,
                ExactLocation = GetJsonString(row, "exactLocation", "stationLocation", "location") ?? "",
                Longitude = GetJsonString(row, "longitude") ?? "",
                Latitude = GetJsonString(row, "latitude") ?? "",
                PointsOfCommServiceArea = GetJsonString(row, "serviceArea") ?? (FindFieldValue(fields, "serviceArea") ?? ""),
                AssignedFreq = GetJsonString(row, "frequency") ?? (FindFieldValue(fields, "frequency") ?? ""),
                BwEmission = FindFieldValue(fields, "emission") ?? "",
                Configuration = GetJsonString(row, "configuration") ?? "",
                DataRate = GetJsonString(row, "dataRate") ?? "",
                CallSign = GetJsonString(row, "callSign") ?? (FindFieldValue(fields, "callSign") ?? ""),
                Others = GetJsonString(row, "remarks") ?? "",
                Antenna = BuildSingleAntenna(fields)
            });
        }

        return list;
    }

    private static List<RadioOperatorDetails> ExtractRadioOperators(List<FormFieldValue> fields)
    {
        var list = new List<RadioOperatorDetails>();
        var repField = FindField(fields, "radioOfficers", "radio officers");
        var rows = ExtractRepeaterRows(repField?.Value);
        if (rows.Count == 0)
        {
            rows = FindDynamicRepeaterRows(fields, "officerName", "certificateNumber", "certificateNo");
        }

        foreach (var row in rows)
        {
            var name = GetJsonString(row, "officerName", "name") ?? "";
            var cert = GetJsonString(row, "certificateNumber", "certificateNo") ?? "";
            var exp = TryParseDateOnly(GetJsonString(row, "expiryDate", "validity")) ?? default;
            if (!string.IsNullOrWhiteSpace(name) || !string.IsNullOrWhiteSpace(cert))
            {
                list.Add(new RadioOperatorDetails
                {
                    Name = name,
                    CertificateNumber = cert,
                    Validity = exp
                });
            }
        }

        if (list.Count == 0)
        {
            var name = FindFieldValue(fields, "officerName", "officer / technician name");
            var cert = FindFieldValue(fields, "certificateNumber", "certificate / registration number");
            if (!string.IsNullOrWhiteSpace(name) || !string.IsNullOrWhiteSpace(cert))
            {
                list.Add(new RadioOperatorDetails
                {
                    Name = name ?? "",
                    CertificateNumber = cert ?? "",
                    Validity = TryParseDateOnly(FindFieldValue(fields, "expiryDate")) ?? default
                });
            }
        }

        return list;
    }

    private static List<Device> ExtractDevices119(List<FormFieldValue> fields)
    {
        var list = new List<Device>();
        var repField = FindField(fields, "devicesDetails", "registered devices");
        var rows = ExtractRepeaterRows(repField?.Value);
        if (rows.Count == 0)
        {
            rows = FindDynamicRepeaterRows(fields, "makeTypeModel", "makeModel", "serialNumber", "serialNumbers");
        }

        foreach (var row in rows)
        {
            var makeModel = GetJsonString(row, "makeTypeModel", "makeModel", "make") ?? "";
            var serial = GetJsonString(row, "serialNumber", "serialNumbers", "serial") ?? "";
            var qtyStr = GetJsonString(row, "quantity", "noOfUnits") ?? "1";
            int.TryParse(qtyStr, out var qty);

            if (!string.IsNullOrWhiteSpace(makeModel) || !string.IsNullOrWhiteSpace(serial))
            {
                list.Add(new Device
                {
                    DeviceId = Guid.NewGuid(),
                    MakeTypeModel = makeModel,
                    Quantity = Math.Max(1, qty),
                    SerialNumber = serial
                });
            }
        }

        if (list.Count == 0)
        {
            var makeModel = FindFieldValue(fields, "makeTypeModel", "makeModel") ?? "Registered Wireless Device";
            var serial = FindFieldValue(fields, "serialNumbers", "serialNumber") ?? "";
            list.Add(new Device
            {
                DeviceId = Guid.NewGuid(),
                MakeTypeModel = makeModel,
                Quantity = 1,
                SerialNumber = serial
            });
        }

        return list;
    }

    private static TvroEquipmentDetails ExtractTvroEquipment(List<FormFieldValue> fields)
    {
        var repField = FindField(fields, "tvroEquipment", "tvroDetails");
        if (repField != null && !string.IsNullOrWhiteSpace(repField.Value))
        {
            var trimmed = repField.Value.Trim();
            if (trimmed.StartsWith("[") && trimmed.EndsWith("]"))
            {
                try
                {
                    using var doc = JsonDocument.Parse(trimmed);
                    if (doc.RootElement.ValueKind == JsonValueKind.Array && doc.RootElement.GetArrayLength() > 0)
                    {
                        var first = doc.RootElement[0];
                        return new TvroEquipmentDetails
                        {
                            MakeTypeModel = GetJsonString(first, "makeTypeModel", "makeModel", "make") ?? "",
                            SerialNumber = GetJsonString(first, "serialNumber", "serial") ?? "",
                            FrequencyRange = GetJsonString(first, "frequencyRange", "frequency") ?? ""
                        };
                    }
                }
                catch { }
            }
        }

        return new TvroEquipmentDetails
        {
            MakeTypeModel = FindFieldValue(fields, "makeTypeModel", "makeModel") ?? "",
            SerialNumber = FindFieldValue(fields, "serialNumber") ?? "",
            FrequencyRange = FindFieldValue(fields, "frequencyRange", "carrierFrequency") ?? ""
        };
    }

    private static AntennaSystemDetails ExtractTvroAntenna(List<FormFieldValue> fields)
    {
        var repField = FindField(fields, "tvroAntenna");
        if (repField != null && !string.IsNullOrWhiteSpace(repField.Value))
        {
            var trimmed = repField.Value.Trim();
            if (trimmed.StartsWith("[") && trimmed.EndsWith("]"))
            {
                try
                {
                    using var doc = JsonDocument.Parse(trimmed);
                    if (doc.RootElement.ValueKind == JsonValueKind.Array && doc.RootElement.GetArrayLength() > 0)
                    {
                        var first = doc.RootElement[0];
                        return new AntennaSystemDetails
                        {
                            DishDiameter = GetJsonString(first, "dishDiameter", "diameter") ?? "",
                            Polarization = GetJsonString(first, "polarization") ?? "",
                            Azimuth = GetJsonString(first, "azimuth") ?? ""
                        };
                    }
                }
                catch { }
            }
        }

        return new AntennaSystemDetails
        {
            DishDiameter = FindFieldValue(fields, "diameter", "dishDiameter") ?? "",
            Polarization = FindFieldValue(fields, "polarization") ?? "",
            Azimuth = FindFieldValue(fields, "azimuth") ?? ""
        };
    }

    private static SignalToBeReceivedDetails ExtractTvroSignal(List<FormFieldValue> fields)
    {
        var repField = FindField(fields, "tvroSignal");
        if (repField != null && !string.IsNullOrWhiteSpace(repField.Value))
        {
            var trimmed = repField.Value.Trim();
            if (trimmed.StartsWith("[") && trimmed.EndsWith("]"))
            {
                try
                {
                    using var doc = JsonDocument.Parse(trimmed);
                    if (doc.RootElement.ValueKind == JsonValueKind.Array && doc.RootElement.GetArrayLength() > 0)
                    {
                        var first = doc.RootElement[0];
                        return new SignalToBeReceivedDetails
                        {
                            Satellite = GetJsonString(first, "satellite") ?? "",
                            Polarization = GetJsonString(first, "polarization") ?? "",
                            ReceivedFrequency = GetJsonString(first, "receivedFrequency", "frequency") ?? "",
                            NameOfPrograms = GetJsonString(first, "nameOfPrograms", "programs") ?? ""
                        };
                    }
                }
                catch { }
            }
        }

        return new SignalToBeReceivedDetails
        {
            Satellite = FindFieldValue(fields, "satellite") ?? "",
            Polarization = FindFieldValue(fields, "polarization") ?? "",
            ReceivedFrequency = FindFieldValue(fields, "carrierFrequency", "frequency") ?? "",
            NameOfPrograms = FindFieldValue(fields, "program_name") ?? ""
        };
    }

    private static ExamCode ResolveExamCode(string elementsText, string vDesc)
    {
        var upper = $"{elementsText} {vDesc}".ToUpperInvariant();
        bool codeOnly = upper.Contains("CODE ONLY") ||
                        (upper.Contains("CODE") && !upper.Contains("ELEMENT"));

        if (upper.Contains("2RTG"))
            return codeOnly ? ExamCode.Rtg2_Code16Wpm : ExamCode.Rtg2_Elements1_2_5_6_Code16Wpm;
        if (upper.Contains("3RTG"))
            return codeOnly ? ExamCode.Rtg3_Code16Wpm : ExamCode.Rtg3_Elements1_2_5_Code16Wpm;
        if (upper.Contains("1RTG") || upper.Contains("RADIOTELEGRAPHY"))
            return codeOnly ? ExamCode.Rtg1_Code2520Wpm : ExamCode.Rtg1_Elements1_2_5_6_Code2520Wpm;
        if (upper.Contains("2PHN")) return ExamCode.Phn2_Elements1_2_3;
        if (upper.Contains("3PHN")) return ExamCode.Phn3_Elements1_2;
        if (upper.Contains("1PHN") || upper.Contains("RADIOTELEPHONY")) return ExamCode.Phn1_Elements1_2_3_4;
        if (upper.Contains("CLASS A"))
            return codeOnly ? ExamCode.ClassA_Code5WpmOnly : ExamCode.ClassA_Elements8_9_10_Code5Wpm;
        if (upper.Contains("CLASS B"))
            return upper.Contains("ELEMENT 2") && !upper.Contains("5")
                ? ExamCode.ClassB_Element2
                : ExamCode.ClassB_Elements5_6_7;
        if (upper.Contains("CLASS C")) return ExamCode.ClassC_Elements2_3_4;
        if (upper.Contains("CLASS D") || upper.Contains("AMATEUR")) return ExamCode.ClassD_Element2;
        return ExamCode.RrocAircraft_Element1;
    }

    private static (TypeOfCertificate Type, string? OtherDetails) ResolveCertificateType102(string certTypeStr, string vDesc)
    {
        var upper = $"{certTypeStr} {vDesc}".ToUpperInvariant();
        if (upper.Contains("1RTG")) return (TypeOfCertificate.Rtg1, null);
        if (upper.Contains("2RTG")) return (TypeOfCertificate.Rtg2, null);
        if (upper.Contains("3RTG")) return (TypeOfCertificate.Rtg3, null);
        if (upper.Contains("1PHN")) return (TypeOfCertificate.Phn1, null);
        if (upper.Contains("2PHN")) return (TypeOfCertificate.Phn2, null);
        if (upper.Contains("3PHN")) return (TypeOfCertificate.Phn3, null);
        if (upper.Contains("FOREIGN PILOT") || upper.Contains("TEMPORARY") || upper.Contains("TP RROC")) return (TypeOfCertificate.TpRrocAircraft, null);
        if (upper.Contains("AIRCRAFT") || upper.Contains("RROC-AIRCRAFT")) return (TypeOfCertificate.RrocAircraft, null);
        if (upper.Contains("GOVERNMENT") || upper.Contains("GROC")) return (TypeOfCertificate.Groc, null);
        if (upper.Contains("LAND MOBILE") || upper.Contains("RLM")) return (TypeOfCertificate.Rlm, null);
        if (upper.Contains("SPECIAL") || upper.Contains("SROP")) return (TypeOfCertificate.Srop, null);
        if (upper.Contains("COMMERCIAL")) return (TypeOfCertificate.Phn1, null);
        return (TypeOfCertificate.Others, certTypeStr);
    }

    private static DateOnly? TryParseDateOnly(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        if (DateOnly.TryParse(raw.Trim(), out var d)) return d;
        if (DateTime.TryParse(raw.Trim(), out var dt)) return DateOnly.FromDateTime(dt);
        return null;
    }

    private static string? GetJsonString(JsonElement obj, params string[] propertyNames)
    {
        if (obj.ValueKind != JsonValueKind.Object) return null;
        foreach (var prop in obj.EnumerateObject())
        {
            if (propertyNames.Any(p => string.Equals(prop.Name, p, StringComparison.OrdinalIgnoreCase)))
            {
                return prop.Value.ValueKind switch
                {
                    JsonValueKind.String => HumanizeDisplayToken(prop.Value.GetString(), field: null),
                    JsonValueKind.Number => prop.Value.ToString(),
                    JsonValueKind.True => "Yes",
                    JsonValueKind.False => "No",
                    JsonValueKind.Array => FormatJsonStringArray(prop.Value, field: null),
                    _ => null
                };
            }
        }
        return null;
    }

    private static void ExtractDeviceParticulars(List<FormFieldValue> fieldValues, Ntc124Application model)
    {
        var devField = FindField(fieldValues, "device_particulars", "device particulars");
        if (devField != null && !string.IsNullOrWhiteSpace(devField.Value))
        {
            var trimmed = devField.Value.Trim();
            if (trimmed.StartsWith("[") && trimmed.EndsWith("]"))
            {
                try
                {
                    using var doc = JsonDocument.Parse(trimmed);
                    if (doc.RootElement.ValueKind == JsonValueKind.Array)
                    {
                        var imeis = new List<string>();
                        var models = new List<string>();

                        foreach (var row in doc.RootElement.EnumerateArray())
                        {
                            var iv = GetJsonString(row, "imei_number", "imei");
                            if (!string.IsNullOrWhiteSpace(iv)) imeis.Add(iv);

                            var mv = GetJsonString(row, "make_model_type", "model", "make");
                            if (!string.IsNullOrWhiteSpace(mv)) models.Add(mv);
                        }

                        if (imeis.Count > 0) model.ImeiNo = string.Join(" / ", imeis);
                        if (models.Count > 0) model.MakeModelType = string.Join(" / ", models);
                    }
                }
                catch
                {
                    model.MakeModelType = devField.Value;
                }
            }
            else
            {
                model.MakeModelType = devField.Value;
            }
        }

        if (string.IsNullOrWhiteSpace(model.MakeModelType))
        {
            model.MakeModelType = FindFieldValue(fieldValues, "make_model_type", "make / model / type") ?? "";
        }
        if (string.IsNullOrWhiteSpace(model.ImeiNo))
        {
            model.ImeiNo = FindFieldValue(fieldValues, "imei_number", "imei") ?? "";
        }

        // SIM Numbers Repeater
        var simField = FindField(fieldValues, "sim_mobile_numbers", "sim mobile");
        if (simField != null && !string.IsNullOrWhiteSpace(simField.Value))
        {
            var trimmed = simField.Value.Trim();
            if (trimmed.StartsWith("[") && trimmed.EndsWith("]"))
            {
                try
                {
                    using var doc = JsonDocument.Parse(trimmed);
                    if (doc.RootElement.ValueKind == JsonValueKind.Array)
                    {
                        var nums = new List<string>();
                        foreach (var row in doc.RootElement.EnumerateArray())
                        {
                            var nv = GetJsonString(row, "mobile_number", "mobile", "sim");
                            if (!string.IsNullOrWhiteSpace(nv)) nums.Add(nv);
                        }
                        if (nums.Count > 0) model.SimMobileNumber = string.Join(" / ", nums);
                    }
                }
                catch
                {
                    model.SimMobileNumber = simField.Value;
                }
            }
            else
            {
                model.SimMobileNumber = simField.Value;
            }
        }

        if (string.IsNullOrWhiteSpace(model.SimMobileNumber))
        {
            model.SimMobileNumber = FindFieldValue(fieldValues, "mobile_number") ?? model.TelephoneNumber;
        }
    }

    private static void ExtractAttachedProofDocuments(List<FormFieldValue> fieldValues, Ntc125Application model)
    {
        var attField = FindField(fieldValues, "attached_proof_documents", "attached proof");
        if (attField != null && !string.IsNullOrWhiteSpace(attField.Value))
        {
            var trimmed = attField.Value.Trim();
            if (trimmed.StartsWith("[") && trimmed.EndsWith("]"))
            {
                try
                {
                    using var doc = JsonDocument.Parse(trimmed);
                    if (doc.RootElement.ValueKind == JsonValueKind.Array)
                    {
                        foreach (var row in doc.RootElement.EnumerateArray())
                        {
                            var desc = GetJsonString(row, "document_description") ?? "";
                            var file = GetJsonString(row, "attachment_file") ?? "";

                            if (!string.IsNullOrWhiteSpace(desc) || !string.IsNullOrWhiteSpace(file))
                            {
                                model.AttachedProofDocuments.Add(new AttachedProofDocument
                                {
                                    DocumentDescription = !string.IsNullOrWhiteSpace(desc) ? desc : "Supporting Document",
                                    AttachmentFileName = !string.IsNullOrWhiteSpace(file) ? file : "Document_Proof.pdf"
                                });
                            }
                        }
                    }
                }
                catch
                {
                    // Ignore JSON parsing issues
                }
            }
        }
    }

    private static AgeGroup124 ResolveAgeGroup(string raw, int numericAge)
    {
        var lower = raw.ToLowerInvariant();
        if (lower.Contains("below 18") || lower.Contains("<18")) return AgeGroup124.Below18;
        if (lower.Contains("18-29") || lower.Contains("18_29") || lower.Contains("18 to 29")) return AgeGroup124.Age18_29;
        if (lower.Contains("30-39") || lower.Contains("30_39") || lower.Contains("30 to 39")) return AgeGroup124.Age30_39;
        if (lower.Contains("40-49") || lower.Contains("40_49") || lower.Contains("40 to 49")) return AgeGroup124.Age40_49;
        if (lower.Contains("50-59") || lower.Contains("50_59") || lower.Contains("50 to 59")) return AgeGroup124.Age50_59;
        if (lower.Contains("60")) return AgeGroup124.Age60Up;

        if (numericAge > 0)
        {
            if (numericAge < 18) return AgeGroup124.Below18;
            if (numericAge <= 29) return AgeGroup124.Age18_29;
            if (numericAge <= 39) return AgeGroup124.Age30_39;
            if (numericAge <= 49) return AgeGroup124.Age40_49;
            if (numericAge <= 59) return AgeGroup124.Age50_59;
            return AgeGroup124.Age60Up;
        }

        return AgeGroup124.Age18_29;
    }

    private static readonly Lazy<Dictionary<string, Guid>> CanonicalFieldIds = new(() =>
    {
        var map = new Dictionary<string, Guid>(StringComparer.OrdinalIgnoreCase);
        foreach (var kvp in EDGE.Infrastructure.Persistence.SeederData.CommonSeederData.GetFieldsPool())
        {
            map[kvp.Key] = kvp.Value.Id;
        }
        return map;
    });

    private static string? FirstNonEmpty(params string?[] values)
    {
        foreach (var v in values)
        {
            if (!string.IsNullOrWhiteSpace(v))
                return v.Trim();
        }
        return null;
    }

    private static string? FindFieldValue(List<FormFieldValue> fieldValues, params string[] keywords)
    {
        var f = FindTextField(fieldValues, keywords);
        return FormatFieldValueForDisplay(f);
    }

    private static FormFieldValue? FindTextField(List<FormFieldValue> fieldValues, params string[] keywords)
    {
        if (fieldValues == null || fieldValues.Count == 0 || keywords == null || keywords.Length == 0)
            return null;

        bool IsUsableTextField(FormFieldValue fv)
        {
            if (fv == null || string.IsNullOrWhiteSpace(fv.Value)) return false;
            var ft = (fv.Field?.FieldType ?? string.Empty).Trim().ToLowerInvariant();
            if (ft is "file" or "signature" or "section-header" or "repeater" or "spreadsheet" or "bulk-table" or "bulk_table" or "excel") return false;
            var trimmed = fv.Value.Trim();
            if (trimmed.StartsWith("data:image/", StringComparison.OrdinalIgnoreCase) ||
                trimmed.StartsWith("/api/v2/storage/files/", StringComparison.OrdinalIgnoreCase))
            {
                return false;
            }
            // Do not leak raw repeater object arrays ([{...}]) or bulk spreadsheet envelopes into scalar text fields
            if (trimmed.StartsWith("[{") && trimmed.EndsWith("}]")) return false;
            if (EDGE.Application.Common.Helpers.TabularFieldPayloadHelper.IsSpreadsheetEnvelope(trimmed)) return false;
            return true;
        }

        // Pass 1: Exact canonical FieldId match with usable non-empty text value
        var idMap = CanonicalFieldIds.Value;
        foreach (var kw in keywords)
        {
            if (idMap.TryGetValue(kw, out var canonicalId))
            {
                var idMatch = fieldValues.FirstOrDefault(f => f.FieldId == canonicalId && IsUsableTextField(f));
                if (idMatch != null) return idMatch;
            }
        }

        // Pass 2: Label / normalized-label match with usable non-empty text value
        return fieldValues.FirstOrDefault(f => IsUsableTextField(f) && MatchesKey(f, keywords));
    }

    /// <summary>
    /// Converts a stored <see cref="FormFieldValue"/> into clean human-readable text for PDF printing:
    /// unwraps repeatable section wrappers, unpacks JSON multi-select arrays, maps Form Builder option
    /// values back to their configured human-readable labels, and formats raw machine/enum tokens.
    /// </summary>
    private static string? FormatFieldValueForDisplay(FormFieldValue? fv)
    {
        if (fv == null || string.IsNullOrWhiteSpace(fv.Value)) return null;
        var unwrapped = UnwrapSectionInstancesScalar(fv.Value);
        if (string.IsNullOrWhiteSpace(unwrapped)) return null;

        var trimmed = unwrapped.Trim();

        // Unpack JSON arrays of strings (e.g. checkbox_group / multi-select: ["Option A","Option B"])
        if (trimmed.StartsWith("[") && trimmed.EndsWith("]"))
        {
            try
            {
                using var doc = JsonDocument.Parse(trimmed);
                if (doc.RootElement.ValueKind == JsonValueKind.Array)
                {
                    return FormatJsonStringArray(doc.RootElement, fv.Field);
                }
            }
            catch
            {
                // Fall through
            }
        }

        // Unpack single JSON object wrappers (e.g. {"label":"...","value":"..."})
        if (trimmed.StartsWith("{") && trimmed.EndsWith("}"))
        {
            try
            {
                using var doc = JsonDocument.Parse(trimmed);
                if (doc.RootElement.ValueKind == JsonValueKind.Object)
                {
                    var objLabel = GetJsonString(doc.RootElement, "label", "name", "text", "title", "value");
                    if (!string.IsNullOrWhiteSpace(objLabel))
                    {
                        return HumanizeDisplayToken(objLabel, fv.Field);
                    }
                    return null;
                }
            }
            catch
            {
                // Fall through
            }
        }

        // If unwrapped from repeatable section with " / " separator, resolve each part cleanly
        if (trimmed.Contains(" / ", StringComparison.Ordinal))
        {
            var parts = trimmed.Split(" / ", StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                .Select(p => HumanizeDisplayToken(p, fv.Field))
                .Where(p => !string.IsNullOrWhiteSpace(p))
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToList();
            return parts.Count > 0 ? string.Join(" / ", parts) : null;
        }

        return HumanizeDisplayToken(trimmed, fv.Field);
    }

    private static string? FormatJsonStringArray(JsonElement arrayEl, Field? field)
    {
        if (arrayEl.ValueKind != JsonValueKind.Array) return null;
        var items = new List<string>();
        foreach (var el in arrayEl.EnumerateArray())
        {
            string? rawItem = el.ValueKind switch
            {
                JsonValueKind.String => el.GetString(),
                JsonValueKind.Number => el.ToString(),
                JsonValueKind.True => "Yes",
                JsonValueKind.False => "No",
                JsonValueKind.Object => GetJsonString(el, "label", "name", "text", "value"),
                _ => null
            };
            var formatted = HumanizeDisplayToken(rawItem, field);
            if (!string.IsNullOrWhiteSpace(formatted) && !items.Contains(formatted, StringComparer.OrdinalIgnoreCase))
            {
                items.Add(formatted);
            }
        }
        return items.Count > 0 ? string.Join(", ", items) : null;
    }

    private static string? HumanizeDisplayToken(string? raw, Field? field)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var trimmed = raw.Trim();

        // Reject raw data URLs or storage endpoints
        if (trimmed.StartsWith("data:image/", StringComparison.OrdinalIgnoreCase) ||
            trimmed.StartsWith("/api/v2/storage/files/", StringComparison.OrdinalIgnoreCase))
        {
            return null;
        }

        // Strip typed signature prefix if present (e.g. "typed:cursive:Juan Dela Cruz")
        if (trimmed.StartsWith("typed:", StringComparison.OrdinalIgnoreCase))
        {
            var lastColon = trimmed.LastIndexOf(':');
            if (lastColon >= 0 && lastColon < trimmed.Length - 1)
            {
                trimmed = trimmed[(lastColon + 1)..].Trim();
            }
        }

        // 1. Resolve configured Form Builder option value -> human-readable label from Field.ValidationRules
        if (field != null && !string.IsNullOrWhiteSpace(field.ValidationRules))
        {
            var resolvedLabel = TryResolveOptionLabelFromValidationRules(field.ValidationRules, trimmed);
            if (!string.IsNullOrWhiteSpace(resolvedLabel))
            {
                return resolvedLabel;
            }
        }

        // 2. Preserve emails, URLs, ISO dates, numeric codes, and structured identifiers untouched
        if (trimmed.Contains('@') ||
            trimmed.StartsWith("http://", StringComparison.OrdinalIgnoreCase) ||
            trimmed.StartsWith("https://", StringComparison.OrdinalIgnoreCase) ||
            Guid.TryParse(trimmed, out _))
        {
            return trimmed;
        }

        // Convert plain boolean strings to Yes / No
        if (trimmed.Equals("true", StringComparison.OrdinalIgnoreCase)) return "Yes";
        if (trimmed.Equals("false", StringComparison.OrdinalIgnoreCase)) return "No";

        // 3. Humanize snake_case machine tokens (e.g. "single_proprietorship", "change_of_location", "billing_complaint")
        //    Only when there are no spaces and no digits (so serial/license/reference codes with digits stay untouched).
        if (!trimmed.Contains(' ') &&
            trimmed.Contains('_') &&
            !trimmed.Any(char.IsDigit))
        {
            var words = trimmed.Split('_', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            if (words.Length >= 2)
            {
                return string.Join(" ", words.Select(CapitalizeWord));
            }
        }

        // 4. Humanize camelCase / PascalCase option/enum tokens (e.g. "FirstTaker", "SingleProprietorship")
        //    Only on option-based field types (dropdown/select/radio/checkbox) or known enum tokens so proper nouns
        //    in text fields (e.g. "McDonald", "iPhone") are never split unexpectedly.
        var fieldTypeLower = (field?.FieldType ?? string.Empty).Trim().ToLowerInvariant();
        bool isOptionField = fieldTypeLower is "dropdown" or "select" or "radio" or "checkbox" or "checkbox_group" or "multi_select";
        bool isKnownEnumToken = trimmed.Equals("FirstTaker", StringComparison.OrdinalIgnoreCase) ||
                                trimmed.Equals("SingleProprietorship", StringComparison.OrdinalIgnoreCase) ||
                                trimmed.Equals("CivicActionGroup", StringComparison.OrdinalIgnoreCase);

        if ((isOptionField || isKnownEnumToken) &&
            !trimmed.Contains(' ') &&
            trimmed.Length >= 5 &&
            trimmed.All(char.IsLetter) &&
            trimmed.Any(char.IsLower) &&
            trimmed.Skip(1).Any(char.IsUpper))
        {
            var sb = new System.Text.StringBuilder(trimmed.Length + 6);
            for (int i = 0; i < trimmed.Length; i++)
            {
                var ch = trimmed[i];
                if (i > 0 && char.IsUpper(ch) && char.IsLower(trimmed[i - 1]))
                {
                    sb.Append(' ');
                }
                sb.Append(i == 0 ? char.ToUpperInvariant(ch) : ch);
            }
            return sb.ToString();
        }

        return trimmed;
    }

    private static string CapitalizeWord(string word)
    {
        if (string.IsNullOrWhiteSpace(word)) return string.Empty;
        if (word.Length <= 3 && word.All(char.IsUpper)) return word;
        return char.ToUpperInvariant(word[0]) + word[1..].ToLowerInvariant();
    }

    private static string? TryResolveOptionLabelFromValidationRules(string validationRulesJson, string targetValue)
    {
        var trimmedRules = validationRulesJson.Trim();
        if (!trimmedRules.StartsWith("{") && !trimmedRules.StartsWith("[")) return null;

        try
        {
            using var doc = JsonDocument.Parse(trimmedRules);
            string? MatchOptionsArray(JsonElement arr)
            {
                if (arr.ValueKind != JsonValueKind.Array) return null;
                foreach (var item in arr.EnumerateArray())
                {
                    if (item.ValueKind == JsonValueKind.Object)
                    {
                        string? val = null;
                        string? lbl = null;
                        foreach (var p in item.EnumerateObject())
                        {
                            if (p.Name.Equals("value", StringComparison.OrdinalIgnoreCase) && p.Value.ValueKind == JsonValueKind.String)
                                val = p.Value.GetString()?.Trim();
                            else if (p.Name.Equals("label", StringComparison.OrdinalIgnoreCase) && p.Value.ValueKind == JsonValueKind.String)
                                lbl = p.Value.GetString()?.Trim();
                        }

                        if (!string.IsNullOrWhiteSpace(val) &&
                            !string.IsNullOrWhiteSpace(lbl) &&
                            string.Equals(val, targetValue, StringComparison.OrdinalIgnoreCase))
                        {
                            return lbl;
                        }
                    }
                }
                return null;
            }

            if (doc.RootElement.ValueKind == JsonValueKind.Array)
            {
                return MatchOptionsArray(doc.RootElement);
            }

            if (doc.RootElement.ValueKind == JsonValueKind.Object)
            {
                if (doc.RootElement.TryGetProperty("options", out var optionsEl))
                {
                    var match = MatchOptionsArray(optionsEl);
                    if (!string.IsNullOrWhiteSpace(match)) return match;
                }

                if (doc.RootElement.TryGetProperty("variantOverrides", out var overridesEl) &&
                    overridesEl.ValueKind == JsonValueKind.Object)
                {
                    foreach (var ov in overridesEl.EnumerateObject())
                    {
                        if (ov.Value.ValueKind == JsonValueKind.Object &&
                            ov.Value.TryGetProperty("options", out var ovOpts))
                        {
                            var match = MatchOptionsArray(ovOpts);
                            if (!string.IsNullOrWhiteSpace(match)) return match;
                        }
                    }
                }
            }
        }
        catch
        {
            // Ignore malformed ValidationRules JSON
        }

        return null;
    }

    private static string? NonPlaceholderName(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;
        var trimmed = value.Trim();
        if (trimmed.Equals("Draft", StringComparison.OrdinalIgnoreCase) ||
            trimmed.Equals("Applicant", StringComparison.OrdinalIgnoreCase))
        {
            return null;
        }
        return trimmed;
    }

    private static string? NonPlaceholderEmail(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;
        var trimmed = value.Trim();
        if (trimmed.Equals("draft@example.com", StringComparison.OrdinalIgnoreCase))
        {
            return null;
        }
        return trimmed;
    }

    /// <summary>
    /// Decodes Form Builder repeatable section wrappers (<c>{"__sectionInstances":true,"instances":[...]}</c>)
    /// into a clean printable scalar string while passing ordinary values through unchanged.
    /// </summary>
    private static string? UnwrapSectionInstancesScalar(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var trimmed = raw.Trim();
        if (!trimmed.StartsWith("{") || !trimmed.Contains("__sectionInstances", StringComparison.Ordinal))
        {
            return trimmed;
        }

        try
        {
            using var doc = JsonDocument.Parse(trimmed);
            if (doc.RootElement.ValueKind == JsonValueKind.Object &&
                doc.RootElement.TryGetProperty("__sectionInstances", out var marker))
            {
                JsonElement instancesElem = default;
                bool hasInstances = false;
                if (marker.ValueKind == JsonValueKind.Array)
                {
                    instancesElem = marker;
                    hasInstances = true;
                }
                else if (marker.ValueKind == JsonValueKind.True &&
                         doc.RootElement.TryGetProperty("instances", out var instances) &&
                         instances.ValueKind == JsonValueKind.Array)
                {
                    instancesElem = instances;
                    hasInstances = true;
                }

                if (hasInstances)
                {
                    var parts = new List<string>();
                    foreach (var inst in instancesElem.EnumerateArray())
                    {
                        string? item = inst.ValueKind switch
                        {
                            JsonValueKind.String => inst.GetString()?.Trim(),
                            JsonValueKind.Number => inst.ToString(),
                            JsonValueKind.True => "Yes",
                            JsonValueKind.False => "No",
                            _ => null
                        };
                        if (!string.IsNullOrWhiteSpace(item) && !parts.Contains(item, StringComparer.OrdinalIgnoreCase))
                        {
                            parts.Add(item);
                        }
                    }
                    return parts.Count > 0 ? string.Join(" / ", parts) : null;
                }
            }
        }
        catch
        {
            // Fall through to raw trimmed string
        }

        return trimmed;
    }

    /// <summary>
    /// Extracts cloned JSON object rows from a plain JSON array (<c>[{...}]</c>),
    /// a spreadsheet envelope (<c>{"__format":"spreadsheet","columns":[...],"rows":[[...]]}</c>),
    /// or a repeatable section wrapper (<c>{"__sectionInstances":[...]}</c> or <c>{"__sectionInstances":true,"instances":[...]}</c>).
    /// </summary>
    private static List<JsonElement> ExtractRepeaterRows(string? raw)
    {
        var rows = new List<JsonElement>();
        if (string.IsNullOrWhiteSpace(raw)) return rows;
        var trimmed = raw.Trim();

        try
        {
            // Support FormSpreadsheetGrid tabular payloads (Row 94)
            if (trimmed.StartsWith("{") && trimmed.Contains("\"__format\"", StringComparison.Ordinal))
            {
                if (EDGE.Application.Common.Helpers.TabularFieldPayloadHelper.TryEnumerateSpreadsheetRowsAsDictionaries(trimmed, 500, out var tabularRows, out _) &&
                    tabularRows.Count > 0)
                {
                    foreach (var dict in tabularRows)
                    {
                        var jsonStr = JsonSerializer.Serialize(dict);
                        using var rowDoc = JsonDocument.Parse(jsonStr);
                        rows.Add(rowDoc.RootElement.Clone());
                    }
                    return rows;
                }
            }

            if (trimmed.StartsWith("[") && trimmed.EndsWith("]"))
            {
                using var doc = JsonDocument.Parse(trimmed);
                if (doc.RootElement.ValueKind == JsonValueKind.Array)
                {
                    foreach (var el in doc.RootElement.EnumerateArray())
                    {
                        if (el.ValueKind == JsonValueKind.Object)
                        {
                            rows.Add(el.Clone());
                        }
                    }
                }
                return rows;
            }

            if (trimmed.StartsWith("{") && trimmed.Contains("__sectionInstances", StringComparison.Ordinal))
            {
                using var doc = JsonDocument.Parse(trimmed);
                if (doc.RootElement.ValueKind == JsonValueKind.Object &&
                    doc.RootElement.TryGetProperty("__sectionInstances", out var marker))
                {
                    JsonElement instancesElem = default;
                    bool hasInstances = false;
                    if (marker.ValueKind == JsonValueKind.Array)
                    {
                        instancesElem = marker;
                        hasInstances = true;
                    }
                    else if (marker.ValueKind == JsonValueKind.True &&
                             doc.RootElement.TryGetProperty("instances", out var instances) &&
                             instances.ValueKind == JsonValueKind.Array)
                    {
                        instancesElem = instances;
                        hasInstances = true;
                    }

                    if (hasInstances)
                    {
                        foreach (var inst in instancesElem.EnumerateArray())
                        {
                            if (inst.ValueKind == JsonValueKind.Object)
                            {
                                rows.Add(inst.Clone());
                            }
                            else if (inst.ValueKind == JsonValueKind.Array)
                            {
                                foreach (var nested in inst.EnumerateArray())
                                {
                                    if (nested.ValueKind == JsonValueKind.Object)
                                    {
                                        rows.Add(nested.Clone());
                                    }
                                }
                            }
                            else if (inst.ValueKind == JsonValueKind.String)
                            {
                                var instStr = inst.GetString();
                                if (!string.IsNullOrWhiteSpace(instStr))
                                {
                                    rows.AddRange(ExtractRepeaterRows(instStr));
                                }
                            }
                        }
                    }
                }
            }
        }
        catch
        {
            // Ignore malformed JSON payloads
        }

        return rows;
    }

    private static List<JsonElement> FindDynamicRepeaterRows(List<FormFieldValue> fields, params string[] expectedRowKeys)
    {
        var matched = new List<JsonElement>();
        if (fields == null || fields.Count == 0 || expectedRowKeys == null || expectedRowKeys.Length == 0)
        {
            return matched;
        }

        foreach (var fv in fields)
        {
            if (fv == null || string.IsNullOrWhiteSpace(fv.Value)) continue;
            var trimmed = fv.Value.Trim();
            if (!trimmed.StartsWith("[") && !trimmed.Contains("__sectionInstances", StringComparison.Ordinal))
            {
                continue;
            }

            var rows = ExtractRepeaterRows(trimmed);
            foreach (var row in rows)
            {
                if (expectedRowKeys.Any(k => !string.IsNullOrWhiteSpace(GetJsonString(row, k))))
                {
                    matched.Add(row);
                }
            }
        }

        return matched;
    }

    private static FormFieldValue? FindField(List<FormFieldValue> fieldValues, params string[] keywords)
    {
        if (fieldValues == null || fieldValues.Count == 0 || keywords == null || keywords.Length == 0)
            return null;

        // Pass 1: Exact canonical FieldId match with non-empty value (resolves ambiguous labels like "Type", "Date", "Service", "Unit")
        var idMap = CanonicalFieldIds.Value;
        foreach (var kw in keywords)
        {
            if (idMap.TryGetValue(kw, out var canonicalId))
            {
                var idMatch = fieldValues.FirstOrDefault(f => f.FieldId == canonicalId && !string.IsNullOrWhiteSpace(f.Value));
                if (idMatch != null) return idMatch;
            }
        }

        // Pass 2: Label / normalized-label match with non-empty value
        var nonEmptyLabelMatch = fieldValues.FirstOrDefault(f => !string.IsNullOrWhiteSpace(f.Value) && MatchesKey(f, keywords));
        if (nonEmptyLabelMatch != null) return nonEmptyLabelMatch;

        // Pass 3: Any matching field (including empty) for presence checks
        return fieldValues.FirstOrDefault(f => MatchesKey(f, keywords));
    }

    private static bool MatchesKey(FormFieldValue f, params string[] keywords)
    {
        if (f == null || keywords == null || keywords.Length == 0) return false;

        var idMap = CanonicalFieldIds.Value;
        if (f.FieldId != Guid.Empty)
        {
            foreach (var kw in keywords)
            {
                if (idMap.TryGetValue(kw, out var canonicalId) && f.FieldId == canonicalId)
                    return true;
            }
        }

        var customLabel = (f.CustomLabel ?? string.Empty).ToLowerInvariant();
        var fieldLabel = (f.Field?.Label ?? string.Empty).ToLowerInvariant();
        var normCustom = NormalizeFieldToken(customLabel);
        var normField = NormalizeFieldToken(fieldLabel);

        foreach (var k in keywords)
        {
            if (string.IsNullOrWhiteSpace(k)) continue;
            var lowerK = k.ToLowerInvariant();
            if ((!string.IsNullOrEmpty(customLabel) && customLabel.Contains(lowerK)) ||
                (!string.IsNullOrEmpty(fieldLabel) && fieldLabel.Contains(lowerK)))
            {
                return true;
            }

            var normK = NormalizeFieldToken(lowerK);
            if (normK.Length >= 4 &&
                ((!string.IsNullOrEmpty(normCustom) && normCustom.Contains(normK)) ||
                 (!string.IsNullOrEmpty(normField) && normField.Contains(normK))))
            {
                return true;
            }
        }

        return false;
    }

    private static string NormalizeFieldToken(string raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return string.Empty;
        var chars = raw.Where(char.IsLetterOrDigit).ToArray();
        return new string(chars);
    }

    private static string SanitizeFileToken(string raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return "FORM";
        var cleaned = EDGE.Application.Common.Helpers.TextNormalizationHelper.FoldToAsciiFileToken(raw, allowDot: false);
        return string.IsNullOrWhiteSpace(cleaned) ? "FORM" : cleaned;
    }
}
