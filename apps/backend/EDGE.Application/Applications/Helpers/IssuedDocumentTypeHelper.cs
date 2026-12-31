using System;

namespace EDGE.Application.Applications.Helpers;

/// <summary>
/// Canonical document type resolution and normalization for issued statutory accountable forms.
/// Prevents long NTC service catalog titles (60-100+ chars) from failing validation or truncating in storage.
/// </summary>
public static class IssuedDocumentTypeHelper
{
    public const string License = "License";
    public const string Certificate = "Certificate";
    public const string Permit = "Permit";
    public const string Accreditation = "Accreditation";
    public const string AdmissionSlip = "Admission Slip";

    public const int MaxPersistedLength = 100;
    private const int ConciseCustomMaxLength = 50;

    public static readonly string[] CanonicalTypes =
    {
        License,
        Certificate,
        Permit,
        Accreditation,
        AdmissionSlip
    };

    public sealed record IssuanceProfile(
        string CanonicalDocumentType,
        string PrimaryNumberLabel,
        string FormNumberTag,
        bool RequiresSecondaryNumber,
        string SecondaryNumberLabel,
        string SecondaryNumberTag,
        bool RequiresExpiryDate,
        int? DefaultValidityYears,
        bool SupportsCallSign,
        bool SupportsStationClass,
        bool SupportsFrequencyBand,
        bool IsExamAdmission);

    /// <summary>
    /// Resolves the authoritative issuance profile strictly from the applicant's Service,
    /// ServiceCategory, and ServiceVariant so issuers cannot switch to an invalid document type
    /// or enter inapplicable fields (e.g. License Number or Expiry Date on an Exam Admission Slip).
    /// </summary>
    public static IssuanceProfile ResolveProfile(
        string? serviceCode,
        string? serviceName,
        string? categoryName,
        string? variantName = null)
    {
        var sCode = (serviceCode ?? string.Empty).Trim().ToUpperInvariant().Replace("-", "_");
        var sName = (serviceName ?? string.Empty).Trim().ToUpperInvariant();
        var cName = (categoryName ?? string.Empty).Trim().ToUpperInvariant();
        var vName = (variantName ?? string.Empty).Trim().ToUpperInvariant();
        var combined = $"{sCode} {sName} {cName} {vName}";

        // 1. Exam / Admission Slip
        if (sCode.StartsWith("NTC_1_01", StringComparison.Ordinal) ||
            sCode.StartsWith("EXAM_", StringComparison.Ordinal) ||
            cName.Contains("EXAM", StringComparison.Ordinal) ||
            sName.Contains("ADMISSION SLIP", StringComparison.Ordinal) ||
            sName.Contains("EXAMINATION", StringComparison.Ordinal))
        {
            return new IssuanceProfile(
                CanonicalDocumentType: AdmissionSlip,
                PrimaryNumberLabel: "Admission Slip / Form Number",
                FormNumberTag: "ADM",
                RequiresSecondaryNumber: false,
                SecondaryNumberLabel: string.Empty,
                SecondaryNumberTag: string.Empty,
                RequiresExpiryDate: false,
                DefaultValidityYears: null,
                SupportsCallSign: false,
                SupportsStationClass: false,
                SupportsFrequencyBand: false,
                IsExamAdmission: true);
        }

        // 2. Accreditation
        if ((cName.Contains("ACCREDITATION", StringComparison.Ordinal) ||
             sName.Contains("ACCREDITATION", StringComparison.Ordinal)) &&
            !sName.Contains("PERMIT", StringComparison.Ordinal))
        {
            return new IssuanceProfile(
                CanonicalDocumentType: Accreditation,
                PrimaryNumberLabel: "Form Control Number",
                FormNumberTag: "FORM",
                RequiresSecondaryNumber: true,
                SecondaryNumberLabel: "Accreditation Number",
                SecondaryNumberTag: "ACC",
                RequiresExpiryDate: true,
                DefaultValidityYears: 1,
                SupportsCallSign: false,
                SupportsStationClass: false,
                SupportsFrequencyBand: false,
                IsExamAdmission: false);
        }

        // 3. Permits (unless explicitly an RSL / Station License)
        bool isExplicitRsl =
            sName.Contains("RADIO STATION LICENSE", StringComparison.Ordinal) ||
            sName.Contains("SHIP STATION LICENSE", StringComparison.Ordinal) ||
            sName.Contains("COASTAL STATION LICENSE", StringComparison.Ordinal) ||
            sName.Contains("AIRCRAFT STATION LICENSE", StringComparison.Ordinal) ||
            sName.Contains("STATION LICENSE", StringComparison.Ordinal) ||
            sName.Contains("AMATEUR LICENSE", StringComparison.Ordinal) ||
            sCode is "NTC_AMA_LICENSES" or "NTC_FLM_LICENSES" or "NTC_AERO_LICENSES" or "NTC_MAR_LICENSES" or "NTC_COAST_LICENSES";

        bool isPermit = !isExplicitRsl && (
            cName.Contains("PERMIT", StringComparison.Ordinal) ||
            sName.Contains("PERMIT", StringComparison.Ordinal) ||
            sCode is "NTC_EQUIP_PERMITS" or "NTC_MP_PERMITS" or "NTC_FLM_PERMITS" ||
            vName.Contains("PERMIT TO PURCHASE", StringComparison.Ordinal) ||
            vName.Contains("PERMIT TO POSSESS", StringComparison.Ordinal) ||
            vName.Contains("PERMIT TO SELL", StringComparison.Ordinal) ||
            vName.Contains("PERMIT TO TRANSPORT", StringComparison.Ordinal) ||
            vName.Contains("PERMIT TO IMPORT", StringComparison.Ordinal));

        if (isPermit)
        {
            bool isCommercialDealerOrImport =
                sCode is "NTC_EQUIP_PERMITS" or "NTC_MP_PERMITS" ||
                sName.Contains("MOBILE PHONE", StringComparison.Ordinal) ||
                sName.Contains("DEALER", StringComparison.Ordinal) ||
                sName.Contains("RETAILER", StringComparison.Ordinal) ||
                sName.Contains("MANUFACTURER", StringComparison.Ordinal) ||
                sName.Contains("SERVICE CENTER", StringComparison.Ordinal) ||
                sName.Contains("CPE", StringComparison.Ordinal) ||
                sName.Contains("RCE", StringComparison.Ordinal) ||
                sName.Contains("RADIO COMMUNICATIONS EQUIPMENT", StringComparison.Ordinal) ||
                sName.Contains("PERMIT TO IMPORT", StringComparison.Ordinal) ||
                vName.Contains("DEALER", StringComparison.Ordinal) ||
                vName.Contains("RETAILER", StringComparison.Ordinal) ||
                vName.Contains("MANUFACTURER", StringComparison.Ordinal) ||
                vName.Contains("SERVICE CENTER", StringComparison.Ordinal);

            bool isAmateurPermit = combined.Contains("AMATEUR", StringComparison.Ordinal);

            return new IssuanceProfile(
                CanonicalDocumentType: Permit,
                PrimaryNumberLabel: "Form Control Number",
                FormNumberTag: "FORM",
                RequiresSecondaryNumber: true,
                SecondaryNumberLabel: "Permit Number",
                SecondaryNumberTag: "PER",
                RequiresExpiryDate: true,
                DefaultValidityYears: 1,
                SupportsCallSign: !isCommercialDealerOrImport && isAmateurPermit,
                SupportsStationClass: !isCommercialDealerOrImport,
                SupportsFrequencyBand: !isCommercialDealerOrImport && !sName.Contains("IMPORT", StringComparison.Ordinal),
                IsExamAdmission: false);
        }

        // 4. Licenses
        if (isExplicitRsl ||
            cName.Contains("LICENSE", StringComparison.Ordinal) ||
            sName.Contains("LICENSE", StringComparison.Ordinal) ||
            sName.Contains("RSL", StringComparison.Ordinal))
        {
            bool isLifetime = combined.Contains("LIFETIME", StringComparison.Ordinal);
            return new IssuanceProfile(
                CanonicalDocumentType: License,
                PrimaryNumberLabel: "Form Control Number",
                FormNumberTag: "FORM",
                RequiresSecondaryNumber: true,
                SecondaryNumberLabel: "License Number",
                SecondaryNumberTag: "LIC",
                RequiresExpiryDate: !isLifetime,
                DefaultValidityYears: isLifetime ? null : 3,
                SupportsCallSign: true,
                SupportsStationClass: true,
                SupportsFrequencyBand: true,
                IsExamAdmission: false);
        }

        // 5. Certificates (ROC, WDN/SRD/RFID COR, TVRO COR, Exemption)
        bool isRoc =
            sCode.StartsWith("NTC_1_02", StringComparison.Ordinal) ||
            sName.Contains("RADIO OPERATOR", StringComparison.Ordinal) ||
            sName.Contains("ROC", StringComparison.Ordinal) ||
            sName.Contains("GROC", StringComparison.Ordinal) ||
            sName.Contains("SROP", StringComparison.Ordinal) ||
            sName.Contains("RLM", StringComparison.Ordinal) ||
            sName.Contains("RROC", StringComparison.Ordinal) ||
            vName.Contains("ROC", StringComparison.Ordinal);
        bool isAmateurCert = combined.Contains("AMATEUR", StringComparison.Ordinal);
        bool isExemption = combined.Contains("EXEMPTION", StringComparison.Ordinal);
        bool isLifetimeCert = combined.Contains("LIFETIME", StringComparison.Ordinal);

        return new IssuanceProfile(
            CanonicalDocumentType: Certificate,
            PrimaryNumberLabel: "Form Control Number",
            FormNumberTag: "FORM",
            RequiresSecondaryNumber: true,
            SecondaryNumberLabel: isRoc ? "Certificate Number" : "Certificate / Registration Number",
            SecondaryNumberTag: "CERT",
            RequiresExpiryDate: !isExemption && !isLifetimeCert,
            DefaultValidityYears: (isExemption || isLifetimeCert) ? null : (isRoc ? 3 : 1),
            SupportsCallSign: isAmateurCert,
            SupportsStationClass: isRoc || isAmateurCert,
            SupportsFrequencyBand: !isRoc && !isExemption,
            IsExamAdmission: false);
    }

    /// <summary>
    /// Validates that a requested DocumentType does not contradict the authoritative
    /// canonical document type derived from the applicant's service (e.g. blocks issuing
    /// Accreditation for a License application or License for an Exam Admission Slip).
    /// </summary>
    public static bool IsAllowedForProfile(string? requestedDocumentType, IssuanceProfile profile)
    {
        if (string.IsNullOrWhiteSpace(requestedDocumentType))
        {
            return true;
        }

        var trimmed = requestedDocumentType.Trim();
        if (string.Equals(trimmed, profile.CanonicalDocumentType, StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        // Reject if caller explicitly picked a DIFFERENT canonical document type
        foreach (var canonical in CanonicalTypes)
        {
            if (string.Equals(trimmed, canonical, StringComparison.OrdinalIgnoreCase))
            {
                return false;
            }
        }

        // Long/custom descriptive labels (e.g. full service title) must infer to the same canonical type
        var inferred = InferCanonical(trimmed);
        return string.Equals(inferred, profile.CanonicalDocumentType, StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>
    /// Resolves a canonical document type from service/category metadata.
    /// </summary>
    public static string InferCanonical(string? rawValue, string? serviceName = null, string? categoryName = null)
    {
        var combined = $"{rawValue ?? string.Empty} {serviceName ?? string.Empty} {categoryName ?? string.Empty}".ToUpperInvariant();

        if (combined.Contains("ADMISSION SLIP", StringComparison.Ordinal) ||
            combined.Contains("EXAMINATION", StringComparison.Ordinal) ||
            combined.Contains("EXAM", StringComparison.Ordinal))
        {
            return AdmissionSlip;
        }

        if (combined.Contains("ACCREDITATION", StringComparison.Ordinal))
        {
            return Accreditation;
        }

        if (combined.Contains("PERMIT", StringComparison.Ordinal) &&
            !combined.Contains("RADIO STATION LICENSE", StringComparison.Ordinal))
        {
            return Permit;
        }

        if (combined.Contains("LICENSE", StringComparison.Ordinal) ||
            combined.Contains("RSL", StringComparison.Ordinal))
        {
            return License;
        }

        if (combined.Contains("CERTIFICATE", StringComparison.Ordinal) ||
            combined.Contains("REGISTRATION", StringComparison.Ordinal) ||
            combined.Contains("EXEMPTION", StringComparison.Ordinal) ||
            combined.Contains("ROC", StringComparison.Ordinal))
        {
            return Certificate;
        }

        return Certificate;
    }

    /// <summary>
    /// Normalizes a requested DocumentType value so canonical values use standard casing,
    /// concise custom values (&lt;= 50 chars) are preserved, and overly long service titles
    /// are collapsed cleanly to their canonical statutory document type.
    /// </summary>
    public static string Normalize(string? rawDocumentType, string? serviceName = null, string? categoryName = null)
    {
        if (string.IsNullOrWhiteSpace(rawDocumentType))
        {
            return InferCanonical(null, serviceName, categoryName);
        }

        var trimmed = rawDocumentType.Trim();

        foreach (var canonical in CanonicalTypes)
        {
            if (string.Equals(trimmed, canonical, StringComparison.OrdinalIgnoreCase))
            {
                return canonical;
            }
        }

        if (trimmed.Length <= ConciseCustomMaxLength)
        {
            return trimmed;
        }

        return InferCanonical(trimmed, serviceName, categoryName);
    }
}
