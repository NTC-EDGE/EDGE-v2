using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace EDGE.Infrastructure.Printing.Helpers;

public sealed record SoaRichTextRun(
    string Text,
    bool Bold,
    bool Italic,
    bool Underline,
    string? ColorHex);

/// <summary>
/// Safely parses strictly whitelisted inline formatting tags in SOA Notes / Remarks
/// (&lt;b&gt;, &lt;strong&gt;, &lt;i&gt;, &lt;em&gt;, &lt;u&gt;, &lt;span style="color:#RRGGBB"&gt;)
/// into flat styled text runs for iText 7 AcroForm Canvas and QuestPDF rendering.
/// Plain text without tags passes through unchanged.
/// </summary>
public static partial class SoaRichTextParser
{
    private static readonly Regex TagRegex = CreateTagRegex();
    private static readonly Regex HexColorRegex = CreateHexColorRegex();
    private static readonly Regex UnsafeBlockTagRegex = CreateUnsafeBlockTagRegex();

    [GeneratedRegex(@"<(/?)(b|strong|i|em|u|span|br)\b([^>]*)>", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex CreateTagRegex();

    [GeneratedRegex(@"color\s*:\s*(#[0-9a-fA-F]{6})\b", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex CreateHexColorRegex();

    [GeneratedRegex(@"<(script|style)\b[^>]*>[\s\S]*?</\1>", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex CreateUnsafeBlockTagRegex();

    private readonly record struct FormatState(bool Bold, bool Italic, bool Underline, string? ColorHex);

    public static bool HasRichMarkup(string? input)
    {
        if (string.IsNullOrWhiteSpace(input)) return false;
        return TagRegex.IsMatch(input);
    }

    public static string StripFormatting(string? input)
    {
        if (string.IsNullOrEmpty(input)) return string.Empty;
        var runs = Parse(input);
        var sb = new StringBuilder(input.Length);
        foreach (var run in runs)
        {
            sb.Append(run.Text);
        }
        return sb.ToString();
    }

    public static List<SoaRichTextRun> Parse(string? input)
    {
        var runs = new List<SoaRichTextRun>();
        if (string.IsNullOrEmpty(input))
        {
            return runs;
        }

        var normalized = UnsafeBlockTagRegex
            .Replace(input.Replace("\r\n", "\n").Replace("\r", "\n"), string.Empty);
        var stack = new Stack<FormatState>();
        var current = new FormatState(false, false, false, null);

        int lastIndex = 0;
        foreach (Match match in TagRegex.Matches(normalized))
        {
            if (match.Index > lastIndex)
            {
                var segment = DecodeBasicEntities(normalized[lastIndex..match.Index]);
                AppendRun(runs, segment, current);
            }

            bool isClosing = match.Groups[1].Value == "/";
            string tag = match.Groups[2].Value.ToLowerInvariant();
            string attrs = match.Groups[3].Value;

            if (tag == "br")
            {
                AppendRun(runs, "\n", current);
            }
            else if (!isClosing)
            {
                stack.Push(current);
                switch (tag)
                {
                    case "b":
                    case "strong":
                        current = current with { Bold = true };
                        break;
                    case "i":
                    case "em":
                        current = current with { Italic = true };
                        break;
                    case "u":
                        current = current with { Underline = true };
                        break;
                    case "span":
                        var colorMatch = HexColorRegex.Match(attrs);
                        if (colorMatch.Success)
                        {
                            current = current with { ColorHex = colorMatch.Groups[1].Value.ToUpperInvariant() };
                        }
                        break;
                }
            }
            else
            {
                if (stack.Count > 0)
                {
                    current = stack.Pop();
                }
            }

            lastIndex = match.Index + match.Length;
        }

        if (lastIndex < normalized.Length)
        {
            var trailing = DecodeBasicEntities(normalized[lastIndex..]);
            AppendRun(runs, trailing, current);
        }

        return runs;
    }

    public static (byte R, byte G, byte B)? TryParseHexColor(string? hex)
    {
        if (string.IsNullOrWhiteSpace(hex)) return null;
        var clean = hex.Trim();
        if (clean.Length == 7 && clean[0] == '#'
            && byte.TryParse(clean.AsSpan(1, 2), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var r)
            && byte.TryParse(clean.AsSpan(3, 2), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var g)
            && byte.TryParse(clean.AsSpan(5, 2), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var b))
        {
            return (r, g, b);
        }
        return null;
    }

    private static void AppendRun(List<SoaRichTextRun> runs, string text, FormatState state)
    {
        if (string.IsNullOrEmpty(text)) return;
        if (runs.Count > 0)
        {
            var prev = runs[^1];
            if (prev.Bold == state.Bold
                && prev.Italic == state.Italic
                && prev.Underline == state.Underline
                && string.Equals(prev.ColorHex, state.ColorHex, StringComparison.OrdinalIgnoreCase))
            {
                runs[^1] = prev with { Text = prev.Text + text };
                return;
            }
        }
        runs.Add(new SoaRichTextRun(text, state.Bold, state.Italic, state.Underline, state.ColorHex));
    }

    private static string DecodeBasicEntities(string value)
    {
        if (!value.Contains('&', StringComparison.Ordinal)) return value;
        return value
            .Replace("&amp;", "&", StringComparison.Ordinal)
            .Replace("&lt;", "<", StringComparison.Ordinal)
            .Replace("&gt;", ">", StringComparison.Ordinal)
            .Replace("&quot;", "\"", StringComparison.Ordinal)
            .Replace("&#39;", "'", StringComparison.Ordinal)
            .Replace("&nbsp;", " ", StringComparison.Ordinal);
    }
}
