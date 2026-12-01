using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using EDGE.Infrastructure.Printing.Models;
using iText.Forms;
using iText.IO.Font.Constants;
using iText.IO.Image;
using iText.Kernel.Colors;
using iText.Kernel.Font;
using iText.Kernel.Geom;
using iText.Kernel.Pdf;
using iText.Kernel.Pdf.Canvas;
using Microsoft.Extensions.Logging;

namespace EDGE.Infrastructure.Printing.Services.Rendering;

/// <summary>
/// Cross-platform, zero-OS-font PDF coordinate overlay drawer backed by iText7 and built-in
/// PDF Type 1 Helvetica fonts (<see cref="StandardFonts.HELVETICA"/> / <see cref="StandardFonts.HELVETICA_BOLD"/>).
///
/// Designed as a drop-in replacement for PdfSharp's OS-font-dependent overlay drawing:
/// - Requires ZERO operating-system TrueType fonts or fontconfig in minimal Linux Docker containers.
/// - Flattens interactive AcroForm widget layers on official NTC PDF templates so empty form boxes
///   never obscure overlaid applicant details in browser/desktop PDF viewers.
/// - Isolates graphics state via <c>SaveState()</c>/<c>RestoreState()</c> on <c>NewContentStreamAfter()</c>
///   so template CTM transforms cannot shift text off-page.
/// - Preserves pixel-exact top-left coordinate parity with calibrated NTC form field maps.
/// </summary>
public static class ITextOverlayFieldDrawer
{
    public static byte[] RenderOverlays(
        Stream templateStream,
        IReadOnlyCollection<FieldOverlay>? overlays,
        OverlayDebugOptions? debugOptions = null,
        ILogger? logger = null)
    {
        if (templateStream == null)
        {
            throw new ArgumentNullException(nameof(templateStream));
        }

        if (templateStream.CanSeek)
        {
            templateStream.Position = 0;
        }

        debugOptions ??= new OverlayDebugOptions { Enabled = false };
        var sortedOverlays = (overlays ?? Array.Empty<FieldOverlay>())
            .Where(o => o != null && o.Field != null)
            .OrderBy(o => o.ZIndex)
            .ToList();

        using var outputStream = new MemoryStream();
        var writerProps = new WriterProperties().SetFullCompressionMode(false);

        using (var reader = new PdfReader(templateStream))
        {
            reader.SetUnethicalReading(true);
            using var writer = new PdfWriter(outputStream, writerProps);
            using var pdfDoc = new PdfDocument(reader, writer);

            // Flatten interactive AcroForm fields (e.g. on ntc-1-03, 1-04, 1-09, 1-11, 1-18, 1-24, 1-25)
            // so blank interactive widget annotations cannot render above our overlaid values.
            TryFlattenTemplateAcroForm(pdfDoc, logger);

            int pageCount = pdfDoc.GetNumberOfPages();
            if (pageCount == 0)
            {
                return outputStream.ToArray();
            }

            var regularFont = PdfFontFactory.CreateFont(StandardFonts.HELVETICA);
            var boldFont = PdfFontFactory.CreateFont(StandardFonts.HELVETICA_BOLD);

            // Stamp overlays on page 1 (all calibrated NTC flat form templates target page index 0).
            var page = pdfDoc.GetPage(1);
            var box = page.GetCropBox() ?? page.GetPageSize();
            float originX = box.GetLeft();
            float topY = box.GetTop();
            float pageWidth = box.GetWidth();
            float pageHeight = box.GetHeight();

            // IMPORTANT: wrapContentStreams: true inserts 'q' before existing page streams and 'Q' after them.
            // This isolates any unbalanced CTM (such as a Y-flip `1 0 0 -1 0 H cm` left open by Word/Adobe PDF exports)
            // so overlaid text and checkboxes ALWAYS draw upright in clean page coordinates and are never mirrored.
            var canvas = new PdfCanvas(page, true);
            canvas.SaveState();

            try
            {
                if (debugOptions.Enabled && debugOptions.DrawGrid)
                {
                    DrawDebugGrid(canvas, regularFont, originX, topY, pageWidth, pageHeight, debugOptions);
                }

                int failedCount = 0;
                foreach (var overlay in sortedOverlays)
                {
                    try
                    {
                        switch (overlay)
                        {
                            case TextFieldOverlay textOverlay:
                                DrawTextOverlay(canvas, regularFont, boldFont, originX, topY, textOverlay);
                                break;
                            case CheckboxFieldOverlay checkboxOverlay:
                                DrawCheckboxOverlay(canvas, originX, topY, checkboxOverlay);
                                break;
                            case ImageFieldOverlay imageOverlay:
                                DrawImageOverlay(canvas, originX, topY, imageOverlay);
                                break;
                        }

                        if (debugOptions.Enabled)
                        {
                            DrawFieldDebug(canvas, regularFont, boldFont, originX, topY, overlay, debugOptions);
                        }
                    }
                    catch (Exception ex)
                    {
                        failedCount++;
                        if (failedCount <= 5)
                        {
                            logger?.LogError(
                                ex,
                                "Failed to render iText7 PDF overlay '{FieldName}' ({OverlayType}).",
                                overlay.Field.Name,
                                overlay.GetType().Name);
                        }
                    }
                }

                if (failedCount > 0)
                {
                    logger?.LogWarning(
                        "Completed iText7 PDF overlay pass with {FailedCount} failed overlay(s) out of {TotalCount}.",
                        failedCount,
                        sortedOverlays.Count);
                }
            }
            finally
            {
                canvas.RestoreState();
            }
        }

        return outputStream.ToArray();
    }

    private static void TryFlattenTemplateAcroForm(PdfDocument pdfDoc, ILogger? logger)
    {
        try
        {
            var acroForm = PdfAcroForm.GetAcroForm(pdfDoc, false);
            if (acroForm != null)
            {
                var fields = acroForm.GetAllFormFields();
                if (fields != null && fields.Count > 0)
                {
                    acroForm.FlattenFields();
                }
            }
        }
        catch (Exception ex)
        {
            logger?.LogDebug(ex, "Could not flatten template AcroForm prior to overlay rendering; continuing with canvas overlay.");
        }
    }

    private static void DrawTextOverlay(
        PdfCanvas canvas,
        PdfFont regularFont,
        PdfFont boldFont,
        float originX,
        float topY,
        TextFieldOverlay textOverlay)
    {
        if (string.IsNullOrWhiteSpace(textOverlay.Text))
        {
            return;
        }

        var field = textOverlay.Field;
        var rawFormatted = TextFormatter.Apply(textOverlay.Text, field);
        var text = SanitizeForWinAnsi(rawFormatted);
        if (string.IsNullOrWhiteSpace(text))
        {
            return;
        }

        var font = field.IsBold ? boldFont : regularFont;
        float safeFontSize = (float)(field.FontSize > 0 ? field.FontSize : 8.0);
        var color = ResolveColor(field.TextColor);

        if (field.Width.HasValue && field.Height.HasValue && field.Height.Value > safeFontSize * 1.8)
        {
            DrawMultiLineText(canvas, font, safeFontSize, color, originX, topY, text, field);
            return;
        }

        float fontSize = safeFontSize;
        float minFontSize = (float)(field.MinFontSize.HasValue && field.MinFontSize.Value > 0 ? field.MinFontSize.Value : 5.5);
        float textWidth = font.GetWidth(text, fontSize);

        if (field.Width.HasValue && textWidth > (float)field.Width.Value)
        {
            float maxWidth = (float)field.Width.Value;
            while (fontSize > minFontSize && textWidth > maxWidth)
            {
                fontSize -= 0.5f;
                textWidth = font.GetWidth(text, fontSize);
            }

            if (textWidth > maxWidth && text.Length > 4)
            {
                while (text.Length > 3 && font.GetWidth(text + "...", fontSize) > maxWidth)
                {
                    text = text[..^1];
                }
                text += "...";
                textWidth = font.GetWidth(text, fontSize);
            }
        }

        double drawX;
        if (field.Width.HasValue)
        {
            double width = field.Width.Value;
            double boxLeft = IsCentered(field.Anchor)
                ? field.X - (width / 2.0)
                : field.X;

            drawX = field.HorizontalAlignment switch
            {
                HorizontalAlignment.Center => boxLeft + ((width - textWidth) / 2.0),
                HorizontalAlignment.Right => boxLeft + (width - textWidth),
                _ => boxLeft
            };
        }
        else
        {
            drawX = IsCentered(field.Anchor)
                ? field.X - (textWidth / 2.0)
                : field.X;
        }

        float pdfX = originX + (float)drawX;
        float pdfY = topY - (float)field.Y;

        canvas.SaveState();
        canvas.SetFillColor(color);
        canvas.BeginText();
        canvas.SetFontAndSize(font, fontSize);
        canvas.MoveText(pdfX, pdfY);
        canvas.ShowText(text);
        canvas.EndText();
        canvas.RestoreState();
    }

    private static void DrawMultiLineText(
        PdfCanvas canvas,
        PdfFont font,
        float fontSize,
        Color color,
        float originX,
        float topY,
        string text,
        PdfField field)
    {
        float maxWidth = (float)field.Width!.Value;
        double maxHeight = field.Height!.Value;
        double startX = field.X;
        double currentY = field.Y;
        double lineHeight = (field.FontSize > 0 ? field.FontSize : fontSize) * 1.25;

        var paragraphs = text.Replace("\r\n", "\n").Replace('\r', '\n').Split('\n');

        canvas.SaveState();
        canvas.SetFillColor(color);

        foreach (var paragraph in paragraphs)
        {
            var words = paragraph.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
            if (words.Length == 0)
            {
                currentY += lineHeight;
                if (currentY > field.Y + maxHeight) break;
                continue;
            }

            var currentLine = string.Empty;
            foreach (var word in words)
            {
                var testLine = string.IsNullOrEmpty(currentLine) ? word : $"{currentLine} {word}";
                if (font.GetWidth(testLine, fontSize) <= maxWidth)
                {
                    currentLine = testLine;
                }
                else
                {
                    if (!string.IsNullOrEmpty(currentLine))
                    {
                        DrawSingleLineAt(canvas, font, fontSize, originX + (float)startX, topY - (float)currentY, currentLine);
                        currentY += lineHeight;
                        if (currentY > field.Y + maxHeight)
                        {
                            canvas.RestoreState();
                            return;
                        }
                    }
                    currentLine = word;
                }
            }

            if (!string.IsNullOrEmpty(currentLine))
            {
                DrawSingleLineAt(canvas, font, fontSize, originX + (float)startX, topY - (float)currentY, currentLine);
                currentY += lineHeight;
                if (currentY > field.Y + maxHeight)
                {
                    canvas.RestoreState();
                    return;
                }
            }
        }

        canvas.RestoreState();
    }

    private static void DrawSingleLineAt(PdfCanvas canvas, PdfFont font, float fontSize, float pdfX, float pdfY, string text)
    {
        canvas.BeginText();
        canvas.SetFontAndSize(font, fontSize);
        canvas.MoveText(pdfX, pdfY);
        canvas.ShowText(text);
        canvas.EndText();
    }

    private static void DrawCheckboxOverlay(
        PdfCanvas canvas,
        float originX,
        float topY,
        CheckboxFieldOverlay checkboxOverlay)
    {
        var field = checkboxOverlay.Field;
        double w = field.Width.HasValue && field.Width.Value > 0 ? field.Width.Value : 6.4;
        double h = field.Height.HasValue && field.Height.Value > 0 ? field.Height.Value : 6.4;
        double cx = field.X + (w / 2.0);
        double cy = field.Y - (h / 2.0);

        canvas.SaveState();
        canvas.SetStrokeColor(ColorConstants.BLACK);
        canvas.SetFillColor(ColorConstants.BLACK);

        if (checkboxOverlay.DrawBox)
        {
            canvas.SetLineWidth(1.0f);
            canvas.Rectangle(originX + (float)field.X, topY - (float)field.Y, (float)w, (float)h);
            canvas.Stroke();
        }

        if (!checkboxOverlay.IsChecked)
        {
            canvas.RestoreState();
            return;
        }

        double size = Math.Min(w, h) * 0.38;

        switch (checkboxOverlay.Style)
        {
            case CheckboxStyle.Checkmark:
            {
                double x1 = cx - (size * 0.75);
                double y1 = cy - (size * 0.1);
                double x2 = cx - (size * 0.2);
                double y2 = cy + (size * 0.75);
                double x3 = cx + (size * 0.85);
                double y3 = cy - (size * 0.75);

                canvas.SetLineWidth(1.4f);
                canvas.SetLineCapStyle(PdfCanvasConstants.LineCapStyle.ROUND);
                canvas.SetLineJoinStyle(PdfCanvasConstants.LineJoinStyle.ROUND);
                canvas.MoveTo(originX + (float)x1, topY - (float)y1);
                canvas.LineTo(originX + (float)x2, topY - (float)y2);
                canvas.LineTo(originX + (float)x3, topY - (float)y3);
                canvas.Stroke();
                break;
            }
            case CheckboxStyle.X:
            {
                canvas.SetLineWidth(1.4f);
                canvas.MoveTo(originX + (float)(cx - size), topY - (float)(cy - size));
                canvas.LineTo(originX + (float)(cx + size), topY - (float)(cy + size));
                canvas.MoveTo(originX + (float)(cx - size), topY - (float)(cy + size));
                canvas.LineTo(originX + (float)(cx + size), topY - (float)(cy - size));
                canvas.Stroke();
                break;
            }
            case CheckboxStyle.FilledSquare:
            {
                float sqX = originX + (float)(cx - size);
                float sqY = topY - (float)(cy + size);
                float sqDim = (float)(size * 2.0);
                canvas.Rectangle(sqX, sqY, sqDim, sqDim);
                canvas.Fill();
                break;
            }
        }

        canvas.RestoreState();
    }

    private static void DrawImageOverlay(
        PdfCanvas canvas,
        float originX,
        float topY,
        ImageFieldOverlay imageOverlay)
    {
        if (imageOverlay.ImageBytes == null || imageOverlay.ImageBytes.Length == 0)
        {
            return;
        }

        var field = imageOverlay.Field;
        var imageData = ImageDataFactory.Create(imageOverlay.ImageBytes);
        float width = (float)(field.Width ?? imageData.GetWidth());
        float height = (float)(field.Height ?? imageData.GetHeight());
        float pdfX = originX + (float)field.X;
        float pdfY = topY - (float)(field.Y + height);

        canvas.AddImageFittedIntoRectangle(imageData, new Rectangle(pdfX, pdfY, width, height), false);
    }

    private static void DrawDebugGrid(
        PdfCanvas canvas,
        PdfFont font,
        float originX,
        float topY,
        float width,
        float height,
        OverlayDebugOptions options)
    {
        int spacing = Math.Max(1, options.GridSpacing);
        int majorSpacing = Math.Max(spacing, options.MajorGridSpacing);
        var minorColor = new DeviceRgb(180, 180, 180);
        var majorColor = new DeviceRgb(220, 50, 50);

        canvas.SaveState();
        for (int x = 0; x <= (int)width; x += spacing)
        {
            bool isMajor = x % majorSpacing == 0;
            canvas.SetStrokeColor(isMajor ? majorColor : minorColor);
            canvas.SetLineWidth(isMajor ? 0.6f : 0.3f);
            canvas.MoveTo(originX + x, topY);
            canvas.LineTo(originX + x, topY - height);
            canvas.Stroke();

            if (isMajor && x > 0)
            {
                canvas.SetFillColor(majorColor);
                DrawSingleLineAt(canvas, font, 6f, originX + x + 1, topY - 8, x.ToString(CultureInfo.InvariantCulture));
            }
        }

        for (int y = 0; y <= (int)height; y += spacing)
        {
            bool isMajor = y % majorSpacing == 0;
            canvas.SetStrokeColor(isMajor ? majorColor : minorColor);
            canvas.SetLineWidth(isMajor ? 0.6f : 0.3f);
            canvas.MoveTo(originX, topY - y);
            canvas.LineTo(originX + width, topY - y);
            canvas.Stroke();

            if (isMajor && y > 0)
            {
                canvas.SetFillColor(majorColor);
                DrawSingleLineAt(canvas, font, 6f, originX + 2, topY - (y - 2), y.ToString(CultureInfo.InvariantCulture));
            }
        }
        canvas.RestoreState();
    }

    private static void DrawFieldDebug(
        PdfCanvas canvas,
        PdfFont regularFont,
        PdfFont boldFont,
        float originX,
        float topY,
        FieldOverlay overlay,
        OverlayDebugOptions options)
    {
        var field = overlay.Field;
        canvas.SaveState();

        if (options.DrawBoundingBoxes)
        {
            canvas.SetStrokeColor(new DeviceRgb(0, 120, 215));
            canvas.SetLineWidth(0.5f);
            if (field.Width.HasValue)
            {
                float w = (float)field.Width.Value;
                float h = (float)(field.Height ?? field.FontSize + 2);
                double left = IsCentered(field.Anchor) ? field.X - (w / 2.0) : field.X;
                canvas.Rectangle(originX + (float)left, topY - (float)field.Y, w, h);
                canvas.Stroke();
            }
        }

        if (options.DrawCrosshair)
        {
            canvas.SetStrokeColor(new DeviceRgb(255, 0, 0));
            canvas.SetLineWidth(0.5f);
            canvas.MoveTo(originX + (float)(field.X - 4), topY - (float)field.Y);
            canvas.LineTo(originX + (float)(field.X + 4), topY - (float)field.Y);
            canvas.MoveTo(originX + (float)field.X, topY - (float)(field.Y - 4));
            canvas.LineTo(originX + (float)field.X, topY - (float)(field.Y + 4));
            canvas.Stroke();
        }

        if (options.DrawFieldNames || options.DrawCoordinates)
        {
            string labelText = (options.DrawFieldNames, options.DrawCoordinates) switch
            {
                (true, true) => $"{field.Name} ({field.X:F0},{field.Y:F0})",
                (true, false) => field.Name,
                _ => $"({field.X:F0},{field.Y:F0})"
            };

            canvas.SetFillColor(new DeviceRgb(0, 100, 0));
            DrawSingleLineAt(canvas, boldFont, 5.5f, originX + (float)(field.X + 3), topY - (float)(field.Y - 2), SanitizeForWinAnsi(labelText));
        }

        canvas.RestoreState();
    }

    private static Color ResolveColor(string? textColor)
    {
        if (!string.IsNullOrWhiteSpace(textColor))
        {
            var hex = textColor.TrimStart('#');
            if (hex.Length == 6 &&
                byte.TryParse(hex[..2], NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var r) &&
                byte.TryParse(hex.Substring(2, 2), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var g) &&
                byte.TryParse(hex[4..], NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var b))
            {
                return new DeviceRgb(r, g, b);
            }
        }

        return ColorConstants.BLACK;
    }

    private static bool IsCentered(PdfAnchor anchor) =>
        anchor is PdfAnchor.Center or PdfAnchor.BaselineCenter;

    /// <summary>
    /// Normalizes text to WinAnsi-safe characters (preserving Latin-1 accents like Ñ/ñ)
    /// while replacing common non-WinAnsi glyphs (e.g. ₱, smart quotes, em/en dashes)
    /// so StandardFonts.HELVETICA never drops characters.
    /// </summary>
    private static string SanitizeForWinAnsi(string? input)
    {
        if (string.IsNullOrEmpty(input))
        {
            return string.Empty;
        }

        var sb = new StringBuilder(input.Length);
        foreach (var ch in input)
        {
            switch (ch)
            {
                case '\r':
                case '\n':
                    sb.Append(ch);
                    break;
                case '\t':
                case '\u00A0': // NBSP
                    sb.Append(' ');
                    break;
                case '\u20B1': // Philippine Peso sign ₱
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
                case '\u2022': // Bullet
                    sb.Append('*');
                    break;
                case '\u2026': // Ellipsis
                    sb.Append("...");
                    break;
                default:
                    if (!char.IsControl(ch))
                    {
                        // Standard Latin-1 printable characters (U+0020..U+00FF) map directly into WinAnsi
                        sb.Append(ch <= 0x00FF ? ch : '?');
                    }
                    break;
            }
        }

        return sb.ToString();
    }
}
