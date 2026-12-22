using System;
using System.IO;
using System.Linq;
using EDGE.Infrastructure.Printing.Models;
using iText.Forms;
using iText.IO.Image;
using iText.Kernel.Geom;
using iText.Kernel.Pdf;
using iText.Kernel.Pdf.Canvas;

namespace EDGE.Infrastructure.Printing.Services.AcroForm;

/// <summary>
/// Fills the official NTC Order of Payment AcroForm PDF template (order-of-payment-template.pdf)
/// directly preserving the authentic Republic of the Philippines seal, NTC logo, official fonts,
/// borders, and pre-printed 2-up layout (Upper and Lower duplicate vouchers).
/// Note: The template's AcroForm fields already bind to both the Upper and Lower 2-up voucher
/// widget annotations simultaneously, ensuring identical and crisp vector rendering across both copies.
/// </summary>
public static class OrderOfPaymentAcroFormFiller
{

    public static byte[] Fill(
        byte[] templateBytes,
        OrderOfPaymentModel model,
        byte[]? agencySealBytes = null,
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
                var fontCache = new AcroFormFontCache();
                // Top Copy (AcroForm fields)
                SetField(form, "SerialNo", model.SerialNo, fontCache);
                SetField(form, "Date", model.Date, fontCache);
                // Regional Office - normalize so "Regional Office No. VII" or "VII" formats cleanly, or stays blank
                var regionFieldVal = string.IsNullOrWhiteSpace(model.RegionalOffice)
                    ? null
                    : (model.RegionalOffice.StartsWith("Regional Office", StringComparison.OrdinalIgnoreCase)
                        ? model.RegionalOffice.Replace("Regional Office No.", "", StringComparison.OrdinalIgnoreCase)
                                              .Replace("Regional Office", "", StringComparison.OrdinalIgnoreCase)
                                              .Trim()
                        : model.RegionalOffice.Trim());
                SetField(form, "Region", regionFieldVal, fontCache);
                SetField(form, "ApplicantName", model.PayorName, fontCache);
                SetField(form, "ApplicantAddress", model.PayorAddress, fontCache);
                SetField(form, "SOANumber", model.StatementOfAccountNo, fontCache);
                SetField(form, "Dated", model.StatementOfAccountDate, fontCache);
                SetField(form, "Purpose", model.Purpose, fontCache);
                SetField(form, "AmountInWords", model.AmountInWords, fontCache);

                string amountStr = model.Amount.HasValue && model.Amount.Value > 0
                    ? model.Amount.Value.ToString("N2")
                    : (model.TotalAmount.HasValue && model.TotalAmount.Value > 0 ? model.TotalAmount.Value.ToString("N2") : string.Empty);
                SetField(form, "Amount", amountStr, fontCache);

                // Bank details - populate only if bank accounts are provided; otherwise remain blank
                var primaryBank = model.BankAccounts?.FirstOrDefault(b => !string.IsNullOrWhiteSpace(b.BankName));
                if (primaryBank != null)
                {
                    string bankAmt = primaryBank.Amount.HasValue && primaryBank.Amount.Value > 0
                        ? primaryBank.Amount.Value.ToString("N2")
                        : amountStr;

                    SetField(form, "Bank", primaryBank.BankName, fontCache);
                    SetField(form, "BankNumber", primaryBank.No, fontCache);
                    SetField(form, "AmountBank", bankAmt, fontCache);
                }

                if (model.TotalAmount.HasValue && model.TotalAmount.Value > 0)
                {
                    SetField(form, "TotalAmount", model.TotalAmount.Value.ToString("N2"), fontCache);
                }

                // Official Receipt stamp section if paid
                if (!string.IsNullOrWhiteSpace(model.OrNo))
                {
                    SetField(form, "ORNumber", model.OrNo, fontCache);
                    SetField(form, "ORAmount", model.OrAmount, fontCache);
                    SetField(form, "ORDate", model.OrDate, fontCache);
                    SetField(form, "ORBy", model.OrBy, fontCache);
                }

                // Capture signature button placeholder rectangles and remove them before flattening
                // so iText does not paint opaque grey rectangles over the signatory area.
                var upperSigRect = SignatoryImageHelper.ExtractRectAndRemovePlaceholder(form, "AccountantSignature");
                var lowerSigRect = SignatoryImageHelper.ExtractRectAndRemovePlaceholder(form, "Accountant2Signature");

                // Capture printed Accountant name widget rects (upper & lower 2-up copies) so e-signature stamps strictly above them
                Rectangle? upperNameRect = null;
                Rectangle? lowerNameRect = null;
                var accountantWidgets = form.GetField("Accountant")?.GetWidgets();
                if (accountantWidgets != null)
                {
                    var rects = accountantWidgets
                        .Select(w => w.GetRectangle()?.ToRectangle())
                        .Where(r => r != null)
                        .OrderByDescending(r => r!.GetY())
                        .ToList();
                    if (rects.Count > 0) upperNameRect = rects[0];
                    if (rects.Count > 1) lowerNameRect = rects[1];
                }

                SignatoryImageHelper.ClearFieldBackground(form, "Accountant");
                SignatoryImageHelper.ClearFieldBackground(form, "AccountantPosition");

                SetField(form, "Accountant", model.CollectingOfficer ?? "Special Collecting Officer", fontCache);
                SetField(form, "AccountantPosition", model.CollectingOfficerPosition ?? "Special Collecting Officer", fontCache);

                // Strip any remaining unpopulated push-button placeholder widgets before flattening
                SignatoryImageHelper.RemoveAllPushButtonPlaceholders(form);

                // Flatten all AcroForm fields (automatically fills and bakes BOTH Upper and Lower 2-up copies)
                form.FlattenFields();

                // Stamp the official NTC Seal onto both Upper and Lower 2-up voucher headers
                StampNtcSeals(pdfDoc, agencySealBytes);

                // Stamp scannable verification QR code onto both Upper and Lower 2-up voucher copies
                StampVerificationQrs(pdfDoc, model.SerialNo, verificationPortalBaseUrl);

                // Stamp Collecting Officer / Accountant e-signature cleanly above the printed name on both copies if available
                var officerSigBytes = model.CollectingOfficerSignatureBytes
                    ?? SignatoryImageHelper.TryDecodeInlineSignatureBytes(model.CollectingOfficerSignature);
                if (officerSigBytes != null && pdfDoc.GetNumberOfPages() >= 1)
                {
                    var page = pdfDoc.GetPage(1);
                    if (upperSigRect != null)
                    {
                        var targetUpper = SignatoryImageHelper.ComputeSignatureRectAboveName(
                            upperSigRect,
                            upperNameRect,
                            fallbackBottomLift: 9.5f);
                        SignatoryImageHelper.StampSignatureCentered(pdfDoc, page, targetUpper, officerSigBytes);
                    }
                    if (lowerSigRect != null)
                    {
                        var targetLower = SignatoryImageHelper.ComputeSignatureRectAboveName(
                            lowerSigRect,
                            lowerNameRect,
                            fallbackBottomLift: 9.5f);
                        SignatoryImageHelper.StampSignatureCentered(pdfDoc, page, targetLower, officerSigBytes);
                    }
                }
            }
        }

        return outStream.ToArray();
    }

    private static void StampVerificationQrs(
        PdfDocument pdfDoc,
        string? serialNo,
        string? verificationPortalBaseUrl)
    {
        if (string.IsNullOrWhiteSpace(serialNo) || pdfDoc.GetNumberOfPages() < 1) return;

        var page = pdfDoc.GetPage(1);
        var rawCode = $"NTC-OP-{serialNo.Trim()}";
        var payload = QrCodeRenderHelper.BuildPayload(rawCode, verificationPortalBaseUrl);

        // Clean bottom-right margin on both Upper and Lower 2-up A5 copies (clear of centered AccountantSignature)
        var upperQrRect = new Rectangle(368f, 342f, 36f, 36f);
        var lowerQrRect = new Rectangle(368f, 86f, 36f, 36f);
        QrCodeRenderHelper.StampQrOnPdfPage(pdfDoc, page, upperQrRect, payload);
        QrCodeRenderHelper.StampQrOnPdfPage(pdfDoc, page, lowerQrRect, payload);
    }

    private static void StampNtcSeals(PdfDocument pdfDoc, byte[]? customAgencySealBytes = null)
    {
        try
        {
            if (pdfDoc.GetNumberOfPages() < 1) return;
            var sealBytes = (customAgencySealBytes != null && customAgencySealBytes.Length > 0)
                ? customAgencySealBytes
                : LoadNtcSealBytes();
            if (sealBytes == null || sealBytes.Length == 0) return;

            var page = pdfDoc.GetPage(1);
            var imageData = ImageDataFactory.Create(sealBytes);
            var canvas = new PdfCanvas(page.NewContentStreamAfter(), page.GetResources(), pdfDoc);

            // order-of-payment-template.pdf is A5 Portrait (419.528 x 595.276 pt), 2-up layout.
            // Top-left header seal region on each copy sits cleanly left of
            // "NATIONAL TELECOMMUNICATIONS COMMISSION / Regional Office No." (X ~ 59.3)
            // and directly above "General Fund" (Upper Y ~ 555.3, Lower Y ~ 299.7).
            const float sealSize = 25.0f;
            const float sealX = 21.0f;

            var upperRect = new Rectangle(sealX, 562.5f, sealSize, sealSize);
            var lowerRect = new Rectangle(sealX + 0.4f, 305.5f, sealSize, sealSize);

            canvas.SaveState();
            canvas.AddImageFittedIntoRectangle(imageData, upperRect, false);
            canvas.AddImageFittedIntoRectangle(imageData, lowerRect, false);
            canvas.RestoreState();
        }
        catch
        {
            // Never fail OP PDF generation if the seal asset cannot be stamped
        }
    }

    internal static byte[]? LoadNtcSealBytes()
    {
        var candidateFileNames = new[] { "ntc-Logo.png", "ntc-logo.png" };
        var searchRoots = new[]
        {
            AppDomain.CurrentDomain.BaseDirectory,
            Directory.GetCurrentDirectory()
        };

        foreach (var root in searchRoots)
        {
            if (string.IsNullOrWhiteSpace(root)) continue;
            var dir = new DirectoryInfo(root);
            while (dir != null)
            {
                foreach (var name in candidateFileNames)
                {
                    var direct = System.IO.Path.Combine(dir.FullName, "Printing", "Assets", "Logos", name);
                    if (File.Exists(direct)) return File.ReadAllBytes(direct);

                    var infra = System.IO.Path.Combine(dir.FullName, "apps", "backend", "EDGE.Infrastructure", "Printing", "Assets", "Logos", name);
                    if (File.Exists(infra)) return File.ReadAllBytes(infra);
                }
                dir = dir.Parent;
            }
        }

        var asm = typeof(OrderOfPaymentAcroFormFiller).Assembly;
        var resourceName = asm.GetManifestResourceNames()
            .FirstOrDefault(n => n.EndsWith("ntc-Logo.png", StringComparison.OrdinalIgnoreCase));
        if (!string.IsNullOrEmpty(resourceName))
        {
            using var stream = asm.GetManifestResourceStream(resourceName);
            if (stream != null)
            {
                using var ms = new MemoryStream();
                stream.CopyTo(ms);
                return ms.ToArray();
            }
        }

        return null;
    }

    private static void SetField(PdfAcroForm form, string fieldName, string? value, AcroFormFontCache fontCache)
    {
        AcroFormTextFitHelper.SetFieldFitted(form, fieldName, value, fontCache);
    }
}
