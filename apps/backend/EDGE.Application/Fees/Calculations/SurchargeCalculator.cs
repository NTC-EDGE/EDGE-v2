using System;
using EDGE.Domain.Constants;

namespace EDGE.Application.Fees.Calculations;

public static class SurchargeCalculator
{
    /// <summary>
    /// Computes statutory NTC late renewal surcharge multiplier and description using
    /// exact calendar-month boundaries per NTC Regional Offices Citizen's Charter (3rd Edition, July 1, 2026):
    /// - 0% if filed on or before expiration date
    /// - 50% if filed 1 day to 6 calendar months after expiration date (eval &lt;= exp.AddMonths(6))
    /// - 100% if filed 6 months + 1 day up to 1 calendar year after expiration date (eval &lt;= exp.AddYears(1))
    /// - +50% for every additional 6 calendar months delay thereafter (eval &lt;= exp.AddMonths(12 + 6 * k))
    /// </summary>
    public static (decimal RateMultiplier, string Description) CalculateSurchargeTier(DateTime expirationDate, DateTime asOfDate)
    {
        var expDate = NormalizeToUtcDate(expirationDate);
        var evalDate = NormalizeToUtcDate(asOfDate);

        if (evalDate <= expDate)
        {
            return (0m, "On time (No surcharge)");
        }

        var daysLate = (int)(evalDate - expDate).TotalDays;
        if (daysLate <= 0)
        {
            return (0m, "On time (No surcharge)");
        }

        var sixMonthsBoundary = expDate.AddMonths(6);
        if (evalDate <= sixMonthsBoundary)
        {
            return (
                FeeConstants.Surcharges.Tier1Multiplier,
                $"1 day to 6 months late ({FeeConstants.Surcharges.Tier1Multiplier:P0} surcharge; {daysLate:N0} day(s) after {expDate:yyyy-MM-dd})"
            );
        }

        var oneYearBoundary = expDate.AddYears(1);
        if (evalDate <= oneYearBoundary)
        {
            return (
                FeeConstants.Surcharges.Tier2Multiplier,
                $"Over 6 months to 1 year late ({FeeConstants.Surcharges.Tier2Multiplier:P0} surcharge; {daysLate:N0} day(s) after {expDate:yyyy-MM-dd})"
            );
        }

        int additionalHalfYears = 1;
        while (evalDate > expDate.AddMonths(12 + (additionalHalfYears * 6)))
        {
            additionalHalfYears++;
        }

        var totalMultiplier = FeeConstants.Surcharges.Tier2Multiplier
            + (additionalHalfYears * FeeConstants.Surcharges.ExcessStepMultiplier);

        return (
            totalMultiplier,
            $"Over {12 + ((additionalHalfYears - 1) * 6)} months late ({totalMultiplier:P0} surcharge; {daysLate:N0} day(s) after {expDate:yyyy-MM-dd})"
        );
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
