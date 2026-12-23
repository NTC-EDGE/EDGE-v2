using System;
using System.IO;
using System.Linq;
using EDGE.Application.Common.Interfaces;
using EDGE.Infrastructure.Printing.Models;
using iText.Forms;
using iText.IO.Font.Constants;
using iText.Kernel.Colors;
using iText.Kernel.Font;
using iText.Kernel.Geom;
using iText.Kernel.Pdf;
using iText.Kernel.Pdf.Canvas;
using iText.Layout;
using iText.Layout.Element;
using iText.Layout.Properties;

namespace EDGE.Infrastructure.Printing.Services.AcroForm;

/// <summary>
/// Fills the official NTC Official Receipt (Accountable Form No. 51) AcroForm PDF template (or_portrait-template.pdf)
/// directly preserving the authentic Republic of the Philippines seal, NTC logo, official typography,
/// and security paper markings.
/// </summary>
public static class OfficialReceiptAcroFormFiller
{
    public static byte[] Fill(
        byte[] templateBytes,
        OfficialReceiptModel model,
        string? verificationPortalBaseUrl = null,
        ReportLogoBundle? logos = null)
    {
        if (templateBytes == null || templateBytes.Length == 0)
        {
            throw new ArgumentException("Template bytes cannot be null or empty.", nameof(templateBytes));
        }

        model ??= new OfficialReceiptModel();

        using var inStream = new MemoryStream(templateBytes);
        using var outStream = new MemoryStream();

        using (var reader = new PdfReader(inStream).SetUnethicalReading(true))
        using (var writer = new PdfWriter(outStream))
        using (var pdfDoc = new PdfDocument(reader, writer))
        {
            var form = PdfAcroForm.GetAcroForm(pdfDoc, true);
            if (form != null)
            {
                var fontCache = new AcroFormFontCache();
                SetField(form, "ORNumber", model.ReceiptNo, fontCache);
                SetField(form, "DateCreated", model.Date, fontCache);
                SetField(form, "ApplicantName", model.Payor, fontCache);

                string amountStr = model.TotalAmount.HasValue && model.TotalAmount.Value > 0 ? model.TotalAmount.Value.ToString("N2") : string.Empty;
                SetField(form, "Amount", amountStr, fontCache);
                SetField(form, "Total", amountStr, fontCache);
                SetField(form, "AmountInWords", model.AmountInWords, fontCache);

                var safeItems = (model.Items ?? new System.Collections.Generic.List<OfficialReceiptItem>())
                    .Where(i => i != null);
                var details = string.Join(
                    "; ",
                    safeItems
                        .Select(i => i.Amount.HasValue && i.Amount.Value > 0
                            ? $"{i.NatureOfCollection}: PHP {i.Amount.Value:N2}"
                            : i.NatureOfCollection)
                        .Where(s => !string.IsNullOrWhiteSpace(s)));
                SetField(form, "DetailsOfPayment", !string.IsNullOrWhiteSpace(details) ? details : "Assessment & Regulatory Fees", fontCache);
                SetField(form, "Cashier", model.CollectingOfficer ?? "Collecting Officer", fontCache);

                var hasTitleField = form.GetField("CashierPosition") != null
                    || form.GetField("CashierTitle") != null
                    || form.GetField("CollectingOfficerTitle") != null;
                if (hasTitleField && !string.IsNullOrWhiteSpace(model.CollectingOfficerTitle))
                {
                    SetField(form, "CashierPosition", model.CollectingOfficerTitle.Trim(), fontCache);
                    SetField(form, "CashierTitle", model.CollectingOfficerTitle.Trim(), fontCache);
                    SetField(form, "CollectingOfficerTitle", model.CollectingOfficerTitle.Trim(), fontCache);
                }

                Rectangle? cashierRect = null;
                var cashierField = form.GetField("Cashier");
                var cashierWidgets = cashierField?.GetWidgets();
                if (cashierWidgets != null && cashierWidgets.Count > 0)
                {
                    cashierRect = cashierWidgets[0].GetRectangle()?.ToRectangle();
                }

                // Payment mode checkboxes (CheckBox0: Cash, CheckBox1: Check)
                if (model.SelectedPaymentType == PaymentType.Cash)
                {
                    SetCheckboxChecked(form, "CheckBox0");
                }
                else if (model.SelectedPaymentType == PaymentType.Check || model.SelectedPaymentType == PaymentType.CheckOrPmo)
                {
                    SetCheckboxChecked(form, "CheckBox1");
                    SetField(form, "CheckDate", model.DateOfTreasuryWarrantCheckMoneyOrder, fontCache);
                }

                // Strip any stray push-button placeholder icons before flattening
                SignatoryImageHelper.RemoveAllPushButtonPlaceholders(form);

                // Flatten all fields to bake into the official government document
                form.FlattenFields();

                // Over-stamp custom Collecting Officer Official Title / Designation when configured
                if (!hasTitleField &&
                    !string.IsNullOrWhiteSpace(model.CollectingOfficerTitle) &&
                    !string.Equals(model.CollectingOfficerTitle.Trim(), "COLLECTING OFFICER", StringComparison.OrdinalIgnoreCase) &&
                    pdfDoc.GetNumberOfPages() >= 1)
                {
                    StampCustomCollectingOfficerTitlePortrait(pdfDoc.GetFirstPage(), pdfDoc, cashierRect, model.CollectingOfficerTitle.Trim());
                }
            }

            // Over-stamp custom configured header logos (e.g., Bagong Pilipinas / NTC Seal) if uploaded in Admin Settings
            if (PdfHeaderLogoOverStamper.HasAnyCustomLogo(logos) && pdfDoc.GetNumberOfPages() >= 1)
            {
                var pageSize = pdfDoc.GetFirstPage().GetPageSize();
                // or_portrait-template.pdf uses a full-page raster background; provide calibrated portrait header seal fallbacks
                var sealSize = Math.Min(54f, pageSize.GetWidth() * 0.145f);
                var sealY = pageSize.GetHeight() - sealSize - (pageSize.GetHeight() * 0.055f);
                var fallbackLeft = new Rectangle(pageSize.GetWidth() * 0.06f, sealY, sealSize, sealSize);
                var fallbackRight = new Rectangle(pageSize.GetWidth() - sealSize - (pageSize.GetWidth() * 0.06f), sealY, sealSize, sealSize);
                PdfHeaderLogoOverStamper.ApplyToPdfDocument(pdfDoc, logos, fallbackLeftRect: fallbackLeft, fallbackRightRect: fallbackRight);
            }

            // Stamp scannable verification QR code in bottom-left margin when receipt number is available
            StampVerificationQr(pdfDoc, model.ReceiptNo, verificationPortalBaseUrl, isLandscape: false);
        }

        return outStream.ToArray();
    }

    public static byte[] StampVerificationQrOnPdf(
        byte[] pdfBytes,
        string? receiptNo,
        string? verificationPortalBaseUrl = null,
        bool isLandscape = true,
        ReportLogoBundle? logos = null,
        string? collectingOfficerTitle = null)
    {
        bool needsQr = !string.IsNullOrWhiteSpace(receiptNo);
        bool needsLogos = PdfHeaderLogoOverStamper.HasAnyCustomLogo(logos);
        bool needsCustomTitle = isLandscape &&
            !string.IsNullOrWhiteSpace(collectingOfficerTitle) &&
            !string.Equals(collectingOfficerTitle.Trim(), "COLLECTING OFFICER", StringComparison.OrdinalIgnoreCase);
        if (pdfBytes == null || pdfBytes.Length == 0 || (!needsQr && !needsLogos && !needsCustomTitle))
        {
            return pdfBytes ?? Array.Empty<byte>();
        }

        try
        {
            using var inStream = new MemoryStream(pdfBytes);
            using var outStream = new MemoryStream();
            using (var reader = new PdfReader(inStream).SetUnethicalReading(true))
            using (var writer = new PdfWriter(outStream))
            using (var pdfDoc = new PdfDocument(reader, writer))
            {
                if (needsLogos)
                {
                    PdfHeaderLogoOverStamper.ApplyToPdfDocument(pdfDoc, logos);
                }
                if (needsCustomTitle && pdfDoc.GetNumberOfPages() >= 1)
                {
                    StampCustomCollectingOfficerTitleLandscape(pdfDoc.GetFirstPage(), pdfDoc, collectingOfficerTitle!.Trim());
                }
                if (needsQr)
                {
                    StampVerificationQr(pdfDoc, receiptNo, verificationPortalBaseUrl, isLandscape);
                }
            }
            return outStream.ToArray();
        }
        catch
        {
            return pdfBytes;
        }
    }

    private static void StampCustomCollectingOfficerTitlePortrait(
        PdfPage page,
        PdfDocument pdfDoc,
        Rectangle? cashierRect,
        string officialTitle)
    {
        try
        {
            var pageSize = page.GetPageSize();
            float bandX;
            float bandWidth;
            float bandY;
            const float bandHeight = 14f;

            if (cashierRect != null && cashierRect.GetWidth() > 30f)
            {
                bandX = Math.Max(10f, cashierRect.GetX() - 6f);
                bandWidth = Math.Min(pageSize.GetWidth() - bandX - 10f, cashierRect.GetWidth() + 12f);
                // Keep white mask strictly below the Cashier name baseline so printed name is never clipped
                float maxTop = cashierRect.GetY() - 1.0f;
                bandY = Math.Max(36f, maxTop - bandHeight);
            }
            else
            {
                // Calibrated Accountable Form No. 51 portrait (396 x 612pt): "COLLECTING OFFICER" sits in lower-right signatory block
                bandX = pageSize.GetWidth() * 0.47f;
                bandWidth = pageSize.GetWidth() * 0.47f;
                bandY = pageSize.GetHeight() * 0.125f;
            }

            DrawMaskedCenteredTitle(page, pdfDoc, new Rectangle(bandX, bandY, bandWidth, bandHeight), officialTitle, 7.5f);
        }
        catch
        {
            // Never fail receipt PDF generation if custom title stamp fails
        }
    }

    private static void StampCustomCollectingOfficerTitleLandscape(
        PdfPage page,
        PdfDocument pdfDoc,
        string officialTitle)
    {
        try
        {
            var pageSize = page.GetPageSize();
            // Landscape OR template (792 x 612pt): signature line at Top-Y=534.8 (Bottom-Y ≈ 77.2pt),
            // pre-printed "COLLECTING OFFICER" sits directly below the line around Bottom-Y 60..75pt, X=527..747pt.
            float scaleX = pageSize.GetWidth() / 792f;
            float scaleY = pageSize.GetHeight() / 612f;
            var rect = new Rectangle(522f * scaleX, 58f * scaleY, 230f * scaleX, 16f * scaleY);
            DrawMaskedCenteredTitle(page, pdfDoc, rect, officialTitle, 8.5f);
        }
        catch
        {
            // Never fail receipt PDF generation if custom title stamp fails
        }
    }

    private static void DrawMaskedCenteredTitle(
        PdfPage page,
        PdfDocument pdfDoc,
        Rectangle rect,
        string title,
        float maxFontSize)
    {
        var normalized = AcroFormTextFitHelper.NormalizeForPdfText(title);
        if (string.IsNullOrWhiteSpace(normalized)) return;

        var font = PdfFontFactory.CreateFont(StandardFonts.HELVETICA);
        float usableWidth = Math.Max(20f, rect.GetWidth() - 4f);
        float fontSize = maxFontSize;
        while (fontSize > 5.0f && font.GetWidth(normalized, fontSize) > usableWidth)
        {
            fontSize -= 0.4f;
        }

        var canvas = new PdfCanvas(page.NewContentStreamAfter(), page.GetResources(), pdfDoc);
        canvas.SaveState();
        canvas.SetFillColor(ColorConstants.WHITE);
        canvas.Rectangle(rect);
        canvas.Fill();
        canvas.RestoreState();

        using var layoutCanvas = new Canvas(canvas, page.GetPageSize());
        var p = new Paragraph(normalized)
            .SetFont(font)
            .SetFontSize(fontSize)
            .SetFontColor(ColorConstants.BLACK)
            .SetMargin(0)
            .SetPadding(0);

        float centerX = rect.GetX() + (rect.GetWidth() / 2f);
        float baselineY = rect.GetY() + Math.Max(1.5f, (rect.GetHeight() - fontSize) / 2f);
        layoutCanvas.ShowTextAligned(p, centerX, baselineY, TextAlignment.CENTER);
    }

    private static void StampVerificationQr(
        PdfDocument pdfDoc,
        string? receiptNo,
        string? verificationPortalBaseUrl,
        bool isLandscape)
    {
        if (string.IsNullOrWhiteSpace(receiptNo) || pdfDoc.GetNumberOfPages() < 1) return;

        var page = pdfDoc.GetFirstPage();
        var rawCode = $"NTC-OR-{receiptNo.Trim()}";
        var payload = QrCodeRenderHelper.BuildPayload(rawCode, verificationPortalBaseUrl);
        var rect = isLandscape
            ? new Rectangle(22f, 18f, 46f, 46f)
            : new Rectangle(18f, 18f, 44f, 44f);
        QrCodeRenderHelper.StampQrOnPdfPage(pdfDoc, page, rect, payload);
    }

    private static void SetField(PdfAcroForm form, string fieldName, string? value, AcroFormFontCache fontCache)
    {
        AcroFormTextFitHelper.SetFieldFitted(form, fieldName, value, fontCache);
    }

    private static void SetCheckboxChecked(PdfAcroForm form, string fieldName)
    {
        var field = form.GetField(fieldName);
        if (field == null) return;

        try
        {
            var states = field.GetAppearanceStates();
            var onState = states?.FirstOrDefault(s => !string.Equals(s, "Off", StringComparison.OrdinalIgnoreCase)) ?? "Yes";
            field.SetValue(onState);
        }
        catch
        {
            // Ignore checkbox appearance errors
        }
    }
}
