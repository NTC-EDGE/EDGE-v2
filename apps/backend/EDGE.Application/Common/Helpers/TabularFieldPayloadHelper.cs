using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;

namespace EDGE.Application.Common.Helpers;

/// <summary>
/// High-performance O(N) System.Text.Json parser for both:
/// 1. Compact Bulk Spreadsheet envelopes: {"__format":"spreadsheet","version":1,"columns":[...],"rows":[[...]]}
/// 2. Legacy Repeater object arrays: [{"frequency":"145.000",...}]
/// Designed for 10,000 - 50,000+ rows without excessive memory allocation.
/// </summary>
public static class TabularFieldPayloadHelper
{
    public const string FeeTargetNone = "none";
    public const string FeeTargetUnits = "units";
    public const string FeeTargetChannels = "channels";

    public static bool IsSpreadsheetFieldType(string? fieldType)
    {
        if (string.IsNullOrWhiteSpace(fieldType)) return false;
        var ft = fieldType.Trim().ToLowerInvariant();
        return ft is "spreadsheet" or "bulk-table" or "bulk_table" or "excel";
    }

    public static bool IsTabularFieldType(string? fieldType)
    {
        if (string.IsNullOrWhiteSpace(fieldType)) return false;
        var ft = fieldType.Trim().ToLowerInvariant();
        return ft is "repeater" or "table" or "repeatable" or "spreadsheet" or "bulk-table" or "bulk_table" or "excel";
    }

    /// <summary>
    /// Fast O(1) prefix check before JSON.parse so huge non-spreadsheet strings are skipped immediately.
    /// </summary>
    public static bool IsSpreadsheetEnvelope(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return false;
        var trimmed = raw.AsSpan().TrimStart();
        if (trimmed.IsEmpty || trimmed[0] != '{') return false;
        var headLen = Math.Min(trimmed.Length, 240);
        var head = trimmed[..headLen];
        return head.Contains("\"__format\"", StringComparison.Ordinal)
            && head.Contains("\"spreadsheet\"", StringComparison.Ordinal);
    }

    public static bool IsSpreadsheetEnvelope(JsonElement root)
    {
        return root.ValueKind == JsonValueKind.Object
            && root.TryGetProperty("__format", out var fmt)
            && fmt.ValueKind == JsonValueKind.String
            && string.Equals(fmt.GetString(), "spreadsheet", StringComparison.OrdinalIgnoreCase)
            && root.TryGetProperty("rows", out var rowsEl)
            && rowsEl.ValueKind == JsonValueKind.Array;
    }

    /// <summary>
    /// Extracts the configured fee count target ("units", "channels", or "none") from Field.ValidationRules JSON.
    /// Returns null if not explicitly configured.
    /// </summary>
    public static string? ExtractFeeCountTarget(string? validationRulesJson)
    {
        if (string.IsNullOrWhiteSpace(validationRulesJson)) return null;
        var trimmed = validationRulesJson.Trim();
        if (!trimmed.StartsWith('{')) return null;

        try
        {
            using var doc = JsonDocument.Parse(trimmed);
            if (doc.RootElement.ValueKind != JsonValueKind.Object) return null;
            if (doc.RootElement.TryGetProperty("feeCountTarget", out var prop) && prop.ValueKind == JsonValueKind.String)
            {
                var v = prop.GetString()?.Trim().ToLowerInvariant();
                if (v is FeeTargetUnits or FeeTargetChannels or FeeTargetNone)
                {
                    return v;
                }
            }
        }
        catch
        {
            // Ignore malformed JSON
        }

        return null;
    }

    /// <summary>
    /// Extracts column definitions (key + label) from Field.ValidationRules JSON (`repeaterColumns` or `columns`).
    /// </summary>
    public static List<(string Key, string Label)> ExtractColumnDefinitionsFromValidationRules(string? validationRulesJson)
    {
        var result = new List<(string Key, string Label)>();
        if (string.IsNullOrWhiteSpace(validationRulesJson)) return result;
        var trimmed = validationRulesJson.Trim();
        if (!trimmed.StartsWith('{')) return result;

        try
        {
            using var doc = JsonDocument.Parse(trimmed);
            if (doc.RootElement.ValueKind != JsonValueKind.Object) return result;

            JsonElement colsEl;
            if (!doc.RootElement.TryGetProperty("repeaterColumns", out colsEl) || colsEl.ValueKind != JsonValueKind.Array)
            {
                if (!doc.RootElement.TryGetProperty("columns", out colsEl) || colsEl.ValueKind != JsonValueKind.Array)
                {
                    return result;
                }
            }

            int idx = 0;
            foreach (var item in colsEl.EnumerateArray())
            {
                idx++;
                if (item.ValueKind == JsonValueKind.Object)
                {
                    var key = item.TryGetProperty("key", out var kEl) && kEl.ValueKind == JsonValueKind.String
                        ? kEl.GetString()?.Trim()
                        : null;
                    var label = item.TryGetProperty("label", out var lEl) && lEl.ValueKind == JsonValueKind.String
                        ? lEl.GetString()?.Trim()
                        : null;

                    var effectiveKey = !string.IsNullOrWhiteSpace(key) ? key! : (!string.IsNullOrWhiteSpace(label) ? label! : $"col_{idx}");
                    var effectiveLabel = !string.IsNullOrWhiteSpace(label) ? label! : effectiveKey;
                    result.Add((effectiveKey, effectiveLabel));
                }
            }
        }
        catch
        {
            // Ignore malformed JSON
        }

        return result;
    }

    /// <summary>
    /// Counts non-empty data rows in either a compact spreadsheet envelope OR a legacy repeater JSON array.
    /// </summary>
    public static bool TryCountNonEmptyRows(string? raw, out int rowCount)
    {
        rowCount = 0;
        if (string.IsNullOrWhiteSpace(raw)) return false;

        var trimmed = raw.Trim();
        if (IsSpreadsheetEnvelope(trimmed))
        {
            try
            {
                using var doc = JsonDocument.Parse(trimmed);
                if (!IsSpreadsheetEnvelope(doc.RootElement)) return false;

                var rowsEl = doc.RootElement.GetProperty("rows");
                int count = 0;
                foreach (var row in rowsEl.EnumerateArray())
                {
                    if (row.ValueKind != JsonValueKind.Array) continue;
                    foreach (var cell in row.EnumerateArray())
                    {
                        if (cell.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(cell.GetString()))
                        {
                            count++;
                            break;
                        }
                        if (cell.ValueKind == JsonValueKind.Number || cell.ValueKind == JsonValueKind.True)
                        {
                            count++;
                            break;
                        }
                    }
                }
                rowCount = count;
                return true;
            }
            catch
            {
                return false;
            }
        }

        if (trimmed.StartsWith('[') && trimmed.EndsWith(']'))
        {
            try
            {
                using var doc = JsonDocument.Parse(trimmed);
                if (doc.RootElement.ValueKind != JsonValueKind.Array) return false;
                int count = 0;
                foreach (var item in doc.RootElement.EnumerateArray())
                {
                    if (item.ValueKind == JsonValueKind.Object)
                    {
                        foreach (var prop in item.EnumerateObject())
                        {
                            if (prop.Name == "_id" || prop.Name == "id") continue;
                            if (prop.Value.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(prop.Value.GetString()))
                            {
                                count++;
                                break;
                            }
                            if (prop.Value.ValueKind == JsonValueKind.Number || prop.Value.ValueKind == JsonValueKind.True)
                            {
                                count++;
                                break;
                            }
                        }
                    }
                    else if (item.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(item.GetString()))
                    {
                        count++;
                    }
                }
                rowCount = count;
                return true;
            }
            catch
            {
                return false;
            }
        }

        return false;
    }

    /// <summary>
    /// Extracts up to `maxValues` non-empty values for a given `columnKey` (or column label) from a spreadsheet envelope or repeater array.
    /// </summary>
    public static bool TryExtractColumnValues(
        string? raw,
        string columnKey,
        int maxValues,
        out List<string> values)
    {
        values = new List<string>();
        if (string.IsNullOrWhiteSpace(raw) || string.IsNullOrWhiteSpace(columnKey)) return false;

        var trimmed = raw.Trim();
        var targetNorm = NormalizeToken(columnKey);

        if (IsSpreadsheetEnvelope(trimmed))
        {
            try
            {
                using var doc = JsonDocument.Parse(trimmed);
                if (!IsSpreadsheetEnvelope(doc.RootElement)) return false;

                var colIndex = ResolveSpreadsheetColumnIndex(doc.RootElement, columnKey, targetNorm);
                if (colIndex < 0) return true; // valid envelope, column simply absent

                var rowsEl = doc.RootElement.GetProperty("rows");
                foreach (var row in rowsEl.EnumerateArray())
                {
                    if (row.ValueKind != JsonValueKind.Array) continue;
                    int idx = 0;
                    foreach (var cell in row.EnumerateArray())
                    {
                        if (idx == colIndex)
                        {
                            var str = ExtractScalarString(cell);
                            if (!string.IsNullOrWhiteSpace(str))
                            {
                                values.Add(str);
                                if (maxValues > 0 && values.Count >= maxValues)
                                {
                                    return true;
                                }
                            }
                            break;
                        }
                        idx++;
                    }
                }

                return true;
            }
            catch
            {
                return false;
            }
        }

        return false;
    }

    /// <summary>
    /// Materializes up to `maxRows` rows from a compact spreadsheet envelope as dictionaries (`key -> cellValue`),
    /// while ALWAYS returning the exact `totalRowCount` across all rows in the envelope.
    /// </summary>
    public static bool TryEnumerateSpreadsheetRowsAsDictionaries(
        string? raw,
        int maxRows,
        out List<Dictionary<string, string>> rows,
        out int totalRowCount)
    {
        rows = new List<Dictionary<string, string>>();
        totalRowCount = 0;
        if (string.IsNullOrWhiteSpace(raw) || !IsSpreadsheetEnvelope(raw)) return false;

        try
        {
            using var doc = JsonDocument.Parse(raw.Trim());
            return TryEnumerateSpreadsheetRowsAsDictionaries(doc.RootElement, maxRows, out rows, out totalRowCount);
        }
        catch
        {
            return false;
        }
    }

    public static bool TryEnumerateSpreadsheetRowsAsDictionaries(
        JsonElement root,
        int maxRows,
        out List<Dictionary<string, string>> rows,
        out int totalRowCount)
    {
        rows = new List<Dictionary<string, string>>();
        totalRowCount = 0;
        if (!IsSpreadsheetEnvelope(root)) return false;

        var columnKeys = new List<string>();
        if (root.TryGetProperty("columns", out var colsEl) && colsEl.ValueKind == JsonValueKind.Array)
        {
            int idx = 0;
            foreach (var c in colsEl.EnumerateArray())
            {
                idx++;
                if (c.ValueKind == JsonValueKind.Object)
                {
                    var key = c.TryGetProperty("key", out var kEl) && kEl.ValueKind == JsonValueKind.String
                        ? kEl.GetString()?.Trim()
                        : null;
                    var label = c.TryGetProperty("label", out var lEl) && lEl.ValueKind == JsonValueKind.String
                        ? lEl.GetString()?.Trim()
                        : null;
                    columnKeys.Add(!string.IsNullOrWhiteSpace(key) ? key! : (!string.IsNullOrWhiteSpace(label) ? label! : $"col_{idx}"));
                }
                else if (c.ValueKind == JsonValueKind.String)
                {
                    columnKeys.Add(c.GetString()?.Trim() ?? $"col_{idx}");
                }
            }
        }

        if (columnKeys.Count == 0)
        {
            columnKeys.Add("value");
        }

        var rowsEl = root.GetProperty("rows");
        foreach (var rowEl in rowsEl.EnumerateArray())
        {
            if (rowEl.ValueKind != JsonValueKind.Array) continue;

            bool hasAnyVal = false;
            var dict = maxRows <= 0 || rows.Count < maxRows
                ? new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
                : null;

            int colIdx = 0;
            foreach (var cell in rowEl.EnumerateArray())
            {
                var str = ExtractScalarString(cell);
                if (!string.IsNullOrWhiteSpace(str))
                {
                    hasAnyVal = true;
                    if (dict != null)
                    {
                        var colKey = colIdx < columnKeys.Count ? columnKeys[colIdx] : $"col_{colIdx + 1}";
                        dict[colKey] = str;
                    }
                }
                colIdx++;
            }

            if (hasAnyVal)
            {
                totalRowCount++;
                if (dict != null)
                {
                    rows.Add(dict);
                }
            }
        }

        return true;
    }

    /// <summary>
    /// Formats a list of distinct values safely for single-line PDF/accountable form boxes so 10,000 entries never overflow.
    /// </summary>
    public static string JoinWithOverflowSummary(
        IReadOnlyList<string> distinctValues,
        string separator = ", ",
        int maxInlineItems = 15,
        int? totalRowCountOverride = null,
        string itemNoun = "entries")
    {
        if (distinctValues == null || distinctValues.Count == 0) return string.Empty;
        var effectiveTotal = Math.Max(distinctValues.Count, totalRowCountOverride ?? distinctValues.Count);
        if (distinctValues.Count <= maxInlineItems && effectiveTotal <= maxInlineItems)
        {
            return string.Join(separator, distinctValues);
        }

        var preview = distinctValues.Take(Math.Min(5, maxInlineItems));
        return $"{string.Join(separator, preview)} ... ({effectiveTotal:N0} {itemNoun} total — see attached Schedule)";
    }

    private static int ResolveSpreadsheetColumnIndex(JsonElement root, string rawKey, string targetNorm)
    {
        if (!root.TryGetProperty("columns", out var colsEl) || colsEl.ValueKind != JsonValueKind.Array)
        {
            return -1;
        }

        int idx = 0;
        foreach (var col in colsEl.EnumerateArray())
        {
            if (col.ValueKind == JsonValueKind.Object)
            {
                var k = col.TryGetProperty("key", out var kEl) && kEl.ValueKind == JsonValueKind.String
                    ? kEl.GetString() ?? string.Empty
                    : string.Empty;
                var l = col.TryGetProperty("label", out var lEl) && lEl.ValueKind == JsonValueKind.String
                    ? lEl.GetString() ?? string.Empty
                    : string.Empty;

                if (string.Equals(k, rawKey, StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(l, rawKey, StringComparison.OrdinalIgnoreCase) ||
                    NormalizeToken(k) == targetNorm ||
                    NormalizeToken(l) == targetNorm)
                {
                    return idx;
                }
            }
            else if (col.ValueKind == JsonValueKind.String)
            {
                var s = col.GetString() ?? string.Empty;
                if (string.Equals(s, rawKey, StringComparison.OrdinalIgnoreCase) || NormalizeToken(s) == targetNorm)
                {
                    return idx;
                }
            }
            idx++;
        }

        return -1;
    }

    private static string ExtractScalarString(JsonElement cell)
    {
        return cell.ValueKind switch
        {
            JsonValueKind.String => (cell.GetString() ?? string.Empty).Trim(),
            JsonValueKind.Number => cell.GetRawText(),
            JsonValueKind.True => "Yes",
            JsonValueKind.False => "No",
            _ => string.Empty
        };
    }

    private static string NormalizeToken(string text)
    {
        if (string.IsNullOrWhiteSpace(text)) return string.Empty;
        var chars = text.Trim().ToLowerInvariant().Where(char.IsLetterOrDigit).ToArray();
        return new string(chars);
    }
}
