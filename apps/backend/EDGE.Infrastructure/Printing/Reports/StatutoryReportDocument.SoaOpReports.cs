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
    private void ComposeSoaSummaryReport(IContainer container)
    {
        var report = _model.SoaReport;
        var statusRows = report?.StatusBreakdown ?? Array.Empty<BillingStatusBreakdownDto>();
        var serviceRows = report?.ServiceBreakdown ?? Array.Empty<BillingGroupBreakdownDto>();

        container.Column(col =>
        {
            col.Spacing(6);

            // KPI Summary Strip
            col.Item().Background("#F8FAFC").Border(0.6f).BorderColor("#CBD5E1").Padding(6).Row(row =>
            {
                row.RelativeItem().Column(c =>
                {
                    c.Item().Text("TOTAL SOAs").FontSize(6.2f).Bold().FontColor("#64748B");
                    c.Item().Text((report?.TotalSoaCount ?? 0).ToString(CultureInfo.InvariantCulture))
                        .FontSize(10.5f).Bold().FontColor("#0F172A");
                });
                row.RelativeItem().Column(c =>
                {
                    c.Item().Text("TOTAL ASSESSED (PHP)").FontSize(6.2f).Bold().FontColor("#64748B");
                    c.Item().Text($"PHP {FormatCurrency(report?.TotalAssessedAmount ?? 0m)}")
                        .FontSize(10.5f).Bold().FontColor("#0369A1");
                });
                row.RelativeItem().Column(c =>
                {
                    c.Item().Text("APPROVED").FontSize(6.2f).Bold().FontColor("#64748B");
                    c.Item().Text($"{report?.ApprovedCount ?? 0} (PHP {FormatCurrency(report?.ApprovedAmount ?? 0m)})")
                        .FontSize(8.8f).Bold().FontColor("#059669");
                });
                row.RelativeItem().Column(c =>
                {
                    c.Item().Text("FOR OP / PENDING").FontSize(6.2f).Bold().FontColor("#64748B");
                    c.Item().Text($"{(report?.ForOpCount ?? 0) + (report?.PendingCount ?? 0)} (PHP {FormatCurrency((report?.ForOpAmount ?? 0m) + (report?.PendingAmount ?? 0m))})")
                        .FontSize(8.8f).Bold().FontColor("#D97706");
                });
                row.RelativeItem().Column(c =>
                {
                    c.Item().Text("RETURNED").FontSize(6.2f).Bold().FontColor("#64748B");
                    c.Item().Text($"{report?.ReturnedCount ?? 0}")
                        .FontSize(10f).Bold().FontColor("#DC2626");
                });
                row.RelativeItem().Column(c =>
                {
                    c.Item().Text("REGULAR / ASSESSMENT").FontSize(6.2f).Bold().FontColor("#64748B");
                    c.Item().Text($"{report?.RegularCount ?? 0} / {report?.AssessmentOnlyCount ?? 0}")
                        .FontSize(10f).Bold().FontColor("#334155");
                });
            });

            var filterLine = BuildSoaFilterLine(report);
            if (!string.IsNullOrWhiteSpace(filterLine))
            {
                col.Item().Text(filterLine).FontSize(7f).Italic().FontColor("#475569");
            }

            // Section 1: Breakdown by SOA Status
            col.Item().Text("I. SUMMARY BY SOA STATUS").FontSize(7.8f).Bold().FontColor("#1E3A8A");
            col.Item().Table(table =>
            {
                table.ColumnsDefinition(cols =>
                {
                    cols.RelativeColumn(3f);
                    cols.RelativeColumn(1.2f);
                    cols.RelativeColumn(1.8f);
                    cols.RelativeColumn(1.2f);
                });

                static IContainer HeaderCell(IContainer c) =>
                    c.Background("#1E3A8A").Border(0.5f).BorderColor("#1E3A8A").PaddingVertical(4).PaddingHorizontal(4).AlignMiddle();
                static IContainer BodyCell(IContainer c, bool striped) =>
                    c.Background(striped ? "#F8FAFC" : "#FFFFFF").Border(0.4f).BorderColor("#CBD5E1").PaddingVertical(3.5f).PaddingHorizontal(4).AlignMiddle();
                static IContainer TotalCell(IContainer c) =>
                    c.Background("#E2E8F0").Border(0.6f).BorderColor("#64748B").PaddingVertical(4).PaddingHorizontal(4).AlignMiddle();

                table.Header(h =>
                {
                    h.Cell().Element(HeaderCell).Text("SOA STATUS").FontSize(6.8f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).AlignRight().Text("COUNT").FontSize(6.8f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).AlignRight().Text("ASSESSED AMOUNT (PHP)").FontSize(6.8f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).AlignRight().Text("SHARE (%)").FontSize(6.8f).Bold().FontColor(Colors.White);
                });

                var grandCount = report?.TotalSoaCount ?? 0;
                for (var i = 0; i < statusRows.Count; i++)
                {
                    var s = statusRows[i];
                    var share = grandCount > 0 ? Math.Round((double)s.Count / grandCount * 100.0, 1) : 0.0;
                    var striped = i % 2 == 1;
                    table.Cell().Element(c => BodyCell(c, striped)).Text(s.Status).FontSize(7.2f).Bold();
                    table.Cell().Element(c => BodyCell(c, striped)).AlignRight().Text(s.Count.ToString(CultureInfo.InvariantCulture)).FontSize(7.2f);
                    table.Cell().Element(c => BodyCell(c, striped)).AlignRight().Text(FormatCurrency(s.TotalAmount)).FontSize(7.2f);
                    table.Cell().Element(c => BodyCell(c, striped)).AlignRight().Text($"{share:0.0}%").FontSize(7.2f);
                }

                table.Cell().Element(TotalCell).Text("GRAND TOTAL").FontSize(7.2f).Bold();
                table.Cell().Element(TotalCell).AlignRight().Text(grandCount.ToString(CultureInfo.InvariantCulture)).FontSize(7.2f).Bold();
                table.Cell().Element(TotalCell).AlignRight().Text(FormatCurrency(report?.TotalAssessedAmount ?? 0m)).FontSize(7.2f).Bold().FontColor("#0369A1");
                table.Cell().Element(TotalCell).AlignRight().Text(grandCount > 0 ? "100.0%" : "0.0%").FontSize(7.2f).Bold();
            });

            // Section 2: Breakdown by Service / Application
            col.Item().PaddingTop(4).Text("II. SUMMARY BY SERVICE / APPLICATION").FontSize(7.8f).Bold().FontColor("#1E3A8A");
            col.Item().Table(table =>
            {
                table.ColumnsDefinition(cols =>
                {
                    cols.ConstantColumn(22);
                    cols.RelativeColumn(3.8f);
                    cols.RelativeColumn(1.0f);
                    cols.RelativeColumn(1.6f);
                    cols.RelativeColumn(1.6f);
                    cols.RelativeColumn(1.6f);
                });

                static IContainer HeaderCell(IContainer c) =>
                    c.Background("#0369A1").Border(0.5f).BorderColor("#0369A1").PaddingVertical(4).PaddingHorizontal(4).AlignMiddle();
                static IContainer BodyCell(IContainer c, bool striped) =>
                    c.Background(striped ? "#F8FAFC" : "#FFFFFF").Border(0.4f).BorderColor("#CBD5E1").PaddingVertical(3.5f).PaddingHorizontal(4).AlignMiddle();
                static IContainer TotalCell(IContainer c) =>
                    c.Background("#E2E8F0").Border(0.6f).BorderColor("#64748B").PaddingVertical(4).PaddingHorizontal(4).AlignMiddle();

                table.Header(h =>
                {
                    h.Cell().Element(HeaderCell).AlignCenter().Text("#").FontSize(6.5f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).Text("SERVICE / APPLICATION").FontSize(6.5f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).AlignRight().Text("SOAs").FontSize(6.5f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).AlignRight().Text("APPROVED (PHP)").FontSize(6.5f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).AlignRight().Text("PENDING/OTHER (PHP)").FontSize(6.5f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).AlignRight().Text("TOTAL ASSESSED (PHP)").FontSize(6.5f).Bold().FontColor(Colors.White);
                });

                if (serviceRows.Count == 0)
                {
                    table.Cell().ColumnSpan(6).Border(0.4f).BorderColor("#CBD5E1").Padding(12).AlignCenter()
                        .Text("No Statements of Account match the selected period and filters.")
                        .FontSize(8f).Italic().FontColor("#64748B");
                }
                else
                {
                    for (var i = 0; i < serviceRows.Count; i++)
                    {
                        var g = serviceRows[i];
                        var striped = i % 2 == 1;
                        table.Cell().Element(c => BodyCell(c, striped)).AlignCenter().Text((i + 1).ToString(CultureInfo.InvariantCulture)).FontSize(7f);
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(g.GroupName, 64)).FontSize(7f);
                        table.Cell().Element(c => BodyCell(c, striped)).AlignRight().Text(g.Count.ToString(CultureInfo.InvariantCulture)).FontSize(7f);
                        table.Cell().Element(c => BodyCell(c, striped)).AlignRight().Text(FormatCurrency(g.CollectedAmount)).FontSize(7f).FontColor("#059669");
                        table.Cell().Element(c => BodyCell(c, striped)).AlignRight().Text(FormatCurrency(g.BalanceAmount)).FontSize(7f).FontColor("#B45309");
                        table.Cell().Element(c => BodyCell(c, striped)).AlignRight().Text(FormatCurrency(g.TotalAmount)).FontSize(7.1f).Bold().FontColor("#0F172A");
                    }

                    table.Cell().ColumnSpan(2).Element(TotalCell).Text($"GRAND TOTAL ({serviceRows.Count} SERVICE{(serviceRows.Count == 1 ? "" : "S")})").FontSize(7.1f).Bold();
                    table.Cell().Element(TotalCell).AlignRight().Text((report?.TotalSoaCount ?? 0).ToString(CultureInfo.InvariantCulture)).FontSize(7.1f).Bold();
                    table.Cell().Element(TotalCell).AlignRight().Text(FormatCurrency(serviceRows.Sum(x => x.CollectedAmount))).FontSize(7.1f).Bold().FontColor("#059669");
                    table.Cell().Element(TotalCell).AlignRight().Text(FormatCurrency(serviceRows.Sum(x => x.BalanceAmount))).FontSize(7.1f).Bold().FontColor("#B45309");
                    table.Cell().Element(TotalCell).AlignRight().Text(FormatCurrency(report?.TotalAssessedAmount ?? 0m)).FontSize(7.2f).Bold().FontColor("#0369A1");
                }
            });

            col.Item().PaddingTop(8).ShowEntire().Element(c =>
            {
                var prepared = ResolvePreparedByCurrentOfficer("Revenue / Licensing Officer");
                var accountant = ResolveRegionalAccountant();
                var rd = ResolveRegionalDirector();
                ComposeSignatories(
                    c,
                    ("Prepared By:", prepared.Name, prepared.Role),
                    ("Certified Correct:", accountant.Name, accountant.Role),
                    ("Approved By:", rd.Name, rd.Role));
            });
        });
    }

    private void ComposeSoaDetailRegister(IContainer container)
    {
        var report = _model.SoaReport;
        var items = report?.Items ?? Array.Empty<SoaReportItemDto>();

        container.Column(col =>
        {
            col.Spacing(5);

            var filterLine = BuildSoaFilterLine(report);
            if (!string.IsNullOrWhiteSpace(filterLine))
            {
                col.Item().Text(filterLine).FontSize(7f).Italic().FontColor("#475569");
            }

            col.Item().Table(table =>
            {
                table.ColumnsDefinition(cols =>
                {
                    cols.ConstantColumn(20);   // #
                    cols.RelativeColumn(1.25f); // SOA No.
                    cols.RelativeColumn(0.95f); // Date Issued
                    cols.RelativeColumn(1.15f); // App Ref #
                    cols.RelativeColumn(1.85f); // Payor
                    cols.RelativeColumn(1.85f); // Service
                    cols.RelativeColumn(0.85f); // Intent
                    cols.RelativeColumn(0.95f); // Status
                    cols.RelativeColumn(1.15f); // Linked OP
                    cols.RelativeColumn(1.15f); // Approved By
                    cols.RelativeColumn(1.15f); // Total Amount
                });

                static IContainer HeaderCell(IContainer c) =>
                    c.Background("#1E3A8A").Border(0.5f).BorderColor("#1E3A8A").PaddingVertical(3.5f).PaddingHorizontal(2.5f).AlignMiddle();
                static IContainer BodyCell(IContainer c, bool striped) =>
                    c.Background(striped ? "#F8FAFC" : "#FFFFFF").Border(0.4f).BorderColor("#CBD5E1").PaddingVertical(3f).PaddingHorizontal(2.5f).AlignMiddle();
                static IContainer TotalCell(IContainer c) =>
                    c.Background("#E2E8F0").Border(0.6f).BorderColor("#64748B").PaddingVertical(4).PaddingHorizontal(3).AlignMiddle();

                table.Header(h =>
                {
                    h.Cell().Element(HeaderCell).AlignCenter().Text("#").FontSize(6.2f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).Text("SOA NO.").FontSize(6.2f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).Text("DATE").FontSize(6.2f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).Text("APPLICATION REF").FontSize(6.2f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).Text("PAYOR / ISSUED TO").FontSize(6.2f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).Text("SERVICE").FontSize(6.2f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).Text("INTENT").FontSize(6.2f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).Text("STATUS").FontSize(6.2f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).Text("OP NO.").FontSize(6.2f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).Text("APPROVED BY").FontSize(6.2f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).AlignRight().Text("AMOUNT (PHP)").FontSize(6.2f).Bold().FontColor(Colors.White);
                });

                if (items.Count == 0)
                {
                    table.Cell().ColumnSpan(11).Border(0.4f).BorderColor("#CBD5E1").Padding(14).AlignCenter()
                        .Text("No Statement of Account records match the selected filters.")
                        .FontSize(8f).Italic().FontColor("#64748B");
                }
                else
                {
                    for (var i = 0; i < items.Count; i++)
                    {
                        var item = items[i];
                        var striped = i % 2 == 1;
                        var statusColor = item.Status switch
                        {
                            "Approved" => "#059669",
                            "Returned" => "#DC2626",
                            _ => "#B45309",
                        };

                        table.Cell().Element(c => BodyCell(c, striped)).AlignCenter().Text((i + 1).ToString(CultureInfo.InvariantCulture)).FontSize(6.5f);
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(item.SoaNumber, 20)).FontSize(6.6f).Bold();
                        table.Cell().Element(c => BodyCell(c, striped)).Text(item.CreatedAt.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)).FontSize(6.4f);
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(item.ReferenceNumber, 18)).FontSize(6.5f);
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(item.PayorName, 30)).FontSize(6.5f);
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(item.ServiceName, 30)).FontSize(6.4f);
                        table.Cell().Element(c => BodyCell(c, striped)).Text(item.FilingIntent == "AssessmentOnly" ? "Assessment" : "Regular").FontSize(6.3f);
                        table.Cell().Element(c => BodyCell(c, striped)).Text(FormatSoaStatusLabel(item.Status)).FontSize(6.3f).Bold().FontColor(statusColor);
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(item.LinkedOpNumber, 18)).FontSize(6.4f);
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(item.ApprovedByName, 20)).FontSize(6.3f);
                        table.Cell().Element(c => BodyCell(c, striped)).AlignRight().Text(FormatCurrency(item.TotalAmount)).FontSize(6.6f).Bold();
                    }

                    table.Cell().ColumnSpan(10).Element(TotalCell).Text($"GRAND TOTAL ({items.Count} SOA RECORD{(items.Count == 1 ? "" : "S")})").FontSize(7f).Bold();
                    table.Cell().Element(TotalCell).AlignRight().Text(FormatCurrency(report?.TotalAssessedAmount ?? 0m)).FontSize(7.2f).Bold().FontColor("#0369A1");
                }
            });

            col.Item().PaddingTop(8).ShowEntire().Element(c =>
            {
                var prepared = ResolvePreparedByCurrentOfficer("Revenue / Licensing Officer");
                var accountant = ResolveRegionalAccountant();
                var rd = ResolveRegionalDirector();
                ComposeSignatories(
                    c,
                    ("Prepared By:", prepared.Name, prepared.Role),
                    ("Certified Correct:", accountant.Name, accountant.Role),
                    ("Approved By:", rd.Name, rd.Role));
            });
        });
    }

    private void ComposeOpSummaryReport(IContainer container)
    {
        var report = _model.OpReport;
        var statusRows = report?.StatusBreakdown ?? Array.Empty<BillingStatusBreakdownDto>();
        var methodRows = report?.PaymentMethodBreakdown ?? Array.Empty<BillingGroupBreakdownDto>();
        var serviceRows = report?.ServiceBreakdown ?? Array.Empty<BillingGroupBreakdownDto>();

        container.Column(col =>
        {
            col.Spacing(6);

            // KPI Summary Strip
            col.Item().Background("#F8FAFC").Border(0.6f).BorderColor("#CBD5E1").Padding(6).Row(row =>
            {
                row.RelativeItem().Column(c =>
                {
                    c.Item().Text("TOTAL OPs").FontSize(6.2f).Bold().FontColor("#64748B");
                    c.Item().Text((report?.TotalOpCount ?? 0).ToString(CultureInfo.InvariantCulture))
                        .FontSize(10.5f).Bold().FontColor("#0F172A");
                });
                row.RelativeItem().Column(c =>
                {
                    c.Item().Text("TOTAL BILLED (PHP)").FontSize(6.2f).Bold().FontColor("#64748B");
                    c.Item().Text($"PHP {FormatCurrency(report?.TotalAmountDue ?? 0m)}")
                        .FontSize(10f).Bold().FontColor("#1D4ED8");
                });
                row.RelativeItem().Column(c =>
                {
                    c.Item().Text("TOTAL COLLECTED (PHP)").FontSize(6.2f).Bold().FontColor("#64748B");
                    c.Item().Text($"PHP {FormatCurrency(report?.TotalAmountReceived ?? 0m)}")
                        .FontSize(10f).Bold().FontColor("#059669");
                });
                row.RelativeItem().Column(c =>
                {
                    c.Item().Text("OUTSTANDING BALANCE").FontSize(6.2f).Bold().FontColor("#64748B");
                    c.Item().Text($"PHP {FormatCurrency(report?.TotalOutstandingBalance ?? 0m)}")
                        .FontSize(10f).Bold().FontColor("#D97706");
                });
                row.RelativeItem().Column(c =>
                {
                    c.Item().Text("COLLECTION RATE").FontSize(6.2f).Bold().FontColor("#64748B");
                    c.Item().Text($"{(report?.CollectionRatePercent ?? 0.0):0.0}%")
                        .FontSize(10.5f).Bold().FontColor("#0F766E");
                });
            });

            var filterLine = BuildOpFilterLine(report);
            if (!string.IsNullOrWhiteSpace(filterLine))
            {
                col.Item().Text(filterLine).FontSize(7f).Italic().FontColor("#475569");
            }

            // Section 1: Side-by-Side Status & Payment Method Breakdowns
            col.Item().Row(row =>
            {
                row.Spacing(10);

                row.RelativeItem().Column(left =>
                {
                    left.Spacing(3);
                    left.Item().Text("I. SUMMARY BY OP STATUS").FontSize(7.5f).Bold().FontColor("#1E3A8A");
                    left.Item().Table(table =>
                    {
                        table.ColumnsDefinition(cols =>
                        {
                            cols.RelativeColumn(2.2f);
                            cols.RelativeColumn(0.9f);
                            cols.RelativeColumn(1.6f);
                            cols.RelativeColumn(1.6f);
                        });

                        static IContainer H(IContainer c) => c.Background("#1E3A8A").Border(0.5f).BorderColor("#1E3A8A").Padding(3.5f).AlignMiddle();
                        static IContainer B(IContainer c, bool s) => c.Background(s ? "#F8FAFC" : "#FFFFFF").Border(0.4f).BorderColor("#CBD5E1").Padding(3).AlignMiddle();

                        table.Header(h =>
                        {
                            h.Cell().Element(H).Text("STATUS").FontSize(6.3f).Bold().FontColor(Colors.White);
                            h.Cell().Element(H).AlignRight().Text("OPs").FontSize(6.3f).Bold().FontColor(Colors.White);
                            h.Cell().Element(H).AlignRight().Text("AMOUNT DUE").FontSize(6.3f).Bold().FontColor(Colors.White);
                            h.Cell().Element(H).AlignRight().Text("COLLECTED").FontSize(6.3f).Bold().FontColor(Colors.White);
                        });

                        for (var i = 0; i < statusRows.Count; i++)
                        {
                            var s = statusRows[i];
                            var st = i % 2 == 1;
                            table.Cell().Element(c => B(c, st)).Text(s.Status).FontSize(6.8f).Bold();
                            table.Cell().Element(c => B(c, st)).AlignRight().Text(s.Count.ToString(CultureInfo.InvariantCulture)).FontSize(6.8f);
                            table.Cell().Element(c => B(c, st)).AlignRight().Text(FormatCurrency(s.TotalAmount)).FontSize(6.8f);
                            table.Cell().Element(c => B(c, st)).AlignRight().Text(FormatCurrency(s.CollectedAmount)).FontSize(6.8f).FontColor("#059669");
                        }
                    });
                });

                row.RelativeItem().Column(right =>
                {
                    right.Spacing(3);
                    right.Item().Text("II. SUMMARY BY PAYMENT METHOD").FontSize(7.5f).Bold().FontColor("#1E3A8A");
                    right.Item().Table(table =>
                    {
                        table.ColumnsDefinition(cols =>
                        {
                            cols.RelativeColumn(2.0f);
                            cols.RelativeColumn(0.9f);
                            cols.RelativeColumn(1.6f);
                            cols.RelativeColumn(1.6f);
                        });

                        static IContainer H(IContainer c) => c.Background("#1D4ED8").Border(0.5f).BorderColor("#1D4ED8").Padding(3.5f).AlignMiddle();
                        static IContainer B(IContainer c, bool s) => c.Background(s ? "#F8FAFC" : "#FFFFFF").Border(0.4f).BorderColor("#CBD5E1").Padding(3).AlignMiddle();

                        table.Header(h =>
                        {
                            h.Cell().Element(H).Text("METHOD").FontSize(6.3f).Bold().FontColor(Colors.White);
                            h.Cell().Element(H).AlignRight().Text("OPs").FontSize(6.3f).Bold().FontColor(Colors.White);
                            h.Cell().Element(H).AlignRight().Text("COLLECTED").FontSize(6.3f).Bold().FontColor(Colors.White);
                            h.Cell().Element(H).AlignRight().Text("BALANCE").FontSize(6.3f).Bold().FontColor(Colors.White);
                        });

                        if (methodRows.Count == 0)
                        {
                            table.Cell().ColumnSpan(4).Border(0.4f).BorderColor("#CBD5E1").Padding(8).AlignCenter()
                                .Text("No Orders of Payment recorded.").FontSize(7f).Italic().FontColor("#64748B");
                        }
                        else
                        {
                            for (var i = 0; i < methodRows.Count; i++)
                            {
                                var m = methodRows[i];
                                var st = i % 2 == 1;
                                table.Cell().Element(c => B(c, st)).Text(m.GroupName).FontSize(6.8f).Bold();
                                table.Cell().Element(c => B(c, st)).AlignRight().Text(m.Count.ToString(CultureInfo.InvariantCulture)).FontSize(6.8f);
                                table.Cell().Element(c => B(c, st)).AlignRight().Text(FormatCurrency(m.CollectedAmount)).FontSize(6.8f).FontColor("#059669");
                                table.Cell().Element(c => B(c, st)).AlignRight().Text(FormatCurrency(m.BalanceAmount)).FontSize(6.8f).FontColor("#B45309");
                            }
                        }
                    });
                });
            });

            // Section 3: Breakdown by Service
            col.Item().PaddingTop(4).Text("III. SUMMARY BY SERVICE / APPLICATION").FontSize(7.5f).Bold().FontColor("#1E3A8A");
            col.Item().Table(table =>
            {
                table.ColumnsDefinition(cols =>
                {
                    cols.ConstantColumn(22);
                    cols.RelativeColumn(3.6f);
                    cols.RelativeColumn(0.9f);
                    cols.RelativeColumn(1.5f);
                    cols.RelativeColumn(1.5f);
                    cols.RelativeColumn(1.5f);
                });

                static IContainer HeaderCell(IContainer c) =>
                    c.Background("#0F172A").Border(0.5f).BorderColor("#0F172A").PaddingVertical(3.5f).PaddingHorizontal(4).AlignMiddle();
                static IContainer BodyCell(IContainer c, bool striped) =>
                    c.Background(striped ? "#F8FAFC" : "#FFFFFF").Border(0.4f).BorderColor("#CBD5E1").PaddingVertical(3f).PaddingHorizontal(4).AlignMiddle();
                static IContainer TotalCell(IContainer c) =>
                    c.Background("#E2E8F0").Border(0.6f).BorderColor("#64748B").PaddingVertical(4).PaddingHorizontal(4).AlignMiddle();

                table.Header(h =>
                {
                    h.Cell().Element(HeaderCell).AlignCenter().Text("#").FontSize(6.5f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).Text("SERVICE / APPLICATION").FontSize(6.5f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).AlignRight().Text("OPs").FontSize(6.5f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).AlignRight().Text("AMOUNT DUE (PHP)").FontSize(6.5f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).AlignRight().Text("COLLECTED (PHP)").FontSize(6.5f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).AlignRight().Text("BALANCE (PHP)").FontSize(6.5f).Bold().FontColor(Colors.White);
                });

                if (serviceRows.Count == 0)
                {
                    table.Cell().ColumnSpan(6).Border(0.4f).BorderColor("#CBD5E1").Padding(12).AlignCenter()
                        .Text("No Orders of Payment match the selected period and filters.")
                        .FontSize(8f).Italic().FontColor("#64748B");
                }
                else
                {
                    for (var i = 0; i < serviceRows.Count; i++)
                    {
                        var g = serviceRows[i];
                        var striped = i % 2 == 1;
                        table.Cell().Element(c => BodyCell(c, striped)).AlignCenter().Text((i + 1).ToString(CultureInfo.InvariantCulture)).FontSize(6.9f);
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(g.GroupName, 62)).FontSize(6.9f);
                        table.Cell().Element(c => BodyCell(c, striped)).AlignRight().Text(g.Count.ToString(CultureInfo.InvariantCulture)).FontSize(6.9f);
                        table.Cell().Element(c => BodyCell(c, striped)).AlignRight().Text(FormatCurrency(g.TotalAmount)).FontSize(6.9f).Bold();
                        table.Cell().Element(c => BodyCell(c, striped)).AlignRight().Text(FormatCurrency(g.CollectedAmount)).FontSize(6.9f).FontColor("#059669");
                        table.Cell().Element(c => BodyCell(c, striped)).AlignRight().Text(FormatCurrency(g.BalanceAmount)).FontSize(6.9f).FontColor("#B45309");
                    }

                    table.Cell().ColumnSpan(2).Element(TotalCell).Text($"GRAND TOTAL ({serviceRows.Count} SERVICE{(serviceRows.Count == 1 ? "" : "S")})").FontSize(7f).Bold();
                    table.Cell().Element(TotalCell).AlignRight().Text((report?.TotalOpCount ?? 0).ToString(CultureInfo.InvariantCulture)).FontSize(7f).Bold();
                    table.Cell().Element(TotalCell).AlignRight().Text(FormatCurrency(report?.TotalAmountDue ?? 0m)).FontSize(7.1f).Bold().FontColor("#1D4ED8");
                    table.Cell().Element(TotalCell).AlignRight().Text(FormatCurrency(report?.TotalAmountReceived ?? 0m)).FontSize(7.1f).Bold().FontColor("#059669");
                    table.Cell().Element(TotalCell).AlignRight().Text(FormatCurrency(report?.TotalOutstandingBalance ?? 0m)).FontSize(7.1f).Bold().FontColor("#B45309");
                }
            });

            col.Item().PaddingTop(8).ShowEntire().Element(c =>
            {
                var accountant = ResolveRegionalAccountant();
                var cashier = ResolveCollectingOfficer();
                var rd = ResolveRegionalDirector();
                ComposeSignatories(
                    c,
                    ("Prepared By:", accountant.Name, accountant.Role),
                    ("Verified By (Treasury):", cashier.Name, cashier.Role),
                    ("Approved By:", rd.Name, rd.Role));
            });
        });
    }

    private void ComposeOpDetailRegister(IContainer container)
    {
        var report = _model.OpReport;
        var items = report?.Items ?? Array.Empty<OpReportItemDto>();

        container.Column(col =>
        {
            col.Spacing(5);

            var filterLine = BuildOpFilterLine(report);
            if (!string.IsNullOrWhiteSpace(filterLine))
            {
                col.Item().Text(filterLine).FontSize(7f).Italic().FontColor("#475569");
            }

            col.Item().Table(table =>
            {
                table.ColumnsDefinition(cols =>
                {
                    cols.ConstantColumn(18);   // #
                    cols.RelativeColumn(1.15f); // OP No.
                    cols.RelativeColumn(1.10f); // SOA No.
                    cols.RelativeColumn(0.88f); // Date Billed
                    cols.RelativeColumn(1.55f); // Payor
                    cols.RelativeColumn(1.45f); // Service
                    cols.RelativeColumn(0.82f); // Status
                    cols.RelativeColumn(0.75f); // Method
                    cols.RelativeColumn(0.95f); // OR No.
                    cols.RelativeColumn(0.88f); // Date Paid
                    cols.RelativeColumn(1.05f); // Amount Due
                    cols.RelativeColumn(1.05f); // Amount Paid
                    cols.RelativeColumn(0.98f); // Balance
                });

                static IContainer HeaderCell(IContainer c) =>
                    c.Background("#1E3A8A").Border(0.5f).BorderColor("#1E3A8A").PaddingVertical(3.5f).PaddingHorizontal(2f).AlignMiddle();
                static IContainer BodyCell(IContainer c, bool striped) =>
                    c.Background(striped ? "#F8FAFC" : "#FFFFFF").Border(0.4f).BorderColor("#CBD5E1").PaddingVertical(2.8f).PaddingHorizontal(2f).AlignMiddle();
                static IContainer TotalCell(IContainer c) =>
                    c.Background("#E2E8F0").Border(0.6f).BorderColor("#64748B").PaddingVertical(4).PaddingHorizontal(2.5f).AlignMiddle();

                table.Header(h =>
                {
                    h.Cell().Element(HeaderCell).AlignCenter().Text("#").FontSize(6f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).Text("OP NO.").FontSize(6f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).Text("SOA NO.").FontSize(6f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).Text("BILLED").FontSize(6f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).Text("PAYOR").FontSize(6f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).Text("SERVICE").FontSize(6f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).Text("STATUS").FontSize(6f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).Text("METHOD").FontSize(6f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).Text("OR NO.").FontSize(6f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).Text("DATE PAID").FontSize(6f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).AlignRight().Text("DUE").FontSize(6f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).AlignRight().Text("PAID").FontSize(6f).Bold().FontColor(Colors.White);
                    h.Cell().Element(HeaderCell).AlignRight().Text("BALANCE").FontSize(6f).Bold().FontColor(Colors.White);
                });

                if (items.Count == 0)
                {
                    table.Cell().ColumnSpan(13).Border(0.4f).BorderColor("#CBD5E1").Padding(14).AlignCenter()
                        .Text("No Order of Payment records match the selected filters.")
                        .FontSize(8f).Italic().FontColor("#64748B");
                }
                else
                {
                    for (var i = 0; i < items.Count; i++)
                    {
                        var item = items[i];
                        var striped = i % 2 == 1;
                        var statusColor = item.Status switch
                        {
                            "Paid" => "#059669",
                            "Returned" => "#DC2626",
                            "Processing" => "#2563EB",
                            _ => "#B45309",
                        };

                        table.Cell().Element(c => BodyCell(c, striped)).AlignCenter().Text((i + 1).ToString(CultureInfo.InvariantCulture)).FontSize(6.2f);
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(item.OpNumber, 18)).FontSize(6.3f).Bold();
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(item.SoaNumber, 18)).FontSize(6.2f);
                        table.Cell().Element(c => BodyCell(c, striped)).Text(item.CreatedAt.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)).FontSize(6.1f);
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(item.PayorName, 24)).FontSize(6.2f);
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(item.ServiceName, 24)).FontSize(6.1f);
                        table.Cell().Element(c => BodyCell(c, striped)).Text(item.Status).FontSize(6.1f).Bold().FontColor(statusColor);
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(item.PaymentMethod, 12)).FontSize(6.1f);
                        table.Cell().Element(c => BodyCell(c, striped)).Text(Truncate(item.OfficialReceiptNumber, 14)).FontSize(6.1f);
                        table.Cell().Element(c => BodyCell(c, striped)).Text(item.PaidAt.HasValue ? item.PaidAt.Value.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) : "—").FontSize(6.1f);
                        table.Cell().Element(c => BodyCell(c, striped)).AlignRight().Text(FormatCurrency(item.AmountDue)).FontSize(6.3f);
                        table.Cell().Element(c => BodyCell(c, striped)).AlignRight().Text(FormatZeroDash(item.AmountReceived)).FontSize(6.3f).FontColor("#059669");
                        table.Cell().Element(c => BodyCell(c, striped)).AlignRight().Text(FormatZeroDash(item.Balance)).FontSize(6.3f).FontColor(item.Balance > 0 ? "#B45309" : "#64748B");
                    }

                    table.Cell().ColumnSpan(10).Element(TotalCell).Text($"GRAND TOTAL ({items.Count} ORDER{(items.Count == 1 ? "" : "S")} OF PAYMENT)").FontSize(6.8f).Bold();
                    table.Cell().Element(TotalCell).AlignRight().Text(FormatCurrency(report?.TotalAmountDue ?? 0m)).FontSize(6.9f).Bold().FontColor("#1D4ED8");
                    table.Cell().Element(TotalCell).AlignRight().Text(FormatCurrency(report?.TotalAmountReceived ?? 0m)).FontSize(6.9f).Bold().FontColor("#059669");
                    table.Cell().Element(TotalCell).AlignRight().Text(FormatCurrency(report?.TotalOutstandingBalance ?? 0m)).FontSize(6.9f).Bold().FontColor("#B45309");
                }
            });

            col.Item().PaddingTop(8).ShowEntire().Element(c =>
            {
                var accountant = ResolveRegionalAccountant();
                var cashier = ResolveCollectingOfficer();
                var rd = ResolveRegionalDirector();
                ComposeSignatories(
                    c,
                    ("Prepared By:", accountant.Name, accountant.Role),
                    ("Verified By (Treasury):", cashier.Name, cashier.Role),
                    ("Approved By:", rd.Name, rd.Role));
            });
        });
    }

    private static string FormatSoaStatusLabel(string status) =>
        status.Equals("ForOrderOfPayment", StringComparison.OrdinalIgnoreCase) ? "For OP" : status;

    private string BuildSoaFilterLine(SoaReportDto? report)
    {
        var parts = new List<string>();
        var status = report?.StatusFilter ?? _model.BillingStatusFilter;
        if (!string.IsNullOrWhiteSpace(status) && !status.Equals("all", StringComparison.OrdinalIgnoreCase))
        {
            parts.Add($"SOA Status: {FormatSoaStatusLabel(status)}");
        }
        var intent = report?.FilingIntentFilter ?? _model.FilingIntentFilter;
        if (!string.IsNullOrWhiteSpace(intent) && !intent.Equals("all", StringComparison.OrdinalIgnoreCase))
        {
            parts.Add($"Filing Intent: {(intent.Equals("AssessmentOnly", StringComparison.OrdinalIgnoreCase) ? "Assessment Only" : "Regular")}");
        }
        var service = report?.ServiceFilter ?? _model.SecondaryFilter;
        if (!string.IsNullOrWhiteSpace(service) && !service.Equals("all", StringComparison.OrdinalIgnoreCase))
        {
            parts.Add($"Service: {service}");
        }
        return parts.Count > 0 ? $"Active Filters: {string.Join("  |  ", parts)}" : string.Empty;
    }

    private string BuildOpFilterLine(OpReportDto? report)
    {
        var parts = new List<string>();
        var status = report?.StatusFilter ?? _model.BillingStatusFilter;
        if (!string.IsNullOrWhiteSpace(status) && !status.Equals("all", StringComparison.OrdinalIgnoreCase))
        {
            parts.Add($"OP Status: {status}");
        }
        var method = report?.PaymentMethodFilter ?? _model.PaymentMethodFilter;
        if (!string.IsNullOrWhiteSpace(method) && !method.Equals("all", StringComparison.OrdinalIgnoreCase))
        {
            parts.Add($"Payment Method: {method}");
        }
        var service = report?.ServiceFilter ?? _model.SecondaryFilter;
        if (!string.IsNullOrWhiteSpace(service) && !service.Equals("all", StringComparison.OrdinalIgnoreCase))
        {
            parts.Add($"Service: {service}");
        }
        return parts.Count > 0 ? $"Active Filters: {string.Join("  |  ", parts)}" : string.Empty;
    }
}
