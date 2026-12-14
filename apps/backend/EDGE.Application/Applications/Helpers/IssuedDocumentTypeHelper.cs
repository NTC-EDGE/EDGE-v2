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
