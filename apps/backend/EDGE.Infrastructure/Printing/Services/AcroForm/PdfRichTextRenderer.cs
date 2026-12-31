using System;
using EDGE.Infrastructure.Printing.Helpers;
using iText.IO.Font.Constants;
using iText.Kernel.Font;
using iText.Kernel.Geom;
using iText.Kernel.Pdf.Canvas;
using iText.Layout;
using iText.Layout.Element;

namespace EDGE.Infrastructure.Printing.Services.AcroForm;

/// <summary>
/// Shared iText 7 rich-text canvas renderer used by both SOA and Issued Document AcroForm fillers.
/// Renders bold, italic, underline, and hex-colored runs parsed by <see cref="SoaRichTextParser"/>
/// cleanly inside a target PDF field rectangle.
/// </summary>
internal static class PdfRichTextRenderer
{
    public static void DrawRichText(
        PdfCanvas pageCanvas,
        Rectangle rect,
        string rawMarkup,
        float maxFontSize = 7.5f,
        float minFontSize = 4.5f)
    {
        if (string.IsNullOrWhiteSpace(rawMarkup))
        {
            return;
        }

        var runs = SoaRichTextParser.Parse(rawMarkup.Trim());
        if (runs.Count == 0)
        {
            return;
        }

        var fontRegular = PdfFontFactory.CreateFont(StandardFonts.HELVETICA);
        var fontBold = PdfFontFactory.CreateFont(StandardFonts.HELVETICA_BOLD);
        var fontItalic = PdfFontFactory.CreateFont(StandardFonts.HELVETICA_OBLIQUE);
        var fontBoldItalic = PdfFontFactory.CreateFont(StandardFonts.HELVETICA_BOLDOBLIQUE);

        var paddedRect = new Rectangle(
            rect.GetX() + 2f,
            rect.GetY() + 1.5f,
            Math.Max(10f, rect.GetWidth() - 4f),
            Math.Max(8f, rect.GetHeight() - 3f));

        var plainText = SoaRichTextParser.StripFormatting(rawMarkup.Trim());
        float chosenSize = maxFontSize;
        for (float candidate = maxFontSize; candidate >= minFontSize; candidate -= 0.5f)
        {
            float lineHeight = candidate * 1.25f;
            int estimatedLines = 0;
            foreach (var rawLine in plainText.Split('\n'))
            {
                float lineWidth = fontRegular.GetWidth(rawLine, candidate);
                int wrapped = Math.Max(1, (int)Math.Ceiling((lineWidth + 2f) / paddedRect.GetWidth()));
                estimatedLines += wrapped;
            }
            if (estimatedLines * lineHeight <= paddedRect.GetHeight() + 1.5f)
            {
                chosenSize = candidate;
                break;
            }
            chosenSize = candidate;
        }

        var paragraph = new Paragraph()
            .SetMargin(0)
            .SetPadding(0)
            .SetMultipliedLeading(1.18f)
            .SetFontSize(chosenSize);

        foreach (var run in runs)
        {
            var normalized = AcroFormTextFitHelper.NormalizeForPdfText(run.Text);
            if (string.IsNullOrEmpty(normalized))
            {
                continue;
            }

            var chosenFont = (run.Bold, run.Italic) switch
            {
                (true, true) => fontBoldItalic,
                (true, false) => fontBold,
                (false, true) => fontItalic,
                _ => fontRegular
            };

            var textEl = new Text(normalized)
                .SetFont(chosenFont)
                .SetFontSize(chosenSize);

            if (run.Underline)
            {
                textEl.SetUnderline(0.6f, -1.2f);
            }

            var rgb = SoaRichTextParser.TryParseHexColor(run.ColorHex);
            if (rgb.HasValue)
            {
                textEl.SetFontColor(new iText.Kernel.Colors.DeviceRgb(rgb.Value.R, rgb.Value.G, rgb.Value.B));
            }
            else
            {
                textEl.SetFontColor(iText.Kernel.Colors.ColorConstants.BLACK);
            }

            paragraph.Add(textEl);
        }

        using var canvas = new Canvas(pageCanvas, paddedRect);
        canvas.Add(paragraph);
    }
}
