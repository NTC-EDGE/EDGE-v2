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
    private void ComposeExpiringAuthorizationsSummaryReport(IContainer container)
    {
        var report = _model.ExpiringAuthorizationsReport;
        var groups = report?.SummaryByApplication ?? new List<ExpiringAuthorizationGroupSummaryDto>();

        container.Column(col =>
        {
            col.Spacing(6);

            // KPI Summary Strip
            col.Item().Background("#F8FAFC").Border(0.6f).BorderColor("#CBD5E1").Padding(6).Row(row =>
            {
                row.RelativeItem().Column(c =>
                {
                    c.Item().Text("TOTAL MONITORED").FontSize(6.2f).Bold().FontColor("#64748B");
                    c.Item().Text((report?.TotalMonitoredCount ?? 0).ToString(CultureInfo.InvariantCulture))
                        .FontSize(10.5f).Bold().FontColor("#0F172A");
                });
                row.RelativeItem().Column(c =>
                {
                    c.Item().Text("EXPIRED (UNRENEWED)").FontSize(6.2f).Bold().FontColor("#64748B");
                    c.Item().Text((report?.ExpiredUnrenewedCount ?? 0).ToString(CultureInfo.InvariantCulture))
                        .FontSize(10.5f).Bold().FontColor("#BE123C");
                });
                row.RelativeItem().Column(c =>
                {
                    c.Item().Text("EXPIRING <= 30 DAYS").FontSize(6.2f).Bold().FontColor("#64748B");
                    c.Item().Text((report?.ExpiringWithin30DaysCount ?? 0).ToString(CultureInfo.InvariantCulture))
                        .FontSize(10.5f).Bold().FontColor("#D97706");
                });
                row.RelativeItem().Column(c =>
                {
                    c.Item().Text("EXPIRING 31-60 DAYS").FontSize(6.2f).Bold().FontColor("#64748B");
                    c.Item().Text((report?.ExpiringWithin60DaysCount ?? 0).ToString(CultureInfo.InvariantCulture))
                        .FontSize(10.5f).Bold().FontColor("#0369A1");
                });
                row.RelativeItem().Column(c =>
                {
                    c.Item().Text("EXPIRING 61-90 DAYS").FontSize(6.2f).Bold().FontColor("#64748B");
                    c.Item().Text((report?.ExpiringWithin90DaysCount ?? 0).ToString(CultureInfo.InvariantCulture))
                        .FontSize(10.5f).Bold().FontColor("#0F766E");
                });
                row.RelativeItem().Column(c =>
                {
                    c.Item().Text("RENEWAL IN PROGRESS").FontSize(6.2f).Bold().FontColor("#64748B");
                    c.Item().Text((report?.RenewalInProgressCount ?? 0).ToString(CultureInfo.InvariantCulture))
                        .FontSize(10.5f).Bold().FontColor("#4F46E5");
                });
            });

            var filterLine = BuildExpiringFilterLine(report);
            if (!string.IsNullOrWhiteSpace(filterLine))
            {
                col.Item().Text(filterLine).FontSize(7f).Italic().FontColor("#475569");
            }

            // Aging Matrix Grouped by Document Type & Application/Service
            col.Item().Table(table =>
            {
                table.ColumnsDefinition(cols =>
                {
                    cols.ConstantColumn(22);    // #
                    cols.RelativeColumn(1.4f);  // Document Type
                    cols.RelativeColumn(3.2f);  // Application / Service
                    cols.RelativeColumn(1.5f);  // Category
                    cols.RelativeColumn(1.0f);  // Expired
                    cols.RelativeColumn(1.0f);  // <= 30 Days
                    cols.RelativeColumn(1.0f);  // 31-60 Days
                    cols.RelativeColumn(1.0f);  // 61-90 Days
                    cols.RelativeColumn(1.1f);  // Renewal Filing
                    cols.RelativeColumn(0.95f); // Total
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
                    header.Cell().Element(HeaderCell).Text("DOCUMENT TYPE").FontSize(6.5f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).Text("APPLICATION / SERVICE").FontSize(6.5f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).Text("CATEGORY").FontSize(6.5f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).AlignRight().Text("EXPIRED").FontSize(6.3f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).AlignRight().Text("<= 30D").FontSize(6.3f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).AlignRight().Text("31-60D").FontSize(6.3f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).AlignRight().Text("61-90D").FontSize(6.3f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).AlignRight().Text("RENEWING").FontSize(6.3f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).AlignRight().Text("TOTAL").FontSize(6.5f).Bold().FontColor(Colors.White);
                });

                if (groups.Count == 0)
                {
                    table.Cell().ColumnSpan(10).Border(0.4f).BorderColor("#CBD5E1").Padding(14).AlignCenter()
                        .Text("No expired or expiring licenses, permits, or certificates match the selected filters.")
                        .FontSize(8f).Italic().FontColor("#64748B");
                }
                else
                {
                    for (var i = 0; i < groups.Count; i++)
                    {
                        var g = groups[i];
                        var striped = i % 2 == 1;
                        table.Cell().Element(c => BodyCell(c, striped)).AlignCenter().Text((i + 1).ToString(CultureInfo.InvariantCulture)).FontSize(7f);
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(g.DocumentType, 22)).FontSize(7f).Bold();
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(g.ServiceName, 54)).FontSize(7f);
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(g.ServiceCategory, 24)).FontSize(6.8f).FontColor("#475569");
                        table.Cell().Element(c => BodyCell(c, striped)).AlignRight().Text(FormatCountOrDash(g.ExpiredCount))
                            .FontSize(7f).Bold().FontColor(g.ExpiredCount > 0 ? "#BE123C" : "#64748B");
                        table.Cell().Element(c => BodyCell(c, striped)).AlignRight().Text(FormatCountOrDash(g.Expiring30Count))
                            .FontSize(7f).FontColor(g.Expiring30Count > 0 ? "#B45309" : "#64748B");
                        table.Cell().Element(c => BodyCell(c, striped)).AlignRight().Text(FormatCountOrDash(g.Expiring60Count)).FontSize(7f);
                        table.Cell().Element(c => BodyCell(c, striped)).AlignRight().Text(FormatCountOrDash(g.Expiring90Count)).FontSize(7f);
                        table.Cell().Element(c => BodyCell(c, striped)).AlignRight().Text(FormatCountOrDash(g.RenewalInProgressCount)).FontSize(7f);
                        table.Cell().Element(c => BodyCell(c, striped)).AlignRight().Text(g.TotalCount.ToString(CultureInfo.InvariantCulture)).FontSize(7.2f).Bold().FontColor("#1E3A8A");
                    }

                    table.Cell().ColumnSpan(4).Element(TotalCell).Text($"GRAND TOTAL ({groups.Count} SERVICE GROUP{(groups.Count == 1 ? "" : "S")})").FontSize(7f).Bold();
                    table.Cell().Element(TotalCell).AlignRight().Text(groups.Sum(x => x.ExpiredCount).ToString(CultureInfo.InvariantCulture)).FontSize(7f).Bold().FontColor("#BE123C");
                    table.Cell().Element(TotalCell).AlignRight().Text(groups.Sum(x => x.Expiring30Count).ToString(CultureInfo.InvariantCulture)).FontSize(7f).Bold();
                    table.Cell().Element(TotalCell).AlignRight().Text(groups.Sum(x => x.Expiring60Count).ToString(CultureInfo.InvariantCulture)).FontSize(7f).Bold();
                    table.Cell().Element(TotalCell).AlignRight().Text(groups.Sum(x => x.Expiring90Count).ToString(CultureInfo.InvariantCulture)).FontSize(7f).Bold();
                    table.Cell().Element(TotalCell).AlignRight().Text(groups.Sum(x => x.RenewalInProgressCount).ToString(CultureInfo.InvariantCulture)).FontSize(7f).Bold();
                    table.Cell().Element(TotalCell).AlignRight().Text((report?.TotalMonitoredCount ?? 0).ToString(CultureInfo.InvariantCulture)).FontSize(7.2f).Bold().FontColor("#1E3A8A");
                }
            });

            col.Item().PaddingTop(8).ShowEntire().Element(c =>
            {
                var prepared = ResolvePreparedByCurrentOfficer("Authorized Licensing Officer");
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

    private void ComposeExpiringAuthorizationsDetailLedger(IContainer container)
    {
        var report = _model.ExpiringAuthorizationsReport;
        var items = report?.Items ?? new List<ExpiringAuthorizationItemDto>();

        container.Column(col =>
        {
            col.Spacing(6);

            var filterLine = BuildExpiringFilterLine(report);
            if (!string.IsNullOrWhiteSpace(filterLine))
            {
                col.Item().Text(filterLine).FontSize(7f).Italic().FontColor("#475569");
            }

            col.Item().Table(table =>
            {
                table.ColumnsDefinition(cols =>
                {
                    cols.ConstantColumn(20);   // #
                    cols.RelativeColumn(1.45f); // Control / License No.
                    cols.RelativeColumn(1.05f); // Doc Type
                    cols.RelativeColumn(2.15f); // Application / Service
                    cols.RelativeColumn(2.0f);  // Grantee / Licensee
                    cols.RelativeColumn(1.25f); // Call Sign / App Ref
                    cols.RelativeColumn(1.25f); // Field Office
                    cols.RelativeColumn(0.95f); // Issue Date
                    cols.RelativeColumn(0.95f); // Expiry Date
                    cols.RelativeColumn(1.05f); // Status / Days
                    cols.RelativeColumn(1.1f);  // Renewal Status
                });

                static IContainer HeaderCell(IContainer c) =>
                    c.Background("#1E3A8A").Border(0.5f).BorderColor("#1E3A8A").PaddingVertical(4).PaddingHorizontal(2.5f).AlignMiddle();

                static IContainer BodyCell(IContainer c, bool striped) =>
                    c.Background(striped ? "#F8FAFC" : "#FFFFFF").Border(0.4f).BorderColor("#CBD5E1").PaddingVertical(3f).PaddingHorizontal(2.5f).AlignMiddle();

                table.Header(header =>
                {
                    header.Cell().Element(HeaderCell).AlignCenter().Text("#").FontSize(6.2f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).Text("LICENSE / PERMIT NO.").FontSize(6.2f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).Text("TYPE").FontSize(6.2f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).Text("APPLICATION / SERVICE").FontSize(6.2f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).Text("GRANTEE / ENTITY").FontSize(6.2f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).Text("REF / CALL SIGN").FontSize(6.2f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).Text("FIELD OFFICE").FontSize(6.2f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).AlignCenter().Text("ISSUED").FontSize(6.2f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).AlignCenter().Text("EXPIRY").FontSize(6.2f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).AlignCenter().Text("DAYS").FontSize(6.2f).Bold().FontColor(Colors.White);
                    header.Cell().Element(HeaderCell).AlignCenter().Text("RENEWAL").FontSize(6.2f).Bold().FontColor(Colors.White);
                });

                if (items.Count == 0)
                {
                    table.Cell().ColumnSpan(11).Border(0.4f).BorderColor("#CBD5E1").Padding(14).AlignCenter()
                        .Text("No expired or expiring licenses, permits, or certificates match the selected filters.")
                        .FontSize(8f).Italic().FontColor("#64748B");
                }
                else
                {
                    for (var i = 0; i < items.Count; i++)
                    {
                        var item = items[i];
                        var striped = i % 2 == 1;
                        var refDisplay = !string.IsNullOrWhiteSpace(item.CallSign)
                            ? $"{item.CallSign} ({item.ApplicationNumber})"
                            : item.ApplicationNumber;

                        var daysLabel = item.DaysUntilExpiry < 0
                            ? $"{Math.Abs(item.DaysUntilExpiry)}d overdue"
                            : item.DaysUntilExpiry == 0
                                ? "Expires today"
                                : $"{item.DaysUntilExpiry}d left";
                        var daysColor = item.DaysUntilExpiry < 0
                            ? "#BE123C"
                            : item.DaysUntilExpiry <= 30
                                ? "#B45309"
                                : "#0F766E";

                        var renewalDisplay = item.RenewalStatus switch
                        {
                            "Renewed" => !string.IsNullOrWhiteSpace(item.ActiveRenewalReferenceNumber)
                                ? $"Renewed ({item.ActiveRenewalReferenceNumber})"
                                : "Renewed",
                            "RenewalInProgress" => !string.IsNullOrWhiteSpace(item.ActiveRenewalReferenceNumber)
                                ? $"In Progress ({item.ActiveRenewalReferenceNumber})"
                                : "In Progress",
                            _ => "Unrenewed"
                        };

                        table.Cell().Element(c => BodyCell(c, striped)).AlignCenter().Text((i + 1).ToString(CultureInfo.InvariantCulture)).FontSize(6.5f);
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(item.LicenseNumber, 24)).FontSize(6.6f).Bold();
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(item.DocumentType, 16)).FontSize(6.5f);
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(item.ServiceName, 36)).FontSize(6.5f);
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(item.GranteeName, 32)).FontSize(6.6f).Bold();
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(refDisplay, 22)).FontSize(6.3f).FontColor("#334155");
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(item.FieldOfficeName, 20)).FontSize(6.3f);
                        table.Cell().Element(c => BodyCell(c, striped)).AlignCenter().Text(item.IssueDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)).FontSize(6.4f);
                        table.Cell().Element(c => BodyCell(c, striped)).AlignCenter().Text(item.ExpiryDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)).FontSize(6.4f).Bold();
                        table.Cell().Element(c => BodyCell(c, striped)).AlignCenter().Text(daysLabel).FontSize(6.4f).Bold().FontColor(daysColor);
                        table.Cell().Element(c => BodyCell(c, striped)).AlignCenter().Text(Truncate(renewalDisplay, 20)).FontSize(6.3f);
                    }
                }
            });

            col.Item().PaddingTop(8).ShowEntire().Element(c =>
            {
                var prepared = ResolvePreparedByCurrentOfficer("Authorized Licensing Officer");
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

    private string BuildExpiringFilterLine(ExpiringAuthorizationsReportDto? report)
    {
        var badges = new List<string>
        {
            $"As of: {(report?.AsOfDate ?? DateTime.UtcNow).ToString("MMMM dd, yyyy", CultureInfo.InvariantCulture)}"
        };

        var expMode = _model.ExpiryStatusFilter ?? report?.ExpiryStatusFilter ?? "all";
        var expLabel = expMode.ToLowerInvariant() switch
        {
            "expired" => "Expired Only",
            "expiring-30" => "Expiring <= 30 Days",
            "expiring-60" => "Expiring <= 60 Days",
            "expiring-90" => "Expiring <= 90 Days",
            "custom" => $"Expiry Date Range ({_model.StartDate} to {_model.EndDate})",
            _ => "All Expired & Expiring <= 90 Days"
        };
        badges.Add($"Expiry Window: {expLabel}");

        if (!string.IsNullOrWhiteSpace(_model.DocumentTypeFilter) && !_model.DocumentTypeFilter.Equals("all", StringComparison.OrdinalIgnoreCase))
        {
            badges.Add($"Document Type: {_model.DocumentTypeFilter}");
        }
        if (!string.IsNullOrWhiteSpace(_model.SecondaryFilter) && !_model.SecondaryFilter.Equals("all", StringComparison.OrdinalIgnoreCase))
        {
            badges.Add($"Application / Service: {_model.SecondaryFilter}");
        }

        var renMode = _model.RenewalStatusFilter ?? report?.RenewalStatusFilter ?? "unrenewed";
        var renLabel = renMode.ToLowerInvariant() switch
        {
            "in-progress" => "Renewal In Progress",
            "renewed" => "Already Renewed",
            "all" => "All Renewal States",
            _ => "Unrenewed Only"
        };
        badges.Add($"Renewal: {renLabel}");

        if (!string.IsNullOrWhiteSpace(_model.FieldOfficeFilter))
        {
            badges.Add($"Field Office: {_model.FieldOfficeFilter}");
        }

        return $"Applied Filters: {string.Join("   •   ", badges)}";
    }
}
