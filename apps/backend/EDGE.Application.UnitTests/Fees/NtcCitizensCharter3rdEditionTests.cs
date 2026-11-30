using System;
using System.Collections.Generic;
using System.Linq;
using FluentAssertions;
using Xunit;
using EDGE.Application.Fees.Calculations;
using EDGE.Application.Fees.Calculations.Strategies;
using EDGE.Domain.Constants;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.UnitTests.Fees;

/// <summary>
/// Golden statutory verification matrix encoding verbatim fee schedules, formulas, calendar-month surcharges,
/// and SUF / SUR_SUF rules from the official NTC Regional Offices Citizen's Charter (3rd Edition, July 1, 2026).
/// </summary>
public class NtcCitizensCharter3rdEditionTests
{
    private static FeeCalculationEngine CreateEngine() => new(new IFeeCalculationStrategy[]
    {
        new CertificateFeeCalculationStrategy(),
        new LicenseFeeCalculationStrategy(),
        new PermitFeeCalculationStrategy(),
        new ExamFeeCalculationStrategy(),
        new AccreditationFeeCalculationStrategy(),
        new RequestsAndComplaintsFeeCalculationStrategy(),
        new DefaultFeeCalculationStrategy()
    });

    #region 1. Calendar-Month Surcharge & SUF Surcharge (SUR_RSL & SUR_SUF)

    [Theory]
    // On time
    [InlineData("2026-01-31", "2026-01-31", 0.00)]
    // 1 day late -> 50%
    [InlineData("2026-01-31", "2026-02-01", 0.50)]
    // Exact 6 calendar months (181 days!) -> MUST be 50%, NOT 100%!
    [InlineData("2026-01-31", "2026-07-31", 0.50)]
    // 6 months + 1 day -> 100%
    [InlineData("2026-01-31", "2026-08-01", 1.00)]
    // Exact 1 calendar year -> 100%
    [InlineData("2026-01-31", "2027-01-31", 1.00)]
    // 1 year + 1 day -> 150%
    [InlineData("2026-01-31", "2027-02-01", 1.50)]
    // Leap year boundary: Feb 29, 2024 + 1 yr = Feb 28, 2025 -> 100%; Mar 1, 2025 -> 150%
    [InlineData("2024-02-29", "2025-02-28", 1.00)]
    [InlineData("2024-02-29", "2025-03-01", 1.50)]
    // 2 calendar years -> 200%
    [InlineData("2024-01-15", "2026-01-15", 2.00)]
    public void SurchargeCalculator_CalendarMonthBoundaries_ShouldMatchNtcCct3rdEdition(
        string expirationIso,
        string asOfIso,
        decimal expectedMultiplier)
    {
        var exp = DateTime.Parse(expirationIso);
        var asOf = DateTime.Parse(asOfIso);

        var (multiplier, _) = SurchargeCalculator.CalculateSurchargeTier(exp, asOf);
        multiplier.Should().Be(expectedMultiplier);
    }

    [Theory]
    [InlineData("2026-01-31", "2026-01-31", 0.00, 0)]
    [InlineData("2026-01-31", "2026-02-01", 0.26, 1)] // 25% + 1%(1 mo)
    [InlineData("2026-01-31", "2026-05-31", 0.29, 4)] // 25% + 1%(4 mos)
    [InlineData("2026-01-31", "2027-01-31", 0.37, 12)] // 25% + 1%(12 mos)
    public void SurchargeCalculator_SufSurcharge_ShouldApply25PercentPlus1PercentPerMonth(
        string expirationIso,
        string asOfIso,
        decimal expectedMultiplier,
        int expectedMonths)
    {
        var exp = DateTime.Parse(expirationIso);
        var asOf = DateTime.Parse(asOfIso);

        var (multiplier, months, _) = SurchargeCalculator.CalculateSufSurcharge(exp, asOf);
        multiplier.Should().Be(expectedMultiplier);
        months.Should().Be(expectedMonths);
    }

    #endregion

    #region 2. Annual Surcharge Base (NEVER Multiplied by Years)

    [Fact]
    public void AllMultiYearRenewals_LateSurcharge_MustUseAnnualBaseNotMultiYearTotal()
    {
        var engine = CreateEngine();
        var exp = new DateTime(2026, 1, 15, 0, 0, 0, DateTimeKind.Utc);
        var asOf = new DateTime(2026, 4, 15, 0, 0, 0, DateTimeKind.Utc); // 3 months late -> 50%

        // 1. Aeronautical Fixed Station (High Power LF=1080/yr, 3 yrs, 1 unit) -> SUR = 1080 * 50% = 540 (NOT 1620!)
        var aero = engine.Calculate(new FeeCalculationRequest(
            Activity: "Aeronautical Service",
            ApplicationType: "Fixed Aeronautical Station License (RENEWAL)",
            Element: "High Powered (>100W)",
            ValidityYears: 3,
            NoOfUnits: 1,
            ExpirationDate: exp,
            AsOfDate: asOf,
            Category: ServiceCategoryType.License));
        aero.SurchargeAmount.Should().Be(540.00m);

        // 2. Maritime Domestic Ship Station (High Power LF=840/yr, 3 yrs, 1 unit) -> SUR = 840 * 50% = 420 (NOT 1260!)
        var mar = engine.Calculate(new FeeCalculationRequest(
            Activity: "Maritime Service",
            ApplicationType: "Ship Station License Domestic Trade (RENEWAL)",
            Element: "High Powered (>100W)",
            ValidityYears: 3,
            NoOfUnits: 1,
            ExpirationDate: exp,
            AsOfDate: asOf,
            Category: ServiceCategoryType.License));
        mar.SurchargeAmount.Should().Be(420.00m);

        // 3. Amateur RSL Class A (LF=120/yr, 3 yrs, 1 unit) -> SUR = 120 * 50% = 60 (NOT 180!)
        var ama = engine.Calculate(new FeeCalculationRequest(
            Activity: "Amateur Service",
            ApplicationType: "Amateur Radio Station License (RENEWAL)",
            Element: "Class A",
            ValidityYears: 3,
            NoOfUnits: 1,
            ExpirationDate: exp,
            AsOfDate: asOf,
            Category: ServiceCategoryType.License));
        ama.SurchargeAmount.Should().Be(60.00m);

        // 4. CATV Station License (LF=3600/yr, 3 yrs) -> SUR = 3600 * 50% = 1800 (NOT 5400!)
        var catv = engine.Calculate(new FeeCalculationRequest(
            Activity: "TVRO / CATV",
            ApplicationType: "CATV Station License (RENEWAL)",
            ValidityYears: 3,
            ExpirationDate: exp,
            AsOfDate: asOf,
            Category: ServiceCategoryType.License));
        catv.SurchargeAmount.Should().Be(1800.00m);

        // 5. CPE Mobile Supplier Accreditation (PF=2500/yr, 3 yrs) -> SUR = 2500 * 50% = 1250 (NOT 3750!)
        var cpe = engine.Calculate(new FeeCalculationRequest(
            Activity: "CPE Supplier Accreditation",
            ApplicationType: "Mobile Phone CPE Accreditation (RENEWAL)",
            ValidityYears: 3,
            ExpirationDate: exp,
            AsOfDate: asOf,
            Category: ServiceCategoryType.Accreditation));
        cpe.SurchargeAmount.Should().Be(1250.00m);

        // 6. FLM Duplex Low ML (LF=480/yr, 3 yrs, 2 units) -> SUR = (480 * 2) * 50% = 480 (NOT 1440!)
        var flm = engine.Calculate(new FeeCalculationRequest(
            Activity: "Fixed and Land Mobile",
            ApplicationType: "Radio Station License (RENEWAL)",
            Element: "Duplex Low Powered Land Mobile (ML)",
            ValidityYears: 3,
            NoOfUnits: 2,
            ExpirationDate: exp,
            AsOfDate: asOf,
            Category: ServiceCategoryType.License));
        flm.SurchargeAmount.Should().Be(480.00m);
    }

    #endregion

    #region 3. Statutory Rate & Formula Corrections (CCT 3rd Edition, July 1, 2026)

    [Fact]
    public void RocServices_RrocRlmGrocSrop_ShouldMatchCct3rdEditionPages13To14()
    {
        var engine = CreateEngine();

        // RROC-RLM NEW: FF(10) + AF(20) + ROC(60*3=180) + DST(30) = 240
        var rlmNew = engine.Calculate(new FeeCalculationRequest(
            Activity: "Radio Operator Certificates",
            ApplicationType: "RROC Land Mobile Station (NEW)",
            ValidityYears: 3,
            Category: ServiceCategoryType.Certificate));
        rlmNew.TotalAmount.Should().Be(240.00m);

        // RROC-RLM RENEWAL: ROC(60*3=180) + DST(30) = 210 (NO FF, NO AF!)
        var rlmRen = engine.Calculate(new FeeCalculationRequest(
            Activity: "Radio Operator Certificates",
            ApplicationType: "RROC Land Mobile Station (RENEWAL)",
            ValidityYears: 3,
            Category: ServiceCategoryType.Certificate));
        rlmRen.LineItems.Should().NotContain(li => li.ItemCode == FeeConstants.Codes.FilingFee || li.ItemCode == FeeConstants.Codes.ApplicationFee);
        rlmRen.TotalAmount.Should().Be(210.00m);

        // GROC RENEWAL: ROC(60*1) + DST(30) = 90 (NO FF, NO AF!)
        var grocRen = engine.Calculate(new FeeCalculationRequest(
            Activity: "Radio Operator Certificates",
            ApplicationType: "Government ROC (RENEWAL)",
            ValidityYears: 1,
            Category: ServiceCategoryType.Certificate));
        grocRen.TotalAmount.Should().Be(90.00m);

        // SROP RENEWAL: ROC(60*1) + DST(30) = 90 (NO AF, NO SEM!)
        var sropRen = engine.Calculate(new FeeCalculationRequest(
            Activity: "Radio Operator Certificates",
            ApplicationType: "Special Radio Operator Permit (RENEWAL)",
            ValidityYears: 1,
            Category: ServiceCategoryType.Certificate));
        sropRen.LineItems.Should().NotContain(li => li.ItemCode == FeeConstants.Codes.Seminar || li.ItemCode == FeeConstants.Codes.ApplicationFee);
        sropRen.TotalAmount.Should().Be(90.00m);
    }

    [Fact]
    public void Amateur_ModLifetimeAndRslCoCollection_ShouldMatchCct3rdEditionPages24To26()
    {
        var engine = CreateEngine();

        // AT-ROC MOD: MOD(50) + DST(30) = 80 (was wrongly 90!)
        var atRocMod = engine.Calculate(new FeeCalculationRequest(
            Activity: "Amateur Service",
            ApplicationType: "Amateur ROC (MODIFICATION)",
            Category: ServiceCategoryType.Certificate));
        atRocMod.TotalAmount.Should().Be(80.00m);

        // AT-LIFETIME NEW: LF(50) + DST(30) = 80 (NO FF, NO MOD, NO POSS_PERMIT!)
        var lifetimeNew = engine.Calculate(new FeeCalculationRequest(
            Activity: "Amateur Service",
            ApplicationType: "Amateur Lifetime (NEW)",
            Category: ServiceCategoryType.Certificate));
        lifetimeNew.TotalAmount.Should().Be(80.00m);

        // AT-LIFETIME MOD: FF(60) + MOD(50) + DST(30) = 140 (NO POSS_PERMIT!)
        var lifetimeMod = engine.Calculate(new FeeCalculationRequest(
            Activity: "Amateur Service",
            ApplicationType: "Amateur Lifetime (MODIFICATION)",
            Category: ServiceCategoryType.Certificate));
        lifetimeMod.TotalAmount.Should().Be(140.00m);
        lifetimeMod.LineItems.Should().NotContain(li => li.ItemCode == FeeConstants.Codes.PossessPermit || li.ItemCode == FeeConstants.Codes.Possess);
    }

    [Fact]
    public void FixedAeroNewCpf_AndFlmMlRates_AndNonMobileCpe_AndExam_ShouldMatchCct3rdEdition()
    {
        var engine = CreateEngine();

        // Fixed Aero High NEW: CPF(1080) + LF(1080*1) + IF(720*1) + DST(30) = 2910 (CPF was wrongly 120!)
        var aeroFixedHigh = engine.Calculate(new FeeCalculationRequest(
            Activity: "Aeronautical Service",
            ApplicationType: "Fixed Aeronautical Station License (NEW)",
            Element: "High Powered (>100W)",
            ValidityYears: 1,
            Category: ServiceCategoryType.License));
        aeroFixedHigh.LineItems.Single(li => li.ItemCode == FeeConstants.Codes.ConstructionPermit).Amount.Should().Be(1080.00m);
        aeroFixedHigh.TotalAmount.Should().Be(2910.00m);

        // Fixed Aero Low NEW: CPF(600) + LF(840) + IF(720) + DST(30) = 2190
        var aeroFixedLow = engine.Calculate(new FeeCalculationRequest(
            Activity: "Aeronautical Service",
            ApplicationType: "Fixed Aeronautical Station License (NEW)",
            Element: "Low Powered (25W & below)",
            ValidityYears: 1,
            Category: ServiceCategoryType.License));
        aeroFixedLow.LineItems.Single(li => li.ItemCode == FeeConstants.Codes.ConstructionPermit).Amount.Should().Be(600.00m);
        aeroFixedLow.TotalAmount.Should().Be(2190.00m);

        // FLM Duplex Low ML NEW: CPF(240) + LF(480) + IF(240) + DST(30) = 990 (LF/IF were wrongly 960/480!)
        var flmDuplexLowMl = engine.Calculate(new FeeCalculationRequest(
            Activity: "Fixed and Land Mobile",
            ApplicationType: "Radio Station License (NEW)",
            Element: "Duplex Low Powered Land Mobile (ML)",
            ValidityYears: 1,
            Category: ServiceCategoryType.License));
        flmDuplexLowMl.LineItems.Single(li => li.ItemCode == FeeConstants.Codes.LicenseFee).FeeRate.Should().Be(480.00m);
        flmDuplexLowMl.LineItems.Single(li => li.ItemCode == FeeConstants.Codes.InspectionFee).FeeRate.Should().Be(240.00m);
        flmDuplexLowMl.TotalAmount.Should().Be(990.00m);

        // FLM Simplex High ML NEW: CPF(240) + LF(480) + IF(240) + DST(30) = 990 (IF was wrongly 480!)
        var flmSimplexHighMl = engine.Calculate(new FeeCalculationRequest(
            Activity: "Fixed and Land Mobile",
            ApplicationType: "Radio Station License (NEW)",
            Element: "Simplex High Powered Land Mobile (ML)",
            ValidityYears: 1,
            Category: ServiceCategoryType.License));
        flmSimplexHighMl.LineItems.Single(li => li.ItemCode == FeeConstants.Codes.InspectionFee).FeeRate.Should().Be(240.00m);

        // Non-Mobile CPE Accreditation NEW: FF(180) + PF(1200) + IF(720) + DST(30) = 2130 (FF was wrongly 500!)
        var nonMobileCpe = engine.Calculate(new FeeCalculationRequest(
            Activity: "Non-Mobile CPE Supplier Accreditation",
            ApplicationType: "Non-Mobile CPE Accreditation (NEW)",
            ValidityYears: 1,
            Category: ServiceCategoryType.Accreditation));
        nonMobileCpe.LineItems.Single(li => li.ItemCode == FeeConstants.Codes.FilingFee).Amount.Should().Be(180.00m);
        nonMobileCpe.TotalAmount.Should().Be(2130.00m);

        // Exam EXF = ₱50 flat, NO DST, NEVER multiplied by years even if ValidityYears=3 is passed!
        var exam = engine.Calculate(new FeeCalculationRequest(
            Activity: "Radio Operator Examination",
            ApplicationType: "1RTG First Taker",
            ValidityYears: 3,
            NoOfUnits: 1,
            Category: ServiceCategoryType.Exam));
        exam.TotalAmount.Should().Be(50.00m);
        exam.TaxAmount.Should().Be(0.00m);
    }

    [Fact]
    public void ThirdEditionAdditionalRegionalServices_AndSufSurSuf_ShouldCalculateAccurately()
    {
        var engine = CreateEngine();

        // Deletion Certificate (CCT p. 40): FF(180) + CERT(200) + DST(30) = 410
        var delCert = engine.Calculate(new FeeCalculationRequest("Maritime Deletion Certificate", "Deletion Certificate", Category: ServiceCategoryType.Certificate));
        delCert.TotalAmount.Should().Be(410.00m);

        // Permit to Import (CCT p. 104): IMP(240) + DST(30) = 270
        var imp = engine.Calculate(new FeeCalculationRequest("Import Permit", "Permit to Import", Category: ServiceCategoryType.Permit));
        imp.TotalAmount.Should().Be(270.00m);

        // Certificate of Exemption (CCT p. 104): EXEMPT(120) + DST(30) = 150
        var exempt = engine.Calculate(new FeeCalculationRequest("Exemption", "Certificate of Exemption", Category: ServiceCategoryType.Certificate));
        exempt.TotalAmount.Should().Be(150.00m);

        // Status Certification (CCT p. 107): STATUS(120) + DST(30) = 150
        var status = engine.Calculate(new FeeCalculationRequest("Status Certification", "Status Certification", Category: ServiceCategoryType.Certificate));
        status.TotalAmount.Should().Be(150.00m);

        // Public Trunked TRS Renewal (12.5 kHz -> 50% SUF reduction, Metro Manila ₱25/kHz, 3 yrs, 4 mos late -> SUR_RSL 50%, SUR_SUF 29%)
        var trs = engine.Calculate(new FeeCalculationRequest(
            Activity: "Other Radio Stations",
            ApplicationType: "Public Trunked Radio (RENEWAL)",
            ValidityYears: 3,
            NoOfUnits: 1,
            NoOfChannels: 1,
            BandwidthKHz: 12.5m,
            SpectrumAreaTier: "Metro Manila",
            ExpirationDate: new DateTime(2026, 1, 31, 0, 0, 0, DateTimeKind.Utc),
            AsOfDate: new DateTime(2026, 5, 31, 0, 0, 0, DateTimeKind.Utc),
            Category: ServiceCategoryType.License));

        // Annual SUF = 25 * 12.5 * 50% = 156.25 -> 3 yrs = 468.75; SUR_SUF = 156.25 * 29% = 45.31; SUR_RSL = 1680 * 50% = 840.00
        trs.LineItems.Single(li => li.ItemCode == FeeConstants.Codes.SpectrumUsage).Amount.Should().Be(468.75m);
        trs.LineItems.Single(li => li.ItemCode == FeeConstants.Codes.Surcharge).Amount.Should().Be(840.00m);
        trs.LineItems.Single(li => li.ItemCode == FeeConstants.Codes.SurchargeSuf).Amount.Should().Be(45.31m);
        trs.TotalAmount.Should().Be(trs.LineItems.Sum(li => li.Amount));
    }

    [Fact]
    public void DynamicDbEngine_Rfid10Units_AndCertifiedTrueCopy_ShouldApplyTermAwareMultipliers()
    {
        var engine = CreateEngine();
        var variantId = Guid.NewGuid();

        // 1. RFID High Power 10 units: FEEREG = AF + (REG)(UNIT) + DST -> AF(180 FLAT!) + REG(300*10=3000) + DST(30) = 3210
        var afFee = new Fee { Id = Guid.NewGuid(), Code = "AF", Name = "Application Fee" };
        var regFee = new Fee { Id = Guid.NewGuid(), Code = "REG", Name = "Registration Fee" };
        var dstFee = new Fee { Id = Guid.NewGuid(), Code = "DST", Name = "Documentary Stamp Tax" };
        var elHigh = new Element { Id = Guid.NewGuid(), Code = "RFID HIGH POWER", Name = "RFID HIGH POWER" };

        var rfidRes = engine.Calculate(new FeeCalculationRequest(
            Activity: "Certificates",
            ApplicationType: "RFID Registration",
            Element: "RFID HIGH POWER",
            ElementId: elHigh.Id,
            ValidityYears: 0,
            NoOfUnits: 10,
            FormulaExpression: FeeConstants.Formulas.RfidRegistration,
            VariantFees: new List<ServiceVariantFee>
            {
                new() { ServiceVariantId = variantId, FeeId = afFee.Id, Fee = afFee, Amount = 180.00m, IsActive = true },
                new() { ServiceVariantId = variantId, FeeId = dstFee.Id, Fee = dstFee, Amount = 30.00m, IsActive = true }
            },
            ElementFees: new List<ServiceVariantElementFee>
            {
                new() { ServiceVariantId = variantId, ElementId = elHigh.Id, Element = elHigh, FeeId = regFee.Id, Fee = regFee, Amount = 300.00m, IsActive = true }
            }));

        rfidRes.LineItems.Single(li => li.ItemCode == "AF").Amount.Should().Be(180.00m);
        rfidRes.LineItems.Single(li => li.ItemCode == "REG").Amount.Should().Be(3000.00m);
        rfidRes.TotalAmount.Should().Be(3210.00m);

        // 2. Certified True Copy (DB-driven): 1 copy -> FC(6) + DST(30) = 36 (NO SC!); 5 copies -> FC(6) + SC(2.50*4=10) + DST(30) = 46
        var fcFee = new Fee { Id = Guid.NewGuid(), Code = "FC", Name = "First Copy Fee" };
        var scFee = new Fee { Id = Guid.NewGuid(), Code = "SC", Name = "Succeeding Copies Fee" };
        var ctcFees = new List<ServiceVariantFee>
        {
            new() { ServiceVariantId = variantId, FeeId = fcFee.Id, Fee = fcFee, Amount = 6.00m, IsActive = true },
            new() { ServiceVariantId = variantId, FeeId = scFee.Id, Fee = scFee, Amount = 2.50m, IsActive = true },
            new() { ServiceVariantId = variantId, FeeId = dstFee.Id, Fee = dstFee, Amount = 30.00m, IsActive = true }
        };

        var ctc1 = engine.Calculate(new FeeCalculationRequest(
            Activity: "Copy of Certificates",
            ApplicationType: "Certified True Copy",
            NoOfCopies: 1,
            FormulaExpression: FeeConstants.Formulas.CertifiedTrueCopy,
            VariantFees: ctcFees));
        ctc1.LineItems.Should().NotContain(li => li.ItemCode == "SC");
        ctc1.TotalAmount.Should().Be(36.00m);

        var ctc5 = engine.Calculate(new FeeCalculationRequest(
            Activity: "Copy of Certificates",
            ApplicationType: "Certified True Copy",
            NoOfCopies: 5,
            FormulaExpression: FeeConstants.Formulas.CertifiedTrueCopy,
            VariantFees: ctcFees));
        ctc5.LineItems.Single(li => li.ItemCode == "SC").Amount.Should().Be(10.00m);
        ctc5.TotalAmount.Should().Be(46.00m);
    }

    #endregion
}
