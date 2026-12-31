using System;
using System.IO;
using System.Linq;
using EDGE.Application.Common.Interfaces;
using EDGE.Infrastructure.Printing.Helpers;
using EDGE.Infrastructure.Printing.Models;
using EDGE.Infrastructure.Printing.Services;
using QuestPDF.Fluent;
using QuestPDF.Helpers;
using QuestPDF.Infrastructure;

namespace EDGE.Infrastructure.Printing.Reports;

/// <summary>
/// Printable Statement of Account / Cashier's Assessment document for National Telecommunications Commission.
/// Renders an exact replica of the official NTC soa-report-template.pdf accountable form on standard A4 portrait.
/// Supports both full electronic form rendering (with vector seals, logos, DICT headers, payor metadata,
/// transaction checkboxes, assessment grid, OR stamps, and signatures) and blank physical accountable form overlay.
/// </summary>
public class StatementOfAccountReport : IDocument
{
    private readonly IReadOnlyList<StatementOfAccountModel> _sheets;
    private readonly ReportLogoBundle? _logos;
    private readonly string? _verificationPortalBaseUrl;

    public StatementOfAccountReport(
        StatementOfAccountModel? model = null,
        ReportLogoBundle? logos = null,
        string? verificationPortalBaseUrl = null)
        : this(new[] { model ?? new StatementOfAccountModel() }, logos, verificationPortalBaseUrl)
    {
    }

    public StatementOfAccountReport(
        IReadOnlyList<StatementOfAccountModel> sheets,
        ReportLogoBundle? logos = null,
        string? verificationPortalBaseUrl = null)
    {
        var list = (sheets ?? Array.Empty<StatementOfAccountModel>()).Where(s => s != null).ToList();
        _sheets = list.Count > 0 ? list : new List<StatementOfAccountModel> { new() };
        _logos = logos;
        _verificationPortalBaseUrl = verificationPortalBaseUrl;
    }

    public DocumentMetadata GetMetadata() => DocumentMetadata.Default;

    public void Compose(IDocumentContainer container)
    {
        foreach (var sheet in _sheets)
        {
            ComposeSheet(container, sheet);
        }
    }

    private void ComposeSheet(IDocumentContainer container, StatementOfAccountModel model)
    {
        bool isOverlay = model.IsAccountableFormOverlay;
        var borderColor = isOverlay ? Colors.Transparent : Colors.Black;
        float outerBorderWidth = isOverlay ? 0f : 1.5f;
        float innerBorderWidth = isOverlay ? 0f : 0.6f;

        bool hasMultiParticularCols =
            !string.IsNullOrWhiteSpace(model.Particular2Header) ||
            !string.IsNullOrWhiteSpace(model.Particular3Header) ||
            model.Items.Any(i =>
                i.Particular2.Amount.HasValue || i.Particular2.Fees.HasValue ||
                i.Particular3.Amount.HasValue || i.Particular3.Fees.HasValue);

        container.Page(page =>
        {
            page.Size(PageSizes.A4);
            page.MarginHorizontal(20);
            page.MarginVertical(18);
            page.DefaultTextStyle(x => x.FontSize(7.5f).FontFamily(Fonts.Arial));

            page.Content().Column(col =>
            {
                if (!isOverlay)
                {
                    col.Item().Element(c => ComposeHeader(c, model));
                    col.Item().PaddingTop(4).Element(c => ComposePayorAndMetadata(c, model));
                    col.Item().PaddingTop(3).Element(c => ComposeTransactionTypes(c, model));
                    col.Item().PaddingTop(4);
                }
                else
                {
                    col.Item().Height(95).Element(c => ComposeOverlayMetadata(c, model));
                }

                if (hasMultiParticularCols)
                {
                    ComposeMultiParticularTable(col, model, isOverlay, outerBorderWidth, innerBorderWidth, borderColor);
                }
                else
                {
                    ComposeSingleColumnTable(col, model, isOverlay, outerBorderWidth, innerBorderWidth, borderColor);
                }

                col.Item().PaddingTop(6).Element(c => ComposeBottomSection(c, model, isOverlay));
            });
        });
    }

    private void ComposeSingleColumnTable(
        ColumnDescriptor col,
        StatementOfAccountModel model,
        bool isOverlay,
        float outerBorderWidth,
        float innerBorderWidth,
        string borderColor)
    {
        col.Item().Border(outerBorderWidth).BorderColor(borderColor).Table(table =>
        {
            table.ColumnsDefinition(cd =>
            {
                cd.ConstantColumn(75);
                cd.RelativeColumn(1f);
                cd.ConstantColumn(165);
            });

            table.Cell().Border(innerBorderWidth).BorderColor(borderColor)
                .AlignCenter().AlignMiddle().Padding(4)
                .Text(isOverlay ? "" : "Code").Bold().FontSize(8.5f);

            table.Cell().Border(innerBorderWidth).BorderColor(borderColor)
                .AlignCenter().AlignMiddle().Padding(4)
                .Text(isOverlay ? "" : "Description").Bold().FontSize(8.5f);

            table.Cell().Border(innerBorderWidth).BorderColor(borderColor)
                .AlignCenter().AlignMiddle().Padding(3).Column(c =>
                {
                    if (!isOverlay)
                    {
                        c.Item().AlignCenter().Text("CASHIER'S REPORT").Bold().FontSize(8.5f);
                    }
                    else
                    {
                        c.Item().Height(10);
                    }

                    c.Item().PaddingTop(1).Row(r =>
                    {
                        if (!isOverlay) r.AutoItem().Text("MONTH OF ").Bold().FontSize(8f);
                        var monthStr = !string.IsNullOrWhiteSpace(model.MonthOf)
                            ? model.MonthOf.ToUpperInvariant()
                            : (!string.IsNullOrWhiteSpace(model.Date) ? model.Date.ToUpperInvariant() : DateTime.UtcNow.ToString("MMMM yyyy").ToUpperInvariant());

                        if (!isOverlay)
                        {
                            r.RelativeItem().BorderBottom(0.6f).BorderColor(Colors.Black).AlignCenter()
                                .Text(monthStr).Bold().FontSize(8f);
                        }
                        else
                        {
                            r.RelativeItem().AlignCenter().Text(monthStr).Bold().FontSize(8f);
                        }
                    });
                });

            RenderSectionBanner(table, "FOR LICENSES", 3, isOverlay, innerBorderWidth, borderColor);
            RenderCategoryItems(table, model, SoaCategory.Licenses, isOverlay, innerBorderWidth, borderColor);

            RenderSectionBanner(table, "FOR PERMITS", 3, isOverlay, innerBorderWidth, borderColor);
            RenderCategoryItems(table, model, SoaCategory.Permits, isOverlay, innerBorderWidth, borderColor);

            RenderSectionBanner(table, "FOR AMATUER AND ROC", 3, isOverlay, innerBorderWidth, borderColor);
            RenderCategoryItems(table, model, SoaCategory.AmateurRoc, isOverlay, innerBorderWidth, borderColor);

            RenderSectionBanner(table, "OTHER APPLICATION", 3, isOverlay, innerBorderWidth, borderColor);
            RenderCategoryItems(table, model, SoaCategory.OtherApplication, isOverlay, innerBorderWidth, borderColor);

            table.Cell().ColumnSpan(2).Border(innerBorderWidth).BorderColor(borderColor)
                .AlignRight().AlignMiddle().Padding(4).PaddingRight(10)
                .Text(isOverlay ? "" : "TOTAL").Bold().FontSize(9.5f);

            string totalText = model.TotalAmount.HasValue && model.TotalAmount.Value > 0
                ? model.TotalAmount.Value.ToString("N2")
                : string.Empty;

            table.Cell().Border(innerBorderWidth).BorderColor(borderColor)
                .AlignRight().AlignMiddle().Padding(4).PaddingRight(8)
                .Text(totalText).Bold().FontSize(9.5f);
        });
    }

    private void ComposeMultiParticularTable(
        ColumnDescriptor col,
        StatementOfAccountModel model,
        bool isOverlay,
        float outerBorderWidth,
        float innerBorderWidth,
        string borderColor)
    {
        col.Item().Border(outerBorderWidth).BorderColor(borderColor).Table(table =>
        {
            // 15 columns: Code, Desc, 3 × (Yrs, %, Units, Fees), Sub-Total
            table.ColumnsDefinition(cd =>
            {
                cd.ConstantColumn(52);  // Code
                cd.RelativeColumn(1.8f); // Description
                for (int p = 0; p < 3; p++)
                {
                    cd.ConstantColumn(20); // Yrs
                    cd.ConstantColumn(20); // %
                    cd.ConstantColumn(22); // Units
                    cd.ConstantColumn(40); // Fees
                }
                cd.ConstantColumn(54);  // Sub-Total
            });

            // Header Row 1: Particular headers
            table.Cell().RowSpan(2).Border(innerBorderWidth).BorderColor(borderColor)
                .AlignCenter().AlignMiddle().Padding(2).Text(isOverlay ? "" : "Code").Bold().FontSize(6.5f);
            table.Cell().RowSpan(2).Border(innerBorderWidth).BorderColor(borderColor)
                .AlignCenter().AlignMiddle().Padding(2).Text(isOverlay ? "" : "Description").Bold().FontSize(6.5f);

            RenderParticularHeaderCell(table, model.Particular1Header, model.Particular1PeriodCovered, 1, isOverlay, innerBorderWidth, borderColor);
            RenderParticularHeaderCell(table, model.Particular2Header, model.Particular2PeriodCovered, 2, isOverlay, innerBorderWidth, borderColor);
            RenderParticularHeaderCell(table, model.Particular3Header, model.Particular3PeriodCovered, 3, isOverlay, innerBorderWidth, borderColor);

            table.Cell().RowSpan(2).Border(innerBorderWidth).BorderColor(borderColor)
                .AlignCenter().AlignMiddle().Padding(2).Text(isOverlay ? "" : "SUB-TOTAL").Bold().FontSize(6.5f);

            // Header Row 2: Sub-columns
            for (int p = 0; p < 3; p++)
            {
                table.Cell().Border(innerBorderWidth).BorderColor(borderColor).AlignCenter().Padding(1).Text(isOverlay ? "" : "Yrs").Bold().FontSize(5.5f);
                table.Cell().Border(innerBorderWidth).BorderColor(borderColor).AlignCenter().Padding(1).Text(isOverlay ? "" : "%").Bold().FontSize(5.5f);
                table.Cell().Border(innerBorderWidth).BorderColor(borderColor).AlignCenter().Padding(1).Text(isOverlay ? "" : "Units").Bold().FontSize(5.5f);
                table.Cell().Border(innerBorderWidth).BorderColor(borderColor).AlignCenter().Padding(1).Text(isOverlay ? "" : "Fees").Bold().FontSize(5.5f);
            }

            RenderSectionBanner(table, "FOR LICENSES", 15, isOverlay, innerBorderWidth, borderColor);
            RenderMultiParticularCategoryItems(table, model, SoaCategory.Licenses, isOverlay, innerBorderWidth, borderColor);

            RenderSectionBanner(table, "FOR PERMITS", 15, isOverlay, innerBorderWidth, borderColor);
            RenderMultiParticularCategoryItems(table, model, SoaCategory.Permits, isOverlay, innerBorderWidth, borderColor);

            RenderSectionBanner(table, "FOR AMATUER AND ROC", 15, isOverlay, innerBorderWidth, borderColor);
            RenderMultiParticularCategoryItems(table, model, SoaCategory.AmateurRoc, isOverlay, innerBorderWidth, borderColor);

            RenderSectionBanner(table, "OTHER APPLICATION", 15, isOverlay, innerBorderWidth, borderColor);
            RenderMultiParticularCategoryItems(table, model, SoaCategory.OtherApplication, isOverlay, innerBorderWidth, borderColor);

            // Sheet Total Row
            var totalLabel = model.TotalPages > 1 ? $"SHEET {model.PageNumber} SUB-TOTAL" : "TOTAL";
            table.Cell().ColumnSpan(14).Border(innerBorderWidth).BorderColor(borderColor)
                .AlignRight().AlignMiddle().Padding(3).PaddingRight(6)
                .Text(isOverlay ? "" : totalLabel).Bold().FontSize(8f);

            string sheetTotalText = model.TotalAmount.HasValue && model.TotalAmount.Value > 0
                ? model.TotalAmount.Value.ToString("N2")
                : string.Empty;
            table.Cell().Border(innerBorderWidth).BorderColor(borderColor)
                .AlignRight().AlignMiddle().Padding(3)
                .Text(sheetTotalText).Bold().FontSize(8f);

            // Final Sheet Overall Grand Total Row
            if (model.TotalPages > 1 && model.PageNumber == model.TotalPages && model.OverallGrandTotal.HasValue && model.OverallGrandTotal.Value > 0)
            {
                table.Cell().ColumnSpan(14).Border(innerBorderWidth).BorderColor(borderColor)
                    .AlignRight().AlignMiddle().Padding(3).PaddingRight(6)
                    .Text(isOverlay ? "" : $"GRAND TOTAL (ALL {model.TotalPages} SHEETS — SOA NO. {model.AccountNo})").Bold().FontSize(8.5f);
                table.Cell().Border(innerBorderWidth).BorderColor(borderColor)
                    .AlignRight().AlignMiddle().Padding(3)
                    .Text(model.OverallGrandTotal.Value.ToString("N2")).Bold().FontSize(8.5f);
            }
        });
    }

    private static void RenderParticularHeaderCell(
        TableDescriptor table,
        string? header,
        string? periodCovered,
        int slotNum,
        bool isOverlay,
        float borderWidth,
        string borderColor)
    {
        table.Cell().ColumnSpan(4).Border(borderWidth).BorderColor(borderColor)
            .Padding(2).Column(c =>
            {
                c.Item().AlignCenter().Text(isOverlay ? "" : (!string.IsNullOrWhiteSpace(header) ? header : $"Particular {slotNum}")).Bold().FontSize(6f);
                if (!string.IsNullOrWhiteSpace(periodCovered))
                {
                    c.Item().AlignCenter().Text(periodCovered).FontSize(5f).FontColor(Colors.Grey.Darken2);
                }
            });
    }

    private static void RenderMultiParticularCategoryItems(
        TableDescriptor table,
        StatementOfAccountModel model,
        SoaCategory category,
        bool isOverlay,
        float borderWidth,
        string borderColor)
    {
        var categoryItems = model.Items.Where(i => i.Category == category).ToList();
        foreach (var item in categoryItems)
        {
            table.Cell().Border(borderWidth).BorderColor(borderColor).Padding(1.5f).Text(isOverlay ? "" : item.Code).FontSize(6f);
            table.Cell().Border(borderWidth).BorderColor(borderColor).Padding(1.5f).Text(isOverlay ? "" : item.Description).FontSize(6f);

            RenderFeeDetailCells(table, item.Particular1, borderWidth, borderColor);
            RenderFeeDetailCells(table, item.Particular2, borderWidth, borderColor);
            RenderFeeDetailCells(table, item.Particular3, borderWidth, borderColor);

            var subStr = item.SubTotal.HasValue && item.SubTotal.Value > 0 ? item.SubTotal.Value.ToString("N2") : string.Empty;
            table.Cell().Border(borderWidth).BorderColor(borderColor).AlignRight().Padding(1.5f).Text(subStr).Bold().FontSize(6.5f);
        }
    }

    private static void RenderFeeDetailCells(TableDescriptor table, StatementOfAccountFeeDetail d, float borderWidth, string borderColor)
    {
        table.Cell().Border(borderWidth).BorderColor(borderColor).AlignCenter().Padding(1f).Text(d.NoOfYrs ?? "").FontSize(6f);
        table.Cell().Border(borderWidth).BorderColor(borderColor).AlignCenter().Padding(1f).Text(d.Percent ?? "").FontSize(6f);
        table.Cell().Border(borderWidth).BorderColor(borderColor).AlignCenter().Padding(1f).Text(d.NoOfUnits ?? "").FontSize(6f);
        var feeVal = d.Fees ?? d.Amount;
        table.Cell().Border(borderWidth).BorderColor(borderColor).AlignRight().Padding(1f).Text(feeVal.HasValue && feeVal.Value > 0 ? feeVal.Value.ToString("N2") : "").FontSize(6f);
    }

    private void ComposeHeader(IContainer container, StatementOfAccountModel model)
    {
        container.Row(row =>
        {
            row.ConstantItem(48).Height(48).Element(e => RenderLogo(e, _logos?.LeftSeal.Bytes, "ph-seal.png", "REPUBLIC SEAL"));

            row.RelativeItem().Column(c =>
            {
                c.Item().AlignCenter().Text("Republic of the Philippines")
                    .FontSize(8f).FontFamily(Fonts.TimesNewRoman);

                c.Item().AlignCenter().Text("Department of Information and Communications Technology")
                    .FontSize(7.5f).FontFamily(Fonts.TimesNewRoman);

                c.Item().AlignCenter().Text(model.AgencyName)
                    .FontSize(10f).FontFamily(Fonts.TimesNewRoman).Bold().LetterSpacing(0.02f);

                if (!string.IsNullOrWhiteSpace(model.RegionalOfficeName))
                {
                    c.Item().AlignCenter().Text(model.RegionalOfficeName)
                        .FontSize(7.5f).FontFamily(Fonts.Arial).Italic();
                }

                var titleText = model.TotalPages > 1
                    ? $"STATEMENT OF ACCOUNT (PAGE {model.PageNumber} OF {model.TotalPages})"
                    : "STATEMENT OF ACCOUNT";
                c.Item().PaddingTop(2).AlignCenter().Text(titleText)
                    .FontSize(11.5f).FontFamily(Fonts.Arial).Bold().LetterSpacing(0.04f);
            });

            row.ConstantItem(48).Height(48).Element(e => RenderLogo(e, _logos?.AgencySeal.Bytes, "ntc-Logo.png", "NTC SEAL"));
        });
    }

    private void ComposePayorAndMetadata(IContainer container, StatementOfAccountModel model)
    {
        container.Border(0.8f).BorderColor(Colors.Black).Padding(4).Row(row =>
        {
            row.RelativeItem(0.65f).Column(c =>
            {
                c.Item().Row(r =>
                {
                    r.AutoItem().Text("PAYOR: ").Bold().FontSize(8.5f);
                    r.RelativeItem().Text(model.PayorName ?? "N/A").Bold().FontSize(8.5f);
                });

                c.Item().PaddingTop(1).Row(r =>
                {
                    r.AutoItem().Text("ACCOUNT / REF NO.: ").FontSize(7.5f);
                    r.RelativeItem().Text(model.AccountNo ?? string.Empty).FontSize(7.5f);
                });

                if (!string.IsNullOrWhiteSpace(model.Particular1Header) && model.Particular1Header != model.AccountNo)
                {
                    c.Item().PaddingTop(1).Row(r =>
                    {
                        r.AutoItem().Text("PARTICULAR: ").Bold().FontSize(7.5f);
                        r.RelativeItem().Text(model.Particular1Header).FontSize(7.5f);
                    });
                }
            });

            row.RelativeItem(0.35f).Column(c =>
            {
                c.Item().Row(r =>
                {
                    r.AutoItem().Text("DATE: ").Bold().FontSize(8f);
                    r.RelativeItem().Text(model.Date ?? DateTime.UtcNow.ToString("MMMM dd, yyyy")).FontSize(8f);
                });

                if (!string.IsNullOrWhiteSpace(model.PaymentDueDate))
                {
                    c.Item().PaddingTop(1).Row(r =>
                    {
                        r.AutoItem().Text("DUE DATE: ").Bold().FontSize(8f);
                        r.RelativeItem().Text(model.PaymentDueDate).FontSize(8f);
                    });
                }

                if (model.TotalPages > 1)
                {
                    c.Item().PaddingTop(1).Row(r =>
                    {
                        r.AutoItem().Text("SHEET: ").Bold().FontSize(8f);
                        r.RelativeItem().Text($"Page {model.PageNumber} of {model.TotalPages}").Bold().FontSize(8f);
                    });
                }
            });
        });
    }

    private void ComposeTransactionTypes(IContainer container, StatementOfAccountModel model)
    {
        container.Border(0.6f).BorderColor(Colors.Grey.Medium).Padding(2).Row(r =>
        {
            r.AutoItem().PaddingRight(4).Text("TYPE:").Bold().FontSize(7.5f);

            RenderCheckbox(r, "NEW", model.IsNew);
            RenderCheckbox(r, "MOD", model.IsMod);
            RenderCheckbox(r, "CO", model.IsCo);
            RenderCheckbox(r, "MA", model.IsMa);
            RenderCheckbox(r, "REN", model.IsRen);
            RenderCheckbox(r, "DUP", model.IsDup);
            RenderCheckbox(r, "CV", model.IsCv);
            RenderCheckbox(r, "ROC", model.IsRoc);
            RenderCheckbox(r, "OTHERS", model.IsOthers || model.IsOthersRroca || model.IsMs);
        });
    }

    private void ComposeOverlayMetadata(IContainer container, StatementOfAccountModel model)
    {
        container.Column(col =>
        {
            col.Item().PaddingTop(18).Row(r =>
            {
                r.RelativeItem(0.6f).PaddingLeft(45).Text(model.PayorName ?? "").Bold().FontSize(9f);
                r.RelativeItem(0.4f).AlignRight().Text(model.Date ?? "").FontSize(8.5f);
            });

            col.Item().PaddingTop(12).Row(r =>
            {
                r.RelativeItem(0.6f).PaddingLeft(65).Text(model.AccountNo ?? "").FontSize(8f);
                r.RelativeItem(0.4f).AlignRight().Text(model.PaymentDueDate ?? "").FontSize(8f);
            });
        });
    }

    private static void RenderCheckbox(RowDescriptor row, string label, bool isChecked)
    {
        row.AutoItem().PaddingHorizontal(3).Row(c =>
        {
            c.AutoItem().Text(isChecked ? "[✔]" : "[ ]").Bold().FontSize(7.5f);
            c.AutoItem().PaddingLeft(1).Text(label).FontSize(7.5f);
        });
    }

    private void ComposeBottomSection(IContainer container, StatementOfAccountModel model, bool isOverlay)
    {
        container.Row(row =>
        {
            row.RelativeItem(0.55f).Column(c =>
            {
                if (!isOverlay && !string.IsNullOrWhiteSpace(model.Remarks))
                {
                    c.Item().Text("NOTES / REMARKS:").Bold().FontSize(7f);
                    var richRuns = SoaRichTextParser.Parse(model.Remarks.Trim());
                    c.Item().Text(t =>
                    {
                        foreach (var run in richRuns)
                        {
                            var span = t.Span(run.Text)
                                .FontSize(6.5f)
                                .FontColor(run.ColorHex ?? Colors.Grey.Darken2);
                            if (run.Bold) span.Bold();
                            if (run.Italic) span.Italic();
                            if (run.Underline) span.Underline();
                        }
                    });
                }

                c.Item().PaddingTop(4).Border(isOverlay ? 0f : 0.8f).BorderColor(Colors.Black).Padding(3).Column(stamp =>
                {
                    if (!isOverlay)
                    {
                        stamp.Item().AlignCenter().Text("OFFICIAL RECEIPT STAMP").Bold().FontSize(7f);
                    }

                    stamp.Item().Row(r =>
                    {
                        if (!isOverlay) r.AutoItem().Text("O.R. NO.: ").FontSize(7f);
                        r.RelativeItem().Text(model.OrNo ?? string.Empty).Bold().FontSize(7.5f);

                        if (!isOverlay) r.AutoItem().PaddingLeft(4).Text("AMOUNT: ").FontSize(7f);
                        r.RelativeItem().Text(model.OrAmount ?? string.Empty).Bold().FontSize(7.5f);
                    });

                    stamp.Item().PaddingTop(1).Row(r =>
                    {
                        if (!isOverlay) r.AutoItem().Text("DATE: ").FontSize(7f);
                        r.RelativeItem().Text(model.OrDate ?? string.Empty).FontSize(7f);

                        if (!isOverlay) r.AutoItem().PaddingLeft(4).Text("BY: ").FontSize(7f);
                        r.RelativeItem().Text(model.OrBy ?? string.Empty).FontSize(7f);
                    });
                });
            });

            row.RelativeItem(0.45f).PaddingLeft(12).Column(c =>
            {
                if (!isOverlay)
                {
                    c.Item().Row(statusRow =>
                    {
                        statusRow.AutoItem().Text(model.IsForAssessmentOnly ? "[✔]" : "[ ]").Bold().FontSize(7.5f);
                        statusRow.AutoItem().PaddingLeft(2).Text("FOR ASSESSMENT ONLY").FontSize(7.5f);

                        statusRow.AutoItem().PaddingLeft(8).Text(model.IsEndorsedForPayment ? "[✔]" : "[ ]").Bold().FontSize(7.5f);
                        statusRow.AutoItem().PaddingLeft(2).Text("OFFICIAL APPLICATION").FontSize(7.5f);
                    });
                }

                c.Item().PaddingTop(12).Column(sig =>
                {
                    if (!isOverlay)
                    {
                        sig.Item().Text("PREPARED / EVALUATED BY:").FontSize(7f);
                    }
                    var preparedSigBytes = model.PreparedBySignatureBytes
                        ?? EDGE.Infrastructure.Printing.Services.AcroForm.SignatoryImageHelper.TryDecodeInlineSignatureBytes(model.PreparedBySignature);
                    if (EDGE.Infrastructure.Printing.Services.AcroForm.SignatoryImageHelper.IsSupportedRasterImage(preparedSigBytes))
                    {
                        sig.Item().Height(22).AlignCenter().Image(preparedSigBytes!).FitArea();
                        sig.Item().LineHorizontal(isOverlay ? 0f : 0.8f).LineColor(Colors.Black);
                    }
                    else
                    {
                        sig.Item().PaddingTop(isOverlay ? 8 : 12).LineHorizontal(isOverlay ? 0f : 0.8f).LineColor(Colors.Black);
                    }
                    sig.Item().AlignCenter().Text(model.PreparedByName ?? "EVALUATOR").Bold().FontSize(8f);
                    if (!isOverlay)
                    {
                        sig.Item().AlignCenter().Text(model.PreparedByTitle).FontSize(6.5f).Italic();
                    }
                });

                c.Item().PaddingTop(8).Column(sig =>
                {
                    if (!isOverlay)
                    {
                        sig.Item().Text("APPROVED BY:").FontSize(7f);
                    }
                    var approvedSigBytes = model.ApprovedBySignatureBytes
                        ?? EDGE.Infrastructure.Printing.Services.AcroForm.SignatoryImageHelper.TryDecodeInlineSignatureBytes(model.ApprovedBySignature);
                    if (EDGE.Infrastructure.Printing.Services.AcroForm.SignatoryImageHelper.IsSupportedRasterImage(approvedSigBytes))
                    {
                        sig.Item().Height(22).AlignCenter().Image(approvedSigBytes!).FitArea();
                        sig.Item().LineHorizontal(isOverlay ? 0f : 0.8f).LineColor(Colors.Black);
                    }
                    else
                    {
                        sig.Item().PaddingTop(isOverlay ? 8 : 12).LineHorizontal(isOverlay ? 0f : 0.8f).LineColor(Colors.Black);
                    }
                    sig.Item().AlignCenter().Text(model.ApprovedByName ?? "CHIEF, EOD").Bold().FontSize(8f);
                    if (!isOverlay)
                    {
                        sig.Item().AlignCenter().Text(model.ApprovedByTitle).FontSize(6.5f).Italic();
                    }
                });
            });

            if (!isOverlay && !string.IsNullOrWhiteSpace(model.AccountNo))
            {
                var qrPayload = QrCodeRenderHelper.BuildPayload($"NTC-SOA-{model.AccountNo.Trim()}", _verificationPortalBaseUrl);
                byte[]? qrBytes = null;
                try
                {
                    qrBytes = QrCodeRenderHelper.GenerateQrPngBytes(qrPayload, 180);
                }
                catch
                {
                    qrBytes = null;
                }

                if (qrBytes != null && qrBytes.Length > 0)
                {
                    row.ConstantItem(54).PaddingLeft(6).AlignBottom().Column(qrCol =>
                    {
                        qrCol.Item().Border(0.6f).BorderColor(Colors.Grey.Medium).Padding(2).Height(44).Width(44).AlignCenter().AlignMiddle().Image(qrBytes).FitArea();
                        qrCol.Item().PaddingTop(1).AlignCenter().Text("VERIFY SOA").FontSize(5f).Bold().FontColor(Colors.Grey.Darken2);
                    });
                }
            }
        });
    }

    private static void RenderSectionBanner(TableDescriptor table, string title, uint colSpan, bool isOverlay, float borderWidth, string borderColor)
    {
        table.Cell().ColumnSpan(colSpan).Border(borderWidth).BorderColor(borderColor)
            .AlignCenter().AlignMiddle().PaddingVertical(2)
            .Text(isOverlay ? "" : title).Bold().FontSize(7.5f);
    }

    private static void RenderCategoryItems(TableDescriptor table, StatementOfAccountModel model, SoaCategory category, bool isOverlay, float borderWidth, string borderColor)
    {
        var categoryItems = model.Items.Where(i => i.Category == category).ToList();

        foreach (var item in categoryItems)
        {
            table.Cell().Border(borderWidth).BorderColor(borderColor)
                .AlignLeft().AlignMiddle().PaddingVertical(2f).PaddingHorizontal(3)
                .Text(isOverlay ? "" : item.Code).FontSize(7.5f);

            table.Cell().Border(borderWidth).BorderColor(borderColor)
                .AlignLeft().AlignMiddle().PaddingVertical(2f).PaddingHorizontal(3)
                .Text(isOverlay ? "" : item.Description).FontSize(7.5f);

            decimal? feeVal = item.Particular1.Amount ?? item.SubTotal ?? item.Particular1.Fees;

            string amountStr = feeVal.HasValue && feeVal.Value > 0
                ? feeVal.Value.ToString("N2")
                : string.Empty;

            table.Cell().Border(borderWidth).BorderColor(borderColor)
                .AlignRight().AlignMiddle().PaddingVertical(2f).PaddingHorizontal(6)
                .Text(amountStr).FontSize(8f).Bold();
        }
    }

    private static void RenderLogo(IContainer container, byte[]? configuredBytes, string filename, string placeholderLabel)
    {
        ReportLogoRenderHelper.RenderLogo(container, configuredBytes, filename, placeholderLabel);
    }
}
