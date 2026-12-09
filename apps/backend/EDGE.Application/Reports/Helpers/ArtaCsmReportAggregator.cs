using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.Json;
using EDGE.Application.Applications.Dtos;
using EDGE.Application.Reports.DTOs;
using EDGE.Domain.Entities;

namespace EDGE.Application.Reports.Helpers;

/// <summary>
/// Aggregates EDGE Feedback records into the official ARTA Client Satisfaction Measurement (CSM)
/// External Services summary structure matching template-csm-arta-form.xlsx.
/// </summary>
public static class ArtaCsmReportAggregator
{
    public const string ScopeAll = "all";
    public const string ScopeCsmOnly = "csm-only";
    public const string ScopeOnline = "online";
    public const string ScopeWalkIn = "walk-in";

    private const string DefaultAutoMessagePrefix = "Client completed NTC / ARTA CSM Pre-Release Survey";

    private static readonly (string Code, string Label, string JsonKey)[] SqdDefinitions =
    {
        ("SQD1", "1. Responsiveness", "sqd1"),
        ("SQD2", "2. Reliability", "sqd2"),
        ("SQD3", "3. Access and Facilities", "sqd3"),
        ("SQD4", "4. Communication", "sqd4"),
        ("SQD5", "5. Costs", "sqd5"),
        ("SQD6", "6. Integrity", "sqd6"),
        ("SQD7", "7. Assurance", "sqd7"),
        ("SQD8", "8. Outcome", "sqd8"),
    };

    private sealed class MutableSqdCounters
    {
        public int StronglyAgree;
        public int Agree;
        public int Neither;
        public int Disagree;
        public int StronglyDisagree;
        public int NotApplicable;

        public void Record(int? score, bool isNa)
        {
            if (isNa)
            {
                NotApplicable++;
                return;
            }
            switch (score)
            {
                case 5: StronglyAgree++; break;
                case 4: Agree++; break;
                case 3: Neither++; break;
                case 2: Disagree++; break;
                case 1: StronglyDisagree++; break;
                default: NotApplicable++; break;
            }
        }

        public ArtaCsmSqdRow ToRow(string code, string label) => new()
        {
            Code = code,
            Label = label,
            StronglyAgree = StronglyAgree,
            Agree = Agree,
            Neither = Neither,
            Disagree = Disagree,
            StronglyDisagree = StronglyDisagree,
            NotApplicable = NotApplicable
        };
    }

    private sealed class ParsedSurvey
    {
        public string? ClientType { get; init; }
        public string? Sex { get; init; }
        public int? Age { get; init; }
        public int? Cc1 { get; init; }
        public int? Cc2 { get; init; }
        public int? Cc3 { get; init; }
        public int? Sqd0 { get; init; }
        public Dictionary<string, (int? Score, bool IsNa)> Sqds { get; init; } = new(StringComparer.OrdinalIgnoreCase);
        public string? Channel { get; init; }
    }

    public static string ResolveScopeLabel(string? scopeFilter)
    {
        var normalized = (scopeFilter ?? ScopeAll).Trim().ToLowerInvariant();
        return normalized switch
        {
            ScopeCsmOnly => "Pre-Release CSM Surveys Only",
            ScopeOnline => "Online Channel Only",
            ScopeWalkIn => "Walk-In Channel Only",
            _ => "All Client Feedback"
        };
    }

    public static ArtaCsmReportData Aggregate(
        IReadOnlyList<EDGE.Domain.Entities.Feedback> feedbackItems,
        IReadOnlyDictionary<Guid, ApplicationSummaryDto>? applicationsById = null,
        string? scopeFilter = null)
    {
        string normalizedScope = (scopeFilter ?? ScopeAll).Trim().ToLowerInvariant();

        var ageCounts = new int[6]; // <=19, 20-34, 35-49, 50-64, >=65, Did not specify
        var sexCounts = new int[3]; // Male, Female, Did not specify
        var customerTypeCounts = new int[4]; // Citizen, Business, Government, Did not specify

        var cc1Counts = new int[5]; // 1, 2, 3, 4, 5 (No response)
        var cc2Counts = new int[5]; // 1, 2, 3, 4, 5 (N/A)
        var cc3Counts = new int[4]; // 1, 2, 3, 4 (N/A)

        var sqd0Counters = new MutableSqdCounters();
        var sqdDimCounters = SqdDefinitions.Select(_ => new MutableSqdCounters()).ToArray();

        // Service tally: key -> (frequency, positiveSqdCount, validSqdCount, fallbackSqd0Pos, fallbackSqd0Valid)
        var serviceFreq = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        var servicePositive = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        var serviceValid = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        var serviceSqd0Positive = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        var serviceSqd0Valid = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);

        foreach (var svc in NtcCharterServiceMapper.OfficialExternalServices)
        {
            serviceFreq[svc.Key] = 0;
            servicePositive[svc.Key] = 0;
            serviceValid[svc.Key] = 0;
            serviceSqd0Positive[svc.Key] = 0;
            serviceSqd0Valid[svc.Key] = 0;
        }
        serviceFreq[NtcCharterServiceMapper.FallbackServiceKey] = 0;
        servicePositive[NtcCharterServiceMapper.FallbackServiceKey] = 0;
        serviceValid[NtcCharterServiceMapper.FallbackServiceKey] = 0;
        serviceSqd0Positive[NtcCharterServiceMapper.FallbackServiceKey] = 0;
        serviceSqd0Valid[NtcCharterServiceMapper.FallbackServiceKey] = 0;

        var comments = new List<ArtaCsmCommentRow>();
        int totalRespondents = 0;
        int structuredCount = 0;

        foreach (var fb in feedbackItems.OrderByDescending(f => f.CreatedAt))
        {
            var parsed = TryParseSurvey(fb.SurveyRatingsJson);
            bool hasStructuredSurvey = parsed != null;

            // Scope filter
            if (normalizedScope == ScopeCsmOnly && !hasStructuredSurvey &&
                !string.Equals(fb.FeedbackContext, "PreRelease", StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            if (normalizedScope == ScopeOnline &&
                !string.Equals(parsed?.Channel, "Online", StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            if (normalizedScope == ScopeWalkIn &&
                !string.Equals(parsed?.Channel, "WalkIn", StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            totalRespondents++;
            if (hasStructuredSurvey) structuredCount++;

            // 1. Demographics — Age
            if (parsed?.Age is int age && age >= 1 && age <= 120)
            {
                if (age <= 19) ageCounts[0]++;
                else if (age <= 34) ageCounts[1]++;
                else if (age <= 49) ageCounts[2]++;
                else if (age <= 64) ageCounts[3]++;
                else ageCounts[4]++;
            }
            else
            {
                ageCounts[5]++;
            }

            // 1. Demographics — Sex
            if (string.Equals(parsed?.Sex, "Male", StringComparison.OrdinalIgnoreCase))
                sexCounts[0]++;
            else if (string.Equals(parsed?.Sex, "Female", StringComparison.OrdinalIgnoreCase))
                sexCounts[1]++;
            else
                sexCounts[2]++;

            // 1. Demographics — Customer Type
            if (string.Equals(parsed?.ClientType, "Citizen", StringComparison.OrdinalIgnoreCase))
                customerTypeCounts[0]++;
            else if (string.Equals(parsed?.ClientType, "Business", StringComparison.OrdinalIgnoreCase))
                customerTypeCounts[1]++;
            else if (string.Equals(parsed?.ClientType, "Government", StringComparison.OrdinalIgnoreCase))
                customerTypeCounts[2]++;
            else
                customerTypeCounts[3]++;

            // 2. Service Mapping
            ApplicationSummaryDto? linkedApp = null;
            if (applicationsById != null && fb.ApplicationId.HasValue)
            {
                applicationsById.TryGetValue(fb.ApplicationId.Value, out linkedApp);
            }

            var resolvedService = NtcCharterServiceMapper.Resolve(
                !string.IsNullOrWhiteSpace(fb.ServiceName) ? fb.ServiceName : linkedApp?.ServiceName,
                linkedApp?.ServiceVariantName,
                linkedApp?.ServiceCategory,
                linkedApp?.ServiceVariantType);

            serviceFreq[resolvedService.Key]++;

            // 3. Citizen's Charter Answers
            if (parsed?.Cc1 is int cc1 && cc1 >= 1 && cc1 <= 4)
                cc1Counts[cc1 - 1]++;
            else
                cc1Counts[4]++; // 5. No response

            if (parsed?.Cc2 is int cc2 && cc2 >= 1 && cc2 <= 5)
                cc2Counts[cc2 - 1]++;
            else
                cc2Counts[4]++; // 5. N/A

            if (parsed?.Cc3 is int cc3 && cc3 >= 1 && cc3 <= 4)
                cc3Counts[cc3 - 1]++;
            else
                cc3Counts[3]++; // 4. N/A

            // 4. SQD0 & SQD1–SQD8
            int effectiveSqd0 = parsed?.Sqd0 is int s0 && s0 >= 1 && s0 <= 5
                ? s0
                : Math.Clamp(fb.Rating, 1, 5);
            sqd0Counters.Record(effectiveSqd0, isNa: false);
            serviceSqd0Valid[resolvedService.Key]++;
            if (effectiveSqd0 >= 4) serviceSqd0Positive[resolvedService.Key]++;

            for (int i = 0; i < SqdDefinitions.Length; i++)
            {
                var def = SqdDefinitions[i];
                if (parsed != null && parsed.Sqds.TryGetValue(def.JsonKey, out var entry))
                {
                    sqdDimCounters[i].Record(entry.Score, entry.IsNa);
                    if (!entry.IsNa && entry.Score is int score && score >= 1 && score <= 5)
                    {
                        serviceValid[resolvedService.Key]++;
                        if (score >= 4) servicePositive[resolvedService.Key]++;
                    }
                }
                else
                {
                    // Legacy general feedback without SQD1–8 counts as N/A on SQD1–8
                    sqdDimCounters[i].Record(null, isNa: true);
                }
            }

            // 6. Comments & Suggestions (exclude auto-generated boilerplate)
            string trimmedMsg = (fb.Message ?? string.Empty).Trim();
            if (!string.IsNullOrWhiteSpace(trimmedMsg) &&
                !trimmedMsg.StartsWith(DefaultAutoMessagePrefix, StringComparison.OrdinalIgnoreCase))
            {
                string clientLabel = fb.IsAnonymous || string.IsNullOrWhiteSpace(fb.SenderName)
                    ? "Anonymous"
                    : fb.SenderName.Trim();
                string channelLabel = string.Equals(parsed?.Channel, "WalkIn", StringComparison.OrdinalIgnoreCase)
                    ? "Walk-In"
                    : (string.Equals(parsed?.Channel, "Online", StringComparison.OrdinalIgnoreCase) ? "Online" : fb.FeedbackContext);

                comments.Add(new ArtaCsmCommentRow(
                    CreatedAt: fb.CreatedAt,
                    ServiceLabel: !string.IsNullOrWhiteSpace(fb.ServiceName) ? fb.ServiceName.Trim() : resolvedService.Label,
                    ClientLabel: clientLabel,
                    Channel: channelLabel,
                    Rating: effectiveSqd0,
                    Comment: trimmedMsg));
            }
        }

        // Build Demographic tables
        var ageBreakdown = new[]
        {
            BuildCountRow("1. 19 or lower", ageCounts[0], totalRespondents),
            BuildCountRow("2. 20-34", ageCounts[1], totalRespondents),
            BuildCountRow("3. 35-49", ageCounts[2], totalRespondents),
            BuildCountRow("4. 50-64", ageCounts[3], totalRespondents),
            BuildCountRow("5. 65 or higher", ageCounts[4], totalRespondents),
            BuildCountRow("6. Did not specify", ageCounts[5], totalRespondents),
        };

        var sexBreakdown = new[]
        {
            BuildCountRow("1. Male", sexCounts[0], totalRespondents),
            BuildCountRow("2. Female", sexCounts[1], totalRespondents),
            BuildCountRow("3. Did not specify", sexCounts[2], totalRespondents),
        };

        var customerTypeBreakdown = new[]
        {
            BuildCountRow("Citizen", customerTypeCounts[0], totalRespondents),
            BuildCountRow("Business", customerTypeCounts[1], totalRespondents),
            BuildCountRow("Government", customerTypeCounts[2], totalRespondents),
            BuildCountRow("Did not specify", customerTypeCounts[3], totalRespondents),
        };

        // Build External Services list (24 official rows + optional fallback row if > 0)
        int totalServiceFreq = serviceFreq.Values.Sum();
        var externalServices = new List<ArtaCsmServiceRow>();

        foreach (var svc in NtcCharterServiceMapper.OfficialExternalServices)
        {
            int freq = serviceFreq[svc.Key];
            double? pct = totalServiceFreq > 0 && freq > 0
                ? Math.Round((freq / (double)totalServiceFreq) * 100.0, 2)
                : null;
            double? overallRating = ComputeServiceOverallRating(
                servicePositive[svc.Key],
                serviceValid[svc.Key],
                serviceSqd0Positive[svc.Key],
                serviceSqd0Valid[svc.Key]);

            externalServices.Add(new ArtaCsmServiceRow(
                Index: svc.Index,
                ServiceKey: svc.Key,
                ServiceLabel: svc.Label,
                Frequency: freq,
                Percentage: pct,
                OverallRatingPercent: overallRating,
                IsFallbackRow: false));
        }

        int fallbackFreq = serviceFreq[NtcCharterServiceMapper.FallbackServiceKey];
        if (fallbackFreq > 0)
        {
            double? fallbackPct = totalServiceFreq > 0
                ? Math.Round((fallbackFreq / (double)totalServiceFreq) * 100.0, 2)
                : null;
            double? fallbackRating = ComputeServiceOverallRating(
                servicePositive[NtcCharterServiceMapper.FallbackServiceKey],
                serviceValid[NtcCharterServiceMapper.FallbackServiceKey],
                serviceSqd0Positive[NtcCharterServiceMapper.FallbackServiceKey],
                serviceSqd0Valid[NtcCharterServiceMapper.FallbackServiceKey]);

            externalServices.Add(new ArtaCsmServiceRow(
                Index: 25,
                ServiceKey: NtcCharterServiceMapper.FallbackServiceKey,
                ServiceLabel: NtcCharterServiceMapper.FallbackServiceLabel,
                Frequency: fallbackFreq,
                Percentage: fallbackPct,
                OverallRatingPercent: fallbackRating,
                IsFallbackRow: true));
        }

        // Build CC tables
        int cc1Total = cc1Counts.Sum();
        var cc1Rows = new[]
        {
            BuildCountRow("1. I know what a CC is and I saw this office's CC.", cc1Counts[0], cc1Total),
            BuildCountRow("2. I know what a CC is but I did not see this office's CC.", cc1Counts[1], cc1Total),
            BuildCountRow("3. I learned of the CC only when I saw this office's CC.", cc1Counts[2], cc1Total),
            BuildCountRow("4. I do not know what a CC is and I did not see this office's CC.", cc1Counts[3], cc1Total),
            BuildCountRow("5. No response", cc1Counts[4], cc1Total),
        };

        int cc2Total = cc2Counts.Sum();
        var cc2Rows = new[]
        {
            BuildCountRow("1. Easy to see", cc2Counts[0], cc2Total),
            BuildCountRow("2. Somewhat easy to see", cc2Counts[1], cc2Total),
            BuildCountRow("3. Difficult to see", cc2Counts[2], cc2Total),
            BuildCountRow("4. Not visible at all", cc2Counts[3], cc2Total),
            BuildCountRow("5. N/A", cc2Counts[4], cc2Total),
        };

        int cc3Total = cc3Counts.Sum();
        var cc3Rows = new[]
        {
            BuildCountRow("1. Helped very much", cc3Counts[0], cc3Total),
            BuildCountRow("2. Somewhat helped", cc3Counts[1], cc3Total),
            BuildCountRow("3. Did not help", cc3Counts[2], cc3Total),
            BuildCountRow("4. N/A", cc3Counts[3], cc3Total),
        };

        // Build SQD rows + Overall row (sum of SQD1–SQD8 matching template Row 70)
        var sqd0Row = sqd0Counters.ToRow("SQD0", "SQD0 (Overall Satisfaction)");
        var sqdDimRows = new List<ArtaCsmSqdRow>(SqdDefinitions.Length);
        int sumSa = 0, sumA = 0, sumN = 0, sumD = 0, sumSd = 0, sumNa = 0;

        for (int i = 0; i < SqdDefinitions.Length; i++)
        {
            var row = sqdDimCounters[i].ToRow(SqdDefinitions[i].Code, SqdDefinitions[i].Label);
            sqdDimRows.Add(row);
            sumSa += row.StronglyAgree;
            sumA += row.Agree;
            sumN += row.Neither;
            sumD += row.Disagree;
            sumSd += row.StronglyDisagree;
            sumNa += row.NotApplicable;
        }

        var sqdOverallRow = new ArtaCsmSqdRow
        {
            Code = "OVERALL",
            Label = "Overall",
            StronglyAgree = sumSa,
            Agree = sumA,
            Neither = sumN,
            Disagree = sumD,
            StronglyDisagree = sumSd,
            NotApplicable = sumNa
        };

        return new ArtaCsmReportData
        {
            TypeOfService = "External",
            ScopeLabel = ResolveScopeLabel(scopeFilter),
            TotalRespondents = totalRespondents,
            StructuredSurveyCount = structuredCount,
            AgeBreakdown = ageBreakdown,
            SexBreakdown = sexBreakdown,
            CustomerTypeBreakdown = customerTypeBreakdown,
            ExternalServices = externalServices,
            Cc1Answers = cc1Rows,
            Cc2Answers = cc2Rows,
            Cc3Answers = cc3Rows,
            Sqd0 = sqd0Row,
            SqdDimensions = sqdDimRows,
            SqdOverall = sqdOverallRow,
            Comments = comments
        };
    }

    private static ArtaCsmCountRow BuildCountRow(string label, int count, int total)
    {
        double? pct = total > 0 && count > 0
            ? Math.Round((count / (double)total) * 100.0, 2)
            : null;
        return new ArtaCsmCountRow(label, count, pct);
    }

    private static double? ComputeServiceOverallRating(int sqdPos, int sqdValid, int sqd0Pos, int sqd0Valid)
    {
        if (sqdValid > 0)
            return Math.Round((sqdPos / (double)sqdValid) * 100.0, 2);
        if (sqd0Valid > 0)
            return Math.Round((sqd0Pos / (double)sqd0Valid) * 100.0, 2);
        return null;
    }

    private static ParsedSurvey? TryParseSurvey(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return null;

        try
        {
            using var doc = JsonDocument.Parse(json);
            if (doc.RootElement.ValueKind != JsonValueKind.Object) return null;
            var root = doc.RootElement;

            var sqds = new Dictionary<string, (int? Score, bool IsNa)>(StringComparer.OrdinalIgnoreCase);
            foreach (var def in SqdDefinitions)
            {
                if (TryGetPropertyCaseInsensitive(root, def.JsonKey, out var prop))
                {
                    sqds[def.JsonKey] = ParseLikertValue(prop);
                }
            }

            int? parsedAge = null;
            if (TryGetPropertyCaseInsensitive(root, "age", out var ageProp))
            {
                if (ageProp.ValueKind == JsonValueKind.Number && ageProp.TryGetInt32(out var ageNum))
                {
                    parsedAge = ageNum;
                }
                else if (ageProp.ValueKind == JsonValueKind.String &&
                         int.TryParse(ageProp.GetString()?.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out var ageStrNum))
                {
                    parsedAge = ageStrNum;
                }
            }

            return new ParsedSurvey
            {
                ClientType = TryReadString(root, "clientType"),
                Sex = TryReadString(root, "sex"),
                Age = parsedAge,
                Cc1 = TryReadInt(root, "cc1"),
                Cc2 = TryReadInt(root, "cc2"),
                Cc3 = TryReadInt(root, "cc3"),
                Sqd0 = TryReadInt(root, "sqd0"),
                Sqds = sqds,
                Channel = TryReadString(root, "channel")
            };
        }
        catch
        {
            return null;
        }
    }

    private static bool TryGetPropertyCaseInsensitive(JsonElement obj, string name, out JsonElement value)
    {
        if (obj.TryGetProperty(name, out value)) return true;
        foreach (var prop in obj.EnumerateObject())
        {
            if (string.Equals(prop.Name, name, StringComparison.OrdinalIgnoreCase))
            {
                value = prop.Value;
                return true;
            }
        }
        value = default;
        return false;
    }

    private static string? TryReadString(JsonElement obj, string name)
    {
        if (!TryGetPropertyCaseInsensitive(obj, name, out var prop)) return null;
        return prop.ValueKind == JsonValueKind.String ? prop.GetString()?.Trim() : null;
    }

    private static int? TryReadInt(JsonElement obj, string name)
    {
        if (!TryGetPropertyCaseInsensitive(obj, name, out var prop)) return null;
        if (prop.ValueKind == JsonValueKind.Number && prop.TryGetInt32(out var n)) return n;
        if (prop.ValueKind == JsonValueKind.String &&
            int.TryParse(prop.GetString()?.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out var parsed))
        {
            return parsed;
        }
        return null;
    }

    private static (int? Score, bool IsNa) ParseLikertValue(JsonElement prop)
    {
        if (prop.ValueKind == JsonValueKind.Number && prop.TryGetInt32(out var n) && n >= 1 && n <= 5)
        {
            return (n, false);
        }
        if (prop.ValueKind == JsonValueKind.String)
        {
            string s = (prop.GetString() ?? string.Empty).Trim();
            if (string.Equals(s, "NA", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(s, "N/A", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(s, "Not Applicable", StringComparison.OrdinalIgnoreCase))
            {
                return (null, true);
            }
            if (int.TryParse(s, NumberStyles.Integer, CultureInfo.InvariantCulture, out var parsed) && parsed >= 1 && parsed <= 5)
            {
                return (parsed, false);
            }
        }
        return (null, true);
    }
}
