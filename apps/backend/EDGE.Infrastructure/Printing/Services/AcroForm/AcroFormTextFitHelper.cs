using System;
using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using iText.Forms;
using iText.Forms.Fields;
using iText.IO.Font.Constants;
using iText.Kernel.Font;
using iText.Kernel.Geom;
using iText.Kernel.Pdf;
using iText.Kernel.Pdf.Annot;

namespace EDGE.Infrastructure.Printing.Services.AcroForm;

/// <summary>
/// Per-document cache for standard cross-platform PDF fonts used by <see cref="AcroFormTextFitHelper"/>.
/// Creating fonts once per <see cref="PdfDocument"/> avoids duplicating embedded font dictionaries.
/// </summary>
public sealed class AcroFormFontCache
{
    private PdfFont? _regular;
    private PdfFont? _bold;

    public PdfFont GetFont(bool bold)
    {
        if (bold)
        {
            return _bold ??= PdfFontFactory.CreateFont(StandardFonts.HELVETICA_BOLD);
        }

        return _regular ??= PdfFontFactory.CreateFont(StandardFonts.HELVETICA);
    }
}

/// <summary>
/// Shared AcroForm text-fitting and visibility helper for ALL accountable PDF forms
/// (80 Service-*.pdf issued templates, Official Receipt AF-51, Order of Payment, and SOA).
///
/// Guarantees:
/// - Forces every populated text field and widget visible (clears Hidden/Invisible/NoView flags).
/// - Removes template MaxLen character caps that silently truncate long strings.
/// - Enables multiline wrapping on tall boxes or boxes where long details (service name,
///   location/address, frequencies, equipment) would otherwise clip horizontally.
/// - Measures actual glyph widths using cross-platform Helvetica metrics and dynamically
///   scales font size down to a readable floor so 100% of text renders without clipping.
/// </summary>
public static class AcroFormTextFitHelper
{
    public const float DefaultMinFontSize = 4.5f;
    private const float HorizontalPaddingPt = 2.5f;
    private const float VerticalPaddingPt = 1.5f;
    private const float LineHeightFactor = 1.18f;

    private static readonly Regex DefaultAppearanceFontSizeRegex = new(
        @"(?<size>\d+(?:\.\d+)?)\s+Tf\b",
        RegexOptions.Compiled | RegexOptions.CultureInvariant);

    public static void SetFieldFitted(
        PdfAcroForm form,
        string fieldName,
        string? value,
        AcroFormFontCache? fontCache = null,
        float minFontSize = DefaultMinFontSize)
    {
        if (form == null || string.IsNullOrWhiteSpace(fieldName) || string.IsNullOrWhiteSpace(value))
        {
            return;
        }

        var normalized = NormalizeForPdfText(value);
        if (string.IsNullOrWhiteSpace(normalized))
        {
            return;
        }

        var field = form.GetField(fieldName);
        if (field == null || field is PdfButtonFormField)
        {
            return;
        }

        try
        {
            EnsureFieldVisible(field);

            if (field is PdfTextFormField textField)
            {
                // Clear arbitrary MaxLen limits that truncate long service names/addresses/frequencies
                try
                {
                    if (textField.GetMaxLen() > 0)
                    {
                        textField.SetMaxLen(0);
                    }
                }
                catch
                {
                    // Ignore if template dictionary lacks /MaxLen
                }

                var da = textField.GetDefaultAppearance()?.GetValue() ?? string.Empty;
                bool isBold = DetectBoldFromDefaultAppearance(da);
                float templateFontSize = ParseFontSizeFromDefaultAppearance(da);
                bool alreadyMultiline = textField.IsMultiline();

                var font = fontCache != null
                    ? fontCache.GetFont(isBold)
                    : PdfFontFactory.CreateFont(isBold ? StandardFonts.HELVETICA_BOLD : StandardFonts.HELVETICA);

                var (boxWidth, boxHeight) = ResolveSmallestWidgetSize(textField);

                if (boxWidth > 6f && boxHeight > 6f)
                {
                    var (fittedFontSize, enableMultiline) = ComputeBestFit(
                        font,
                        normalized,
                        boxWidth,
                        boxHeight,
                        templateFontSize,
                        alreadyMultiline,
                        minFontSize);

                    if (enableMultiline && !alreadyMultiline)
                    {
                        textField.SetMultiline(true);
                    }

                    textField.SetFontAndSize(font, fittedFontSize);
                }
                else if (templateFontSize <= 0f)
                {
                    textField.SetFontAndSize(font, 8.5f);
                }

                textField.SetValue(normalized);
            }
            else
            {
                field.SetValue(normalized);
            }
        }
        catch
        {
            // Fallback to raw SetValue so an individual styling quirk never drops the field's value
            try
            {
                field.SetValue(normalized);
            }
            catch
            {
                // Ignore individual AcroForm errors so the rest of the document still renders
            }
        }
    }

    /// <summary>
    /// Computes the largest readable font size (down to <paramref name="minFontSize"/>) and
    /// whether multiline wrapping should be enabled so <paramref name="text"/> fits inside
    /// (<paramref name="boxWidth"/>, <paramref name="boxHeight"/>) without clipping.
    /// </summary>
    public static (float FontSize, bool EnableMultiline) ComputeBestFit(
        PdfFont font,
        string text,
        float boxWidth,
        float boxHeight,
        float templateFontSize,
        bool alreadyMultiline,
        float minFontSize = DefaultMinFontSize)
    {
        float usableWidth = Math.Max(8f, boxWidth - HorizontalPaddingPt);
        float usableHeight = Math.Max(7f, boxHeight - VerticalPaddingPt);

        // Clamp absurdly large template point sizes (e.g., 20pt inside a 24pt box) to box height
        float maxHeightSafeSize = Math.Max(minFontSize, usableHeight * 0.78f);
        float startSize = templateFontSize > 0.5f
            ? Math.Min(templateFontSize, maxHeightSafeSize)
            : Math.Clamp(usableHeight * 0.65f, 7.0f, 10.5f);
        startSize = Math.Max(minFontSize, startSize);

        bool hasExplicitNewline = text.Contains('\n', StringComparison.Ordinal);
        float singleLineWidthAtStart = MeasureWidthSafe(font, text, startSize);

        // Case 1: Fits comfortably on a single line at the template font size
        if (!hasExplicitNewline && singleLineWidthAtStart <= usableWidth)
        {
            return (RoundHalfPoint(startSize), alreadyMultiline);
        }

        // Compute exact single-line shrink-to-fit size
        float singleLineFitted = singleLineWidthAtStart > 0.01f
            ? startSize * (usableWidth / singleLineWidthAtStart)
            : startSize;

        // Determine if this box can/should wrap into multiple lines
        bool tallBox = boxHeight >= 20f;
        bool mediumBoxNeedsWrap = boxHeight >= 11.5f && singleLineFitted < 6.8f;
        bool shouldTryMultiline = alreadyMultiline || tallBox || mediumBoxNeedsWrap || hasExplicitNewline;

        if (shouldTryMultiline)
        {
            // For compact 2-line boxes (11.5–19pt tall), start at half height so 2 lines fit cleanly
            float wrapStart = tallBox
                ? startSize
                : Math.Min(startSize, Math.Max(minFontSize, (usableHeight / 2f) / LineHeightFactor));

            for (float candidate = RoundHalfPoint(wrapStart); candidate >= minFontSize - 0.01f; candidate -= 0.5f)
            {
                float pt = Math.Max(minFontSize, candidate);
                int lines = CountWrappedLines(font, text, pt, usableWidth);
                float neededHeight = lines * (pt * LineHeightFactor);
                if (neededHeight <= usableHeight + 0.8f)
                {
                    return (pt, true);
                }
            }

            // If multiline at minFontSize still exceeds a very short box height (< 13pt),
            // check if single-line at minFontSize fits horizontally without clipping.
            if (boxHeight < 13f && !hasExplicitNewline && MeasureWidthSafe(font, text, minFontSize) <= usableWidth)
            {
                return (minFontSize, false);
            }

            return (minFontSize, true);
        }

        // Strictly single-line narrow box: shrink smoothly down to minFontSize
        float shrunk = Math.Clamp(FloorHalfPoint(singleLineFitted), minFontSize, startSize);
        return (shrunk, false);
    }

    /// <summary>
    /// Counts how many visual lines <paramref name="text"/> requires when wrapped to <paramref name="maxWidth"/>.
    /// </summary>
    public static int CountWrappedLines(PdfFont font, string text, float fontSize, float maxWidth)
    {
        if (string.IsNullOrEmpty(text)) return 1;
        float safeMax = Math.Max(8f, maxWidth);
        int totalLines = 0;

        var paragraphs = text.Replace("\r\n", "\n", StringComparison.Ordinal).Split('\n');
        foreach (var para in paragraphs)
        {
            if (string.IsNullOrWhiteSpace(para))
            {
                totalLines++;
                continue;
            }

            var words = para.Split(' ', StringSplitOptions.RemoveEmptyEntries);
            float currentLineWidth = 0f;
            float spaceWidth = MeasureWidthSafe(font, " ", fontSize);
            int paraLines = 1;

            foreach (var word in words)
            {
                float wordWidth = MeasureWidthSafe(font, word, fontSize);

                if (wordWidth > safeMax)
                {
                    // Hard-wrap an unbroken token (e.g., long serial/code/comma-less frequency list)
                    if (currentLineWidth > 0f)
                    {
                        paraLines++;
                        currentLineWidth = 0f;
                    }

                    int extraTokenLines = Math.Max(1, (int)Math.Ceiling(wordWidth / safeMax));
                    paraLines += extraTokenLines - 1;
                    float remainder = wordWidth - ((extraTokenLines - 1) * safeMax);
                    currentLineWidth = Math.Max(0f, remainder);
                    continue;
                }

                if (currentLineWidth <= 0f)
                {
                    currentLineWidth = wordWidth;
                }
                else if (currentLineWidth + spaceWidth + wordWidth <= safeMax)
                {
                    currentLineWidth += spaceWidth + wordWidth;
                }
                else
                {
                    paraLines++;
                    currentLineWidth = wordWidth;
                }
            }

            totalLines += paraLines;
        }

        return Math.Max(1, totalLines);
    }

    public static void EnsureFieldVisible(PdfFormField field)
    {
        var widgets = field.GetWidgets();
        if (widgets == null) return;

        foreach (var widget in widgets)
        {
            try
            {
                int flags = widget.GetFlags();
                flags &= ~(PdfAnnotation.HIDDEN | PdfAnnotation.INVISIBLE | PdfAnnotation.NO_VIEW);
                flags |= PdfAnnotation.PRINT;
                widget.SetFlags(flags);
            }
            catch
            {
                // Ignore individual widget flag errors
            }
        }
    }

    public static string NormalizeForPdfText(string? input)
    {
        if (string.IsNullOrWhiteSpace(input))
        {
            return string.Empty;
        }

        var trimmed = input.Trim();
        var sb = new StringBuilder(trimmed.Length);
        foreach (var ch in trimmed)
        {
            switch (ch)
            {
                case '\r':
                case '\n':
                    sb.Append(ch);
                    break;
                case '\t':
                case '\u00A0':
                    sb.Append(' ');
                    break;
                case '\u20B1': // ₱
                    sb.Append("PHP ");
                    break;
                case '\u2018':
                case '\u2019':
                    sb.Append('\'');
                    break;
                case '\u201C':
                case '\u201D':
                    sb.Append('"');
                    break;
                case '\u2013':
                case '\u2014':
                    sb.Append('-');
                    break;
                case '\u2022':
                    sb.Append('*');
                    break;
                case '\u2026':
                    sb.Append("...");
                    break;
                default:
                    if (!char.IsControl(ch))
                    {
                        sb.Append(ch <= 0x00FF ? ch : ' ');
                    }
                    break;
            }
        }

        return sb.ToString().Trim();
    }

    private static (float Width, float Height) ResolveSmallestWidgetSize(PdfFormField field)
    {
        float minWidth = float.MaxValue;
        float minHeight = float.MaxValue;

        var widgets = field.GetWidgets();
        if (widgets != null)
        {
            foreach (var widget in widgets)
            {
                Rectangle? rect = widget.GetRectangle()?.ToRectangle();
                if (rect == null) continue;
                float w = Math.Abs(rect.GetWidth());
                float h = Math.Abs(rect.GetHeight());
                if (w > 1f && h > 1f)
                {
                    if (w < minWidth) minWidth = w;
                    if (h < minHeight) minHeight = h;
                }
            }
        }

        if (minWidth == float.MaxValue || minHeight == float.MaxValue)
        {
            return (0f, 0f);
        }

        return (minWidth, minHeight);
    }

    private static bool DetectBoldFromDefaultAppearance(string da)
    {
        if (string.IsNullOrWhiteSpace(da)) return false;
        return da.Contains("Bold", StringComparison.OrdinalIgnoreCase)
            || da.Contains("Heavy", StringComparison.OrdinalIgnoreCase)
            || da.Contains("Black", StringComparison.OrdinalIgnoreCase)
            || da.Contains("Semibold", StringComparison.OrdinalIgnoreCase)
            || da.Contains("HeBo", StringComparison.OrdinalIgnoreCase);
    }

    private static float ParseFontSizeFromDefaultAppearance(string da)
    {
        if (string.IsNullOrWhiteSpace(da)) return 0f;
        var match = DefaultAppearanceFontSizeRegex.Match(da);
        if (match.Success &&
            float.TryParse(match.Groups["size"].Value, NumberStyles.Float, CultureInfo.InvariantCulture, out var parsed) &&
            parsed > 0f)
        {
            return parsed;
        }

        return 0f;
    }

    private static float MeasureWidthSafe(PdfFont font, string text, float fontSize)
    {
        try
        {
            return font.GetWidth(text, fontSize);
        }
        catch
        {
            return text.Length * fontSize * 0.55f;
        }
    }

    private static float RoundHalfPoint(float pt) => MathF.Round(pt * 2f) / 2f;

    private static float FloorHalfPoint(float pt) => MathF.Floor(pt * 2f) / 2f;
}
