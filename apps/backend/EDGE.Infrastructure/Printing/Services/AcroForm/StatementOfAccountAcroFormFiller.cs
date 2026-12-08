using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using EDGE.Application.Common.Interfaces;
using EDGE.Infrastructure.Printing.Models;
using iText.Forms;
using iText.IO.Image;
using iText.Kernel.Colors;
using iText.Kernel.Geom;
using iText.Kernel.Pdf;
using iText.Kernel.Pdf.Canvas;
using iText.Kernel.Pdf.Canvas.Parser;
using iText.Kernel.Pdf.Canvas.Parser.Data;
using iText.Kernel.Pdf.Canvas.Parser.Listener;
using iText.Layout;
using iText.Layout.Element;
using iText.Layout.Properties;

namespace EDGE.Infrastructure.Printing.Services.AcroForm;

/// <summary>
/// Fills the official NTC Statement of Account AcroForm PDF template (soa-report-template.pdf)
/// directly preserving the authentic Republic of the Philippines seal, NTC logo, official typography,
/// and pre-printed accountable form grid layout. When custom report logos are configured in Admin Settings,
/// dynamically masks and over-stamps the header seal boxes with the configured seal images.
/// </summary>
public static class StatementOfAccountAcroFormFiller
{
    public static byte[] Fill(
        byte[] templateBytes,
        StatementOfAccountModel model,
        ReportLogoBundle? logos = null,
        string? verificationPortalBaseUrl = null)
    {
        if (templateBytes == null || templateBytes.Length == 0)
        {
            throw new ArgumentException("Template bytes cannot be null or empty.", nameof(templateBytes));
        }

        using var inStream = new MemoryStream(templateBytes);
        using var outStream = new MemoryStream();

        using (var reader = new PdfReader(inStream))
        using (var writer = new PdfWriter(outStream))
        using (var pdfDoc = new PdfDocument(reader, writer))
        {
            var form = PdfAcroForm.GetAcroForm(pdfDoc, true);
            if (form != null)
            {
                // 1. Header Information
                SetField(form, "RCNo", model.AccountNo);
                SetField(form, "Name", model.PayorName);
                SetField(form, "Date", model.Date);
                SetField(form, "Particular1", model.Particular1Header ?? model.AccountNo);
                SetField(form, "NoYears1", model.Particular1PeriodCovered);

                // 2. Prepare Checkboxes (Transaction Types & Assessment/Endorsement)
                // Instead of setting "Yes" text on form fields, collect target coordinates and remove fields
                // so they are drawn as true square checkboxes with vector checkmarks on the canvas.
                var checkboxDefs = new (string FieldName, bool IsChecked, float DefaultX, float DefaultY, float DefaultW, float DefaultH, float BoxSize)[]
                {
                    ("New", model.IsNew, 125.5f, 696.7f, 13.7f, 13.7f, 8.5f),
                    ("Mod", model.IsMod, 197.8f, 696.3f, 13.7f, 13.7f, 8.5f),
                    ("Co", model.IsCo, 308.2f, 695.9f, 13.7f, 13.7f, 8.5f),
                    ("Ma", model.IsMa, 416.9f, 696.6f, 13.7f, 13.7f, 8.5f),
                    ("Ren", model.IsRen, 125.4f, 688.5f, 13.7f, 13.7f, 8.5f),
                    ("Dup", model.IsDup, 197.8f, 688.8f, 13.7f, 13.7f, 8.5f),
                    ("Cv", model.IsCv, 308.2f, 688.7f, 13.7f, 13.7f, 8.5f),
                    ("Roc", model.IsRoc, 416.9f, 688.7f, 13.7f, 13.7f, 8.5f),
                    ("Ms", model.IsMs, 308.2f, 681.2f, 13.7f, 13.7f, 8.5f),
                    ("Other1", model.IsOthersRroca, 197.8f, 681.2f, 13.7f, 13.7f, 8.5f),
                    ("Other2", model.IsOthers, 416.9f, 681.0f, 13.7f, 13.7f, 8.5f),
                    ("Assessment", model.IsForAssessmentOnly, 202.0f, 261.0f, 8.4f, 8.4f, 8.4f),
                    ("Endorsed", model.IsEndorsedForPayment, 363.3f, 260.3f, 8.4f, 8.4f, 8.4f),
                };

                var drawnCheckboxes = new System.Collections.Generic.List<(float X, float Y, float W, float H, float BoxSize, bool IsChecked)>();
                foreach (var cb in checkboxDefs)
                {
                    float x = cb.DefaultX, y = cb.DefaultY, w = cb.DefaultW, h = cb.DefaultH;
                    var field = form.GetField(cb.FieldName);
                    if (field != null)
                    {
                        var widgets = field.GetWidgets();
                        if (widgets.Count > 0)
                        {
                            var rect = widgets[0].GetRectangle().ToRectangle();
                            x = rect.GetX();
                            y = rect.GetY();
                            w = rect.GetWidth();
                            h = rect.GetHeight();
                        }
                        form.RemoveField(cb.FieldName);
                    }
                    drawnCheckboxes.Add((x, y, w, h, cb.BoxSize, cb.IsChecked));
                }

                if (!string.IsNullOrWhiteSpace(model.OthersText))
                {
                    SetField(form, "OtherText", model.OthersText);
                    SetField(form, "Other1Text", model.OthersText);
                    SetField(form, "Other2Text", model.OthersText);
                }

                // 4. Notes & Due Date
                SetField(form, "Today", model.PaymentDueDate ?? model.Date);

                // 5. Official Receipt (OR) Stamp Box
                if (!string.IsNullOrWhiteSpace(model.OrNo))
                {
                    SetField(form, "ORNumber", model.OrNo);
                    SetField(form, "ORAmount", model.OrAmount);
                    SetField(form, "ORDate", model.OrDate);
                    SetField(form, "ORBy", model.OrBy);
                }

                // 6. Signatures and Remarks
                // Capture signature placeholder rects and remove the empty button fields before flattening
                // so iText does not paint opaque grey rectangles over the signatory area.
                var preparedSigRect = SignatoryImageHelper.ExtractRectAndRemovePlaceholder(form, "PreparedBySignature");
                var approvedSigRect = SignatoryImageHelper.ExtractRectAndRemovePlaceholder(form, "ApprovedBySignature");

                SignatoryImageHelper.ClearFieldBackground(form, "PreparedBy");
                SignatoryImageHelper.ClearFieldBackground(form, "PreparedByPosition");
                SignatoryImageHelper.ClearFieldBackground(form, "ApprovedBy");
                SignatoryImageHelper.ClearFieldBackground(form, "ApprovedByPosition");

                SetField(form, "PreparedBy", model.PreparedByName ?? "EVALUATOR");
                SetField(form, "PreparedByPosition", model.PreparedByTitle ?? "Evaluator");
                SetField(form, "ApprovedBy", model.ApprovedByName ?? "CHIEF, EOD");
                SetField(form, "ApprovedByPosition", model.ApprovedByTitle ?? "Chief, Enforcement & Operations Division");

                if (!string.IsNullOrWhiteSpace(model.Remarks))
                {
                    SetField(form, "Remarks", model.Remarks);
                }

                // 7. Line Items in Fee Matrix
                FillLineItems(form, model);

                // Flatten all form fields to bake text permanently into the official template
                form.FlattenFields();

                // 8. Render genuine vector checkboxes (empty square or square with checkmark)
                var page = pdfDoc.GetFirstPage();
                var pageCanvas = new PdfCanvas(page);
                foreach (var cb in drawnCheckboxes)
                {
                    DrawCheckbox(pageCanvas, cb.X, cb.Y, cb.W, cb.H, cb.BoxSize, cb.IsChecked);
                }

                // 8B. Stamp staff e-signatures cleanly above signatory names when available
                var preparedSigBytes = model.PreparedBySignatureBytes
                    ?? SignatoryImageHelper.TryDecodeInlineSignatureBytes(model.PreparedBySignature);
                if (preparedSigBytes != null && preparedSigRect != null)
                {
                    // PreparedBy text sits at the bottom ~8.5pt of PreparedBySignature; place image strictly above it
                    var targetRect = new iText.Kernel.Geom.Rectangle(
                        preparedSigRect.GetX(),
                        preparedSigRect.GetY() + 8.5f,
                        preparedSigRect.GetWidth(),
                        Math.Max(10f, preparedSigRect.GetHeight() - 8.5f));
                    SignatoryImageHelper.StampSignatureCentered(pdfDoc, page, targetRect, preparedSigBytes);
                }

                var approvedSigBytes = model.ApprovedBySignatureBytes
                    ?? SignatoryImageHelper.TryDecodeInlineSignatureBytes(model.ApprovedBySignature);
                if (approvedSigBytes != null && approvedSigRect != null)
                {
                    // ApprovedBy text sits at the bottom ~9pt of ApprovedBySignature; place image strictly above it
                    var targetRect = new iText.Kernel.Geom.Rectangle(
                        approvedSigRect.GetX(),
                        approvedSigRect.GetY() + 9.0f,
                        approvedSigRect.GetWidth(),
                        Math.Max(10f, approvedSigRect.GetHeight() - 9.0f));
                    SignatoryImageHelper.StampSignatureCentered(pdfDoc, page, targetRect, approvedSigBytes);
                }
            }

            // 9. Render TOTAL amount in the TOTAL row (baseline y ≈ 316.5f, x ≈ 544.6f) ONLY when not already rendered by ORAmount
            if (string.IsNullOrWhiteSpace(model.OrNo) && model.TotalAmount.HasValue && model.TotalAmount.Value > 0)
            {
                var page = pdfDoc.GetFirstPage();
                var canvas = new PdfCanvas(page);
                using var layoutCanvas = new Canvas(canvas, page.GetPageSize());
                layoutCanvas.ShowTextAligned(
                    new Paragraph(model.TotalAmount.Value.ToString("N2"))
                        .SetFontSize(8.5f)
                        .SetBold(),
                    544.6f, 316.5f,
                    TextAlignment.RIGHT);
            }

            // 10. Over-stamp custom header logos if configured in Admin Report Branding settings
            if (logos != null && (logos.LeftSeal.IsCustom || logos.AgencySeal.IsCustom))
            {
                OverStampCustomHeaderLogos(pdfDoc, logos);
            }

            // 11. Stamp scannable verification QR code in clear bottom-right margin
            if (!model.IsAccountableFormOverlay && !string.IsNullOrWhiteSpace(model.AccountNo) && pdfDoc.GetNumberOfPages() >= 1)
            {
                var page = pdfDoc.GetFirstPage();
                var pageSize = page.GetPageSize();
                var rawCode = $"NTC-SOA-{model.AccountNo.Trim()}";
                var payload = QrCodeRenderHelper.BuildPayload(rawCode, verificationPortalBaseUrl);
                var qrRect = new Rectangle(Math.Max(24f, pageSize.GetWidth() - 92f), 28f, 52f, 52f);
                QrCodeRenderHelper.StampQrOnPdfPage(pdfDoc, page, qrRect, payload);
            }
        }

        return outStream.ToArray();
    }

    internal static IReadOnlyList<Rectangle> DetectHeaderImageRects(PdfPage page)
    {
        var pageSize = page.GetPageSize();
        var minHeaderY = pageSize.GetHeight() * 0.78f;
        var listener = new HeaderImageRectListener(minHeaderY, pageSize.GetWidth());
        var processor = new PdfCanvasProcessor(listener);
        processor.ProcessPageContent(page);
        return listener.Rects;
    }

    private static void OverStampCustomHeaderLogos(PdfDocument pdfDoc, ReportLogoBundle logos)
    {
        try
        {
            if (pdfDoc.GetNumberOfPages() < 1) return;

            var page = pdfDoc.GetFirstPage();
            var pageSize = page.GetPageSize();
            var detected = DetectHeaderImageRects(page);

            // Identify left and right header seal bounding boxes dynamically, falling back to A4 SOA header defaults
            var leftRect = detected
                .Where(r => r.GetX() + (r.GetWidth() / 2f) < pageSize.GetWidth() * 0.42f)
                .OrderBy(r => r.GetX())
                .FirstOrDefault()
                ?? new Rectangle(58f, pageSize.GetHeight() - 102f, 54f, 54f);

            var rightRect = detected
                .Where(r => r.GetX() + (r.GetWidth() / 2f) > pageSize.GetWidth() * 0.58f)
                .OrderByDescending(r => r.GetX())
                .FirstOrDefault()
                ?? new Rectangle(pageSize.GetWidth() - 112f, pageSize.GetHeight() - 102f, 54f, 54f);

            var canvas = new PdfCanvas(page.NewContentStreamAfter(), page.GetResources(), pdfDoc);

            if (logos.LeftSeal.IsCustom && logos.LeftSeal.Bytes.Length > 0)
            {
                MaskAndStampLogo(canvas, leftRect, logos.LeftSeal.Bytes);
            }

            if (logos.AgencySeal.IsCustom && logos.AgencySeal.Bytes.Length > 0)
            {
                MaskAndStampLogo(canvas, rightRect, logos.AgencySeal.Bytes);
            }
        }
        catch
        {
            // Never fail SOA PDF generation if header logo over-stamping fails
        }
    }

    private static void MaskAndStampLogo(PdfCanvas canvas, Rectangle targetRect, byte[] logoBytes)
    {
        var imageData = ImageDataFactory.Create(logoBytes);
        var imgWidth = imageData.GetWidth();
        var imgHeight = imageData.GetHeight();
        if (imgWidth <= 0 || imgHeight <= 0) return;

        // Paint crisp white rectangle over baked-in template logo (slight 1.5pt bleed to cleanly cover edges)
        const float pad = 1.5f;
        canvas.SaveState();
        canvas.SetFillColor(ColorConstants.WHITE);
        canvas.Rectangle(
            targetRect.GetX() - pad,
            targetRect.GetY() - pad,
            targetRect.GetWidth() + (pad * 2f),
            targetRect.GetHeight() + (pad * 2f));
        canvas.Fill();

        // Aspect-fit custom seal centered within targetRect
        var scale = Math.Min(targetRect.GetWidth() / imgWidth, targetRect.GetHeight() / imgHeight);
        var drawW = imgWidth * scale;
        var drawH = imgHeight * scale;
        var drawX = targetRect.GetX() + ((targetRect.GetWidth() - drawW) / 2f);
        var drawY = targetRect.GetY() + ((targetRect.GetHeight() - drawH) / 2f);

        canvas.AddImageFittedIntoRectangle(imageData, new Rectangle(drawX, drawY, drawW, drawH), false);
        canvas.RestoreState();
    }

    private sealed class HeaderImageRectListener : IEventListener
    {
        private readonly float _minHeaderY;
        private readonly float _pageWidth;
        public List<Rectangle> Rects { get; } = new();

        public HeaderImageRectListener(float minHeaderY, float pageWidth)
        {
            _minHeaderY = minHeaderY;
            _pageWidth = pageWidth;
        }

        public void EventOccurred(IEventData data, EventType type)
        {
            if (type != EventType.RENDER_IMAGE || data is not ImageRenderInfo renderInfo)
            {
                return;
            }

            var ctm = renderInfo.GetImageCtm();
            if (ctm == null) return;

            var x = ctm.Get(Matrix.I31);
            var y = ctm.Get(Matrix.I32);
            var w = Math.Abs(ctm.Get(Matrix.I11));
            var h = Math.Abs(ctm.Get(Matrix.I22));

            // Keep only header-sized seal graphics (ignore tiny 1px lines or full-page background scans)
            if (y >= _minHeaderY && w >= 18f && h >= 18f && w <= _pageWidth * 0.35f)
            {
                Rects.Add(new Rectangle(x, y, w, h));
            }
        }

        public ICollection<EventType> GetSupportedEvents() => new[] { EventType.RENDER_IMAGE };
    }

    private static void FillLineItems(PdfAcroForm form, StatementOfAccountModel model)
    {
        foreach (var item in model.Items)
        {
            if (item.SubTotal == null && item.Particular1.Fees == null)
            {
                continue;
            }

            string feeStr = item.SubTotal.HasValue && item.SubTotal.Value > 0
                ? item.SubTotal.Value.ToString("N2")
                : (item.Particular1.Amount.HasValue && item.Particular1.Amount.Value > 0
                    ? item.Particular1.Amount.Value.ToString("N2")
                    : (item.Particular1.Fees.HasValue && item.Particular1.Fees.Value > 0 ? item.Particular1.Fees.Value.ToString("N2") : string.Empty));

            var desc = (item.Description ?? string.Empty).ToLowerInvariant();
            var code = (item.Code ?? string.Empty).Trim();

            // Match by category and description
            if (item.Category == SoaCategory.Licenses)
            {
                if (desc.Contains("permit to purchase"))
                {
                    FillRow(form, 1, item.Particular1, "PermittoPurchase", feeStr);
                }
                else if (desc.Contains("filling") || desc.Contains("filing fee"))
                {
                    FillRow(form, 2, item.Particular1, "FilingFee", feeStr);
                }
                else if (desc.Contains("possess") || desc.Contains("storage"))
                {
                    FillRow(form, 3, item.Particular1, "PermittoPossessStorage", feeStr);
                }
                else if (desc.Contains("construction"))
                {
                    FillRow(form, 4, item.Particular1, "ConstructionPermitFee", feeStr);
                }
                else if (desc.Contains("radio station license"))
                {
                    FillRow(form, 5, item.Particular1, "RadioStationLicense", feeStr);
                }
                else if (desc.Contains("inspection"))
                {
                    FillRow(form, 6, item.Particular1, "InspectionFee", feeStr);
                }
                else if (desc.Contains("spectrum") || desc.Contains("suf"))
                {
                    FillRow(form, 7, item.Particular1, "SpectrumUsersFeeSUF", feeStr);
                }
                else if (desc.Contains("fine") || desc.Contains("penalty") || desc.Contains("surcharge"))
                {
                    FillRow(form, 9, item.Particular1, "FinesPenaltiesSurchargesSURRadioStationLicenseSURSpectrumUsersFeeSUF", feeStr);
                }
            }
            else if (item.Category == SoaCategory.Permits)
            {
                if (desc.Contains("permit fees") || desc.Contains("dealers"))
                {
                    FillRow(form, 10, item.Particular1, "PermitFeesDealersResellerServiceCenterSellTransferRECImport", feeStr);
                }
                else if (desc.Contains("inspection"))
                {
                    FillRow(form, 13, item.Particular1, "InspectionFee1", feeStr);
                }
                else if (desc.Contains("filling") || desc.Contains("filing"))
                {
                    FillRow(form, 14, item.Particular1, "FilingFee1", feeStr);
                }
                else if (desc.Contains("fine") || desc.Contains("penalty") || desc.Contains("surcharge"))
                {
                    FillRow(form, 15, item.Particular1, "FinesPenaltiesSurcharges", feeStr);
                }
            }
            else if (item.Category == SoaCategory.AmateurRoc)
            {
                if (desc.Contains("radio station license"))
                {
                    FillRow(form, 16, item.Particular1, "RadioOperatorsLicense", feeStr);
                }
                else if (desc.Contains("operator's cert") || desc.Contains("operator cert"))
                {
                    FillRow(form, 17, item.Particular1, "RadioOperatorsCert", feeStr);
                }
                else if (desc.Contains("application") || desc.Contains("filing fee"))
                {
                    FillRow(form, 18, item.Particular1, "ApplicationFeeFilingFee", feeStr);
                }
                else if (desc.Contains("seminar"))
                {
                    FillRow(form, 19, item.Particular1, "SeminarFee", feeStr);
                }
                else if (desc.Contains("fine") || desc.Contains("penalty") || desc.Contains("surcharge"))
                {
                    FillRow(form, 21, item.Particular1, "FinesPenaltiesSurchargesSURRadioStationLicense", feeStr);
                }
            }
            else // OtherApplication
            {
                if (desc.Contains("registration"))
                {
                    FillRow(form, 29, item.Particular1, "RegistrationFee", feeStr);
                }
                else if (desc.Contains("supervision"))
                {
                    FillRow(form, 22, item.Particular1, "SupervisionRegulationFee", feeStr);
                }
                else if (desc.Contains("verification") || desc.Contains("authentication"))
                {
                    FillRow(form, 23, item.Particular1, "VerificationFeeAuthenticationFees", feeStr);
                }
                else if (desc.Contains("examination"))
                {
                    FillRow(form, 24, item.Particular1, "ExaminationFee", feeStr);
                }
                else if (desc.Contains("clearance") || desc.Contains("certification"))
                {
                    FillRow(form, 25, item.Particular1, "ClearanceCertificationFee", feeStr);
                }
                else if (desc.Contains("modification"))
                {
                    FillRow(form, 26, item.Particular1, "ModificationFee", feeStr);
                }
                else if (desc.Contains("miscellaneous"))
                {
                    FillRow(form, 27, item.Particular1, "MiscellaneousIncome", feeStr);
                }
                else if (desc.Contains("stamp") || desc.Contains("dst"))
                {
                    FillRow(form, 28, item.Particular1, "DocumentaryStampTaxDST", feeStr);
                }
                else // Others
                {
                    FillRow(form, 30, item.Particular1, "OthersPENALTYFORLATEDELIVERY", feeStr);
                    if (!string.IsNullOrWhiteSpace(item.Description) && item.Description != "Others")
                    {
                        SetField(form, "OtherText", item.Description.Replace("Others:", "").Trim());
                    }
                }
            }
        }
    }

    private static void FillRow(PdfAcroForm form, int rowNum, StatementOfAccountFeeDetail detail, string totalField, string totalValue)
    {
        SetField(form, $"TableRow{rowNum}Col1", detail.NoOfYrs);
        SetField(form, $"TableRow{rowNum}Col2", detail.Percent);
        SetField(form, $"TableRow{rowNum}Col3", detail.NoOfUnits);
        SetField(form, $"TableRow{rowNum}Col4", detail.Fees.HasValue && detail.Fees.Value > 0 ? detail.Fees.Value.ToString("N2") : string.Empty);
        SetField(form, totalField, totalValue);
    }

    private static void SetField(PdfAcroForm form, string fieldName, string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return;
        var field = form.GetField(fieldName);
        if (field != null)
        {
            field.SetValue(value);
        }
    }

    private static void DrawCheckbox(PdfCanvas canvas, float x, float y, float w, float h, float boxSize, bool isChecked)
    {
        float bx = x + (w - boxSize) / 2f;
        float by = y + (h - boxSize) / 2f;

        canvas.SaveState();

        // 1. Draw square checkbox with clean border and white interior
        canvas.SetFillColor(iText.Kernel.Colors.ColorConstants.WHITE);
        canvas.SetStrokeColor(iText.Kernel.Colors.ColorConstants.BLACK);
        canvas.SetLineWidth(0.8f);
        canvas.Rectangle(bx, by, boxSize, boxSize);
        canvas.FillStroke();

        // 2. If checked, draw sharp black vector checkmark inside the square box
        if (isChecked)
        {
            canvas.SetLineWidth(1.3f);
            canvas.SetLineCapStyle(iText.Kernel.Pdf.Canvas.PdfCanvasConstants.LineCapStyle.ROUND);
            canvas.SetLineJoinStyle(iText.Kernel.Pdf.Canvas.PdfCanvasConstants.LineJoinStyle.ROUND);
            canvas.SetStrokeColor(iText.Kernel.Colors.ColorConstants.BLACK);
            canvas.MoveTo(bx + boxSize * 0.18f, by + boxSize * 0.48f);
            canvas.LineTo(bx + boxSize * 0.42f, by + boxSize * 0.20f);
            canvas.LineTo(bx + boxSize * 0.82f, by + boxSize * 0.80f);
            canvas.Stroke();
        }

        canvas.RestoreState();
    }
}
