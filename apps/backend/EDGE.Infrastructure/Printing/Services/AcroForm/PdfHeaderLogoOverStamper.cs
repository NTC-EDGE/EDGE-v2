using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using EDGE.Application.Common.Interfaces;
using iText.IO.Image;
using iText.Kernel.Colors;
using iText.Kernel.Geom;
using iText.Kernel.Pdf;
using iText.Kernel.Pdf.Canvas;
using iText.Kernel.Pdf.Canvas.Parser;
using iText.Kernel.Pdf.Canvas.Parser.Data;
using iText.Kernel.Pdf.Canvas.Parser.Listener;

namespace EDGE.Infrastructure.Printing.Services.AcroForm;

public sealed record DetectedHeaderLogoSlots(
    Rectangle? LeftSealRect,
    Rectangle? AgencySealRect,
    IReadOnlyList<Rectangle> AllDetectedRects);

/// <summary>
/// Dynamically detects header logo Image XObjects on Page 1 of AcroForm / Flat PDF templates
/// using iText7's PdfCanvasProcessor, masks the baked-in seal cleanly, and stamps custom
/// configured logos (e.g., Bagong Pilipinas replacing PH Seal, or an updated NTC Seal).
/// No-ops completely when no custom logos are configured so default templates remain untouched.
/// </summary>
public static class PdfHeaderLogoOverStamper
{
    public static bool HasAnyCustomLogo(ReportLogoBundle? logos) =>
        logos != null && (logos.LeftSeal.IsCustom || logos.AgencySeal.IsCustom);

    public static DetectedHeaderLogoSlots DetectHeaderLogoSlots(
        PdfPage page,
        IReadOnlyList<Rectangle>? exclusionRects = null)
    {
        var pageSize = page.GetPageSize();
        var listener = new HeaderLogoImageListener(pageSize, exclusionRects);
        var processor = new PdfCanvasProcessor(listener);
        processor.ProcessPageContent(page);

        var deduplicated = DeduplicateOverlappingRects(listener.Rects);
        var pageWidth = pageSize.GetWidth();

        Rectangle? leftRect = deduplicated
            .Where(r => GetCenterX(r) < pageWidth * 0.45f)
            .OrderByDescending(r => r.GetY()) // Prefer topmost header row
            .ThenBy(r => r.GetX())
            .FirstOrDefault();

        Rectangle? rightRect = deduplicated
            .Where(r => GetCenterX(r) > pageWidth * 0.55f)
            .OrderByDescending(r => r.GetY())
            .ThenByDescending(r => r.GetX())
            .FirstOrDefault();

        // Single centered agency emblem fallback (e.g., templates with only 1 centered NTC seal)
        if (leftRect == null && rightRect == null && deduplicated.Count > 0)
        {
            var centered = deduplicated
                .OrderByDescending(r => r.GetY())
                .FirstOrDefault();
            if (centered != null)
            {
                rightRect = centered;
            }
        }

        return new DetectedHeaderLogoSlots(leftRect, rightRect, deduplicated);
    }

    public static void ApplyToPdfDocument(
        PdfDocument pdfDoc,
        ReportLogoBundle? logos,
        IReadOnlyList<Rectangle>? exclusionRects = null,
        Rectangle? fallbackLeftRect = null,
        Rectangle? fallbackRightRect = null)
    {
        if (!HasAnyCustomLogo(logos) || pdfDoc.GetNumberOfPages() < 1)
        {
            return;
        }

        try
        {
            var page = pdfDoc.GetFirstPage();
            var detected = DetectHeaderLogoSlots(page, exclusionRects);

            var leftRect = detected.LeftSealRect ?? fallbackLeftRect;
            var rightRect = detected.AgencySealRect ?? fallbackRightRect;

            if (leftRect == null && rightRect == null)
            {
                return;
            }

            var canvas = new PdfCanvas(page.NewContentStreamAfter(), page.GetResources(), pdfDoc);

            if (logos!.LeftSeal.IsCustom && logos.LeftSeal.Bytes.Length > 0 && leftRect != null)
            {
                MaskAndStampLogo(canvas, leftRect, logos.LeftSeal.Bytes);
            }

            if (logos.AgencySeal.IsCustom && logos.AgencySeal.Bytes.Length > 0 && rightRect != null)
            {
                MaskAndStampLogo(canvas, rightRect, logos.AgencySeal.Bytes);
            }
        }
        catch
        {
            // Never fail PDF generation if header logo over-stamping encounters an edge case
        }
    }

    public static byte[] ApplyToPdfBytes(
        byte[] pdfBytes,
        ReportLogoBundle? logos,
        IReadOnlyList<Rectangle>? exclusionRects = null,
        Rectangle? fallbackLeftRect = null,
        Rectangle? fallbackRightRect = null)
    {
        if (pdfBytes == null || pdfBytes.Length == 0 || !HasAnyCustomLogo(logos))
        {
            return pdfBytes ?? Array.Empty<byte>();
        }

        try
        {
            using var inStream = new MemoryStream(pdfBytes);
            using var outStream = new MemoryStream();
            using (var reader = new PdfReader(inStream))
            using (var writer = new PdfWriter(outStream))
            using (var pdfDoc = new PdfDocument(reader, writer))
            {
                ApplyToPdfDocument(pdfDoc, logos, exclusionRects, fallbackLeftRect, fallbackRightRect);
            }

            return outStream.ToArray();
        }
        catch
        {
            return pdfBytes;
        }
    }

    private static void MaskAndStampLogo(PdfCanvas canvas, Rectangle targetRect, byte[] logoBytes)
    {
        var imageData = ImageDataFactory.Create(logoBytes);
        var imgWidth = imageData.GetWidth();
        var imgHeight = imageData.GetHeight();
        if (imgWidth <= 0 || imgHeight <= 0) return;

        // Paint crisp white rectangle over baked-in template logo (1.5pt bleed covers antialiased edges)
        const float pad = 1.5f;
        canvas.SaveState();
        canvas.SetFillColor(ColorConstants.WHITE);
        canvas.Rectangle(
            targetRect.GetX() - pad,
            targetRect.GetY() - pad,
            targetRect.GetWidth() + (pad * 2f),
            targetRect.GetHeight() + (pad * 2f));
        canvas.Fill();

        // Aspect-fit custom seal centered inside targetRect
        var scale = Math.Min(targetRect.GetWidth() / imgWidth, targetRect.GetHeight() / imgHeight);
        var drawW = imgWidth * scale;
        var drawH = imgHeight * scale;
        var drawX = targetRect.GetX() + ((targetRect.GetWidth() - drawW) / 2f);
        var drawY = targetRect.GetY() + ((targetRect.GetHeight() - drawH) / 2f);

        canvas.AddImageFittedIntoRectangle(imageData, new Rectangle(drawX, drawY, drawW, drawH), false);
        canvas.RestoreState();
    }

    private static float GetCenterX(Rectangle r) => r.GetX() + (r.GetWidth() / 2f);

    private static List<Rectangle> DeduplicateOverlappingRects(List<Rectangle> rects)
    {
        var result = new List<Rectangle>();
        foreach (var candidate in rects)
        {
            bool duplicate = result.Any(existing =>
                Math.Abs(existing.GetX() - candidate.GetX()) < 6f &&
                Math.Abs(existing.GetY() - candidate.GetY()) < 6f &&
                Math.Abs(existing.GetWidth() - candidate.GetWidth()) < 10f &&
                Math.Abs(existing.GetHeight() - candidate.GetHeight()) < 10f);

            if (!duplicate)
            {
                result.Add(candidate);
            }
        }
        return result;
    }

    private sealed class HeaderLogoImageListener : IEventListener
    {
        private readonly float _pageWidth;
        private readonly float _pageHeight;
        private readonly float _minHeaderY;
        private readonly IReadOnlyList<Rectangle>? _exclusionRects;

        public List<Rectangle> Rects { get; } = new();

        public HeaderLogoImageListener(Rectangle pageSize, IReadOnlyList<Rectangle>? exclusionRects)
        {
            _pageWidth = pageSize.GetWidth();
            _pageHeight = pageSize.GetHeight();
            _minHeaderY = _pageHeight * 0.65f;
            _exclusionRects = exclusionRects;
        }

        public void EventOccurred(IEventData data, EventType type)
        {
            if (type != EventType.RENDER_IMAGE || data is not ImageRenderInfo renderInfo)
            {
                return;
            }

            var ctm = renderInfo.GetImageCtm();
            if (ctm == null) return;

            // Compute exact axis-aligned bounding box from unit square transformed by CTM
            float x00 = ctm.Get(Matrix.I31);
            float y00 = ctm.Get(Matrix.I32);
            float x10 = ctm.Get(Matrix.I11) + x00;
            float y10 = ctm.Get(Matrix.I12) + y00;
            float x01 = ctm.Get(Matrix.I21) + x00;
            float y01 = ctm.Get(Matrix.I22) + y00;
            float x11 = ctm.Get(Matrix.I11) + ctm.Get(Matrix.I21) + x00;
            float y11 = ctm.Get(Matrix.I12) + ctm.Get(Matrix.I22) + y00;

            float minX = Math.Min(Math.Min(x00, x10), Math.Min(x01, x11));
            float maxX = Math.Max(Math.Max(x00, x10), Math.Max(x01, x11));
            float minY = Math.Min(Math.Min(y00, y10), Math.Min(y01, y11));
            float maxY = Math.Max(Math.Max(y00, y10), Math.Max(y01, y11));

            float w = maxX - minX;
            float h = maxY - minY;

            // Keep only header-zone, seal-proportioned graphics (ignore full-page scans, wide banners, tiny icons)
            if (minY < _minHeaderY) return;
            if (w < 16f || h < 16f) return;
            if (w > _pageWidth * 0.30f || h > _pageHeight * 0.25f) return;

            float aspect = w / h;
            if (aspect < 0.60f || aspect > 1.65f) return;

            var rect = new Rectangle(minX, minY, w, h);

            // Exclude known photo / QR widget boxes so we never overwrite an applicant photo or QR code
            if (_exclusionRects != null)
            {
                float cx = minX + (w / 2f);
                float cy = minY + (h / 2f);
                foreach (var ex in _exclusionRects)
                {
                    if (ex == null) continue;
                    if (cx >= ex.GetX() - 4f && cx <= ex.GetX() + ex.GetWidth() + 4f &&
                        cy >= ex.GetY() - 4f && cy <= ex.GetY() + ex.GetHeight() + 4f)
                    {
                        return;
                    }
                }
            }

            Rects.Add(rect);
        }

        public ICollection<EventType> GetSupportedEvents() => new[] { EventType.RENDER_IMAGE };
    }
}
