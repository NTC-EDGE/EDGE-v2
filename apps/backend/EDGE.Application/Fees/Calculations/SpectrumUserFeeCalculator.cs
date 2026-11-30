using System;
using EDGE.Domain.Constants;

namespace EDGE.Application.Fees.Calculations;

public record SpectrumUserFeeResult(
    decimal AnnualRatePerChannelUnit,
    decimal AnnualSufBase,
    decimal TotalSuf,
    string Description,
    string CalculationNote,
    string LegalBasis
);

/// <summary>
/// Statutory NTC Spectrum User Fee (SUF) calculator per NTC Regional Offices Citizen's Charter
/// (3rd Edition, July 1, 2026 — pp. 51-52, 58-59, 63-65, 68-70) implementing RA 7925 and
/// NTC MC 10-10-97, 11-12-2001, 09-09-2003, 002-09-2021, and 003-03-2026.
/// </summary>
public static class SpectrumUserFeeCalculator
{
    public static SpectrumUserFeeResult? Calculate(
        string? activity,
        string? applicationType,
        string? element,
        int years,
        int channels,
        int units,
        decimal? bandwidthKHz,
        string? areaTier,
        string? frequencyBand,
        decimal? overrideAnnualSufRate)
    {
        var effYears = Math.Max(1, years);
        var effChannels = Math.Max(1, channels);
        var effUnits = Math.Max(1, units);
        var chUnits = effChannels * effUnits;

        // 1. Explicit NTC Engineer-confirmed annual SUF per channel/unit always takes precedence
        if (overrideAnnualSufRate.HasValue && overrideAnnualSufRate.Value > 0m)
        {
            var rate = SurchargeCalculator.RoundCurrency(overrideAnnualSufRate.Value);
            var annualBase = SurchargeCalculator.RoundCurrency(rate * chUnits);
            var total = SurchargeCalculator.RoundCurrency(annualBase * effYears);
            return new SpectrumUserFeeResult(
                AnnualRatePerChannelUnit: rate,
                AnnualSufBase: annualBase,
                TotalSuf: total,
                Description: "Spectrum User Fee (NTC Engineer Assessed Annual Rate)",
                CalculationNote: $"₱{rate:N2} × {chUnits} ch/unit × {effYears} yr(s) = ₱{total:N2}",
                LegalBasis: "RA 7925; NTC MC 10-10-97 / 002-09-2021 / 003-03-2026"
            );
        }

        // 2. Statutory bandwidth/service lookup requires bandwidth (or VSAT/Trunked channel basis)
        var combined = $"{activity} {applicationType} {element}".ToUpperInvariant();
        var tier = NormalizeAreaTier(areaTier);
        var bw = bandwidthKHz ?? 0m;

        // Public Trunked Radio (TRS): 50% reduction when bandwidth <= 12.5 kHz (CCT p. 52)
        if (combined.Contains("TRUNKED") || combined.Contains("TRS"))
        {
            var effectiveBw = bw > 0m ? bw : 25.0m;
            decimal perKhz = tier switch
            {
                AreaTier.MetroManila => 25.00m,
                AreaTier.HighlyUrbanizedCity => 20.00m,
                _ => 15.00m
            };
            var isNarrowband = effectiveBw <= 12.5m;
            var factor = isNarrowband ? 0.50m : 1.00m;
            var annualRate = SurchargeCalculator.RoundCurrency(perKhz * effectiveBw * factor);
            var annualBase = SurchargeCalculator.RoundCurrency(annualRate * chUnits);
            var total = SurchargeCalculator.RoundCurrency(annualBase * effYears);

            var discountNote = isNarrowband ? " × 50% (≤12.5 kHz TRS reduction)" : string.Empty;
            return new SpectrumUserFeeResult(
                AnnualRatePerChannelUnit: annualRate,
                AnnualSufBase: annualBase,
                TotalSuf: total,
                Description: $"Spectrum User Fee — Public Trunked ({FormatTier(tier)}, {effectiveBw:0.##} kHz)",
                CalculationNote: $"₱{perKhz:N2}/kHz × {effectiveBw:0.##} kHz{discountNote} × {chUnits} ch/unit × {effYears} yr(s) = ₱{total:N2}",
                LegalBasis: "NTC MC 10-10-97; CCT 3rd Ed. p. 52"
            );
        }

        // Microwave / Point-to-Point Radio Links (by frequency band & bandwidth)
        if (combined.Contains("MICROWAVE"))
        {
            if (bw <= 0m) return null;
            var (ratePerKhz, bandLabel) = ResolveMicrowaveBandRate(frequencyBand, tier);
            var annualRate = SurchargeCalculator.RoundCurrency(ratePerKhz * bw);
            var annualBase = SurchargeCalculator.RoundCurrency(annualRate * chUnits);
            var total = SurchargeCalculator.RoundCurrency(annualBase * effYears);

            return new SpectrumUserFeeResult(
                AnnualRatePerChannelUnit: annualRate,
                AnnualSufBase: annualBase,
                TotalSuf: total,
                Description: $"Spectrum User Fee — Microwave ({bandLabel}, {FormatTier(tier)}, {bw:0.##} kHz)",
                CalculationNote: $"₱{ratePerKhz:N2}/kHz × {bw:0.##} kHz × {chUnits} ch/unit × {effYears} yr(s) = ₱{total:N2}",
                LegalBasis: "NTC MC 10-10-97 / 11-12-2001; CCT 3rd Ed. p. 52"
            );
        }

        // VSAT / Satellite
        if (combined.Contains("VSAT"))
        {
            if (bw <= 0m) return null;
            // MC 10-10-97 / 09-09-2003: ₱2.50/kHz (all areas) or per assigned transponder bandwidth
            const decimal vsatRatePerKhz = 2.50m;
            var annualRate = SurchargeCalculator.RoundCurrency(vsatRatePerKhz * bw);
            var annualBase = SurchargeCalculator.RoundCurrency(annualRate * chUnits);
            var total = SurchargeCalculator.RoundCurrency(annualBase * effYears);

            return new SpectrumUserFeeResult(
                AnnualRatePerChannelUnit: annualRate,
                AnnualSufBase: annualBase,
                TotalSuf: total,
                Description: $"Spectrum User Fee — VSAT ({bw:0.##} kHz)",
                CalculationNote: $"₱{vsatRatePerKhz:N2}/kHz × {bw:0.##} kHz × {chUnits} ch/unit × {effYears} yr(s) = ₱{total:N2}",
                LegalBasis: "NTC MC 10-10-97 / 09-09-2003; CCT 3rd Ed. p. 52"
            );
        }

        // Fixed & Land Mobile (FLM), Repeater, BWA, WLL, Fixed Wireless (when bandwidth is supplied)
        if (bw > 0m)
        {
            var isRepeater = combined.Contains("REPEATER") || combined.Contains("(RT)");
            var isPortableOrMobile = combined.Contains("PORTABLE") || combined.Contains("(P)") || combined.Contains("LAND MOBILE") || combined.Contains("(ML)");

            // MC 10-10-97 / 002-09-2021 / 003-03-2026 Private Fixed & Land Mobile per kHz tiered by area
            decimal ratePerKhz = tier switch
            {
                AreaTier.MetroManila => isRepeater ? 25.00m : (isPortableOrMobile ? 10.00m : 15.00m),
                AreaTier.HighlyUrbanizedCity => isRepeater ? 20.00m : (isPortableOrMobile ? 8.00m : 12.00m),
                _ => isRepeater ? 15.00m : (isPortableOrMobile ? 5.00m : 10.00m)
            };

            var annualRate = SurchargeCalculator.RoundCurrency(ratePerKhz * bw);
            var annualBase = SurchargeCalculator.RoundCurrency(annualRate * chUnits);
            var total = SurchargeCalculator.RoundCurrency(annualBase * effYears);

            return new SpectrumUserFeeResult(
                AnnualRatePerChannelUnit: annualRate,
                AnnualSufBase: annualBase,
                TotalSuf: total,
                Description: $"Spectrum User Fee — FLM ({FormatTier(tier)}, {bw:0.##} kHz)",
                CalculationNote: $"₱{ratePerKhz:N2}/kHz × {bw:0.##} kHz × {chUnits} ch/unit × {effYears} yr(s) = ₱{total:N2}",
                LegalBasis: "NTC MC 10-10-97 / 002-09-2021 / 003-03-2026; CCT 3rd Ed. pp. 58-70"
            );
        }

        return null;
    }

    private enum AreaTier
    {
        MetroManila,
        HighlyUrbanizedCity,
        OtherAreas
    }

    private static AreaTier NormalizeAreaTier(string? tier)
    {
        if (string.IsNullOrWhiteSpace(tier)) return AreaTier.OtherAreas;
        var t = tier.Trim().ToUpperInvariant();
        if (t.Contains("METRO") || t.Contains("NCR") || t.Contains("MANILA")) return AreaTier.MetroManila;
        if (t.Contains("HUC") || t.Contains("HIGHLY URBAN") || t.Contains("CEBU") || t.Contains("DAVAO")) return AreaTier.HighlyUrbanizedCity;
        return AreaTier.OtherAreas;
    }

    private static string FormatTier(AreaTier tier) => tier switch
    {
        AreaTier.MetroManila => "Metro Manila / NCR",
        AreaTier.HighlyUrbanizedCity => "Highly Urbanized City",
        _ => "All Other Areas"
    };

    private static (decimal RatePerKhz, string Label) ResolveMicrowaveBandRate(string? frequencyBand, AreaTier tier)
    {
        var b = (frequencyBand ?? string.Empty).Trim().ToUpperInvariant();
        if (b.Contains(">10") || b.Contains("ABOVE 10") || b.Contains("11 GHZ") || b.Contains("13 GHZ") || b.Contains("15 GHZ") || b.Contains("18 GHZ") || b.Contains("23 GHZ"))
        {
            return (tier == AreaTier.MetroManila ? 1.50m : 1.00m, "> 10 GHz");
        }
        if (b.Contains("3-10") || b.Contains("3 - 10") || b.Contains("6 GHZ") || b.Contains("7 GHZ") || b.Contains("8 GHZ"))
        {
            return (tier == AreaTier.MetroManila ? 3.00m : 2.00m, "3–10 GHz");
        }
        if (b.Contains("1-3") || b.Contains("1 - 3") || b.Contains("2 GHZ"))
        {
            return (tier == AreaTier.MetroManila ? 5.00m : 3.50m, "1–3 GHz");
        }

        return (tier == AreaTier.MetroManila ? 10.00m : 5.00m, "< 1 GHz");
    }
}
