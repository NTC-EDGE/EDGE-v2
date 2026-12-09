using System;
using System.Linq;

namespace EDGE.Application.Common.Helpers;

/// <summary>
/// Builds Kestrel-safe ASCII HTTP filenames and RFC 5987 Content-Disposition headers so
/// documents whose applicant names, offices, or reference numbers include non-ASCII characters
/// (e.g., Ñ/ñ, accented letters) never throw HTTP 500 InvalidOperationException on header write.
/// </summary>
public static class HttpFileNameHelper
{
    public static string SanitizeAsciiPdfFileName(string? rawName, string fallback = "Document.pdf")
    {
        if (string.IsNullOrWhiteSpace(rawName))
        {
            return fallback;
        }

        var folded = TextNormalizationHelper.FoldToAsciiFileToken(rawName, allowDot: true);
        if (string.IsNullOrWhiteSpace(folded) || folded.All(c => c == '.'))
        {
            return fallback;
        }

        return folded.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase)
            ? folded
            : $"{folded}.pdf";
    }

    public static string SanitizeAsciiExcelFileName(string? rawName, string fallback = "Report.xlsx")
    {
        if (string.IsNullOrWhiteSpace(rawName))
        {
            return fallback;
        }

        var folded = TextNormalizationHelper.FoldToAsciiFileToken(rawName, allowDot: true);
        if (string.IsNullOrWhiteSpace(folded) || folded.All(c => c == '.'))
        {
            return fallback;
        }

        return folded.EndsWith(".xlsx", StringComparison.OrdinalIgnoreCase)
            ? folded
            : $"{folded}.xlsx";
    }

    /// <summary>
    /// Builds an inline Content-Disposition header value that is 100% ASCII-safe for Kestrel
    /// while preserving full UTF-8 filenames via RFC 5987 filename* when non-ASCII characters exist.
    /// </summary>
    public static string BuildInlineContentDisposition(string? rawName, string fallback = "Document.pdf")
    {
        var asciiName = SanitizeAsciiPdfFileName(rawName, fallback);

        if (string.IsNullOrWhiteSpace(rawName))
        {
            return $"inline; filename=\"{asciiName}\"";
        }

        var normalizedRaw = TextNormalizationHelper.NormalizeUnicodeInput(rawName) ?? string.Empty;
        var utf8SafeChars = normalizedRaw
            .Select(ch => (char.IsLetterOrDigit(ch) || ch == '-' || ch == '_' || ch == '.' || ch == ' ') ? ch : '_')
            .ToArray();
        var utf8Name = new string(utf8SafeChars).Trim(' ', '_');
        if (string.IsNullOrWhiteSpace(utf8Name) || utf8Name.All(c => c == '.'))
        {
            return $"inline; filename=\"{asciiName}\"";
        }

        if (!utf8Name.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase))
        {
            utf8Name = $"{utf8Name}.pdf";
        }

        bool hasNonAscii = utf8Name.Any(ch => ch > 0x7E);
        if (!hasNonAscii)
        {
            return $"inline; filename=\"{asciiName}\"";
        }

        return $"inline; filename=\"{asciiName}\"; filename*=UTF-8''{Uri.EscapeDataString(utf8Name)}";
    }
}
