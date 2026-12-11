using System;
using System.Globalization;
using System.Text;

namespace EDGE.Application.Common.Helpers;

/// <summary>
/// Central helper for safe, lossless Unicode input normalization and ASCII boundary folding.
/// Preserves all legitimate printable special characters (Ñ/ñ, accented letters, punctuation,
/// quotes, ampersands, technical/currency symbols) while preventing PostgreSQL NUL-byte crashes,
/// NFD/NFC comparison mismatches, Clerk non-ASCII username rejections, and HTTP header crashes.
/// </summary>
public static class TextNormalizationHelper
{
    /// <summary>
    /// Strips hazardous non-printable control characters (including NUL '\0' which fails PostgreSQL UTF-8)
    /// while preserving line breaks (\r, \n), tabs (\t), and all printable Unicode/special characters,
    /// then normalizes to Unicode NFC (Canonical Composition).
    /// </summary>
    public static string? NormalizeUnicodeInput(string? value)
    {
        if (string.IsNullOrEmpty(value))
        {
            return value;
        }

        bool needsCleaning = false;
        for (int i = 0; i < value.Length; i++)
        {
            char ch = value[i];
            if (IsHazardousControlChar(ch))
            {
                needsCleaning = true;
                break;
            }
        }

        string cleaned = value;
        if (needsCleaning)
        {
            var sb = new StringBuilder(value.Length);
            for (int i = 0; i < value.Length; i++)
            {
                char ch = value[i];
                if (!IsHazardousControlChar(ch))
                {
                    sb.Append(ch);
                }
            }
            cleaned = sb.ToString();
        }

        if (cleaned.Length == 0)
        {
            return cleaned;
        }

        try
        {
            return cleaned.IsNormalized(NormalizationForm.FormC)
                ? cleaned
                : cleaned.Normalize(NormalizationForm.FormC);
        }
        catch (ArgumentException)
        {
            // Fallback gracefully if an input contains an unpaired UTF-16 surrogate
            return cleaned;
        }
    }

    /// <summary>
    /// Folds Unicode letters with diacritics (e.g. Ñ -> n, é -> e) into lowercase ASCII alphanumeric
    /// characters for external systems that strictly require ASCII identifiers (such as Clerk usernames).
    /// </summary>
    public static string FoldToAsciiAlphanumeric(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return string.Empty;
        }

        string decomposed;
        try
        {
            decomposed = value.Normalize(NormalizationForm.FormD);
        }
        catch (ArgumentException)
        {
            decomposed = value;
        }

        var sb = new StringBuilder(decomposed.Length);
        foreach (char ch in decomposed)
        {
            if (CharUnicodeInfo.GetUnicodeCategory(ch) == UnicodeCategory.NonSpacingMark)
            {
                continue;
            }

            if (char.IsAsciiLetterOrDigit(ch))
            {
                sb.Append(char.ToLowerInvariant(ch));
            }
        }

        return sb.ToString();
    }

    /// <summary>
    /// Folds Unicode characters into pure ASCII filename-safe characters ([A-Za-z0-9_-] and optional '.')
    /// for HTTP Content-Disposition fallback filename="..." parameters.
    /// </summary>
    public static string FoldToAsciiFileToken(string? value, bool allowDot = false)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return string.Empty;
        }

        string decomposed;
        try
        {
            decomposed = value.Normalize(NormalizationForm.FormD);
        }
        catch (ArgumentException)
        {
            decomposed = value;
        }

        var sb = new StringBuilder(decomposed.Length);
        foreach (char ch in decomposed)
        {
            if (CharUnicodeInfo.GetUnicodeCategory(ch) == UnicodeCategory.NonSpacingMark)
            {
                continue;
            }

            if (char.IsAsciiLetterOrDigit(ch) || ch == '-' || ch == '_' || (allowDot && ch == '.'))
            {
                sb.Append(ch);
            }
            else
            {
                sb.Append('_');
            }
        }

        return sb.ToString().Trim('_');
    }

    /// <summary>
    /// Strips common phone formatting separators (spaces, hyphens, parentheses, dots)
    /// so numbers like "0917-123-4567" or "+63 (917) 123.4567" validate identically to "09171234567".
    /// </summary>
    public static string NormalizeContactNumber(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return string.Empty;
        }

        var trimmed = value.Trim();
        var sb = new StringBuilder(trimmed.Length);
        foreach (char ch in trimmed)
        {
            if (ch == ' ' || ch == '-' || ch == '(' || ch == ')' || ch == '.')
            {
                continue;
            }
            sb.Append(ch);
        }

        return sb.ToString();
    }

    private static bool IsHazardousControlChar(char ch)
    {
        if (ch == '\r' || ch == '\n' || ch == '\t')
        {
            return false;
        }

        return ch < 0x20 || ch == 0x7F;
    }
}
