using System;
using System.Collections.Generic;

namespace EDGE.Application.Reports.Helpers;

public sealed record NtcCharterExternalService(
    int Index,
    string Key,
    string Label);

/// <summary>
/// Maps EDGE service names / application metadata onto the 22 official NTC Citizen's Charter
/// External Services plus Order of Payment and Official Receipt from the ARTA CSM template.
/// </summary>
public static class NtcCharterServiceMapper
{
    public const string FallbackServiceKey = "OTHER_EXTERNAL";
    public const string FallbackServiceLabel = "Other External Services";

    public static readonly IReadOnlyList<NtcCharterExternalService> OfficialExternalServices = new[]
    {
        new NtcCharterExternalService(1, "EXT_01", "External Service 1 (Issuance/Release of Admission Slip for Radio operator Examination)"),
        new NtcCharterExternalService(2, "EXT_02", "External Service 2 (Issuance of ROC excluding Amateur ROC)"),
        new NtcCharterExternalService(3, "EXT_03", "External Service 3 (Issuance of Certificates, Permits and Licenses in the Amateur Service)"),
        new NtcCharterExternalService(4, "EXT_04", "External Service 4 (Issuance of Aeronautical Station License/ Permit to Possess (for Storage))"),
        new NtcCharterExternalService(5, "EXT_05", "External Service 5 (Issuance of Permit and Ship Station License)"),
        new NtcCharterExternalService(6, "EXT_06", "External Service 6 (Issuance of Permit and Public Coastal Station License (New/Modification) in the Maritime Service)"),
        new NtcCharterExternalService(7, "EXT_07", "External Service 7 (Issuance of Public Coastal Station License (Renewal))"),
        new NtcCharterExternalService(8, "EXT_08", "External Service 8 (Issuance of RSL (Renewal) and Permit to Possess (for Storage))"),
        new NtcCharterExternalService(9, "EXT_09", "External Service 9 (Issuance of Permit to Purchase/Possess for Government and Private Radio Stations in the Fixed and LMS)"),
        new NtcCharterExternalService(10, "EXT_10", "External Service 10 (Issuance of Construction Permit and RSL for Government and Private Radio Stations in the Fixed and LMS)"),
        new NtcCharterExternalService(11, "EXT_11", "External Service 11 (Issuance of RSL (Renewal) for Government and Private Radio Stations in the Fixed and LMS)"),
        new NtcCharterExternalService(12, "EXT_12", "External Service 12 (Issuance of Permit to Possess for Storage for Government and Private Radio Stations in the Fixed and LMS)"),
        new NtcCharterExternalService(13, "EXT_13", "External Service 13 (Issuance of Temporary Permit to Demonstrate and Propagate for Government and PRS in the Fixed and LMS)"),
        new NtcCharterExternalService(14, "EXT_14", "External Service 14 (Issuance of Permit to Transport/Sell/Transfer)"),
        new NtcCharterExternalService(15, "EXT_15", "External Service 15 (Issuance of Permit for RCE/CPE/MPDP/MPRRP/MPSCP)"),
        new NtcCharterExternalService(16, "EXT_16", "External Service 16 (Issuance of Certificate of Registration)"),
        new NtcCharterExternalService(17, "EXT_17", "External Service 17 (Issuance of TVRO Registration Certificate (Commercial) and TVRO Station License for CATV System)"),
        new NtcCharterExternalService(18, "EXT_18", "External Service 18 (Issuance of TVRO Registration Certificate (Non-Commercial))"),
        new NtcCharterExternalService(19, "EXT_19", "External Service 19 (Issuance of Certificate of Registration as a Value-Added Service (VAS) Provider (Renewal))"),
        new NtcCharterExternalService(20, "EXT_20", "External Service 20 (Issuance of Permit to Import/CPE)"),
        new NtcCharterExternalService(21, "EXT_21", "External Service 21 (Issuance of Certificates)"),
        new NtcCharterExternalService(22, "EXT_22", "External Service 22 (Handling of Requests/Complaints)"),
        new NtcCharterExternalService(23, "EXT_23", "Order of Payment"),
        new NtcCharterExternalService(24, "EXT_24", "Official Receipt"),
    };

    public static NtcCharterExternalService Resolve(
        string? serviceName,
        string? serviceVariantName = null,
        string? serviceCategory = null,
        string? applicationType = null)
    {
        string raw = $"{serviceName ?? string.Empty} {serviceVariantName ?? string.Empty} {serviceCategory ?? string.Empty} {applicationType ?? string.Empty}".Trim();
        if (string.IsNullOrWhiteSpace(raw))
        {
            return new NtcCharterExternalService(25, FallbackServiceKey, FallbackServiceLabel);
        }

        string s = raw.ToLowerInvariant();
        bool isRenewal = s.Contains("renewal") || s.Contains("renew");
        bool isStorage = s.Contains("storage");

        // Direct match if service label already starts with "External Service N"
        for (int i = 0; i < OfficialExternalServices.Count; i++)
        {
            var svc = OfficialExternalServices[i];
            if (s.Contains(svc.Label.ToLowerInvariant()))
            {
                return svc;
            }
            if (i < 22 && (s.Contains($"external service {i + 1} ") || s.Contains($"external service {i + 1}(") || s.EndsWith($"external service {i + 1}")))
            {
                return svc;
            }
        }

        // Order of Payment / Official Receipt
        if (s.Contains("order of payment"))
            return OfficialExternalServices[22];
        if (s.Contains("official receipt"))
            return OfficialExternalServices[23];

        // 1. Radio Operator Examination / Admission Slip
        if (s.Contains("admission slip") || s.Contains("examination") || s.Contains("exam") || s.Contains("roce") || s.Contains("1-01"))
            return OfficialExternalServices[0];

        // 22. Requests / Complaints
        if (s.Contains("complaint") || s.Contains("request") && (s.Contains("handling") || s.Contains("blocking") || s.Contains("text scam") || s.Contains("consumer")))
            return OfficialExternalServices[21];

        // 3. Amateur Service (Certificates, Permits, Licenses)
        if (s.Contains("amateur") || s.Contains("atroc") || s.Contains("arsl") || s.Contains("ama"))
            return OfficialExternalServices[2];

        // 4. Aeronautical Service
        if (s.Contains("aeronautical") || s.Contains("aircraft") || s.Contains("aero") || s.Contains("asl") || s.Contains("fasl"))
            return OfficialExternalServices[3];

        // 5. Ship Station / Maritime Ship
        if (s.Contains("ship station") || s.Contains("ship-earth") || s.Contains("cargo ship") || s.Contains("ferrying"))
            return OfficialExternalServices[4];

        // 6 & 7. Public Coastal Station License
        if (s.Contains("coastal"))
            return isRenewal ? OfficialExternalServices[6] : OfficialExternalServices[5];

        // 17 & 18. TVRO / CATV
        if (s.Contains("tvro") || s.Contains("catv"))
            return s.Contains("non-commercial") || s.Contains("non commercial") ? OfficialExternalServices[17] : OfficialExternalServices[16];

        // 19. VAS Provider
        if (s.Contains("value-added") || s.Contains("value added") || s.Contains("vas"))
            return OfficialExternalServices[18];

        // 20. Permit to Import / CPE Import
        if (s.Contains("import"))
            return OfficialExternalServices[19];

        // 14. Permit to Transport / Sell / Transfer
        if (s.Contains("transport") || s.Contains("sell") || s.Contains("transfer"))
            return OfficialExternalServices[13];

        // 13. Temporary Permit to Demonstrate and Propagate
        if (s.Contains("demonstrate") || s.Contains("propagate") || s.Contains("temporary permit"))
            return OfficialExternalServices[12];

        // 15. RCE / CPE / MPDP / MPRRP / MPSCP / Dealer / Reseller / Service Center
        if (s.Contains("rce") || s.Contains("cpe") || s.Contains("mpdp") || s.Contains("mprrp") || s.Contains("mpscp") ||
            s.Contains("dealer") || s.Contains("reseller") || s.Contains("service center") || s.Contains("accredit"))
            return OfficialExternalServices[14];

        // 2. ROC excluding Amateur ROC (Commercial / Restricted ROC: 1RTG, 2RTG, 1PHN, RROC, GOC, SROP)
        if (s.Contains("roc") || s.Contains("radio operator") || s.Contains("1rtg") || s.Contains("2rtg") || s.Contains("1phn") || s.Contains("srop") || s.Contains("goc"))
            return OfficialExternalServices[1];

        // 8, 9, 10, 11, 12. Fixed & LMS / RSL / Construction Permit / Purchase / Possess / Storage
        if (s.Contains("fixed") || s.Contains("lms") || s.Contains("land mobile") || s.Contains("rsl") || s.Contains("radio station license") ||
            s.Contains("purchase") || s.Contains("possess") || s.Contains("construction permit"))
        {
            if (isRenewal && isStorage)
                return OfficialExternalServices[7];
            if (isStorage)
                return OfficialExternalServices[11];
            if (isRenewal)
                return OfficialExternalServices[10];
            if (s.Contains("construction permit"))
                return OfficialExternalServices[9];
            if (s.Contains("purchase") || s.Contains("possess"))
                return OfficialExternalServices[8];
            return OfficialExternalServices[9];
        }

        // 16. Certificate of Registration
        if (s.Contains("certificate of registration") || s.Contains("registration") || s.Contains("cor"))
            return OfficialExternalServices[15];

        // 21. Issuance of Certificates (General / Duplicate / Authentication)
        if (s.Contains("certificate") || s.Contains("certification") || s.Contains("authentication") || s.Contains("duplicate"))
            return OfficialExternalServices[20];

        return new NtcCharterExternalService(25, FallbackServiceKey, FallbackServiceLabel);
    }
}
