using System;
using System.Linq;
using System.Text.RegularExpressions;
using EDGE.Application.Applications.Helpers;
using EDGE.Application.Common.Helpers;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Printing.Models;

namespace EDGE.Infrastructure.Printing.Services;

/// <summary>
/// Maps real database StatementOfAccount and Application entities
/// to printable StatementOfAccountModel matching official NTC SOA form layout.
/// </summary>
public static class StatementOfAccountPrintMapper
{
    public static StatementOfAccountModel MapToPrintModel(
        StatementOfAccount? soa = null,
        EDGE.Domain.Entities.Application? app = null,
        OrderOfPayment? op = null,
        EDGE.Application.Applications.Dtos.RegionalSignatoriesDto? regionalSignatories = null,
        OfficialReceipt? receipt = null,
        string? overrideOrNumber = null,
        IEnumerable<OfficialReceipt>? receipts = null,
        SoaNote? tenantSoaNote = null,
        RegionalConfigurationDto? regionalConfig = null,
        ResolvedSoaApprovingOfficer? actualApprovingOfficer = null,
        string? actualEvaluatorTitle = null)
    {
        var sheets = MapToPrintModels(
            soa: soa,
            app: app,
            op: op,
            regionalSignatories: regionalSignatories,
            receipt: receipt,
            overrideOrNumber: overrideOrNumber,
            receipts: receipts,
            tenantSoaNote: tenantSoaNote,
            regionalConfig: regionalConfig,
            actualApprovingOfficer: actualApprovingOfficer,
            actualEvaluatorTitle: actualEvaluatorTitle);
        return sheets[0];
    }

    /// <summary>
    /// Maps a single StatementOfAccount into 1 or more official NTC SOA sheet models (3 particulars per sheet),
    /// preserving the exact same SOA Number (AccountNo) across all continuation sheets when >3 particulars exist.
    /// </summary>
    public static List<StatementOfAccountModel> MapToPrintModels(
        StatementOfAccount? soa = null,
        EDGE.Domain.Entities.Application? app = null,
        OrderOfPayment? op = null,
        EDGE.Application.Applications.Dtos.RegionalSignatoriesDto? regionalSignatories = null,
        OfficialReceipt? receipt = null,
        string? overrideOrNumber = null,
        IEnumerable<OfficialReceipt>? receipts = null,
        SoaNote? tenantSoaNote = null,
        RegionalConfigurationDto? regionalConfig = null,
        ResolvedSoaApprovingOfficer? actualApprovingOfficer = null,
        string? actualEvaluatorTitle = null)
    {
        var baseModel = BuildBasePrintModel(
            soa: soa,
            app: app,
            op: op,
            regionalSignatories: regionalSignatories,
            receipt: receipt,
            overrideOrNumber: overrideOrNumber,
            receipts: receipts,
            tenantSoaNote: tenantSoaNote,
            regionalConfig: regionalConfig,
            actualApprovingOfficer: actualApprovingOfficer,
            actualEvaluatorTitle: actualEvaluatorTitle,
            out var creationDate,
            out var activeOp,
            out var primaryService);

        // Collect all persisted SOA line items (or OP fallback)
        var lineItemsToMap = soa?.LineItems?
            .OrderBy(li => li.ParticularColumnIndex > 0 ? li.ParticularColumnIndex : 1)
            .ThenBy(li => li.Id)
            .ToList();

        if ((lineItemsToMap == null || lineItemsToMap.Count == 0) && activeOp != null && activeOp.AmountDue > 0)
        {
            lineItemsToMap = new List<SoaLineItem>
            {
                new SoaLineItem
                {
                    Particular = primaryService?.Name ?? "Regulatory & Statutory Assessment Fee",
                    ItemCode = "NTC-FEE",
                    Amount = activeOp.AmountDue,
                    ValidityYears = 1,
                    NoOfUnits = 1,
                    ParticularColumnIndex = 1
                }
            };
        }

        var defaultParticularNumber = ResolveParticularNumber(app);
        if (lineItemsToMap == null || lineItemsToMap.Count == 0)
        {
            baseModel.Particular1Header = !string.IsNullOrWhiteSpace(defaultParticularNumber) ? defaultParticularNumber : baseModel.AccountNo;
            baseModel.Particular1PeriodCovered = string.Empty;
            baseModel.PageNumber = 1;
            baseModel.TotalPages = 1;
            baseModel.OverallGrandTotal = soa?.TotalAmount ?? activeOp?.AmountDue;
            return new List<StatementOfAccountModel> { baseModel };
        }

        var columnGroups = lineItemsToMap
            .GroupBy(li => li.ParticularColumnIndex > 0 ? li.ParticularColumnIndex : 1)
            .OrderBy(g => g.Key)
            .Select(g => new { ColumnIndex = g.Key, Items = g.ToList() })
            .ToList();

        var overallGrandTotal = soa != null && soa.TotalAmount > 0
            ? soa.TotalAmount
            : lineItemsToMap.Sum(li => li.Amount);

        const int particularsPerSheet = 3;
        var totalSheets = Math.Max(1, (int)Math.Ceiling(columnGroups.Count / (double)particularsPerSheet));
        var sheets = new List<StatementOfAccountModel>(totalSheets);

        for (int sheetIdx = 0; sheetIdx < totalSheets; sheetIdx++)
        {
            var sheet = sheetIdx == 0 ? baseModel : CloneMetadataOnly(baseModel);
            sheet.PageNumber = sheetIdx + 1;
            sheet.TotalPages = totalSheets;
            sheet.OverallGrandTotal = overallGrandTotal;

            var batch = columnGroups
                .Skip(sheetIdx * particularsPerSheet)
                .Take(particularsPerSheet)
                .ToList();

            for (int slot = 0; slot < batch.Count; slot++)
            {
                var group = batch[slot];
                var explicitHeader = group.Items
                    .Select(li => li.ParticularGroupHeader?.Trim())
                    .FirstOrDefault(h => !string.IsNullOrWhiteSpace(h));

                var slotHeader = !string.IsNullOrWhiteSpace(explicitHeader)
                    ? explicitHeader!
                    : (sheetIdx == 0 && slot == 0
                        ? (!string.IsNullOrWhiteSpace(defaultParticularNumber) ? defaultParticularNumber : sheet.AccountNo)
                        : $"Particular {group.ColumnIndex}");

                var slotPeriod = ResolvePeriodCovered(group.Items, creationDate);

                if (slot == 0)
                {
                    sheet.Particular1Header = slotHeader;
                    sheet.Particular1PeriodCovered = slotPeriod;
                }
                else if (slot == 1)
                {
                    sheet.Particular2Header = slotHeader;
                    sheet.Particular2PeriodCovered = slotPeriod;
                }
                else
                {
                    sheet.Particular3Header = slotHeader;
                    sheet.Particular3PeriodCovered = slotPeriod;
                }

                foreach (var li in group.Items)
                {
                    MapLineItemToSheetSlot(sheet, li, slot, primaryService);
                }
            }

            sheets.Add(sheet);
        }

        return sheets;
    }

    private static string ResolvePeriodCovered(List<SoaLineItem> groupItems, DateTime creationDate)
    {
        var firstWithPeriod = groupItems.FirstOrDefault(li => li.PeriodOfCoverageStart.HasValue && li.PeriodOfCoverageEnd.HasValue);
        if (firstWithPeriod != null && firstWithPeriod.PeriodOfCoverageStart.HasValue && firstWithPeriod.PeriodOfCoverageEnd.HasValue)
        {
            return $"{firstWithPeriod.PeriodOfCoverageStart.Value:MM/dd/yyyy} to {firstWithPeriod.PeriodOfCoverageEnd.Value:MM/dd/yyyy}";
        }

        if (groupItems.Any(li => li.ValidityYears > 0))
        {
            var maxYears = groupItems.Max(li => li.ValidityYears);
            return $"{creationDate:MM/dd/yyyy} to {creationDate.AddYears(maxYears):MM/dd/yyyy}";
        }

        return string.Empty;
    }

    private static StatementOfAccountFeeDetail GetSlotDetail(StatementOfAccountItem item, int slot) =>
        slot switch
        {
            0 => item.Particular1,
            1 => item.Particular2,
            _ => item.Particular3
        };

    private static void MapLineItemToSheetSlot(
        StatementOfAccountModel sheet,
        SoaLineItem li,
        int slot,
        Service? primaryService)
    {
        var matched = FindMatchingSoaRow(sheet.Items, li, primaryService);
        var feeRate = li.FeeRate > 0 ? li.FeeRate : (li.NoOfUnits > 1 ? li.Amount / li.NoOfUnits : li.Amount);
        var percentText = li.Percentage.HasValue && li.Percentage.Value > 0
            ? $"{li.Percentage.Value:0.##}%"
            : null;

        if (matched != null)
        {
            var detail = GetSlotDetail(matched, slot);
            detail.Fees = feeRate;
            detail.Amount = (detail.Amount ?? 0m) + li.Amount;
            if (li.ValidityYears > 0) detail.NoOfYrs = li.ValidityYears.ToString();
            if (!string.IsNullOrWhiteSpace(percentText)) detail.Percent = percentText;
            if (li.NoOfUnits > 0) detail.NoOfUnits = li.NoOfUnits.ToString();
            return;
        }

        var othersItem = sheet.Items.FirstOrDefault(i => i.Category == SoaCategory.OtherApplication &&
            (i.Description == "Others" || i.Description.StartsWith("Others", StringComparison.OrdinalIgnoreCase)));
        var othersDetail = othersItem != null ? GetSlotDetail(othersItem, slot) : null;
        if (othersItem != null && othersDetail != null && (othersDetail.Amount == null || othersDetail.Amount == 0m))
        {
            var safeParticular = li.Particular ?? "Other Fee";
            if (slot == 0)
            {
                othersItem.Description = safeParticular.StartsWith("Others", StringComparison.OrdinalIgnoreCase)
                    ? safeParticular
                    : $"Others: {safeParticular}";
                othersItem.Code = !string.IsNullOrWhiteSpace(li.ItemCode) ? li.ItemCode : "4-02-01-990";
            }
            othersDetail.Fees = feeRate;
            othersDetail.Amount = li.Amount;
            if (li.ValidityYears > 0) othersDetail.NoOfYrs = li.ValidityYears.ToString();
            if (!string.IsNullOrWhiteSpace(percentText)) othersDetail.Percent = percentText;
            if (li.NoOfUnits > 0) othersDetail.NoOfUnits = li.NoOfUnits.ToString();
            return;
        }

        var newItem = new StatementOfAccountItem
        {
            Code = li.ItemCode ?? string.Empty,
            Description = li.Particular ?? "Other Fee",
            Category = SoaCategory.OtherApplication
        };
        var newDetail = GetSlotDetail(newItem, slot);
        newDetail.Fees = feeRate;
        newDetail.Amount = li.Amount;
        if (li.ValidityYears > 0) newDetail.NoOfYrs = li.ValidityYears.ToString();
        if (!string.IsNullOrWhiteSpace(percentText)) newDetail.Percent = percentText;
        if (li.NoOfUnits > 0) newDetail.NoOfUnits = li.NoOfUnits.ToString();
        sheet.Items.Add(newItem);
    }

    private static StatementOfAccountItem? FindMatchingSoaRow(
        List<StatementOfAccountItem> items,
        SoaLineItem li,
        Service? primaryService)
    {
        var part = (li.Particular ?? string.Empty).Trim();
        var partLower = part.ToLowerInvariant();
        var rawCode = (li.ItemCode ?? string.Empty).Trim();
        var canonical = EDGE.Domain.Constants.FeeConstants.Codes.NormalizeCanonicalCode(rawCode, part);
        var catType = primaryService?.ServiceCategory?.Type;

        SoaCategory preferredCategory = catType switch
        {
            ServiceCategoryType.Permit => SoaCategory.Permits,
            ServiceCategoryType.Certificate => SoaCategory.AmateurRoc,
            ServiceCategoryType.License => SoaCategory.Licenses,
            _ => SoaCategory.Licenses
        };

        if (partLower.Contains("(permits)")) preferredCategory = SoaCategory.Permits;
        else if (partLower.Contains("(amateur") || partLower.Contains("roc")) preferredCategory = SoaCategory.AmateurRoc;
        else if (partLower.Contains("(licenses)")) preferredCategory = SoaCategory.Licenses;

        // 1. Canonical / semantic match (prevents 4-02-01-010 collisions between PUR, POS, CPF, and Permit Fees)
        if (canonical == EDGE.Domain.Constants.FeeConstants.Codes.Dst || partLower.Contains("documentary stamp") || partLower.Contains("dst"))
            return items.FirstOrDefault(i => i.Category == SoaCategory.OtherApplication && i.Description.Contains("DST", StringComparison.OrdinalIgnoreCase));

        if (canonical == EDGE.Domain.Constants.FeeConstants.Codes.Modification || partLower.Contains("modification"))
            return items.FirstOrDefault(i => i.Category == SoaCategory.OtherApplication && i.Description.Contains("Modification", StringComparison.OrdinalIgnoreCase));

        if (canonical == EDGE.Domain.Constants.FeeConstants.Codes.Exam || partLower.Contains("examination") || partLower.Contains("exam fee"))
            return items.FirstOrDefault(i => i.Category == SoaCategory.OtherApplication && i.Description.Contains("Examination", StringComparison.OrdinalIgnoreCase));

        if (partLower.Contains("registration fee"))
            return items.FirstOrDefault(i => i.Category == SoaCategory.OtherApplication && i.Description.Contains("Registration", StringComparison.OrdinalIgnoreCase));

        if (partLower.Contains("supervision") || partLower.Contains("regulation"))
            return items.FirstOrDefault(i => i.Category == SoaCategory.OtherApplication && i.Description.Contains("Supervision", StringComparison.OrdinalIgnoreCase));

        if (partLower.Contains("verification") || partLower.Contains("authentication"))
            return items.FirstOrDefault(i => i.Category == SoaCategory.OtherApplication && i.Description.Contains("Verification", StringComparison.OrdinalIgnoreCase));

        if (partLower.Contains("clearance") || partLower.Contains("certification fee"))
            return items.FirstOrDefault(i => i.Category == SoaCategory.OtherApplication && i.Description.Contains("Clearance", StringComparison.OrdinalIgnoreCase));

        if (partLower.Contains("miscellaneous"))
            return items.FirstOrDefault(i => i.Category == SoaCategory.OtherApplication && i.Description.Contains("Miscellaneous", StringComparison.OrdinalIgnoreCase));

        if (canonical == EDGE.Domain.Constants.FeeConstants.Codes.Seminar || partLower.Contains("seminar"))
            return items.FirstOrDefault(i => i.Category == SoaCategory.AmateurRoc && i.Description.Contains("Seminar", StringComparison.OrdinalIgnoreCase));

        if (canonical == EDGE.Domain.Constants.FeeConstants.Codes.Purchase || partLower.Contains("permit to purchase") || partLower.Contains("purchase permit"))
            return items.FirstOrDefault(i => i.Category == SoaCategory.Licenses && i.Description.Contains("Permit to Purchase", StringComparison.OrdinalIgnoreCase));

        if (canonical == EDGE.Domain.Constants.FeeConstants.Codes.Possess || canonical == EDGE.Domain.Constants.FeeConstants.Codes.PossessPermit || partLower.Contains("possess") || partLower.Contains("storage"))
            return items.FirstOrDefault(i => i.Category == SoaCategory.Licenses && i.Description.Contains("Possess", StringComparison.OrdinalIgnoreCase));

        if (canonical == EDGE.Domain.Constants.FeeConstants.Codes.ConstructionPermit || partLower.Contains("construction"))
            return items.FirstOrDefault(i => i.Category == SoaCategory.Licenses && i.Description.Contains("Construction", StringComparison.OrdinalIgnoreCase));

        if (canonical == EDGE.Domain.Constants.FeeConstants.Codes.SpectrumUsage || partLower.Contains("spectrum") || partLower.Contains("suf"))
            return items.FirstOrDefault(i => i.Category == SoaCategory.Licenses && i.Description.Contains("SUF", StringComparison.OrdinalIgnoreCase));

        if (canonical == EDGE.Domain.Constants.FeeConstants.Codes.FilingFee || partLower.Contains("filing fee") || partLower.Contains("filling fee") || partLower.Contains("application fee"))
        {
            if (preferredCategory == SoaCategory.Permits)
                return items.FirstOrDefault(i => i.Category == SoaCategory.Permits && (i.Description.Contains("Filling", StringComparison.OrdinalIgnoreCase) || i.Description.Contains("Filing", StringComparison.OrdinalIgnoreCase)));
            if (preferredCategory == SoaCategory.AmateurRoc)
                return items.FirstOrDefault(i => i.Category == SoaCategory.AmateurRoc && i.Description.Contains("Filing", StringComparison.OrdinalIgnoreCase));
            return items.FirstOrDefault(i => i.Category == SoaCategory.Licenses && (i.Description.Contains("Filling", StringComparison.OrdinalIgnoreCase) || i.Description.Contains("Filing", StringComparison.OrdinalIgnoreCase)));
        }

        if (canonical == EDGE.Domain.Constants.FeeConstants.Codes.InspectionFee || partLower.Contains("inspection"))
        {
            if (preferredCategory == SoaCategory.Permits)
                return items.FirstOrDefault(i => i.Category == SoaCategory.Permits && i.Description.Contains("Inspection", StringComparison.OrdinalIgnoreCase));
            return items.FirstOrDefault(i => i.Category == SoaCategory.Licenses && i.Description.Contains("Inspection", StringComparison.OrdinalIgnoreCase));
        }

        if (canonical == EDGE.Domain.Constants.FeeConstants.Codes.PermitFee || partLower.Contains("permit fee"))
            return items.FirstOrDefault(i => i.Category == SoaCategory.Permits && i.Description.Contains("Permit Fees", StringComparison.OrdinalIgnoreCase));

        var isRocService = primaryService != null &&
            ((primaryService.Name != null && primaryService.Name.Contains("Operator", StringComparison.OrdinalIgnoreCase)) ||
             (primaryService.Code != null && primaryService.Code.Contains("ROC", StringComparison.OrdinalIgnoreCase))) &&
            (primaryService.Name == null || !primaryService.Name.Contains("Station License", StringComparison.OrdinalIgnoreCase));

        if (partLower.Contains("operator's cert") || partLower.Contains("operator cert") || partLower.Contains("radio operator") || partLower.Contains("roc") ||
            (isRocService && (canonical == EDGE.Domain.Constants.FeeConstants.Codes.LicenseFee || partLower.Contains("certificate"))))
            return items.FirstOrDefault(i => i.Category == SoaCategory.AmateurRoc && i.Description.Contains("Operator", StringComparison.OrdinalIgnoreCase));

        if (canonical == EDGE.Domain.Constants.FeeConstants.Codes.LicenseFee || partLower.Contains("radio station license") || partLower.Contains("license fee"))
        {
            if (preferredCategory == SoaCategory.AmateurRoc)
                return items.FirstOrDefault(i => i.Category == SoaCategory.AmateurRoc && i.Description.Contains("Radio Station License", StringComparison.OrdinalIgnoreCase));
            return items.FirstOrDefault(i => i.Category == SoaCategory.Licenses && i.Description.Contains("Radio Station License", StringComparison.OrdinalIgnoreCase));
        }

        if (canonical == EDGE.Domain.Constants.FeeConstants.Codes.Surcharge || canonical == EDGE.Domain.Constants.FeeConstants.Codes.SurchargeSuf || partLower.Contains("surcharge") || partLower.Contains("fine") || partLower.Contains("penalty"))
        {
            if (preferredCategory == SoaCategory.Permits)
                return items.FirstOrDefault(i => i.Category == SoaCategory.Permits && i.Description.Contains("Surcharge", StringComparison.OrdinalIgnoreCase));
            if (preferredCategory == SoaCategory.AmateurRoc)
                return items.FirstOrDefault(i => i.Category == SoaCategory.AmateurRoc && i.Description.Contains("Surcharge", StringComparison.OrdinalIgnoreCase));
            return items.FirstOrDefault(i => i.Category == SoaCategory.Licenses && i.Description.Contains("Surcharge", StringComparison.OrdinalIgnoreCase));
        }

        // 2. Fallback: exact description or UACS code match
        return items.FirstOrDefault(i =>
            (!string.IsNullOrWhiteSpace(part) && i.Description.Contains(part, StringComparison.OrdinalIgnoreCase)) ||
            (!string.IsNullOrWhiteSpace(part) && part.Contains(i.Description, StringComparison.OrdinalIgnoreCase)) ||
            (!string.IsNullOrWhiteSpace(rawCode) && string.Equals(i.Code, rawCode, StringComparison.OrdinalIgnoreCase)));
    }

    private static StatementOfAccountModel CloneMetadataOnly(StatementOfAccountModel source)
    {
        var clone = new StatementOfAccountModel
        {
            AgencyName = source.AgencyName,
            RegionalOfficeName = source.RegionalOfficeName,
            Title = source.Title,
            PayorName = source.PayorName,
            AccountNo = source.AccountNo,
            Subtitle = source.Subtitle,
            Date = source.Date,
            IsNew = source.IsNew,
            IsMod = source.IsMod,
            IsCo = source.IsCo,
            IsMa = source.IsMa,
            IsRen = source.IsRen,
            IsDup = source.IsDup,
            IsCv = source.IsCv,
            IsRoc = source.IsRoc,
            IsOthersRroca = source.IsOthersRroca,
            IsMs = source.IsMs,
            IsOthers = source.IsOthers,
            OthersText = source.OthersText,
            PaymentDueDate = source.PaymentDueDate,
            IsForAssessmentOnly = source.IsForAssessmentOnly,
            IsEndorsedForPayment = source.IsEndorsedForPayment,
            OrNo = source.OrNo,
            OrNumbers = new List<string>(source.OrNumbers),
            OrAmount = source.OrAmount,
            OrDate = source.OrDate,
            OrBy = source.OrBy,
            PreparedByTitle = source.PreparedByTitle,
            PreparedByName = source.PreparedByName,
            PreparedByUserId = source.PreparedByUserId,
            PreparedBySignature = source.PreparedBySignature,
            PreparedBySignatureBytes = source.PreparedBySignatureBytes,
            ApprovedByTitle = source.ApprovedByTitle,
            ApprovedByName = source.ApprovedByName,
            ApprovedByUserId = source.ApprovedByUserId,
            ApprovedBySignature = source.ApprovedBySignature,
            ApprovedBySignatureBytes = source.ApprovedBySignatureBytes,
            Remarks = source.Remarks,
            MonthOf = source.MonthOf,
            IsAccountableFormOverlay = source.IsAccountableFormOverlay
        };
        return clone;
    }

    private static StatementOfAccountModel BuildBasePrintModel(
        StatementOfAccount? soa,
        EDGE.Domain.Entities.Application? app,
        OrderOfPayment? op,
        EDGE.Application.Applications.Dtos.RegionalSignatoriesDto? regionalSignatories,
        OfficialReceipt? receipt,
        string? overrideOrNumber,
        IEnumerable<OfficialReceipt>? receipts,
        SoaNote? tenantSoaNote,
        RegionalConfigurationDto? regionalConfig,
        ResolvedSoaApprovingOfficer? actualApprovingOfficer,
        string? actualEvaluatorTitle,
        out DateTime creationDate,
        out OrderOfPayment? activeOp,
        out Service? primaryService)
    {
        var model = new StatementOfAccountModel();

        // 1. Resolve effective Order of Payment reference
        var paidOp = app?.OrdersOfPayment?
            .OrderByDescending(o => o.PaidAt ?? o.CreatedAt)
            .FirstOrDefault(o => o.Status == EDGE.Domain.Enums.OpStatus.Paid || !string.IsNullOrWhiteSpace(o.OfficialReceiptNumber));

        activeOp = op
            ?? paidOp
            ?? app?.OrdersOfPayment.FirstOrDefault(o => soa != null && o.StatementOfAccountId == soa.Id)
            ?? app?.OrdersOfPayment.OrderByDescending(o => o.CreatedAt).FirstOrDefault();

        // 2. Basic Metadata & Payor
        model.AgencyName = "NATIONAL TELECOMMUNICATIONS COMMISSION";
        model.RegionalOfficeName = !string.IsNullOrWhiteSpace(app?.Office)
            ? app.Office.Trim()
            : (!string.IsNullOrWhiteSpace(regionalSignatories?.OfficeName)
                ? regionalSignatories.OfficeName.Trim()
                : (!string.IsNullOrWhiteSpace(app?.Region?.Name) ? app.Region.Name.Trim() : null));
        model.Title = "Statement of Account";

        var isBulkConsolidatedSoa = (app?.SubmissionMode == SubmissionMode.Bulk || (app?.ApplicationApplicants?.Count ?? 0) > 1)
                                    && (soa == null || !soa.ApplicantId.HasValue);
        var isPerApplicantSoa = soa?.ApplicantId.HasValue == true;

        var companyName = app?.User?.CompanyDetail?.Name
            ?? app?.ApplicationApplicants
                .Select(aa => aa.Applicant?.CompanyDetail?.Name ?? aa.Applicant?.ApplicantDetail?.CompanyDetail?.Name)
                .FirstOrDefault(n => !string.IsNullOrWhiteSpace(n));

        var targetApplicantForSoa = isPerApplicantSoa
            ? app?.ApplicationApplicants.Select(aa => aa.Applicant).FirstOrDefault(a => a != null && a.Id == soa!.ApplicantId!.Value)
            : app?.ApplicationApplicants.Select(aa => aa.Applicant).FirstOrDefault(a => a != null);

        var targetApplicantPersonalName = targetApplicantForSoa?.ApplicantDetail != null
            ? string.Join(" ", new[]
            {
                targetApplicantForSoa.ApplicantDetail.FirstName,
                targetApplicantForSoa.ApplicantDetail.MiddleName,
                targetApplicantForSoa.ApplicantDetail.LastName,
                targetApplicantForSoa.ApplicantDetail.Suffix
            }.Where(s => !string.IsNullOrWhiteSpace(s)).Select(s => s!.Trim()))
            : null;

        var fallbackApplicantName = isBulkConsolidatedSoa && !string.IsNullOrWhiteSpace(companyName)
            ? companyName!.Trim()
            : (isPerApplicantSoa && !string.IsNullOrWhiteSpace(targetApplicantPersonalName)
                ? targetApplicantPersonalName
                : (targetApplicantForSoa?.CompanyDetail?.Name ?? targetApplicantPersonalName ?? companyName));

        if (isBulkConsolidatedSoa && !string.IsNullOrWhiteSpace(companyName))
        {
            // For Bulk Consolidated SOA, ensure payor is the Company, not an individual applicant or representative
            var issuedName = soa?.IssuedToName?.Trim();
            var isPersonalOrRep = string.IsNullOrWhiteSpace(issuedName) ||
                (app?.ApplicationApplicants.Any(aa =>
                    aa.Applicant?.ApplicantDetail != null &&
                    (string.Equals(issuedName, $"{aa.Applicant.ApplicantDetail.FirstName} {aa.Applicant.ApplicantDetail.LastName}".Trim(), StringComparison.OrdinalIgnoreCase) ||
                     string.Equals(issuedName, string.Join(" ", new[] { aa.Applicant.ApplicantDetail.FirstName, aa.Applicant.ApplicantDetail.MiddleName, aa.Applicant.ApplicantDetail.LastName, aa.Applicant.ApplicantDetail.Suffix }.Where(s => !string.IsNullOrWhiteSpace(s)).Select(s => s!.Trim())), StringComparison.OrdinalIgnoreCase))) == true) ||
                (app?.User != null && string.Equals(issuedName, $"{app.User.FirstName} {app.User.LastName}".Trim(), StringComparison.OrdinalIgnoreCase) && !string.Equals(issuedName, companyName.Trim(), StringComparison.OrdinalIgnoreCase));

            model.PayorName = isPersonalOrRep ? companyName.Trim() : issuedName!;
        }
        else if (isPerApplicantSoa && !string.IsNullOrWhiteSpace(targetApplicantPersonalName))
        {
            // For By-Applicant SOA, ensure payor is the Individual Applicant, not the Company
            var issuedName = soa?.IssuedToName?.Trim();
            var isCompanyName = string.IsNullOrWhiteSpace(issuedName) ||
                (!string.IsNullOrWhiteSpace(companyName) && string.Equals(issuedName, companyName.Trim(), StringComparison.OrdinalIgnoreCase));

            model.PayorName = isCompanyName ? targetApplicantPersonalName : issuedName!;
        }
        else
        {
            model.PayorName = !string.IsNullOrWhiteSpace(soa?.IssuedToName)
                ? soa.IssuedToName
                : (fallbackApplicantName ?? (app?.User != null ? $"{app.User.FirstName} {app.User.LastName}".Trim() : "Applicant"));
        }

        model.AccountNo = app?.Intent == ApplicationIntent.AssessmentOnly
            ? string.Empty
            : (!string.IsNullOrWhiteSpace(soa?.SoaNumber)
                ? soa.SoaNumber
                : (app?.ReferenceNumber != null ? $"SOA-{app.ReferenceNumber}" : (activeOp?.OpNumber != null ? $"SOA-{activeOp.OpNumber}" : "SOA-TEMP")));

        creationDate = soa != null && soa.CreatedAt != default
            ? soa.CreatedAt
            : (activeOp != null && activeOp.CreatedAt != default ? activeOp.CreatedAt : (app != null && app.CreatedAt != default ? app.CreatedAt : DateTime.UtcNow));

        model.Date = creationDate.ToString("MMMM dd, yyyy");
        model.MonthOf = creationDate.ToString("MMMM yyyy").ToUpperInvariant();

        var dueDate = soa != null && soa.DueDate != default
            ? soa.DueDate
            : creationDate.AddDays(30);

        model.PaymentDueDate = dueDate.ToString("MMMM dd, yyyy");

        // 3. Transaction Type Checkboxes
        var primaryVariant = app?.ApplicationApplicants.Select(aa => aa.Applicant?.ServiceVariant).FirstOrDefault(v => v != null);
        primaryService = app?.ApplicationApplicants.Select(aa => aa.Applicant?.Service).FirstOrDefault(s => s != null);
        var variantDesc = (primaryVariant?.Description ?? primaryVariant?.Type.ToString() ?? "").ToLowerInvariant();

        if (primaryVariant?.Type == ServiceVariantType.Renewal || app?.RenewedFromApplicationId != null || Regex.IsMatch(variantDesc, @"\b(renew|renewal|rn)\b", RegexOptions.IgnoreCase))
        {
            model.IsRen = true;
        }
        else if (primaryVariant?.Type == ServiceVariantType.Modification || primaryVariant?.Type == ServiceVariantType.Upgrade || Regex.IsMatch(variantDesc, @"\b(mod|modification|upgrade|amend|amendment)\b", RegexOptions.IgnoreCase))
        {
            model.IsMod = true;
        }
        else if (Regex.IsMatch(variantDesc, @"\b(dup|duplicate|replacement|lost)\b", RegexOptions.IgnoreCase))
        {
            model.IsDup = true;
        }
        else if (Regex.IsMatch(variantDesc, @"\bcv\b", RegexOptions.IgnoreCase) || variantDesc.Contains("change of vehicle"))
        {
            model.IsCv = true;
        }
        else if (Regex.IsMatch(variantDesc, @"\bco\b", RegexOptions.IgnoreCase) || variantDesc.Contains("change of ownership"))
        {
            model.IsCo = true;
        }
        else if (Regex.IsMatch(variantDesc, @"\bma\b", RegexOptions.IgnoreCase) || variantDesc.Contains("mobile amateur"))
        {
            model.IsMa = true;
        }
        else if (Regex.IsMatch(variantDesc, @"\bms\b", RegexOptions.IgnoreCase) || variantDesc.Contains("mobile station"))
        {
            model.IsMs = true;
        }
        else if (primaryVariant?.Type == ServiceVariantType.New || Regex.IsMatch(variantDesc, @"\bnew\b", RegexOptions.IgnoreCase))
        {
            model.IsNew = true;
        }
        else if (Regex.IsMatch(variantDesc, @"\broc\b", RegexOptions.IgnoreCase) || variantDesc.Contains("radio operator certificate"))
        {
            model.IsRoc = true;
        }
        else
        {
            model.IsNew = true;
        }

        // 4. Assessment Checkboxes
        model.IsForAssessmentOnly = app?.Intent == ApplicationIntent.AssessmentOnly;
        model.IsEndorsedForPayment = !model.IsForAssessmentOnly;

        // 5-6. Line items & particular columns are mapped per 3-column sheet in MapToPrintModels.

        // 7. Linked Order of Payment & OR Stamp Box if paid - supports single or multiple Official Receipts
        var allReceiptNumbers = new List<string>();

        // Identify any explicitly cancelled receipts to avoid exposing stale or voided receipt numbers
        var cancelledReceiptNumbers = (receipts ?? Enumerable.Empty<OfficialReceipt>())
            .Concat(receipt != null ? new[] { receipt } : Enumerable.Empty<OfficialReceipt>())
            .Where(r => r != null && (r.Status == ReceiptStatus.Cancelled || r.CancelledAt != null) && !string.IsNullOrWhiteSpace(r.OfficialReceiptNumber))
            .Select(r => r.OfficialReceiptNumber.Trim())
            .ToHashSet(StringComparer.OrdinalIgnoreCase);

        if (!string.IsNullOrWhiteSpace(overrideOrNumber))
        {
            allReceiptNumbers.AddRange(DelimitedStringHelper.SplitDelimited(overrideOrNumber));
        }
        else
        {
            if (receipts != null)
            {
                allReceiptNumbers.AddRange(receipts
                    .Where(r => r != null && r.Status != ReceiptStatus.Cancelled && r.CancelledAt == null && !string.IsNullOrWhiteSpace(r.OfficialReceiptNumber))
                    .Select(r => r.OfficialReceiptNumber.Trim()));
            }

            if (receipt != null && receipt.Status != ReceiptStatus.Cancelled && receipt.CancelledAt == null && !string.IsNullOrWhiteSpace(receipt.OfficialReceiptNumber))
            {
                allReceiptNumbers.Add(receipt.OfficialReceiptNumber.Trim());
            }

            if (activeOp != null && activeOp.Status != OpStatus.Returned && !string.IsNullOrWhiteSpace(activeOp.OfficialReceiptNumber))
            {
                allReceiptNumbers.AddRange(DelimitedStringHelper.SplitDelimited(activeOp.OfficialReceiptNumber));
            }

            if (app?.OrdersOfPayment != null)
            {
                foreach (var otherOp in app.OrdersOfPayment)
                {
                    if (otherOp.Status != OpStatus.Returned && !string.IsNullOrWhiteSpace(otherOp.OfficialReceiptNumber))
                    {
                        allReceiptNumbers.AddRange(DelimitedStringHelper.SplitDelimited(otherOp.OfficialReceiptNumber));
                    }
                }
            }

            if (app?.IssuedDocumentDetails != null)
            {
                foreach (var doc in app.IssuedDocumentDetails)
                {
                    if (!string.IsNullOrWhiteSpace(doc.OfficialReceiptNumber))
                    {
                        allReceiptNumbers.AddRange(DelimitedStringHelper.SplitDelimited(doc.OfficialReceiptNumber));
                    }
                }
            }

            if (activeOp?.Histories != null)
            {
                foreach (var h in activeOp.Histories)
                {
                    if (!string.IsNullOrWhiteSpace(h.OfficialReceiptNumber) &&
                        (h.Action == null || (!h.Action.Contains("Returned", StringComparison.OrdinalIgnoreCase) && !h.Action.Contains("Cancel", StringComparison.OrdinalIgnoreCase))))
                    {
                        allReceiptNumbers.AddRange(DelimitedStringHelper.SplitDelimited(h.OfficialReceiptNumber));
                    }
                }
            }
        }

        var distinctOrNumbers = DelimitedStringHelper.ParseDistinctTokens(
            allReceiptNumbers.Where(n => !cancelledReceiptNumbers.Contains(n.Trim())),
            comparer: StringComparer.OrdinalIgnoreCase);

        var effectiveOrNumber = DelimitedStringHelper.FormatOrDisplay(distinctOrNumbers);

        model.OrNumbers = distinctOrNumbers;

        bool isPaid = distinctOrNumbers.Count > 0
            || (activeOp != null && activeOp.Status == EDGE.Domain.Enums.OpStatus.Paid)
            || receipt != null
            || (receipts != null && receipts.Any())
            || (app != null && (app.Status == EDGE.Domain.Enums.ApplicationStatus.ForIssuance
                             || app.Status == EDGE.Domain.Enums.ApplicationStatus.Completed
                             || app.Status == EDGE.Domain.Enums.ApplicationStatus.Approved));

        if (isPaid)
        {
            decimal effectiveAmount;
            if (!string.IsNullOrWhiteSpace(overrideOrNumber))
            {
                var matchingReceipt = receipts?.FirstOrDefault(r => string.Equals(r.OfficialReceiptNumber?.Trim(), overrideOrNumber.Trim(), StringComparison.OrdinalIgnoreCase))
                    ?? (string.Equals(receipt?.OfficialReceiptNumber?.Trim(), overrideOrNumber.Trim(), StringComparison.OrdinalIgnoreCase) ? receipt : null);

                effectiveAmount = matchingReceipt?.Amount > 0
                    ? matchingReceipt.Amount
                    : (activeOp?.AmountReceived > 0 ? activeOp.AmountReceived : (activeOp?.AmountDue ?? soa?.TotalAmount ?? model.TotalAmount ?? 0));
            }
            else
            {
                var receiptsSum = receipts?.Where(r => r.Status != ReceiptStatus.Cancelled).Sum(r => r.Amount) ?? 0;
                effectiveAmount = activeOp?.AmountReceived > 0
                    ? activeOp.AmountReceived
                    : (receiptsSum > 0
                        ? receiptsSum
                        : (receipt != null && receipt.Amount > 0
                            ? receipt.Amount
                            : (activeOp?.AmountDue ?? soa?.TotalAmount ?? model.TotalAmount ?? 0)));
            }

            var effectiveDate = activeOp?.PaidAt
                ?? receipt?.IssuedAt
                ?? receipts?.OrderByDescending(r => r.IssuedAt).Select(r => (DateTime?)r.IssuedAt).FirstOrDefault()
                ?? activeOp?.Histories?.FirstOrDefault(h => h.Action != null && (h.Action.Contains("Verified") || h.Action.Contains("Paid")))?.Timestamp
                ?? (activeOp != null && activeOp.CreatedAt != default ? activeOp.CreatedAt : (app != null && app.CreatedAt != default ? app.CreatedAt : DateTime.UtcNow));

            var cashierStaff = activeOp?.Histories?.FirstOrDefault(h => h.Action != null && (h.Action.Contains("Verified") || h.Action.Contains("Paid")))?.StaffName
                ?? app?.Histories?.FirstOrDefault(h => h.StaffRole != null && h.StaffRole.Contains("Cashier", StringComparison.OrdinalIgnoreCase))?.StaffName
                ?? (receipt?.IssuedByUser != null ? $"{receipt.IssuedByUser.FirstName} {receipt.IssuedByUser.LastName}".Trim() : null)
                ?? (receipts?.FirstOrDefault(r => r.IssuedByUser != null)?.IssuedByUser is { } firstCashierUser ? $"{firstCashierUser.FirstName} {firstCashierUser.LastName}".Trim() : null)
                ?? "Cashier";

            model.OrNo = !string.IsNullOrWhiteSpace(effectiveOrNumber) ? effectiveOrNumber : "OR-RECORDED";
            model.OrAmount = $"P{effectiveAmount:N2}";
            model.OrDate = effectiveDate.ToString("MMMM dd, yyyy");
            model.OrBy = cashierStaff;
        }

        // 8. Signatures: Prepared By (Evaluator) & Approved By (Chief of EOD / Regional Director)
        var allHistories = (app?.Histories ?? Enumerable.Empty<Domain.Entities.ApplicationHistory>())
            .Select(h => new { h.StaffName, h.StaffRole, h.Action, ToStatus = (EDGE.Domain.Enums.ApplicationStatus?)h.ToStatus, h.Timestamp, h.PerformedByUserId })
            .Concat((soa?.Histories ?? Enumerable.Empty<Domain.Entities.SoaHistory>())
                .Select(h => new { h.StaffName, h.StaffRole, h.Action, ToStatus = (EDGE.Domain.Enums.ApplicationStatus?)null, h.Timestamp, h.PerformedByUserId }))
            .OrderByDescending(h => h.Timestamp)
            .ToList();

        // 8A. Resolve PREPARED BY:
        // Rule: The evaluator who evaluated / prepared the SOA. In multi-evaluator / re-evaluation
        // chains, the last evaluator who evaluated or approved the evaluation for the next stage.
        // Never allow Accountant/Cashier records to overwrite the Evaluator ("PREPARED BY") signatory (Row 60).
        static bool IsAccountantOrCashierRole(string? role) =>
            !string.IsNullOrWhiteSpace(role) &&
            (role.Contains("Accountant", StringComparison.OrdinalIgnoreCase) ||
             role.Contains("Cashier", StringComparison.OrdinalIgnoreCase));

        var evaluatorHistory = allHistories.FirstOrDefault(h =>
            !IsAccountantOrCashierRole(h.StaffRole) &&
            (h.ToStatus == EDGE.Domain.Enums.ApplicationStatus.ForAccountant ||
             (h.StaffRole != null && h.StaffRole.Contains("Evaluator", StringComparison.OrdinalIgnoreCase)) ||
             (h.Action != null && (h.Action.Contains("Evaluation", StringComparison.OrdinalIgnoreCase) ||
                                   h.Action.Contains("SOA", StringComparison.OrdinalIgnoreCase) ||
                                   h.Action.Contains("Assessment", StringComparison.OrdinalIgnoreCase)))));

        var soaEvaluatorHistory = soa?.Histories?.FirstOrDefault(h =>
            !IsAccountantOrCashierRole(h.StaffRole) &&
            (h.Action == "Created" || (h.StaffRole != null && h.StaffRole.Contains("Evaluator", StringComparison.OrdinalIgnoreCase))));
        var opEvaluatorHistory = activeOp?.Histories?.FirstOrDefault(h =>
            !IsAccountantOrCashierRole(h.StaffRole) &&
            h.StaffRole != null && h.StaffRole.Contains("Evaluator", StringComparison.OrdinalIgnoreCase));

        var evaluatorName = evaluatorHistory?.StaffName
            ?? soaEvaluatorHistory?.StaffName
            ?? opEvaluatorHistory?.StaffName;

        model.PreparedByUserId = evaluatorHistory?.PerformedByUserId
            ?? soaEvaluatorHistory?.PerformedByUserId
            ?? opEvaluatorHistory?.PerformedByUserId;

        var fallbackRegionLabel = !string.IsNullOrWhiteSpace(app?.Region?.Code)
            ? $"NTC {app.Region.Code}"
            : (!string.IsNullOrWhiteSpace(app?.Region?.Name)
                ? $"NTC {app.Region.Name}"
                : (!string.IsNullOrWhiteSpace(app?.Office) ? app.Office : "NTC"));

        model.PreparedByName = !string.IsNullOrWhiteSpace(evaluatorName)
            ? evaluatorName
            : (regionalSignatories != null
                ? regionalSignatories.GetResolvedEvaluatorName()
                : (!string.IsNullOrWhiteSpace(fallbackRegionLabel) && fallbackRegionLabel != "NTC" ? $"EVALUATOR, {fallbackRegionLabel}" : "EVALUATOR"));

        var configuredEvaluatorTitle = SignatoryTitleResolver.TryResolveConfiguredTitleForName(
            model.PreparedByName,
            regionalConfig?.ReportSignatories);

        if (!string.IsNullOrWhiteSpace(configuredEvaluatorTitle))
        {
            model.PreparedByTitle = configuredEvaluatorTitle;
        }
        else if (!string.IsNullOrWhiteSpace(actualEvaluatorTitle))
        {
            model.PreparedByTitle = actualEvaluatorTitle.Trim();
        }
        else if (regionalSignatories != null)
        {
            model.PreparedByTitle = regionalSignatories.GetResolvedEvaluatorTitle(evaluatorHistory?.StaffRole);
        }
        else
        {
            model.PreparedByTitle = $"Evaluator, {fallbackRegionLabel}";
        }

        // 8B. Resolve APPROVED BY using regional SOA signatory configuration (report display only;
        // application logs, SOA history, and staff reports always record the actual approving officer).
        var resolvedApprover = SoaSignatoryResolver.Resolve(
            soa: soa,
            app: app,
            regionalConfig: regionalConfig,
            regionalSignatories: regionalSignatories,
            actualApprovingOfficer: actualApprovingOfficer);

        model.ApprovedByName = resolvedApprover.Name;
        model.ApprovedByTitle = resolvedApprover.Title;
        model.ApprovedByUserId = resolvedApprover.SignatureUserId;
        model.ApprovedBySignature = resolvedApprover.InlineSignature;

        if (!string.IsNullOrWhiteSpace(model.ApprovedBySignature))
        {
            model.ApprovedBySignatureBytes = AcroForm.SignatoryImageHelper.TryDecodeInlineSignatureBytes(model.ApprovedBySignature);
        }

        // 9. Remarks & Notes
        // Statement of Account (SOA) is an assessment billing document, NOT a payment receipt.
        // It stores the immutable string snapshot of the regional SOA note / evaluator instructions saved on the record.
        // If Remarks is present, it is used directly as the primary source of truth, ensuring historic client billing
        // records remain unchanged even if the regional SOA note is subsequently updated in tenant settings.
        var cleanRemarks = (!string.IsNullOrWhiteSpace(soa?.Remarks) && !soa.Remarks.Contains("[PAYMENT_BREAKDOWN"))
            ? soa.Remarks.Trim()
            : null;

        if (!string.IsNullOrWhiteSpace(cleanRemarks))
        {
            model.Remarks = cleanRemarks;
        }
        else
        {
            var effectiveNote = soa?.SoaNote ?? tenantSoaNote;
            var noteText = !string.IsNullOrWhiteSpace(effectiveNote?.Notes) ? effectiveNote.Notes.Trim() : null;
            if (!string.IsNullOrWhiteSpace(noteText))
            {
                model.Remarks = noteText;
            }
            else if (!string.IsNullOrWhiteSpace(app?.Remarks) && !app.Remarks.Contains("[PAYMENT_BREAKDOWN"))
            {
                model.Remarks = app.Remarks.Trim();
            }
            else
            {
                // SOA Note is not hardcoded and comes purely from backend.
                // If nothing is saved in SOA note and no tenant SOA note can be pulled from backend,
                // keep Remarks empty.
                model.Remarks = string.Empty;
            }
        }

        if (string.IsNullOrWhiteSpace(model.Remarks))
        {
            model.Remarks = string.Empty;
        }

        return model;
    }

    public static string ResolveParticularNumber(EDGE.Domain.Entities.Application? app)
    {
        if (app == null) return string.Empty;

        // 1. License Number or Form Number from Issued Document Details
        if (app.IssuedDocumentDetails != null && app.IssuedDocumentDetails.Any())
        {
            var issuedLic = app.IssuedDocumentDetails
                .Select(d => !string.IsNullOrWhiteSpace(d.LicenseNumber) ? d.LicenseNumber.Trim() : d.FormNumber?.Trim())
                .FirstOrDefault(num => !string.IsNullOrWhiteSpace(num));
            if (!string.IsNullOrWhiteSpace(issuedLic))
                return issuedLic;
        }

        // 2. Permit, License, Certificate, Registration, or Call Sign from FormFieldValues
        if (app.FormSubmissions != null && app.FormSubmissions.Any())
        {
            foreach (var sub in app.FormSubmissions)
            {
                if (sub.FieldValues == null) continue;
                foreach (var fv in sub.FieldValues)
                {
                    if (string.IsNullOrWhiteSpace(fv.Value)) continue;
                    var label = (fv.CustomLabel ?? fv.Field?.Label)?.ToLowerInvariant() ?? string.Empty;
                    var key = label;

                    if (label.Contains("license number") || key.Contains("licensenumber") ||
                        label.Contains("permit number") || key.Contains("permitnumber") ||
                        label.Contains("certificate number") || key.Contains("certificatenumber") ||
                        label.Contains("registration number") || key.Contains("registrationnumber") ||
                        label.Contains("call sign") || key.Contains("callsign") ||
                        label.Contains("roc number") || key.Contains("rocnumber") ||
                        label.Contains("rsl number") || key.Contains("rslnumber"))
                    {
                        return fv.Value.Trim();
                    }
                }
            }
        }

        // 3. Application Number
        if (!string.IsNullOrWhiteSpace(app.ApplicationNumber))
            return app.ApplicationNumber.Trim();

        // 4. Reference Number
        if (!string.IsNullOrWhiteSpace(app.ReferenceNumber))
            return app.ReferenceNumber.Trim();

        return app.Id != Guid.Empty ? $"APP-{app.Id.ToString()[..8].ToUpper()}" : string.Empty;
    }
}
