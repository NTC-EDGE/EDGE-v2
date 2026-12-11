using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using EDGE.Infrastructure.Printing.Models;
using EDGE.Infrastructure.Printing.Services.Initialization;
using iText.Forms;
using iText.IO.Font;
using iText.IO.Font.Constants;
using iText.IO.Image;
using iText.Kernel.Colors;
using iText.Kernel.Font;
using iText.Kernel.Geom;
using iText.Kernel.Pdf;
using iText.Kernel.Pdf.Canvas;
using Microsoft.Extensions.Logging;
using SkiaSharp;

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

            var (regularFont, boldFont, isUnicodeFont) = CreateOverlayFonts(logger);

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
                                DrawTextOverlay(canvas, regularFont, boldFont, isUnicodeFont, originX, topY, textOverlay);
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

    private static (PdfFont Regular, PdfFont Bold, bool IsUnicodeFont) CreateOverlayFonts(ILogger? logger)
    {
        try
        {
            var resolver = CrossPlatformPdfFontResolver.EnsureRegistered();
            var regularBytes = resolver.GetFont(CrossPlatformPdfFontResolver.FaceRegular);
            var boldBytes = resolver.GetFont(CrossPlatformPdfFontResolver.FaceBold) ?? regularBytes;

            if (regularBytes is { Length: > 0 } && boldBytes is { Length: > 0 })
            {
                var regularFont = PdfFontFactory.CreateFont(
                    regularBytes,
                    PdfEncodings.IDENTITY_H,
                    PdfFontFactory.EmbeddingStrategy.PREFER_EMBEDDED);
                var boldFont = PdfFontFactory.CreateFont(
                    boldBytes,
                    PdfEncodings.IDENTITY_H,
                    PdfFontFactory.EmbeddingStrategy.PREFER_EMBEDDED);
                return (regularFont, boldFont, true);
            }
        }
        catch (Exception ex)
        {
            logger?.LogWarning(ex, "Could not load Unicode TrueType font for iText7 overlay; falling back to WinAnsi Helvetica.");
        }

        return (
            PdfFontFactory.CreateFont(StandardFonts.HELVETICA),
            PdfFontFactory.CreateFont(StandardFonts.HELVETICA_BOLD),
            false);
    }

    private static void DrawTextOverlay(
        PdfCanvas canvas,
        PdfFont regularFont,
        PdfFont boldFont,
        bool isUnicodeFont,
        float originX,
        float topY,
        TextFieldOverlay textOverlay)
    {
        if (string.IsNullOrWhiteSpace(textOverlay.Text))
        {
            return;
        }

        var field = textOverlay.Field;
        var font = field.IsBold ? boldFont : regularFont;
        var rawFormatted = TextFormatter.Apply(textOverlay.Text, field);
        var text = isUnicodeFont
            ? SanitizeForUnicodeFont(rawFormatted, font)
            : SanitizeForWinAnsi(rawFormatted);
        if (string.IsNullOrWhiteSpace(text))
        {
            return;
        }

        float safeFontSize = (float)(field.FontSize > 0 ? field.FontSize : 8.0);
        float minFontSize = (float)(field.MinFontSize.HasValue && field.MinFontSize.Value > 0 ? field.MinFontSize.Value : 5.5);
        var color = ResolveColor(field.TextColor);

        // Multi-line wrapping activates only for genuinely tall boxes (>= 2.2x font size)
        // OR fields that explicitly request OverflowBehavior.Wrap. This prevents single-row
        // 15pt boxes (e.g. NTC 1-20 at 7.5pt) from accidentally wrapping onto the row below.
        bool isTallMultiRowBox = field.Width.HasValue && field.Height.HasValue && field.Height.Value >= safeFontSize * 2.2;
        bool isExplicitWrap = field.Width.HasValue && field.Height.HasValue && field.OverflowBehavior == OverflowBehavior.Wrap;

        if (isTallMultiRowBox)
        {
            DrawMultiLineText(canvas, font, safeFontSize, minFontSize, color, originX, topY, text, field);
            return;
        }

        if (isExplicitWrap)
        {
            // Compact single-row box with explicit Wrap (e.g. ~15pt tall address row on NTC 1-25):
            // 1. Try single-line shrink down to 6.0pt first for clean single-line legibility.
            // 2. If it still exceeds box width, render 2 compact lines at 5.5pt centered vertically inside the row
            //    so long Philippine addresses never lose City/Province to ellipsis truncation.
            float maxWidth = (float)field.Width!.Value;
            float compactSingleMin = Math.Max(minFontSize, 6.0f);
            if (font.GetWidth(text, compactSingleMin) > maxWidth && field.Height!.Value >= 12.0)
            {
                float twoLineSize = Math.Min(minFontSize, 5.5f);
                double twoLineLeading = Math.Min(twoLineSize * 1.15, field.Height.Value / 2.0);
                var compactField = field with
                {
                    Y = field.Y - (twoLineLeading * 0.62),
                    LineHeight = twoLineLeading
                };
                DrawMultiLineText(canvas, font, twoLineSize, twoLineSize, color, originX, topY, text, compactField, maxLinesOverride: 2);
                return;
            }
        }

        float fontSize = safeFontSize;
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

        double drawX = ResolveAlignedX(field, textWidth);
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

    private static double ResolveAlignedX(PdfField field, float textWidth)
    {
        if (field.Width.HasValue)
        {
            double width = field.Width.Value;
            double boxLeft = IsCentered(field.Anchor)
                ? field.X - (width / 2.0)
                : field.X;

            return field.HorizontalAlignment switch
            {
                HorizontalAlignment.Center => boxLeft + ((width - textWidth) / 2.0),
                HorizontalAlignment.Right => boxLeft + (width - textWidth),
                _ => boxLeft
            };
        }

        return IsCentered(field.Anchor)
            ? field.X - (textWidth / 2.0)
            : field.X;
    }

    private static void DrawMultiLineText(
        PdfCanvas canvas,
        PdfFont font,
        float startFontSize,
        float minFontSize,
        Color color,
        float originX,
        float topY,
        string text,
        PdfField field,
        int? maxLinesOverride = null)
    {
        float maxWidth = (float)field.Width!.Value;
        double maxHeight = field.Height!.Value;
        float fontSize = startFontSize;

        List<string> lines;
        double lineHeight;
        int maxLines;

        while (true)
        {
            lineHeight = field.LineHeight.HasValue && field.LineHeight.Value > 0
                ? field.LineHeight.Value
                : fontSize * 1.25;
            maxLines = maxLinesOverride
                ?? Math.Max(1, (int)Math.Floor((maxHeight + (lineHeight * 0.25)) / lineHeight));

            lines = WrapTextToLines(font, fontSize, maxWidth, text);
            if (lines.Count <= maxLines || fontSize <= minFontSize)
            {
                break;
            }

            fontSize = Math.Max(minFontSize, fontSize - 0.5f);
        }

        if (lines.Count > maxLines)
        {
            lines = lines.Take(maxLines).ToList();
            if (lines.Count > 0)
            {
                var last = lines[^1];
                while (last.Length > 3 && font.GetWidth(last + "...", fontSize) > maxWidth)
                {
                    last = last[..^1].TrimEnd();
                }
                lines[^1] = last.EndsWith("...", StringComparison.Ordinal) ? last : last + "...";
            }
        }

        double currentY = field.Y;
        canvas.SaveState();
        canvas.SetFillColor(color);

        foreach (var line in lines)
        {
            if (!string.IsNullOrEmpty(line))
            {
                float lineWidth = font.GetWidth(line, fontSize);
                double drawX = ResolveAlignedX(field, lineWidth);
                DrawSingleLineAt(canvas, font, fontSize, originX + (float)drawX, topY - (float)currentY, line);
            }
            currentY += lineHeight;
        }

        canvas.RestoreState();
    }

    private static List<string> WrapTextToLines(PdfFont font, float fontSize, float maxWidth, string text)
    {
        var result = new List<string>();
        var paragraphs = text.Replace("\r\n", "\n").Replace('\r', '\n').Split('\n');

        foreach (var paragraph in paragraphs)
        {
            var words = paragraph.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
            if (words.Length == 0)
            {
                result.Add(string.Empty);
                continue;
            }

            var currentLine = string.Empty;
            foreach (var rawWord in words)
            {
                var testLine = string.IsNullOrEmpty(currentLine) ? rawWord : $"{currentLine} {rawWord}";
                if (font.GetWidth(testLine, fontSize) <= maxWidth)
                {
                    currentLine = testLine;
                    continue;
                }

                if (!string.IsNullOrEmpty(currentLine))
                {
                    result.Add(currentLine);
                    currentLine = string.Empty;
                }

                // Handle a single token longer than maxWidth by slicing cleanly across lines
                if (font.GetWidth(rawWord, fontSize) > maxWidth)
                {
                    var remaining = rawWord;
                    while (remaining.Length > 0)
                    {
                        int take = remaining.Length;
                        while (take > 1 && font.GetWidth(remaining[..take], fontSize) > maxWidth)
                        {
                            take--;
                        }
                        if (take >= remaining.Length)
                        {
                            currentLine = remaining;
                            break;
                        }
                        result.Add(remaining[..take]);
                        remaining = remaining[take..];
                    }
                }
                else
                {
                    currentLine = rawWord;
                }
            }

            if (!string.IsNullOrEmpty(currentLine))
            {
                result.Add(currentLine);
            }
        }

        return result;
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
        float pad = (float)Math.Max(0, imageOverlay.Padding);
        float boxWidth = (float)(field.Width ?? 0);
        float boxHeight = (float)(field.Height ?? 0);

        byte[] renderBytes = imageOverlay.ImageBytes;
        if (imageOverlay.ScaleMode == ImageScaleMode.FillCrop && boxWidth > 4f && boxHeight > 4f)
        {
            renderBytes = CenterCropToAspectRatio(renderBytes, boxWidth / boxHeight) ?? renderBytes;
        }
        else if (!IsNativeITextRaster(renderBytes))
        {
            renderBytes = ConvertToPngBytes(renderBytes) ?? renderBytes;
        }

        var imageData = ImageDataFactory.Create(renderBytes);
        float imgW = imageData.GetWidth();
        float imgH = imageData.GetHeight();
        if (imgW <= 0 || imgH <= 0)
        {
            return;
        }

        float targetW = boxWidth > 0 ? boxWidth : imgW;
        float targetH = boxHeight > 0 ? boxHeight : imgH;

        float availW = Math.Max(2f, targetW - (pad * 2f));
        float availH = Math.Max(2f, targetH - (pad * 2f));
        float boxLeft = originX + (float)field.X + pad;
        float boxBottom = topY - (float)(field.Y + targetH) + pad;

        Rectangle drawRect;
        if (imageOverlay.ScaleMode == ImageScaleMode.FitCentered)
        {
            float scale = Math.Min(availW / imgW, availH / imgH);
            float drawW = imgW * scale;
            float drawH = imgH * scale;
            float drawX = boxLeft + ((availW - drawW) / 2f);
            float drawY = boxBottom + ((availH - drawH) / 2f);
            drawRect = new Rectangle(drawX, drawY, drawW, drawH);
        }
        else
        {
            drawRect = new Rectangle(boxLeft, boxBottom, availW, availH);
        }

        canvas.SaveState();
        canvas.AddImageFittedIntoRectangle(imageData, drawRect, false);
        canvas.RestoreState();
    }

    private static bool IsNativeITextRaster(byte[] bytes)
    {
        if (bytes.Length < 8) return false;
        bool isPng = bytes[0] == 0x89 && bytes[1] == 0x50 && bytes[2] == 0x4E && bytes[3] == 0x47;
        bool isJpeg = bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF;
        return isPng || isJpeg;
    }

    private static byte[]? ConvertToPngBytes(byte[] rawBytes)
    {
        try
        {
            using var bitmap = SKBitmap.Decode(rawBytes);
            if (bitmap == null || bitmap.Width <= 0 || bitmap.Height <= 0) return null;
            using var image = SKImage.FromBitmap(bitmap);
            using var encoded = image.Encode(SKEncodedImageFormat.Png, 95);
            return encoded?.ToArray();
        }
        catch
        {
            return null;
        }
    }

    private static byte[]? CenterCropToAspectRatio(byte[] rawBytes, float targetAspect)
    {
        if (targetAspect <= 0) return null;
        try
        {
            using var bitmap = SKBitmap.Decode(rawBytes);
            if (bitmap == null || bitmap.Width <= 0 || bitmap.Height <= 0) return null;

            float srcW = bitmap.Width;
            float srcH = bitmap.Height;
            float srcAspect = srcW / srcH;

            int cropX = 0;
            int cropY = 0;
            int cropW = bitmap.Width;
            int cropH = bitmap.Height;

            if (srcAspect > targetAspect + 0.01f)
            {
                cropW = Math.Max(1, (int)Math.Round(srcH * targetAspect));
                cropX = (bitmap.Width - cropW) / 2;
            }
            else if (srcAspect < targetAspect - 0.01f)
            {
                cropH = Math.Max(1, (int)Math.Round(srcW / targetAspect));
                // Bias slightly upward (1/3 from top) for portrait headshots so heads are never clipped
                cropY = Math.Max(0, (bitmap.Height - cropH) / 3);
            }

            // Cap output resolution at 600px on longest edge to keep PDFs lightweight and crisp
            int outW = cropW;
            int outH = cropH;
            const int maxDim = 600;
            if (outW > maxDim || outH > maxDim)
            {
                float shrink = Math.Min((float)maxDim / outW, (float)maxDim / outH);
                outW = Math.Max(1, (int)Math.Round(outW * shrink));
                outH = Math.Max(1, (int)Math.Round(outH * shrink));
            }

            using var dest = new SKBitmap(outW, outH);
            using (var skCanvas = new SKCanvas(dest))
            {
                skCanvas.Clear(SKColors.White);
                var srcRect = new SKRect(cropX, cropY, cropX + cropW, cropY + cropH);
                var dstRect = new SKRect(0, 0, outW, outH);
                using var paint = new SKPaint { FilterQuality = SKFilterQuality.High, IsAntialias = true };
                skCanvas.DrawBitmap(bitmap, srcRect, dstRect, paint);
            }

            using var image = SKImage.FromBitmap(dest);
            using var encoded = image.Encode(SKEncodedImageFormat.Jpeg, 92);
            return encoded?.ToArray();
        }
        catch
        {
            return null;
        }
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
    /// Preserves full Unicode characters supported by the embedded TrueType font (including Ñ/ñ,
    /// accented letters, technical symbols like °, ±, ², ³, µ, Ω, ≤, ≥, and ₱ when present in the font),
    /// gracefully substituting only glyphs absent from the resolved font face so tofu boxes never appear.
    /// </summary>
    private static string SanitizeForUnicodeFont(string? input, PdfFont font)
    {
        if (string.IsNullOrEmpty(input))
        {
            return string.Empty;
        }

        var sb = new StringBuilder(input.Length);
        foreach (var ch in input)
        {
            if (ch == '\r' || ch == '\n')
            {
                sb.Append(ch);
                continue;
            }

            if (ch == '\t' || ch == '\u00A0')
            {
                sb.Append(' ');
                continue;
            }

            if (char.IsControl(ch))
            {
                continue;
            }

            if (font.ContainsGlyph(ch))
            {
                sb.Append(ch);
                continue;
            }

            switch (ch)
            {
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
                case '\u2022':
                    sb.Append('*');
                    break;
                case '\u2026':
                    sb.Append("...");
                    break;
                default:
                    sb.Append('?');
                    break;
            }
        }

        return sb.ToString();
    }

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
