using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using EDGE.Application.Reports.DTOs;
using QuestPDF.Fluent;
using QuestPDF.Helpers;
using QuestPDF.Infrastructure;

namespace EDGE.Infrastructure.Printing.Reports;

public partial class StatutoryReportDocument
{
    private void ComposeArtaCsmReport(IContainer container)
    {
        var csm = _model.ArtaCsmData ?? new ArtaCsmReportData();

        container.Column(col =>
        {
            col.Spacing(6);

            // 1. Metadata Banner (Branch/Regional Office, Period Covered, Type of Service, Scope)
            col.Item().Border(0.6f).BorderColor("#94A3B8").Background("#F8FAFC").Padding(6).Table(t =>
            {
                t.ColumnsDefinition(c =>
                {
                    c.RelativeColumn(1.4f);
                    c.RelativeColumn(2.6f);
                    c.RelativeColumn(1.4f);
                    c.RelativeColumn(2.0f);
                });

                void AddMetaPair(string k1, string v1, string k2, string v2)
                {
                    t.Cell().PaddingVertical(1.5f).Text(k1).FontSize(7f).Bold().FontColor("#334155");
                    t.Cell().PaddingVertical(1.5f).Text(v1).FontSize(7f).Bold();
                    t.Cell().PaddingVertical(1.5f).Text(k2).FontSize(7f).Bold().FontColor("#334155");
                    t.Cell().PaddingVertical(1.5f).Text(v2).FontSize(7f).Bold();
                }

                AddMetaPair(
                    "Branch / Regional Office:",
                    string.IsNullOrWhiteSpace(_model.TenantName) ? "National Telecommunications Commission" : _model.TenantName,
                    "Type of Service:",
                    csm.TypeOfService);

                AddMetaPair(
                    "Period Covered:",
                    _model.Period,
                    "Total Respondents:",
                    $"{csm.TotalRespondents} ({csm.StructuredSurveyCount} CSM surveys)");

                AddMetaPair(
                    "Survey Scope:",
                    csm.ScopeLabel,
                    "Overall CSM Rating:",
                    FormatArtaPercent(csm.SqdOverall.OverallPercent ?? csm.Sqd0.OverallPercent));
            });

            // 2. Section 1: Demographic Profile (3 side-by-side tables matching template R7–R14)
            col.Item().Column(sec =>
            {
                sec.Item().Background("#1E293B").PaddingHorizontal(5).PaddingVertical(3)
                    .Text("I. DEMOGRAPHIC PROFILE").FontSize(7.2f).Bold().FontColor(Colors.White);

                sec.Item().PaddingTop(3).Row(row =>
                {
                    row.Spacing(6);

                    row.RelativeItem().Element(e => ComposeDemographicSubTable(e, "Age", csm.AgeBreakdown));
                    row.RelativeItem().Element(e => ComposeDemographicSubTable(e, "Sex", csm.SexBreakdown));
                    row.RelativeItem().Element(e => ComposeDemographicSubTable(e, "Customer Type", csm.CustomerTypeBreakdown));
                });
            });

            // 3. Section 2: External Services Availed (22 Charter Services + OP + OR)
            col.Item().Table(t =>
            {
                t.ColumnsDefinition(c =>
                {
                    c.RelativeColumn(6.8f);
                    c.RelativeColumn(1.1f);
                    c.RelativeColumn(1.1f);
                });

                t.Header(h =>
                {
                    RenderSectionTitleRow(h, 3, "II. EXTERNAL SERVICES AVAILED");
                    RenderTableHeaderCell(h, "External Services Availed", alignLeft: true);
                    RenderTableHeaderCell(h, "Frequency");
                    RenderTableHeaderCell(h, "Percentage");
                });

                int totalFreq = 0;
                foreach (var svc in csm.ExternalServices)
                {
                    totalFreq += svc.Frequency;
                    RenderBodyCell(t, svc.ServiceLabel, alignLeft: true);
                    RenderBodyCell(t, svc.Frequency > 0 ? svc.Frequency.ToString(CultureInfo.InvariantCulture) : "0");
                    RenderBodyCell(t, svc.Percentage.HasValue ? FormatArtaPercent(svc.Percentage) : "—");
                }

                RenderTotalCell(t, "TOTAL EXTERNAL SERVICES AVAILED", alignLeft: true);
                RenderTotalCell(t, totalFreq.ToString(CultureInfo.InvariantCulture));
                RenderTotalCell(t, totalFreq > 0 ? "100.00%" : "—");
            });

            // 4. Section 3: Citizen's Charter Answers (CC1, CC2, CC3)
            col.Item().Table(t =>
            {
                t.ColumnsDefinition(c =>
                {
                    c.RelativeColumn(2.4f);
                    c.RelativeColumn(4.4f);
                    c.RelativeColumn(1.1f);
                    c.RelativeColumn(1.1f);
                });

                t.Header(h =>
                {
                    RenderSectionTitleRow(h, 4, "III. CITIZEN'S CHARTER (CC) ANSWERS");
                    RenderTableHeaderCell(h, "Citizen's Charter Question", alignLeft: true);
                    RenderTableHeaderCell(h, "Response Option", alignLeft: true);
                    RenderTableHeaderCell(h, "Responses");
                    RenderTableHeaderCell(h, "Percentage");
                });

                RenderCcGroup(t, "CC1. Which of the following describes your awareness of the CC?", csm.Cc1Answers);
                RenderCcGroup(t, "CC2. If aware of CC, would you say that the CC of this office was…?", csm.Cc2Answers);
                RenderCcGroup(t, "CC3. If aware of CC, how much did the CC help you in your transaction?", csm.Cc3Answers);
            });

            // 5. Section 4: SQD0 & Service Quality Dimensions (SQD1–SQD8 + Overall)
            col.Item().Table(t =>
            {
                t.ColumnsDefinition(c =>
                {
                    c.RelativeColumn(2.6f); // Dimension
                    c.RelativeColumn(0.95f); // SA
                    c.RelativeColumn(0.85f); // A
                    c.RelativeColumn(1.05f); // Neither
                    c.RelativeColumn(0.85f); // D
                    c.RelativeColumn(0.95f); // SD
                    c.RelativeColumn(0.7f);  // N/A
                    c.RelativeColumn(0.95f); // Total
                    c.RelativeColumn(1.0f);  // Overall
                });

                t.Header(h =>
                {
                    RenderSectionTitleRow(h, 9, "IV. SERVICE QUALITY DIMENSIONS (SQD0 & SQD1–SQD8)");
                    RenderTableHeaderCell(h, "Service Quality Dimensions", alignLeft: true);
                    RenderTableHeaderCell(h, "Strongly Agree");
                    RenderTableHeaderCell(h, "Agree");
                    RenderTableHeaderCell(h, "Neither Agree nor Disagree");
                    RenderTableHeaderCell(h, "Disagree");
                    RenderTableHeaderCell(h, "Strongly Disagree");
                    RenderTableHeaderCell(h, "N/A");
                    RenderTableHeaderCell(h, "Total Responses");
                    RenderTableHeaderCell(h, "Overall");
                });

                // Standalone SQD0 row (highlighted)
                RenderSqdRow(t, csm.Sqd0, isHighlight: true);

                // SQD1 through SQD8
                foreach (var dim in csm.SqdDimensions)
                {
                    RenderSqdRow(t, dim, isHighlight: false);
                }

                // Overall row (sum of SQD1–SQD8)
                RenderSqdTotalRow(t, csm.SqdOverall);
            });

            col.Item().Text("ARTA CSM Formula: Overall % = (Strongly Agree + Agree) ÷ (Total Responses − N/A) × 100")
                .FontSize(6.2f).Italic().FontColor("#475569");

            // 6. Section 5: Overall Score per Service
            col.Item().Table(t =>
            {
                t.ColumnsDefinition(c =>
                {
                    c.RelativeColumn(7.4f);
                    c.RelativeColumn(1.6f);
                });

                t.Header(h =>
                {
                    RenderSectionTitleRow(h, 2, "V. OVERALL SCORE PER SERVICE");
                    RenderTableHeaderCell(h, "External Services Availed", alignLeft: true);
                    RenderTableHeaderCell(h, "Overall Rating");
                });

                foreach (var svc in csm.ExternalServices)
                {
                    RenderBodyCell(t, svc.ServiceLabel, alignLeft: true);
                    RenderBodyCell(
                        t,
                        svc.OverallRatingPercent.HasValue ? FormatArtaPercent(svc.OverallRatingPercent) : "—",
                        bold: svc.OverallRatingPercent.HasValue);
                }
            });

            // 7. Section 6: Comments and Suggestions Received from Clients
            col.Item().Table(t =>
            {
                t.ColumnsDefinition(c =>
                {
                    c.ConstantColumn(24);
                    c.RelativeColumn(1.1f);
                    c.RelativeColumn(2.1f);
                    c.RelativeColumn(4.8f);
                });

                t.Header(h =>
                {
                    RenderSectionTitleRow(h, 4, $"VI. COMMENTS AND SUGGESTIONS RECEIVED FROM CLIENTS ({csm.Comments.Count})");
                    RenderTableHeaderCell(h, "#");
                    RenderTableHeaderCell(h, "Date");
                    RenderTableHeaderCell(h, "Service / Channel", alignLeft: true);
                    RenderTableHeaderCell(h, "Comment / Suggestion", alignLeft: true);
                });

                if (csm.Comments.Count == 0)
                {
                    t.Cell().ColumnSpan(4).Border(0.4f).BorderColor("#94A3B8").Padding(6).AlignCenter()
                        .Text("No written comments or suggestions were submitted by clients for the selected reporting period.")
                        .FontSize(6.8f).Italic().FontColor("#64748B");
                }
                else
                {
                    int idx = 1;
                    foreach (var cm in csm.Comments)
                    {
                        RenderBodyCell(t, idx.ToString(CultureInfo.InvariantCulture));
                        RenderBodyCell(t, cm.CreatedAt.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture));
                        RenderBodyCell(t, $"{Truncate(cm.ServiceLabel, 48)} ({cm.Channel})", alignLeft: true);
                        RenderBodyCell(t, cm.Comment, alignLeft: true);
                        idx++;
                    }
                }
            });

            // 8. Section 7: Signatories (Prepared by / Certified Correct / Noted by)
            var preparedBy = ResolveMisOfficer("MIS / Planning Officer");
            var certifiedBy = ResolveChiefEod("Chief, Enforcement & Operations Division");
            var notedBy = ResolveRegionalDirector("Regional Director");

            col.Item().PaddingTop(4).ShowEntire().Element(e => ComposeSignatories(
                e,
                ("Prepared by:", preparedBy.Name, preparedBy.Role),
                ("Certified Correct:", certifiedBy.Name, certifiedBy.Role),
                ("Noted by:", notedBy.Name, notedBy.Role)));
        });
    }

    private static void ComposeDemographicSubTable(IContainer container, string title, IReadOnlyList<ArtaCsmCountRow> rows)
    {
        container.Table(t =>
        {
            t.ColumnsDefinition(c =>
            {
                c.RelativeColumn(3.0f);
                c.RelativeColumn(1.0f);
            });

            t.Header(h =>
            {
                RenderTableHeaderCell(h, title, alignLeft: true);
                RenderTableHeaderCell(h, "Total");
            });

            int total = 0;
            foreach (var r in rows)
            {
                total += r.Count;
                RenderBodyCell(t, r.Label, alignLeft: true);
                RenderBodyCell(t, r.Count.ToString(CultureInfo.InvariantCulture));
            }

            RenderTotalCell(t, "Total", alignLeft: true);
            RenderTotalCell(t, total.ToString(CultureInfo.InvariantCulture));
        });
    }

    private static void RenderCcGroup(TableDescriptor table, string question, IReadOnlyList<ArtaCsmCountRow> options)
    {
        for (int i = 0; i < options.Count; i++)
        {
            var opt = options[i];
            if (i == 0)
            {
                table.Cell().RowSpan((uint)options.Count).Border(0.4f).BorderColor("#94A3B8")
                    .Background("#F8FAFC").PaddingHorizontal(4).PaddingVertical(2.5f).AlignMiddle()
                    .Text(question).FontSize(6.5f).Bold();
            }

            RenderBodyCell(table, opt.Label, alignLeft: true);
            RenderBodyCell(table, opt.Count.ToString(CultureInfo.InvariantCulture));
            RenderBodyCell(table, opt.Percentage.HasValue ? FormatArtaPercent(opt.Percentage) : "—");
        }
    }

    private static void RenderSqdRow(TableDescriptor table, ArtaCsmSqdRow row, bool isHighlight)
    {
        if (isHighlight)
        {
            void Cell(string text, bool alignLeft = false, bool bold = false)
            {
                var c = table.Cell().Background("#EFF6FF").Border(0.5f).BorderColor("#94A3B8")
                    .PaddingHorizontal(3).PaddingVertical(2.5f).AlignMiddle();
                var aligned = alignLeft ? c.AlignLeft() : c.AlignCenter();
                var span = aligned.Text(text).FontSize(6.5f);
                if (bold) span.Bold();
            }

            Cell(row.Label, alignLeft: true, bold: true);
            Cell(row.StronglyAgree.ToString(CultureInfo.InvariantCulture));
            Cell(row.Agree.ToString(CultureInfo.InvariantCulture));
            Cell(row.Neither.ToString(CultureInfo.InvariantCulture));
            Cell(row.Disagree.ToString(CultureInfo.InvariantCulture));
            Cell(row.StronglyDisagree.ToString(CultureInfo.InvariantCulture));
            Cell(row.NotApplicable.ToString(CultureInfo.InvariantCulture));
            Cell(row.TotalResponses.ToString(CultureInfo.InvariantCulture), bold: true);
            Cell(FormatArtaPercent(row.OverallPercent), bold: true);
            return;
        }

        RenderBodyCell(table, row.Label, alignLeft: true);
        RenderBodyCell(table, row.StronglyAgree.ToString(CultureInfo.InvariantCulture));
        RenderBodyCell(table, row.Agree.ToString(CultureInfo.InvariantCulture));
        RenderBodyCell(table, row.Neither.ToString(CultureInfo.InvariantCulture));
        RenderBodyCell(table, row.Disagree.ToString(CultureInfo.InvariantCulture));
        RenderBodyCell(table, row.StronglyDisagree.ToString(CultureInfo.InvariantCulture));
        RenderBodyCell(table, row.NotApplicable.ToString(CultureInfo.InvariantCulture));
        RenderBodyCell(table, row.TotalResponses.ToString(CultureInfo.InvariantCulture), bold: true);
        RenderBodyCell(table, FormatArtaPercent(row.OverallPercent), bold: true);
    }

    private static void RenderSqdTotalRow(TableDescriptor table, ArtaCsmSqdRow row)
    {
        RenderTotalCell(table, row.Label, alignLeft: true);
        RenderTotalCell(table, row.StronglyAgree.ToString(CultureInfo.InvariantCulture));
        RenderTotalCell(table, row.Agree.ToString(CultureInfo.InvariantCulture));
        RenderTotalCell(table, row.Neither.ToString(CultureInfo.InvariantCulture));
        RenderTotalCell(table, row.Disagree.ToString(CultureInfo.InvariantCulture));
        RenderTotalCell(table, row.StronglyDisagree.ToString(CultureInfo.InvariantCulture));
        RenderTotalCell(table, row.NotApplicable.ToString(CultureInfo.InvariantCulture));
        RenderTotalCell(table, row.TotalResponses.ToString(CultureInfo.InvariantCulture));
        RenderTotalCell(table, FormatArtaPercent(row.OverallPercent));
    }

    private static string FormatArtaPercent(double? pct)
    {
        if (!pct.HasValue) return "N/A";
        return $"{pct.Value.ToString("0.00", CultureInfo.InvariantCulture)}%";
    }
}
