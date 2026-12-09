using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.Json.Nodes;
using EDGE.Application.Reports.Helpers;
using EDGE.Domain.Entities;

namespace EDGE.Application.Receipts.Helpers;

public enum NgcdsFeeBucket
{
    OtherFees,
    Suf,
    Uplrf,
    Dst
}

public sealed record NgcdsBucketInfo(
    NgcdsFeeBucket Bucket,
    string Key,
    string Label,
    string ShortLabel,
    string BtrClearingAccount,
    string LbpAccountNumber);

/// <summary>
/// Official 4-bucket fee classification and BTr clearing account metadata pursuant to
/// NTC Memorandum Order No. 007-07-2026 (01 July 2026), implementing BTr TC No. 03-2025 (NGCDS).
/// </summary>
public static class NgcdsFeeBucketClassifier
{
    public const string OfficialCheckPayeeName = "National Telecommunications Commission";

    public static readonly IReadOnlyDictionary<NgcdsFeeBucket, NgcdsBucketInfo> Metadata =
        new Dictionary<NgcdsFeeBucket, NgcdsBucketInfo>
        {
            [NgcdsFeeBucket.Suf] = new(
                NgcdsFeeBucket.Suf,
                "SUF",
                "Spectrum Users Fee (SUF)",
                "SUF",
                "BTr-NTC DICT-SAGF",
                "3402-2848-45"),
            [NgcdsFeeBucket.Dst] = new(
                NgcdsFeeBucket.Dst,
                "DST",
                "Documentary Stamp Tax (DST)",
                "DST",
                "BTr-BIR-Doc Stamp",
                "3402-2829-15"),
            [NgcdsFeeBucket.Uplrf] = new(
                NgcdsFeeBucket.Uplrf,
                "UPLRF",
                "UP Legal Research Fund (UPLRF)",
                "UPLRF",
                "BTr-Other than IATF",
                "3402-2844-46"),
            [NgcdsFeeBucket.OtherFees] = new(
                NgcdsFeeBucket.OtherFees,
                "OTHER_FEES",
                "All Other Fees",
                "All Other Fees",
                "BTr-NGAs Fees and Charges",
                "3402-2870-11"),
        };

    public static NgcdsFeeBucket Classify(
        string? feeCode,
        string? description,
        UacsCatalogSnapshot? catalog = null)
    {
        if (catalog != null && catalog.TryResolveAccount(feeCode, description, out var account) && account != null)
        {
            return ParseNgcdsBucket(account.NgcdsBucket, account.IsTax);
        }

        var code = (feeCode ?? string.Empty).Trim().ToUpperInvariant();
        var digits = new string(code.Where(char.IsDigit).ToArray());
        var desc = (description ?? string.Empty).Trim().ToLowerInvariant();

        if (code is "DST" or "DOC_STAMP" or "DOCSTAMP" or "DOC_STAMP_TAX"
            || digits is "40104010" or "20201050" or "40101010"
            || desc.Contains("documentary stamp", StringComparison.Ordinal)
            || ContainsWholeWord(desc, "dst"))
        {
            return NgcdsFeeBucket.Dst;
        }

        if (code == "SUF"
            || code.StartsWith("SUF-", StringComparison.Ordinal)
            || code.StartsWith("SUF_", StringComparison.Ordinal)
            || digits == "40201080"
            || desc.Contains("spectrum user", StringComparison.Ordinal)
            || desc.Contains("spectrum usage", StringComparison.Ordinal)
            || ContainsWholeWord(desc, "suf"))
        {
            return NgcdsFeeBucket.Suf;
        }

        if (code is "UPLRF" or "LRF" or "UP_LRF"
            || desc.Contains("legal research fund", StringComparison.Ordinal)
            || desc.Contains("up legal research", StringComparison.Ordinal)
            || ContainsWholeWord(desc, "uplrf"))
        {
            return NgcdsFeeBucket.Uplrf;
        }

        return NgcdsFeeBucket.OtherFees;
    }

    private static NgcdsFeeBucket ParseNgcdsBucket(string? bucket, bool isTax)
    {
        if (isTax) return NgcdsFeeBucket.Dst;
        return (bucket ?? string.Empty).Trim() switch
        {
            var b when b.Equals("Suf", StringComparison.OrdinalIgnoreCase) => NgcdsFeeBucket.Suf,
            var b when b.Equals("Dst", StringComparison.OrdinalIgnoreCase) => NgcdsFeeBucket.Dst,
            var b when b.Equals("Uplrf", StringComparison.OrdinalIgnoreCase) => NgcdsFeeBucket.Uplrf,
            _ => NgcdsFeeBucket.OtherFees
        };
    }

    public static Dictionary<NgcdsFeeBucket, decimal> ComputeSoaBucketTotals(
        IEnumerable<SoaLineItem>? lineItems,
        UacsCatalogSnapshot? catalog = null)
    {
        var totals = new Dictionary<NgcdsFeeBucket, decimal>();
        if (lineItems == null)
        {
            return totals;
        }

        foreach (var item in lineItems)
        {
            if (item == null || item.Amount <= 0m) continue;
            var bucket = Classify(item.ItemCode, item.Particular, catalog);
            totals.TryGetValue(bucket, out var existing);
            totals[bucket] = Math.Round(existing + item.Amount, 2, MidpointRounding.AwayFromZero);
        }

        return totals;
    }

    /// <summary>
    /// Validates that a Check payment against an SOA containing 2+ NGCDS fee buckets
    /// separates payments/checks per bucket with no reused check numbers (NTC MO 007-07-2026 Sec. 3.1).
    /// Returns null if valid, or a user-facing validation error message if invalid.
    /// </summary>
    public static string? ValidateCheckPaymentSeparation(
        IEnumerable<SoaLineItem>? soaLineItems,
        string? paymentRemarks,
        UacsCatalogSnapshot? catalog = null)
    {
        var bucketTotals = ComputeSoaBucketTotals(soaLineItems, catalog);
        if (bucketTotals.Count < 2)
        {
            return null;
        }

        var itemsNode = ExtractPaymentBreakdownItems(paymentRemarks);
        if (itemsNode == null || itemsNode.Count < 2)
        {
            var bucketLabels = string.Join(", ", bucketTotals.Keys.Select(k => Metadata[k].ShortLabel));
            return $"Per NTC MO No. 007-07-2026 (Sec. 3.1), check payments must be separated per fee category ({bucketLabels}). Please submit separate checks or pay DST separately.";
        }

        var seenCheckNumbers = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        int checkCount = 0;
        decimal maxSingleBucket = bucketTotals.Values.Max();
        decimal maxSubmittedCheckAmount = 0m;

        foreach (var entry in itemsNode)
        {
            if (entry is not JsonObject obj) continue;
            var mode = obj["mode"]?.GetValue<string>()?.Trim();
            if (string.Equals(mode, "Check", StringComparison.OrdinalIgnoreCase))
            {
                checkCount++;
                var checkAmt = obj["amount"]?.GetValue<decimal>() ?? 0m;
                if (checkAmt > maxSubmittedCheckAmount)
                {
                    maxSubmittedCheckAmount = checkAmt;
                }

                var checkNum = obj["checkNumber"]?.GetValue<string>()?.Trim();
                if (!string.IsNullOrWhiteSpace(checkNum))
                {
                    if (!seenCheckNumbers.Add(checkNum))
                    {
                        return $"Per NTC MO No. 007-07-2026 (Sec. 3.1), separate checks are required per fee category. Check #{checkNum} cannot be reused for multiple fee types.";
                    }
                }
            }
        }

        // If client paid via check(s) only, ensure at least one separate check per bucket
        bool allItemsAreCheck = checkCount == itemsNode.Count;
        if (allItemsAreCheck && checkCount < bucketTotals.Count)
        {
            return $"Per NTC MO No. 007-07-2026 (Sec. 3.1), this Order of Payment has {bucketTotals.Count} fee categories requiring {bucketTotals.Count} separate checks or separate payment modes.";
        }

        // No individual check may exceed the largest single fee bucket
        // (i.e. a check cannot lump multiple fee categories like All Other Fees + SUF together).
        if (checkCount > 0 && maxSubmittedCheckAmount > maxSingleBucket + 0.01m)
        {
            return $"Per NTC MO No. 007-07-2026 (Sec. 3.1), a single check (PHP {maxSubmittedCheckAmount:N2}) cannot combine multiple fee categories. Issue separate checks per fee category or pay the remaining fees in Cash.";
        }

        return null;
    }

    /// <summary>
    /// Extracts a concise multi-check display string from serialized [PAYMENT_BREAKDOWN:...] remarks
    /// for Official Receipt printing under NTC MO 007-07-2026 Sec. 4 (1 OR per OP).
    /// </summary>
    public static string? TryFormatCheckSummaryFromRemarks(string? remarks)
    {
        var itemsNode = ExtractPaymentBreakdownItems(remarks);
        if (itemsNode == null || itemsNode.Count == 0)
        {
            return null;
        }

        var parts = new List<string>();
        foreach (var entry in itemsNode)
        {
            if (entry is not JsonObject obj) continue;
            var mode = obj["mode"]?.GetValue<string>()?.Trim();
            if (!string.Equals(mode, "Check", StringComparison.OrdinalIgnoreCase)) continue;

            var bank = obj["checkBank"]?.GetValue<string>()?.Trim();
            var number = obj["checkNumber"]?.GetValue<string>()?.Trim();
            var bucketLabel = obj["bucketLabel"]?.GetValue<string>()?.Trim();

            if (string.IsNullOrWhiteSpace(number) && string.IsNullOrWhiteSpace(bank)) continue;

            var baseText = !string.IsNullOrWhiteSpace(bank) && !string.IsNullOrWhiteSpace(number)
                ? $"{bank} #{number}"
                : (!string.IsNullOrWhiteSpace(number) ? $"#{number}" : bank!);

            parts.Add(!string.IsNullOrWhiteSpace(bucketLabel) ? $"{baseText} ({bucketLabel})" : baseText);
        }

        return parts.Count > 1 ? string.Join("; ", parts) : null;
    }

    public static JsonArray? ExtractPaymentBreakdownItems(string? remarks)
    {
        if (string.IsNullOrWhiteSpace(remarks)) return null;

        const string tagStart = "[PAYMENT_BREAKDOWN:";
        var startIdx = remarks.IndexOf(tagStart, StringComparison.Ordinal);
        if (startIdx < 0) return null;

        var jsonStart = startIdx + tagStart.Length;
        const string explicitEnd = ":END_PAYMENT_BREAKDOWN]";
        var explicitEndIdx = remarks.IndexOf(explicitEnd, jsonStart, StringComparison.Ordinal);

        string? json = null;
        if (explicitEndIdx >= 0)
        {
            json = remarks.Substring(jsonStart, explicitEndIdx - jsonStart).Trim();
        }
        else
        {
            int braceCount = 0;
            bool started = false;
            for (int i = jsonStart; i < remarks.Length; i++)
            {
                if (remarks[i] == '{')
                {
                    braceCount++;
                    started = true;
                }
                else if (remarks[i] == '}')
                {
                    braceCount--;
                    if (started && braceCount == 0)
                    {
                        json = remarks.Substring(jsonStart, i - jsonStart + 1).Trim();
                        break;
                    }
                }
            }
        }

        if (string.IsNullOrWhiteSpace(json)) return null;

        try
        {
            var node = JsonNode.Parse(json);
            return node?["items"]?.AsArray();
        }
        catch
        {
            return null;
        }
    }

    private static bool ContainsWholeWord(string text, string word)
    {
        int idx = text.IndexOf(word, StringComparison.Ordinal);
        while (idx >= 0)
        {
            bool leftOk = idx == 0 || !char.IsLetterOrDigit(text[idx - 1]);
            int end = idx + word.Length;
            bool rightOk = end >= text.Length || !char.IsLetterOrDigit(text[end]);
            if (leftOk && rightOk)
            {
                return true;
            }
            idx = text.IndexOf(word, idx + 1, StringComparison.Ordinal);
        }
        return false;
    }
}
