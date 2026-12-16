using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using EDGE.Application.Common.Interfaces;
using EDGE.Infrastructure.Printing.Helpers;
using EDGE.Infrastructure.Printing.Models;
using iText.Forms;
using iText.IO.Font.Constants;
using iText.IO.Image;
using iText.Kernel.Colors;
using iText.Kernel.Font;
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
    private const float ParticularBlockWidth = 109.2f;
    private const float Particular1Col1X = 181.3f;
    private const float Particular1Col1W = 26.5f;
    private const float Particular1Col2X = 208.3f;
    private const float Particular1Col2W = 22.3f;
    private const float Particular1Col3X = 230.9f;
    private const float Particular1Col3W = 29.0f;
    private const float Particular1Col4X = 260.3f;
    private const float Particular1Col4W = 29.5f;

    private sealed record CanvasDetailStamp(
        float Y,
        float Height,
        int SlotIndex,
        StatementOfAccountFeeDetail Detail);

    public static byte[] FillMultiSheet(
        byte[] templateBytes,
        IReadOnlyList<StatementOfAccountModel> sheets,
        ReportLogoBundle? logos = null,
        string? verificationPortalBaseUrl = null)
    {
        var validSheets = (sheets ?? Array.Empty<StatementOfAccountModel>())
            .Where(s => s != null)
            .ToList();

        if (validSheets.Count == 0)
        {
            return Fill(templateBytes, new StatementOfAccountModel(), logos, verificationPortalBaseUrl);
        }

        if (validSheets.Count == 1)
        {
            return Fill(templateBytes, validSheets[0], logos, verificationPortalBaseUrl);
        }

        using var outStream = new MemoryStream();
        using (var writer = new PdfWriter(outStream))
        using (var mergedPdf = new PdfDocument(writer))
        {
            foreach (var sheet in validSheets)
            {
                var pageBytes = Fill(templateBytes, sheet, logos, verificationPortalBaseUrl);
                using var pageStream = new MemoryStream(pageBytes);
                using var reader = new PdfReader(pageStream);
                using var srcPdf = new PdfDocument(reader);
                srcPdf.CopyPagesTo(1, srcPdf.GetNumberOfPages(), mergedPdf);
            }
        }

        return outStream.ToArray();
    }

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

                iText.Kernel.Geom.Rectangle? richRemarksRect = null;
                if (!string.IsNullOrWhiteSpace(model.Remarks))
                {
                    if (SoaRichTextParser.HasRichMarkup(model.Remarks))
                    {
                        richRemarksRect = SignatoryImageHelper.ExtractRectAndRemovePlaceholder(form, "Remarks");
                        if (richRemarksRect == null)
                        {
                            SetField(form, "Remarks", SoaRichTextParser.StripFormatting(model.Remarks));
                        }
                    }
                    else
                    {
                        SetField(form, "Remarks", model.Remarks);
                    }
                }

                // 7. Line Items in Fee Matrix (Particular 1 via AcroForm + Particular 2 & 3 geometry captured for canvas)
                var particular1HeaderRect = TryGetFieldRect(form, "Particular1") ?? new Rectangle(206.4f, 665.8f, 83.8f, 7.5f);
                var particular1PeriodRect = TryGetFieldRect(form, "NoYears1") ?? new Rectangle(218.1f, 659.4f, 72.1f, 6.4f);
                var extraColumnStamps = new List<CanvasDetailStamp>();
                FillLineItems(form, model, extraColumnStamps);

                // Flatten all form fields to bake text permanently into the official template
                form.FlattenFields();

                // 8. Render genuine vector checkboxes (empty square or square with checkmark)
                var page = pdfDoc.GetFirstPage();
                var pageCanvas = new PdfCanvas(page);
                foreach (var cb in drawnCheckboxes)
                {
                    DrawCheckbox(pageCanvas, cb.X, cb.Y, cb.W, cb.H, cb.BoxSize, cb.IsChecked);
                }

                // 8A. Render Particular 2 & Particular 3 headers, periods covered, and fee cells on canvas
                using (var layoutCanvas = new Canvas(pageCanvas, page.GetPageSize()))
                {
                    if (!string.IsNullOrWhiteSpace(model.Particular2Header))
                    {
                        DrawCellText(layoutCanvas, model.Particular2Header, particular1HeaderRect.GetX() + ParticularBlockWidth, particular1HeaderRect.GetY(), particular1HeaderRect.GetWidth(), particular1HeaderRect.GetHeight(), TextAlignment.LEFT, 5.5f, bold: true);
                    }
                    if (!string.IsNullOrWhiteSpace(model.Particular2PeriodCovered))
                    {
                        DrawCellText(layoutCanvas, model.Particular2PeriodCovered, particular1PeriodRect.GetX() + ParticularBlockWidth, particular1PeriodRect.GetY(), particular1PeriodRect.GetWidth(), particular1PeriodRect.GetHeight(), TextAlignment.LEFT, 5.0f, bold: false);
                    }
                    if (!string.IsNullOrWhiteSpace(model.Particular3Header))
                    {
                        DrawCellText(layoutCanvas, model.Particular3Header, particular1HeaderRect.GetX() + (ParticularBlockWidth * 2f), particular1HeaderRect.GetY(), particular1HeaderRect.GetWidth(), particular1HeaderRect.GetHeight(), TextAlignment.LEFT, 5.5f, bold: true);
                    }
                    if (!string.IsNullOrWhiteSpace(model.Particular3PeriodCovered))
                    {
                        DrawCellText(layoutCanvas, model.Particular3PeriodCovered, particular1PeriodRect.GetX() + (ParticularBlockWidth * 2f), particular1PeriodRect.GetY(), particular1PeriodRect.GetWidth(), particular1PeriodRect.GetHeight(), TextAlignment.LEFT, 5.0f, bold: false);
                    }

                    foreach (var stamp in extraColumnStamps)
                    {
                        var dx = ParticularBlockWidth * stamp.SlotIndex;
                        DrawCellText(layoutCanvas, stamp.Detail.NoOfYrs, Particular1Col1X + dx, stamp.Y, Particular1Col1W, stamp.Height, TextAlignment.CENTER, 5.5f, bold: false);
                        DrawCellText(layoutCanvas, stamp.Detail.Percent, Particular1Col2X + dx, stamp.Y, Particular1Col2W, stamp.Height, TextAlignment.CENTER, 5.5f, bold: false);
                        DrawCellText(layoutCanvas, stamp.Detail.NoOfUnits, Particular1Col3X + dx, stamp.Y, Particular1Col3W, stamp.Height, TextAlignment.CENTER, 5.5f, bold: false);
                        var feeDisplay = FormatFeeValue(stamp.Detail);
                        DrawCellText(layoutCanvas, feeDisplay, Particular1Col4X + dx, stamp.Y, Particular1Col4W, stamp.Height, TextAlignment.RIGHT, 5.5f, bold: false);
                    }

                    // Multi-sheet pagination header stamp (e.g., "Page 1 of 2" / "Page 2 of 2")
                    if (model.TotalPages > 1)
                    {
                        layoutCanvas.ShowTextAligned(
                            new Paragraph($"Page {model.PageNumber} of {model.TotalPages}")
                                .SetFontSize(7.5f)
                                .SetBold(),
                            544.6f, 755.5f,
                            TextAlignment.RIGHT);
                    }

                    // Rich-text styled SOA Notes / Remarks (bold, italic, underline, custom color)
                    if (richRemarksRect != null && !string.IsNullOrWhiteSpace(model.Remarks))
                    {
                        DrawRichRemarks(pageCanvas, richRemarksRect, model.Remarks);
                    }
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

            // 9. Render TOTAL amount in the TOTAL row (baseline y ≈ 316.5f, x ≈ 544.6f)
            // On multi-sheet SOAs, render each sheet's subtotal in the TOTAL row, and on the final page also stamp
            // the overall GRAND TOTAL across all sheets so Accountant/Cashier never double-count.
            var shouldRenderTotalRow = (model.TotalPages > 1 || string.IsNullOrWhiteSpace(model.OrNo))
                && model.TotalAmount.HasValue && model.TotalAmount.Value > 0;
            if (shouldRenderTotalRow || (model.TotalPages > 1 && model.PageNumber == model.TotalPages && model.OverallGrandTotal.HasValue && model.OverallGrandTotal.Value > 0))
            {
                var page = pdfDoc.GetFirstPage();
                var canvas = new PdfCanvas(page);
                using var layoutCanvas = new Canvas(canvas, page.GetPageSize());
                if (shouldRenderTotalRow)
                {
                    layoutCanvas.ShowTextAligned(
                        new Paragraph(model.TotalAmount!.Value.ToString("N2"))
                            .SetFontSize(8.5f)
                            .SetBold(),
                        544.6f, 316.5f,
                        TextAlignment.RIGHT);
                }

                if (model.TotalPages > 1 && model.PageNumber == model.TotalPages && model.OverallGrandTotal.HasValue && model.OverallGrandTotal.Value > 0)
                {
                    layoutCanvas.ShowTextAligned(
                        new Paragraph($"GRAND TOTAL (ALL {model.TotalPages} SHEETS): PHP {model.OverallGrandTotal.Value:N2}")
                            .SetFontSize(7.5f)
                            .SetBold(),
                        504.0f, 316.8f,
                        TextAlignment.RIGHT);
                }
            }

            // 10. Over-stamp custom header logos if configured in Admin Report Branding settings
            if (PdfHeaderLogoOverStamper.HasAnyCustomLogo(logos) && pdfDoc.GetNumberOfPages() >= 1)
            {
                var pageSize = pdfDoc.GetFirstPage().GetPageSize();
                var fallbackLeft = new Rectangle(58f, pageSize.GetHeight() - 102f, 54f, 54f);
                var fallbackRight = new Rectangle(pageSize.GetWidth() - 112f, pageSize.GetHeight() - 102f, 54f, 54f);
                PdfHeaderLogoOverStamper.ApplyToPdfDocument(
                    pdfDoc,
                    logos,
                    fallbackLeftRect: fallbackLeft,
                    fallbackRightRect: fallbackRight);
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

    private static void FillLineItems(PdfAcroForm form, StatementOfAccountModel model, List<CanvasDetailStamp> extraColumnStamps)
    {
        foreach (var item in model.Items)
        {
            if (item.SubTotal == null &&
                item.Particular1.Fees == null &&
                item.Particular2.Fees == null &&
                item.Particular3.Fees == null)
            {
                continue;
            }

            string feeStr = item.SubTotal.HasValue && item.SubTotal.Value > 0
                ? item.SubTotal.Value.ToString("N2")
                : (item.Particular1.Amount.HasValue && item.Particular1.Amount.Value > 0
                    ? item.Particular1.Amount.Value.ToString("N2")
                    : (item.Particular1.Fees.HasValue && item.Particular1.Fees.Value > 0 ? item.Particular1.Fees.Value.ToString("N2") : string.Empty));

            var desc = (item.Description ?? string.Empty).ToLowerInvariant();

            // Match by category and description
            if (item.Category == SoaCategory.Licenses)
            {
                if (desc.Contains("permit to purchase"))
                {
                    FillRow(form, 1, item, "PermittoPurchase", feeStr, extraColumnStamps);
                }
                else if (desc.Contains("filling") || desc.Contains("filing fee"))
                {
                    FillRow(form, 2, item, "FilingFee", feeStr, extraColumnStamps);
                }
                else if (desc.Contains("possess") || desc.Contains("storage"))
                {
                    FillRow(form, 3, item, "PermittoPossessStorage", feeStr, extraColumnStamps);
                }
                else if (desc.Contains("construction"))
                {
                    FillRow(form, 4, item, "ConstructionPermitFee", feeStr, extraColumnStamps);
                }
                else if (desc.Contains("radio station license"))
                {
                    FillRow(form, 5, item, "RadioStationLicense", feeStr, extraColumnStamps);
                }
                else if (desc.Contains("inspection"))
                {
                    FillRow(form, 6, item, "InspectionFee", feeStr, extraColumnStamps);
                }
                else if (desc.Contains("spectrum") || desc.Contains("suf"))
                {
                    FillRow(form, 7, item, "SpectrumUsersFeeSUF", feeStr, extraColumnStamps);
                }
                else if (desc.Contains("fine") || desc.Contains("penalty") || desc.Contains("surcharge"))
                {
                    FillRow(form, 9, item, "FinesPenaltiesSurchargesSURRadioStationLicenseSURSpectrumUsersFeeSUF", feeStr, extraColumnStamps);
                }
            }
            else if (item.Category == SoaCategory.Permits)
            {
                if (desc.Contains("permit fees") || desc.Contains("dealers"))
                {
                    FillRow(form, 10, item, "PermitFeesDealersResellerServiceCenterSellTransferRECImport", feeStr, extraColumnStamps);
                }
                else if (desc.Contains("inspection"))
                {
                    FillRow(form, 13, item, "InspectionFee1", feeStr, extraColumnStamps);
                }
                else if (desc.Contains("filling") || desc.Contains("filing"))
                {
                    FillRow(form, 14, item, "FilingFee1", feeStr, extraColumnStamps);
                }
                else if (desc.Contains("fine") || desc.Contains("penalty") || desc.Contains("surcharge"))
                {
                    FillRow(form, 15, item, "FinesPenaltiesSurcharges", feeStr, extraColumnStamps);
                }
            }
            else if (item.Category == SoaCategory.AmateurRoc)
            {
                if (desc.Contains("radio station license"))
                {
                    FillRow(form, 16, item, "RadioOperatorsLicense", feeStr, extraColumnStamps);
                }
                else if (desc.Contains("operator's cert") || desc.Contains("operator cert"))
                {
                    FillRow(form, 17, item, "RadioOperatorsCert", feeStr, extraColumnStamps);
                }
                else if (desc.Contains("application") || desc.Contains("filing fee"))
                {
                    FillRow(form, 19, item, "ApplicationFeeFilingFee", feeStr, extraColumnStamps);
                }
                else if (desc.Contains("seminar"))
                {
                    FillRow(form, 20, item, "SeminarFee", feeStr, extraColumnStamps);
                }
                else if (desc.Contains("fine") || desc.Contains("penalty") || desc.Contains("surcharge"))
                {
                    FillRow(form, 21, item, "FinesPenaltiesSurchargesSURRadioStationLicense", feeStr, extraColumnStamps);
                }
            }
            else // OtherApplication
            {
                if (desc.Contains("registration"))
                {
                    FillRow(form, 29, item, "RegistrationFee", feeStr, extraColumnStamps);
                }
                else if (desc.Contains("supervision"))
                {
                    FillRow(form, 22, item, "SupervisionRegulationFee", feeStr, extraColumnStamps);
                }
                else if (desc.Contains("verification") || desc.Contains("authentication"))
                {
                    FillRow(form, 23, item, "VerificationFeeAuthenticationFees", feeStr, extraColumnStamps);
                }
                else if (desc.Contains("examination"))
                {
                    FillRow(form, 24, item, "ExaminationFee", feeStr, extraColumnStamps);
                }
                else if (desc.Contains("clearance") || desc.Contains("certification"))
                {
                    FillRow(form, 25, item, "ClearanceCertificationFee", feeStr, extraColumnStamps);
                }
                else if (desc.Contains("modification"))
                {
                    FillRow(form, 26, item, "ModificationFee", feeStr, extraColumnStamps);
                }
                else if (desc.Contains("miscellaneous"))
                {
                    FillRow(form, 27, item, "MiscellaneousIncome", feeStr, extraColumnStamps);
                }
                else if (desc.Contains("stamp") || desc.Contains("dst"))
                {
                    FillRow(form, 28, item, "DocumentaryStampTaxDST", feeStr, extraColumnStamps);
                }
                else // Others
                {
                    FillRow(form, 30, item, "OthersPENALTYFORLATEDELIVERY", feeStr, extraColumnStamps);
                    if (!string.IsNullOrWhiteSpace(item.Description) && item.Description != "Others")
                    {
                        SetField(form, "OtherText", item.Description.Replace("Others:", "").Trim());
                    }
                }
            }
        }
    }

    private static bool HasAnyDetailValue(StatementOfAccountFeeDetail d) =>
        !string.IsNullOrWhiteSpace(d.NoOfYrs) ||
        !string.IsNullOrWhiteSpace(d.Percent) ||
        !string.IsNullOrWhiteSpace(d.NoOfUnits) ||
        (d.Fees.HasValue && d.Fees.Value > 0m) ||
        (d.Amount.HasValue && d.Amount.Value > 0m);

    private static string FormatFeeValue(StatementOfAccountFeeDetail detail)
    {
        if (detail.Fees.HasValue && detail.Fees.Value > 0m) return detail.Fees.Value.ToString("N2");
        if (detail.Amount.HasValue && detail.Amount.Value > 0m) return detail.Amount.Value.ToString("N2");
        return string.Empty;
    }

    private static void FillRow(
        PdfAcroForm form,
        int rowNum,
        StatementOfAccountItem item,
        string totalField,
        string totalValue,
        List<CanvasDetailStamp> extraColumnStamps)
    {
        var p1 = item.Particular1;
        if (HasAnyDetailValue(p1))
        {
            var col1Name = rowNum switch
            {
                13 => "PermitInspectionFeeYear",
                17 => "AmateurRadioOperationLicenseYear",
                19 => "Table_Row19_Col1",
                26 => "OtherModiFeeYear",
                _ => $"TableRow{rowNum}Col1"
            };
            var col3Name = rowNum == 7 ? "SpectrumUsersFeeSUFUnit" : $"TableRow{rowNum}Col3";
            var col4Name = rowNum switch
            {
                13 => "PermitInspectionFeeValue",
                17 => "AmateurRadioOperationLicenseValue",
                26 => "OtherModiFeeValue",
                _ => $"TableRow{rowNum}Col4"
            };

            SetField(form, col1Name, p1.NoOfYrs);
            SetField(form, $"TableRow{rowNum}Col2", p1.Percent);
            SetField(form, col3Name, p1.NoOfUnits);
            SetField(form, col4Name, FormatFeeValue(p1));
        }

        // Capture exact Y coordinate from template row for Particular 2 and Particular 3 canvas rendering
        var rowRect = TryGetFieldRect(form, totalField) ?? TryGetFieldRect(form, $"TableRow{rowNum}Col2");
        if (rowRect != null)
        {
            if (HasAnyDetailValue(item.Particular2))
            {
                extraColumnStamps.Add(new CanvasDetailStamp(rowRect.GetY(), rowRect.GetHeight(), 1, item.Particular2));
            }
            if (HasAnyDetailValue(item.Particular3))
            {
                extraColumnStamps.Add(new CanvasDetailStamp(rowRect.GetY(), rowRect.GetHeight(), 2, item.Particular3));
            }
        }

        SetField(form, totalField, totalValue);
    }

    private static Rectangle? TryGetFieldRect(PdfAcroForm form, string fieldName)
    {
        var field = form.GetField(fieldName);
        if (field == null) return null;
        var widgets = field.GetWidgets();
        if (widgets == null || widgets.Count == 0) return null;
        return widgets[0].GetRectangle()?.ToRectangle();
    }

    private static void DrawCellText(
        Canvas layoutCanvas,
        string? value,
        float x,
        float y,
        float width,
        float height,
        TextAlignment alignment,
        float fontSize,
        bool bold)
    {
        if (string.IsNullOrWhiteSpace(value)) return;
        var text = AcroFormTextFitHelper.NormalizeForPdfText(value);
        if (string.IsNullOrWhiteSpace(text)) return;

        float usableWidth = Math.Max(8f, width - 3f);
        float estimatedWidth = text.Length * fontSize * 0.52f;
        float fittedSize = estimatedWidth > usableWidth && estimatedWidth > 0.01f
            ? Math.Clamp(fontSize * (usableWidth / estimatedWidth), 4.5f, fontSize)
            : fontSize;

        var paragraph = new Paragraph(text).SetFontSize(fittedSize);
        if (bold) paragraph.SetBold();

        float anchorX = alignment switch
        {
            TextAlignment.CENTER => x + (width / 2f),
            TextAlignment.RIGHT => x + width - 1.5f,
            _ => x + 1.5f
        };
        float baselineY = y + Math.Max(1.0f, (height - fittedSize) / 2f) + 0.5f;
        layoutCanvas.ShowTextAligned(paragraph, anchorX, baselineY, alignment);
    }

    private static void DrawRichRemarks(PdfCanvas pageCanvas, Rectangle rect, string rawRemarks)
    {
        var runs = SoaRichTextParser.Parse(rawRemarks.Trim());
        if (runs.Count == 0) return;

        var fontRegular = PdfFontFactory.CreateFont(StandardFonts.HELVETICA);
        var fontBold = PdfFontFactory.CreateFont(StandardFonts.HELVETICA_BOLD);
        var fontItalic = PdfFontFactory.CreateFont(StandardFonts.HELVETICA_OBLIQUE);
        var fontBoldItalic = PdfFontFactory.CreateFont(StandardFonts.HELVETICA_BOLDOBLIQUE);

        var paddedRect = new Rectangle(
            rect.GetX() + 2f,
            rect.GetY() + 1.5f,
            Math.Max(10f, rect.GetWidth() - 4f),
            Math.Max(8f, rect.GetHeight() - 3f));

        // Estimate an appropriate font size so multi-line rich text fits cleanly inside the Remarks box
        var plainText = SoaRichTextParser.StripFormatting(rawRemarks.Trim());
        float chosenSize = 7.5f;
        for (float candidate = 7.5f; candidate >= 4.5f; candidate -= 0.5f)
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
            if (string.IsNullOrEmpty(normalized)) continue;

            var chosenFont = (run.Bold, run.Italic) switch
            {
                (true, true) => fontBoldItalic,
                (true, false) => fontBold,
                (false, true) => fontItalic,
                _ => fontRegular
            };

            var textEl = new iText.Layout.Element.Text(normalized)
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

        using var remarksCanvas = new Canvas(pageCanvas, paddedRect);
        remarksCanvas.Add(paragraph);
    }

    private static void SetField(PdfAcroForm form, string fieldName, string? value)
    {
        AcroFormTextFitHelper.SetFieldFitted(form, fieldName, value);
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
