using System;
using System.Collections.Generic;
using System.Globalization;
using EDGE.Domain.Constants;

namespace EDGE.Application.Fees.Calculations;

public sealed record SurchargeTierResult(
    decimal RateMultiplier,
    decimal Percentage,
    string FormattedDuration,
    string Description
);

public static class SurchargeCalculator
{
    /// <summary>
    /// Computes exact human-readable elapsed duration between an expiration date and evaluation date
    /// (e.g., "1 yr, 5 mos", "6 mos, 12 days", "15 days").
    /// </summary>
    public static string FormatExpiredDuration(DateTime expirationDate, DateTime asOfDate)
    {
        var expDate = NormalizeToUtcDate(expirationDate);
        var evalDate = NormalizeToUtcDate(asOfDate);

        if (evalDate <= expDate)
        {
            return "On time";
        }

        int years = 0;
        var cursor = expDate;
        while (cursor.AddYears(1) <= evalDate)
        {
            cursor = cursor.AddYears(1);
            years++;
        }

        int months = 0;
        while (cursor.AddMonths(1) <= evalDate)
        {
            cursor = cursor.AddMonths(1);
            months++;
        }

        int days = (int)(evalDate - cursor).TotalDays;

        var parts = new List<string>(3);
        if (years > 0) parts.Add(years == 1 ? "1 yr" : $"{years} yrs");
        if (months > 0) parts.Add(months == 1 ? "1 mo" : $"{months} mos");
        if (days > 0 && years == 0) parts.Add(days == 1 ? "1 day" : $"{days} days");
        if (parts.Count == 0 && days > 0) parts.Add(days == 1 ? "1 day" : $"{days} days");

        return parts.Count > 0 ? string.Join(", ", parts) : "0 days";
    }

    /// <summary>
    /// Computes statutory NTC late renewal surcharge multiplier, percentage (e.g., 150 for 1.5x),
    /// human-readable expired duration (e.g., "1 yr, 5 mos"), and SOA line description using
    /// exact calendar-month boundaries per NTC Regional Offices Citizen's Charter (3rd Edition, July 1, 2026):
    /// - 0% (0.0) if filed on or before expiration date
    /// - 50% (0.5) if filed 1 day to 6 calendar months after expiration date (eval &lt;= exp.AddMonths(6))
    /// - 100% (1.0) if filed 6 months + 1 day up to 1 calendar year after expiration date (eval &lt;= exp.AddYears(1))
    /// - 150% (1.5) if filed 1 year + 1 day up to 1 year 6 months after expiration date (e.g. 1 yr 5 mos -&gt; 1.5 / 150%)
    /// - +50% (+0.5) for every additional 6 calendar months delay thereafter (eval &lt;= exp.AddMonths(12 + 6 * k))
    /// </summary>
    public static SurchargeTierResult CalculateSurchargeTierDetailed(DateTime expirationDate, DateTime asOfDate)
    {
        var expDate = NormalizeToUtcDate(expirationDate);
        var evalDate = NormalizeToUtcDate(asOfDate);

        if (evalDate <= expDate)
        {
            return new SurchargeTierResult(0m, 0m, "On time", "On time (No surcharge)");
        }

        var daysLate = (int)(evalDate - expDate).TotalDays;
        if (daysLate <= 0)
        {
            return new SurchargeTierResult(0m, 0m, "On time", "On time (No surcharge)");
        }

        var durationLabel = FormatExpiredDuration(expDate, evalDate);
        decimal multiplier;

        var sixMonthsBoundary = expDate.AddMonths(6);
        var oneYearBoundary = expDate.AddYears(1);
        if (evalDate <= sixMonthsBoundary)
        {
            multiplier = FeeConstants.Surcharges.Tier1Multiplier;
        }
        else if (evalDate <= oneYearBoundary)
        {
            multiplier = FeeConstants.Surcharges.Tier2Multiplier;
        }
        else
        {
            int additionalHalfYears = 1;
            while (evalDate > expDate.AddMonths(12 + (additionalHalfYears * 6)))
            {
                additionalHalfYears++;
            }

            multiplier = FeeConstants.Surcharges.Tier2Multiplier
                + (additionalHalfYears * FeeConstants.Surcharges.ExcessStepMultiplier);
        }

        var percentage = Math.Round(multiplier * 100m, 2, MidpointRounding.AwayFromZero);
        var multStr = multiplier.ToString("0.##", CultureInfo.InvariantCulture);
        var description = $"Expired {durationLabel} ({multStr}x / {percentage:0.##}% surcharge; expired {expDate:yyyy-MM-dd})";

        return new SurchargeTierResult(multiplier, percentage, durationLabel, description);
    }

    /// <summary>
    /// Computes statutory NTC late renewal surcharge multiplier and description using
    /// exact calendar-month boundaries per NTC Regional Offices Citizen's Charter (3rd Edition, July 1, 2026).
    /// </summary>
    public static (decimal RateMultiplier, string Description) CalculateSurchargeTier(DateTime expirationDate, DateTime asOfDate)
    {
        var detailed = CalculateSurchargeTierDetailed(expirationDate, asOfDate);
        return (detailed.RateMultiplier, detailed.Description);
    }

    /// <summary>
    /// Computes statutory NTC Spectrum User Fee Surcharge (SUR_SUF) per NTC CCT 3rd Edition (pp. 51, 58, 68):
    /// SUR_SUF = (SUF × CH_UNIT) × (25% + 1% per month of delay).
    /// Any fraction of a calendar month beyond the expiration date counts as 1 month of delay.
    /// </summary>
    public static (decimal RateMultiplier, int MonthsLate, string Description) CalculateSufSurcharge(DateTime expirationDate, DateTime asOfDate)
    {
        var expDate = NormalizeToUtcDate(expirationDate);
        var evalDate = NormalizeToUtcDate(asOfDate);

        if (evalDate <= expDate)
        {
            return (0m, 0, "On time (No SUF surcharge)");
        }

        int monthsLate = 1;
        while (evalDate > expDate.AddMonths(monthsLate))
        {
            monthsLate++;
        }

        var multiplier = FeeConstants.Surcharges.SufBasePenaltyMultiplier
            + (monthsLate * FeeConstants.Surcharges.SufMonthlyPenaltyMultiplier);

        var description = $"SUF Late Penalty: {FeeConstants.Surcharges.SufBasePenaltyMultiplier:P0} base + " +
            $"{monthsLate * FeeConstants.Surcharges.SufMonthlyPenaltyMultiplier:P0} ({monthsLate} mo(s) delay) = {multiplier:P0}";

        return (multiplier, monthsLate, description);
    }

    /// <summary>
    /// Checks whether an Amateur license/certificate has been expired for more than 5 calendar years
    /// (NTC MC 03-08-2012, CCT 3rd Ed. pp. 16-17: seminar/re-examination advisory).
    /// </summary>
    public static bool IsExpiredOverFiveYears(DateTime expirationDate, DateTime asOfDate)
    {
        var expDate = NormalizeToUtcDate(expirationDate);
        var evalDate = NormalizeToUtcDate(asOfDate);
        return evalDate > expDate.AddYears(5);
    }

    public static decimal RoundCurrency(decimal amount) =>
        Math.Round(amount, 2, MidpointRounding.AwayFromZero);

    private static DateTime NormalizeToUtcDate(DateTime dt)
    {
        return dt.Kind switch
        {
            DateTimeKind.Utc => dt.Date,
            DateTimeKind.Local => dt.ToUniversalTime().Date,
            _ => DateTime.SpecifyKind(dt, DateTimeKind.Utc).Date
        };
    }
}
