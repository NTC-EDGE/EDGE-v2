using System;
using System.Collections.Generic;
using System.Linq;
using EDGE.Domain.Constants;
using EDGE.Domain.Entities;

namespace EDGE.Application.Reports.Helpers;

public sealed record NgAccountDefinition(
    string Code,
    string Title,
    string LegalBasis,
    string DefaultFundLabel);

public sealed record UacsLineItemInput(
    string FeeCode,
    string Description,
    decimal Amount);

public sealed record DailyCollectionBreakdown(
    decimal Dst,
    decimal RslLf,
    decimal RocCf,
    decimal Reg,
    decimal SurFines,
    decimal PermitPp,
    decimal ConstCp,
    decimal InspIf,
    decimal AppAf,
    decimal Srf,
    decimal Suf,
    decimal MiscDup)
{
    public decimal Total =>
        Dst + RslLf + RocCf + Reg + SurFines + PermitPp + ConstCp + InspIf + AppAf + Srf + Suf + MiscDup;
}

public sealed record UacsClassificationResult(
    decimal PermitFees,
    decimal LicenseFees,
    decimal RegistrationFees,
    decimal ExamFees,
    decimal ClearanceFees,
    decimal SupervisionFees,
    decimal SpectrumSuf,
    decimal InspectionFees,
    decimal ProcessingFilingFees,
    decimal FinesPenalties,
    decimal SeminarFees,
    decimal NonOperatingIncome,
    decimal MiscellaneousIncome,
    decimal OtherIncome,
    decimal Dst,
    string PrimaryNonDstNgCode,
    bool HasExplicitLineItems,
    IReadOnlyDictionary<string, decimal> AmountByUacsCode,
    DailyCollectionBreakdown Daily)
{
    public decimal Total =>
        PermitFees + LicenseFees + RegistrationFees + ExamFees + ClearanceFees +
        SupervisionFees + SpectrumSuf + InspectionFees + ProcessingFilingFees +
        FinesPenalties + SeminarFees + NonOperatingIncome + MiscellaneousIncome +
        OtherIncome + Dst;

    public decimal NetNonDstTotal => Math.Max(0m, Total - Dst);
}

/// <summary>
/// Single authoritative crosswalk connecting Statement of Account (SOA) account codes &
/// canonical FeeConstants codes through Official Receipt line items into BTr, COA Appendix 26,
/// Daily Collection, and BIR DST Treasury reports.
/// </summary>
public static class SoaUacsAccountMapper
{
    public const string CodePermit = "4-02-01-010";
    public const string CodeRegistration = "4-02-01-020";
    public const string CodeExamination = "4-02-01-030";
    public const string CodeClearanceCertification = "4-02-01-040";
    public const string CodeLicensing = "4-02-01-060";
    public const string CodeSupervision = "4-02-01-070";
    public const string CodeSpectrumSuf = "4-02-01-080";
    public const string CodeInspection = "4-02-01-100";
    public const string CodeProcessingFiling = "4-02-01-130";
    public const string CodeFinesPenalties = "4-02-01-140";
    public const string CodeSeminar = "4-02-02-040";
    public const string CodeOtherServiceIncome = "4-02-01-990";
    public const string CodeNonOperatingIncome = "4-06-01-010";
    public const string CodeMiscellaneousIncome = "4-06-09-990";
    public const string CodeDstDueToBir = "2-02-01-050";
    public const string CodeDstSoaRevenue = "4-01-04-010";

    /// <summary>
    /// Official 14 National Government (NG) revenue accounts matching every NTC SOA account code 1-to-1.
    /// </summary>
    public static readonly IReadOnlyList<NgAccountDefinition> OfficialNgAccounts = new[]
    {
        new NgAccountDefinition(CodePermit, "Permit Fees", "Act 3846 / EO 546", "BTr-NGAs Fees & Charges"),
        new NgAccountDefinition(CodeRegistration, "Registration Fees", "EO 546 / NTC MC", "BTr-NGAs Fees & Charges"),
        new NgAccountDefinition(CodeExamination, "Examination Fees", "Act 3846 / RA 11032", "BTr-NGAs Fees & Charges"),
        new NgAccountDefinition(CodeClearanceCertification, "Clearance and Certification Fees", "EO 546 / NTC Charter", "BTr-NGAs Fees & Charges"),
        new NgAccountDefinition(CodeLicensing, "Licensing Fees", "Act 3846 / RA 7925", "BTr-NGAs Fees & Charges"),
        new NgAccountDefinition(CodeSupervision, "Supervision & Regulation Enforcement Fees", "CA 146 / RA 7925", "BTr-NGAs Fees & Charges"),
        new NgAccountDefinition(CodeSpectrumSuf, "Spectrum Usage Fees (SUF)", "RA 7925 Sec. 15 / MO 007-07-2026", "BTr-NTC DICT-SAGF"),
        new NgAccountDefinition(CodeInspection, "Inspection Fees", "Act 3846 / NTC Schedule", "BTr-NGAs Fees & Charges"),
        new NgAccountDefinition(CodeProcessingFiling, "Processing / Filing Fees", "EO 546 / NTC Schedule", "BTr-NGAs Fees & Charges"),
        new NgAccountDefinition(CodeFinesPenalties, "Fines and Penalties - Service Income", "Act 3846 / NTC Schedule", "BTr-NGAs Fees & Charges"),
        new NgAccountDefinition(CodeSeminar, "Seminar / Training Fees", "NTC Amateur Guidelines", "BTr-NGAs Fees & Charges"),
        new NgAccountDefinition(CodeOtherServiceIncome, "Other Service Income", "GAM Vol. I / EO 546", "BTr-NGAs Fees & Charges"),
        new NgAccountDefinition(CodeNonOperatingIncome, "Other Non-Operating Income", "GAM Vol. I", "BTr-NGAs Fees & Charges"),
        new NgAccountDefinition(CodeMiscellaneousIncome, "Miscellaneous Income", "GAM Vol. I", "BTr-NGAs Fees & Charges"),
    };

    /// <summary>
    /// Resolves any SOA ItemCode / OfficialReceiptLineItem FeeCode (canonical short code OR dashed/undashed UACS)
    /// and description into its authoritative UACS account code. When <paramref name="catalog"/> is provided,
    /// DB-configured UACS accounts, aliases, Master Fee links, and transitive remappings take precedence.
    /// </summary>
    public static string ResolveUacsAccountCode(
        string? feeCode,
        string? description,
        UacsCatalogSnapshot? catalog = null)
    {
        if (catalog != null && catalog.TryResolveAccount(feeCode, description, out var catalogAccount) && catalogAccount != null)
        {
            return catalogAccount.Code;
        }

        string staticResolved = ResolveStaticUacsAccountCode(feeCode, description);
        return catalog != null ? catalog.ResolveTargetCode(staticResolved) : staticResolved;
    }

    private static string ResolveStaticUacsAccountCode(string? feeCode, string? description)
    {
        var rawCode = (feeCode ?? string.Empty).Trim().ToUpperInvariant();
        var compactDigits = new string(rawCode.Where(char.IsDigit).ToArray());

        // 1. Direct UACS code matching (dashed or undashed)
        if (compactDigits.Length == 8)
        {
            switch (compactDigits)
            {
                case "40104010":
                case "20201050":
                case "40101010":
                    return CodeDstDueToBir;
                case "40201010": return CodePermit;
                case "40201020": return CodeRegistration;
                case "40201030": return CodeExamination;
                case "40201040": return CodeClearanceCertification;
                case "40201060": return CodeLicensing;
                case "40201070": return CodeSupervision;
                case "40201080": return CodeSpectrumSuf;
                case "40201100":
                case "40202100": // Legacy NTC BTr sheet variant for Inspection Fees
                    return CodeInspection;
                case "40201130": return CodeProcessingFiling;
                case "40201140": return CodeFinesPenalties;
                case "40202040": return CodeSeminar;
                case "40201990": return CodeOtherServiceIncome;
                case "40601010": return CodeNonOperatingIncome;
                case "40609990": return CodeMiscellaneousIncome;
            }
        }

        // 2. Canonical FeeConstants code matching
        var canonical = FeeConstants.Codes.NormalizeCanonicalCode(rawCode, description);
        switch (canonical)
        {
            case FeeConstants.Codes.Dst:
                return CodeDstDueToBir;

            case FeeConstants.Codes.Purchase:
            case FeeConstants.Codes.Possess:
            case FeeConstants.Codes.PossessPermit:
            case FeeConstants.Codes.ConstructionPermit:
            case FeeConstants.Codes.PermitFee:
            case FeeConstants.Codes.Permit:
            case FeeConstants.Codes.SellTransfer:
            case FeeConstants.Codes.PermitToTransport:
            case FeeConstants.Codes.Demo:
            case FeeConstants.Codes.SpecialPermit:
            case FeeConstants.Codes.ImportPermit:
                return CodePermit;

            case FeeConstants.Codes.Registration:
            case FeeConstants.Codes.AnnualRegistration1:
            case FeeConstants.Codes.AnnualRegistration2:
                return CodeRegistration;

            case FeeConstants.Codes.Exam:
                return CodeExamination;

            case FeeConstants.Codes.FirstCopy:
            case FeeConstants.Codes.SucceedingCopies:
            case FeeConstants.Codes.Duplicate:
            case FeeConstants.Codes.DeletionCert:
            case FeeConstants.Codes.ExemptionCert:
            case FeeConstants.Codes.StatusCert:
            case FeeConstants.Codes.Accreditation:
            case FeeConstants.Codes.Request:
                return CodeClearanceCertification;

            case FeeConstants.Codes.LicenseFee:
            case FeeConstants.Codes.License:
            case FeeConstants.Codes.Roc:
            case FeeConstants.Codes.Modification:
                return CodeLicensing;

            case FeeConstants.Codes.SpectrumUsage:
                return CodeSpectrumSuf;

            case FeeConstants.Codes.InspectionFee:
                return CodeInspection;

            case FeeConstants.Codes.FilingFee:
            case FeeConstants.Codes.ApplicationFee:
                return CodeProcessingFiling;

            case FeeConstants.Codes.Surcharge:
            case FeeConstants.Codes.SurchargeSuf:
                return CodeFinesPenalties;

            case FeeConstants.Codes.Seminar:
                return CodeSeminar;
        }

        // 3. Explicit short-code / keyword fallbacks
        var desc = (description ?? string.Empty).Trim().ToLowerInvariant();

        if (rawCode is "DST" or "DOC_STAMP" or "DOCSTAMP" ||
            desc.Contains("documentary stamp") || ContainsWholeWord(desc, "dst"))
            return CodeDstDueToBir;

        if (rawCode is "SRF" || rawCode.Contains("SUPERV") ||
            desc.Contains("supervis") || desc.Contains("regulation enforcement") || ContainsWholeWord(desc, "srf"))
            return CodeSupervision;

        if (rawCode.Contains("SUR") || rawCode.Contains("PEN") ||
            desc.Contains("surcharg") || desc.Contains("penalt") || desc.Contains("fine"))
            return CodeFinesPenalties;

        if (rawCode == "SUF" || rawCode.StartsWith("SUF-", StringComparison.Ordinal) || rawCode.StartsWith("SUF_", StringComparison.Ordinal) ||
            desc.Contains("spectrum user") || desc.Contains("spectrum usage") || ContainsWholeWord(desc, "suf"))
            return CodeSpectrumSuf;

        if (rawCode is "IF" or "INSP" || desc.Contains("inspection"))
            return CodeInspection;

        if (rawCode is "FF" or "AF" or "APF" ||
            desc.Contains("filing fee") || desc.Contains("filling fee") ||
            desc.Contains("application fee") || desc.Contains("processing fee"))
            return CodeProcessingFiling;

        if (rawCode.Contains("EXM") || rawCode.Contains("EXAM") || desc.Contains("exam") || desc.Contains("roce"))
            return CodeExamination;

        if (rawCode is "SEM" || desc.Contains("seminar"))
            return CodeSeminar;

        if (rawCode.Contains("CLR") || rawCode.Contains("CERT") || rawCode == "DUP" ||
            desc.Contains("clear") || desc.Contains("certif") || desc.Contains("verif") ||
            desc.Contains("authent") || desc.Contains("duplicate"))
            return CodeClearanceCertification;

        if (rawCode.Contains("REG") || desc.Contains("regist"))
            return CodeRegistration;

        if (rawCode.Contains("PER") || rawCode == "CP" || rawCode == "CPF" ||
            desc.Contains("permit") || desc.Contains("purchase") || desc.Contains("possess") ||
            desc.Contains("storage") || desc.Contains("construct") || desc.Contains("dealer") ||
            desc.Contains("reseller") || desc.Contains("service center") || desc.Contains("import") ||
            desc.Contains("transport") || desc.Contains("transfer"))
            return CodePermit;

        if (rawCode.Contains("LIC") || rawCode.Contains("RSL") || rawCode.Contains("ROC") ||
            desc.Contains("license") || desc.Contains("radio station") || desc.Contains("rsl") ||
            desc.Contains("operator") || desc.Contains("amateur") || desc.Contains("modification"))
            return CodeLicensing;

        if (desc.Contains("non-operating") || desc.Contains("non operating"))
            return CodeNonOperatingIncome;

        if (desc.Contains("miscellaneous income"))
            return CodeMiscellaneousIncome;

        return CodeOtherServiceIncome;
    }

    /// <summary>
    /// Builds effective line items for a receipt, preserving exact OR line items when real fee items
    /// exist, or recovering SOA line items (scaled proportionally on partial payments) when an OR
    /// only carries a generic placeholder such as "PAYMENT".
    /// </summary>
    public static List<UacsLineItemInput> ResolveEffectiveLineItems(
        IEnumerable<OfficialReceiptLineItem>? receiptLineItems,
        IEnumerable<SoaLineItem>? soaLineItems,
        decimal receiptAmount)
    {
        var orList = receiptLineItems?
            .Where(li => li != null && li.Amount > 0m)
            .ToList() ?? new List<OfficialReceiptLineItem>();

        bool isGenericPlaceholderOnly = orList.Count == 0 ||
            (orList.Count == 1 && IsGenericPlaceholderLineItem(orList[0].FeeCode, orList[0].Description));

        if (!isGenericPlaceholderOnly)
        {
            return orList
                .Select(li => new UacsLineItemInput(li.FeeCode ?? string.Empty, li.Description ?? string.Empty, li.Amount))
                .ToList();
        }

        var soaList = soaLineItems?
            .Where(li => li != null && li.Amount > 0m)
            .ToList() ?? new List<SoaLineItem>();

        if (soaList.Count > 0)
        {
            return ScaleSoaLineItemsToAmount(soaList, receiptAmount);
        }

        return orList
            .Select(li => new UacsLineItemInput(li.FeeCode ?? string.Empty, li.Description ?? string.Empty, li.Amount))
            .ToList();
    }

    /// <summary>
    /// Copies SOA line items to an exact target amount (1:1 when matching SOA total, or proportionally
    /// scaled with centavo reconciliation onto the largest item for partial payments).
    /// </summary>
    public static List<UacsLineItemInput> ScaleSoaLineItemsToAmount(
        IReadOnlyList<SoaLineItem> soaItems,
        decimal targetAmount)
    {
        var positiveItems = soaItems.Where(li => li != null && li.Amount > 0m).ToList();
        if (positiveItems.Count == 0 || targetAmount <= 0m)
        {
            return new List<UacsLineItemInput>();
        }

        decimal soaTotal = positiveItems.Sum(li => li.Amount);
        if (Math.Abs(soaTotal - targetAmount) <= 0.01m)
        {
            return positiveItems
                .Select(li => new UacsLineItemInput(
                    !string.IsNullOrWhiteSpace(li.ItemCode) ? li.ItemCode.Trim() : "FEE",
                    !string.IsNullOrWhiteSpace(li.Particular)
                        ? li.Particular.Trim()
                        : (!string.IsNullOrWhiteSpace(li.Description) ? li.Description.Trim() : "Assessment Fee"),
                    Math.Round(li.Amount, 2, MidpointRounding.AwayFromZero)))
                .ToList();
        }

        var scaled = new List<UacsLineItemInput>(positiveItems.Count);
        decimal runningTotal = 0m;
        int largestIdx = 0;
        decimal largestAmt = -1m;

        for (int i = 0; i < positiveItems.Count; i++)
        {
            var li = positiveItems[i];
            decimal part = Math.Round((li.Amount / soaTotal) * targetAmount, 2, MidpointRounding.AwayFromZero);
            runningTotal += part;
            if (part > largestAmt)
            {
                largestAmt = part;
                largestIdx = i;
            }
            scaled.Add(new UacsLineItemInput(
                !string.IsNullOrWhiteSpace(li.ItemCode) ? li.ItemCode.Trim() : "FEE",
                !string.IsNullOrWhiteSpace(li.Particular)
                    ? li.Particular.Trim()
                    : (!string.IsNullOrWhiteSpace(li.Description) ? li.Description.Trim() : "Assessment Fee"),
                part));
        }

        decimal diff = Math.Round(targetAmount - runningTotal, 2, MidpointRounding.AwayFromZero);
        if (diff != 0m && scaled.Count > 0)
        {
            var cur = scaled[largestIdx];
            scaled[largestIdx] = cur with { Amount = Math.Max(0m, cur.Amount + diff) };
        }

        return scaled;
    }

    public static UacsClassificationResult ClassifyReceiptOrFallback(
        OfficialReceipt? receipt,
        decimal fallbackAmount,
        string? fallbackServiceType,
        UacsCatalogSnapshot? catalog = null)
    {
        decimal effectiveAmount = receipt != null && receipt.Amount > 0m ? receipt.Amount : fallbackAmount;
        var soaLineItems = receipt?.OrderOfPayment?.StatementOfAccount?.LineItems;
        var effectiveItems = ResolveEffectiveLineItems(receipt?.LineItems, soaLineItems, effectiveAmount);

        // If we have genuine line items (i.e. NOT a lone generic PAYMENT row with no SOA fallback)
        bool hasGenuineLineItems = effectiveItems.Count > 0 &&
            !(effectiveItems.Count == 1 && IsGenericPlaceholderLineItem(effectiveItems[0].FeeCode, effectiveItems[0].Description));

        if (hasGenuineLineItems)
        {
            string? fallbackPrimaryFromSoa = ResolvePrimaryNonDstCodeFromSoa(soaLineItems, catalog);
            return ClassifyLineItems(effectiveItems, fallbackPrimaryFromSoa, catalog);
        }

        return ClassifyFromServiceTypeFallback(effectiveAmount, fallbackServiceType, catalog);
    }

    public static UacsClassificationResult ClassifyLineItems(
        IReadOnlyList<UacsLineItemInput> items,
        string? fallbackPrimaryNonDstNgCode = null,
        UacsCatalogSnapshot? catalog = null)
    {
        var byCode = new Dictionary<string, decimal>(StringComparer.OrdinalIgnoreCase);

        decimal permit = 0m, license = 0m, reg = 0m, exam = 0m, clearance = 0m;
        decimal supervision = 0m, suf = 0m, inspection = 0m, processing = 0m;
        decimal fines = 0m, seminar = 0m, nonOperating = 0m, misc = 0m, other = 0m, dst = 0m;

        decimal dDst = 0m, dRsl = 0m, dRoc = 0m, dReg = 0m, dSur = 0m;
        decimal dPermitPp = 0m, dConstCp = 0m, dInsp = 0m, dApp = 0m, dSrf = 0m, dSuf = 0m, dMisc = 0m;

        foreach (var item in items)
        {
            if (item.Amount <= 0m) continue;
            string uacs = ResolveUacsAccountCode(item.FeeCode, item.Description, catalog);
            byCode.TryGetValue(uacs, out var cur);
            byCode[uacs] = cur + item.Amount;

            UacsAccount? resolvedCatalogAccount = null;
            if (catalog != null)
            {
                catalog.TryFindByCode(uacs, out resolvedCatalogAccount);
            }

            string canonical = FeeConstants.Codes.NormalizeCanonicalCode(item.FeeCode, item.Description);
            string descLower = (item.Description ?? string.Empty).Trim().ToLowerInvariant();
            string codeUpper = (item.FeeCode ?? string.Empty).Trim().ToUpperInvariant();

            if (resolvedCatalogAccount != null && resolvedCatalogAccount.IsTax)
            {
                dst += item.Amount;
                dDst += item.Amount;
                continue;
            }

            switch (uacs)
            {
                case CodeDstDueToBir:
                    dst += item.Amount;
                    dDst += item.Amount;
                    break;

                case CodePermit:
                    permit += item.Amount;
                    if (canonical == FeeConstants.Codes.ConstructionPermit ||
                        codeUpper is "CP" or "CPF" ||
                        descLower.Contains("construction"))
                    {
                        dConstCp += item.Amount;
                    }
                    else
                    {
                        dPermitPp += item.Amount;
                    }
                    break;

                case CodeRegistration:
                    reg += item.Amount;
                    dReg += item.Amount;
                    break;

                case CodeExamination:
                    exam += item.Amount;
                    dMisc += item.Amount;
                    break;

                case CodeClearanceCertification:
                    clearance += item.Amount;
                    dMisc += item.Amount;
                    break;

                case CodeLicensing:
                    license += item.Amount;
                    if (canonical == FeeConstants.Codes.Roc ||
                        codeUpper == "ROC" ||
                        descLower.Contains("operator") ||
                        ContainsWholeWord(descLower, "roc"))
                    {
                        dRoc += item.Amount;
                    }
                    else
                    {
                        dRsl += item.Amount;
                    }
                    break;

                case CodeSupervision:
                    supervision += item.Amount;
                    dSrf += item.Amount;
                    break;

                case CodeSpectrumSuf:
                    suf += item.Amount;
                    dSuf += item.Amount;
                    break;

                case CodeInspection:
                    inspection += item.Amount;
                    dInsp += item.Amount;
                    break;

                case CodeProcessingFiling:
                    processing += item.Amount;
                    dApp += item.Amount;
                    break;

                case CodeFinesPenalties:
                    fines += item.Amount;
                    dSur += item.Amount;
                    break;

                case CodeSeminar:
                    seminar += item.Amount;
                    dMisc += item.Amount;
                    break;

                case CodeNonOperatingIncome:
                    nonOperating += item.Amount;
                    dMisc += item.Amount;
                    break;

                case CodeMiscellaneousIncome:
                    misc += item.Amount;
                    dMisc += item.Amount;
                    break;

                default:
                    other += item.Amount;
                    switch ((resolvedCatalogAccount?.DailyReportColumn ?? string.Empty).Trim())
                    {
                        case "Dst": dDst += item.Amount; break;
                        case "RslLf": dRsl += item.Amount; break;
                        case "RocCf": dRoc += item.Amount; break;
                        case "Reg": dReg += item.Amount; break;
                        case "SurFines": dSur += item.Amount; break;
                        case "PermitPp": dPermitPp += item.Amount; break;
                        case "ConstCp": dConstCp += item.Amount; break;
                        case "InspIf": dInsp += item.Amount; break;
                        case "AppAf": dApp += item.Amount; break;
                        case "Srf": dSrf += item.Amount; break;
                        case "Suf": dSuf += item.Amount; break;
                        default: dMisc += item.Amount; break;
                    }
                    break;
            }
        }

        // Primary non-DST NG account (highest-amount non-DST line on this receipt) for DST attribution on BTr Sheet
        string primaryNonDst = byCode
            .Where(kvp =>
                !string.Equals(kvp.Key, CodeDstDueToBir, StringComparison.OrdinalIgnoreCase) &&
                !(catalog?.IsTaxAccountCode(kvp.Key) ?? false) &&
                kvp.Value > 0m)
            .OrderByDescending(kvp => kvp.Value)
            .Select(kvp => kvp.Key)
            .FirstOrDefault()
            ?? (!string.IsNullOrWhiteSpace(fallbackPrimaryNonDstNgCode) ? fallbackPrimaryNonDstNgCode! : CodeOtherServiceIncome);

        return new UacsClassificationResult(
            PermitFees: permit,
            LicenseFees: license,
            RegistrationFees: reg,
            ExamFees: exam,
            ClearanceFees: clearance,
            SupervisionFees: supervision,
            SpectrumSuf: suf,
            InspectionFees: inspection,
            ProcessingFilingFees: processing,
            FinesPenalties: fines,
            SeminarFees: seminar,
            NonOperatingIncome: nonOperating,
            MiscellaneousIncome: misc,
            OtherIncome: other,
            Dst: dst,
            PrimaryNonDstNgCode: primaryNonDst,
            HasExplicitLineItems: true,
            AmountByUacsCode: byCode,
            Daily: new DailyCollectionBreakdown(
                Dst: dDst,
                RslLf: dRsl,
                RocCf: dRoc,
                Reg: dReg,
                SurFines: dSur,
                PermitPp: dPermitPp,
                ConstCp: dConstCp,
                InspIf: dInsp,
                AppAf: dApp,
                Srf: dSrf,
                Suf: dSuf,
                MiscDup: dMisc));
    }

    private static UacsClassificationResult ClassifyFromServiceTypeFallback(
        decimal amt,
        string? serviceType,
        UacsCatalogSnapshot? catalog = null)
    {
        if (amt <= 0m)
        {
            return new UacsClassificationResult(
                0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
                CodeOtherServiceIncome,
                HasExplicitLineItems: false,
                new Dictionary<string, decimal>(StringComparer.OrdinalIgnoreCase),
                new DailyCollectionBreakdown(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0));
        }

        string s = (serviceType ?? string.Empty).Trim().ToLowerInvariant();
        bool isExam = s.Contains("exam") || s.Contains("roce") || s.Contains("1-01");
        decimal estDst = !isExam && amt >= 60m ? 30m : 0m;
        decimal net = Math.Max(0m, amt - estDst);

        var items = new List<UacsLineItemInput>();
        if (estDst > 0m)
        {
            items.Add(new UacsLineItemInput(FeeConstants.Codes.Dst, "Documentary Stamp Tax (DST)", estDst));
        }

        if (net > 0m)
        {
            string code = ResolveUacsAccountCode(null, serviceType, catalog);
            items.Add(new UacsLineItemInput(code, serviceType ?? "Regulatory Service", net));
        }

        var result = ClassifyLineItems(items, null, catalog);
        return result with { HasExplicitLineItems = false };
    }

    private static string? ResolvePrimaryNonDstCodeFromSoa(
        IEnumerable<SoaLineItem>? soaLineItems,
        UacsCatalogSnapshot? catalog = null)
    {
        if (soaLineItems == null) return null;
        var totals = new Dictionary<string, decimal>(StringComparer.OrdinalIgnoreCase);
        foreach (var li in soaLineItems)
        {
            if (li == null || li.Amount <= 0m) continue;
            string code = ResolveUacsAccountCode(li.ItemCode, !string.IsNullOrWhiteSpace(li.Particular) ? li.Particular : li.Description, catalog);
            if (string.Equals(code, CodeDstDueToBir, StringComparison.OrdinalIgnoreCase) || (catalog?.IsTaxAccountCode(code) ?? false))
                continue;
            totals.TryGetValue(code, out var cur);
            totals[code] = cur + li.Amount;
        }
        return totals.OrderByDescending(k => k.Value).Select(k => k.Key).FirstOrDefault();
    }

    public static bool IsGenericPlaceholderLineItem(string? feeCode, string? description)
    {
        var code = (feeCode ?? string.Empty).Trim().ToUpperInvariant();
        var desc = (description ?? string.Empty).Trim().ToLowerInvariant();
        return code is "PAYMENT" or "" or "FEE" &&
               (string.IsNullOrWhiteSpace(desc) ||
                desc.StartsWith("payment for op", StringComparison.Ordinal) ||
                desc.StartsWith("payment of regulatory", StringComparison.Ordinal) ||
                desc.Equals("assessment fee", StringComparison.Ordinal));
    }

    private static bool ContainsWholeWord(string text, string word)
    {
        int idx = 0;
        while ((idx = text.IndexOf(word, idx, StringComparison.Ordinal)) >= 0)
        {
            bool leftOk = idx == 0 || !char.IsLetterOrDigit(text[idx - 1]);
            int end = idx + word.Length;
            bool rightOk = end >= text.Length || !char.IsLetterOrDigit(text[end]);
            if (leftOk && rightOk) return true;
            idx = end;
        }
        return false;
    }
}
