using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.Json.Nodes;
using EDGE.Application.Reports.Helpers;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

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

public sealed record ReceiptDepositSeparationResult(
    decimal DstTotal,
    decimal DstCash,
    decimal DstCheck,
    decimal OtherTotal,
    decimal OtherCash,
    decimal OtherCheck,
    decimal OtherFeesTotal,
    decimal SufTotal,
    decimal UplrfTotal)
{
    public bool HasDst => DstTotal > 0m;
    public bool HasOtherCollections => OtherTotal > 0m;
    public bool RequiresSeparation => HasDst && HasOtherCollections;
}

/// <summary>
/// Official 4-bucket fee classification and BTr clearing account metadata pursuant to
/// NTC Memorandum Order No. 007-07-2026 (01 July 2026), implementing BTr TC No. 03-2025 (NGCDS).
/// </summary>
public static class NgcdsFeeBucketClassifier
{
    public const string OfficialCheckPayeeName = "National Telecommunications Commission";
    public const string DepositCategoryOtherCollections = "OtherCollections";
    public const string DepositCategoryDst = "Dst";
    public const string DepositCategoryGeneral = "General";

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
        static string? ReadJsonString(JsonObject obj, string key)
        {
            if (!obj.TryGetPropertyValue(key, out var node) || node == null) return null;
            if (node is JsonValue val)
            {
                if (val.TryGetValue<string>(out var s)) return s?.Trim();
                return val.ToString()?.Trim();
            }
            return null;
        }

        try
        {
            foreach (var entry in itemsNode)
            {
                if (entry is not JsonObject obj) continue;
                var mode = ReadJsonString(obj, "mode");
                if (!string.Equals(mode, "Check", StringComparison.OrdinalIgnoreCase)) continue;

                var bank = ReadJsonString(obj, "checkBank");
                var number = ReadJsonString(obj, "checkNumber");
                var bucketLabel = ReadJsonString(obj, "bucketLabel");

                if (string.IsNullOrWhiteSpace(number) && string.IsNullOrWhiteSpace(bank)) continue;

                var baseText = !string.IsNullOrWhiteSpace(bank) && !string.IsNullOrWhiteSpace(number)
                    ? $"{bank} #{number}"
                    : (!string.IsNullOrWhiteSpace(number) ? $"#{number}" : bank!);

                parts.Add(!string.IsNullOrWhiteSpace(bucketLabel) ? $"{baseText} ({bucketLabel})" : baseText);
            }
        }
        catch
        {
            return null;
        }

        return parts.Count > 1 ? string.Join("; ", parts) : null;
    }

    /// <summary>
    /// Detects whether an AgencyBankAccount is designated for Documentary Stamp Tax (DST) remittance
    /// pursuant to NTC MO No. 007-07-2026 / BTr TC No. 03-2025 (BTr-BIR-Doc Stamp, LBP 3402-2829-15).
    /// </summary>
    public static bool IsDstBankAccount(AgencyBankAccount? account)
    {
        if (account == null) return false;

        var acctDigits = new string((account.AccountNumber ?? string.Empty).Where(char.IsDigit).ToArray());
        if (acctDigits == "3402282915")
        {
            return true;
        }

        var combined = $"{account.FundCluster} {account.AccountName} {account.Remarks}".ToLowerInvariant();
        return combined.Contains("documentary stamp", StringComparison.Ordinal)
            || combined.Contains("doc stamp", StringComparison.Ordinal)
            || combined.Contains("docstamp", StringComparison.Ordinal)
            || combined.Contains("btr-bir", StringComparison.Ordinal)
            || ContainsWholeWord(combined, "dst");
    }

    /// <summary>
    /// Splits a batch of Official Receipts into Documentary Stamp Tax (DST) vs. Other Collections
    /// (All Other Fees, SUF, UPLRF) with exact Cash and Check allocations pursuant to NTC MO No. 007-07-2026.
    /// When <paramref name="remainingOnly"/> is true, legs already linked via DepositId / DstDepositId are excluded.
    /// </summary>
    public static ReceiptDepositSeparationResult ComputeReceiptSeparation(
        IEnumerable<OfficialReceipt>? receipts,
        UacsCatalogSnapshot? catalog = null,
        bool remainingOnly = false)
    {
        decimal dstTotal = 0m;
        decimal dstCash = 0m;
        decimal dstCheck = 0m;
        decimal otherTotal = 0m;
        decimal otherCash = 0m;
        decimal otherCheck = 0m;
        decimal otherFeesTotal = 0m;
        decimal sufTotal = 0m;
        decimal uplrfTotal = 0m;

        if (receipts == null)
        {
            return new ReceiptDepositSeparationResult(0m, 0m, 0m, 0m, 0m, 0m, 0m, 0m, 0m);
        }

        foreach (var receipt in receipts)
        {
            if (receipt == null) continue;

            decimal rDst = 0m;
            decimal rOtherFees = 0m;
            decimal rSuf = 0m;
            decimal rUplrf = 0m;

            if (receipt.LineItems != null && receipt.LineItems.Count > 0)
            {
                foreach (var li in receipt.LineItems)
                {
                    if (li == null || li.Amount <= 0m) continue;
                    var bucket = Classify(li.FeeCode, li.Description, catalog);
                    switch (bucket)
                    {
                        case NgcdsFeeBucket.Dst:
                            rDst = Math.Round(rDst + li.Amount, 2, MidpointRounding.AwayFromZero);
                            break;
                        case NgcdsFeeBucket.Suf:
                            rSuf = Math.Round(rSuf + li.Amount, 2, MidpointRounding.AwayFromZero);
                            break;
                        case NgcdsFeeBucket.Uplrf:
                            rUplrf = Math.Round(rUplrf + li.Amount, 2, MidpointRounding.AwayFromZero);
                            break;
                        default:
                            rOtherFees = Math.Round(rOtherFees + li.Amount, 2, MidpointRounding.AwayFromZero);
                            break;
                    }
                }
            }
            else if (receipt.Amount > 0m)
            {
                var fallbackBucket = Classify(null, receipt.Remarks, catalog);
                if (fallbackBucket == NgcdsFeeBucket.Dst)
                {
                    rDst = Math.Round(receipt.Amount, 2, MidpointRounding.AwayFromZero);
                }
                else
                {
                    rOtherFees = Math.Round(receipt.Amount, 2, MidpointRounding.AwayFromZero);
                }
            }

            decimal rOther = Math.Round(rOtherFees + rSuf + rUplrf, 2, MidpointRounding.AwayFromZero);
            decimal rLineSum = Math.Round(rDst + rOther, 2, MidpointRounding.AwayFromZero);

            // Reconcile minor rounding drift against receipt.Amount when line items exist
            if (receipt.Amount > 0m && rLineSum > 0m && Math.Abs(receipt.Amount - rLineSum) > 0.01m)
            {
                var diff = Math.Round(receipt.Amount - rLineSum, 2, MidpointRounding.AwayFromZero);
                if (rOther > 0m)
                {
                    rOther = Math.Max(0m, Math.Round(rOther + diff, 2, MidpointRounding.AwayFromZero));
                    rOtherFees = Math.Max(0m, Math.Round(rOtherFees + diff, 2, MidpointRounding.AwayFromZero));
                }
                else
                {
                    rDst = Math.Max(0m, Math.Round(rDst + diff, 2, MidpointRounding.AwayFromZero));
                }
            }

            bool skipOtherLeg = remainingOnly && receipt.DepositId.HasValue;
            bool skipDstLeg = remainingOnly && receipt.DstDepositId.HasValue;

            if (skipOtherLeg)
            {
                rOther = 0m;
                rOtherFees = 0m;
                rSuf = 0m;
                rUplrf = 0m;
            }
            if (skipDstLeg)
            {
                rDst = 0m;
            }

            if (rDst <= 0m && rOther <= 0m)
            {
                continue;
            }

            dstTotal = Math.Round(dstTotal + rDst, 2, MidpointRounding.AwayFromZero);
            otherTotal = Math.Round(otherTotal + rOther, 2, MidpointRounding.AwayFromZero);
            otherFeesTotal = Math.Round(otherFeesTotal + rOtherFees, 2, MidpointRounding.AwayFromZero);
            sufTotal = Math.Round(sufTotal + rSuf, 2, MidpointRounding.AwayFromZero);
            uplrfTotal = Math.Round(uplrfTotal + rUplrf, 2, MidpointRounding.AwayFromZero);

            // Resolve Cash vs Check split per leg using [PAYMENT_BREAKDOWN:...] when present
            var breakdownItems = ExtractPaymentBreakdownItems(receipt.Remarks)
                ?? ExtractPaymentBreakdownItems(receipt.OrderOfPayment?.Remarks);

            if (breakdownItems != null && breakdownItems.Count > 0)
            {
                decimal bdDstCash = 0m;
                decimal bdDstCheck = 0m;
                decimal bdOtherCash = 0m;
                decimal bdOtherCheck = 0m;
                bool matchedAnyBucket = false;

                foreach (var entry in breakdownItems)
                {
                    if (entry is not JsonObject obj) continue;
                    var mode = obj["mode"]?.GetValue<string>()?.Trim() ?? string.Empty;
                    var amt = obj["amount"]?.GetValue<decimal>() ?? 0m;
                    if (amt <= 0m) continue;

                    var bucketKey = obj["ngcdsBucket"]?.GetValue<string>()?.Trim();
                    var bucketLabel = obj["bucketLabel"]?.GetValue<string>()?.Trim();
                    bool isDstEntry = string.Equals(bucketKey, "DST", StringComparison.OrdinalIgnoreCase)
                        || (!string.IsNullOrWhiteSpace(bucketLabel)
                            && !bucketLabel.Contains('+')
                            && (bucketLabel.Contains("documentary stamp", StringComparison.OrdinalIgnoreCase)
                                || ContainsWholeWord(bucketLabel.ToLowerInvariant(), "dst")));

                    bool isCheck = string.Equals(mode, "Check", StringComparison.OrdinalIgnoreCase);
                    bool isCash = string.Equals(mode, "Cash", StringComparison.OrdinalIgnoreCase);
                    if (!isCheck && !isCash) continue;

                    if (isDstEntry)
                    {
                        matchedAnyBucket = true;
                        if (!skipDstLeg)
                        {
                            if (isCheck) bdDstCheck = Math.Round(bdDstCheck + amt, 2, MidpointRounding.AwayFromZero);
                            else bdDstCash = Math.Round(bdDstCash + amt, 2, MidpointRounding.AwayFromZero);
                        }
                    }
                    else if (!string.IsNullOrWhiteSpace(bucketKey))
                    {
                        matchedAnyBucket = true;
                        if (!skipOtherLeg)
                        {
                            if (isCheck) bdOtherCheck = Math.Round(bdOtherCheck + amt, 2, MidpointRounding.AwayFromZero);
                            else bdOtherCash = Math.Round(bdOtherCash + amt, 2, MidpointRounding.AwayFromZero);
                        }
                    }
                }

                bool bdCoversTotals = matchedAnyBucket
                    && Math.Abs((bdDstCash + bdDstCheck) - rDst) <= 0.05m
                    && Math.Abs((bdOtherCash + bdOtherCheck) - rOther) <= 0.05m;

                if (bdCoversTotals)
                {
                    dstCash = Math.Round(dstCash + bdDstCash, 2, MidpointRounding.AwayFromZero);
                    dstCheck = Math.Round(dstCheck + bdDstCheck, 2, MidpointRounding.AwayFromZero);
                    otherCash = Math.Round(otherCash + bdOtherCash, 2, MidpointRounding.AwayFromZero);
                    otherCheck = Math.Round(otherCheck + bdOtherCheck, 2, MidpointRounding.AwayFromZero);
                    continue;
                }
            }

            if (receipt.PaymentMethod == PaymentMethod.Check)
            {
                dstCheck = Math.Round(dstCheck + rDst, 2, MidpointRounding.AwayFromZero);
                otherCheck = Math.Round(otherCheck + rOther, 2, MidpointRounding.AwayFromZero);
            }
            else if (receipt.PaymentMethod == PaymentMethod.Cash)
            {
                dstCash = Math.Round(dstCash + rDst, 2, MidpointRounding.AwayFromZero);
                otherCash = Math.Round(otherCash + rOther, 2, MidpointRounding.AwayFromZero);
            }
        }

        return new ReceiptDepositSeparationResult(
            dstTotal,
            dstCash,
            dstCheck,
            otherTotal,
            otherCash,
            otherCheck,
            otherFeesTotal,
            sufTotal,
            uplrfTotal);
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
