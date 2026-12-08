using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;

namespace EDGE.Application.Common.Interfaces;

public enum ReportLogoSlot
{
    LeftSeal,
    AgencySeal
}

public static class ReportLogoSlots
{
    public const string LeftSealKey = "left_seal";
    public const string AgencySealKey = "agency_seal";

    public static bool TryParse(string? rawSlot, out ReportLogoSlot slot)
    {
        if (string.Equals(rawSlot?.Trim(), LeftSealKey, StringComparison.OrdinalIgnoreCase))
        {
            slot = ReportLogoSlot.LeftSeal;
            return true;
        }

        if (string.Equals(rawSlot?.Trim(), AgencySealKey, StringComparison.OrdinalIgnoreCase))
        {
            slot = ReportLogoSlot.AgencySeal;
            return true;
        }

        slot = default;
        return false;
    }

    public static string ToApiKey(ReportLogoSlot slot) => slot switch
    {
        ReportLogoSlot.LeftSeal => LeftSealKey,
        ReportLogoSlot.AgencySeal => AgencySealKey,
        _ => throw new ArgumentOutOfRangeException(nameof(slot), slot, "Unsupported report logo slot.")
    };

    public static string GetDisplayLabel(ReportLogoSlot slot) => slot switch
    {
        ReportLogoSlot.LeftSeal => "Left Header Seal (Government / Campaign Seal)",
        ReportLogoSlot.AgencySeal => "Right Header Seal (NTC Official Agency Logo)",
        _ => "Report Seal"
    };

    public static string GetDescription(ReportLogoSlot slot) => slot switch
    {
        ReportLogoSlot.LeftSeal => "Displayed on the upper-left header of official reports (default: Republic of the Philippines Seal; can be replaced with Bagong Pilipinas or any updated seal).",
        ReportLogoSlot.AgencySeal => "Displayed on the upper-right header of official reports, Order of Payment vouchers, issued document watermarks, and outbound system emails (default: NTC Official Seal).",
        _ => string.Empty
    };
}

public static class ReportLogoConfigKeys
{
    public const string Category = "ReportBranding";

    public const string LeftStorageKey = "REPORT_LOGO_LEFT_STORAGE_KEY";
    public const string LeftVersion = "REPORT_LOGO_LEFT_VERSION";
    public const string LeftFileName = "REPORT_LOGO_LEFT_FILENAME";

    public const string AgencyStorageKey = "REPORT_LOGO_AGENCY_STORAGE_KEY";
    public const string AgencyVersion = "REPORT_LOGO_AGENCY_VERSION";
    public const string AgencyFileName = "REPORT_LOGO_AGENCY_FILENAME";

    public const string ApplyToEmails = "REPORT_LOGO_APPLY_TO_EMAILS";
}

public sealed record ReportLogoAsset(
    ReportLogoSlot Slot,
    string SlotKey,
    byte[] Bytes,
    string ContentType,
    string Version,
    bool IsCustom,
    string FileName,
    DateTime? UpdatedAt);

public sealed record ReportLogoMetadataDto(
    string Slot,
    string Label,
    string Description,
    bool IsCustom,
    string FileName,
    string ContentType,
    string Version,
    DateTime? UpdatedAt,
    string Url);

public sealed record ReportLogosConfigurationDto(
    IReadOnlyList<ReportLogoMetadataDto> Logos,
    bool ApplyToEmails);

public sealed record ReportLogoBundle(
    ReportLogoAsset LeftSeal,
    ReportLogoAsset AgencySeal,
    bool ApplyToEmails);

public interface IReportLogoProvider
{
    Task<ReportLogoBundle> GetLogosAsync(CancellationToken cancellationToken = default);
    ReportLogoBundle GetLogos();
    Task<ReportLogoAsset> GetLogoAssetAsync(ReportLogoSlot slot, CancellationToken cancellationToken = default);
    Task<ReportLogosConfigurationDto> GetConfigurationAsync(CancellationToken cancellationToken = default);
    Task<ReportLogoMetadataDto> SaveCustomLogoAsync(
        ReportLogoSlot slot,
        byte[] fileBytes,
        string fileName,
        string contentType,
        CancellationToken cancellationToken = default);
    Task<ReportLogoMetadataDto> ResetLogoAsync(ReportLogoSlot slot, CancellationToken cancellationToken = default);
    void InvalidateCache();
}
