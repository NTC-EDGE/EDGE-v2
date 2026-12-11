using System;
using System.Collections.Generic;
using EDGE.Domain.Constants;

namespace EDGE.Application.Fees.Calculations.Strategies.Licenses;

public class OtherRadioStationLicenseSubCalculator : ILicenseSubCategoryCalculator
{
    public bool CanHandle(string activity, string applicationType)
    {
        return activity.SafeContains("OTHER RADIO") ||
               applicationType.SafeContains("Microwave") ||
               applicationType.SafeContains("VSAT") ||
               applicationType.SafeContains("Public Trunked") ||
               applicationType.SafeContains("BWA") ||
               applicationType.SafeContains("WDN") ||
               applicationType.SafeContains("Wireless Data") ||
               applicationType.SafeContains("BTS");
    }

    public string Calculate(
        List<CalculatedFeeLineItemDto> lineItems,
        FeeCalculationRequest request,
        int years,
        int units,
        int copies,
        int channels,
        DateTime asOfDate)
    {
        var appType = request.ApplicationType.SafeTrim();
        var isRenewal = appType.SafeContains("RENEWAL");
        var isModification = appType.SafeContains("MODIFICATION");

        if (isModification)
        {
            var isBts = appType.SafeContains("BTS");
            var modCpfRate = isBts ? FeeConstants.Amounts.OtherBtsCpf : FeeConstants.Amounts.OtherDefaultModCpf;
            var isAdminOnly = LicenseCalculationHelper.IsAdministrativeModificationOnly(request.TechnicalContext);

            lineItems.Add(new CalculatedFeeLineItemDto("Filing Fee", FeeConstants.Codes.FilingFee, $"{appType} Filing Fee", 1, 1, FeeConstants.Amounts.FlmFilingFee, FeeConstants.Amounts.FlmFilingFee));
            if (!isAdminOnly)
            {
                lineItems.Add(new CalculatedFeeLineItemDto("Construction Permit Fee", FeeConstants.Codes.ConstructionPermit, $"{appType} Construction Permit Fee per Channel/Unit", 1, channels * units, modCpfRate, modCpfRate * channels * units));
            }
            lineItems.Add(new CalculatedFeeLineItemDto("Modification Fee", FeeConstants.Codes.Modification, $"{appType} Modification Fee", 1, 1, FeeConstants.Amounts.FlmModificationFee, FeeConstants.Amounts.FlmModificationFee));
            return isAdminOnly
                ? FeeConstants.Formulas.LicenseOtherModificationAdminOnly
                : (isBts ? FeeConstants.Formulas.LicenseOtherBtsModification : FeeConstants.Formulas.LicenseOtherModification);
        }

        decimal lfRate = appType.SafeContains("Microwave") ? FeeConstants.Amounts.OtherMicrowaveLf :
                         appType.SafeContains("VSAT") ? FeeConstants.Amounts.OtherVsatLf :
                         appType.SafeContains("Public Trunked") ? FeeConstants.Amounts.OtherTrunkedLf :
                         appType.SafeContains("BWA") ? FeeConstants.Amounts.OtherBwaLf :
                         appType.SafeContains("WDN") ? FeeConstants.Amounts.OtherWdnLf :
                         appType.SafeContains("BTS") ? FeeConstants.Amounts.OtherBtsLf :
                         FeeConstants.Amounts.OtherMicrowaveLf;

        decimal ifRate = appType.SafeContains("Microwave") ? FeeConstants.Amounts.OtherMicrowaveIf :
                         appType.SafeContains("VSAT") ? FeeConstants.Amounts.OtherVsatIf :
                         appType.SafeContains("Public Trunked") ? FeeConstants.Amounts.OtherTrunkedIf :
                         appType.SafeContains("BWA") ? FeeConstants.Amounts.OtherBwaIf :
                         appType.SafeContains("WDN") ? FeeConstants.Amounts.OtherWdnIf :
                         appType.SafeContains("BTS") ? FeeConstants.Amounts.OtherBtsIf :
                         FeeConstants.Amounts.OtherMicrowaveIf;

        if (!isRenewal && !isModification)
        {
            var newCpfRate = appType.SafeContains("WDN") || appType.SafeContains("Wireless Data")
                ? FeeConstants.Amounts.OtherWdnCpf
                : FeeConstants.Amounts.OtherDefaultModCpf;
            lineItems.Add(new CalculatedFeeLineItemDto("Construction Permit Fee", FeeConstants.Codes.ConstructionPermit, "Radio Station Construction Permit Fee per Channel/Unit", 1, channels * units, newCpfRate, newCpfRate * channels * units));
        }

        var lfAnnualBase = lfRate * channels * units;
        var lfTotal = lfAnnualBase * years;
        lineItems.Add(new CalculatedFeeLineItemDto("License Fee", FeeConstants.Codes.LicenseFee, "Radio Station Annual License Fee per Channel/Unit", years, channels * units, lfRate, lfTotal));
        lineItems.Add(new CalculatedFeeLineItemDto("Inspection Fee", FeeConstants.Codes.InspectionFee, "Radio Station Annual Inspection Fee per Channel/Unit", years, channels * units, ifRate, ifRate * channels * units * years));

        var sufResult = SpectrumUserFeeCalculator.Calculate(
            request.Activity,
            request.ApplicationType,
            request.Element,
            years,
            channels,
            units,
            request.BandwidthKHz,
            request.SpectrumAreaTier,
            request.FrequencyBand,
            request.OverrideAnnualSufRate);

        if (sufResult != null)
        {
            lineItems.Add(new CalculatedFeeLineItemDto("Spectrum User Fee (SUF)", FeeConstants.Codes.SpectrumUsage, sufResult.Description, years, channels * units, sufResult.AnnualRatePerChannelUnit, sufResult.TotalSuf, CalculationNote: sufResult.CalculationNote));
        }

        if (isRenewal)
        {
            LicenseCalculationHelper.ApplySurcharge(lineItems, lfAnnualBase, request.ExpirationDate, asOfDate);
            if (sufResult != null)
            {
                LicenseCalculationHelper.ApplySufSurcharge(lineItems, sufResult.AnnualSufBase, request.ExpirationDate, asOfDate);
            }
            return FeeConstants.Formulas.LicenseOtherRenewal;
        }

        return FeeConstants.Formulas.LicenseOtherNew;
    }
}
