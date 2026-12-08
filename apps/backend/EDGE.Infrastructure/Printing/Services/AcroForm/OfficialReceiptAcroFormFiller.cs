using System;
using System.IO;
using System.Linq;
using EDGE.Application.Common.Interfaces;
using EDGE.Infrastructure.Printing.Models;
using iText.Forms;
using iText.Kernel.Geom;
using iText.Kernel.Pdf;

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

        using (var reader = new PdfReader(inStream))
        using (var writer = new PdfWriter(outStream))
        using (var pdfDoc = new PdfDocument(reader, writer))
        {
            var form = PdfAcroForm.GetAcroForm(pdfDoc, true);
            if (form != null)
            {
                SetField(form, "ORNumber", model.ReceiptNo);
                SetField(form, "DateCreated", model.Date);
                SetField(form, "ApplicantName", model.Payor);

                string amountStr = model.TotalAmount.HasValue && model.TotalAmount.Value > 0 ? model.TotalAmount.Value.ToString("N2") : string.Empty;
                SetField(form, "Amount", amountStr);
                SetField(form, "Total", amountStr);
                SetField(form, "AmountInWords", model.AmountInWords);

                var safeItems = (model.Items ?? new System.Collections.Generic.List<OfficialReceiptItem>())
                    .Where(i => i != null);
                var details = string.Join(
                    "; ",
                    safeItems
                        .Select(i => i.Amount.HasValue && i.Amount.Value > 0
                            ? $"{i.NatureOfCollection}: PHP {i.Amount.Value:N2}"
                            : i.NatureOfCollection)
                        .Where(s => !string.IsNullOrWhiteSpace(s)));
                SetField(form, "DetailsOfPayment", !string.IsNullOrWhiteSpace(details) ? details : "Assessment & Regulatory Fees");
                SetField(form, "Cashier", model.CollectingOfficer ?? "Collecting Officer");

                // Payment mode checkboxes (CheckBox0: Cash, CheckBox1: Check)
                if (model.SelectedPaymentType == PaymentType.Cash)
                {
                    SetCheckboxChecked(form, "CheckBox0");
                }
                else if (model.SelectedPaymentType == PaymentType.Check || model.SelectedPaymentType == PaymentType.CheckOrPmo)
                {
                    SetCheckboxChecked(form, "CheckBox1");
                    SetField(form, "CheckDate", model.DateOfTreasuryWarrantCheckMoneyOrder);
                }

                // Flatten all fields to bake into the official government document
                form.FlattenFields();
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
        ReportLogoBundle? logos = null)
    {
        bool needsQr = !string.IsNullOrWhiteSpace(receiptNo);
        bool needsLogos = PdfHeaderLogoOverStamper.HasAnyCustomLogo(logos);
        if (pdfBytes == null || pdfBytes.Length == 0 || (!needsQr && !needsLogos))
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
                if (needsLogos)
                {
                    PdfHeaderLogoOverStamper.ApplyToPdfDocument(pdfDoc, logos);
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

    private static void SetField(PdfAcroForm form, string fieldName, string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return;
        var field = form.GetField(fieldName);
        if (field != null)
        {
            try
            {
                field.SetValue(value);
            }
            catch
            {
                // Ignore individual AcroForm field write errors so the rest of the receipt still renders
            }
        }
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
