using System;
using System.Collections.Generic;
using iText.Barcodes;
using iText.Barcodes.Qrcode;
using iText.IO.Font.Constants;
using iText.Kernel.Colors;
using iText.Kernel.Font;
using iText.Kernel.Geom;
using iText.Kernel.Pdf;
using iText.Kernel.Pdf.Canvas;
using SkiaSharp;

namespace EDGE.Infrastructure.Printing.Services;

/// <summary>
/// Centralized QR code generator for both iText7 AcroForm PDFs (vector XObject)
/// and QuestPDF documents (crisp pixel-aligned PNG via SkiaSharp).
/// </summary>
public static class QrCodeRenderHelper
{
    public static string BuildPayload(string verificationCode, string? portalBaseUrl = null)
    {
        var cleanCode = string.IsNullOrWhiteSpace(verificationCode)
            ? "NTC-VERIFY-OFFICIAL"
            : verificationCode.Trim();

        if (!string.IsNullOrWhiteSpace(portalBaseUrl))
        {
            return VerificationUrlResolver.BuildVerificationUrlFromBase(cleanCode, portalBaseUrl);
        }

        return cleanCode;
    }

    /// <summary>
    /// Generates a crisp, scannable ISO/IEC 18004 PNG QR code image with a 4-module white quiet zone.
    /// Ideal for QuestPDF .Image(bytes) rendering.
    /// </summary>
    public static byte[] GenerateQrPngBytes(string payload, int minPixelSize = 220)
    {
        var safePayload = string.IsNullOrWhiteSpace(payload) ? "NTC-VERIFY-OFFICIAL" : payload.Trim();

        var hints = new Dictionary<EncodeHintType, object>
        {
            [EncodeHintType.ERROR_CORRECTION] = ErrorCorrectionLevel.M,
            [EncodeHintType.CHARACTER_SET] = "UTF-8"
        };

        var writer = new QRCodeWriter();
        var matrix = writer.Encode(safePayload, 0, 0, hints);
        int matrixWidth = matrix.GetWidth();
        int matrixHeight = matrix.GetHeight();

        const int quietZone = 4;
        int totalModulesW = matrixWidth + (quietZone * 2);
        int totalModulesH = matrixHeight + (quietZone * 2);
        int pixelsPerModule = Math.Max(4, (int)Math.Ceiling((double)minPixelSize / Math.Max(totalModulesW, totalModulesH)));

        int widthPx = totalModulesW * pixelsPerModule;
        int heightPx = totalModulesH * pixelsPerModule;

        using var bitmap = new SKBitmap(widthPx, heightPx);
        using (var canvas = new SKCanvas(bitmap))
        {
            canvas.Clear(SKColors.White);
            using var darkPaint = new SKPaint
            {
                Color = SKColors.Black,
                Style = SKPaintStyle.Fill,
                IsAntialias = false
            };

            for (int y = 0; y < matrixHeight; y++)
            {
                for (int x = 0; x < matrixWidth; x++)
                {
                    if (matrix.Get(x, y) != 0)
                    {
                        var rect = new SKRect(
                            (x + quietZone) * pixelsPerModule,
                            (y + quietZone) * pixelsPerModule,
                            (x + quietZone + 1) * pixelsPerModule,
                            (y + quietZone + 1) * pixelsPerModule);
                        canvas.DrawRect(rect, darkPaint);
                    }
                }
            }
        }

        using var image = SKImage.FromBitmap(bitmap);
        using var data = image.Encode(SKEncodedImageFormat.Png, 100);
        return data.ToArray();
    }

    /// <summary>
    /// Stamps a crisp vector QR code inside a white-framed box onto an iText7 PdfPage.
    /// </summary>
    public static void StampQrOnPdfPage(
        PdfDocument pdfDoc,
        PdfPage page,
        Rectangle rect,
        string payload,
        string? caption = null,
        bool drawBorder = true)
    {
        if (rect == null || rect.GetWidth() <= 5 || rect.GetHeight() <= 5) return;

        var safePayload = string.IsNullOrWhiteSpace(payload) ? "NTC-VERIFY-OFFICIAL" : payload.Trim();

        try
        {
            var canvas = new PdfCanvas(page.NewContentStreamAfter(), page.GetResources(), pdfDoc);
            canvas.SaveState();

            // Clean white background + subtle frame border so underlying artwork never bleeds through
            canvas.SetFillColor(ColorConstants.WHITE);
            if (drawBorder)
            {
                canvas.SetStrokeColor(new DeviceRgb(148, 163, 184));
                canvas.SetLineWidth(0.6f);
                canvas.Rectangle(rect);
                canvas.FillStroke();
            }
            else
            {
                canvas.Rectangle(rect);
                canvas.Fill();
            }

            var hasCaption = !string.IsNullOrWhiteSpace(caption) && rect.GetHeight() >= 42f;
            float captionReserve = hasCaption ? 9f : 0f;
            float pad = Math.Min(4.5f, Math.Max(2f, Math.Min(rect.GetWidth(), rect.GetHeight()) * 0.06f));

            var availableW = Math.Max(10f, rect.GetWidth() - (pad * 2f));
            var availableH = Math.Max(10f, rect.GetHeight() - (pad * 2f) - captionReserve);
            var squareSide = Math.Min(availableW, availableH);
            var squareX = rect.GetX() + ((rect.GetWidth() - squareSide) / 2f);
            var squareY = rect.GetY() + captionReserve + ((rect.GetHeight() - captionReserve - squareSide) / 2f);

            var hints = new Dictionary<EncodeHintType, object>
            {
                [EncodeHintType.ERROR_CORRECTION] = ErrorCorrectionLevel.M,
                [EncodeHintType.CHARACTER_SET] = "UTF-8"
            };
            var qr = new BarcodeQRCode(safePayload, hints);
            var formXObject = qr.CreateFormXObject(ColorConstants.BLACK, pdfDoc);

            var innerRect = new Rectangle(squareX, squareY, squareSide, squareSide);
            canvas.AddXObjectFittedIntoRectangle(formXObject, innerRect);

            if (hasCaption)
            {
                var font = PdfFontFactory.CreateFont(StandardFonts.HELVETICA_BOLD);
                const float fontSize = 5.2f;
                var label = caption!.Trim();
                var textWidth = font.GetWidth(label, fontSize);
                if (textWidth > rect.GetWidth() - 4f && label.Length > 14)
                {
                    label = label[..14];
                    textWidth = font.GetWidth(label, fontSize);
                }

                canvas.BeginText();
                canvas.SetFontAndSize(font, fontSize);
                canvas.SetFillColor(new DeviceRgb(51, 65, 85));
                canvas.MoveText(rect.GetX() + ((rect.GetWidth() - textWidth) / 2f), rect.GetY() + 2.5f);
                canvas.ShowText(label);
                canvas.EndText();
            }

            canvas.RestoreState();
        }
        catch
        {
            // Never fail PDF generation if QR rendering encounters an unexpected edge case
        }
    }
}
