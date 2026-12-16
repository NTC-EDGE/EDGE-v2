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
    private void ComposeStaffProcessingSummaryReport(IContainer container)
    {
        var report = _model.StaffProcessingReport ?? new StaffProcessingReportDto();
        var officers = report.Officers ?? new List<OfficerProcessingSummaryItemDto>();

        container.Column(col =>
        {
            col.Spacing(6);

            // Filter & KPI strip
            col.Item().Background("#F8FAFC").Border(0.6f).BorderColor("#CBD5E1").Padding(6).Row(row =>
            {
                row.RelativeItem().Column(c =>
                {
                    c.Item().Text("ACTIVE OFFICERS").FontSize(6.2f).Bold().FontColor("#64748B");
                    c.Item().Text(report.TotalOfficersActive.ToString(CultureInfo.InvariantCulture)).FontSize(10.5f).Bold().FontColor("#0F172A");
                });
                row.RelativeItem().Column(c =>
                {
                    c.Item().Text("UNIQUE APPLICATIONS").FontSize(6.2f).Bold().FontColor("#64748B");
                    c.Item().Text(report.TotalDistinctApplications.ToString(CultureInfo.InvariantCulture)).FontSize(10.5f).Bold().FontColor("#1D4ED8");
                });
                row.RelativeItem().Column(c =>
                {
                    c.Item().Text("TOTAL PROCESSING ACTIONS").FontSize(6.2f).Bold().FontColor("#64748B");
                    c.Item().Text(report.TotalActions.ToString(CultureInfo.InvariantCulture)).FontSize(10.5f).Bold().FontColor("#0F766E");
                });
                row.RelativeItem().Column(c =>
                {
                    c.Item().Text("COLLECTIONS VERIFIED (PHP)").FontSize(6.2f).Bold().FontColor("#64748B");
                    c.Item().Text($"PHP {FormatCurrency(report.TotalAmountCollected)}").FontSize(10.5f).Bold().FontColor("#047857");
                });
            });

            var filterBadges = new List<string>();
            if (!string.IsNullOrWhiteSpace(_model.RoleFilter) && !_model.RoleFilter.Equals("all", StringComparison.OrdinalIgnoreCase))
            {
                filterBadges.Add($"Role: {_model.RoleFilter}");
            }
            if (!string.IsNullOrWhiteSpace(_model.SecondaryFilter) && !_model.SecondaryFilter.Equals("all", StringComparison.OrdinalIgnoreCase))
            {
                var matchedOfficer = report.AvailableOfficers?.FirstOrDefault(o =>
                    (o.UserId.HasValue && o.UserId.Value.ToString().Equals(_model.SecondaryFilter, StringComparison.OrdinalIgnoreCase)) ||
                    o.FullName.Equals(_model.SecondaryFilter, StringComparison.OrdinalIgnoreCase));
                filterBadges.Add($"Officer: {matchedOfficer?.FullName ?? _model.SecondaryFilter}");
            }
            if (!string.IsNullOrWhiteSpace(_model.FieldOfficeFilter))
            {
                filterBadges.Add($"Field Office: {_model.FieldOfficeFilter}");
            }

            if (filterBadges.Count > 0)
            {
                col.Item().Text($"Applied Filters: {string.Join("   •   ", filterBadges)}")
                    .FontSize(7f).Italic().FontColor("#475569");
            }

            // Main Per-Officer Processing Matrix
            col.Item().Table(table =>
            {
                table.ColumnsDefinition(cols =>
                {
                    cols.ConstantColumn(20);  // #
                    cols.RelativeColumn(2.4f); // Officer Name
                    cols.RelativeColumn(1.7f); // Role
                    cols.RelativeColumn(1.5f); // Office
                    cols.RelativeColumn(0.95f); // Evaluated
                    cols.RelativeColumn(0.9f);  // Endorsed
                    cols.RelativeColumn(1.0f);  // SOA Approved
                    cols.RelativeColumn(1.05f); // Payments Verified
                    cols.RelativeColumn(1.05f); // Issuance Approved
                    cols.RelativeColumn(0.95f); // Issued / Released
                    cols.RelativeColumn(0.9f);  // Returned
                    cols.RelativeColumn(1.0f);  // Unique Apps
                    cols.RelativeColumn(1.35f); // Collections (PHP)
                });

                static IContainer HeaderCell(IContainer c) =>
                    c.Background("#1E3A8A").Border(0.5f).BorderColor("#1E3A8A").PaddingVertical(4).PaddingHorizontal(3).AlignMiddle();

                static IContainer BodyCell(IContainer c, bool striped) =>
                    c.Background(striped ? "#F8FAFC" : "#FFFFFF").Border(0.4f).BorderColor("#CBD5E1").PaddingVertical(3.5f).PaddingHorizontal(3).AlignMiddle();

                static IContainer TotalCell(IContainer c) =>
                    c.Background("#E2E8F0").Border(0.6f).BorderColor("#64748B").PaddingVertical(4).PaddingHorizontal(3).AlignMiddle();

                table.Header(header =>
                {
                    header.Cell().Element(HeaderCell).AlignCenter().Text("#").FontSize(6.5f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).Text("OFFICER NAME").FontSize(6.5f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).Text("ROLE").FontSize(6.5f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).Text("FIELD OFFICE").FontSize(6.5f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).AlignRight().Text("EVALUATED").FontSize(6.2f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).AlignRight().Text("ENDORSED").FontSize(6.2f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).AlignRight().Text("SOA APPR.").FontSize(6.2f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).AlignRight().Text("PAYMENTS").FontSize(6.2f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).AlignRight().Text("ISS. APPR.").FontSize(6.2f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).AlignRight().Text("ISSUED").FontSize(6.2f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).AlignRight().Text("RETURNED").FontSize(6.2f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).AlignRight().Text("UNIQUE APPS").FontSize(6.2f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).AlignRight().Text("COLLECTED (PHP)").FontSize(6.2f).Bold().FontColor(Colors.White);
                });

                if (officers.Count == 0)
                {
                    table.Cell().ColumnSpan(13).Border(0.4f).BorderColor("#CBD5E1").Padding(14).AlignCenter()
                        .Text("No staff application processing records found for the selected period and filters.")
                        .FontSize(8f).Italic().FontColor("#64748B");
                }
                else
                {
                    for (var i = 0; i < officers.Count; i++)
                    {
                        var o = officers[i];
                        var striped = i % 2 == 1;
                        table.Cell().Element(c => BodyCell(c, striped)).AlignCenter().Text((i + 1).ToString(CultureInfo.InvariantCulture)).FontSize(7f);
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(o.OfficerName, 34)).FontSize(7f).Bold();
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(o.RoleName, 24)).FontSize(6.8f);
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(string.IsNullOrWhiteSpace(o.FieldOfficeName) ? "Regional Office" : o.FieldOfficeName, 22)).FontSize(6.8f);
                        table.Cell().Element(c => BodyCell(c, striped)).AlignRight().Text(FormatCountOrDash(o.EvaluatedCount)).FontSize(7f);
                        table.Cell().Element(c => BodyCell(c, striped)).AlignRight().Text(FormatCountOrDash(o.EndorsedCount)).FontSize(7f);
                        table.Cell().Element(c => BodyCell(c, striped)).AlignRight().Text(FormatCountOrDash(o.SoaApprovedCount)).FontSize(7f);
                        table.Cell().Element(c => BodyCell(c, striped)).AlignRight().Text(FormatCountOrDash(o.PaymentsVerifiedCount)).FontSize(7f);
                        table.Cell().Element(c => BodyCell(c, striped)).AlignRight().Text(FormatCountOrDash(o.IssuanceApprovedCount)).FontSize(7f);
                        table.Cell().Element(c => BodyCell(c, striped)).AlignRight().Text(FormatCountOrDash(o.IssuedReleasedCount)).FontSize(7f);
                        table.Cell().Element(c => BodyCell(c, striped)).AlignRight().Text(FormatCountOrDash(o.ReturnedCount)).FontSize(7f);
                        table.Cell().Element(c => BodyCell(c, striped)).AlignRight().Text(o.UniqueApplicationsCount.ToString(CultureInfo.InvariantCulture)).FontSize(7.2f).Bold().FontColor("#1D4ED8");
                        table.Cell().Element(c => BodyCell(c, striped)).AlignRight().Text(FormatZeroDash(o.TotalAmountCollected)).FontSize(7f);
                    }

                    // Grand Total row
                    table.Cell().ColumnSpan(4).Element(TotalCell).Text($"TOTAL ({officers.Count} OFFICER{(officers.Count == 1 ? "" : "S")})").FontSize(7f).Bold();
                    table.Cell().Element(TotalCell).AlignRight().Text(officers.Sum(x => x.EvaluatedCount).ToString(CultureInfo.InvariantCulture)).FontSize(7f).Bold();
                    table.Cell().Element(TotalCell).AlignRight().Text(officers.Sum(x => x.EndorsedCount).ToString(CultureInfo.InvariantCulture)).FontSize(7f).Bold();
                    table.Cell().Element(TotalCell).AlignRight().Text(officers.Sum(x => x.SoaApprovedCount).ToString(CultureInfo.InvariantCulture)).FontSize(7f).Bold();
                    table.Cell().Element(TotalCell).AlignRight().Text(officers.Sum(x => x.PaymentsVerifiedCount).ToString(CultureInfo.InvariantCulture)).FontSize(7f).Bold();
                    table.Cell().Element(TotalCell).AlignRight().Text(officers.Sum(x => x.IssuanceApprovedCount).ToString(CultureInfo.InvariantCulture)).FontSize(7f).Bold();
                    table.Cell().Element(TotalCell).AlignRight().Text(officers.Sum(x => x.IssuedReleasedCount).ToString(CultureInfo.InvariantCulture)).FontSize(7f).Bold();
                    table.Cell().Element(TotalCell).AlignRight().Text(officers.Sum(x => x.ReturnedCount).ToString(CultureInfo.InvariantCulture)).FontSize(7f).Bold();
                    table.Cell().Element(TotalCell).AlignRight().Text(report.TotalDistinctApplications.ToString(CultureInfo.InvariantCulture)).FontSize(7.2f).Bold().FontColor("#1E3A8A");
                    table.Cell().Element(TotalCell).AlignRight().Text(FormatCurrency(report.TotalAmountCollected)).FontSize(7f).Bold();
                }
            });

            col.Item().PaddingTop(8).ShowEntire().Element(c =>
            {
                var prepared = ResolvePreparedByCurrentOfficer("Authorized Regional Officer");
                var chief = ResolveChiefEod();
                var rd = ResolveRegionalDirector();
                ComposeSignatories(
                    c,
                    ("Prepared By:", prepared.Name, prepared.Role),
                    ("Reviewed By:", chief.Name, chief.Role),
                    ("Approved By:", rd.Name, rd.Role));
            });
        });
    }

    private void ComposeStaffProcessingDetailLedger(IContainer container)
    {
        var report = _model.StaffProcessingReport ?? new StaffProcessingReportDto();
        var details = report.Details ?? new List<OfficerProcessingDetailItemDto>();

        container.Column(col =>
        {
            col.Spacing(6);

            col.Item().Text($"DETAILED OFFICER PROCESSING LEDGER   •   {details.Count} ACTION RECORD(S) ACROSS {report.TotalDistinctApplications} UNIQUE APPLICATION(S)")
                .FontSize(7.5f).Bold().FontColor("#1E3A8A");

            col.Item().Table(table =>
            {
                table.ColumnsDefinition(cols =>
                {
                    cols.ConstantColumn(20);   // #
                    cols.RelativeColumn(1.2f); // Date/Time
                    cols.RelativeColumn(1.5f); // App / Ref #
                    cols.RelativeColumn(1.9f); // Service
                    cols.RelativeColumn(1.7f); // Applicant
                    cols.RelativeColumn(1.6f); // Officer
                    cols.RelativeColumn(1.2f); // Role
                    cols.RelativeColumn(1.2f); // Stage
                    cols.RelativeColumn(1.8f); // Action
                    cols.RelativeColumn(1.0f); // Status
                });

                static IContainer HeaderCell(IContainer c) =>
                    c.Background("#0F172A").Border(0.5f).BorderColor("#0F172A").PaddingVertical(4).PaddingHorizontal(3).AlignMiddle();

                static IContainer BodyCell(IContainer c, bool striped) =>
                    c.Background(striped ? "#F8FAFC" : "#FFFFFF").Border(0.4f).BorderColor("#CBD5E1").PaddingVertical(3).PaddingHorizontal(3).AlignMiddle();

                table.Header(header =>
                {
                    header.Cell().Element(HeaderCell).AlignCenter().Text("#").FontSize(6.3f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).Text("DATE").FontSize(6.3f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).Text("APPLICATION / REF #").FontSize(6.3f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).Text("SERVICE").FontSize(6.3f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).Text("APPLICANT").FontSize(6.3f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).Text("OFFICER").FontSize(6.3f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).Text("ROLE").FontSize(6.3f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).Text("STAGE").FontSize(6.3f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).Text("ACTION").FontSize(6.3f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).Text("STATUS").FontSize(6.3f).Bold().FontColor(Colors.White);
                });

                if (details.Count == 0)
                {
                    table.Cell().ColumnSpan(10).Border(0.4f).BorderColor("#CBD5E1").Padding(14).AlignCenter()
                        .Text("No detailed officer processing records found for the selected period and filters.")
                        .FontSize(8f).Italic().FontColor("#64748B");
                }
                else
                {
                    for (var i = 0; i < details.Count; i++)
                    {
                        var d = details[i];
                        var striped = i % 2 == 1;
                        var appRef = !string.IsNullOrWhiteSpace(d.ApplicationNumber) ? d.ApplicationNumber : d.ReferenceNumber;
                        table.Cell().Element(c => BodyCell(c, striped)).AlignCenter().Text((i + 1).ToString(CultureInfo.InvariantCulture)).FontSize(6.5f);
                        table.Cell().Element(c => BodyCell(c, striped)).Text(d.Timestamp.ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture)).FontSize(6.4f);
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(appRef, 20)).FontSize(6.5f).Bold();
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(d.ServiceName, 26)).FontSize(6.5f);
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(d.ApplicantName, 24)).FontSize(6.5f);
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(d.OfficerName, 22)).FontSize(6.5f).Bold();
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(d.RoleName, 18)).FontSize(6.4f);
                        table.Cell().Element(c => BodyCell(c, striped)).Text(d.Stage).FontSize(6.4f).Bold().FontColor("#0F766E");
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(d.Action, 28)).FontSize(6.4f);
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(d.CurrentStatus, 16)).FontSize(6.4f);
                    }
                }
            });

            col.Item().PaddingTop(8).ShowEntire().Element(c =>
            {
                var prepared = ResolvePreparedByCurrentOfficer("Authorized Regional Officer");
                var chief = ResolveChiefEod();
                var rd = ResolveRegionalDirector();
                ComposeSignatories(
                    c,
                    ("Prepared By:", prepared.Name, prepared.Role),
                    ("Reviewed By:", chief.Name, chief.Role),
                    ("Approved By:", rd.Name, rd.Role));
            });
        });
    }

    private static string FormatCountOrDash(int count) =>
        count > 0 ? count.ToString(CultureInfo.InvariantCulture) : "—";
}
