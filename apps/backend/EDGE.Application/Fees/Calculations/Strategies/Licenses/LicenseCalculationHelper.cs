using System;
using System.Collections.Generic;
using EDGE.Domain.Constants;

namespace EDGE.Application.Fees.Calculations.Strategies.Licenses;

public enum LicensePowerTier
{
    High,
    Medium,
    Low
}

public static class LicenseCalculationHelper
{
    public static LicensePowerTier ResolvePowerTier(string? text)
    {
        if (string.IsNullOrWhiteSpace(text))
            return LicensePowerTier.High;

        var upper = text.ToUpperInvariant();

        // 1. Check High first (>100W, HIGH, ABOVE 100W)
        if (upper.Contains("HIGH") || upper.Contains(">100") || upper.Contains("> 100") || upper.Contains("ABOVE 100"))
            return LicensePowerTier.High;

        // 2. Check Medium (25W-100W, 25W UP TO 100W, MEDIUM, ABOVE 25W)
        if (upper.Contains("MEDIUM") || upper.Contains("25W-100W") || upper.Contains("25W - 100W") || upper.Contains("25W UP TO 100W") || upper.Contains("ABOVE 25W"))
            return LicensePowerTier.Medium;

        // 3. Check Low (25W & BELOW, LOW, <=25W)
        if (upper.Contains("LOW") || upper.Contains("BELOW") || upper.Contains("<=25W") || upper.Contains("25W AND BELOW") || upper.Contains("25W & BELOW"))
            return LicensePowerTier.Low;

        return LicensePowerTier.High;
    }

    /// <summary>
    /// Applies statutory NTC late renewal surcharge (SUR / SUR_RSL) against the ANNUAL base amount
    /// (never the multi-year total). Per NTC CCT 3rd Ed., SUR = (Annual Base) × (50% / 100% / +50% per 6 mos).
    /// </summary>
    public static void ApplySurcharge(List<CalculatedFeeLineItemDto> lineItems, decimal annualBaseAmount, DateTime? expirationDate, DateTime asOfDate)
    {
        if (!expirationDate.HasValue || annualBaseAmount <= 0m)
            return;

        var (multiplier, description) = SurchargeCalculator.CalculateSurchargeTier(expirationDate.Value, asOfDate);
        if (multiplier > 0m)
        {
            var surcharge = SurchargeCalculator.RoundCurrency(annualBaseAmount * multiplier);
            lineItems.Add(new CalculatedFeeLineItemDto(
                Particular: "Surcharge (Late Renewal Penalty)",
                ItemCode: FeeConstants.Codes.Surcharge,
                Description: description,
                ValidityYears: 0,
                NoOfUnits: 1,
                FeeRate: surcharge,
                Amount: surcharge,
                IsSurcharge: true,
                IsTax: false,
                CalculationNote: $"Annual Base ₱{annualBaseAmount:N2} × {multiplier:P0} = ₱{surcharge:N2}"
            ));
        }
    }

    /// <summary>
    /// Applies statutory NTC Spectrum User Fee Surcharge (SUR_SUF) against the ANNUAL SUF base
    /// (SUF × CH_UNIT) using 25% + 1% per month of delay (NTC CCT 3rd Ed. pp. 51, 58, 68).
    /// </summary>
    public static void ApplySufSurcharge(List<CalculatedFeeLineItemDto> lineItems, decimal annualSufBaseAmount, DateTime? expirationDate, DateTime asOfDate)
    {
        if (!expirationDate.HasValue || annualSufBaseAmount <= 0m)
            return;

        var (multiplier, _, description) = SurchargeCalculator.CalculateSufSurcharge(expirationDate.Value, asOfDate);
        if (multiplier > 0m)
        {
            var surcharge = SurchargeCalculator.RoundCurrency(annualSufBaseAmount * multiplier);
            lineItems.Add(new CalculatedFeeLineItemDto(
                Particular: "SUF Surcharge (Late Renewal Penalty)",
                ItemCode: FeeConstants.Codes.SurchargeSuf,
                Description: description,
                ValidityYears: 0,
                NoOfUnits: 1,
                FeeRate: surcharge,
                Amount: surcharge,
                IsSurcharge: true,
                IsTax: false,
                CalculationNote: $"Annual SUF Base ₱{annualSufBaseAmount:N2} × {multiplier:P0} = ₱{surcharge:N2}"
            ));
        }
    }
}
